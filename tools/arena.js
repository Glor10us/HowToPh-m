/**
 * Đo sức các cấp độ A05: bốn cấp ngồi chung bàn, đổi chỗ xoay vòng.
 *
 *   node tools/arena.js [số giây] [cấp,cấp]
 *
 * Nêu hai cấp thì chúng ngồi xen kẽ và đấu tay đôi.
 */
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { chooseAction } from '../src/engine/a05.js';
import { levelOf, LEVELS } from '../src/engine/levels.js';
import { expectedScore, pairScore } from '../src/shared/elo.js';
import { selfPlay } from './selfplay.js';

const SEATS = 4;
const ANCHOR = 'regular';
const ANCHOR_ELO = 1200;

function runLane({ ids, seed, until }) {
  const players = ids.map((id) => (_, view, moveSeed) => chooseAction(view(), id, { seed: moveSeed }));
  const results = [];
  for (let deck = 0; Date.now() < until; deck++) {
    selfPlay(players, { decks: 1, seed: seed + deck }, (delta) => results.push(delta));
  }
  return results;
}

/** Tìm Elo khớp nhất với tỉ lệ thắng từng cặp. */
function fitElos(ids, results) {
  const elos = Object.fromEntries(ids.map((id) => [id, ANCHOR_ELO]));
  for (let step = 0; step < 200; step++) {
    const gradient = Object.fromEntries(ids.map((id) => [id, 0]));
    for (const delta of results) {
      ids.forEach((id, i) => {
        ids.forEach((other, j) => {
          if (other !== id) gradient[id] += pairScore(delta[i], delta[j]) - expectedScore(elos[id], elos[other]);
        });
      });
    }
    for (const id of ids) elos[id] += (50 * gradient[id]) / results.length;
  }
  const shift = ANCHOR_ELO - (elos[ANCHOR] ?? ANCHOR_ELO);
  return Object.fromEntries(Object.entries(elos).map(([id, elo]) => [id, Math.round(elo + shift)]));
}

async function main() {
  const until = Date.now() + Number(process.argv[2] ?? 60) * 1000;
  const chosen = process.argv[3]?.split(',') ?? LEVELS.map(({ id }) => id);
  const ids = Array.from({ length: SEATS }, (_, i) => levelOf(chosen[i % chosen.length]).id);
  const lanes = Math.max(1, availableParallelism() - 4);
  const batches = await Promise.all(
    Array.from(
      { length: lanes },
      (_, lane) =>
        new Promise((resolve, reject) => {
          const worker = new Worker(fileURLToPath(import.meta.url), {
            workerData: { ids, seed: (lane + 1) * 10_000_000, until },
          });
          worker.once('message', resolve).once('error', reject);
        }),
    ),
  );
  const results = batches.flat();
  const elos = fitElos(ids, results);
  console.log(`${results.length} ván`);
  for (const id of new Set(ids)) {
    const gains = results.flatMap((delta) => delta.filter((_, i) => ids[i] === id));
    const average = gains.reduce((sum, gain) => sum + gain, 0) / gains.length;
    console.log(`${levelOf(id).name.padEnd(10)} Elo ${elos[id]}  ${average.toFixed(2)} điểm/ván`);
  }
}

if (isMainThread) await main();
else parentPort.postMessage(runLane(workerData));
