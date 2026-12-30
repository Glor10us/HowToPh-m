/** Tự đấu nhiều ván giữa các người chơi, dùng chung cho arena.js và tune.js. */
import { createGame, play, viewFor } from '../src/game/phom.js';
import { PHASE } from '../src/shared/rules.js';
import { shuffledDeck } from '../src/shared/cards.js';
import { createRandom, intFrom } from '../src/shared/random.js';

/**
 * Mỗi bộ bài được đánh lại `players.length` lần với chỗ ngồi xoay vòng,
 * nên may rủi khi chia bài gần như triệt tiêu.
 * `players[i]` là hàm (state, view, seed) → action. `onResult` nhận điểm theo từng người.
 */
export function selfPlay(players, { decks, seed }, onResult) {
  const count = players.length;
  for (let deckIndex = 0; deckIndex < decks; deckIndex++) {
    const deck = shuffledDeck(intFrom(createRandom(seed + deckIndex)));
    for (let shift = 0; shift < count; shift++) {
      const state = createGame({ players: count, dealer: 0, deck });
      let moves = 0;
      while (state.phase !== PHASE.OVER) {
        const player = players[(state.turn + shift) % count];
        play(
          state,
          player(state, () => viewFor(state, state.turn), seed + deckIndex * 1000 + moves++),
        );
      }
      onResult(players.map((_, i) => state.result.delta[(i - shift + count) % count]));
    }
  }
}
