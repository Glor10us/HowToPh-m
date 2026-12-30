import { button, h, link } from '../dom.js';
import { post } from '../api.js';
import { navigate } from '../router.js';
import { hasPractice, openPractice } from '../practice.js';
import { asUser, levels, refreshSession } from '../session.js';
import { openSocket } from '../socket.js';
import { animateCards } from '../ui/motion.js';
import { centerPile, createMat, originOf, plate, playerNote, positionOf, seat, seatCards } from '../ui/board.js';
import { actionBar } from '../ui/action-bar.js';
import { confirmAction } from '../ui/confirm.js';
import { showFailure } from '../ui/failure.js';
import { dropdown } from '../ui/dropdown.js';
import { handView } from '../ui/hand.js';
import { coachPanel, historyPanel } from '../ui/room-side.js';
import { resultPanel } from '../ui/result-panel.js';
import { playSound, soundButton } from '../ui/sound.js';
import { toast } from '../ui/toast.js';
import { keepAwake } from '../ui/wake-lock.js';
import { PHRASES } from '#game/room.js';
import { cardName } from '#shared/cards.js';

const BUBBLE_MS = 3500;
const RESULT_DELAY_MS = 1400;
const AUTO_SEND_MS = 350;
const DOUBLE_TAP_MS = 350;
/** Các mức thu nhỏ lá bài trên chiếu khi bàn đông bài hơn cửa sổ chứa được. */
const SHRINK_STEPS = [1, 0.92, 0.84, 0.76, 0.68];

/** Trạng thái và cách vẽ một bàn đang mở trên trình duyệt. */
class RoomPage {
  room = null;
  /** Lúc hết giờ của lượt này, theo đồng hồ của trình duyệt. */
  deadline = null;
  selected = null;
  lastTap = null;
  hint = null;
  judgements = [];
  /** Câu nói đang hiện ở mỗi ghế: { text, at }. */
  bubbles = new Map();
  isDragging = false;
  isSendingAll = false;
  isPending = false;
  isResultOpen = false;
  isTalking = false;
  isOnline = true;
  isIdle = false;
  /** Cấp độ chọn gần nhất khi thêm bot. */
  botLevel = 'expert';

  /** `open(handlers)` mở đường nối tới bàn: qua mạng hoặc bàn luyện tập ngay trên máy. */
  constructor(root, open) {
    this.root = root;
    this.root.className = 'room';
    this.table = h('div', { class: 'room__table' });
    this.side = h('aside', { class: 'room__side' });
    root.append(this.table, this.side);
    addEventListener('resize', this.fit);
    this.connection = open({
      onMessage: (message) => this.receive(message),
      onStatus: (isOnline) => {
        if (this.isOnline && !isOnline) toast('Mất kết nối, đang nối lại');
        this.isOnline = isOnline;
        // Nước vừa gửi có thể đã mất theo kết nối cũ, đừng chờ nó nữa.
        this.isPending = false;
        if (isOnline && this.isIdle) {
          this.isIdle = false;
          this.draw();
        }
      },
      onIdle: () => {
        this.isIdle = true;
        this.draw();
      },
    });
  }

  dispose() {
    clearTimeout(this.resultTimer);
    clearTimeout(this.sendTimer);
    removeEventListener('resize', this.fit);
    this.connection.close();
    keepAwake(false);
  }

  receive(message) {
    switch (message.type) {
      case 'room':
        this.update(message.room);
        break;
      case 'hint':
        this.hint = message.options;
        this.draw();
        break;
      case 'judgement':
        this.judgements.push(message.judgement);
        this.draw();
        break;
      case 'gone':
        toast('Bạn không còn ngồi ở bàn này');
        navigate('/');
        break;
      case 'error':
        this.isPending = false;
        this.isSendingAll = false;
        toast(message.message);
        this.draw();
        break;
    }
  }

