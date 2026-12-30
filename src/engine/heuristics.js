/**
 * Trực giác của A05: chấm điểm bài trên tay và độ nguy hiểm của lá đánh ra,
 * không cần giả lập. Dùng để đánh nhanh trong các ván giả lập và để chọn
 * những nước đáng tính kỹ.
 */
import { countCards, countRank, listCards, popcount, suitMasks, unseenMasks } from '../shared/bits.js';
import { pointsOf, rankOf, suitOf } from '../shared/cards.js';
import { canCover, coverings, weightOf } from '../shared/melds.js';
import { canEat, hasMeldOnTable, isFinalTurn, legalActions, legalSends, nextSeat } from '../game/phom.js';
import { eatPrice, HAND_SIZE, PHASE } from '../shared/rules.js';

/** Trọng số tính bằng điểm ván, tinh chỉnh bằng tự đấu (tools/tune.js). */
export const WEIGHTS = {
  /** Giá của một điểm rác còn trên tay. */
  deadwood: 0.12,
  /** Giá của việc bị móm. */
  mom: 4.5,
  /** Giá trị của một ván ù. */
  u: 13,
  /** Khả năng gặp một lá cần tìm, tính cả bốc lẫn ăn, so với chỉ bốc. */
  reach: 4.5,
  /** Lá rác cao thường còn kịp đánh đi ở các lượt sau. */
  shed: 0.8,
  /** Mức độ né lá mà người kế tiếp có thể ăn. */
  danger: 0.75,
  /** Phần lợi thêm của đối thủ khi ăn được phỏm, ngoài tiền ăn. */
  eatBoost: 1.5,
};

/** Số lá nằm trong phỏm từ mức này trở lên thì đáng tính tới cơ hội ù. */
const NEAR_U = 6;
const DECK_SIZE = 52;
const powerTables = new Map();

/** Bảng base ** n. Lũy thừa là phép tính đắt nhất khi giả lập, mà cơ số chỉ có vài trăm giá trị. */
function powersOf(base) {
  let table = powerTables.get(base);
  if (!table) {
    table = Float64Array.from({ length: DECK_SIZE + 1 }, (_, exponent) => base ** exponent);
    powerTables.set(base, table);
  }
  return table;
}

/** Gom vào `outs` các lá ghép được với lá `card` và bài đang có thành phỏm, trả về số lá đó. */
function addOuts(card, held, free, unseen, outs) {
  const rank = rankOf(card);
  const suit = suitOf(card);
  let count = 0;

  if (countRank(free, rank) >= 2) {
    for (let s = 0; s < 4; s++) {
      const bit = unseen[s] & (1 << rank);
      if (bit) {
        outs[s] |= bit;
        count++;
      }
    }
  }

  const mask = held[suit];
  const has = (r) => r >= 0 && (mask >> r) & 1;
  let runs = 0;
  if (has(rank + 1)) runs |= (1 << (rank + 2)) | (rank > 0 ? 1 << (rank - 1) : 0);
  if (has(rank - 1)) runs |= (1 << (rank + 1)) | (rank > 1 ? 1 << (rank - 2) : 0);
  if (has(rank + 2)) runs |= 1 << (rank + 1);
  if (has(rank - 2)) runs |= 1 << (rank - 1);
  runs &= unseen[suit];
  outs[suit] |= runs;
  return count + popcount(runs);
}

/** Lá `card` có ghép được với hai lá trong `masks` thành phỏm hay không. */
function completesMeld(card, masks) {
  const rank = rankOf(card);
  if (countRank(masks, rank) >= 2) return true;
  // Dịch hai bậc để các lá A, 2 không cần xét biên riêng.
  const around = ((masks[suitOf(card)] << 2) >> rank) & 0b11011;
  return (around & 0b00011) === 0b00011 || (around & 0b01010) === 0b01010 || (around & 0b11000) === 0b11000;
}

/** Số lá chưa thấy mà nếu có được sẽ đủ bài để ù. */
const countWinningCards = (cards, held, eaten, unseen) =>
  listCards(unseen).filter((card) => completesMeld(card, held) && canCover([...cards, card], eaten, HAND_SIZE)).length;

/**
 * Một tay bài, lá nặng đứng trước, cùng mọi cách xếp phỏm của nó.
 * Tính một lần rồi dùng lại cho từng lá định đánh.
 */
function studyHand(hand, eaten) {
  const cards = [...hand].sort((a, b) => b - a);
  const points = cards.map(pointsOf);
  const options = coverings(cards, eaten).map((covered) => ({ covered, weight: weightOf(covered, points) }));
  return { cards, points, eaten, options, suits: suitMasks(cards) };
}

/** Phần bài nằm trong phỏm khi bỏ lá thứ `dropped`, chọn cách để lại ít rác nhất. Trả về -1 nếu không xếp nổi. */
function bestCovering(options, dropped) {
  let best = -1;
  let bestWeight = -1;
  for (const { covered, weight } of options) {
    if (weight > bestWeight && !((covered >> dropped) & 1)) {
      best = covered;
      bestWeight = weight;
    }
  }
  return best;
}

/** Không bỏ lá nào: vị trí này không bao giờ có bài. */
const KEEP_ALL = 31;

