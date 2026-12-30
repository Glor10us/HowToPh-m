/** A05 chạy ngay trên máy người chơi, chia việc cho nhiều luồng. Nhờ vậy luyện tập và phân tích không cần mạng. */
import { analyzeGame } from '#engine/analysis.js';
import { advise } from '#engine/advice.js';
import { evaluateInParallel } from '#engine/a05.js';
import { PRIORITY, WorkerPool } from '#engine/pool.js';

const MAX_WORKERS = 6;
/** Chừa hai nhân cho giao diện, để điện thoại vẫn cuộn mượt trong lúc tính. */
const SPARE_CORES = 2;

function spawn({ onReply, onExit }) {
  /* global ENGINE_URL -- tools/build.js điền địa chỉ tệp đã đóng gói */
  const worker = new Worker(ENGINE_URL);
  worker.addEventListener('message', ({ data }) => onReply(data));
  worker.addEventListener('error', () => {
    worker.terminate();
    onExit();
  });
  return { post: (message) => worker.postMessage(message), stop: () => worker.terminate() };
}

const cores = navigator.hardwareConcurrency ?? 4;
export const lanes = Math.min(MAX_WORKERS, Math.max(1, cores - SPARE_CORES));
const pool = new WorkerPool({ size: lanes, spawn });

const runner = (priority, signal) => (view, part) => pool.run('runTrials', { view, ...part }, { priority, signal });

export const chooseMove = (view, level) => pool.run('chooseMove', { view, level });
export const evaluate = (view, options) => evaluateInParallel(view, options, runner(PRIORITY.coach));
export const askAdvice = (question) => advise(question, runner(PRIORITY.coach));
export const analyze = (record, { focus, onMove, signal }) =>
  analyzeGame(record, { focus, onMove, run: runner(PRIORITY.analysis, signal) });
export const simulateGame = (game, signal) => pool.run('simulateGame', game, { priority: PRIORITY.simulation, signal });
