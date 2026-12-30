import { h } from '../dom.js';

const VISIBLE_MS = 3600;

export function toast(message) {
  const item = h('div', { class: 'toast' }, message);
  document.getElementById('toasts').append(item);
  setTimeout(() => item.remove(), VISIBLE_MS);
}

/** Chạy một việc bất đồng bộ, khóa nút trong lúc chờ và báo lỗi nếu có. */
export async function attempt(control, work) {
  if (control) control.disabled = true;
  try {
    return await work();
  } catch (error) {
    toast(error.message);
    return undefined;
  } finally {
    if (control) control.disabled = false;
  }
}
