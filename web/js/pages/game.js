/** Xem lại một ván: bài của mọi người đều mở, A05 chấm từng nước. */
import { button, h, icon, iconButton, link } from '../dom.js';
import { get, post } from '../api.js';
import { analyze } from '../engine.js';
import { deltaClass, formatDate, formatDelta, formatNumber, formatPercent, placeName } from '../format.js';
import { findLocalGame, isSynced, keepAnalysis } from '../library.js';
import { hasPractice } from '../practice.js';
import { describePlayer, session } from '../session.js';
import { centerPile, createMat, originOf, plate, playerNote, positionOf, seat, seatCards } from '../ui/board.js';
import { cardLabel, withCardLabels } from '../ui/cards.js';
import { lossChart } from '../ui/chart.js';
import { showFailure } from '../ui/failure.js';
import { gradeBadge, GRADES } from '../ui/grades.js';
import { animateCards } from '../ui/motion.js';
import { table, tableRow } from '../ui/table.js';
import { actionKey, advance, cloneForSearch, createGame } from '#game/phom.js';
import { capitalize, describeAction } from '#shared/describe.js';
import { U_NAMES } from '#shared/rules.js';

/** Vẽ lại tối đa chừng này lần mỗi giây trong lúc đang chấm. */
const REDRAW_MS = 300;
const PLAY_MS = 1300;
const SHOWN_OPTIONS = 5;
const SWIPE_PX = 40;
const FAULTS = ['inaccuracy', 'mistake', 'blunder'];
const MODES = { rated: 'Tính Elo', practice: 'Luyện tập', simulation: 'Giả lập' };
const ICONS = {
  first: 'M18 6l-8 6 8 6V6ZM6 6v12',
  previous: 'M15 5l-7 7 7 7',
  play: 'M8 5l11 7-11 7V5Z',
  pause: 'M8 5v14M16 5v14',
  next: 'M9 5l7 7-7 7',
  last: 'M6 6l8 6-8 6V6ZM18 6v12',
};

/** Trạng thái bàn trước mỗi nước, phần tử cuối là lúc hết ván. */
function buildFrames(record) {
  const state = createGame(record);
  const frames = [cloneForSearch(state)];
  for (const action of record.actions) {
    advance(state, action);
    frames.push(cloneForSearch(state));
  }
  return frames;
}

