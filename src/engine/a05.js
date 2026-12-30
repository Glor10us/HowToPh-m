/**
 * A05 — engine chơi phỏm.
 *
 * Với mỗi quyết định, A05 dựng nhiều thế giới khả dĩ (belief.js), thử từng nước
 * trong cùng những thế giới đó rồi đánh tiếp tới hết ván bằng trực giác
 * (heuristics.js). Nước có điểm kỳ vọng cao nhất là nước tốt nhất.
 */
import { actionKey, advance, cloneForSearch, legalActions } from '../game/phom.js';
import { PHASE } from '../shared/rules.js';
import { createRandom, intFrom, randomSeed } from '../shared/random.js';
import { createWorldSampler } from './belief.js';
import { intuitiveAction, rankDiscards } from './heuristics.js';
import { levelOf } from './levels.js';

/** Nhiễu nhỏ để các ván giả lập không lặp đúng một kiểu chơi. */
const ROLLOUT_NOISE = 0.25;
/** Số thế giới giữa hai lần loại bớt nước kém: ban đầu ngắn để loại sớm, về sau dài cho đỡ tốn công so sánh. */
const SHORT_ROUND = 40;
const LONG_ROUND = 160;
const LONG_AFTER = 320;
/** Mỗi vòng chia thành chừng này phần độc lập, để trình duyệt giao cho nhiều luồng. */
const PARTS = 4;
const PRUNE_SIGMA = 2.5;
/** Trực giác đáng tin ngang chừng này ván giả lập. */
const PRIOR_SIMS = 150;
/** Mức kém giả định của nước ăn/bốc/hạ mà trực giác không chọn. */
const UNFAVORED_LOSS = 0.4;

const SEED_RANGE = 2 ** 32;

function playOut(state, options) {
  while (state.phase !== PHASE.OVER) advance(state, intuitiveAction(state, options));
  return state.result;
}

const createTally = (action) => ({ action, outcomes: [], wins: 0, moms: 0, us: 0, fed: 0, points: 0 });

function record(tally, result, seat, wasEaten) {
  const own = result.standings.find((entry) => entry.seat === seat);
  tally.outcomes.push(result.delta[seat]);
  tally.wins += result.winner === seat;
  tally.moms += own.isMom;
  tally.us += result.kind === 'u' && result.winner === seat;
  tally.fed += wasEaten;
  tally.points += own.points;
}

/** Thử một nước trong một thế giới rồi đánh tới hết ván. */
function simulate(world, tally, seat, rolloutSeed) {
  const random = createRandom(rolloutSeed);
  const state = cloneForSearch(world);
  advance(state, tally.action);
  let wasEaten = false;
  if (tally.action.type === 'discard' && state.phase === PHASE.DRAW) {
    const reply = intuitiveAction(state);
    wasEaten = reply.type === 'eat';
    advance(state, reply);
  }
  const result = playOut(state, { noise: () => (random() - 0.5) * ROLLOUT_NOISE });
  record(tally, result, seat, wasEaten);
}

/** Phần việc nhỏ nhất: thử mọi nước trong cùng `sims` thế giới. Các phần độc lập với nhau nên chạy song song được. */
export function runTrials(view, { actions, sims, seed }) {
  const random = createRandom(seed);
  const sampleWorld = createWorldSampler(view, random);
  const tallies = actions.map(createTally);
  for (let i = 0; i < sims; i++) {
    const world = sampleWorld();
    const rolloutSeed = intFrom(random)(SEED_RANGE);
    for (const tally of tallies) simulate(world, tally, view.seat, rolloutSeed);
  }
  return tallies;
}

function merge(tally, part) {
  for (const outcome of part.outcomes) tally.outcomes.push(outcome);
  for (const key of ['wins', 'moms', 'us', 'fed', 'points']) tally[key] += part[key];
}

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function standardError(values) {
  const average = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - average) ** 2, 0) / Math.max(1, values.length - 1);
  return Math.sqrt(variance / values.length);
}

/** So một nước với nước khác trên đúng những thế giới mà cả hai cùng được thử. */
function compare(tally, best) {
  const count = Math.min(tally.outcomes.length, best.outcomes.length);
  const gaps = Array.from({ length: count }, (_, i) => best.outcomes[i] - tally.outcomes[i]);
  return { loss: mean(gaps), lossError: standardError(gaps) };
}

/** Nước đang dẫn đầu, chỉ xét những nước được thử nhiều nhất. */
function findLeader(tallies) {
  const most = Math.max(...tallies.map((tally) => tally.outcomes.length));
  return tallies
    .filter((tally) => tally.outcomes.length === most)
    .reduce((best, tally) => (mean(tally.outcomes) > mean(best.outcomes) ? tally : best));
}

/** Bỏ những nước đã thua kém rõ rệt để dồn lượt giả lập cho các nước còn lại. */
function prune(active, kept) {
  const leader = findLeader(active);
  return active.filter((tally) => {
    if (tally === leader || tally === kept) return true;
    const { loss, lossError } = compare(tally, leader);
    return loss < PRUNE_SIGMA * lossError;
  });
}

