/** Nhận ván và số liệu phân tích do trình duyệt gửi lên. Không tin gì cả: ván được đánh lại từng nước để kiểm tra. */
import { rebuildAnalysis } from '../engine/analysis.js';
import { isLevel, levelOf } from '../engine/levels.js';
import { createGame, play } from '../game/phom.js';
import { isCard } from '../shared/cards.js';
import { MAX_PLAYERS, MIN_PLAYERS, PHASE } from '../shared/rules.js';
import { HttpError } from './http.js';

const DECK_SIZE = 52;
const MAX_ACTIONS = 200;
const MAX_BOT_NAME = 20;
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const invalid = () => new HttpError(400, 'Ván gửi lên không hợp lệ');

/** Đánh lại ván từ bản ghi, báo lỗi nếu có nước sai luật hoặc ván chưa xong. */
function verifyRecord(given) {
  const { players, dealer, deck, actions } = given ?? {};
  const isShaped =
    Number.isInteger(players) &&
    players >= MIN_PLAYERS &&
    players <= MAX_PLAYERS &&
    Number.isInteger(dealer) &&
    dealer >= 0 &&
    dealer < players &&
    Array.isArray(deck) &&
    deck.length === DECK_SIZE &&
    deck.every(isCard) &&
    new Set(deck).size === DECK_SIZE &&
    Array.isArray(actions) &&
    actions.length <= MAX_ACTIONS;
  if (!isShaped) throw invalid();
  const state = createGame({ players, dealer, deck });
  try {
    const applied = actions.map((action) => play(state, action));
    if (state.phase !== PHASE.OVER) throw invalid();
    return { record: { players, dealer, deck, actions: applied }, result: state.result };
  } catch {
    throw invalid();
  }
}

/** Ván luyện tập của `user` với các bot, sẵn sàng để lưu. `bots`: [{ name, level }] theo thứ tự ghế còn lại. */
export function readPracticeGame(user, { id, record: given, seat, bots }) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw invalid();
  const { record, result } = verifyRecord(given);
  const isSeated =
    Number.isInteger(seat) &&
    seat >= 0 &&
    seat < record.players &&
    Array.isArray(bots) &&
    bots.length === record.players - 1 &&
    bots.every((bot) => typeof bot?.name === 'string' && bot.name.length <= MAX_BOT_NAME && isLevel(bot.level));
  if (!isSeated) throw invalid();

  const players = bots.map(({ name, level }) => {
    const { elo } = levelOf(level);
    return { name, userId: null, level, elo, eloAfter: elo };
  });
  players.splice(seat, 0, { name: user.name, userId: user.id, level: null, elo: user.elo, eloAfter: user.elo });
  return { id, mode: 'practice', players, record, result };
}

export function readAnalysis(game, figures) {
  try {
    return rebuildAnalysis(game.record, figures);
  } catch {
    throw new HttpError(400, 'Số liệu phân tích không hợp lệ');
  }
}
