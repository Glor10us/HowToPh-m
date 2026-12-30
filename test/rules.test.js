import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardName, orderedDeck, parseCard, parseCards, shuffledDeck, sumPoints } from '../src/shared/cards.js';
import {
  arrangements,
  bestArrangement,
  canExtend,
  coversEaten,
  groupHand,
  hasNoLinks,
  isMeld,
  maxCovered,
} from '../src/shared/melds.js';
import { createGame, legalActions, play, replay, viewFor } from '../src/game/phom.js';
import { createRandom, intFrom } from '../src/shared/random.js';

const c = parseCards;

/** Xếp bộ bài để từng người nhận đúng bài mong muốn; `stock` là thứ tự bốc. */
function stackDeck(hands, stock = []) {
  const wanted = hands.map(c);
  const extra = wanted[0].splice(9);
  const drawn = c(stock.join(' '));
  const used = new Set([...wanted.flat(), ...extra, ...drawn]);
  const rest = orderedDeck().filter((card) => !used.has(card));
  const stockSize = hands.length * 4 - 1;
  const filler = rest.splice(0, stockSize - drawn.length);
  return [...wanted.flat(), ...extra, ...filler, ...drawn.reverse(), ...rest];
}

const discard = (state, name) => play(state, { type: 'discard', card: parseCard(name) });
const draw = (state) => play(state, { type: 'draw' });

test('đọc và viết tên lá bài', () => {
  for (const card of orderedDeck()) assert.equal(parseCard(cardName(card)), card);
  assert.equal(parseCard('1♠'), -1);
  assert.equal(sumPoints(c('A♠ 10♦ K♥')), 24);
});

test('nhận diện phỏm', () => {
  assert.ok(isMeld(c('7♠ 7♦ 7♥')));
  assert.ok(isMeld(c('A♠ 2♠ 3♠')));
  assert.ok(isMeld(c('9♦ 10♦ J♦ Q♦ K♦')));
  assert.ok(!isMeld(c('Q♠ K♠ A♠')), 'A không đứng sau K');
  assert.ok(!isMeld(c('7♠ 8♠')));
  assert.ok(!isMeld(c('7♠ 8♠ 9♦')));
});

test('xếp bài để ít rác nhất', () => {
  const { melds, free } = bestArrangement(c('7♠ 7♦ 7♥ 8♠ 9♠ K♦ K♥ 2♣ 3♦'));
  assert.equal(melds.length, 1);
  assert.equal(sumPoints(free), 7 + 7 + 13 + 13 + 2 + 3, 'nên giữ 7-8-9 bích');
});

test('mỗi phỏm chỉ có một lá ăn', () => {
  const run = c('5♠ 6♠ 7♠ 8♠ 9♠');
  assert.ok(coversEaten(run, c('5♠')));
  assert.ok(!coversEaten(run, c('5♠ 9♠')));
  assert.ok(coversEaten([...run, ...c('10♠')], c('5♠ 9♠')), 'dây sáu lá tách được thành hai phỏm');
  assert.equal(bestArrangement(c('5♠ 6♠ K♦'), c('5♠')), null);
});

test('mọi cách xếp đều hợp lệ và không thiếu lá so với cách khác', () => {
  for (let seed = 0; seed < 300; seed++) {
    const hand = shuffledDeck(intFrom(createRandom(seed)))
      .slice(0, 10)
      .map((card) => card % 28);
    const cards = [...new Set(hand)];
    const best = bestArrangement(cards);
    const all = arrangements(cards);
    for (const melds of all) {
      assert.ok(melds.every(isMeld));
      assert.equal(new Set(melds.flat()).size, melds.flat().length);
    }
    if (all.length) assert.equal(sumPoints(all[0].flat()), sumPoints(best.melds.flat()));
    const { melds, pairs, singles } = groupHand(cards);
    assert.deepEqual([...melds, ...pairs, singles].flat().sort(), [...cards].sort());
  }
});

