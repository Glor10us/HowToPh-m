/** Các nút cho lượt của mình. Mọi nước đều lấy từ danh sách hợp lệ do server gửi. */
import { button, h } from '../dom.js';
import { cardLabel } from './cards.js';
import { eatPrice } from '#shared/rules.js';
import { sumPoints } from '#shared/cards.js';

const MAX_LAY_OPTIONS = 4;
const primary = { kind: 'button--primary' };

function drawActions({ legal, view, onPlay }) {
  const eat = legal.find(({ type }) => type === 'eat');
  const draw = legal.find(({ type }) => type === 'draw');
  const gain = eat && eatPrice(view.eatCount[view.turn], view.offered.isLast);
  return [
    eat && button(['Ăn ', cardLabel(view.offered.card), ` được ${gain} điểm`], () => onPlay(eat), primary),
    button('Bốc nọc', () => onPlay(draw), eat ? {} : primary),
  ];
}

/** Thường chỉ có một cách hạ; có nhiều cách thì ghi rõ từng phỏm để chọn. */
function layActions({ legal, view, onPlay }) {
  const leftover = ({ melds }) => `còn ${sumPoints(view.hand) - sumPoints(melds.flat())} điểm rác`;
  if (legal.length === 1) return [button(`Hạ phỏm, ${leftover(legal[0])}`, () => onPlay(legal[0]), primary)];
  return legal.slice(0, MAX_LAY_OPTIONS).map((action, index) => {
    const melds = action.melds.map((meld) => [meld.map(cardLabel), ', ']);
    return button(['Hạ ', melds, leftover(action)], () => onPlay(action), {
      kind: `button--wrap${index === 0 ? ' button--primary' : ''}`,
    });
  });
}

function discardActions({ legal, view, players, selected, onPlay, onSendAll }) {
  const sends = legal.filter(({ type }) => type === 'send');
  const discard = legal.find(({ type, card }) => type === 'discard' && card === selected);
  const ownSends = sends.filter(({ card }) => card === selected);
  const nameOf = (seat) => (seat === view.turn ? 'mình' : players[seat].name);
  return [
    sends.length > 0 && selected === null && button('Gửi hết lá gửi được', onSendAll, primary),
    ownSends.map((action) =>
      button(
        ['Gửi ', cardLabel(action.card), ` cho ${nameOf(view.table[action.meld].owner)}`],
        () => onPlay(action),
        primary,
      ),
    ),
    discard && button(['Đánh ', cardLabel(selected)], () => onPlay(discard), ownSends.length ? {} : primary),
    selected !== null &&
      !discard &&
      ownSends.length === 0 &&
      h('span', { class: 'muted' }, 'Lá này thuộc phỏm có lá ăn, không đánh được.'),
    selected === null &&
      sends.length === 0 &&
      h('span', { class: 'muted' }, 'Kéo lá bài lên chiếu để đánh, hoặc chạm để chọn.'),
  ];
}

const BUILDERS = { draw: drawActions, lay: layActions, discard: discardActions };

export function actionBar(props) {
  const { legal, view, isBusy, canHint, onHint } = props;
  const bar = h('div', { class: 'action-bar' });
  if (legal.length === 0) return bar;
  bar.append(...BUILDERS[view.phase](props).flat().filter(Boolean));
  if (canHint && legal.length > 1) bar.append(button('Gợi ý', onHint));
  if (isBusy) for (const control of bar.querySelectorAll('button')) control.disabled = true;
  return bar;
}
