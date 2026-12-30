import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { analyzeGame } from '../src/engine/analysis.js';
import { runTrials } from '../src/engine/a05.js';
import { simulateGame } from '../src/engine/tasks.js';
import { createApp } from '../src/server/app.js';

/** Đặt TEST_DATABASE_URL để chạy cả bộ kiểm thử này trên Postgres. */
const POSTGRES = process.env.TEST_DATABASE_URL;
const directory = mkdtempSync(join(tmpdir(), 'phom-a05-'));
const dist = join(directory, 'dist');
let files = 0;
const newDatabase = () => POSTGRES ?? join(directory, `${++files}.db`);
const start = async (options) => {
  const server = await createApp({ workers: 2, speed: 0.01, dist, ...options });
  return { server, origin: `http://127.0.0.1:${await server.listen(0, '127.0.0.1')}` };
};
/** Tên không trùng giữa các lần chạy, vì Postgres giữ lại dữ liệu cũ. */
const unique = (name) => `${name} ${randomInt(1e9)}`;

let app;
let base;

before(async () => {
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Phỏm A05</title>');
  writeFileSync(join(dist, 'assets/app-1.js'), 'export {};');
  ({ server: app, origin: base } = await start({ database: newDatabase() }));
});
after(async () => {
  await app.close();
  rmSync(directory, { recursive: true, force: true });
});

/** Một trình duyệt giả: giữ cookie, gọi API và mở WebSocket. */
class Client {
  cookie = '';
  room = null;
  messages = [];
  #waiters = [];

  constructor(origin = base) {
    this.origin = origin;
  }

