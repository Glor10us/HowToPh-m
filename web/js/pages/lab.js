/** Phòng giả lập: cho A05 đánh với nhau, và hỏi A05 về một tay bài bất kỳ. */
import { button, h, segmented } from '../dom.js';
import { askAdvice } from '../engine.js';
import { deltaClass, formatDelta, formatNumber, formatPercent } from '../format.js';
import { navigate } from '../router.js';
import { keepGame, newGameId } from '../library.js';
import { levelOf, levels } from '../session.js';
import { simulation, startSimulation } from '../simulation.js';
import { cardFace, cardLabel, fan, withCardLabels } from '../ui/cards.js';
import { lineChart } from '../ui/chart.js';
import { gradeBadge } from '../ui/grades.js';
import { table, tableRow } from '../ui/table.js';
import { attempt, toast } from '../ui/toast.js';
import { cardName, makeCard } from '#shared/cards.js';
import { groupHand } from '#shared/melds.js';
import { U_NAMES } from '#shared/rules.js';

/** Vẽ lại tối đa chừng này lần mỗi giây, vì các ván nhanh xong hàng trăm ván một giây. */
const REDRAW_MS = 250;
const GAMES_SHOWN = 12;
const GAME_COUNTS = { deep: [20, 50, 100], fast: [50, 100, 500] };
/** Dưới chừng này ván thì may rủi còn lấn át khác biệt giữa các cấp. */
const TELLING_GAMES = 500;
const HAND_CARDS = 10;
const MAX_SEEN = 11;

// ---- Giả lập nhiều ván --------------------------------------------------

