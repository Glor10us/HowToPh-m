/** Giới hạn số lần gọi theo khóa trong một cửa sổ thời gian. */
import { HttpError } from './http.js';

export function createRateLimit({ limit, windowMs }) {
  const buckets = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
  }, windowMs);
  sweep.unref();

  return (key) => {
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    if (++bucket.count > limit) throw new HttpError(429, 'Bạn thao tác hơi nhanh, chờ một chút rồi thử lại');
  };
}
