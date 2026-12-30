import { button, h, link, segmented } from '../dom.js';
import { get, post } from '../api.js';
import { navigate } from '../router.js';
import { withLocalGames } from '../library.js';
import { hasUnfinishedPractice, startPractice } from '../practice.js';
import { asUser, levelOf, levels, onSessionChange, refreshSession, session } from '../session.js';
import { load, save } from '../storage.js';
import { cardFace, fan } from '../ui/cards.js';
import { gameList } from '../ui/game-list.js';
import { mountInstallButton } from '../ui/install.js';
import { attempt } from '../ui/toast.js';
import { parseCards } from '#shared/cards.js';

const REFRESH_MS = 5000;
/** Để trang mở mà không đụng tới thì thôi hỏi máy chủ danh sách bàn. */
const ATTENTION_MS = 3 * 60_000;
const PREFS_KEY = 'bot-game';
const HERO_MELDS = ['7♠ 7♦ 7♥', '9♣ 10♣ J♣ Q♣', 'A♥ 2♥ 3♥'];

const loadPrefs = () => ({
  level: 'expert',
  opponents: 3,
  practice: true,
  ...load(PREFS_KEY),
});

async function openRoom(control, request) {
  const room = await attempt(control, () => asUser(request));
  if (room) navigate(`/room/${room.code}`);
}

function hero() {
  return h(
    'section',
    { class: 'hero' },
    h(
      'div',
      { class: 'hero__text' },
      h('h1', null, 'Trải chiếu, chia bài'),
      h('p', null, 'Đánh phỏm với bạn bè hoặc với A05. Hết ván, A05 chỉ ra từng nước đánh đúng, đánh sai và vì sao.'),
    ),
    h(
      'div',
      { class: 'hero__cards', 'aria-hidden': 'true' },
      HERO_MELDS.map((meld) => fan(parseCards(meld).map((card) => cardFace(card, { track: false })))),
    ),
  );
}

function botPanel() {
  const prefs = loadPrefs();
  const update = (change) => {
    Object.assign(prefs, change);
    save(PREFS_KEY, prefs);
    note.textContent = describe();
  };
  const describe = () => {
    const level = levelOf(prefs.level);
    const mode = prefs.practice
      ? 'Có gợi ý, chấm từng nước, không giới hạn giờ, chơi được cả khi mất mạng.'
      : 'Tính Elo, 30 giây mỗi lượt.';
    return `${level.note}. ${mode}`;
  };
  const note = h('p', { class: 'muted' }, describe());
  const play = () => {
    if (prefs.practice) {
      startPractice(prefs);
      navigate('/practice');
      return;
    }
    const bots = Array(prefs.opponents).fill(prefs.level);
    openRoom(start, () => post('/rooms', { size: bots.length + 1, bots, isPublic: false, start: true }));
  };
  const start = button('Chơi với A05', play, { kind: 'button--primary' });
  return h(
    'section',
    { class: 'panel stack' },
    h('h2', null, 'Đánh với A05'),
    segmented({
      label: 'Cấp độ',
      value: prefs.level,
      options: levels.map(({ id, name }) => ({ value: id, label: name })),
      onChange: (level) => update({ level }),
    }),
    segmented({
      label: 'Số đối thủ',
      value: prefs.opponents,
      options: [1, 2, 3].map((count) => ({ value: count, label: `${count} đối thủ` })),
      onChange: (opponents) => update({ opponents }),
    }),
    segmented({
      label: 'Chế độ',
      value: prefs.practice,
      options: [
        { value: true, label: 'Luyện tập' },
        { value: false, label: 'Tính Elo' },
      ],
      onChange: (practice) => update({ practice }),
    }),
    note,
    start,
  );
}

