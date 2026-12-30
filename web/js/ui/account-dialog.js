import { button, h } from '../dom.js';
import { post } from '../api.js';
import { refreshSession, session } from '../session.js';

const MODES = {
  guest: {
    title: 'Bạn tên gì?',
    note: 'Vào chơi ngay, chưa cần mật khẩu. Có thể lưu tài khoản sau.',
    submit: 'Vào chơi',
    path: '/auth/guest',
    others: ['login', 'register'],
  },
  login: {
    title: 'Đăng nhập',
    submit: 'Đăng nhập',
    path: '/auth/login',
    hasPassword: true,
    others: ['register', 'guest'],
  },
  register: {
    title: 'Tạo tài khoản',
    note: 'Để giữ Elo, lịch sử ván và có tên trên bảng xếp hạng.',
    submit: 'Tạo tài khoản',
    path: '/auth/register',
    hasPassword: true,
    others: ['login'],
  },
};
const SWITCH_LABELS = { guest: 'Chơi thử không cần mật khẩu', login: 'Đã có tài khoản', register: 'Tạo tài khoản' };

function form(mode, { onDone, onSwitch }) {
  const { title, note, submit, path, hasPassword, others } = MODES[mode];
  const isUpgrade = mode === 'register' && session.user?.isGuest;
  const error = h('p', { class: 'form-error', role: 'alert' });
  const send = h('button', { class: 'button button--primary', type: 'submit' }, submit);

  const onSubmit = async (event) => {
    event.preventDefault();
    const { name, password } = event.target.elements;
    send.disabled = true;
    error.textContent = '';
    try {
      await post(path, { name: name.value, password: password?.value });
      await refreshSession();
      onDone();
    } catch (problem) {
      error.textContent = problem.message;
      send.disabled = false;
    }
  };

  return h(
    'form',
    { class: 'account-form', onSubmit },
    h('h2', { id: 'account-title' }, isUpgrade ? 'Lưu tài khoản' : title),
    note && h('p', { class: 'muted' }, isUpgrade ? 'Elo và các ván đã chơi được giữ nguyên.' : note),
    h(
      'label',
      { class: 'field' },
      'Tên',
      h('input', {
        class: 'input',
        name: 'name',
        required: true,
        minlength: 2,
        maxlength: 20,
        autocomplete: hasPassword ? 'username' : 'nickname',
        value: isUpgrade ? session.user.name : '',
      }),
    ),
    hasPassword &&
      h(
        'label',
        { class: 'field' },
        'Mật khẩu (ít nhất 8 ký tự)',
        h('input', {
          class: 'input',
          name: 'password',
          type: 'password',
          required: true,
          minlength: 8,
          maxlength: 128,
          autocomplete: mode === 'login' ? 'current-password' : 'new-password',
        }),
      ),
    error,
    send,
    h(
      'div',
      { class: 'account-form__switch' },
      others
        .filter((other) => !(other === 'guest' && session.user))
        .map((other) => button(SWITCH_LABELS[other], () => onSwitch(other), { kind: 'button--quiet button--small' })),
    ),
  );
}

/** Mở hộp thoại tài khoản. Kết thúc khi xong hoặc khi người dùng đóng lại. */
export function askForUser(startMode) {
  return new Promise((resolve) => {
    const dialog = h('dialog', { 'aria-labelledby': 'account-title' });
    const show = (mode) => {
      dialog.replaceChildren(form(mode, { onDone: () => dialog.close(), onSwitch: show }));
      dialog.querySelector('input').focus();
    };
    dialog.addEventListener('click', (event) => event.target === dialog && dialog.close());
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve();
    });
    document.body.append(dialog);
    dialog.showModal();
    show(startMode);
  });
}
