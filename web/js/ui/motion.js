/** Cho lá bài trượt từ chỗ cũ sang chỗ mới sau mỗi lần vẽ lại. */
const DURATION = 320;
const EASING = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const centerOf = ({ left, top, width, height }) => ({ x: left + width / 2, y: top + height / 2, width });

function measure(root) {
  const places = new Map();
  for (const element of root.querySelectorAll('[data-card]'))
    places.set(element.dataset.card, centerOf(element.getBoundingClientRect()));
  return places;
}

/**
 * Gọi `draw` để vẽ lại `root` rồi tạo chuyển động.
 * `originOf(element)` cho biết lá mới xuất hiện bay ra từ phần tử nào.
 */
export function animateCards(root, draw, originOf) {
  if (reducedMotion.matches || document.hidden) {
    draw();
    return;
  }
  const before = measure(root);
  draw();
  if (before.size === 0) return;
  for (const element of root.querySelectorAll('[data-card]')) {
    const source = originOf(element);
    const from = before.get(element.dataset.card) ?? (source && centerOf(source.getBoundingClientRect()));
    if (!from || from.width === 0) continue;
    const to = centerOf(element.getBoundingClientRect());
    const dx = from.x - to.x;
    const dy = from.y - to.y;
    if (Math.abs(dx) + Math.abs(dy) < 2) continue;
    element.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width})`, zIndex: 5 },
        { transform: 'none', zIndex: 5 },
      ],
      { duration: DURATION, easing: EASING },
    );
  }
}