  update(room) {
    const previous = this.room;
    const isNewGame = previous?.game?.id !== room.game?.id;
    const moved = isNewGame || previous?.game?.view.log.length !== room.game?.view.log.length;
    this.room = room;
    this.deadline = room.game?.timeLeft ? performance.now() + room.game.timeLeft : null;
    if (room.status === 'result' && previous?.status === 'playing' && !room.practice) refreshSession().catch(() => {});
    if (isNewGame) {
      this.judgements = [];
      this.isResultOpen = false;
      this.isSendingAll = false;
    }
    if (moved) {
      this.isPending = false;
      this.hint = null;
      this.selected = null;
      this.announce(room);
    }
    keepAwake(room.status === 'playing');
    this.showPhrases(room);
    this.scheduleResult(room);
    this.continueSending();
    animateCards(this.table, () => this.draw(), originOf);
  }

  announce({ game, status }) {
    if (!game) return;
    const last = game.view.log.at(-1);
    const { result } = game.view;
    if (result) playSound(result.winner === game.mySeat ? 'win' : 'card');
    else if (last?.type === 'eat') playSound('eat');
    else if (status === 'playing' && game.view.turn === game.mySeat && game.view.phase === 'draw') playSound('turn');
    else playSound('card');
  }

  scheduleResult({ status }) {
    if (status !== 'result') {
      clearTimeout(this.resultTimer);
      this.resultTimer = null;
    } else if (!this.resultTimer) {
      this.resultTimer = setTimeout(() => {
        this.isResultOpen = true;
        this.draw();
      }, RESULT_DELAY_MS);
    }
  }

  // ---- Thao tác -------------------------------------------------------

  /** Gửi một yêu cầu tới server. Trả về false và báo cho người chơi nếu đang mất mạng. */
  send(message) {
    const isSent = this.connection.send(message);
    if (!isSent) toast('Đang nối lại, thử lại sau giây lát');
    return isSent;
  }

  /** Việc của nút chỉ bấm một lần: khóa nút tới lần vẽ sau để bấm liền tay không gửi hai lần. */
  sendOnce(message) {
    return (event) => {
      event.currentTarget.disabled = this.send(message);
    };
  }

  play(action) {
    if (this.isPending) return;
    this.isPending = this.send({ type: 'action', action });
    this.draw();
  }

  /** Chạm một lần để chọn hoặc bỏ chọn, chạm đúp để đánh luôn. */
  tapCard(card, time) {
    const isDouble = this.lastTap?.card === card && time - this.lastTap.time < DOUBLE_TAP_MS;
    this.lastTap = { card, time };
    const discard = this.legal.find((action) => action.type === 'discard' && action.card === card);
    if (isDouble && discard) {
      this.play(discard);
      return;
    }
    this.selected = this.selected === card ? null : card;
    this.draw();
  }

  /** Các phỏm nhận lá này, tính theo số thứ tự trên chiếu. */
  sendsOf(card) {
    return this.legal.filter((action) => action.type === 'send' && action.card === card);
  }

  /** Trong lúc kéo thì không vẽ lại, để lá bài không tuột khỏi ngón tay. */
  drag = {
    onStart: (card) => {
      this.isDragging = true;
      for (const { meld } of this.sendsOf(card))
        this.table.querySelector(`[data-meld="${meld}"]`)?.classList.add('meld--open');
    },
    onDrop: (card, meld) => {
      this.isDragging = false;
      const action =
        meld === null
          ? this.legal.find((item) => item.type === 'discard' && item.card === card)
          : this.sendsOf(card).find((item) => item.meld === meld);
      if (action && !this.isPending) {
        // Để nguyên lá bài ở chỗ vừa thả, nước được nhận thì nó bay tiếp từ đó.
        this.isPending = this.send({ type: 'action', action });
        if (this.isPending) return;
      } else if (this.legal.length > 0) {
        toast('Lá này thuộc phỏm có lá ăn, không đánh được');
      }
      this.draw();
    },
    onCancel: () => {
      this.isDragging = false;
      this.draw();
    },
  };

  /** Gửi vào phỏm lần lượt từng lá, server nhận lá này rồi mới tới lá sau. */
  sendAllCards() {
    this.isSendingAll = true;
    this.play(this.sendable);
  }

  continueSending() {
    clearTimeout(this.sendTimer);
    if (!this.isSendingAll) return;
    const { sendable } = this;
    if (sendable) this.sendTimer = setTimeout(() => this.play(sendable), AUTO_SEND_MS);
    else this.isSendingAll = false;
  }

