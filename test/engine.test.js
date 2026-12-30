import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGame, legalActions, actionKey, play, viewFor } from '../src/game/phom.js';
import { cardName, parseCards, shuffledDeck } from '../src/shared/cards.js';
import { isLinked, maxCovered } from '../src/shared/melds.js';
import { createRandom, intFrom } from '../src/shared/random.js';
import { chooseAction, evaluateActions, evaluateInParallel, runTrials } from '../src/engine/a05.js';
import { advise } from '../src/engine/advice.js';
import { createWorldSampler } from '../src/engine/belief.js';
import { accuracyOf, judgeMove } from '../src/engine/judge.js';
import { LEVELS } from '../src/engine/levels.js';
import { updateElos } from '../src/shared/elo.js';

const deal = (seed, players = 4) =>
  createGame({ players, dealer: seed % players, deck: shuffledDeck(intFrom(createRandom(seed))) });

/** Chạy các phần việc ngay tại chỗ thay cho nhóm luồng. */
const run = async (view, part) => runTrials(view, part);

/** Đánh ván bằng một cấp độ, gọi `visit` trước mỗi nước. */
function playGame(state, level, visit = () => {}) {
  let moves = 0;
  while (state.phase !== 'over') {
    visit(state);
    play(state, chooseAction(viewFor(state, state.turn), level, { seed: ++moves }));
  }
}

test('thế giới suy đoán luôn khớp với những gì đã lộ', () => {
  for (let seed = 0; seed < 60; seed++) {
    playGame(deal(seed, 2 + (seed % 3)), 'novice', (state) => {
      const view = viewFor(state, state.turn);
      const world = createWorldSampler(view, createRandom(seed))();
      assert.deepEqual(world.hands[view.seat], view.hand);
      assert.deepEqual(
        world.hands.map((hand) => hand.length),
        view.handSizes,
      );
      assert.equal(world.stock.length, view.stockSize);
      const all = [
        ...world.hands.flat(),
        ...world.stock,
        ...world.discards.flat(),
        ...world.table.flatMap(({ cards }) => cards),
      ];
      assert.equal(new Set(all).size, all.length, 'không lá nào xuất hiện hai lần');
      world.eaten.forEach((eaten, seat) => {
        if (eaten.length) assert.ok(maxCovered(world.hands[seat], eaten) >= 3);
      });
    });
  }
});

test('mọi cấp độ chỉ chọn nước hợp lệ', () => {
  for (const { id } of LEVELS) {
    playGame(deal(4), id);
    playGame(deal(5, 2), id);
  }
});

test('A05 không phá phỏm và không phá cạ vô cớ khi có lá lẻ', async () => {
  const { options } = await advise({ hand: parseCards('7♠ 7♦ 7♥ 2♣ 3♣ 9♥ 10♥ 4♦ 5♦ K♠'), seen: [] }, run);
  const find = (name) => options.find(({ action }) => cardName(action.card) === name);
  assert.equal(find('K♠').grade, 'best', 'lá lẻ to nhất phải thuộc hạng tốt nhất');
  const breaking = find('7♦');
  assert.ok(breaking.loss > 0.8, 'phá phỏm phải bị trừ nặng');
});

test('Cố vấn: phá phỏm luôn bị xếp dưới các lá lẻ', async () => {
  const { options } = await advise({ hand: parseCards('K♠ K♦ K♥ 9♣ 9♦ J♦ A♠ 2♣ 5♣ 6♥'), seen: [] }, run);
  const kings = options.slice(-3);
  assert.ok(
    kings.every(({ action, grade }) => cardName(action.card).startsWith('K') && ['mistake', 'blunder'].includes(grade)),
  );
  assert.equal(new Set(options.map(({ sims }) => sims)).size, 1, 'mọi lá được tính số ván như nhau');
});

test('Cố vấn nhận ra bài đã ù', async () => {
  assert.equal((await advise({ hand: parseCards('7♠ 7♦ 7♥ 2♣ 3♣ 4♣ J♥ Q♥ K♥ 9♠'), seen: [] }, run)).isU, true);
});

test('kết quả tính lặp lại được với cùng hạt giống', () => {
  const view = viewFor(deal(9), deal(9).turn);
  const run = () => evaluateActions(view, { sims: 80, seed: 7 });
  assert.deepEqual(run(), run());
});

test('chấm nước đi: phá phỏm bị coi là sai lầm, nước tốt nhất đạt điểm tối đa', () => {
  const seed = Array.from({ length: 500 }, (_, i) => i).find((i) => {
    const state = deal(i);
    return state.phase === 'discard' && maxCovered(state.hands[state.turn]) === 3;
  });
  const state = deal(seed);
  const hand = state.hands[state.turn];
  const meldCard = hand.find((card) => maxCovered(hand.filter((other) => other !== card)) === 0);
  const bad = judgeMove(state, { type: 'discard', card: meldCard }, { seed: 1 });
  assert.ok(['mistake', 'blunder', 'inaccuracy'].includes(bad.grade), bad.grade);
  assert.match(bad.comment, /phá phỏm/);
  const good = judgeMove(state, bad.options[0].action, { seed: 1 });
  assert.equal(good.grade, 'best');
  assert.equal(good.loss, 0);
  assert.equal(accuracyOf([0, 0]), 100);
  assert.ok(accuracyOf([1, 1]) < 60);
  assert.ok(hand.some((card) => card !== meldCard && isLinked(card, meldCard)));
});

test('không chấm khi người chơi không có lựa chọn', () => {
  const state = deal(3);
  play(state, legalActions(state)[0]);
  while (legalActions(state).length > 1) play(state, legalActions(state).at(-1));
  if (state.phase !== 'over') assert.equal(judgeMove(state, legalActions(state)[0]), null);
  assert.equal(actionKey({ type: 'draw' }), 'draw');
});

test('Elo: tổng không đổi giữa người ngang K, thắng người mạnh được nhiều hơn', () => {
  const player = (elo, delta) => ({ elo, delta, games: 0 });
  const even = updateElos([player(1200, 6), player(1200, -1), player(1200, -2), player(1200, -3)]);
  assert.equal(
    even.reduce((a, b) => a + b),
    4800,
  );
  assert.ok(even[0] > even[1] && even[1] > even[2] && even[2] > even[3]);
  const [upset] = updateElos([player(1000, 3), player(1400, -3)]);
  const [expected] = updateElos([player(1400, 3), player(1000, -3)]);
  assert.ok(upset - 1000 > expected - 1400);
  assert.equal(updateElos([{ ...player(1250, 5), fixed: true }, player(1200, -5)])[0], 1250);
});
