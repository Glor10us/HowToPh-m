/**
 * Máy trạng thái của một ván phỏm. Đây là nơi duy nhất cài luật chơi:
 * server, engine A05 và phần phân tích đều chạy trên cùng các hàm này.
 *
 * Một lượt: bốc hoặc ăn → (lượt cuối: hạ phỏm, gửi bài) → đánh một lá.
 */
import { rankOf, sumPoints, suitOf, byRank } from '../shared/cards.js';
import { arrangements, canCover, canExtend, coversEaten, hasMeld, hasNoLinks } from '../shared/melds.js';
import {
  EATS_FOR_PENALTY,
  eatPrice,
  HAND_SIZE,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PAY,
  PHASE,
  TURNS_PER_PLAYER,
} from '../shared/rules.js';

const perPlayer = (players, make) => Array.from({ length: players }, (_, seat) => make(seat));

export function createGame({ players, dealer = 0, deck }) {
  if (players < MIN_PLAYERS || players > MAX_PLAYERS) throw new RangeError('Phỏm cần 2–4 người chơi');
  const dealt = players * HAND_SIZE;
  const hands = perPlayer(players, (seat) => deck.slice(seat * HAND_SIZE, (seat + 1) * HAND_SIZE));
  hands[dealer].push(deck[dealt]);

  const state = {
    players,
    dealer,
    turn: dealer,
    phase: PHASE.DISCARD,
    hands,
    stock: deck.slice(dealt + 1, dealt + players * TURNS_PER_PLAYER),
    /** Lá đã ăn còn giữ trên tay. */
    eaten: perPlayer(players, () => []),
    eatCount: perPlayer(players, () => 0),
    discards: perPlayer(players, () => []),
    /** Phỏm đã hạ: { owner, cards }. */
    table: [],
    /** Thứ tự hạ bài, người móm cũng được ghi lượt. */
    layOrder: [],
    /** Lá vừa đánh mà người kế tiếp có thể ăn: { card, seat, isLast }. */
    offered: null,
    eatDelta: perPlayer(players, () => 0),
    /** Các lá đã lộ, bitmask 13 bit cho từng chất. */
    revealed: [0, 0, 0, 0],
    acted: perPlayer(players, () => false),
    result: null,
    log: [],
  };
  if (hasNoLinks(hands[dealer])) finishWithU(state, dealer, 'dry');
  else enterMainPhase(state);
  return state;
}

/** Bản sao để giả lập, không mang theo nhật ký. */
export function cloneForSearch(state) {
  return {
    ...state,
    hands: state.hands.map((hand) => hand.slice()),
    stock: state.stock.slice(),
    eaten: state.eaten.map((cards) => cards.slice()),
    eatCount: state.eatCount.slice(),
    discards: state.discards.map((cards) => cards.slice()),
    table: state.table.map(({ owner, cards }) => ({ owner, cards: cards.slice() })),
    layOrder: state.layOrder.slice(),
    eatDelta: state.eatDelta.slice(),
    revealed: state.revealed.slice(),
    acted: state.acted.slice(),
    log: null,
  };
}

export const hasMeldOnTable = (state, seat) => state.table.some((meld) => meld.owner === seat);
const previousSeat = (state, seat) => (seat + state.players - 1) % state.players;
export const nextSeat = (state, seat) => (seat + 1) % state.players;

/** Sau khi đã bốc/ăn: đây có phải lượt cuối của người đang đánh không. */
export const isFinalTurn = (state) => state.stock.length < state.players;

export function canEat(state) {
  const { offered, turn } = state;
  if (state.phase !== PHASE.DRAW || !offered) return false;
  return coversEaten([...state.hands[turn], offered.card], [...state.eaten[turn], offered.card]);
}

export function legalSends(state) {
  if (state.phase !== PHASE.DISCARD || !hasMeldOnTable(state, state.turn)) return [];
  const sends = [];
  for (const card of state.hands[state.turn]) {
    state.table.forEach((meld, index) => {
      if (canExtend(meld.cards, card)) sends.push({ type: 'send', card, meld: index });
    });
  }
  return sends;
}

function legalDiscards(state) {
  const hand = state.hands[state.turn];
  const eaten = state.eaten[state.turn];
  return hand
    .filter(
      (card) =>
        !eaten.includes(card) &&
        (eaten.length === 0 ||
          coversEaten(
            hand.filter((c) => c !== card),
            eaten,
          )),
    )
    .map((card) => ({ type: 'discard', card }));
}

