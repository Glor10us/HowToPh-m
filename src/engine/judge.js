/**
 * Chấm nước đi: so nước đã đánh với nước tốt nhất mà A05 tìm được,
 * chỉ dựa trên thông tin người chơi có lúc đó.
 */
import { actionKey, legalActions, viewFor } from '../game/phom.js';
import { PHASE } from '../shared/rules.js';
import { evaluateActions } from './a05.js';
import { explain } from './explain.js';

/** Mức mất điểm kỳ vọng tối đa của từng hạng, xếp từ tốt đến kém. */
const GRADES = [
  { id: 'best', maxLoss: 0.05 },
  { id: 'good', maxLoss: 0.35 },
  { id: 'inaccuracy', maxLoss: 0.8 },
  { id: 'mistake', maxLoss: 1.6 },
  { id: 'blunder', maxLoss: Infinity },
];
/** Chỉ trách nước đi phần kém đã vượt khỏi sai số giả lập. */
const DOUBT = 1;
const ACCURACY_DECAY = 0.7;
/** Ngừng tính sớm khi hạng của nước đi vẫn giữ nguyên trong khoảng chừng này lần sai số. */
const CONFIDENCE = 2;

export const ANALYSIS_SIMS = 1600;
export const COACH_SIMS = 320;

/** Lượt gửi bài không cần chấm: gửi được là luôn nên gửi. */
export const isDecision = (phase, legal) =>
  legal.length > 1 && (phase !== PHASE.DISCARD || legal.every(({ type }) => type === 'discard'));

/** Phần kém chắc chắn của một nước, đã trừ sai số giả lập. */
const certainLoss = ({ loss, lossError }) => Math.max(0, loss - DOUBT * lossError);
const gradeOfLoss = (loss) => GRADES.find(({ maxLoss }) => loss <= maxLoss).id;

/** Phần của một lựa chọn cần lưu lại để hiện khi xem ván. */
const keepShown = ({ action, ev, winRate, momRate, fedRate }) => ({ action, ev, winRate, momRate, fedRate });

/** Hạng của một nước trong kết quả `evaluateActions`. */
export const gradeOf = (option) => gradeOfLoss(certainLoss(option));

export const accuracyOf = (losses) =>
  losses.length ? losses.reduce((sum, loss) => sum + 100 * Math.exp(-ACCURACY_DECAY * loss), 0) / losses.length : null;

/** Mới tính `done` trong `sims` lượt mà hạng đã khó đổi nữa: phần chưa tính chỉ xê dịch được `drift` lần sai số. */
const settledBefore = (sims) => (gaps, done) => {
  const drift = CONFIDENCE * Math.sqrt(1 - done / sims);
  const finalDoubt = DOUBT * Math.sqrt(done / sims);
  const lossWith = (shift) =>
    Math.max(0, ...gaps.map(({ loss, lossError }) => loss + (shift - finalDoubt) * lossError));
  return gradeOfLoss(lossWith(-drift)) === gradeOfLoss(lossWith(drift));
};

/** Phần nặng của việc chấm nước `action`: góc nhìn lúc đó và cách tính. `null` nếu không có gì để chọn. */
export function questionFor(state, action, { sims = ANALYSIS_SIMS, seed } = {}) {
  if (!isDecision(state.phase, legalActions(state))) return null;
  return { view: viewFor(state, state.turn), options: { sims, keep: action, seed, isSettled: settledBefore(sims) } };
}

/** Phần nhẹ: từ kết quả `evaluateActions` suy ra hạng, điểm mất và lời nhận xét. */
export function verdictOf(view, action, options) {
  const key = actionKey(action);
  const played = options.find((option) => actionKey(option.action) === key);
  const [best] = options;
  const grade = gradeOf(played);
  return {
    seat: view.seat,
    action,
    offered: view.offered,
    grade,
    loss: certainLoss(played),
    ev: played.ev,
    bestEv: best.ev,
    options: options.map(keepShown),
    comment: explain(view, played, best, grade),
  };
}

/** Chấm nước `action` tại `state` (trước khi đi). Trả về `null` nếu người chơi không có gì để chọn. */
export function judgeMove(state, action, settings) {
  const question = questionFor(state, action, settings);
  return question && verdictOf(question.view, action, evaluateActions(question.view, question.options));
}