  /** Hiện những câu mới nói. Mỗi câu kèm lúc nói nên không bị hiện lại khi bàn cập nhật. */
  showPhrases({ seats }) {
    seats.forEach((occupant, index) => {
      const phrase = occupant?.phrase;
      if (!phrase || this.bubbles.get(index)?.at === phrase.at) return;
      const bubble = { at: phrase.at, text: PHRASES[phrase.index] };
      this.bubbles.set(index, bubble);
      setTimeout(() => {
        bubble.text = null;
        this.draw();
      }, BUBBLE_MS);
    });
  }

  async leave() {
    const isRatedGame = this.room.status === 'playing' && !this.room.practice;
    const question = {
      title: 'Rời bàn giữa ván?',
      body: 'A05 sẽ đánh nốt thay bạn và ván này vẫn tính Elo.',
      accept: 'Rời bàn',
    };
    if (isRatedGame && !(await confirmAction(question))) return;
    this.connection.send({ type: 'leave' });
    navigate('/');
  }

  // ---- Vẽ -------------------------------------------------------------

  get legal() {
    return this.room?.game?.legal ?? [];
  }

  get sendable() {
    return this.legal.find(({ type }) => type === 'send');
  }

  draw() {
    const { room } = this;
    if (!room || this.isDragging) return;
    const hasGame = room.game && room.status !== 'waiting';
    const focusedCard = document.activeElement?.closest('.hand') ? document.activeElement.dataset.card : null;
    this.table.replaceChildren(this.header(), ...(hasGame ? this.gameParts() : [this.waitingMat()]));
    const scrolled = this.side.querySelector('.history__list')?.scrollTop ?? 0;
    this.side.replaceChildren(...(hasGame ? this.sideParts() : []));
    const history = this.side.querySelector('.history__list');
    if (history) history.scrollTop = scrolled;
    this.root.classList.toggle('room--waiting', !hasGame);
    this.fit();
    // Vẽ lại làm mất tiêu điểm, trả về đúng lá cho người dùng bàn phím.
    if (focusedCard) this.table.querySelector(`.hand [data-card="${focusedCard}"]`)?.focus();
  }

  /** Thu nhỏ dần lá bài trên chiếu cho tới khi nút bấm nằm gọn trong cửa sổ. */
  fit = () => {
    const available = parseFloat(getComputedStyle(this.table).minHeight);
    for (const shrink of SHRINK_STEPS) {
      this.table.style.setProperty('--shrink', shrink);
      if (this.table.offsetHeight <= available + 1) return;
    }
  };

  header() {
    const { room } = this;
    return h(
      'div',
      { class: 'room__header' },
      h('strong', null, room.practice ? 'Luyện tập' : `Bàn ${room.code}`),
      room.round > 0 && h('span', { class: 'muted' }, `Ván ${room.round}`),
      h('span', { class: 'spacer' }),
      // Chỉ hiện khi thanh trên cùng nhường chỗ cho bàn chơi.
      h(
        'span',
        { class: 'room__sound' },
        soundButton(() => this.draw()),
      ),
      room.humanCount > 1 &&
        dropdown({
          className: 'phrases',
          label: 'Nói',
          items: PHRASES.map((text, phrase) =>
            button(text, () => this.send({ type: 'phrase', phrase }), { kind: 'button--quiet button--small' }),
          ),
          isOpen: this.isTalking,
          onToggle: (isOpen) => (this.isTalking = isOpen),
        }),
      button('Rời bàn', () => this.leave(), { kind: 'button--small' }),
    );
  }

