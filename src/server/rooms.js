/**
 * Các bàn online. Bàn nằm trong cơ sở dữ liệu nên nhiều máy phục vụ chung được một bàn: mỗi lần đổi là đọc bản
 * mới nhất, sửa, rồi chỉ ghi nếu chưa ai ghi trước. Máy nào đang giữ kết nối của người chơi thì hỏi phiên bản
 * mỗi giây để báo lại những thay đổi đến từ máy khác.
 */
import { randomInt, randomUUID } from 'node:crypto';
import { chooseAction } from '../engine/a05.js';
import { isLevel, levelOf } from '../engine/levels.js';
import { Room, RoomError } from '../game/room.js';
import { MAX_PLAYERS, MIN_PLAYERS } from '../shared/rules.js';
import { HttpError } from './http.js';

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;
const MAX_ATTEMPTS = 10;

const POLL_MS = 1000;
const TOUCH_EVERY_MS = 15_000;
const SWEEP_EVERY_MS = 30_000;
const SWEEP_LIMIT = 5;
const SHOWN_ROOMS = 30;
/** Không máy nào giữ kết nối tới bàn trong chừng này thì coi như bàn vắng ở trang chủ. */
const PRESENT_MS = 45_000;
/** Bàn vắng lâu hơn mức này thì đánh nốt ván đang dở rồi đóng bàn. */
const ABANDONED_MS = 5 * 60_000;
/** Không ai thao tác trong chừng này thì ngắt kết nối cho đỡ tốn máy chủ. */
const IDLE_MS = 15 * 60_000;

/** Máy vừa ghi bàn lo lượt tự động kế tiếp, các máy khác chỉ làm thay khi quá hạn chừng này. */
const BACKUP_MS = 3000;
/** Lượt quá hạn lâu hơn mức này nghĩa là đã có lúc không máy nào chạy, cần đánh bù cho kịp. */
const LATE_MS = 10_000;
const STAND_IN_LEVEL = 'regular';

/** Mã đóng kết nối để trình duyệt biết không cần tự nối lại. */
export const CLOSE_IDLE = 4001;

const COMMANDS = {
  start: (room, userId, _, now) => room.start(userId, { gameId: randomUUID(), randomInt: (n) => randomInt(n), now }),
  action: (room, userId, { action }, now) => room.act(userId, action, now),
  addBot: (room, userId, { level }, now) => {
    if (!isLevel(level)) throw new RoomError('Không có cấp độ này');
    room.addBot(userId, levelOf(level), now);
  },
  removeBot: (room, userId, { seat }, now) => room.removeBot(userId, seat, now),
  resume: (room, userId, _, now) => room.resume(userId, now),
  phrase: (room, userId, { phrase }, now) => room.say(userId, phrase, now),
};

const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');

/** Đánh nhanh theo trực giác tới hết ván hoặc tới lượt chưa quá `until`. */
function playThrough(room, until = Infinity, timeOf = (step) => step.at) {
  let count = 0;
  for (let step = room.nextStep(); step && step.at < until; step = room.nextStep()) {
    room.playAuto(chooseAction(step.view(), STAND_IN_LEVEL), timeOf(step));
    count++;
  }
  return count > 0;
}

export class RoomService {
  #store;
  #engine;
  #options;
  #id = randomUUID();
  /** Bàn có người đang kết nối vào máy này: mã bàn → { links, version, activeAt }. */
  #tables = new Map();
  /** Lượt tự động đang chờ của từng bàn: mã bàn → { version, timer }. */
  #plans = new Map();
  #pollTimer = null;
  #touchedAt = 0;
  #sweptAt = 0;
  #isClosed = false;

  /**
   *  - `isAlwaysOn`: máy chạy liên tục, tự lo lượt của bot cả khi không ai kết nối;
   *  - `lifetimeMs`: kết nối bị nền tảng cắt sau chừng này, trình duyệt sẽ nối mới trước đó;
   *  - `speed`, `turnMs`: nhịp chơi, chỉ cần đặt khi kiểm thử.
   */
  constructor({ store, engine, isAlwaysOn = true, lifetimeMs = null, speed, turnMs }) {
    this.#store = store;
    this.#engine = engine;
    this.#options = { isAlwaysOn, lifetimeMs, pace: { speed, turnMs } };
  }

