/**
 * Các ván lưu trên máy này: ván luyện tập và ván giả lập đã mở xem. Ván luyện tập được gửi lên máy chủ
 * khi có mạng và có tài khoản, để xem được trên máy khác.
 */
import { post } from './api.js';
import { session } from './session.js';
import { forget, load, save } from './storage.js';

const INDEX_KEY = 'games';
const MAX_GAMES = 60;
const gameKey = (id) => `game:${id}`;

/** Mã ván kiểu UUID. `crypto.randomUUID` không có khi mở bằng http qua mạng Wi-Fi trong nhà. */
export function newGameId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

const index = () => load(INDEX_KEY, []);
const updateEntry = (id, change) =>
  save(
    INDEX_KEY,
    index().map((entry) => (entry.id === id ? { ...entry, ...change } : entry)),
  );

/** `seat` là ghế của người chơi, `null` nếu là ván giả lập. */
export function keepGame(game, seat) {
  const entry = { id: game.id, createdAt: game.createdAt, mode: game.mode, seat, accuracy: null, isSynced: false };
  if (seat !== null) {
    const { result } = game;
    const { place, isMom } = result.standings.find((item) => item.seat === seat);
    Object.assign(entry, {
      owner: session.user?.id ?? null,
      place,
      isMom,
      isU: result.kind === 'u' && result.winner === seat,
      delta: result.delta[seat],
      players: game.players.map(({ name, level }) => ({ name, level })),
    });
  }
  const kept = [entry, ...index()];
  // Hết chỗ thì bỏ dần những ván cũ nhất.
  while (kept.length > MAX_GAMES) forget(gameKey(kept.pop().id));
  while (!save(gameKey(game.id), { ...game, mySeat: seat }) && kept.length > 1) forget(gameKey(kept.pop().id));
  save(INDEX_KEY, kept);
}

export const findLocalGame = (id) => load(gameKey(id));

export function keepAnalysis(id, analysis, figures) {
  const game = findLocalGame(id);
  if (!game) return;
  save(gameKey(id), { ...game, analysis, figures });
  if (game.mySeat !== null) updateEntry(id, { accuracy: analysis.accuracy[game.mySeat] });
}

/** Gộp các ván luyện tập trên máy này vào danh sách của máy chủ, mới nhất đứng trước. */
export function withLocalGames(games) {
  const mine = index().filter(
    ({ mode, owner }) => mode === 'practice' && (owner === null || owner === session.user?.id),
  );
  const byId = new Map(games.map((game) => [game.id, game]));
  for (const game of mine) if (!byId.has(game.id) || game.accuracy !== null) byId.set(game.id, game);
  return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export const isSynced = (id) => index().some((entry) => entry.id === id && entry.isSynced);

let isSyncing = false;

/** Gửi lên máy chủ các ván luyện tập còn thiếu. Mất mạng giữa chừng thì lần sau gửi tiếp. */
export async function syncGames() {
  const { user } = session;
  if (isSyncing || !user || !session.isOnline) return;
  isSyncing = true;
  try {
    const waiting = index().filter(
      (entry) => entry.mode === 'practice' && !entry.isSynced && (entry.owner === null || entry.owner === user.id),
    );
    for (const { id, seat, createdAt } of waiting.reverse()) {
      const game = findLocalGame(id);
      if (game) await upload(game, seat, createdAt);
      updateEntry(id, { isSynced: true, owner: user.id });
    }
  } catch (error) {
    if (!error.isOffline && error.status !== 429 && error.status !== 401) console.error(error);
  } finally {
    isSyncing = false;
  }
}

async function upload({ id, record, players, figures }, seat, createdAt) {
  const bots = players.filter((_, place) => place !== seat).map(({ name, level }) => ({ name, level }));
  try {
    await post('/games', { id, record, seat, bots, createdAt });
    if (figures) await post(`/games/${id}/analysis`, { figures });
  } catch (error) {
    // Ván bị từ chối thì gửi lại cũng vô ích, cứ giữ trên máy này.
    if (error.status !== 400) throw error;
  }
}
