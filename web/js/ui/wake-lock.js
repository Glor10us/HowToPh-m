/** Giữ màn hình sáng trong lúc đang đánh, vì chờ người khác đánh lâu thì điện thoại hay tự khóa. */
let isWanted = false;
let lock = null;

async function update() {
  try {
    if (isWanted && !lock && !document.hidden) {
      lock = await navigator.wakeLock?.request('screen');
      lock?.addEventListener('release', () => (lock = null));
    } else if (!isWanted && lock) {
      await lock.release();
    }
  } catch {
    // Pin yếu hoặc trình duyệt không cho phép thì thôi.
  }
}

document.addEventListener('visibilitychange', update);

export function keepAwake(isOn) {
  if (isWanted === isOn) return;
  isWanted = isOn;
  update();
}
