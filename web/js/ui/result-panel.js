import { button, h, link } from '../dom.js';
import { deltaClass, formatDelta, placeName } from '../format.js';
import { table, tableRow } from './table.js';
import { U_NAMES } from '#shared/rules.js';

function headline({ view, mySeat, players }) {
  const { result } = view;
  const { winner, kind, uKind } = result;
  if (kind === 'u')
    return winner === mySeat
      ? `${U_NAMES[uKind]}! Bạn thắng`
      : `${players[winner].name} ${U_NAMES[uKind].toLowerCase()}`;
  if (mySeat < 0) return `${players[winner].name} về nhất`;
  const { place, isMom } = result.standings.find(({ seat }) => seat === mySeat);
  if (place === 1) return 'Bạn về nhất';
  return isMom ? 'Bạn bị móm' : `Bạn về ${placeName(place, view.players).toLowerCase()}`;
}

function describePlace({ result, players }, { seat, place, points, isMom }) {
  if (result.kind === 'u') return seat === result.winner ? U_NAMES[result.uKind] : '';
  return `${placeName(place, players)}, ${isMom ? 'móm' : `${points} điểm rác`}`;
}

/** Cột số tăng giảm, xanh khi được và đỏ khi mất. */
const changeColumn = (name, valueOf, kind = 'num') => ({
  name,
  kind,
  cell: (entry) => formatDelta(valueOf(entry)),
  tone: (entry) => deltaClass(valueOf(entry)),
});

function standingsTable({ practice, game }) {
  const { view, players, summary, mySeat } = game;
  const { standings, eatDelta, delta } = view.result;
  const eloChange = changeColumn('Elo', ({ seat }) => summary.eloChange[seat]);
  const isBot = ({ seat }) => players[seat].kind === 'bot';
  const columns = [
    {
      name: 'Người chơi',
      cell: (entry) => [
        h('strong', null, players[entry.seat].name),
        h('div', { class: 'muted result__note' }, describePlace(view, entry)),
      ],
    },
    changeColumn('Ăn bài', ({ seat }) => eatDelta[seat]),
    changeColumn('Ván này', ({ seat }) => delta[seat], 'num result__delta'),
    practice
      ? changeColumn('Tổng', ({ seat }) => players[seat].total)
      : {
          ...eloChange,
          cell: (entry) => (isBot(entry) ? 'cố định' : eloChange.cell(entry)),
          tone: (entry) => (isBot(entry) ? 'muted' : eloChange.tone(entry)),
        },
  ];
  return table(
    columns,
    standings.map((entry) => tableRow(columns, entry, entry.seat === mySeat ? 'is-me' : null)),
  );
}

export function resultPanel({ room, onNext, onClose }) {
  const { game } = room;
  const { paidBy } = game.view.result;
  return h(
    'section',
    { class: 'result', role: 'dialog', 'aria-label': 'Kết quả ván' },
    h('h2', null, headline(game)),
    paidBy !== null && h('p', null, `${game.players[paidBy].name} để ăn ba cây nên phải đền cả làng.`),
    standingsTable(room),
    h(
      'div',
      { class: 'result__actions' },
      room.isHost
        ? button('Ván mới', onNext, { kind: 'button--primary' })
        : h('span', { class: 'muted' }, 'Chờ chủ bàn chia ván mới'),
      link('Phân tích ván', `/game/${game.id}`),
      button('Xem bàn', onClose, { kind: 'button--quiet' }),
    ),
  );
}
