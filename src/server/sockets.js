/** Cổng WebSocket của bàn chơi: kiểm tra nguồn gốc, nhận ra người chơi rồi giao cho RoomService. */
import { WebSocketServer } from 'ws';

const HEARTBEAT_MS = 30_000;
const MAX_MESSAGE = 4096;

function isSameOrigin({ headers: { origin, host } }) {
  try {
    return !origin || new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Trả về { upgrade, close }, trong đó `upgrade` là hàm xử lý sự kiện cùng tên của http.Server. */
export function createSocketGate({ auth, rooms }) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!ws.isAlive) ws.terminate();
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  const refuse = (socket) => socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');

  return {
    async upgrade(request, socket, head) {
      // Người chơi đóng trang giữa chừng thì socket báo lỗi, không có gì phải làm.
      socket.on('error', () => socket.destroy());
      try {
        const user = isSameOrigin(request) ? await auth.userOf(request) : null;
        if (!user) return refuse(socket);
        sockets.handleUpgrade(request, socket, head, (ws) => {
          ws.isAlive = true;
          ws.on('pong', () => (ws.isAlive = true));
          ws.on('error', () => ws.terminate());
          rooms.connect(user, ws);
        });
      } catch (error) {
        console.error('Không mở được kết nối:', error);
        refuse(socket);
      }
      return undefined;
    },
    close() {
      clearInterval(heartbeat);
      for (const ws of sockets.clients) ws.terminate();
    },
  };
}
