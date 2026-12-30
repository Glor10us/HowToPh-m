/**
 * Dùng cho các hàm trên Vercel. Mỗi máy ảo dựng dịch vụ một lần rồi giữ lại cho các yêu cầu sau;
 * bàn chơi nằm trong Postgres nên hai người cùng bàn có thể được hai máy khác nhau phục vụ.
 */
import { attachDatabasePool } from '@vercel/functions';
import { HttpError } from './http.js';
import { createServices } from './services.js';

/** Vercel cắt kết nối sau 300 giây, báo sớm hơn một chút để trình duyệt kịp nối lại. */
const LIFETIME_MS = 295_000;

let services = null;

export function getServices() {
  const database = process.env.DATABASE_URL;
  if (!database) return Promise.reject(new HttpError(503, 'Phần chơi online chưa được bật trên máy chủ này'));
  services ??= createServices({
    database,
    onPool: attachDatabasePool,
    isAlwaysOn: false,
    lifetimeMs: LIFETIME_MS,
  }).catch((error) => {
    // Lần sau thử lại từ đầu, vì cơ sở dữ liệu có thể chỉ đang thức dậy.
    services = null;
    throw error;
  });
  return services;
}
