import { button, h, link } from '../dom.js';
import { get } from '../api.js';
import { formatDate, formatDelta, formatNumber, formatPercent } from '../format.js';
import { withLocalGames } from '../library.js';
import { session } from '../session.js';
import { askForUser } from '../ui/account-dialog.js';
import { lineChart } from '../ui/chart.js';
import { showFailure } from '../ui/failure.js';
import { gameList } from '../ui/game-list.js';

const tile = (label, value) => h('div', { class: 'tile' }, h('dt', null, label), h('dd', null, value));

function tiles({ user, stats }) {
  const { games, wins, us, moms, points, accuracy } = stats;
  const share = (count) => (games ? formatPercent(count / games) : '0%');
  return h(
    'dl',
    { class: 'tiles' },
    tile('Elo', user.elo),
    tile('Số ván', formatNumber(games)),
    tile('Về nhất', share(wins)),
    tile('Móm', share(moms)),
    tile('Số lần ù', formatNumber(us)),
    tile('Tổng điểm', formatDelta(points)),
    tile('Độ chính xác', accuracy === null ? 'Chưa có' : `${Math.round(accuracy)}%`),
  );
}

export default async function showProfile(root, { id }) {
  root.className = 'page';
  let data;
  try {
    data = await get(`/users/${encodeURIComponent(id)}`);
  } catch (error) {
    showFailure(root, { title: 'Không mở được hồ sơ', message: error.message });
    return;
  }
  const { user, eloHistory } = data;
  const isMine = session.user?.id === user.id;
  const games = isMine ? withLocalGames(data.games) : data.games;
  document.title = `${user.name} | Phỏm A05`;
  root.append(
    h('h1', null, user.name),
    isMine && user.isGuest
      ? h(
          'div',
          { class: 'notice' },
          h(
            'span',
            null,
            'Bạn đang chơi bằng tài khoản khách. Đặt mật khẩu để không mất Elo và có tên trên bảng xếp hạng.',
          ),
          button('Lưu tài khoản', () => askForUser('register'), { kind: 'button--primary button--small' }),
        )
      : '',
    tiles(data),
    eloHistory.length > 1
      ? h(
          'section',
          { class: 'panel stack' },
          h('h2', null, 'Elo qua các ván'),
          lineChart({
            label: 'Elo qua các ván',
            series: [{ name: 'Elo', slot: 0, values: eloHistory.map(({ elo }) => elo) }],
            titleOf: (index) => formatDate(eloHistory[index].at),
            format: String,
          }),
        )
      : '',
    h(
      'section',
      { class: 'panel stack' },
      h('h2', null, 'Ván đã đánh'),
      games.length
        ? gameList(games)
        : h(
            'div',
            { class: 'stack stack--tight' },
            h('p', { class: 'muted' }, 'Chưa có ván nào.'),
            h('div', null, link('Đánh ván đầu tiên', '/', 'button--primary')),
          ),
    ),
  );
}
