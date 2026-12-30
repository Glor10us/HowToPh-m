import { button, h } from '../dom.js';

/** Hỏi lại trước một việc khó quay lui. Trả về true nếu người dùng đồng ý. */
export function confirmAction({ title, body, accept }) {
  return new Promise((resolve) => {
    let isAccepted = false;
    const finish = (value) => () => {
      isAccepted = value;
      dialog.close();
    };
    const dialog = h(
      'dialog',
      { 'aria-labelledby': 'confirm-title' },
      h(
        'div',
        { class: 'stack' },
        h('h2', { id: 'confirm-title' }, title),
        h('p', null, body),
        h(
          'div',
          { class: 'row' },
          button(accept, finish(true), { kind: 'button--primary' }),
          button('Ở lại', finish(false), { autofocus: true }),
        ),
      ),
    );
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(isAccepted);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}
