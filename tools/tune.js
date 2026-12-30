/**
 * Tinh chỉnh trọng số trực giác bằng tự đấu: mỗi lần đổi một trọng số,
 * giữ lại nếu ăn điểm rõ rệt trước bộ đang dùng.
 *
 *   node tools/tune.js [số vòng] [số bộ bài mỗi phép thử]
 */
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { intuitiveAction, WEIGHTS } from '../src/engine/heuristics.js';
import { selfPlay } from './selfplay.js';

const FACTORS = [0.5, 0.75, 1.33, 2];
const MIN_SIGMA = 2;

function duel({ challenger, champion, decks, seed }) {
  const player = (weights) => (state) => intuitiveAction(state, { weights });
  const seats = [challenger, champion, challenger, champion].map(player);
  const gains = [];
  let deckGain = 0;
  let games = 0;
  selfPlay(seats, { decks, seed }, (delta) => {
    deckGain += delta[0] + delta[2];
    if (++games % seats.length === 0) {
      gains.push(deckGain / games / 2);
      deckGain = 0;
      games = 0;
    }
  });
  const mean = gains.reduce((a, b) => a + b, 0) / gains.length;
  const variance = gains.reduce((sum, gain) => sum + (gain - mean) ** 2, 0) / (gains.length - 1);
  return { gain: mean, sigma: mean / Math.sqrt(variance / gains.length) };
}

function runDuel(job) {
  return new Promise((resolve, reject) => {
    new Worker(fileURLToPath(import.meta.url), { workerData: job }).once('message', resolve).once('error', reject);
  });
}

async function runAll(jobs) {
  const results = [];
  let next = 0;
  const lane = async () => {
    while (next < jobs.length) {
      const index = next++;
      results[index] = await runDuel(jobs[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 2) }, lane));
  return results;
}

async function main() {
  const rounds = Number(process.argv[2] ?? 3);
  const decks = Number(process.argv[3] ?? 5000);
  let champion = { ...WEIGHTS };
  for (let round = 0; round < rounds; round++) {
    const jobs = Object.keys(champion).flatMap((key) =>
      FACTORS.map((factor) => ({
        key,
        champion,
        challenger: { ...champion, [key]: Number((champion[key] * factor).toPrecision(3)) },
        decks,
        seed: 1_000_000 * (round + 1),
      })),
    );
    const results = await runAll(jobs);
    const ranked = jobs.map((job, i) => ({ ...job, ...results[i] })).sort((a, b) => b.sigma - a.sigma);
    for (const { key, challenger, gain, sigma } of ranked.slice(0, 6)) {
      console.log(`vòng ${round + 1}  ${key}=${challenger[key]}  ${gain.toFixed(4)} điểm/ván  ${sigma.toFixed(1)}σ`);
    }
    if (ranked[0].sigma < MIN_SIGMA) break;
    champion = ranked[0].challenger;
  }
  console.log(champion);
}

if (isMainThread) await main();
else parentPort.postMessage(duel(workerData));
