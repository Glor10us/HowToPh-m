import { button, h, icon, iconButton, link } from './dom.js';
import { navigate, route, startRouter } from './router.js';
import { syncGames } from './library.js';
import { logout, onSessionChange, refreshSession, session } from './session.js';
import showGame from './pages/game.js';
import showHome from './pages/home.js';
import showLab from './pages/lab.js';
import showProfile from './pages/profile.js';
import showRank from './pages/rank.js';
import showRoom, { showPractice } from './pages/room.js';
import showRules from './pages/rules.js';
import { askForUser } from './ui/account-dialog.js';
import { dropdown } from './ui/dropdown.js';
import { attempt, toast } from './ui/toast.js';
import { soundButton } from './ui/sound.js';

route('/', showHome);
route('/room/:code', showRoom);
route('/practice', showPractice);
route('/game/:id', showGame);
route('/lab', showLab);
route('/rank', showRank);
route('/rules', showRules);
route('/profile/:id', showProfile);

const NAV = [
  [
    '/',
    'Chơi',
    'M8 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM13 8.5l3 3.5-3 3.5-3-3.5 3-3.5ZM3 7v10',
  ],
  ['/lab', 'Giả lập', 'M9 3h6M10 3v6l-5.5 9.2A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.8L14 9V3M7.5 15h9'],
  ['/rank', 'Xếp hạng', 'M9 20V6h6v14M9 12H4v8h16v-5h-5'],
  ['/rules', 'Luật', 'M12 6.5C10 5 7 4.5 4 5v13.5c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5ZM12 6.5V20'],
];
const ICONS = {
  sun: 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z',
};

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('theme', next);
  drawNavigation();
}

function accountControls() {
  const { user } = session;
  if (!user) return button('Đăng nhập', () => askForUser('login'), { kind: 'button--small' });
  return dropdown({
    className: 'account',
    label: [h('span', { class: 'account__name' }, user.name), h('span', { class: 'num muted account__elo' }, user.elo)],
    items: [
      link('Hồ sơ và lịch sử', `/profile/${user.id}`, 'button--quiet'),
      user.isGuest && button('Lưu tài khoản', () => askForUser('register'), { kind: 'button--quiet' }),
      user.isGuest
        ? button('Đăng nhập tài khoản khác', () => askForUser('login'), { kind: 'button--quiet' })
        : button('Đăng xuất', () => attempt(null, logout).then(() => navigate('/')), { kind: 'button--quiet' }),
    ],
  });
}

function drawNavigation() {
  const isDark = document.documentElement.dataset.theme === 'dark';
  document.querySelector('meta[name="theme-color"]').content = isDark ? '#101a17' : '#e2ebe2';
  const isCurrent = (path) => (path === '/' ? location.pathname === '/' : location.pathname.startsWith(path));
  const anchors = (withIcons) =>
    NAV.map(([path, label, shape]) =>
      h('a', { href: path, 'aria-current': isCurrent(path) ? 'page' : null }, withIcons && icon(shape, 24), label),
    );
  document.getElementById('tabbar').replaceChildren(...anchors(true));
  document.getElementById('topbar').replaceChildren(
    h(
      'a',
      { href: '/', class: 'brand', 'aria-label': 'Phỏm A05, trang chủ' },
      h('img', { src: '/icon.svg', alt: '', width: 32, height: 32 }),
      h('span', null, 'Phỏm A05'),
    ),
    h('nav', { 'aria-label': 'Chính' }, anchors(false)),
    h(
      'div',
      { class: 'topbar__tools' },
      soundButton(drawNavigation),
      iconButton(isDark ? ICONS.sun : ICONS.moon, isDark ? 'Giao diện sáng' : 'Giao diện tối', toggleTheme, {
        kind: 'button--quiet',
      }),
      accountControls(),
    ),
  );
}

addEventListener('navigated', drawNavigation);
addEventListener('online', () => refreshSession().catch(() => {}));
onSessionChange(drawNavigation);
onSessionChange(syncGames);

drawNavigation();
refreshSession().catch((error) => toast(error.message));
startRouter();

navigator.serviceWorker?.register('/sw.js').catch((error) => console.warn('Không lưu được bản ngoại tuyến:', error));
