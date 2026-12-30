/**
 * Một bàn chơi: chỗ ngồi, ván đang đánh, lượt nào tới hạn. Toàn bộ trạng thái nằm trong `data`, một đối tượng
 * JSON thuần, và ở đây không có đồng hồ hay kết nối. Nhờ vậy server cất được bàn vào cơ sở dữ liệu để nhiều
 * máy cùng phục vụ, còn trình duyệt tự chạy được bàn luyện tập khi không có mạng.
 */
import { updateElos } from '../shared/elo.js';
import { MIN_PLAYERS, PHASE } from '../shared/rules.js';
import { shuffledDeck } from '../shared/cards.js';
import { legalActions, play, replay, viewFor } from './phom.js';

const TURN_MS = 30_000;
const BOT_DELAY = { draw: 700, eat: 700, lay: 1000, send: 700, discard: 900 };
/** Hết giờ chừng này lần liên tiếp thì A05 đánh thay cho tới khi người chơi quay lại. */
const MISSES_BEFORE_AUTO = 2;
/** Cấp độ khi A05 đánh thay người vắng mặt. */
const STAND_IN_LEVEL = 'regular';
const BOT_NAMES = ['Tèo', 'Bống', 'Cuội', 'Mận', 'Tí', 'Na'];
const PHRASE_GAP_MS = 1500;
const PHRASE_SHOWN_MS = 4000;

/** Các câu nói nhanh trong bàn. */
export const PHRASES = [
  'Chào cả nhà!',
  'Nhanh lên nào',
  'Ăn ngon!',
  'Đau quá',
  'Móm rồi',
  'Đánh hay!',
  'Xin lỗi nhé',
  'Ván nữa đi',
];

/** Lỗi do người chơi thao tác sai, lời nhắn đọc được. */
export class RoomError extends Error {}

export class Room {
  /** Trạng thái ván, dựng lại từ bản ghi khi cần tới. */
  #state = null;

  constructor(data) {
    this.data = data;
  }

  /** `turnMs` là thời gian mỗi lượt, `null` nếu không giới hạn; `speed` nhân với thời gian bot chờ trước khi đánh. */
  static open({ code, size, isPublic = false, practice = false, turnMs = TURN_MS, speed = 1, now }) {
    return new Room({
      code,
      size,
      isPublic,
      practice,
      turnMs,
      speed,
      hostId: null,
      status: 'waiting',
      round: 0,
      /** Mọi người đang ngồi, và cả người đã rời đi mà ván vừa xong còn nhắc tới. */
      members: {},
      nextMember: 1,
      seats: Array.from({ length: size }, () => null),
      game: null,
      turnAt: now,
      activeAt: now,
    });
  }

  get code() {
    return this.data.code;
  }

  get isPlaying() {
    return this.data.status === 'playing';
  }

  get isFull() {
    return this.data.seats.every(Boolean);
  }

  /** Người ngồi ở từng chỗ, `null` nếu trống. */
  get seated() {
    return this.data.seats.map((id) => (id ? this.data.members[id] : null));
  }

  get humans() {
    return this.seated.filter((member) => member?.kind === 'human');
  }

  /** Những người vẫn còn ở bàn, không tính ai đã bấm rời bàn giữa ván. */
  get presentIds() {
    return this.humans.filter((member) => !member.isLeaving).map((member) => member.userId);
  }

  get averageElo() {
    const { humans } = this;
    return Math.round(humans.reduce((sum, { elo }) => sum + elo, 0) / Math.max(1, humans.length));
  }

