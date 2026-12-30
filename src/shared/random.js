/** Bộ sinh số ngẫu nhiên có hạt giống (mulberry32), để kết quả giả lập lặp lại được. */
export function createRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const randomSeed = () => Math.floor(Math.random() * 4294967296);
export const intFrom = (random) => (n) => Math.floor(random() * n);
