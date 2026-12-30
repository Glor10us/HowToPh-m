import { h } from '../dom.js';

/**
 * Nút xổ ra danh sách. Tự đóng khi chọn một mục hoặc bấm ra ngoài.
 * `onToggle` giúp nơi gọi nhớ trạng thái mở nếu phải vẽ lại.
 */
export function dropdown({ label, items, className = '', isOpen = false, onToggle }) {
  return h(
    'details',
    { class: `dropdown ${className}`.trim(), open: isOpen, onToggle: (event) => onToggle?.(event.currentTarget.open) },
    h('summary', { class: 'button button--small' }, label),
    h('div', { class: 'dropdown__menu' }, items),
  );
}

document.addEventListener('click', ({ target }) => {
  for (const menu of document.querySelectorAll('.dropdown[open]')) {
    if (!menu.contains(target) || target.closest('.dropdown__menu')) menu.open = false;
  }
});
