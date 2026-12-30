/**
 * Tìm và sắp xếp phỏm trong bài trên tay.
 *
 * Phỏm là 3–4 lá cùng số, hoặc từ 3 lá liên tiếp cùng chất (A chỉ đứng trước 2).
 * Mỗi phỏm chứa tối đa một lá ăn được, và mọi lá ăn được đều phải nằm trong phỏm.
 *
 * Bên trong, một nhóm lá được biểu diễn bằng bitmask theo vị trí trong mảng bài,
 * nhờ vậy engine có thể gọi các hàm này hàng triệu lần khi giả lập.
 */
import { lowestBit, popcount, suitMasks } from './bits.js';
import { byRank, pointsOf, rankOf, suitOf } from './cards.js';

const NO_MELDS = [];
/** Vị trí của từng lá trong mảng bài đang xét. Chỉ đọc với những lá có trong mảng đó. */
const slots = new Uint8Array(52);

/** Các số có từ ba lá trở lên. */
const tripleRanks = ([a, b, c, d]) => (a & b & (c | d)) | (c & d & (a | b));
/** Các số mở đầu một dãy ba lá liên tiếp trong một chất. */
const runStarts = (suit) => suit & (suit >> 1) & (suit >> 2);

/** Bitmask của mọi phỏm có thể ghép từ `cards`. */
function meldMasks(cards) {
  const suits = suitMasks(cards);
  const triples = tripleRanks(suits);
  if (!(triples | runStarts(suits[0]) | runStarts(suits[1]) | runStarts(suits[2]) | runStarts(suits[3])))
    return NO_MELDS;

  const melds = [];
  for (let i = 0; i < cards.length; i++) slots[cards[i]] = i;
  for (let rest = triples; rest; rest &= rest - 1) {
    const rank = lowestBit(rest);
    let all = 0;
    for (let suit = 0; suit < 4; suit++) if ((suits[suit] >> rank) & 1) all |= 1 << slots[rank * 4 + suit];
    melds.push(all);
    if (popcount(all) === 4) for (let suit = 0; suit < 4; suit++) melds.push(all & ~(1 << slots[rank * 4 + suit]));
  }
  for (let suit = 0; suit < 4; suit++) {
    for (let rest = runStarts(suits[suit]); rest; rest &= rest - 1) {
      let rank = lowestBit(rest);
      let run = (1 << slots[rank * 4 + suit]) | (1 << slots[rank * 4 + 4 + suit]);
      for (rank += 2; (suits[suit] >> rank) & 1; rank++) {
        run |= 1 << slots[rank * 4 + suit];
        melds.push(run);
      }
    }
  }
  return melds;
}

const hasAtMostOneBit = (mask) => (mask & (mask - 1)) === 0;

function maskOf(cards, subset) {
  let mask = 0;
  for (const card of subset) mask |= 1 << cards.indexOf(card);
  return mask;
}

const pick = (cards, mask) => cards.filter((_, i) => mask & (1 << i));

function usableMelds(cards, eatenMask) {
  const masks = meldMasks(cards);
  return eatenMask === 0 ? masks : masks.filter((mask) => hasAtMostOneBit(mask & eatenMask));
}

/** Duyệt mọi bộ phỏm rời nhau phủ hết các lá ăn được. */
function visitArrangements(masks, eatenMask, visit) {
  const chosen = [];
  const walk = (from, covered) => {
    if ((eatenMask & ~covered) === 0) visit(chosen, covered);
    for (let i = from; i < masks.length; i++) {
      if (masks[i] & covered) continue;
      chosen.push(masks[i]);
      walk(i + 1, covered | masks[i]);
      chosen.pop();
    }
  };
  walk(0, 0);
}

function collectCoverings(masks, from, covered, eatenMask, found) {
  if ((eatenMask & ~covered) === 0) found.push(covered);
  for (let i = from; i < masks.length; i++) {
    if (!(masks[i] & covered)) collectCoverings(masks, i + 1, covered | masks[i], eatenMask, found);
  }
  return found;
}

/**
 * Phần bài nằm trong phỏm của mọi cách xếp, mỗi cách là một bitmask theo vị trí trong `cards`.
 * Có cả cách không xếp phỏm nào, trừ khi còn lá ăn phải giữ. Rỗng nếu không xếp nổi các lá ăn.
 */
export function coverings(cards, eaten) {
  const eatenMask = eaten.length ? maskOf(cards, eaten) : 0;
  return collectCoverings(usableMelds(cards, eatenMask), 0, 0, eatenMask, []);
}

export function weightOf(mask, weights) {
  let total = 0;
  for (let rest = mask; rest; rest &= rest - 1) total += weights[lowestBit(rest)];
  return total;
}