  get #players() {
    return this.data.game.players.map((id) => this.data.members[id]);
  }

  get #gameState() {
    this.#state ??= replay(this.data.game.record);
    return this.#state;
  }

  get #current() {
    return this.isPlaying ? this.#players[this.#gameState.turn] : null;
  }

  memberOf(userId) {
    return this.humans.find((member) => member.userId === userId && !member.isLeaving) ?? null;
  }

  // ---- Chỗ ngồi -------------------------------------------------------

  join(user, now) {
    const returning = this.humans.find((member) => member.userId === user.id);
    if (returning) {
      Object.assign(returning, { isOnline: true, isLeaving: false });
    } else {
      if (this.isPlaying) throw new RoomError('Bàn đang đánh dở, chờ hết ván rồi vào');
      this.#sit({ kind: 'human', userId: user.id, name: user.name, elo: user.elo });
      this.data.hostId ??= user.id;
    }
    this.data.activeAt = now;
  }

  addBot(userId, { id, elo }, now) {
    this.#requireHost(userId);
    this.#requireIdle();
    const taken = this.seated.map((member) => member?.name);
    this.#sit({ kind: 'bot', level: id, name: BOT_NAMES.find((name) => !taken.includes(name)), elo });
    this.data.activeAt = now;
  }

  removeBot(userId, index, now) {
    this.#requireHost(userId);
    this.#requireIdle();
    if (this.seated[index]?.kind !== 'bot') throw new RoomError('Chỗ này không có bot');
    this.data.seats[index] = null;
    this.data.activeAt = now;
  }

  leave(userId, now) {
    const member = this.memberOf(userId);
    if (!member) return false;
    if (this.isPlaying) {
      if (this.#current === member) this.data.turnAt = now;
      Object.assign(member, { isLeaving: true, isAuto: true, isOnline: false });
    } else {
      this.data.seats[this.data.seats.indexOf(member.id)] = null;
    }
    this.#pickHost();
    this.data.activeAt = now;
    return true;
  }

  /** `link` là mã của kết nối mới nhất, để kết nối cũ đóng muộn không biến người chơi thành vắng mặt. */
  connect(userId, link) {
    const member = this.memberOf(userId);
    if (!member) return false;
    Object.assign(member, { isOnline: true, link });
    return true;
  }

  disconnect(userId, link) {
    const member = this.memberOf(userId);
    if (!member?.isOnline || member.link !== link) return false;
    member.isOnline = false;
    return true;
  }

  /** Người chơi quay lại sau khi để A05 đánh thay. */
  resume(userId, now) {
    const member = this.memberOf(userId);
    if (!member?.isAuto) return false;
    Object.assign(member, { isAuto: false, misses: 0 });
    if (this.#current === member) this.data.turnAt = now;
    return true;
  }

  say(userId, index, now) {
    const member = this.memberOf(userId);
    if (!member || !PHRASES[index] || now - (member.phrase?.at ?? 0) < PHRASE_GAP_MS) return false;
    member.phrase = { index, at: now };
    return true;
  }

  #sit(occupant) {
    const { data } = this;
    const index = data.seats.indexOf(null);
    if (index < 0) throw new RoomError('Bàn đã đủ người');
    const id = `m${data.nextMember++}`;
    data.members[id] = { id, total: 0, misses: 0, isAuto: false, isLeaving: false, isOnline: true, ...occupant };
    data.seats[index] = id;
  }

  #pickHost() {
    if (this.memberOf(this.data.hostId)) return;
    const candidates = this.humans.filter((member) => !member.isLeaving);
    this.data.hostId = (candidates.find((member) => member.isOnline) ?? candidates[0])?.userId ?? null;
  }

  #requireHost(userId) {
    if (userId !== this.data.hostId) throw new RoomError('Chỉ chủ bàn làm được việc này');
  }

  #requireIdle() {
    if (this.isPlaying) throw new RoomError('Chờ hết ván đã');
  }

  // ---- Ván chơi -------------------------------------------------------

  /** Chia bài. `gameId` là mã của ván mới, `randomInt(n)` trả về số nguyên trong [0, n). */
  start(userId, { gameId, randomInt, now }) {
    const { data } = this;
    this.#requireHost(userId);
    this.#requireIdle();
    const players = data.seats.filter(Boolean);
    if (players.length < MIN_PLAYERS) throw new RoomError('Cần ít nhất 2 người, hãy thêm bot hoặc mời bạn');
    Object.assign(this.memberOf(userId), { isAuto: false, misses: 0 });

    const previousWinner = players.indexOf(data.game?.winner);
    data.members = Object.fromEntries(players.map((id) => [id, data.members[id]]));
    data.game = {
      id: gameId,
      players,
      record: {
        players: players.length,
        dealer: previousWinner >= 0 ? previousWinner : randomInt(players.length),
        deck: shuffledDeck(randomInt),
        actions: [],
      },
      winner: null,
      /** Elo đổi thế nào sau ván, `null` cho tới khi ván được chốt. */
      eloChange: null,
    };
    data.round++;
    data.status = 'playing';
    data.activeAt = now;
    this.#state = null;
    this.#beginTurn(now);
  }

  act(userId, action, now) {
    if (!this.isPlaying) throw new RoomError('Ván chưa bắt đầu');
    const member = this.memberOf(userId);
    if (!member || this.#current !== member) throw new RoomError('Chưa tới lượt bạn');
    this.#apply(action, now);
    Object.assign(member, { misses: 0, isAuto: false });
    this.data.activeAt = now;
  }

  /**
   * Việc sẽ tự xảy ra nếu không ai làm gì: bot tới lượt hoặc người chơi hết giờ.
   * Trả về { at, level, view }: lúc tới hạn, cấp độ A05 và góc nhìn để chọn nước. `null` nếu không có gì.
   */
  nextStep() {
    const member = this.#current;
    if (!member) return null;
    const { turnAt, turnMs, speed } = this.data;
    const state = this.#gameState;
    const view = () => viewFor(state, state.turn);
    if (member.kind === 'bot' || member.isAuto) {
      const delay = BOT_DELAY[legalActions(state)[0].type] * speed;
      return { at: turnAt + delay, level: member.level ?? STAND_IN_LEVEL, isBot: true, view };
    }
    return turnMs === null ? null : { at: turnAt + turnMs, level: STAND_IN_LEVEL, isBot: false, view };
  }

  /** A05 đánh hộ người đang tới lượt: bot, người đã nhờ đánh thay hoặc người vừa hết giờ. */
  playAuto(action, now) {
    const member = this.#current;
    if (member.kind === 'human' && !member.isAuto) {
      member.misses++;
      member.isAuto = member.misses >= MISSES_BEFORE_AUTO || !member.isOnline;
    }
    this.#apply(action, now);
  }

  #apply(action, now) {
    let applied;
    try {
      applied = play(this.#gameState, action);
    } catch (error) {
      throw new RoomError(error.message);
    }
    this.data.game.record.actions.push(applied);
    this.#beginTurn(now);
  }

  #beginTurn(now) {
    this.data.turnAt = now;
    const { phase, result } = this.#gameState;
    if (phase !== PHASE.OVER) return;
    this.data.status = 'result';
    this.data.game.winner = this.data.game.players[result.winner];
  }

  /** Ván đã xong nhưng chưa cộng điểm và chưa lưu. */
  get isUnsettled() {
    return this.data.status === 'result' && this.data.game.eloChange === null;
  }

  /**
   * Chốt ván vừa xong: cộng điểm, tính Elo (trừ bàn luyện tập), dọn chỗ của người đã đi.
   * `ratings`: Map từ mã người chơi tới { elo, games } hiện tại. Trả về ván để lưu.
   */
  settle(ratings = new Map()) {
    const { data } = this;
    const { result } = this.#gameState;
    const players = this.#players;
    const before = players.map(({ userId, elo }) => ratings.get(userId)?.elo ?? elo);
    const after = data.practice
      ? before
      : updateElos(
          players.map((player, seat) => ({
            elo: before[seat],
            games: ratings.get(player.userId)?.games ?? 0,
            delta: result.delta[seat],
            fixed: player.kind === 'bot',
          })),
        );
    players.forEach((player, seat) => {
      player.total += result.delta[seat];
      player.elo = after[seat];
    });
    data.game.eloChange = after.map((elo, seat) => elo - before[seat]);

    const isGone = (member) => member?.isLeaving || (member?.isAuto && !member.isOnline);
    data.seats = data.seats.map((id) => (isGone(data.members[id]) ? null : id));
    this.#pickHost();
    return {
      id: data.game.id,
      mode: data.practice ? 'practice' : 'rated',
      players: players.map(({ name, userId = null, level = null }, seat) => ({
        name,
        userId,
        level,
        elo: before[seat],
        eloAfter: after[seat],
      })),
      record: data.game.record,
      result,
    };
  }

  // ---- Gửi trạng thái -------------------------------------------------

  /** Những gì người chơi `userId` được thấy, không có bài úp của người khác. */
  snapshotFor(userId, now) {
    const { data } = this;
    const seated = this.seated;
    return {
      code: data.code,
      size: data.size,
      isPublic: data.isPublic,
      practice: data.practice,
      status: data.status,
      round: data.round,
      isHost: userId === data.hostId,
      mySeat: seated.indexOf(this.memberOf(userId)),
      humanCount: this.humans.length,
      seats: seated.map((member) => member && this.#publicMember(member, now)),
      game: data.game && this.#gameFor(userId, now),
    };
  }

  #publicMember({ kind, userId = null, level = null, name, elo, total, isOnline, isAuto, phrase }, now) {
    return {
      kind,
      userId,
      level,
      name,
      elo,
      total,
      isOnline,
      isAuto,
      isHost: userId !== null && userId === this.data.hostId,
      phrase: phrase && now - phrase.at < PHRASE_SHOWN_MS ? phrase : null,
    };
  }

  #gameFor(userId, now) {
    const { game, seats, turnAt, turnMs } = this.data;
    const state = this.#gameState;
    const players = this.#players;
    const mySeat = players.findIndex((player) => player.kind === 'human' && player.userId === userId);
    const isTimed = this.isPlaying && turnMs !== null && this.#current.kind === 'human' && !this.#current.isAuto;
    return {
      id: game.id,
      mySeat,
      players: players.map((player) => ({ ...this.#publicMember(player, now), index: seats.indexOf(player.id) })),
      view: viewFor(state, mySeat),
      legal: this.isPlaying && mySeat === state.turn ? legalActions(state) : [],
      turnMs,
      timeLeft: isTimed ? Math.max(0, turnAt + turnMs - now) : null,
      summary: game.eloChange && { eloChange: game.eloChange, hands: state.hands },
    };
  }

  /** Dòng giới thiệu bàn ở trang chủ. */
  lobbyEntry() {
    const { code, size, status, hostId } = this.data;
    return {
      code,
      host: this.memberOf(hostId)?.name ?? '',
      size,
      seated: this.seated.filter(Boolean).length,
      status,
      averageElo: this.averageElo,
    };
  }
}
