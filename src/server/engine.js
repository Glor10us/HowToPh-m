/** Nhóm luồng của A05 trên server, chỉ dùng để chọn nước cho bot trong các bàn online. */
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { WorkerPool } from '../engine/pool.js';

const MAX_WORKERS = 8;
const defaultSize = () => Math.min(MAX_WORKERS, Math.max(1, availableParallelism() - 1));

function spawn({ onReply, onExit }) {
  const worker = new Worker(new URL('./engine-worker.js', import.meta.url));
  worker.on('message', onReply);
  worker.on('error', (error) => console.error('Luồng A05 lỗi:', error));
  worker.on('exit', onExit);
  return { post: (message) => worker.postMessage(message), stop: () => worker.terminate() };
}

export const createEngine = (size = Number(process.env.A05_WORKERS) || defaultSize()) =>
  new WorkerPool({ size, spawn });