/**
 * Cách xếp phỏm để lại ít điểm rác nhất.
 * Trả về `null` nếu không thể xếp được mọi lá ăn vào phỏm.
 */
export function bestArrangement(cards, eaten = []) {
  const eatenMask = eaten.length ? maskOf(cards, eaten) : 0;
  const weights = cards.map(pointsOf);
  let best = null;
  let bestWeight = -1;
  visitArrangements(usableMelds(cards, eatenMask), eatenMask, (chosen, covered) => {
    const weight = weightOf(covered, weights);
    if (weight > bestWeight) {
      bestWeight = weight;
      best = { chosen: chosen.slice(), covered };
    }
  });
  if (!best) return null;
  return {
    melds: best.chosen.map((mask) => pick(cards, mask).sort(byRank)),
    free: pick(cards, ~best.covered),
  };
}

/** Số lá nhiều nhất có thể nằm trong phỏm, hoặc -1 nếu không xếp nổi các lá ăn. */
export const maxCovered = (cards, eaten = []) => Math.max(-1, ...coverings(cards, eaten).map(popcount));

/** Có xếp được ít nhất `count` lá vào phỏm hay không. */
export function canCover(cards, eaten, count) {
  const eatenMask = eaten.length ? maskOf(cards, eaten) : 0;
  const melds = usableMelds(cards, eatenMask);
  // Gộp mọi phỏm lại mà vẫn thiếu lá thì khỏi thử từng cách xếp.
  if (popcount(melds.reduce((all, mask) => all | mask, 0)) < count) return false;
  return collectCoverings(melds, 0, 0, eatenMask, []).some((covered) => popcount(covered) >= count);
}

export const hasMeld = (cards) => meldMasks(cards).length > 0;

/** Mọi lá ăn được có nằm trọn trong các phỏm rời nhau hay không. */
export const coversEaten = (cards, eaten) => eaten.length === 0 || coverings(cards, eaten).length > 0;

/**
 * Các cách hạ bài đáng cân nhắc, ít rác nhất đứng trước.
 * Bỏ những cách hạ thiếu lá so với một cách khác.
 */
export function arrangements(cards, eaten = []) {
  const eatenMask = eaten.length ? maskOf(cards, eaten) : 0;
  const weights = cards.map(pointsOf);
  const found = [];
  visitArrangements(usableMelds(cards, eatenMask), eatenMask, (chosen, covered) => {
    if (chosen.length) found.push({ masks: chosen.slice(), covered });
  });
  return found
    .filter((a) => !found.some((b) => b.covered !== a.covered && (a.covered & ~b.covered) === 0))
    .sort((a, b) => weightOf(b.covered, weights) - weightOf(a.covered, weights) || a.masks.length - b.masks.length)
    .map(({ masks }) => masks.map((mask) => pick(cards, mask).sort(byRank)));
}

export function isMeld(cards) {
  if (cards.length < 3) return false;
  const sorted = [...cards].sort(byRank);
  const sameRank = sorted.every((card) => rankOf(card) === rankOf(sorted[0]));
  const isRun = sorted.every((card, i) => card === sorted[0] + i * 4);
  return sameRank || isRun;
}

/** Lá `card` có gửi được vào phỏm `meld` hay không. `meld` đã xếp tăng dần. */
export function canExtend(meld, card) {
  if (rankOf(meld[0]) === rankOf(meld[1])) return rankOf(card) === rankOf(meld[0]);
  return card === meld[0] - 4 || card === meld[meld.length - 1] + 4;
}

/** Hai lá là một cạ nếu chỉ cần thêm một lá nữa là thành phỏm. */
export function isLinked(a, b) {
  if (rankOf(a) === rankOf(b)) return true;
  return suitOf(a) === suitOf(b) && Math.abs(rankOf(a) - rankOf(b)) <= 2;
}

/** Bài không có lấy một cạ nào (ù khan). */
export function hasNoLinks(cards) {
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) if (isLinked(cards[i], cards[j])) return false;
  }
  return true;
}

/** Xếp bài trên tay cho dễ nhìn: phỏm, rồi cạ, rồi lá lẻ. */
export function groupHand(cards, eaten = []) {
  const { melds, free } = bestArrangement(cards, eaten) ?? { melds: [], free: cards };
  const rest = [...free].sort(byRank);
  const groups = [];
  while (rest.length) {
    const group = [rest.shift()];
    for (let i = 0; i < rest.length;) {
      if (group.some((card) => isLinked(card, rest[i]))) group.push(...rest.splice(i, 1));
      else i++;
    }
    groups.push(group);
  }
  const isPair = (group) => group.length > 1;
  return {
    melds,
    pairs: groups.filter(isPair),
    singles: groups.filter((group) => !isPair(group)).flat(),
  };
}