function simulator() {
  const seats = ['master', 'expert', 'regular', 'novice'];
  let games = 50;
  let timer = null;
  let shown = GAMES_SHOWN;

  const output = h('div', { class: 'stack' });
  const countSlot = h('div');
  const chosen = () => seats.filter(Boolean);
  const isDeep = () => chosen().some((id) => levelOf(id).sims > 0);

  const drawCounts = () => {
    const counts = GAME_COUNTS[isDeep() ? 'deep' : 'fast'];
    if (!counts.includes(games)) games = counts.at(-1);
    countSlot.replaceChildren(
      segmented({
        label: 'Số ván',
        value: games,
        options: counts.map((count) => ({ value: count, label: `${count} ván` })),
        onChange: (count) => (games = count),
      }),
    );
  };

  const start = button(
    'Bắt đầu giả lập',
    () => {
      shown = GAMES_SHOWN;
      follow(startSimulation({ levels: chosen(), total: games }));
    },
    { kind: 'button--primary' },
  );

  const follow = (job) => {
    const redraw = () => {
      timer = null;
      drawStatus(job);
    };
    job.onProgress = () => (timer ??= setTimeout(redraw, REDRAW_MS));
    drawStatus(job);
  };

  const seatName = (status, index) => `Ghế ${index + 1}, ${levelOf(status.levels[index]).name}`;

  const drawStatus = (status) => {
    const { total, stats, error } = status;
    const done = status.games.length;
    output.replaceChildren(
      h(
        'div',
        { class: 'stack stack--tight', role: 'status' },
        h('span', null, error ?? (done < total ? `Đã đánh ${done}/${total} ván` : `Xong ${total} ván`)),
        done < total && h('div', { class: 'progress' }, h('div', { style: { transform: `scaleX(${done / total})` } })),
        done === total &&
          total < TELLING_GAMES &&
          h('span', { class: 'muted' }, 'Phỏm nhiều may rủi, hai cấp sát nhau cần vài trăm ván mới thấy rõ hơn kém.'),
      ),
      ...(done > 0 ? [statsTable(status)] : []),
      ...(done > 1
        ? [
            h('h3', null, 'Tổng điểm qua từng ván'),
            lineChart({
              label: 'Tổng điểm qua từng ván',
              includeZero: true,
              series: stats.map(({ history }, slot) => ({ name: seatName(status, slot), slot, values: history })),
              titleOf: (index) => `Ván ${index + 1}`,
              format: formatDelta,
            }),
          ]
        : []),
      ...(done > 0 ? gamesTable(status) : []),
    );
  };

  const statsTable = (status) => {
    const done = status.games.length;
    const share = (count) => formatPercent(count / done);
    const columns = [
      {
        name: 'Bot',
        kind: 'series-name',
        cell: ({ slot }) => [h('i', { class: `chart__key series-${slot + 1}` }), seatName(status, slot)],
      },
      {
        name: 'Điểm/ván',
        kind: 'num',
        cell: ({ points }) => h('strong', null, formatDelta(points / done)),
        tone: ({ points }) => deltaClass(points),
      },
      { name: 'Tổng', kind: 'num', cell: ({ points }) => formatDelta(points) },
      { name: 'Về nhất', kind: 'num', cell: ({ wins }) => share(wins) },
      { name: 'Ù', kind: 'num', cell: ({ us }) => share(us) },
      { name: 'Móm', kind: 'num', cell: ({ moms }) => share(moms) },
    ];
    return table(
      columns,
      status.stats.map((entry, slot) => tableRow(columns, { ...entry, slot })),
    );
  };

  const gamesTable = (status) => {
    const open = (game) => () => {
      if (!game.id) {
        game.id = newGameId();
        const players = status.levels.map((level, seat) => {
          const { elo } = levelOf(level);
          return { name: `Ghế ${seat + 1}`, userId: null, level, elo, eloAfter: elo };
        });
        keepGame({ ...game, mode: 'simulation', createdAt: Date.now(), players, analysis: null }, null);
      }
      navigate(`/game/${game.id}`);
    };
    const columns = [
      { name: 'Ván', cell: ({ index }) => `Ván ${index + 1}` },
      {
        name: 'Người thắng',
        cell: ({ result: { kind, uKind, winner } }) =>
          `${seatName(status, winner)}${kind === 'u' ? `, ${U_NAMES[uKind].toLowerCase()}` : ''}`,
      },
      {
        name: 'Điểm',
        kind: 'num',
        cell: ({ result: { delta, winner } }) => formatDelta(delta[winner]),
        tone: () => 'gain',
      },
      {
        name: '',
        kind: 'num',
        cell: ({ game }) => button('Xem lại', open(game), { kind: 'button--small' }),
      },
    ];
    const rows = status.games
      .slice(0, shown)
      .map((game, index) => tableRow(columns, { game, result: game.result, index }));
    const more = status.games.length - shown;
    return [
      h('h3', null, 'Từng ván'),
      table(columns, rows),
      more > 0 &&
        h(
          'div',
          null,
          button(`Xem thêm ${Math.min(more, GAMES_SHOWN * 2)} ván`, () => {
            shown += GAMES_SHOWN * 2;
            drawStatus(status);
          }),
        ),
    ].filter(Boolean);
  };

  const seatSelect = (index) =>
    h(
      'label',
      { class: 'field' },
      `Ghế ${index + 1}`,
      h(
        'select',
        {
          class: 'input',
          onChange: (event) => {
            seats[index] = event.target.value;
            drawCounts();
          },
        },
        levels.map(({ id, name, elo }) =>
          h('option', { value: id, selected: seats[index] === id }, `${name} (${elo})`),
        ),
        index >= 2 && h('option', { value: '' }, 'Bỏ trống'),
      ),
    );

  drawCounts();
  if (simulation) follow(simulation);
  return {
    node: h(
      'section',
      { class: 'panel stack' },
      h(
        'div',
        null,
        h('h2', null, 'Cho A05 đánh với nhau'),
        h('p', { class: 'muted' }, 'Chọn cấp cho từng ghế. Người đi đầu được xoay vòng sau mỗi ván.'),
      ),
      h('div', { class: 'seat-grid' }, [0, 1, 2, 3].map(seatSelect)),
      countSlot,
      h('div', { class: 'row' }, start),
      output,
    ),
    dispose: () => {
      clearTimeout(timer);
      if (simulation) simulation.onProgress = null;
    },
  };
}

// ---- Cố vấn một tay bài -------------------------------------------------

const ADVICE_COLUMNS = [
  {
    name: 'Đánh',
    cell: ({ action, grade }) => h('span', { class: 'advice__move' }, gradeBadge(grade), cardLabel(action.card)),
  },
  { name: 'Kỳ vọng', kind: 'num', cell: ({ ev }) => formatDelta(ev) },
  { name: 'Điểm mất', kind: 'num', cell: ({ loss }) => formatNumber(loss) },
  { name: 'Móm', kind: 'num', cell: ({ momRate }) => formatPercent(momRate) },
  { name: 'Bị ăn', kind: 'num', cell: ({ fedRate }) => formatPercent(fedRate) },
];

