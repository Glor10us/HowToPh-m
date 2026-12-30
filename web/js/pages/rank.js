import { h, link } from '../dom.js';
import { get } from '../api.js';
import { formatDelta, formatPercent } from '../format.js';
import { levels, session } from '../session.js';
import { table, tableRow } from '../ui/table.js';

/** Các cột chỉ người chơi mới có, bot dùng chung một ô ghi chú. Lớp `extra` ẩn cột trên điện thoại. */
const STATS = [
  { name: 'Số ván', kind: 'num', cell: ({ games }) => games },
  { name: 'Về nhất', kind: 'num', cell: ({ wins, games }) => formatPercent(wins / games) },
  { name: 'Móm', kind: 'num extra', cell: ({ moms, games }) => formatPercent(moms / games) },
  { name: 'Điểm', kind: 'num extra', cell: ({ points }) => formatDelta(points) },
  {
    name: 'Chính xác',
    kind: 'num extra',
    cell: ({ accuracy }) => (accuracy === null ? '' : `${Math.round(accuracy)}%`),
  },
];
const COLUMNS = [
  { name: 'Hạng', kind: 'num', cell: ({ rank }) => rank },
  { name: 'Người chơi', cell: ({ id, name }) => h('a', { href: `/profile/${id}` }, h('strong', null, name)) },
  { name: 'Elo', kind: 'num', cell: ({ elo }) => h('strong', null, elo) },
  ...STATS,
];

function ranking(players) {
  const people = players.map((player, index) => ({ ...player, rank: index + 1 }));
  const machines = levels.map(({ name, elo, note }) => ({ name: `A05 ${name}`, elo, note }));
  return [...people, ...machines].sort((a, b) => b.elo - a.elo);
}

const botRow = ({ name, elo, note }) =>
  h(
    'tr',
    { class: 'is-bot' },
    h('td'),
    h('td', null, name),
    h('td', { class: 'num' }, h('strong', null, elo)),
    h('td', { class: 'num extra', colspan: STATS.length }, note),
  );

const playerRow = (player) => tableRow(COLUMNS, player, player.id === session.user?.id ? 'is-me' : null);

export default async function showRank(root) {
  document.title = 'Xếp hạng | Phỏm A05';
  root.className = 'page';
  const { players } = await get('/leaderboard');
  const isEmpty = players.length === 0;
  root.append(
    h(
      'div',
      null,
      h('h1', null, 'Xếp hạng'),
      h(
        'p',
        { class: 'muted lead' },
        'Sau mỗi ván, bạn được so với từng người trên bàn: hơn điểm là thắng, kém điểm là thua. A05 giữ Elo cố định để làm mốc.',
      ),
    ),
    isEmpty
      ? h(
          'div',
          { class: 'notice' },
          h('span', null, 'Chưa có ai trên bảng. Lưu tài khoản rồi đánh một ván tính Elo để có tên ở đây.'),
          link('Vào chơi', '/', 'button--primary button--small'),
        )
      : '',
    h(
      'section',
      { class: 'panel' },
      table(
        COLUMNS,
        ranking(players).map((entry) => (entry.id ? playerRow(entry) : botRow(entry))),
        'num rank-table',
      ),
    ),
  );
}
