/** Luồng chạy A05 trong trình duyệt. */
import { perform } from '#engine/tasks.js';

addEventListener('message', ({ data }) => postMessage(perform(data)));