function onlinePanel() {
  const quick = button('Vào bàn nhanh', () => openRoom(quick, () => post('/rooms/quick')), { kind: 'button--primary' });
  const invite = button('Mở bàn riêng', () => openRoom(invite, () => post('/rooms', { isPublic: false })));
  const join = h('button', { class: 'button', type: 'submit' }, 'Vào bàn');
  const onSubmit = (event) => {
    event.preventDefault();
    const code = event.target.elements.code.value.trim().toUpperCase();
    openRoom(join, () => post(`/rooms/${encodeURIComponent(code)}/join`));
  };
  const rooms = h('div', { class: 'room-list' });
  const drawRooms = async () => {
    if (document.hidden || Date.now() - lastTouch > ATTENTION_MS) return;
    try {
      const { rooms: open } = await get('/rooms');
      rooms.replaceChildren(
        ...(open.length
          ? open.map(roomRow)
          : [h('p', { class: 'muted' }, 'Chưa có bàn nào đang mở. Mở một bàn rồi thêm A05 vào chỗ trống.')]),
      );
    } catch {
      rooms.replaceChildren(
        h('p', { class: 'muted' }, 'Không tới được máy chủ. Bạn vẫn luyện tập với A05 và chạy giả lập được.'),
      );
    }
  };
  const roomRow = ({ code, host, seated, size, status, averageElo }) => {
    const enter = button('Vào', () => openRoom(enter, () => post(`/rooms/${code}/join`)), {
      kind: 'button--small',
      disabled: status === 'playing' || seated === size,
    });
    return h(
      'div',
      { class: 'room-row' },
      h(
        'div',
        null,
        h('strong', null, `Bàn của ${host}`),
        h(
          'div',
          { class: 'muted num' },
          `${seated}/${size} người, Elo ${averageElo}${status === 'playing' ? ', đang đánh' : ''}`,
        ),
      ),
      enter,
    );
  };
  let lastTouch = Date.now();
  const onTouch = () => {
    const wasAway = Date.now() - lastTouch > ATTENTION_MS;
    lastTouch = Date.now();
    if (wasAway) drawRooms();
  };
  addEventListener('pointerdown', onTouch);
  document.addEventListener('visibilitychange', drawRooms);
  drawRooms();
  const timer = setInterval(drawRooms, REFRESH_MS);
  const dispose = () => {
    clearInterval(timer);
    removeEventListener('pointerdown', onTouch);
    document.removeEventListener('visibilitychange', drawRooms);
  };
  const node = h(
    'section',
    { class: 'panel stack' },
    h('h2', null, 'Đánh online'),
    h('div', { class: 'row' }, quick, invite),
    h(
      'form',
      { class: 'row', onSubmit },
      h('input', {
        class: 'input input--code',
        name: 'code',
        required: true,
        maxlength: 5,
        placeholder: 'Mã bàn',
        'aria-label': 'Mã bàn',
        autocomplete: 'off',
        autocapitalize: 'characters',
        enterkeyhint: 'go',
      }),
      join,
    ),
    h('h3', null, 'Bàn đang mở'),
    rooms,
  );
  return { node, dispose };
}

/** Lịch sử: ván trên máy này hiện ngay, ván trên máy chủ thêm vào sau. */
async function drawHistory(slot) {
  const { user } = session;
  drawGames(slot, withLocalGames([]));
  if (!user) return;
  const { games } = await get(`/users/${user.id}`).catch(() => ({ games: [] }));
  if (session.user === user) drawGames(slot, withLocalGames(games));
}

function drawGames(slot, games) {
  const { user } = session;
  if (games.length === 0) return;
  slot.replaceChildren(
    h(
      'section',
      { class: 'panel stack' },
      h(
        'div',
        { class: 'row row--between' },
        h('h2', null, 'Ván gần đây'),
        user && link('Xem tất cả', `/profile/${user.id}`, 'button--quiet button--small'),
      ),
      gameList(games.slice(0, 5)),
    ),
  );
}

/** Những bàn đang bỏ dở, để quay lại chỉ bằng một lần chạm. */
function unfinished() {
  const notice = (text, label, href) =>
    h('div', { class: 'notice' }, h('span', null, text), link(label, href, 'button--primary button--small'));
  return [
    session.room && notice(`Bạn đang ngồi ở bàn ${session.room}.`, 'Quay lại bàn', `/room/${session.room}`),
    hasUnfinishedPractice() && notice('Ván luyện tập đang đánh dở.', 'Đánh tiếp', '/practice'),
  ].filter(Boolean);
}

export default function showHome(root) {
  document.title = 'Phỏm A05';
  const online = onlinePanel();
  const notices = h('div', { class: 'stack' });
  const history = h('div', { class: 'stack' });
  const install = h('div', { class: 'install' });
  const update = () => {
    notices.replaceChildren(...unfinished());
    drawHistory(history);
  };
  root.className = 'page';
  root.append(notices, hero(), h('div', { class: 'columns' }, botPanel(), online.node), history, install);
  update();
  const stops = [online.dispose, onSessionChange(update), mountInstallButton(install)];
  refreshSession().catch(() => {});
  return () => stops.forEach((stop) => stop());
}
