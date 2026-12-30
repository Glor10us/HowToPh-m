/**
 * Suy đoán bài úp. Từ góc nhìn của một người chơi, A05 dựng ra nhiều "thế giới"
 * khả dĩ: bài của từng đối thủ và thứ tự nọc, khớp với mọi điều đã lộ trên bàn.
 *
 * Dấu hiệu được dùng:
 *  - lá đối thủ đã ăn cho biết họ có hai lá ghép cùng nó;
 *  - lá đối thủ đánh ra cho thấy họ ít có khả năng giữ các lá liên quan;
 *  - lá đối thủ không ăn cho thấy họ không có cặp ghép được với nó;
 *  - người đã hạ bài thì trên tay không còn phỏm, chưa ù nghĩa là chưa đủ phỏm.
 */
import { listCards, unseenMasks } from '../shared/bits.js';
import { rankOf, suitOf } from '../shared/cards.js';
import { canCover, hasMeld, isLinked, isMeld } from '../shared/melds.js';
import { HAND_SIZE } from '../shared/rules.js';

const SAME_RANK = 0.5;
const NEXT_RANK = 0.55;
const SKIP_RANK = 0.75;
/** Người chơi không phải lúc nào cũng ăn khi có thể, nên chỉ loại phần lớn thế giới như vậy. */
const DECLINE_TRUST = 0.8;
const ATTEMPTS = 10;
const MELD_ATTEMPTS = 500;
const EVEN_WEIGHTS = new Float64Array(52).fill(1);

function affinity(discarded, card) {
  if (rankOf(discarded) === rankOf(card)) return SAME_RANK;
  if (suitOf(discarded) !== suitOf(card)) return 1;
  const gap = Math.abs(rankOf(discarded) - rankOf(card));
  if (gap === 1) return NEXT_RANK;
  return gap === 2 ? SKIP_RANK : 1;
}

/** Bốc ngẫu nhiên có trọng số `count` lá ra khỏi `pool`, không hoàn lại. */
function drawWeighted(pool, weights, count, random) {
  return pool
    .map((card) => ({ card, key: -Math.log(1 - random()) / weights[card] }))
    .sort((a, b) => a.key - b.key)
    .slice(0, count)
    .map(({ card }) => card);
}

function partnerPairs(card, pool) {
  const linked = pool.filter((other) => isLinked(other, card));
  const pairs = [];
  for (let i = 0; i < linked.length; i++) {
    for (let j = i + 1; j < linked.length; j++) {
      if (isMeld([card, linked[i], linked[j]])) pairs.push([linked[i], linked[j]]);
    }
  }
  return pairs;
}

function pickWeightedPair(pairs, weights, random) {
  const total = pairs.reduce((sum, [a, b]) => sum + weights[a] * weights[b], 0);
  let mark = random() * total;
  for (const pair of pairs) {
    mark -= weights[pair[0]] * weights[pair[1]];
    if (mark <= 0) return pair;
  }
  return pairs[pairs.length - 1];
}

function readOpponent(view, seat) {
  const weights = new Float64Array(52).fill(1);
  const declined = [];
  for (const entry of view.log) {
    if (entry.seat !== seat) continue;
    if (entry.type === 'discard') {
      for (let card = 0; card < 52; card++) weights[card] *= affinity(entry.card, card);
    } else if (entry.type === 'draw' && entry.declined !== null) {
      declined.push(entry.declined);
    }
  }
  return {
    seat,
    weights,
    declined,
    eaten: view.eaten[seat],
    hasLaid: view.layOrder.includes(seat),
    handSize: view.handSizes[seat],
  };
}

function isPlausible(hand, opponent, random) {
  if (opponent.hasLaid) return !hasMeld(hand);
  if (canCover(hand, opponent.eaten, HAND_SIZE)) return false;
  return opponent.declined.every((card) => partnerPairs(card, hand).length === 0 || random() > DECLINE_TRUST);
}

/** Chọn hai lá ghép cho từng lá đối thủ đã ăn. Trả về `null` nếu các lựa chọn giẫm lên nhau. */
function guessMelds(opponents, pool, random) {
  const cores = new Map();
  let rest = pool;
  for (const { seat, eaten, weights } of opponents) {
    const core = eaten.slice();
    for (const card of eaten) {
      const pairs = partnerPairs(card, rest);
      if (pairs.length === 0) return null;
      const pair = pickWeightedPair(pairs, weights, random);
      core.push(...pair);
      rest = rest.filter((other) => !pair.includes(other));
    }
    cores.set(seat, core);
  }
  return { cores, rest };
}

/** Thêm các lá còn lại vào phần bài đã chắc của một đối thủ, ưu tiên cách khớp với dấu hiệu. */
function fillHand(opponent, core, pool, random) {
  let hand = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    hand = core.concat(drawWeighted(pool, opponent.weights, opponent.handSize - core.length, random));
    if (isPlausible(hand, opponent, random)) break;
  }
  return hand;
}

/** Trả về hàm sinh ngẫu nhiên một thế giới khớp với `view`. */
export function createWorldSampler(view, random) {
  const pool = listCards(unseenMasks(view.revealed, view.hand));
  const opponents = view.handSizes
    .map((_, seat) => seat)
    .filter((seat) => seat !== view.seat)
    .map((seat) => readOpponent(view, seat));

  const guessAllMelds = () => {
    for (let attempt = 0; attempt < MELD_ATTEMPTS; attempt++) {
      const guess = guessMelds(opponents, pool, random);
      if (guess) return guess;
    }
    throw new Error('Không dựng được thế giới khớp với bàn bài');
  };

  return () => {
    const melds = guessAllMelds();
    let { rest } = melds;
    const hands = [];
    hands[view.seat] = view.hand.slice();
    for (const opponent of opponents) {
      const hand = fillHand(opponent, melds.cores.get(opponent.seat), rest, random);
      hands[opponent.seat] = hand;
      rest = rest.filter((card) => !hand.includes(card));
    }
    return toState(view, { hands, stock: drawWeighted(rest, EVEN_WEIGHTS, view.stockSize, random) });
  };
}

function toState(view, { hands, stock }) {
  return {
    players: view.players,
    dealer: view.dealer,
    turn: view.turn,
    phase: view.phase,
    hands,
    stock,
    eaten: view.eaten.map((cards) => cards.slice()),
    eatCount: view.eatCount.slice(),
    discards: view.discards.map((cards) => cards.slice()),
    table: view.table.map(({ owner, cards }) => ({ owner, cards: cards.slice() })),
    layOrder: view.layOrder.slice(),
    offered: view.offered && { ...view.offered },
    eatDelta: view.eatDelta.slice(),
    revealed: view.revealed.slice(),
    acted: view.acted.slice(),
    result: null,
    log: null,
  };
}
