import { parentPort } from 'node:worker_threads';
import { perform } from '../engine/tasks.js';

parentPort.on('message', (job) => parentPort.postMessage(perform(job)));
