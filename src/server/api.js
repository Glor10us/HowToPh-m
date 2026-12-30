/** Các đường dẫn /api. Mỗi handler nhận { user, params, body, request } và trả về { data, headers }. */
import { HttpError, readJson, Router, sendJson } from './http.js';
import { readAnalysis, readPracticeGame } from './games.js';
import { createRateLimit } from './rate-limit.js';

const RECENT_GAMES = 20;
const ELO_POINTS = 60;
const LEADERBOARD_SIZE = 50;
const MINUTE = 60_000;
/** Ván đánh lúc mất mạng được gửi lên sau, nhưng không nhận ngày giờ quá vô lý. */
const MAX_AGE = 90 * 24 * 60 * MINUTE;

const publicUser = (user) => ({ id: user.id, name: user.name, elo: user.elo, isGuest: !user.password });
const ok = (data, headers) => ({ data, headers });

function requireUser(user) {
  if (!user) throw new HttpError(401, 'Hãy chọn tên hoặc đăng nhập trước');
  return user;
}

/** `trustProxy`: đọc địa chỉ thật từ X-Forwarded-For, chỉ bật khi đứng sau một proxy đáng tin. */
function createRoutes({ store, rooms, auth, trustProxy }) {
  const limitAuth = createRateLimit({ limit: 20, windowMs: MINUTE });
  const limitUploads = createRateLimit({ limit: 60, windowMs: MINUTE });

  const requireGame = async (id) => {
    const game = await store.findGame(id);
    if (!game) throw new HttpError(404, 'Không tìm thấy ván này');
    return game;
  };
  const clientOf = (request) =>
    (trustProxy && request.headers['x-forwarded-for']?.split(',').at(-1).trim()) || request.socket.remoteAddress;
  const session = ({ user, headers }) => ok({ user: publicUser(user) }, headers);

  return new Router()
    .add('GET', '/api/me', async ({ user }) =>
      ok({ user: user && publicUser(user), room: user && (await rooms.codeOf(user.id)) }),
    )
    .add('POST', '/api/auth/guest', async ({ request, body }) => {
      limitAuth(clientOf(request));
      return session(await auth.enterAsGuest(request, body));
    })
    .add('POST', '/api/auth/register', async ({ request, user, body }) => {
      limitAuth(clientOf(request));
      return session(await auth.register(request, user, body));
    })
    .add('POST', '/api/auth/login', async ({ request, body }) => {
      limitAuth(clientOf(request));
      return session(await auth.login(request, body));
    })
    .add('POST', '/api/auth/logout', async ({ request }) => ok({}, await auth.logout(request)))

    .add('GET', '/api/rooms', async () => ok({ rooms: await rooms.openRooms() }))
    .add('POST', '/api/rooms', async ({ user, body }) => ok({ code: await rooms.create(requireUser(user), body) }))
    .add('POST', '/api/rooms/quick', async ({ user }) => ok({ code: await rooms.quickMatch(requireUser(user)) }))
    .add('POST', '/api/rooms/:code/join', async ({ user, params }) =>
      ok({ code: await rooms.join(requireUser(user), params.code) }),
    )

    .add('GET', '/api/leaderboard', async () => ok({ players: await store.leaderboard(LEADERBOARD_SIZE) }))
    .add('GET', '/api/users/:id', async ({ params }) => {
      const id = Number(params.id);
      const user = Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await store.findUser(id) : null;
      if (!user) throw new HttpError(404, 'Không tìm thấy người chơi');
      const [stats, games, eloHistory] = await Promise.all([
        store.statsOf(id),
        store.recentGames(id, RECENT_GAMES),
        store.eloHistory(id, ELO_POINTS),
      ]);
      return ok({ user: publicUser(user), stats, games, eloHistory });
    })

    .add('POST', '/api/games', async ({ user, body }) => {
      limitUploads(requireUser(user).id);
      const game = readPracticeGame(user, body);
      const now = Date.now();
      const playedAt = Number.isInteger(body.createdAt) ? body.createdAt : now;
      await store.addGame(game, Math.min(now, Math.max(now - MAX_AGE, playedAt)));
      return ok({ id: game.id });
    })
    .add('GET', '/api/games/:id', async ({ params }) => ok({ game: await requireGame(params.id) }))
    .add('POST', '/api/games/:id/analysis', async ({ user, params, body }) => {
      limitUploads(requireUser(user).id);
      const game = await requireGame(params.id);
      if (!game.players.some(({ userId }) => userId === user.id))
        throw new HttpError(403, 'Chỉ người trong ván mới lưu được phân tích');
      if (!game.analysis) await store.saveAnalysis(game.id, readAnalysis(game, body.figures));
      return ok({});
    });
}

function toHttpError(error) {
  if (error instanceof HttpError) return error;
  if (error instanceof URIError) return new HttpError(400, 'Đường dẫn không hợp lệ');
  console.error(error);
  return new HttpError(500, 'Máy chủ gặp lỗi, hãy thử lại');
}

export function sendError(response, error) {
  const { status, message } = toHttpError(error);
  if (response.headersSent) response.destroy();
  else sendJson(response, status, { error: message });
}

/** Hàm xử lý mọi yêu cầu /api, dùng chung cho server tự chạy và hàm trên Vercel. */
export function createApi(services) {
  const routes = createRoutes(services);
  return async (request, response) => {
    try {
      const url = URL.parse(request.url, 'http://localhost');
      if (!url) throw new HttpError(400, 'Đường dẫn không hợp lệ');
      const route = routes.match(request.method, url.pathname);
      if (!route) throw new HttpError(404, 'Không có đường dẫn này');
      const body = request.method === 'POST' ? await readJson(request) : null;
      const user = await services.auth.userOf(request);
      const { data, headers } = await route.handler({ request, body, params: route.params, user });
      sendJson(response, 200, data, headers);
    } catch (error) {
      sendError(response, error);
    }
  };
}
