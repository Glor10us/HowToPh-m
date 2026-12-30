/** WebSocket của bàn chơi trên Vercel. */
import { createServer } from 'node:http';
import { sendError } from '../src/server/api.js';
import { HttpError } from '../src/server/http.js';
import { getServices } from '../src/server/serverless.js';
import { createSocketGate } from '../src/server/sockets.js';

let gate = null;

const server = createServer((request, response) => sendError(response, new HttpError(426, 'Cần kết nối WebSocket')));
server.on('upgrade', async (request, socket, head) => {
  try {
    gate ??= createSocketGate(await getServices());
    await gate.upgrade(request, socket, head);
  } catch (error) {
    console.error('Không mở được kết nối:', error);
    socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
  }
});

export default server;
