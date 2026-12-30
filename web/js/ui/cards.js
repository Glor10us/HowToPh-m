import { h, svg } from '../dom.js';
import { cardName, isRed, rankOf, RANKS, SUIT_KEYS, SUIT_NAMES, suitOf } from '#shared/cards.js';

const suitIcon = (card) =>
  svg('svg', { 'aria-hidden': 'true' }, svg('use', { href: `#suit-${SUIT_KEYS[suitOf(card)]}` }));

const spokenName = (card) => `${RANKS[rankOf(card)]} ${SUIT_NAMES[suitOf(card)]}`;

/**
 * Vẽ một lá ngửa. Có `onClick` thì là nút bấm.
 * `track` gắn mã lá bài để chuyển động theo lá giữa hai lần vẽ.
 */
export function cardFace(card, { mini = false, className = '', onClick, track = true, ...props } = {}) {
  const classes = ['card', mini && 'card--mini', isRed(card) && 'card--red', className].filter(Boolean).join(' ');
  return h(
    onClick ? 'button' : 'div',
    {
      class: classes,
      ...(onClick ? { type: 'button', onClick } : { role: 'img' }),
      'aria-label': spokenName(card),
      dataset: track ? { card } : {},
      ...props,
    },
    h('span', { class: 'card__index' }, RANKS[rankOf(card)], suitIcon(card)),
    h('span', { class: 'card__suit' }, suitIcon(card)),
  );
}

export const cardBack = (mini = false) =>
  h('div', { class: `card card--back${mini ? ' card--mini' : ''}`, 'aria-hidden': 'true' });

export const fan = (nodes) => h('div', { class: 'fan' }, nodes);

/** Tên lá bài trong câu chữ, có biểu tượng chất vẽ bằng SVG. */
export const cardLabel = (card) =>
  h('span', { class: `card-name${isRed(card) ? ' card-name--red' : ''}` }, RANKS[rankOf(card)], suitIcon(card));

/** Thay các tên lá như "7♥" trong một câu bằng nhãn có màu. */
export function withCardLabels(text) {
  return text.split(/((?:10|[2-9AJQK])[♠♣♦♥])/).map((part) => {
    const card = CARDS_BY_NAME.get(part);
    return card === undefined ? part : cardLabel(card);
  });
}

const CARDS_BY_NAME = new Map(Array.from({ length: 52 }, (_, card) => [cardName(card), card]));
