/** Vẽ bàn chơi. Dùng chung cho bàn đang đánh, phòng chờ và trang xem lại. */
import { h, svg } from '../dom.js';
import { deltaClass, formatDelta } from '../format.js';
import { levelOf } from '../session.js';
import { cardBack, cardFace, fan, withCardLabels } from './cards.js';
import { byRank } from '#shared/cards.js';
import { groupHand } from '#shared/melds.js';

const POSITIONS = {
  1: ['me'],
  2: ['me', 'top'],
  3: ['me', 'right', 'left'],
  4: ['me', 'right', 'top', 'left'],
};
const AVATAR_COLORS = ['#3c6f4c', '#8a4a1f', '#2f5f8a', '#7a3560'];

export const positionOf = (seat, mySeat, players) => POSITIONS[players][(seat - mySeat + players) % players];

const motif = () =>
  svg(
    'svg',
    {
      class: 'mat__motif',
      viewBox: '0 0 200 120',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 4,
      'aria-hidden': 'true',
    },
    svg('path', { d: 'M100 6 194 60 100 114 6 60Z' }),
    svg('path', { d: 'M100 22 166 60 100 98 34 60Z' }),
    svg('path', { d: 'M100 40 134 60 100 80 66 60Z', fill: 'currentColor' }),
  );

export const createMat = (...children) => h('section', { class: 'mat', 'aria-label': 'Bàn chơi' }, motif(), children);

/** Chữ "A05" được ẩn trên điện thoại để dòng phụ vừa bảng tên. */
const byEngine = (text) => [h('span', { class: 'plate__engine' }, 'A05 '), text];

/** Dòng phụ trên bảng tên: cấp độ nếu là bot, Elo nếu là người. */
export function playerNote({ level, elo, isAuto }) {
  if (isAuto) return byEngine('đánh thay');
  return h('span', { class: 'plate__rank' }, level ? byEngine(levelOf(level).name) : `Elo ${elo}`);
}

/** Bảng tên của một người, `note` là dòng phụ. `timer`: { left, total } tính bằng mili giây. */
export function plate({ name, note, index = 0, isTurn, isOnline = true, total, timer, bubble }) {
  const avatar = h(
    'span',
    {
      class: `avatar${timer ? ' avatar--timer' : ''}${isOnline ? '' : ' avatar--offline'}`,
      style: { '--avatar': AVATAR_COLORS[index % AVATAR_COLORS.length] },
      'aria-hidden': 'true',
    },
    name[0].toUpperCase(),
  );
  if (timer) {
    const spent = 1 - timer.left / timer.total;
    avatar.animate({ '--elapsed': [spent, 1] }, { duration: timer.left, fill: 'forwards' });
  }
  return h(
    'div',
    { class: `plate${isTurn ? ' plate--turn' : ''}`, dataset: { anchor: 'plate' } },
    avatar,
    h(
      'div',
      { class: 'plate__info' },
      h('div', { class: 'plate__name' }, name),
      h(
        'div',
        { class: 'plate__detail num' },
        h('span', null, note),
        total !== undefined && h('strong', { class: deltaClass(total) }, `${formatDelta(total)} điểm`),
      ),
    ),
    bubble && h('div', { class: 'bubble' }, bubble),
  );
}

const pile = (kind, label, content, dataset) =>
  h('div', { class: `pile pile--${kind}`, dataset }, label && h('span', { class: 'pile__label' }, label), content);

const NO_HIGHLIGHT = new Map();

function openHand(cards, eaten, highlight) {
  const { melds, pairs, singles } = groupHand(cards, eaten);
  return [...melds, ...pairs, singles]
    .flat()
    .map((card) =>
      cardFace(card, { mini: true, className: highlight.get(card) ?? (eaten.includes(card) ? 'card--eaten' : '') }),
    );
}

/**
 * Phần bài của một chỗ ngồi:
 *  - `hand`: bài ngửa, hoặc `null` để chỉ hiện `handSize` lá úp;
 *  - `melds`: [{ index, cards, onClick }], có `onClick` khi gửi được bài vào;
 *  - `highlight`: Map từ lá bài sang lớp CSS làm nổi lá đó.
 */
export function seatCards({ hand, handSize, eaten, discards, melds, highlight = NO_HIGHLIGHT }) {
  return h(
    'div',
    { class: 'seat__cards' },
    hand && hand.length > 0 && pile('hand', null, fan(openHand(hand, eaten, highlight))),
    !hand && handSize > 0 && pile('backs', null, fan(Array.from({ length: handSize }, () => cardBack(true)))),
    !hand &&
      eaten.length > 0 &&
      pile('eaten', 'Đã ăn', fan(eaten.map((card) => cardFace(card, { mini: true, className: 'card--eaten' })))),
    melds.map(({ index, cards, onClick }) => {
      const cardsNode = fan([...cards].sort(byRank).map((card) => cardFace(card, { mini: true })));
      return pile(
        'meld',
        'Phỏm',
        onClick
          ? h('button', { type: 'button', class: 'meld-target', 'aria-label': 'Gửi vào phỏm này', onClick }, cardsNode)
          : cardsNode,
        index !== undefined && { meld: index },
      );
    }),
    discards.length > 0 &&
      pile(
        'discards',
        'Đã đánh',
        fan(discards.map((card) => cardFace(card, { mini: true, className: highlight.get(card) ?? '' }))),
      ),
  );
}

export const seat = (position, ...children) =>
  h('div', { class: `seat seat--${position}`, dataset: { seat: position } }, children);

export function centerPile({ stockSize, status, onDraw }) {
  const props = {
    class: `stock${onDraw ? ' stock--active' : ''}`,
    dataset: { anchor: 'stock' },
    'aria-label': `Nọc còn ${stockSize} lá`,
  };
  const content = [cardBack(), h('span', { class: 'stock__count num' }, stockSize)];
  return h(
    'div',
    { class: 'center' },
    onDraw
      ? h('button', { type: 'button', onClick: onDraw, ...props }, content)
      : h('div', { role: 'img', ...props }, content),
    h('p', { class: 'center__status', 'aria-live': 'polite' }, withCardLabels(status)),
  );
}

/** Lá mới xuất hiện bay ra từ nọc hoặc từ người vừa đánh. */
export function originOf(element) {
  const seatNode = element.closest('.seat');
  const isOwnHand = !seatNode || element.closest('.pile--hand');
  return isOwnHand ? document.querySelector('[data-anchor="stock"]') : seatNode.querySelector('[data-anchor="plate"]');
}
