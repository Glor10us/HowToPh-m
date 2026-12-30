/** Cho các cấp độ A05 đánh với nhau nhiều ván ngay trên máy này và gom thống kê. */
import { randomSeed } from '#shared/random.js';
import { lanes, simulateGame } from './engine.js';

const emptyStats = (level) => ({ level, points: 0, wins: 0, us: 0, moms: 0, history: [] });

function addResult(stats, { result }) {
  stats.forEach((entry, seat) => {
    entry.points += result.delta[seat];
    entry.wins += Number(result.winner === seat);
    entry.us += Number(result.kind === 'u' && result.winner === seat);
    entry.moms += Number(result.standings.find((item) => item.seat === seat).isMom);
    entry.history.push(entry.points);
  });
}

/** Đợt giả lập gần nhất, giữ lại để đi xem một ván rồi quay về vẫn còn. */
export let simulation = null;

/** Bắt đầu một đợt mới, bỏ đợt cũ. `simulation.onProgress` được gọi sau mỗi ván. */
export function startSimulation({ levels, total }) {
  simulation?.stop();
  const controller = new AbortController();
  const job = {
    levels,
    total,
    games: [],
    stats: levels.map(emptyStats),
    error: null,
    onProgress: null,
    stop: () => controller.abort(),
  };
  simulation = job;
  let next = 0;
  const lane = async () => {
    while (next < total && !controller.signal.aborted) {
      const game = await simulateGame(
        { levels, dealer: next++ % levels.length, seed: randomSeed() },
        controller.signal,
      );
      job.games.push(game);
      addResult(job.stats, game);
      job.onProgress?.();
    }
  };
  Promise.all(Array.from({ length: lanes }, lane)).catch(() => {
    if (controller.signal.aborted) return;
    job.error = 'Giả lập bị gián đoạn, hãy thử lại';
    controller.abort();
    job.onProgress?.();
  });
  return job;
}