/** Giá trị ước lượng của tay bài sau khi bỏ lá thứ `dropped`, càng cao càng tốt. */
function handValue({ cards, points, eaten, options, suits }, dropped, { turnsLeft, unseen, isSafe, weights, miss }) {
  const covered = bestCovering(options, dropped);
  if (covered < 0) return -Infinity;

  const held = suits.slice();
  if (dropped !== KEEP_ALL) held[suitOf(cards[dropped])] ^= 1 << rankOf(cards[dropped]);
  const free = held.slice();
  for (let i = 0; i < cards.length; i++) if ((covered >> i) & 1) free[suitOf(cards[i])] ^= 1 << rankOf(cards[i]);

  const outs = [0, 0, 0, 0];
  let deadwood = 0;
  let turn = 0;
  for (let i = 0; i < cards.length; i++) {
    if (i === dropped || (covered >> i) & 1) continue;
    const outCount = turnsLeft > 0 ? addOuts(cards[i], held, free, unseen, outs) : 0;
    const shed = turn++ < turnsLeft ? weights.shed : 1;
    deadwood += points[i] * shed * miss[outCount];
  }

  let value = -weights.deadwood * deadwood;
  if (isSafe) return value;
  if (covered === 0) value -= weights.mom * miss[countCards(outs)];
  if (turnsLeft > 0 && popcount(covered) >= NEAR_U) {
    const kept = cards.filter((_, i) => i !== dropped);
    value += weights.u * (1 - miss[countWinningCards(kept, held, eaten, unseen)]);
  }
  return value;
}

/** Số cách mà các lá chưa thấy ghép với lá `card` thành phỏm. */
function countPartners(card, unseen) {
  const rank = rankOf(card);
  const sameRank = countRank(unseen, rank);
  const around = ((unseen[suitOf(card)] << 2) >> rank) & 0b11011;
  const runs =
    Number((around & 0b00011) === 0b00011) +
    Number((around & 0b01010) === 0b01010) +
    Number((around & 0b11000) === 0b11000);
  return (sameRank * (sameRank - 1)) / 2 + runs;
}

/** Những điều chung cho mọi lá định đánh: số lượt còn lại, lá chưa thấy, giá phải trả nếu bị ăn. */
function contextFor(state, seat, weights) {
  const unseen = unseenMasks(state.revealed, state.hands[seat]);
  const unseenCount = Math.max(1, countCards(unseen));
  const turnsLeft = Math.floor(state.stock.length / state.players);
  const next = nextSeat(state, seat);
  const density = Math.min(1, state.hands[next].length / unseenCount);
  const price = eatPrice(state.eatCount[next], state.layOrder.includes(seat)) + weights.eatBoost;
  return {
    turnsLeft,
    unseen,
    isSafe: hasMeldOnTable(state, seat),
    weights,
    /** miss[n]: xác suất không gặp lá nào trong n lá đang chờ. */
    miss: powersOf(1 - Math.min(0.9, (weights.reach * turnsLeft) / unseenCount)),
    /** dodge[n]: xác suất người kế tiếp không có cặp nào trong n cặp ăn được lá đánh ra. */
    dodge: powersOf(1 - density * density),
    eatenCost: state.stock.length === 0 ? 0 : weights.danger * price,
  };
}

/** Chấm mọi lá có thể đánh từ `hand`, trả về [{ card, score }]. */
function scoreDiscards(hand, eaten, context, noise) {
  const study = studyHand(hand, eaten);
  const { dodge, eatenCost, unseen } = context;
  const scored = [];
  for (const card of hand) {
    if (eaten.includes(card)) continue;
    const value = handValue(study, study.cards.indexOf(card), context);
    // Bỏ lá này thì các lá đã ăn không còn đủ phỏm: không được đánh.
    if (value === -Infinity) continue;
    const score = value - eatenCost * (1 - dodge[countPartners(card, unseen)]);
    scored.push({ card, score: score + (noise ? noise() : 0) });
  }
  return scored;
}

const highest = (scored) => scored.reduce((best, item) => (item.score > best.score ? item : best));

function prefersEating(state, weights) {
  const seat = state.turn;
  const { card, isLast } = state.offered;
  const hand = state.hands[seat];
  const eaten = state.eaten[seat];
  const context = contextFor(state, seat, weights);
  const options = scoreDiscards([...hand, card], [...eaten, card], context, null);
  if (options.length === 0) return true;
  const price = eatPrice(state.eatCount[seat], isLast);
  return price + highest(options).score >= handValue(studyHand(hand, eaten), KEEP_ALL, context);
}

/** Nước đi theo trực giác. `noise` là hàm trả về nhiễu cộng vào điểm từng lá. */
export function intuitiveAction(state, { weights = WEIGHTS, noise = null } = {}) {
  if (state.phase === PHASE.DRAW) {
    return { type: canEat(state) && prefersEating(state, weights) ? 'eat' : 'draw' };
  }
  if (state.phase === PHASE.LAY) return legalActions(state)[0];

  if (isFinalTurn(state)) {
    const [send] = legalSends(state);
    if (send) return send;
  }
  const seat = state.turn;
  const scored = scoreDiscards(state.hands[seat], state.eaten[seat], contextFor(state, seat, weights), noise);
  return { type: 'discard', card: highest(scored).card };
}

/** Điểm trực giác của các lá có thể đánh, tốt nhất đứng trước. */
export function rankDiscards(state, weights = WEIGHTS) {
  const seat = state.turn;
  return scoreDiscards(state.hands[seat], state.eaten[seat], contextFor(state, seat, weights), null).sort(
    (a, b) => b.score - a.score,
  );
}