function advisor() {
  let hand = [];
  let seen = [];
  let mode = 'hand';
  const grid = h('div', { class: 'deck-grid' });
  const preview = h('div', { class: 'advisor__hand' });
  const summary = h('p', { class: 'muted num' });
  const output = h('div', { class: 'stack', 'aria-live': 'polite' });

  const toggle = (card) => {
    const isInHand = hand.includes(card);
    const isSeen = seen.includes(card);
    hand = hand.filter((other) => other !== card);
    seen = seen.filter((other) => other !== card);
    if (mode === 'hand' && !isInHand) {
      if (hand.length === HAND_CARDS) return void toast('Đã đủ 10 lá trên tay');
      hand.push(card);
    }
    if (mode === 'seen' && !isSeen) {
      if (seen.length === MAX_SEEN) return void toast(`Chỉ nhập tối đa ${MAX_SEEN} lá đã đánh`);
      seen.push(card);
    }
    output.replaceChildren();
    draw();
    return undefined;
  };

  const draw = () => {
    const focused = document.activeElement?.closest('.deck-grid') && document.activeElement.dataset.key;
    grid.replaceChildren(
      ...[0, 1, 2, 3].flatMap((suit) =>
        Array.from({ length: 13 }, (_, rank) => {
          const card = makeCard(rank, suit);
          const className = hand.includes(card) ? 'card--in-hand' : seen.includes(card) ? 'card--seen' : '';
          return cardFace(card, {
            mini: true,
            className,
            track: false,
            'data-key': card,
            'aria-pressed': String(className !== ''),
            onClick: () => toggle(card),
          });
        }),
      ),
    );
    if (focused) grid.querySelector(`[data-key="${focused}"]`)?.focus();
    const { melds, pairs, singles } = groupHand(hand);
    const groups = [...melds, [...pairs.flat(), ...singles]].filter((group) => group.length);
    preview.replaceChildren(...groups.map((group) => fan(group.map((card) => cardFace(card, { track: false })))));
    preview.hidden = groups.length === 0;
    summary.textContent =
      hand.length + seen.length
        ? `Trên tay ${hand.length}/${HAND_CARDS} lá, đã đánh ${seen.length}/${MAX_SEEN} lá.`
        : 'Chạm vào các lá phía trên để nhập bài, hoặc chia ngẫu nhiên một tay.';
    ask.disabled = hand.length !== HAND_CARDS;
  };

  const dealRandom = () => {
    const deck = Array.from({ length: 52 }, (_, card) => card);
    hand = Array.from({ length: HAND_CARDS }, () => deck.splice(Math.floor(Math.random() * deck.length), 1)[0]);
    seen = [];
    output.replaceChildren();
    draw();
  };

  const showAdvice = ({ isU, options }) => {
    if (isU) {
      output.replaceChildren(h('p', null, h('strong', null, 'Ù rồi, hạ bài thôi!')));
      return;
    }
    const [best, ...others] = options;
    const peers = others.filter(({ grade }) => grade === 'best').map(({ action }) => cardName(action.card));
    output.replaceChildren(
      h(
        'div',
        { class: 'advice' },
        cardFace(best.action.card, { track: false }),
        h(
          'div',
          null,
          h('h3', null, 'Đánh ', cardLabel(best.action.card)),
          h(
            'p',
            { class: 'muted' },
            `Khả năng về nhất ${formatPercent(best.winRate)}, móm ${formatPercent(best.momRate)}.`,
          ),
          peers.length > 0 && h('p', null, withCardLabels(`${peers.join(', ')} cũng tương đương.`)),
        ),
      ),
      table(
        ADVICE_COLUMNS,
        options.map((option) => tableRow(ADVICE_COLUMNS, option)),
      ),
    );
  };

  const ask = button(
    'Hỏi A05',
    async () => {
      output.replaceChildren(h('p', { class: 'muted' }, 'A05 đang tính'));
      const advice = await attempt(ask, () => askAdvice({ hand, seen }));
      if (advice) showAdvice(advice);
      else output.replaceChildren();
    },
    { kind: 'button--primary' },
  );

  draw();
  return h(
    'section',
    { class: 'panel stack' },
    h(
      'div',
      null,
      h('h2', null, 'Hỏi A05 nên đánh lá nào'),
      h(
        'p',
        { class: 'muted' },
        'Tính cho bàn 4 người, bạn đang cầm 10 lá và sắp đánh. Nhập thêm các lá đã đánh theo thứ tự để tính sát hơn.',
      ),
    ),
    segmented({
      label: 'Đang chọn',
      value: mode,
      options: [
        { value: 'hand', label: 'Bài trên tay' },
        { value: 'seen', label: 'Lá đã đánh' },
      ],
      onChange: (next) => (mode = next),
    }),
    h('div', { class: 'deck-frame' }, grid),
    summary,
    preview,
    h(
      'div',
      { class: 'row' },
      ask,
      button('Chia ngẫu nhiên', dealRandom),
      button('Xóa hết', () => {
        hand = [];
        seen = [];
        output.replaceChildren();
        draw();
      }),
    ),
    output,
  );
}

export default function showLab(root) {
  document.title = 'Giả lập | Phỏm A05';
  root.className = 'page';
  const simulation = simulator();
  root.append(h('h1', null, 'Phòng giả lập'), h('div', { class: 'columns columns--top' }, simulation.node, advisor()));
  return simulation.dispose;
}
