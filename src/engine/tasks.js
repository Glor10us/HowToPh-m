/** Các việc nặng, chạy trong luồng riêng ở server lẫn trình duyệt. Mỗi việc nhận và trả về dữ liệu thuần. */
import { createGame, play, viewFor } from '../game/phom.js';
import { shuffledDeck } from '../shared/cards.js';
import { createRandom, intFrom } from '../shared/random.js';
import { PHASE } from '../shared/rules.js';
import { chooseAction, runTrials } from './a05.js';

/** Cho các bot đánh trọn một ván, trả về bản ghi và kết quả. */
export function simulateGame({ levels, dealer, seed }) {
  const nextInt = intFrom(createRandom(seed));
  const record = { players: levels.length, dealer, deck: shuffledDeck(nextInt), actions: [] };
  const state = createGame(record);
  while (state.phase !== PHASE.OVER) {
    const action = chooseAction(viewFor(state, state.turn), levels[state.turn], { seed: nextInt(2 ** 32) });
    record.actions.push(play(state, action));
  }
  return { record, result: state.result };
}

const TASKS = {
  chooseMove: ({ view, level }) => chooseAction(view, level),
  runTrials: ({ view, ...part }) => runTrials(view, part),
  simulateGame,
};

/** Làm một việc, trả về { value } hoặc { error } để gửi lại cho WorkerPool. */
export function perform({ name, payload }) {
  try {
    return { value: TASKS[name](payload) };
  } catch (error) {
    return { error: error.message };
  }
}
