/** Server tự chạy: phục vụ giao diện, API và WebSocket trong một tiến trình. */
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi, sendError } from './api.js';
import { createServices } from './services.js';
import { createStaticHandler } from './http.js';
import { createSocketGate } from './sockets.js';

const DIST = resolve(fileURLToPath(import.meta.url), '../../../dist');

/** `database`: đường dẫn tệp SQLite hoặc địa chỉ postgres://. Các tùy chọn còn lại chỉ cần khi kiểm thử. */
export async function createApp({ database, workers, speed, turnMs, dist = DIST, trustProxy = false }) {
  const services = await createServices({ database, workers, speed, turnMs });
  const api = createApi({ ...services, trustProxy });
  const serveStatic = createStaticHandler(dist, join(dist, 'index.html'));
  const gate = createSocketGate(services);

  const server = createServer((request, response) => {
    if (request.url.startsWith('/api/')) api(request, response);
    else serveStatic(request, response).catch((error) => sendError(response, error));
  });
  server.on('upgrade', (request, socket, head) => {
    if (request.url === '/ws') gate.upgrade(request, socket, head);
    else socket.destroy();
  });

  return {
    listen: (port, host) =>
      new Promise((done, fail) => {
        server.once('error', fail);
        server.listen(port, host, () => done(server.address().port));
      }),
    async close() {
      services.rooms.close();
      gate.close();
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await services.close();
    },
  };
}