  // ---- Vào và mở bàn --------------------------------------------------

  codeOf(userId) {
    return this.#store.roomCodeOf(userId);
  }

  async openRooms() {
    await this.#sweep();
    return (await this.#joinable()).map((room) => room.lobbyEntry());
  }

  async create(user, { size = MAX_PLAYERS, isPublic = true, bots = [], start = false }) {
    if (!Number.isInteger(size) || size < MIN_PLAYERS || size > MAX_PLAYERS)
      throw new HttpError(400, 'Bàn cần 2–4 chỗ');
    if (!Array.isArray(bots) || bots.length >= size || !bots.every(isLevel))
      throw new HttpError(400, 'Danh sách bot không hợp lệ');
    const previous = await this.#roomToLeave(user);
    const now = Date.now();
    const room = Room.open({ size, isPublic: Boolean(isPublic), ...this.#options.pace, now });
    room.join(user, now);
    for (const level of bots) room.addBot(user.id, levelOf(level), now);
    do room.data.code = newCode();
    while (!(await this.#store.addRoom(room)));
    if (previous) await this.#leave(user.id, previous);
    if (start) await this.#change(room.code, (opened, at) => COMMANDS.start(opened, user.id, null, at));
    return room.code;
  }

  async join(user, givenCode) {
    const code = String(givenCode).toUpperCase();
    const previous = await this.#roomToLeave(user, code);
    try {
      await this.#change(code, (room, now) => room.join(user, now));
    } catch (error) {
      if (!(error instanceof RoomError)) throw error;
      throw new HttpError(409, error.message);
    }
    if (previous) await this.#leave(user.id, previous);
    return code;
  }

  /** Vào bàn công khai còn chỗ có Elo gần nhất, không có thì mở bàn mới. */
  async quickMatch(user) {
    const gap = (room) => Math.abs(room.averageElo - user.elo);
    const rooms = (await this.#joinable()).filter((room) => !room.isPlaying && !room.isFull);
    for (const room of rooms.sort((a, b) => gap(a) - gap(b))) {
      try {
        return await this.join(user, room.code);
      } catch (error) {
        // Bàn vừa đầy hoặc vừa chia bài thì thử bàn kế tiếp.
        if (error.status !== 409 && error.status !== 404) throw error;
      }
    }
    return this.create(user, {});
  }

  async #joinable() {
    const rooms = await this.#store.publicRooms(Date.now() - PRESENT_MS, SHOWN_ROOMS);
    return rooms.filter((room) => room.humans.some((member) => member.isOnline));
  }

  /** Mã bàn cũ cần rời trước khi sang bàn `target`. Đang đánh dở thì không cho đi. */
  async #roomToLeave(user, target = null) {
    const code = await this.#store.roomCodeOf(user.id);
    if (!code || code === target) return null;
    const found = await this.#store.findRoom(code);
    if (found?.room.isPlaying) throw new HttpError(409, `Bạn đang đánh dở ở bàn ${code}`);
    return found && code;
  }

  /** Rời bàn. Không còn ai thì A05 đánh nốt ván đang dở ngay để ghi kết quả, rồi đóng bàn. */
  async #leave(userId, code) {
    const room = await this.#change(code, (current, now) => {
      if (!current.leave(userId, now)) return false;
      if (current.presentIds.length === 0) playThrough(current, Infinity, () => now);
      return true;
    });
    if (room?.presentIds.length === 0) await this.#remove(code);
  }

  async #remove(code) {
    clearTimeout(this.#plans.get(code)?.timer);
    this.#plans.delete(code);
    await this.#store.deleteRoom(code);
  }

  // ---- Đổi trạng thái -------------------------------------------------

  /**
   * Sửa bàn bằng `change(room, now)`, trả về false từ đó nếu không có gì để đổi. Bị máy khác ghi trước thì làm lại
   * trên bản mới. `expected` là phiên bản bắt buộc: bàn đã khác đi thì bỏ qua và trả về `null`.
   */
  async #change(code, change, expected = null) {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const found = await this.#store.findRoom(code);
      if (!found) throw new HttpError(404, 'Không có bàn này, có thể bàn đã đóng');
      const { room, version } = found;
      if (expected !== null && version !== expected) {
        this.#publish(room, version);
        return null;
      }
      const now = Date.now();
      const seating = room.presentIds.join();
      const isLate = playThrough(room, now - LATE_MS);
      if (!isLate && change(room, now) === false) {
        this.#publish(room, version);
        return room;
      }
      room.data.driver = this.#isKeeping(code) ? this.#id : null;
      const isSaved = room.isUnsettled
        ? await this.#store.settleRoom(room, version)
        : await this.#store.saveRoom(room, version, { isSeatingChanged: seating !== room.presentIds.join() });
      if (!isSaved) continue;
      this.#publish(room, version + 1);
      if (!isLate) return room;
    }
    throw new RoomError('Bàn đang bận, hãy thử lại');
  }

  #isKeeping(code) {
    return this.#options.isAlwaysOn || this.#tables.has(code);
  }

  // ---- Lượt tự động ---------------------------------------------------

  #schedule(room, version) {
    const { code } = room;
    const previous = this.#plans.get(code);
    if (this.#isClosed || (previous && previous.version >= version)) return;
    clearTimeout(previous?.timer);
    this.#plans.delete(code);
    const step = this.#isKeeping(code) && room.nextStep();
    if (!step) return;
    const plan = { version, timer: null };
    this.#plans.set(code, plan);
    const { driver } = room.data;
    this.#takeTurn(code, plan, step, !driver || driver === this.#id).catch((error) =>
      console.error('Không đánh được lượt tự động:', error),
    );
  }

  /** Bot nghĩ ngay trong lúc chờ tới giờ đánh, nên nghĩ lâu không làm ván chậm thêm. */
  async #takeTurn(code, plan, { at, level, isBot, view }, isDriver) {
    const due = new Promise((resolve) => {
      plan.timer = setTimeout(resolve, Math.max(0, at - Date.now()) + (isDriver ? 0 : BACKUP_MS));
    });
    if (!isBot || !isDriver) await due;
    const [action] = await Promise.all([this.#choose(view(), level), due]);
    if (this.#plans.get(code) !== plan || this.#isClosed) return;
    await this.#change(code, (room, now) => room.playAuto(action, now), plan.version);
  }

  async #choose(view, level) {
    try {
      return await this.#engine.run('chooseMove', { view, level });
    } catch (error) {
      if (!this.#isClosed) console.error('A05 không chọn được nước:', error);
      return chooseAction(view, STAND_IN_LEVEL);
    }
  }

  // ---- Kết nối --------------------------------------------------------

  /** Phục vụ một WebSocket của `user`: gửi trạng thái bàn và nhận thao tác. */
  connect(user, socket) {
    const link = { id: randomUUID(), userId: user.id, socket, version: 0 };
    const code = this.#open(link).catch((error) => {
      console.error('Không mở được bàn:', error);
      socket.close();
      return null;
    });
    socket.on('message', async (data) => this.#receive(link, await code, data));
    socket.on('close', async () => this.#drop(link, await code));
  }

  async #open(link) {
    const { lifetimeMs } = this.#options;
    if (lifetimeMs) this.#send(link, { type: 'hello', lifetimeMs });
    const code = await this.#store.roomCodeOf(link.userId);
    // Bàn có thể đã đóng trong lúc mất mạng.
    if (!code) {
      this.#send(link, { type: 'gone' });
      return null;
    }
    if (!this.#tables.has(code)) this.#tables.set(code, { links: new Set(), activeAt: Date.now(), version: 0 });
    this.#tables.get(code).links.add(link);
    this.#startPolling();
    await this.#change(code, (room) => room.connect(link.userId, link.id));
    return code;
  }

  async #receive(link, code, data) {
    try {
      const message = JSON.parse(data);
      const type = message?.type;
      if (!code) throw new RoomError('Bạn chưa ngồi vào bàn nào');
      if (type === 'leave') {
        await this.#leave(link.userId, code);
        this.#send(link, { type: 'gone' });
        return;
      }
      if (!Object.hasOwn(COMMANDS, type)) throw new RoomError('Không rõ yêu cầu');
      await this.#change(code, (room, now) => COMMANDS[type](room, link.userId, message, now));
    } catch (error) {
      const isExpected = error instanceof RoomError || error instanceof HttpError;
      if (!isExpected) console.error('Tin nhắn lỗi:', error.message);
      this.#send(link, { type: 'error', message: isExpected ? error.message : 'Yêu cầu không hợp lệ' });
    }
  }

  async #drop(link, code) {
    const table = this.#tables.get(code);
    if (!table) return;
    table.links.delete(link);
    if (table.links.size === 0) this.#tables.delete(code);
    if (this.#isClosed) return;
    await this.#change(code, (room) => room.disconnect(link.userId, link.id)).catch((error) => {
      if (!(error instanceof HttpError)) console.error('Không ghi được lúc mất kết nối:', error);
    });
  }

  #send({ socket }, message) {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  }

  /** Gửi trạng thái mới cho những người đang kết nối vào máy này, và hẹn giờ cho lượt tự động. */
  #publish(room, version) {
    const table = this.#tables.get(room.code);
    if (table) {
      table.version = Math.max(table.version, version);
      table.activeAt = room.isPlaying ? Date.now() : room.data.activeAt;
      for (const link of table.links) {
        if (link.version >= version) continue;
        link.version = version;
        const isSeated = room.memberOf(link.userId) !== null;
        const snapshot = isSeated && room.snapshotFor(link.userId, Date.now());
        this.#send(link, isSeated ? { type: 'room', room: snapshot } : { type: 'gone' });
      }
    }
    this.#schedule(room, version);
  }

  // ---- Việc định kỳ ---------------------------------------------------

  #startPolling() {
    this.#pollTimer ??= setTimeout(async () => {
      await this.#poll().catch((error) => console.error('Không đọc được trạng thái bàn:', error.message));
      this.#pollTimer = null;
      if (this.#tables.size > 0 && !this.#isClosed) this.#startPolling();
    }, POLL_MS);
  }

  async #poll() {
    const now = Date.now();
    for (const table of this.#tables.values()) {
      if (now - table.activeAt < IDLE_MS) continue;
      for (const { socket } of table.links) socket.close(CLOSE_IDLE);
    }
    const codes = [...this.#tables.keys()];
    if (codes.length === 0) return;
    const versions = await this.#store.roomVersions(codes);
    for (const code of codes) {
      const table = this.#tables.get(code);
      if (!table) continue;
      if (!versions.has(code)) {
        for (const link of table.links) this.#send(link, { type: 'gone' });
      } else if (versions.get(code) > table.version) {
        const found = await this.#store.findRoom(code);
        if (found) this.#publish(found.room, found.version);
      }
    }
    if (now - this.#touchedAt > TOUCH_EVERY_MS) {
      this.#touchedAt = now;
      await this.#store.touchRooms(codes, now);
    }
    await this.#sweep();
  }

  /** Dọn những bàn không còn ai. Ván có Elo đang dở được đánh nốt để ghi kết quả. */
  async #sweep() {
    const now = Date.now();
    if (now - this.#sweptAt < SWEEP_EVERY_MS) return;
    this.#sweptAt = now;
    for (const code of await this.#store.abandonedRooms(now - ABANDONED_MS, SWEEP_LIMIT)) {
      // Máy khác có thể vừa dọn mất bàn này.
      const finish = this.#change(code, (room, at) => playThrough(room, Infinity, () => at));
      await finish.catch((error) => {
        if (error.status !== 404) throw error;
      });
      await this.#remove(code);
    }
  }

  close() {
    this.#isClosed = true;
    clearTimeout(this.#pollTimer);
    for (const { timer } of this.#plans.values()) clearTimeout(timer);
  }
}
