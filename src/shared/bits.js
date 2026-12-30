/** Tập lá bài dạng bốn bitmask 13 bit, mỗi chất một số. Dùng trong các vòng lặp nóng khi giả lập. */
import { rankOf, suitOf } from './cards.js';

const FULL_SUIT = 0x1fff;

export function popcount(value) {
  let v = value - ((value >> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >> 2) & 0x33333333);
  return (((v + (v >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24;
}

/** Vị trí của bit thấp nhất đang bật. */
export const lowestBit = (value) => 31 - Math.clz32(value & -value);

export function suitMasks(cards) {
  const masks = [0, 0, 0, 0];
  for (let i = 0; i < cards.length; i++) masks[suitOf(cards[i])] |= 1 << rankOf(cards[i]);
  return masks;
}

export const countCards = (masks) => popcount(masks[0]) + popcount(masks[1]) + popcount(masks[2]) + popcount(masks[3]);

/** Những lá chưa lộ và cũng không nằm trên tay người đang xét. */
export function unseenMasks(revealed, hand) {
  const own = suitMasks(hand);
  return own.map((mask, suit) => FULL_SUIT & ~mask & ~revealed[suit]);
}

/** Số lá cùng số `rank` có trong tập. */
export function countRank(masks, rank) {
  return ((masks[0] >> rank) & 1) + ((masks[1] >> rank) & 1) + ((masks[2] >> rank) & 1) + ((masks[3] >> rank) & 1);
}

export function listCards(masks) {
  const cards = [];
  for (let suit = 0; suit < 4; suit++) {
    for (let rest = masks[suit]; rest; rest &= rest - 1) cards.push(lowestBit(rest) * 4 + suit);
  }
  return cards;
}