export function legalActions(state) {
  switch (state.phase) {
    case PHASE.DRAW:
      return canEat(state) ? [{ type: 'eat' }, { type: 'draw' }] : [{ type: 'draw' }];
    case PHASE.LAY:
      return arrangements(state.hands[state.turn], state.eaten[state.turn]).map((melds) => ({ type: 'lay', melds }));
    case PHASE.DISCARD:
      return [...legalSends(state), ...legalDiscards(state)];
    default:
      return [];
  }
}

export function actionKey(action) {
  switch (action?.type) {
    case 'lay': {
      if (!Array.isArray(action.melds) || !action.melds.every(Array.isArray)) return 'invalid';
      const melds = action.melds.map((meld) => [...meld].sort(byRank).join('.'));
      return `lay:${melds.sort().join('|')}`;
    }
    case 'send':
      return `send:${action.card}:${action.meld}`;
    case 'discard':
      return `discard:${action.card}`;
    default:
      return String(action?.type);
  }
}

/** Kiểm tra nước đi rồi mới thực hiện. Trả về nước đi đã chuẩn hóa. */
export function play(state, action) {
  const key = actionKey(action);
  const legal = legalActions(state).find((candidate) => actionKey(candidate) === key);
  if (!legal) throw new Error('Nước đi không hợp lệ');
  advance(state, legal);
  return legal;
}

/** Thực hiện một nước đi đã biết chắc là hợp lệ. */
export function advance(state, action) {
  switch (action.type) {
    case 'draw':
      return drawCard(state);
    case 'eat':
      return eatCard(state);
    case 'lay':
      return layMelds(state, action.melds);
    case 'send':
      return sendCard(state, action);
    case 'discard':
      return discardCard(state, action.card);
    default:
      throw new Error(`Không rõ nước đi: ${action.type}`);
  }
}

function drawCard(state) {
  const seat = state.turn;
  const card = state.stock.pop();
  state.log?.push({ type: 'draw', seat, card, declined: state.offered?.card ?? null });
  state.offered = null;
  state.hands[seat].push(card);
  enterMainPhase(state);
}

function eatCard(state) {
  const seat = state.turn;
  const { card, seat: from, isLast } = state.offered;
  const price = eatPrice(state.eatCount[seat], isLast);
  state.log?.push({ type: 'eat', seat, card, from, price, isLast });
  state.offered = null;
  state.discards[from].pop();
  state.hands[seat].push(card);
  state.eaten[seat].push(card);
  state.eatCount[seat]++;
  state.eatDelta[seat] += price;
  state.eatDelta[from] -= price;
  enterMainPhase(state);
}

/** Người đang đánh vừa đủ bài: xét ù, rồi xét có phải lượt hạ bài. */
function enterMainPhase(state) {
  const seat = state.turn;
  const hand = state.hands[seat];
  const hasLaid = state.layOrder.includes(seat);
  state.acted[seat] = true;

  if (!hasLaid && canCover(hand, state.eaten[seat], HAND_SIZE)) {
    return finishWithU(state, seat, canCover(hand, state.eaten[seat], HAND_SIZE + 1) ? 'full' : 'normal');
  }
  state.phase = PHASE.DISCARD;
  if (!isFinalTurn(state)) return;

  if (hasMeld(hand)) {
    state.phase = PHASE.LAY;
  } else if (!hasLaid) {
    state.layOrder.push(seat);
    state.log?.push({ type: 'mom', seat });
  }
}

function layMelds(state, melds) {
  const seat = state.turn;
  state.log?.push({ type: 'lay', seat, melds: melds.map((meld) => meld.slice()) });
  for (const meld of melds) {
    state.table.push({ owner: seat, cards: meld.slice() });
    for (const card of meld) removeFromHand(state, seat, card);
  }
  state.eaten[seat] = [];
  if (!state.layOrder.includes(seat)) state.layOrder.push(seat);
  state.phase = PHASE.DISCARD;
  endTurnIfHandEmpty(state);
}

function sendCard(state, { card, meld: index }) {
  const seat = state.turn;
  const meld = state.table[index];
  state.log?.push({ type: 'send', seat, card, owner: meld.owner, meld: index });
  meld.cards.push(card);
  meld.cards.sort(byRank);
  removeFromHand(state, seat, card);
  endTurnIfHandEmpty(state);
}

function discardCard(state, card) {
  const seat = state.turn;
  const isLast = state.layOrder.includes(seat);
  state.log?.push({ type: 'discard', seat, card, isLast });
  removeFromHand(state, seat, card);
  state.discards[seat].push(card);
  state.offered = { card, seat, isLast };
  endTurn(state);
}