  async call(method, path, body) {
    const response = await fetch(this.origin + path, {
      method,
      headers: { Cookie: this.cookie, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    const cookie = response.headers.get('set-cookie');
    if (cookie) this.cookie = cookie.split(';')[0];
    return { status: response.status, data: await response.json() };
  }

  async connect() {
    this.socket = new WebSocket(`${this.origin.replace('http', 'ws')}/ws`, { headers: { Cookie: this.cookie } });
    this.socket.on('message', (data) => {
      const message = JSON.parse(data);
      if (message.type === 'room') this.room = message.room;
      this.messages.push(message);
      this.#waiters = this.#waiters.filter(({ check, resolve }) => !check(message) || void resolve(message));
    });
    await new Promise((resolve, reject) => this.socket.once('open', resolve).once('error', reject));
  }

  /** Mở hoặc vào bàn rồi nối WebSocket, chờ tới khi thấy bàn. */
  async enter(path, body = {}) {
    const { data } = await this.call('POST', path, body);
    await this.connect();
    if (!this.room) await this.until(({ type }) => type === 'room');
    return data;
  }

  until(check) {
    return new Promise((resolve) => this.#waiters.push({ check, resolve }));
  }

  send(message) {
    this.socket.send(JSON.stringify(message));
  }

  /** Tự đánh nước hợp lệ cuối cùng cho tới khi hết ván. */
  autoplay() {
    let last = '';
    const move = () => {
      const { game, status } = this.room ?? {};
      if (status !== 'playing' || !game?.legal.length) return;
      const key = `${game.id}:${game.view.log.length}`;
      if (key === last) return;
      last = key;
      this.send({ type: 'action', action: game.legal[0] });
    };
    this.socket.on('message', move);
    move();
  }

  async finishRound() {
    if (this.room?.status !== 'result')
      await this.until((message) => message.type === 'room' && message.room.status === 'result');
    return this.room;
  }
}

const runInline = async (view, part) => runTrials(view, { ...part, sims: 2 });

async function newGuest(name, origin) {
  const client = new Client(origin);
  const { data } = await client.call('POST', '/api/auth/guest', { name });
  client.user = data.user;
  return client;
}

test('đăng ký giữ nguyên tài khoản khách, đăng nhập lại được', async () => {
  const name = unique('Bảo');
  const guest = await newGuest('Bảo');
  const registered = await guest.call('POST', '/api/auth/register', { name, password: 'matkhau123' });
  assert.equal(registered.data.user.id, guest.user.id);
  assert.equal(registered.data.user.isGuest, false);

  const other = new Client();
  assert.equal(
    (await other.call('POST', '/api/auth/login', { name: name.toLowerCase(), password: 'saisai123' })).status,
    401,
  );
  assert.equal(
    (await other.call('POST', '/api/auth/login', { name: name.toLowerCase(), password: 'matkhau123' })).status,
    200,
  );
  assert.equal((await other.call('GET', '/api/me')).data.user.name, name);
  assert.equal(
    (await other.call('POST', '/api/auth/register', { name: name.toUpperCase(), password: 'matkhau123' })).status,
    409,
  );
  await other.call('POST', '/api/auth/logout', {});
  assert.equal((await other.call('GET', '/api/me')).data.user, null);
});

test('hai người và hai bot đánh hai ván, tính Elo và phân tích được', async () => {
  const [an, binh] = await Promise.all([newGuest('An'), newGuest('Bình')]);
  const data = await an.enter('/api/rooms', { bots: ['novice', 'regular'] });
  assert.ok((await binh.call('GET', '/api/rooms')).data.rooms.some((room) => room.code === data.code));
  await binh.enter(`/api/rooms/${data.code.toLowerCase()}/join`);
  const late = await newGuest('Muộn');
  assert.equal((await late.call('POST', `/api/rooms/${data.code}/join`, {})).status, 409);

  an.autoplay();
  binh.autoplay();
  an.send({ type: 'start' });
  const room = await an.finishRound();
  const { game } = room;
  assert.equal(
    room.seats.reduce((sum, seat) => sum + seat.total, 0),
    0,
  );
  assert.equal(game.summary.hands.length, 4);
  assert.equal(
    game.view.result.delta.reduce((a, b) => a + b),
    0,
  );

  an.room = null;
  an.send({ type: 'start' });
  assert.equal((await an.finishRound()).round, 2);

  const profile = (await an.call('GET', `/api/users/${an.user.id}`)).data;
  assert.equal(profile.stats.games, 2);
  assert.equal(profile.eloHistory.at(-1).elo, profile.user.elo);

  // Trình duyệt phân tích rồi gửi số liệu, server tự viết lại nhận xét.
  const { record } = (await an.call('GET', `/api/games/${game.id}`)).data.game;
  const { analysis, figures } = await analyzeGame(record, { run: runInline });
  const path = `/api/games/${game.id}/analysis`;
  assert.equal((await late.call('POST', path, { figures })).status, 403);
  assert.equal((await an.call('POST', path, { figures: { 0: [[1]] } })).status, analysis.moves.length ? 400 : 200);
  assert.equal((await an.call('POST', path, { figures })).status, 200);
  const saved = (await binh.call('GET', `/api/games/${game.id}`)).data.game.analysis;
  assert.deepEqual(
    saved.moves.map(({ index, grade, comment }) => ({ index, grade, comment })),
    analysis.moves.map(({ index, grade, comment }) => ({ index, grade, comment })),
  );
});

test('rời bàn giữa ván: A05 đánh nốt và kết quả vẫn được ghi', async () => {
  const an = await newGuest('Bỏ Dở');
  await an.enter('/api/rooms', { bots: ['novice', 'novice', 'novice'], start: true });
  const gone = an.until(({ type }) => type === 'gone');
  an.send({ type: 'leave' });
  await gone;
  const profile = async () => (await an.call('GET', `/api/users/${an.user.id}`)).data;
  let data = await profile();
  for (let tries = 0; data.stats.games === 0 && tries < 100; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    data = await profile();
  }
  assert.equal(data.stats.ratedGames, 1);
  assert.equal(data.user.elo, data.eloHistory.at(-1).elo);
  assert.equal((await an.call('GET', '/api/me')).data.room, null, 'không còn ngồi ở bàn cũ');
});

test('hết giờ hai lần thì A05 đánh thay, người chơi quay lại được', async (context) => {
  const { server, origin } = await start({ database: newDatabase(), turnMs: 120 });
  context.after(() => server.close());
  const an = await newGuest('Ngủ Gật', origin);
  await an.enter('/api/rooms', { bots: ['novice'], size: 2, start: true });
  const isAuto = () => an.room?.seats[0].isAuto ?? false;
  while (!isAuto()) {
    if (an.room?.status === 'result') an.send({ type: 'start' });
    await an.until(({ type }) => type === 'room');
  }
  an.send({ type: 'resume' });
  while (isAuto()) await an.until(({ type }) => type === 'room');
  assert.equal(an.room.seats[0].isAuto, false);
  assert.equal((await an.finishRound()).status, 'result');
});

test('từ chối nước đi sai và yêu cầu sai quyền', async () => {
  const [host, guest] = await Promise.all([newGuest('Chủ'), newGuest('Bạn')]);
  const { code } = await host.enter('/api/rooms');
  await guest.enter(`/api/rooms/${code}/join`);
  const errorOf = async (client, message) => {
    const reply = client.until(({ type }) => type === 'error');
    client.send(message);
    return (await reply).message;
  };
  assert.match(await errorOf(guest, { type: 'start' }), /chủ bàn/);
  assert.match(await errorOf(guest, { type: 'action', action: { type: 'draw' } }), /chưa bắt đầu/);
  assert.match(await errorOf(guest, { type: 'addBot', level: '__proto__' }), /cấp độ/);
  assert.match(await errorOf(guest, null), /Không rõ/);
  host.send({ type: 'start' });
  await host.until((message) => message.type === 'room' && message.room.status !== 'waiting');
  if (host.room.status === 'playing') {
    const active = [host, guest].find((client) => client.room.game?.legal.length) ?? host;
    assert.match(
      await errorOf(active, { type: 'action', action: { type: 'lay', melds: 'x' } }),
      /không hợp lệ|Chưa tới/,
    );
  }
});

test('hai máy chủ phục vụ chung một bàn', async (context) => {
  const database = newDatabase();
  const [first, second] = [await start({ database }), await start({ database })];
  context.after(() => Promise.all([first.server.close(), second.server.close()]));
  const an = await newGuest('Máy Một', first.origin);
  const binh = await newGuest('Máy Hai', second.origin);
  const { code } = await an.enter('/api/rooms', { size: 3, isPublic: false, bots: ['regular'] });
  await binh.enter(`/api/rooms/${code}/join`);
  if (an.room?.humanCount !== 2) await an.until(({ room }) => room?.humanCount === 2);
  an.autoplay();
  binh.autoplay();
  an.send({ type: 'start' });
  const [one, two] = await Promise.all([an.finishRound(), binh.finishRound()]);
  assert.equal(one.game.id, two.game.id);
  assert.deepEqual(one.game.view.result, two.game.view.result);
  const { user, stats } = (await binh.call('GET', `/api/users/${binh.user.id}`)).data;
  assert.equal(stats.ratedGames, 1, 'mỗi ván chỉ được ghi một lần');
  assert.equal(user.elo, 1200 + two.game.summary.eloChange[two.game.mySeat]);
});

test('khởi động lại server thì ván đang dở vẫn chơi tiếp được', async (context) => {
  const database = newDatabase();
  const before = await start({ database });
  const an = await newGuest('Bền Bỉ', before.origin);
  await an.enter('/api/rooms', { size: 2, isPublic: false, bots: ['novice'], start: true });
  const { id } = an.room.game;
  await before.server.close();

  const after = await start({ database });
  context.after(() => after.server.close());
  an.origin = after.origin;
  an.room = null;
  await an.connect();
  if (!an.room) await an.until(({ type }) => type === 'room');
  assert.equal(an.room.game.id, id);
  an.autoplay();
  assert.equal((await an.finishRound()).status, 'result');
});

test('không gửi bài úp của người khác xuống trình duyệt', async () => {
  const an = await newGuest('Kín');
  await an.enter('/api/rooms', { bots: ['novice', 'novice', 'novice'], start: true });
  const { game, status } = an.room;
  assert.equal(game.summary === null, status === 'playing');
  if (status !== 'playing') return;
  assert.equal(game.view.hands, undefined);
  assert.equal(JSON.stringify(an.room).includes('deck'), false);
  assert.ok(game.view.log.every((entry) => entry.type !== 'draw' || entry.seat === game.mySeat || entry.card === null));
});

test('ván luyện tập gửi lên được kiểm tra lại, không đổi Elo và không lên bảng xếp hạng', async () => {
  const an = await newGuest('Luyện');
  const name = unique('Luyện');
  await an.call('POST', '/api/auth/register', { name, password: 'matkhau123' });
  const { record, result } = simulateGame({ levels: ['regular', 'novice', 'novice'], dealer: 0, seed: 5 });
  const bots = [
    { name: 'Tèo', level: 'novice' },
    { name: 'Bống', level: 'novice' },
  ];
  const game = { id: randomUUID(), record, seat: 1, bots, createdAt: Date.now() - 60_000 };
  for (let round = 0; round < 2; round++) assert.equal((await an.call('POST', '/api/games', game)).status, 200);
  const { user, stats, games } = (await an.call('GET', `/api/users/${an.user.id}`)).data;
  assert.deepEqual([user.elo, stats.games, stats.ratedGames], [1200, 1, 0]);
  assert.equal(games[0].delta, result.delta[1]);
  assert.equal(games[0].mode, 'practice');
  const { players } = (await an.call('GET', '/api/leaderboard')).data;
  assert.equal(
    players.some((player) => player.name === name),
    false,
  );

  const forged = [
    { record: { ...record, actions: record.actions.slice(0, -1) } },
    { record: { ...record, deck: record.deck.with(0, record.deck[1]) } },
    { record: { ...record, actions: [null] } },
    { record: null },
    { seat: 3 },
    { bots: [] },
    { id: 'x' },
  ];
  for (const change of forged) {
    const { status } = await an.call('POST', '/api/games', { ...game, id: randomUUID(), ...change });
    assert.equal(status, 400, JSON.stringify(change).slice(0, 60));
  }
});

test('tệp tĩnh: đường dẫn lạ về trang chính, không thoát khỏi thư mục', async () => {
  for (const path of ['/', '/room/ABCDE']) assert.match(await (await fetch(base + path)).text(), /Phỏm A05/);
  assert.match((await fetch(`${base}/assets/app-1.js`)).headers.get('cache-control'), /immutable/);
  for (const path of ['/..%2f1.db', '/assets/..%2f..%2f1.db', '/khong-co.js'])
    assert.equal((await fetch(base + path)).status, 404, path);
  for (const path of ['/%E0%A4%A', '//']) assert.equal((await fetch(base + path)).status, 400, path);
});
