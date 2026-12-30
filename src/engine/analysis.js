/** Phân tích cả ván: chấm mọi nước có lựa chọn rồi tính độ chính xác của từng người. */
import { actionKey, advance, createGame, legalActions } from '../game/phom.js';
import { evaluateInParallel } from './a05.js';
import { accuracyOf, questionFor, verdictOf } from './judge.js';

/** Các nước cần chấm của một ván: [{ index, action, view, options }]. */
function questionsOf(record) {
  const state = createGame(record);
  return record.actions.flatMap((action, index) => {
    const question = questionFor(state, action, { seed: index + 1 });
    const legal = question && legalActions(state);
    advance(state, action);
    return question ? [{ index, action, legal, ...question }] : [];
  });
}

const summarize = (moves, players) => ({
  moves,
  accuracy: Array.from({ length: players }, (_, seat) =>
    accuracyOf(moves.filter((move) => move.seat === seat).map((move) => move.loss)),
  ),
});

/**
 * Chấm ván trên nhiều luồng, nước của người ngồi ở `focus` được chấm trước.
 * `onMove(move, progress)` được gọi mỗi khi xong một nước. Trả về bản phân tích và các con số thô để gửi server.
 */
export async function analyzeGame(record, { focus, run, onMove }) {
  const questions = questionsOf(record);
  const ordered = [...questions].sort((a, b) => (b.view.seat === focus) - (a.view.seat === focus) || a.index - b.index);
  const moves = [];
  /** Số liệu thô của từng nước, xem toFigures. */
  const figures = {};
  await Promise.all(
    ordered.map(async ({ index, action, legal, view, options }) => {
      const evaluated = await evaluateInParallel(view, options, run);
      const move = { index, ...verdictOf(view, action, evaluated) };
      moves.push(move);
      figures[index] = toFigures(evaluated, legal);
      onMove?.(move, { done: moves.length, total: questions.length });
    }),
  );
  moves.sort((a, b) => a.index - b.index);
  return { analysis: summarize(moves, record.players), figures };
}

// ---- Số liệu thô --------------------------------------------------------

/** Trình duyệt chỉ gửi các con số này, theo thứ tự nước hợp lệ. Hạng và lời nhận xét do server tự viết lại. */
const FIELDS = [
  { key: 'ev', max: 100 },
  { key: 'loss', max: 100 },
  { key: 'lossError', max: 100 },
  { key: 'winRate', max: 1 },
  { key: 'momRate', max: 1 },
  { key: 'uRate', max: 1 },
  { key: 'fedRate', max: 1 },
  { key: 'avgPoints', max: 200 },
];
const PRECISION = 1e4;

const round = (value) => Math.round(value * PRECISION) / PRECISION;

function toFigures(options, legal) {
  const byKey = new Map(options.map((option) => [actionKey(option.action), option]));
  return legal.map((action) => FIELDS.map(({ key }) => round(byKey.get(actionKey(action))[key])));
}

function readOption(action, row) {
  const isValid =
    Array.isArray(row) &&
    row.length === FIELDS.length &&
    row.every((value, i) => Number.isFinite(value) && Math.abs(value) <= FIELDS[i].max);
  if (!isValid) throw new TypeError('Số liệu phân tích không hợp lệ');
  return { action, ...Object.fromEntries(FIELDS.map(({ key }, i) => [key, row[i]])) };
}

/** Dựng lại bản phân tích từ số liệu của trình duyệt. Báo lỗi nếu số liệu không khớp với ván. */
export function rebuildAnalysis(record, figures) {
  const moves = questionsOf(record).map(({ index, action, legal, view }) => {
    const rows = figures?.[index];
    if (!Array.isArray(rows) || rows.length !== legal.length)
      throw new TypeError('Số liệu phân tích không khớp với ván');
    const options = legal.map((candidate, i) => readOption(candidate, rows[i])).sort((a, b) => a.loss - b.loss);
    return { index, ...verdictOf(view, action, options) };
  });
  return summarize(moves, record.players);
}