function summarize(tallies) {
  const leader = findLeader(tallies);
  const bestEv = mean(leader.outcomes);
  return tallies
    .map((tally) => {
      const count = tally.outcomes.length;
      const { loss, lossError } = compare(tally, leader);
      return {
        action: tally.action,
        ev: bestEv - loss,
        loss,
        lossError,
        sims: count,
        winRate: tally.wins / count,
        momRate: tally.moms / count,
        uRate: tally.us / count,
        fedRate: tally.fed / count,
        avgPoints: tally.points / count,
      };
    })
    .sort((a, b) => a.loss - b.loss);
}

/** Chia một vòng thành các phần việc, mỗi phần một hạt giống riêng. */
function* roundParts(actions, size, random) {
  const sims = Math.ceil(size / PARTS);
  for (let left = size; left > 0; left -= sims) {
    yield { actions, sims: Math.min(sims, left), seed: intFrom(random)(SEED_RANGE) };
  }
}

/**
 * Cách A05 cân nhắc các nước từ góc nhìn `view`. Mỗi vòng đưa ra một loạt phần việc cho `runTrials`
 * rồi chờ kết quả; ai chạy chúng, tuần tự hay song song, là việc của nơi gọi.
 *  - `keep`: nước luôn được tính đủ lượt, kể cả khi thua kém rõ rệt;
 *  - `shouldPrune`: tắt để mọi nước được tính kỹ như nhau, chậm hơn nhưng so sánh được cả bảng;
 *  - `isSettled(gaps, done)`: dừng sớm khi đã đủ chắc, `gaps` là mức kém của nước `keep` so với từng nước còn lại;
 *  - `timeLimit`: dừng sớm sau chừng ấy mili giây.
 */
function* consider(view, options) {
  const { sims, keep = null, shouldPrune = true, isSettled, seed = randomSeed(), timeLimit = Infinity } = options;
  const deadline = performance.now() + timeLimit;
  const random = createRandom(seed);
  const actions = options.actions ?? legalActions(createWorldSampler(view, random)());
  const tallies = actions.map(createTally);
  const kept = keep && tallies.find(({ action }) => actionKey(action) === actionKey(keep));

  let active = tallies;
  for (let done = 0; done < sims;) {
    const size = Math.min(sims - done, done < LONG_AFTER ? SHORT_ROUND : LONG_ROUND);
    const results = yield [
      ...roundParts(
        active.map(({ action }) => action),
        size,
        random,
      ),
    ];
    for (const part of results) active.forEach((tally, i) => merge(tally, part[i]));
    done += size;
    if (shouldPrune) active = prune(active, kept);
    if (active.length === 1 || performance.now() > deadline) break;
    if (
      isSettled?.(
        active.filter((tally) => tally !== kept).map((other) => compare(kept, other)),
        done,
      )
    )
      break;
  }
  return summarize(tallies);
}

/** Chấm điểm các nước đi, xếp từ tốt đến kém. Xem `consider` để biết các tùy chọn. */
export function evaluateActions(view, options) {
  const steps = consider(view, options);
  let step = steps.next();
  while (!step.done) step = steps.next(step.value.map((part) => runTrials(view, part)));
  return step.value;
}

/** Như `evaluateActions` nhưng giao các phần việc cho `run(view, part)`, chạy song song. */
export async function evaluateInParallel(view, options, run) {
  const steps = consider(view, options);
  let step = steps.next();
  while (!step.done) step = steps.next(await Promise.all(step.value.map((part) => run(view, part))));
  return step.value;
}

/** Mức kém của từng nước theo trực giác; nước trực giác chọn có mức 0. */
function intuitiveLosses(world, actions) {
  if (actions[0].type === 'discard') {
    const ranked = rankDiscards(world);
    return actions.map(({ card }) => ranked[0].score - ranked.find((item) => item.card === card).score);
  }
  const favorite = actionKey(intuitiveAction(world));
  return actions.map((action) => (actionKey(action) === favorite ? 0 : UNFAVORED_LOSS));
}

/** Giữ lại những nước đáng tính kỹ. */
function shortlist(world, actions, limit) {
  const send = actions.find((action) => action.type === 'send');
  if (send) return [{ action: send, prior: 0 }];
  const losses = intuitiveLosses(world, actions);
  return actions
    .map((action, i) => ({ action, prior: losses[i] }))
    .sort((a, b) => a.prior - b.prior)
    .slice(0, limit);
}

/**
 * Chọn nước đi cho một bot ở cấp `levelId`. Kết quả giả lập được trộn với
 * trực giác theo kiểu Bayes: càng giả lập nhiều, trực giác càng ít tiếng nói.
 */
export function chooseAction(view, levelId, { seed = randomSeed() } = {}) {
  const level = levelOf(levelId);
  const random = createRandom(seed);
  const world = createWorldSampler(view, random)();
  const actions = legalActions(world);
  if (actions.length === 1) return actions[0];

  if (level.sims === 0) {
    return intuitiveAction(world, { noise: () => (random() - 0.5) * level.noise });
  }
  const candidates = shortlist(world, actions, level.width);
  if (candidates.length === 1) return candidates[0].action;

  const priorOf = new Map(candidates.map(({ action, prior }) => [action, prior]));
  const blendedLoss = ({ action, loss, sims }) =>
    (loss * sims + priorOf.get(action) * PRIOR_SIMS) / (sims + PRIOR_SIMS);
  const options = evaluateActions(view, {
    sims: level.sims,
    actions: [...priorOf.keys()],
    seed,
    timeLimit: level.timeLimit,
  });
  return options.reduce((best, option) => (blendedLoss(option) < blendedLoss(best) ? option : best)).action;
}
