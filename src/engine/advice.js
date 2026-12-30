/** Dựng một tình huống giả định cho mục "Hỏi A05": 10 lá trên tay và các lá đã đánh. */
import { rankOf, suitOf } from '../shared/cards.js';
import { canCover } from '../shared/melds.js';
import { HAND_SIZE, MAX_PLAYERS, PHASE, TURNS_PER_PLAYER } from '../shared/rules.js';
import { evaluateInParallel } from './a05.js';
import { gradeOf } from './judge.js';

const ADVICE_SIMS = 1600;
/** Quá mức này đã sang vòng hạ bài, cần biết thêm phỏm trên bàn. */
export const MAX_SEEN = 11;

function scenarioView(hand, seen) {
  const players = MAX_PLAYERS;
  const discards = Array.from({ length: players }, () => []);
  const revealed = [0, 0, 0, 0];
  const log = seen.map((card, index) => {
    // Lá cuối cùng là của người ngồi ngay trước mình, đếm lùi dần.
    const seat = (players * seen.length - (seen.length - index)) % players;
    discards[seat].push(card);
    revealed[suitOf(card)] |= 1 << rankOf(card);
    return { type: 'discard', seat, card, isLast: false };
  });
  const each = (value) => Array.from({ length: players }, () => value);
  return {
    players,
    dealer: (players * seen.length - seen.length) % players,
    seat: 0,
    turn: 0,
    phase: PHASE.DISCARD,
    hand,
    handSizes: each(HAND_SIZE).with(0, hand.length),
    stockSize: players * TURNS_PER_PLAYER - 1 - seen.length,
    eaten: each(null).map(() => []),
    eatCount: each(0),
    discards,
    table: [],
    layOrder: [],
    offered: null,
    eatDelta: each(0),
    revealed,
    acted: each(true),
    result: null,
    log,
  };
}

/** Nên đánh lá nào với `hand` (10 lá) khi đã thấy các lá `seen`. `run` giao việc cho nhóm luồng. */
export async function advise({ hand, seen }, run) {
  if (canCover(hand, [], HAND_SIZE)) return { isU: true, options: [] };
  const options = await evaluateInParallel(
    scenarioView(hand, seen),
    { sims: ADVICE_SIMS, shouldPrune: false, seed: 1 },
    run,
  );
  return { isU: false, options: options.map((option) => ({ ...option, grade: gradeOf(option) })) };
}