test('gửi bài vào phỏm', () => {
  assert.ok(canExtend(c('7♠ 7♦ 7♥'), parseCard('7♣')));
  assert.ok(canExtend(c('5♠ 6♠ 7♠'), parseCard('8♠')));
  assert.ok(canExtend(c('5♠ 6♠ 7♠'), parseCard('4♠')));
  assert.ok(!canExtend(c('5♠ 6♠ 7♠'), parseCard('9♠')));
  assert.ok(!canExtend(c('J♠ Q♠ K♠'), parseCard('A♠')));
  assert.ok(!canExtend(c('A♠ 2♠ 3♠'), parseCard('K♠')));
});

test('chia bài: người đi đầu 10 lá, nọc đủ bốn vòng', () => {
  for (const players of [2, 3, 4]) {
    const state = createGame({ players, dealer: 1, deck: shuffledDeck(intFrom(createRandom(8))) });
    assert.deepEqual(
      state.hands.map((hand) => hand.length),
      Array.from({ length: players }, (_, i) => (i === 1 ? 10 : 9)),
    );
    assert.equal(state.stock.length, players * 4 - 1);
  }
});

test('ăn bài: trả tiền ngay, phải giữ phỏm có lá ăn', () => {
  const state = createGame({
    players: 2,
    deck: stackDeck(['7♠ K♠ K♣ 2♦ 4♦ 9♥ J♥ 10♣ 5♣ 3♥', '7♦ 7♥ A♣ 3♣ 6♣ 9♣ Q♠ 8♠ 5♦']),
  });
  discard(state, '7♠');
  assert.deepEqual(
    legalActions(state).map(({ type }) => type),
    ['eat', 'draw'],
  );
  play(state, { type: 'eat' });
  assert.deepEqual(state.eatDelta, [-1, 1]);
  assert.deepEqual(state.discards[0], []);
  const allowed = legalActions(state).map(({ card }) => cardName(card));
  for (const name of ['7♠', '7♦', '7♥']) assert.ok(!allowed.includes(name), `không được đánh ${name}`);
  assert.throws(() => discard(state, '7♦'), /không hợp lệ/);
});

test('ù: chín lá thành phỏm, mỗi người trả 5', () => {
  const deck = stackDeck([
    '7♠ 7♦ 7♥ 2♣ 3♣ 4♣ J♥ Q♥ K♥ 9♠',
    'A♠ 3♦ 5♠ 8♦ 10♣ Q♠ K♣ 4♥ 6♥',
    '2♠ 4♠ 6♠ 8♠ 10♠ 9♦ J♦ A♥ 5♣',
  ]);
  const { result, phase } = createGame({ players: 3, deck });
  assert.equal(phase, 'over');
  assert.equal(result.uKind, 'normal');
  assert.deepEqual(result.delta, [10, -5, -5]);
});

test('ù tròn: đủ mười lá, trả gấp đôi', () => {
  const deck = stackDeck(['7♠ 7♦ 7♥ 2♣ 3♣ 4♣ 5♣ J♥ Q♥ K♥', 'A♠ 3♦ 5♠ 8♦ 10♣ Q♠ K♣ 4♥ 6♥']);
  const { result } = createGame({ players: 2, deck });
  assert.equal(result.uKind, 'full');
  assert.deepEqual(result.delta, [10, -10]);
});

test('ù khan: không có cạ nào', () => {
  const hand = c('A♠ 4♠ 7♠ 10♠ 2♣ 5♣ 8♣ 3♦ 6♦ 9♦');
  assert.ok(hasNoLinks(hand));
  const { result } = createGame({
    players: 2,
    deck: stackDeck(['A♠ 4♠ 7♠ 10♠ 2♣ 5♣ 8♣ 3♦ 6♦ 9♦', 'K♠ K♣ K♦ A♥ 2♥ 4♥ 5♥ 7♥ 8♥']),
  });
  assert.equal(result.uKind, 'dry');
});