  waitingMat() {
    const { room } = this;
    const filled = room.seats.filter(Boolean).length;
    const seats = room.seats.map((occupant, index) => {
      const position = positionOf(index, Math.max(0, room.mySeat), room.size);
      if (occupant) {
        const removable = room.isHost && occupant.kind === 'bot';
        return seat(
          position,
          plate({
            ...occupant,
            index,
            note: [occupant.isHost && 'Chủ bàn, ', playerNote(occupant)],
            total: undefined,
            bubble: this.bubbles.get(index)?.text,
          }),
          removable && button('Bỏ ra', this.sendOnce({ type: 'removeBot', seat: index }), { kind: 'button--small' }),
        );
      }
      if (!room.isHost) return seat(position, h('div', { class: 'empty-seat' }, 'Ghế trống'));
      const select = h(
        'select',
        { class: 'input', 'aria-label': 'Cấp độ A05', onChange: (event) => (this.botLevel = event.target.value) },
        levels.map(({ id, name }) => h('option', { value: id, selected: id === this.botLevel }, name)),
      );
      return seat(
        position,
        h(
          'div',
          { class: 'empty-seat' },
          h('span', { class: 'empty-seat__label' }, 'Ghế trống'),
          select,
          button('Thêm A05', (event) => this.sendOnce({ type: 'addBot', level: select.value })(event), {
            kind: 'button--small',
          }),
        ),
      );
    });
    const start = button('Chia bài', this.sendOnce({ type: 'start' }), {
      kind: 'button--primary',
      disabled: filled < 2,
    });
    const canShare = Boolean(navigator.share) && matchMedia('(pointer: coarse)').matches;
    const invite = button(canShare ? 'Mời bạn' : 'Chép link mời', () => this.invite(canShare));
    return createMat(
      seats,
      h(
        'div',
        { class: 'center' },
        h(
          'div',
          { class: 'invite' },
          h('span', null, 'Mã bàn'),
          h('strong', null, room.code),
          h('span', null, room.isPublic ? 'Bàn mở, ai cũng vào được' : 'Bàn riêng, vào bằng mã'),
        ),
        h('div', { class: 'center__actions' }, invite, room.isHost && start),
        !room.isHost && h('p', { class: 'center__status' }, 'Chờ chủ bàn chia bài'),
      ),
    );
  }

  /** Điện thoại thì mở bảng chia sẻ sẵn có để gửi thẳng qua Zalo, Messenger; máy tính thì chép link. */
  async invite(canShare) {
    const { code } = this.room;
    try {
      if (canShare) {
        await navigator.share({ title: 'Phỏm A05', text: `Vào bàn ${code} đánh phỏm nhé`, url: location.href });
      } else {
        await navigator.clipboard.writeText(location.href);
        toast('Đã chép link mời');
      }
    } catch (error) {
      if (error.name !== 'AbortError') toast(`Gửi bạn bè mã ${code}`);
    }
  }

  gameParts() {
    const { room } = this;
    const { game } = room;
    const { view, summary } = game;
    const isOver = Boolean(view.result);
    const viewer = Math.max(0, game.mySeat);
    const sendTargets = new Map(
      this.legal
        .filter(({ type, card }) => type === 'send' && card === this.selected)
        .map((action) => [action.meld, action]),
    );

    const seats = game.players.map((player, index) => {
      const isMe = index === game.mySeat;
      const melds = view.table
        .map((meld, tableIndex) => ({ ...meld, index: tableIndex }))
        .filter(({ owner }) => owner === index)
        .map((meld) => ({
          ...meld,
          onClick: sendTargets.has(meld.index) ? () => this.play(sendTargets.get(meld.index)) : null,
        }));
      return seat(
        positionOf(index, viewer, view.players),
        plate({
          ...player,
          index: player.index < 0 ? index : player.index,
          isTurn: !isOver && view.turn === index,
          note: this.seatNote(index),
          timer:
            !isOver && view.turn === index && this.deadline !== null
              ? { left: Math.max(0, this.deadline - performance.now()), total: game.turnMs }
              : null,
          bubble: this.bubbles.get(player.index)?.text,
        }),
        seatCards({
          hand: summary && !isMe ? summary.hands[index] : isMe ? [] : null,
          handSize: view.handSizes[index],
          eaten: view.eaten[index],
          discards: view.discards[index],
          melds,
          highlight: new Map(view.offered && [[view.offered.card, 'card--fresh']]),
        }),
      );
    });

    const canDraw = !this.isPending && this.legal.some(({ type }) => type === 'draw');
    const mat = createMat(
      seats,
      centerPile({
        stockSize: view.stockSize,
        status: this.statusText(),
        onDraw: canDraw ? () => this.play({ type: 'draw' }) : null,
      }),
      isOver &&
        this.isResultOpen &&
        resultPanel({
          room,
          onNext: this.sendOnce({ type: 'start' }),
          onClose: () => {
            this.isResultOpen = false;
            this.draw();
          },
        }),
    );
    const dock = h(
      'div',
      { class: 'dock' },
      room.practice &&
        coachPanel({
          judgement: this.judgements.at(-1),
          hint: this.hint,
          offered: view.offered,
          compact: true,
        }),
      game.mySeat >= 0 &&
        handView({
          cards: view.hand,
          eaten: view.eaten[game.mySeat],
          selected: this.selected,
          canSelect: view.phase === 'discard' && this.legal.length > 0 && !this.isSendingAll,
          hinted: this.hint?.[0].action.card,
          onTap: (card, time) => this.tapCard(card, time),
          drag: this.drag,
        }),
      this.actions(),
    );
    return [mat, dock];
  }