class GamePage {
  analysis = null;
  step = 0;
  timer = null;
  redrawTimer = null;
  chart = null;
  /** Các nước đã chấm xong, có dần trong lúc phân tích. */
  judgements = new Map();
  work = new AbortController();

  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.actions = game.record.actions;
    this.frames = buildFrames(game.record);
    const mine = game.mySeat ?? game.players.findIndex(({ userId }) => userId && userId === session.user?.id);
    this.isPlayer = mine >= 0;
    this.focus = mine >= 0 ? mine : game.result.winner;
    this.summary = h('div', { class: 'review__summary', style: { '--players': game.players.length } });
    this.board = h('div', { class: 'review__board' });
    this.controls = h('div', { class: 'review__controls' });
    this.verdict = h('section', { class: 'panel verdict', 'aria-live': 'polite' });
    this.moves = h('ol', { class: 'move-list' });
    this.chartSlot = h('div', { class: 'review__chart' });
    root.className = 'review';
    root.append(
      this.header(),
      this.summary,
      h(
        'div',
        { class: 'review__main' },
        h('div', { class: 'review__stage' }, this.board, this.controls, this.chartSlot),
        h(
          'div',
          { class: 'review__side' },
          this.verdict,
          h('section', { class: 'panel review__moves' }, h('h2', null, 'Các nước đi'), this.moves),
        ),
      ),
    );
    this.onKey = (event) => this.handleKey(event);
    addEventListener('keydown', this.onKey);
    this.listenForSwipes();
    this.drawControls();
    this.drawAll();
  }

  dispose() {
    this.pause();
    this.work.abort();
    clearTimeout(this.redrawTimer);
    removeEventListener('keydown', this.onKey);
  }

  // ---- Phân tích ------------------------------------------------------

  showAnalysis(analysis) {
    clearTimeout(this.redrawTimer);
    this.progress = null;
    this.analysis = analysis;
    this.judgements = new Map(analysis.moves.map((move) => [move.index, move]));
    this.drawAll();
  }

  /** Chấm ván trên máy này, xong nước nào hiện nước đó, nước của người đang xem được chấm trước. */
  async startAnalysis() {
    const { signal } = this.work;
    const { id, record } = this.game;
    this.progress = { done: 0, total: 0 };
    this.drawSummary();
    const redraw = () => {
      this.redrawTimer = null;
      this.drawSummary();
      this.drawMoves();
      this.markMove();
      this.drawVerdict();
    };
    const onMove = (move, progress) => {
      this.judgements.set(move.index, move);
      this.progress = progress;
      if (!signal.aborted) this.redrawTimer ??= setTimeout(redraw, REDRAW_MS);
    };
    try {
      const { analysis, figures } = await analyze(record, { focus: this.focus, onMove, signal });
      if (!signal.aborted) this.showAnalysis(analysis);
      this.storeAnalysis(id, analysis, figures);
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      this.progress = { error: 'Phân tích bị gián đoạn.' };
      this.drawSummary();
    }
  }

  /** Cất bản phân tích để lần sau mở ra là có, và để người khác xem cùng. */
  storeAnalysis(id, analysis, figures) {
    keepAnalysis(id, analysis, figures);
    const isOnServer = !findLocalGame(id) || isSynced(id);
    if (session.user && this.isPlayer && isOnServer) post(`/games/${id}/analysis`, { figures }).catch(() => {});
  }

  // ---- Di chuyển ------------------------------------------------------

  goTo(step) {
    this.step = Math.min(this.actions.length, Math.max(0, step));
    if (this.step === this.actions.length) this.pause();
    animateCards(this.board, () => this.drawBoard(), originOf);
    this.drawVerdict();
    this.markMove();
    this.updateControls();
    this.chart?.select(this.step);
  }

  togglePlay() {
    if (this.timer) {
      this.pause();
      return;
    }
    if (this.step === this.actions.length) this.goTo(0);
    this.timer = setInterval(() => this.goTo(this.step + 1), PLAY_MS);
    this.updateControls();
  }

  pause() {
    clearInterval(this.timer);
    this.timer = null;
    this.updateControls();
  }

  nextFault() {
    const faults = this.analysis.moves
      .filter(({ seat: index, grade }) => index === this.focus && FAULTS.includes(grade))
      .map(({ index }) => index);
    this.pause();
    if (faults.length) this.goTo(faults.find((index) => index > this.step) ?? faults[0]);
  }

  setFocus(index) {
    this.focus = index;
    this.drawAll();
  }

  handleKey(event) {
    if (event.target.closest('input, select, textarea, dialog') || event.metaKey || event.ctrlKey || event.altKey)
      return;
    const target = { ArrowLeft: this.step - 1, ArrowRight: this.step + 1, Home: 0, End: this.actions.length }[
      event.key
    ];
    if (target === undefined) return;
    event.preventDefault();
    this.pause();
    this.goTo(target);
  }

  /** Vuốt ngang trên bàn để tiến hoặc lùi một nước. */
  listenForSwipes() {
    let origin = null;
    this.board.addEventListener('pointerdown', ({ isPrimary, pointerType, clientX, clientY }) => {
      origin = isPrimary && pointerType !== 'mouse' ? { x: clientX, y: clientY } : null;
    });
    this.board.addEventListener('pointerup', ({ clientX, clientY }) => {
      if (!origin) return;
      const dx = clientX - origin.x;
      const isSwipe = Math.abs(dx) > SWIPE_PX && Math.abs(dx) > 2 * Math.abs(clientY - origin.y);
      origin = null;
      if (!isSwipe) return;
      this.pause();
      this.goTo(this.step + (dx < 0 ? 1 : -1));
    });
  }

  // ---- Vẽ -------------------------------------------------------------

  header() {
    const { mode, createdAt, result, players } = this.game;
    const winner = players[result.winner].name;
    const online = session.room && `/room/${session.room}`;
    const back = mode === 'practice' && hasPractice() ? '/practice' : online;
    const title = result.kind === 'u' ? `${winner} ${U_NAMES[result.uKind].toLowerCase()}` : `${winner} về nhất`;
    return h(
      'header',
      { class: 'review__header' },
      h('h1', null, title),
      h('p', { class: 'muted num' }, `${MODES[mode]}, ${formatDate(createdAt)}`),
      back && [h('span', { class: 'spacer' }), link('Quay lại bàn', back, 'button--small')],
    );
  }

  drawAll() {
    this.drawSummary();
    this.drawChart();
    this.drawMoves();
    this.goTo(this.step);
  }

  drawSummary() {
    this.summary.replaceChildren(...this.game.players.map((player, index) => this.playerCard(player, index)));
    const notice = this.analysisNotice();
    if (notice) this.summary.append(notice);
  }

  analysisNotice() {
    if (!this.progress) return null;
    const { done, total, error } = this.progress;
    if (error) {
      const retry = button('Thử lại', () => this.startAnalysis(), { kind: 'button--primary' });
      return h('div', { class: 'review__notice' }, h('span', null, error), retry);
    }
    const bar = h('div', { style: { transform: `scaleX(${total ? done / total : 0})` } });
    return h(
      'div',
      { class: 'review__notice', role: 'status' },
      h('span', null, total ? `A05 đang chấm ván, xong ${done}/${total} nước` : 'A05 đang chấm ván'),
      h('div', { class: 'progress' }, bar),
    );
  }

  /** Elo sau ván và mức thay đổi, nếu là người chơi trong ván tính Elo. */
  describeElo(player) {
    if (player.level || this.game.mode !== 'rated') return describePlayer(player);
    return `Elo ${player.eloAfter} (${formatDelta(player.eloAfter - player.elo)})`;
  }

  playerCard(player, index) {
    const { result, players } = this.game;
    const { place, points, isMom } = result.standings.find((entry) => entry.seat === index);
    const deadwood = isMom ? 'móm' : `${points} điểm rác`;
    const uOutcome = result.winner === index ? U_NAMES[result.uKind] : deadwood;
    const outcome = result.kind === 'u' ? uOutcome : `${placeName(place, players.length)}, ${deadwood}`;
    const accuracy = this.analysis?.accuracy[index];
    const counts = Object.keys(GRADES).map((grade) => [
      grade,
      this.analysis?.moves.filter((move) => move.seat === index && move.grade === grade).length ?? 0,
    ]);
    return h(
      'button',
      {
        type: 'button',
        class: 'player-card',
        'aria-pressed': String(index === this.focus),
        onClick: () => this.setFocus(index),
      },
      h(
        'span',
        { class: 'player-card__name' },
        player.name,
        h('span', { class: 'muted player-card__note' }, ` ${this.describeElo(player)}`),
      ),
      h(
        'strong',
        { class: `num player-card__delta ${deltaClass(result.delta[index])}` },
        formatDelta(result.delta[index]),
      ),
      h('span', { class: 'muted player-card__outcome' }, outcome),
      this.analysis &&
        h(
          'span',
          { class: 'player-card__accuracy' },
          accuracy === null
            ? h('span', { class: 'muted' }, 'Không có nước nào để chấm')
            : [h('strong', { class: 'num' }, `${Math.round(accuracy)}%`), h('span', { class: 'muted' }, ' chính xác')],
        ),
      this.analysis &&
        h(
          'span',
          { class: 'player-card__grades num' },
          counts.filter(([, count]) => count > 0).map(([grade, count]) => h('span', null, gradeBadge(grade), count)),
        ),
    );
  }

  drawChart() {
    const moves = this.analysis?.moves.filter((move) => move.seat === this.focus) ?? [];
    this.chart = null;
    if (moves.length === 0) {
      this.chartSlot.replaceChildren();
      return;
    }
    const { name } = this.game.players[this.focus];
    const title = h('h2', null, `Điểm mất của ${name}`);
    const total = moves.reduce((sum, { loss }) => sum + loss, 0);
    if (moves.every(({ grade }) => grade === 'best')) {
      this.chartSlot.replaceChildren(
        h('section', { class: 'panel' }, title, h('p', { class: 'muted' }, 'Không mất điểm nào, mọi nước đều chuẩn.')),
      );
      return;
    }
    this.chart = lossChart({
      label: `Điểm mất ở từng nước của ${name}`,
      items: moves.map(({ index, loss, grade, action }) => ({
        id: index,
        value: loss,
        grade,
        title: capitalize(describeAction(action, this.frames[index].offered)),
        note: GRADES[grade].name + (grade === 'best' ? '' : `, mất ${formatNumber(loss)} điểm`),
      })),
      onSelect: (index) => {
        this.pause();
        this.goTo(index);
      },
    });
    this.chartSlot.replaceChildren(
      h(
        'section',
        { class: 'panel stack' },
        h(
          'div',
          null,
          title,
          h(
            'p',
            { class: 'muted' },
            `So với nước tốt nhất, tính theo điểm kỳ vọng. Cả ván mất ${formatNumber(total)} điểm.`,
          ),
        ),
        this.chart.node,
      ),
    );
  }

  highlights() {
    const action = this.actions[this.step];
    const marks = new Map();
    const { offered, result } = this.frames[this.step];
    if (result || !action) return marks;
    if (offered) marks.set(offered.card, 'card--fresh');
    const judgement = this.judgements.get(this.step);
    // Nước ngang với nước tốt nhất trong sai số thì cũng coi là nước A05 chọn.
    const isBest = judgement?.grade === 'best';
    const best = isBest ? action : judgement?.options[0].action;
    if (action.type === 'discard' || action.type === 'send')
      marks.set(action.card, isBest ? 'card--best' : 'card--played');
    if (best?.type === 'discard') marks.set(best.card, 'card--best');
    return marks;
  }

  drawBoard() {
    const frame = this.frames[this.step];
    const { players, result } = this.game;
    const isOver = this.step === this.actions.length;
    const highlight = this.highlights();
    const seats = players.map((player, index) =>
      seat(
        positionOf(index, this.focus, players.length),
        plate({
          name: player.name,
          index,
          isTurn: !isOver && frame.turn === index,
          note: playerNote(player),
          total: isOver ? result.delta[index] : frame.eatDelta[index] || undefined,
        }),
        seatCards({
          hand: frame.hands[index],
          eaten: frame.eaten[index],
          discards: frame.discards[index],
          melds: frame.table.filter(({ owner }) => owner === index),
          highlight,
        }),
      ),
    );
    this.board.replaceChildren(
      createMat(seats, centerPile({ stockSize: frame.stock.length, status: this.statusText() })),
    );
  }

  statusText() {
    const action = this.actions[this.step];
    if (!action) return 'Hết ván';
    const { turn, offered } = this.frames[this.step];
    return `${this.game.players[turn].name} ${describeAction(action, offered)}`;
  }

  drawControls() {
    const jump = (step) => () => {
      this.pause();
      this.goTo(step());
    };
    this.playButton = iconButton(ICONS.play, 'Tự chạy', () => this.togglePlay());
    this.slider = h('input', {
      type: 'range',
      class: 'slider',
      min: 0,
      max: this.actions.length,
      'aria-label': 'Vị trí trong ván',
      onInput: (event) => {
        this.pause();
        this.goTo(Number(event.target.value));
      },
    });
    this.counter = h('span', { class: 'num muted' });
    this.faultButton = button('Lỗi tiếp theo', () => this.nextFault(), { kind: 'button--small' });
    this.controls.replaceChildren(
      iconButton(
        ICONS.first,
        'Về đầu ván',
        jump(() => 0),
        { kind: 'review__edge' },
      ),
      iconButton(
        ICONS.previous,
        'Lùi một nước',
        jump(() => this.step - 1),
      ),
      this.playButton,
      iconButton(
        ICONS.next,
        'Tiến một nước',
        jump(() => this.step + 1),
      ),
      iconButton(
        ICONS.last,
        'Tới cuối ván',
        jump(() => this.actions.length),
        { kind: 'review__edge' },
      ),
      this.slider,
      this.counter,
      this.faultButton,
    );
  }

  updateControls() {
    this.slider.value = this.step;
    this.slider.style.setProperty('--progress', `${(100 * this.step) / this.actions.length}%`);
    this.counter.textContent = `${this.step}/${this.actions.length}`;
    this.playButton.replaceChildren(icon(this.timer ? ICONS.pause : ICONS.play));
    this.playButton.setAttribute('aria-label', this.timer ? 'Dừng' : 'Tự chạy');
    const faults =
      this.analysis?.moves.filter(({ seat: index, grade }) => index === this.focus && FAULTS.includes(grade)).length ??
      0;
    this.faultButton.hidden = faults === 0;
  }

  drawVerdict() {
    const action = this.actions[this.step];
    const judgement = this.judgements.get(this.step);
    if (!action) {
      this.verdict.replaceChildren(h('h2', null, 'Hết ván'), this.finalNote());
      return;
    }
    const { turn, offered } = this.frames[this.step];
    const title = h('h2', null, `${this.game.players[turn].name} `, withCardLabels(describeAction(action, offered)));
    if (!judgement) {
      const reason = !this.analysis
        ? 'A05 chưa chấm nước này.'
        : action.type === 'send'
          ? 'Gửi được là nên gửi, không cần chấm.'
          : 'Không có lựa chọn nào khác.';
      this.verdict.replaceChildren(title, h('p', { class: 'muted' }, reason));
      return;
    }
    this.verdict.replaceChildren(
      h('div', { class: 'verdict__title' }, title, gradeBadge(judgement.grade, { withName: true })),
      h('p', null, withCardLabels(judgement.comment)),
      this.optionsTable(judgement, offered),
      h(
        'p',
        { class: 'muted verdict__legend' },
        `Kỳ vọng là điểm trung bình khi hết ván.${action.type === 'discard' ? ' Trên bàn, viền xanh là lá A05 chọn, viền đỏ là lá đã đánh nếu khác.' : ''}`,
      ),
    );
  }

  finalNote() {
    const { result, players } = this.game;
    const { winner, paidBy } = result;
    if (paidBy !== null) return h('p', null, `${players[paidBy].name} để ăn ba cây nên đền cả làng.`);
    return h('p', null, `${players[winner].name} thắng ${formatDelta(result.delta[winner])} điểm.`);
  }

  /** Các nước đứng đầu, thêm nước đã đi nếu nó đứng thấp hơn. */
  optionsTable({ options, action }, offered) {
    const playedKey = actionKey(action);
    const played = options.find((option) => actionKey(option.action) === playedKey);
    const top = options.slice(0, SHOWN_OPTIONS);
    const shown = top.includes(played) ? top : [...top, played];
    const nameOf = ({ type, card }) =>
      type === 'discard' ? cardLabel(card) : withCardLabels(capitalize(describeAction({ type, card }, offered)));
    const columns = [
      {
        name: 'Nước',
        cell: (option) => [nameOf(option.action), option === played && h('span', { class: 'muted' }, ' đã chọn')],
      },
      { name: 'Kỳ vọng', kind: 'num', cell: ({ ev }) => formatDelta(ev) },
      { name: 'Nhất', kind: 'num', cell: ({ winRate }) => formatPercent(winRate) },
      { name: 'Móm', kind: 'num', cell: ({ momRate }) => formatPercent(momRate) },
    ];
    if (action.type === 'discard') {
      columns.push({ name: 'Bị ăn', kind: 'num', cell: ({ fedRate }) => formatPercent(fedRate) });
    }
    return table(
      columns,
      shown.map((option) => tableRow(columns, option, option === played ? 'is-me' : null)),
      'options num',
    );
  }

  drawMoves() {
    this.moves.replaceChildren(
      ...this.actions.map((action, index) => {
        const { turn, offered } = this.frames[index];
        const judgement = this.judgements.get(index);
        return h(
          'li',
          null,
          h(
            'button',
            {
              type: 'button',
              class: turn === this.focus ? 'is-focus' : null,
              onClick: () => {
                this.pause();
                this.goTo(index);
              },
            },
            h('span', { class: 'move-list__name' }, this.game.players[turn].name),
            h('span', { class: 'move-list__action' }, withCardLabels(capitalize(describeAction(action, offered)))),
            judgement && gradeBadge(judgement.grade),
          ),
        );
      }),
    );
  }

  /** Đánh dấu nước đang xem và cuộn riêng khung danh sách, không cuộn cả trang. */
  markMove() {
    [...this.moves.children].forEach((item, index) =>
      item.firstChild.setAttribute('aria-current', String(index === this.step)),
    );
    const item = this.moves.children[this.step];
    if (item) this.moves.scrollTop = item.offsetTop - this.moves.clientHeight / 2;
  }
}

export default async function showGame(root, { id }) {
  document.title = 'Xem lại ván | Phỏm A05';
  let game = findLocalGame(id);
  if (!game) {
    try {
      ({ game } = await get(`/games/${encodeURIComponent(id)}`));
    } catch (error) {
      return showFailure(root, { title: 'Không mở được ván', message: error.message });
    }
  }
  const page = new GamePage(root, game);
  if (game.analysis) page.showAnalysis(game.analysis);
  else page.startAnalysis();
  return () => page.dispose();
}
