/** Nhóm luồng chạy các việc trong tasks.js, để giao diện và server luôn phản hồi nhanh trong lúc A05 tính. */
export const PRIORITY = { move: 0, coach: 1, analysis: 2, simulation: 3 };

export class WorkerPool {
  #size;
  #spawn;
  #idle = [];
  #workers = new Set();
  #queues = Object.values(PRIORITY).map(() => []);
  #isClosed = false;

  /**
   * `spawn({ onReply, onExit })` mở một luồng và trả về { post, stop }. Nhờ vậy cùng một cách xếp hàng
   * dùng được cho worker_threads của Node và Web Worker của trình duyệt.
   */
  constructor({ size, spawn }) {
    this.#size = size;
    this.#spawn = spawn;
  }

  /** Chạy một việc. `priority` nhỏ hơn được chạy trước; `signal` để bỏ những việc còn đang chờ. */
  run(name, payload, { priority = PRIORITY.move, signal } = {}) {
    if (this.#isClosed) return Promise.reject(new Error('Engine đã tắt'));
    return new Promise((resolve, reject) => {
      this.#queues[priority].push({ name, payload, signal, resolve, reject });
      this.#dispatch();
    });
  }

  async close() {
    this.#isClosed = true;
    await Promise.all([...this.#workers].map((worker) => worker.stop()));
  }

  #nextJob() {
    for (const queue of this.#queues) {
      while (queue.length > 0) {
        const job = queue.shift();
        if (!job.signal?.aborted) return job;
        job.reject(job.signal.reason);
      }
    }
    return null;
  }

  #dispatch() {
    if (this.#idle.length === 0 && this.#workers.size >= this.#size) return;
    const job = this.#nextJob();
    if (!job) return;
    const worker = this.#idle.pop() ?? this.#open();
    worker.job = job;
    worker.post({ name: job.name, payload: job.payload });
  }

  #open() {
    const worker = { job: null };
    Object.assign(
      worker,
      this.#spawn({
        onReply: ({ value, error }) => {
          const { resolve, reject } = worker.job;
          worker.job = null;
          this.#idle.push(worker);
          if (error) reject(new Error(error));
          else resolve(value);
          this.#dispatch();
        },
        onExit: () => {
          // Đang tắt thì bỏ luôn việc dở, không ai chờ kết quả nữa.
          if (this.#isClosed) return;
          this.#workers.delete(worker);
          this.#idle = this.#idle.filter((other) => other !== worker);
          worker.job?.reject(new Error('Engine dừng đột ngột'));
          this.#dispatch();
        },
      }),
    );
    this.#workers.add(worker);
    return worker;
  }
}
