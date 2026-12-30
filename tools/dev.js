/** Đóng gói rồi chạy server. `npm run dev` gọi lại tệp này mỗi khi sửa mã. */
import './build.js';
await import('../src/server/index.js');
