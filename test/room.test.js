import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runTrials } from '../src/engine/a05.js';
import { analyzeGame, rebuildAnalysis } from '../src/engine/analysis.js';
import { LEVELS } from '../src/engine/levels.js';
import { perform } from '../src/engine/tasks.js';
import { Room, RoomError } from '../src/game/room.js';
import { createRandom, intFrom } from '../src/shared/random.js';

const ME = { id: 0, name: 'Bạn', elo: 1200 };
const [NOVICE] = LEVELS;

function openPractice(seed) {
  const room = Room.open({ code: 'LUYENTAP', size: 4, practice: true, turnMs: null, now: 0 });
  room.join(ME, 0);
  for (let i = 0; i < 3; i++) room.addBot(ME.id, NOVICE, 0);
  const randomInt = intFrom(createRandom(seed));
  room.start(ME.id, { gameId: `ván ${seed}`, randomInt, now: 0 });
  return room;
}

/** Đánh tới hết ván, sau mỗi nước lại cất bàn thành JSON rồi mở ra như khi tải lại trang. */
function playOut(start) {
  let room = start;
  for (let now = 1; room.isPlaying; now++) {
    room = new Room(JSON.parse(JSON.stringify(room.data)));
    const step = room.nextStep();
    if (step) {
      const { value } = perform({ name: 'chooseMove', payload: { view: step.view(), level: step.level } });
      room.playAuto(value, now);
    } else room.act(ME.id, room.snapshotFor(ME.id, now).game.legal[0], now);
  }
  return room;
}

test('bàn luyện tập: mở lại từ JSON giữa chừng vẫn đánh tới hết, không đổi Elo', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const room = playOut(openPractice(seed));
    assert.ok(room.isUnsettled);
    const game = room.settle();
    assert.ok(!room.isUnsettled);
    assert.equal(game.mode, 'practice');
    assert.equal(
      game.result.delta.reduce((sum, points) => sum + points, 0),
      0,
    );
    for (const { elo, eloAfter } of game.players) assert.equal(eloAfter, elo);
  }
});

test('trạng thái gửi đi không để lộ bài người khác', () => {
  const room = openPractice(7);
  const { view, summary } = room.snapshotFor(ME.id, 0).game;
  const text = JSON.stringify(room.snapshotFor(ME.id, 0));
  assert.equal(view.hands, undefined);
  assert.ok(!summary);
  assert.ok(!text.includes('"deck"') && !text.includes('"stock"'));
});

test('câu nói nhanh: có giới hạn và tự hết hạn', () => {
  const room = openPractice(3);
  const phraseAt = (now) => room.snapshotFor(ME.id, now).seats[0].phrase;
  assert.ok(room.say(ME.id, 2, 10_000));
  assert.ok(!room.say(ME.id, 3, 10_500), 'nói dồn dập thì bỏ qua');
  assert.ok(!room.say(ME.id, 99, 20_000), 'không có câu này');
  assert.deepEqual(phraseAt(11_000), { index: 2, at: 10_000 });
  assert.equal(phraseAt(20_000), null);
});

test('chỉ đánh được nước hợp lệ trong lượt của mình', () => {
  const room = openPractice(4);
  assert.throws(() => room.act(ME.id, { type: 'discard', card: 99 }, 1), RoomError);
  assert.throws(() => room.act(12, { type: 'draw' }, 1), RoomError);
});

test('phân tích trong trình duyệt và bản dựng lại ở server khớp nhau', async () => {
  const { record } = playOut(openPractice(5)).settle();
  let reported = 0;
  const { analysis, figures } = await analyzeGame(record, {
    focus: 0,
    run: async (view, part) => runTrials(view, part),
    onMove: () => reported++,
  });
  assert.equal(reported, analysis.moves.length);
  const rebuilt = rebuildAnalysis(record, JSON.parse(JSON.stringify(figures)));
  const shown = ({ moves }) => moves.map(({ index, seat, grade, comment }) => ({ index, seat, grade, comment }));
  assert.deepEqual(shown(rebuilt), shown(analysis));
});
