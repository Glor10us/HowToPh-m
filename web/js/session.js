/** Người chơi hiện tại. Bản ghi nhớ lần trước giúp trang hiện ngay, không phải chờ máy chủ. */
import { LEVELS, levelOf } from '#engine/levels.js';
import { get, post } from './api.js';
import { load, save } from './storage.js';
import { askForUser } from './ui/account-dialog.js';

const KEY = 'session';

/** `room` là mã bàn online đang ngồi, `isOnline` là lần gọi gần nhất có tới được máy chủ hay không. */
export const session = { user: null, room: null, isOnline: true, ...load(KEY) };
const listeners = new Set();

/** Trả về hàm để thôi theo dõi. */
export function onSessionChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let refreshing = null;

/** Hỏi lại máy chủ. Nhiều nơi cùng gọi một lúc thì chỉ hỏi một lần. */
export function refreshSession() {
  refreshing ??= loadSession().finally(() => (refreshing = null));
  return refreshing;
}

async function loadSession() {
  try {
    const { user, room } = await get('/me');
    Object.assign(session, { user, room, isOnline: true });
    save(KEY, { user, room });
  } catch (error) {
    if (!error.isOffline) throw error;
    session.isOnline = false;
  }
  for (const listener of listeners) listener(session);
  return session;
}

/** Trả về người chơi, hỏi tên trước nếu chưa có. `null` nếu họ đóng hộp thoại. */
export async function ensureUser() {
  if (!session.user) await refreshSession();
  if (!session.user) await askForUser('guest');
  return session.user;
}

/** Gọi API cần đăng nhập. Phiên cũ hết hạn thì hỏi tên rồi thử lại. `undefined` nếu người chơi bỏ qua. */
export async function asUser(request) {
  if (!(await ensureUser())) return undefined;
  try {
    return await request();
  } catch (error) {
    if (error.status !== 401) throw error;
  }
  session.user = null;
  return (await ensureUser()) ? request() : undefined;
}

export async function logout() {
  await post('/auth/logout');
  await refreshSession();
}

export const levels = LEVELS;
export { levelOf };

/** Dòng phụ dưới tên: cấp độ nếu là bot, Elo nếu là người. */
export const describePlayer = ({ level, elo }) => (level ? `A05 ${levelOf(level).name}` : `Elo ${elo}`);
