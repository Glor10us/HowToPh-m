/** Lớp HTTP mỏng: định tuyến API, đọc JSON và phục vụ tệp tĩnh. */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

const MAX_BODY = 256 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};
const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export class Router {
  #routes = [];

  add(method, path, handler) {
    const keys = [];
    const source = path.replace(/:(\w+)/g, (_, key) => {
      keys.push(key);
      return '([^/]+)';
    });
    this.#routes.push({ method, pattern: new RegExp(`^${source}$`), keys, handler });
    return this;
  }

  match(method, path) {
    for (const route of this.#routes) {
      const found = route.method === method && route.pattern.exec(path);
      if (found) {
        const params = Object.fromEntries(route.keys.map((key, i) => [key, decodeURIComponent(found[i + 1])]));
        return { handler: route.handler, params };
      }
    }
    return null;
  }
}

export async function readJson(request) {
  if (!/^application\/json/i.test(request.headers['content-type'] ?? '')) {
    throw new HttpError(415, 'Cần gửi dữ liệu JSON');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Dữ liệu quá lớn');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (body === null || typeof body !== 'object') throw new Error();
    return body;
  } catch {
    throw new HttpError(400, 'JSON không hợp lệ');
  }
}

export function sendJson(response, status, data, headers = {}) {
  response.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  response.end(JSON.stringify(data));
}

const isFile = async (path) => {
  try {
    const info = await stat(path);
    return info.isFile() ? info : null;
  } catch {
    return null;
  }
};

/** Tên tệp trong thư mục này có mã băm nội dung, nên trình duyệt giữ được mãi. */
const IMMUTABLE_PREFIX = '/assets/';

/**
 * Phục vụ các tệp trong `directory`. Đường dẫn không có đuôi tệp trả về `indexFile`
 * để giao diện tự định tuyến.
 */
export function createStaticHandler(directory, indexFile) {
  const resolve = async (path) => {
    if (extname(path) === '') return { file: indexFile, info: await isFile(indexFile), immutable: false };
    const file = normalize(join(directory, path));
    if (!file.startsWith(directory + sep)) return null;
    const info = await isFile(file);
    return info && { file, info, immutable: path.startsWith(IMMUTABLE_PREFIX) };
  };

  return async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') throw new HttpError(405, 'Không hỗ trợ');
    const url = URL.parse(request.url, 'http://localhost');
    if (!url) throw new HttpError(400, 'Đường dẫn không hợp lệ');
    const found = await resolve(decodeURIComponent(url.pathname));
    if (!found?.info) throw new HttpError(404, 'Không tìm thấy');
    const { file, info, immutable } = found;
    const etag = `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
    const headers = {
      ...SECURITY_HEADERS,
      ETag: etag,
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    if (request.headers['if-none-match'] === etag) {
      response.writeHead(304, headers).end();
      return;
    }
    response.writeHead(200, {
      ...headers,
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Content-Length': info.size,
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).pipe(response);
  };
}