/** Bỏ một lá khỏi tay và đánh dấu là đã lộ. */
function removeFromHand(state, seat, card) {
  const hand = state.hands[seat];
  hand.splice(hand.indexOf(card), 1);
  state.revealed[suitOf(card)] |= 1 << rankOf(card);
}

function endTurnIfHandEmpty(state) {
  if (state.hands[state.turn].length > 0) return;
  state.offered = null;
  endTurn(state);
}

function endTurn(state) {
  if (state.stock.length === 0) return finishByPoints(state);
  state.turn = nextSeat(state, state.turn);
  state.phase = PHASE.DRAW;
  if (!state.acted[state.turn] && hasNoLinks(state.hands[state.turn])) finishWithU(state, state.turn, 'dry');
}

function finishWithU(state, winner, kind) {
  const price = { normal: PAY.u, full: PAY.fullU, dry: PAY.dryU }[kind];
  const feeder = previousSeat(state, winner);
  const isPenalty = kind !== 'dry' && state.eatCount[winner] >= EATS_FOR_PENALTY;
  const rankDelta = perPlayer(state.players, () => 0);
  for (let seat = 0; seat < state.players; seat++) {
    if (seat === winner) continue;
    rankDelta[isPenalty ? feeder : seat] -= price;
    rankDelta[winner] += price;
  }
  const standings = perPlayer(state.players, (seat) => ({
    seat,
    place: seat === winner ? 1 : 2,
    points: seat === winner ? 0 : sumPoints(state.hands[seat]),
    isMom: false,
  })).sort((a, b) => a.place - b.place || a.seat - b.seat);
  state.log?.push({ type: 'u', seat: winner, kind });
  finish(state, { kind: 'u', uKind: kind, winner, paidBy: isPenalty ? feeder : null, standings, rankDelta });
}

function finishByPoints(state) {
  const standings = perPlayer(state.players, (seat) => ({
    seat,
    points: sumPoints(state.hands[seat]),
    isMom: !hasMeldOnTable(state, seat),
  })).sort(
    (a, b) =>
      a.isMom - b.isMom ||
      (a.isMom ? 0 : a.points - b.points) ||
      state.layOrder.indexOf(a.seat) - state.layOrder.indexOf(b.seat),
  );
  const winner = standings[0].seat;
  const rankDelta = perPlayer(state.players, () => 0);
  standings.forEach((entry, index) => {
    entry.place = index + 1;
    if (index === 0) return;
    const price = entry.isMom ? PAY.mom : PAY.behind[index - 1];
    rankDelta[entry.seat] -= price;
    rankDelta[winner] += price;
  });
  finish(state, { kind: 'points', uKind: null, winner, paidBy: null, standings, rankDelta });
}

function finish(state, result) {
  state.phase = PHASE.OVER;
  state.offered = null;
  state.result = {
    ...result,
    eatDelta: state.eatDelta.slice(),
    delta: result.rankDelta.map((value, seat) => value + state.eatDelta[seat]),
  };
}

/**
 * Những gì người ngồi ở `seat` được phép biết. A05 cũng chỉ nhận đối tượng này,
 * nên engine không thể nhìn trộm bài đối thủ hay thứ tự nọc.
 */
export function viewFor(state, seat) {
  return {
    players: state.players,
    dealer: state.dealer,
    seat,
    turn: state.turn,
    phase: state.phase,
    hand: state.hands[seat]?.slice() ?? [],
    handSizes: state.hands.map((hand) => hand.length),
    stockSize: state.stock.length,
    eaten: state.eaten.map((cards) => cards.slice()),
    eatCount: state.eatCount.slice(),
    discards: state.discards.map((cards) => cards.slice()),
    table: state.table.map(({ owner, cards }) => ({ owner, cards: cards.slice() })),
    layOrder: state.layOrder.slice(),
    offered: state.offered && { ...state.offered },
    eatDelta: state.eatDelta.slice(),
    revealed: state.revealed.slice(),
    acted: state.acted.slice(),
    result: state.result,
    log: (state.log ?? []).map((entry) =>
      entry.type === 'draw' && entry.seat !== seat ? { ...entry, card: null } : entry,
    ),
  };
}

/** Dựng lại ván từ bản ghi { players, dealer, deck, actions } đã biết là đúng luật, dừng trước nước thứ `until`. */
export function replay(record, until = record.actions.length) {
  const state = createGame(record);
  for (const action of record.actions.slice(0, until)) advance(state, action);
  return state;
}
