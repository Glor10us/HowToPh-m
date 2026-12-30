/** Kết nối thời gian thực tới bàn chơi: tự nối lại khi mất mạng và khi mở lại điện thoại. */
const RETRY_MS = [500, 1000, 2000, 4000, 8000];
/** Nền tảng cắt kết nối theo giờ, nên nối sẵn kết nối mới trước đó chừng này để không bị ngắt quãng. */
const RENEW_BEFORE_MS = 25_000;
/** Trang bị ẩn lâu hơn mức này thì kết nối cũ có thể đã chết mà trình duyệt chưa hay. */
const DOUBTFUL_MS = 15_000;
/** Máy chủ ngắt vì bàn không có ai thao tác, đừng tự nối lại. */
const CLOSE_IDLE = 4001;

export function openSocket({ onMessage, onStatus, onIdle }) {
  let current = null;
  let retries = 0;
  let retryTimer = null;
  let renewTimer = null;
  let hiddenAt = null;
  let isStopped = false;

  const address = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

  /** Mở kết nối mới, khi thông rồi mới bỏ kết nối đang dùng. */
  const connect = () => {
    clearTimeout(retryTimer);
    const socket = new WebSocket(address());
    socket.addEventListener('open', () => {
      if (isStopped) return socket.close();
      const previous = current;
      current = socket;
      previous?.close();
      retries = 0;
      return onStatus(true);
    });
    socket.addEventListener('message', ({ data }) => {
      if (socket !== current) return;
      const message = JSON.parse(data);
      if (message.type === 'hello') scheduleRenewal(message.lifetimeMs);
      else onMessage(message);
    });
    socket.addEventListener('close', ({ code }) => {
      // Kết nối cũ đóng sau khi đã có kết nối mới thì không sao cả.
      if (isStopped || (current && socket !== current)) return;
      current = null;
      onStatus(false);
      if (code === CLOSE_IDLE) onIdle();
      else retryTimer = setTimeout(connect, RETRY_MS[Math.min(retries++, RETRY_MS.length - 1)]);
    });
  };

  const scheduleRenewal = (lifetimeMs) => {
    clearTimeout(renewTimer);
    renewTimer = setTimeout(connect, lifetimeMs - RENEW_BEFORE_MS);
  };

  const onVisibility = () => {
    if (document.hidden) {
      hiddenAt = Date.now();
    } else if (hiddenAt !== null) {
      const wasLong = Date.now() - hiddenAt > DOUBTFUL_MS;
      hiddenAt = null;
      if (wasLong || !current) connect();
    }
  };
  const onNetwork = () => connect();

  document.addEventListener('visibilitychange', onVisibility);
  addEventListener('online', onNetwork);
  connect();

  return {
    send(message) {
      if (current?.readyState !== WebSocket.OPEN) return false;
      current.send(JSON.stringify(message));
      return true;
    },
    reconnect: connect,
    close() {
      isStopped = true;
      clearTimeout(retryTimer);
      clearTimeout(renewTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      removeEventListener('online', onNetwork);
      current?.close();
    },
  };
}
