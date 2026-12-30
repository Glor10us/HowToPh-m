/** Bài trên tay của mình, xếp sẵn theo phỏm, cạ và lá lẻ. Chạm để chọn, kéo lên chiếu để đánh. */
import { h } from '../dom.js';
import { cardFace, fan } from './cards.js';
import { groupHand } from '#shared/melds.js';

/** Ngón tay phải đi quá chừng này điểm ảnh mới tính là kéo, dưới mức đó vẫn là chạm. */
const DRAG_START_PX = 10;
/** Kéo lá bài lên cao hơn chừng này phần chiều cao của nó rồi thả là đánh. */
const DROP_HEIGHT = 0.6;

/**
 * Cho phép kéo một lá. `drag`: { onStart(card), onDrop(card, meld), onCancel() }, trong đó `meld` là số thứ tự
 * phỏm nằm dưới ngón tay, `null` nếu thả trên chiếu trống.
 */
function makeDraggable(element, card, { onStart, onDrop, onCancel }) {
  let origin = null;
  let isDragging = false;

  const finish = (event, isDropped) => {
    if (!origin) return;
    const height = element.offsetHeight;
    const lift = origin.y - event.clientY;
    origin = null;
    if (!isDragging) return;
    const under = document.elementFromPoint(event.clientX, event.clientY);
    const meld = under?.closest('.meld--open')?.dataset.meld;
    element.classList.remove('card--dragged');
    if (isDropped && (meld !== undefined || lift > height * DROP_HEIGHT))
      onDrop(card, meld === undefined ? null : Number(meld));
    else onCancel();
  };

  element.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    origin = { x: event.clientX, y: event.clientY };
    isDragging = false;
  });
  element.addEventListener('pointermove', (event) => {
    if (!origin) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    if (!isDragging) {
      if (Math.hypot(dx, dy) < DRAG_START_PX) return;
      isDragging = true;
      element.setPointerCapture(event.pointerId);
      element.classList.add('card--dragged');
      onStart(card);
    }
    element.style.translate = `${dx}px ${dy}px`;
  });
  element.addEventListener('pointerup', (event) => finish(event, true));
  element.addEventListener('pointercancel', (event) => finish(event, false));
  // Kéo xong trình duyệt vẫn báo một lần bấm, đừng coi đó là chạm để chọn.
  element.addEventListener('click', (event) => isDragging && event.stopImmediatePropagation(), { capture: true });
}

export function handView({ cards, eaten, selected, canSelect, hinted, onTap, drag }) {
  const { melds, pairs, singles } = groupHand(cards, eaten);
  const draw = (card) => {
    const className = [eaten.includes(card) && 'card--eaten', card === hinted && 'card--fresh']
      .filter(Boolean)
      .join(' ');
    if (!canSelect) return cardFace(card, { className });
    const element = cardFace(card, {
      className,
      'aria-pressed': String(card === selected),
      onClick: (event) => onTap(card, event.timeStamp),
    });
    makeDraggable(element, card, drag);
    return element;
  };
  const loose = [...pairs.flat(), ...singles];
  // Số lá và số nhóm để CSS tính độ chồng sao cho bài luôn vừa màn hình.
  const groups = melds.length + (loose.length > 0 ? 1 : 0);
  return h(
    'div',
    {
      class: 'hand',
      role: 'group',
      'aria-label': 'Bài của bạn',
      style: { '--groups': groups, '--covered': Math.max(1, cards.length - groups) },
    },
    melds.map((meld) => h('div', { class: 'hand__meld' }, fan(meld.map(draw)))),
    loose.length > 0 && fan(loose.map(draw)),
  );
}
