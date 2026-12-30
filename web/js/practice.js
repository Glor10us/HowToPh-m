/**
 * Bàn luyện tập chạy hoàn toàn trên máy người chơi. Dùng đúng lớp Room của server và nói cùng một kiểu
 * tin nhắn với kết nối online, nên trang bàn chơi không cần biết mình đang ở bàn nào.
 */
import { COACH_SIMS, isDecision, verdictOf } from '#engine/judge.js';
import { Room, RoomError } from '#game/room.js';
import { START_ELO } from '#shared/elo.js';
import { chooseMove, evaluate } from './engine.js';
import { keepGame, newGameId, syncGames } from './library.js';
import { levelOf, session } from './session.js';
import { forget, load, save } from './storage.js';

const KEY = 'practice';
/** Mã riêng của người ngồi trước máy, không phụ thuộc việc đã đăng nhập hay chưa. */
const ME = 0;
const HINTS = 3;

const randomInt = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

const loadRoom = () => {
  const data = load(KEY);
  return data && new Room(data);
};

export const hasPractice = () => load(KEY) !== null;
export const hasUnfinishedPractice = () => loadRoom()?.isPlaying ?? false;

/** Mở bàn mới với `opponents` bot ở cấp `level` rồi chia bài. */
export function startPractice({ level, opponents }) {
  const now = Date.now();
  const room = Room.open({ code: 'LUYENTAP', size: opponents + 1, practice: true, turnMs: null, now });
  room.join({ id: ME, name: session.user?.name ?? 'Bạn', elo: session.user?.elo ?? START_ELO }, now);
  for (let i = 0; i < opponents; i++) room.addBot(ME, levelOf(level), now);
  room.start(ME, { gameId: newGameId(), randomInt, now });
  save(KEY, room.data);
}

/** Tiếp tục bàn đang lưu. `null` nếu chưa có bàn nào. */
export function openPractice({ onMessage }) {
  const room = loadRoom();
  if (!room) return null;

  let isClosed = false;
  let timer = null;
  /** Những gì A05 tính sẵn cho lượt này của người chơi, dùng cho cả gợi ý lẫn lời chấm. */
  let thought = null;
  const tell = (message) => !isClosed && onMessage(message);
  const snapshot = () => room.snapshotFor(ME, Date.now());

  const think = () => {
    const { view, legal } = snapshot().game;
    thought = null;
    if (legal.length < 2) return;
    const isJudged = isDecision(view.phase, legal);
    thought = { view, isJudged, options: evaluate(view, { sims: COACH_SIMS, seed: view.log.length + 1 }) };
    thought.options.catch(() => {});
  };

  const judge = async ({ view, isJudged, options }, action) => {
    if (!isJudged) return;
    const { id } = room.data.game;
    const judgement = verdictOf(view, action, await options);
    if (room.data.game.id === id) tell({ type: 'judgement', judgement });
  };

  const finish = () => {
    const { players, ...game } = room.settle();
    const seat = players.findIndex(({ userId }) => userId === ME);
    players[seat].userId = session.user?.id ?? null;
    keepGame({ ...game, players, createdAt: Date.now(), analysis: null }, seat);
    syncGames();
  };

  const letBotPlay = async () => {
    const step = room.nextStep();
    if (!step) return think();
    const { length } = room.data.game.record.actions;
    const due = new Promise((resolve) => (timer = setTimeout(resolve, Math.max(0, step.at - Date.now()))));
    const [action] = await Promise.all([chooseMove(step.view(), step.level), due]);
    if (!isClosed && room.isPlaying && room.data.game.record.actions.length === length) {
      room.playAuto(action, Date.now());
      afterChange();
    }
    return undefined;
  };

  const afterChange = () => {
    if (room.isUnsettled) finish();
    save(KEY, room.data);
    tell({ type: 'room', room: snapshot() });
    if (room.isPlaying) letBotPlay().catch((error) => tell({ type: 'error', message: error.message }));
  };

  const handlers = {
    start: () => {
      room.start(ME, { gameId: newGameId(), randomInt, now: Date.now() });
      afterChange();
    },
    action: ({ action }) => {
      const before = thought;
      room.act(ME, action, Date.now());
      if (before) judge(before, action).catch(() => {});
      afterChange();
    },
    hint: async () => {
      const current = thought;
      const options = await current?.options;
      if (options && current === thought) tell({ type: 'hint', options: options.slice(0, HINTS) });
    },
    // Rời giữa ván thì vẫn giữ bàn để lần sau đánh tiếp.
    leave: () => !room.isPlaying && forget(KEY),
  };

  room.data.turnAt = Date.now();
  queueMicrotask(afterChange);
  return {
    /** Trả lời sau một nhịp, giống như đi qua mạng, để trang bàn chơi vẽ xong việc đang làm đã. */
    send(message) {
      queueMicrotask(async () => {
        try {
          await handlers[message.type]?.(message);
        } catch (error) {
          if (!(error instanceof RoomError)) console.error(error);
          tell({ type: 'error', message: error.message });
        }
      });
      return true;
    },
    close() {
      isClosed = true;
      clearTimeout(timer);
    },
  };
}