  actions() {
    const { room } = this;
    const { game } = room;
    if (this.isIdle) {
      return h(
        'div',
        { class: 'action-bar' },
        h('span', { class: 'muted' }, 'Bàn tạm nghỉ vì lâu không ai đánh.'),
        button('Vào lại bàn', () => this.connection.reconnect(), { kind: 'button--primary' }),
      );
    }
    if (room.status === 'result') {
      const open = () => {
        this.isResultOpen = true;
        this.draw();
      };
      const choices = [
        button('Xem kết quả', open, { kind: 'button--primary' }),
        link('Phân tích ván', `/game/${game.id}`),
      ];
      return h('div', { class: 'action-bar' }, this.isResultOpen ? null : choices);
    }
    if (game.players[game.mySeat]?.isAuto) {
      return h(
        'div',
        { class: 'action-bar' },
        h('span', { class: 'muted' }, 'A05 đang đánh thay bạn.'),
        button('Tôi đánh tiếp', this.sendOnce({ type: 'resume' }), { kind: 'button--primary' }),
      );
    }
    return actionBar({
      legal: this.legal,
      view: game.view,
      players: game.players,
      selected: this.selected,
      isBusy: this.isPending || this.isSendingAll,
      canHint: room.practice && !this.hint,
      onPlay: (action) => this.play(action),
      onSendAll: () => this.sendAllCards(),
      onHint: this.sendOnce({ type: 'hint' }),
    });
  }

  seatNote(index) {
    const { view, players } = this.room.game;
    const { result } = view;
    if (result?.kind === 'points') {
      const entry = result.standings.find((item) => item.seat === index);
      return entry.isMom ? 'Móm' : `${entry.points} điểm rác`;
    }
    if (result?.winner === index) return 'Ù!';
    if (view.layOrder.includes(index) && !view.table.some(({ owner }) => owner === index)) return 'Móm';
    return playerNote(players[index]);
  }

  statusText() {
    const { view, players, mySeat } = this.room.game;
    if (view.result) return view.result.kind === 'u' ? `${players[view.result.winner].name} ù!` : 'Hết ván';
    if (view.turn !== mySeat) return `Chờ ${players[view.turn].name}`;
    if (view.phase === 'draw')
      return this.legal.some(({ type }) => type === 'eat')
        ? `Ăn ${cardName(view.offered.card)} hay bốc?`
        : 'Bốc một lá';
    if (view.phase === 'lay') return 'Lượt cuối: hạ phỏm';
    return this.legal.some(({ type }) => type === 'send') ? 'Gửi bài rồi đánh' : 'Chọn một lá để đánh';
  }

  sideParts() {
    const { game, practice } = this.room;
    return [
      practice && coachPanel({ judgement: this.judgements.at(-1), hint: this.hint, offered: game.view.offered }),
      historyPanel({ log: game.view.log, players: game.players }),
    ].filter(Boolean);
  }
}

export default async function showRoom(root, { code }) {
  document.title = `Bàn ${code} | Phỏm A05`;
  let joined;
  try {
    joined = await asUser(() => post(`/rooms/${encodeURIComponent(code)}/join`));
  } catch (error) {
    return showFailure(root, { title: 'Không vào được bàn', message: error.message });
  }
  if (!joined) return navigate('/', { replace: true });
  const page = new RoomPage(root, openSocket);
  return () => {
    page.dispose();
    refreshSession().catch(() => {});
  };
}

/** Bàn luyện tập trên máy này. Chưa có bàn nào thì về trang chủ để chọn đối thủ. */
export function showPractice(root) {
  document.title = 'Luyện tập | Phỏm A05';
  if (!hasPractice()) return navigate('/', { replace: true });
  const page = new RoomPage(root, openPractice);
  return () => page.dispose();
}
