import { h, link } from '../dom.js';

/** Thay cả trang bằng lời báo lỗi và một lối đi tiếp. */
export function showFailure(root, { title, message, action = link('Về trang chủ', '/', 'button--primary') }) {
  root.className = 'page page--narrow';
  root.replaceChildren(
    h(
      'section',
      { class: 'panel stack' },
      h('h1', null, title),
      h('p', null, message),
      h('div', { class: 'row' }, action),
    ),
  );
}