test('ăn ba cây rồi ù: người bị ăn đền cả làng', () => {
  // Người 1 ăn 7♠, 4♣, J♥ của người 0 rồi ù.
  const deck = stackDeck(
    ['7♠ 4♣ J♥ A♠ A♦ 9♦ 9♠ 6♦ K♠ K♣', '7♦ 7♥ 2♣ 3♣ Q♥ K♥ 8♠ 10♠ 5♠', '3♠ 3♦ 6♠ 6♥ 10♦ Q♦ Q♠ 8♦ 2♥'],
    ['A♣', 'K♦', 'A♥', '9♥'],
  );
  const state = createGame({ players: 3, deck });
  discard(state, '7♠');
  play(state, { type: 'eat' });
  discard(state, '8♠');
  draw(state);
  discard(state, 'Q♠');
  draw(state);
  discard(state, '4♣');
  play(state, { type: 'eat' });
  discard(state, '10♠');
  draw(state);
  discard(state, '10♦');
  draw(state);
  discard(state, 'J♥');
  play(state, { type: 'eat' });
  assert.equal(state.result.paidBy, 0);
  assert.deepEqual(state.result.rankDelta, [-10, 10, 0]);
  assert.deepEqual(state.eatDelta, [-6, 6, 0]);
});

/** Đánh hết ván bằng cách chọn nước ngẫu nhiên hợp lệ. */
function playRandomly(players, seed) {
  const random = createRandom(seed);
  const pick = intFrom(random);
  const record = { players, dealer: pick(players), deck: shuffledDeck(pick), actions: [] };
  const state = createGame(record);
  while (state.phase !== 'over') {
    const actions = legalActions(state);
    assert.ok(actions.length > 0, 'luôn phải có nước đi');
    record.actions.push(play(state, actions[pick(actions.length)]));
  }
  return { record, state };
}

test('ván ngẫu nhiên luôn kết thúc đúng luật', () => {
  let secondLays = 0;
  for (let seed = 0; seed < 3000; seed++) {
    const players = 2 + (seed % 3);
    const { record, state } = playRandomly(players, seed);
    const { result } = state;
    const cards = [
      ...state.stock,
      ...state.hands.flat(),
      ...state.discards.flat(),
      ...state.table.flatMap((meld) => meld.cards),
    ];
    assert.equal(new Set(cards).size, players * 13, 'không mất hay thừa lá nào');
    assert.equal(
      result.delta.reduce((a, b) => a + b),
      0,
      'điểm luôn cân',
    );
    assert.ok(state.table.every(({ cards: meld }) => isMeld(meld)));
    if (result.kind === 'points') {
      assert.equal(state.layOrder.length, players, 'ai cũng có lượt hạ');
      assert.equal(state.stock.length, 0);
      const [first, ...others] = result.standings;
      for (const other of others)
        assert.ok(first.isMom <= other.isMom && (first.isMom || other.isMom || first.points <= other.points));
    }
    secondLays += state.log.filter(
      (entry, i, log) => entry.type === 'lay' && log.slice(0, i).some((e) => e.type === 'lay' && e.seat === entry.seat),
    ).length;
    assert.deepEqual(replay(record).result, result, 'xem lại ra đúng kết quả');
  }
  assert.ok(secondLays > 0, 'có những ván tái phỏm');
});

test('góc nhìn người chơi không lộ bài úp', () => {
  const state = createGame({ players: 4, deck: shuffledDeck(intFrom(createRandom(21))) });
  play(state, legalActions(state)[0]);
  draw(state);
  const view = viewFor(state, 3);
  assert.equal(view.hands, undefined);
  assert.equal(view.stock, undefined);
  assert.equal(view.log.find((entry) => entry.type === 'draw').card, null);
  const text = JSON.stringify(view);
  assert.ok(!text.includes(JSON.stringify(state.hands[1])));
  assert.equal(maxCovered(view.hand) >= 0, true);
});
