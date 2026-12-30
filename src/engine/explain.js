/** Viết lời nhận xét cho một nước đi đã được chấm. */
import { listCards, unseenMasks } from '../shared/bits.js';
import { cardName, cardNames, pointsOf } from '../shared/cards.js';
import { bestArrangement, maxCovered } from '../shared/melds.js';
import { capitalize, describeAction } from '../shared/describe.js';

/** Đánh một lá mà mất từ chừng này lá nằm trong phỏm là phá phỏm. */
const MELD_SIZE = 3;
/** Nhiều lá chờ hơn mức này thì chỉ nêu số lượng cho gọn. */
const MAX_NAMED_WAITS = 4;
const HEAVY_CARD = 10;
const SAFE_FED_RATE = 0.06;
/** Một khác biệt chỉ đáng nêu làm lý do khi giải thích được chừng này phần kém. */
const MIN_SHARE = 0.25;
const MIN_WEIGHT = 0.12;

const percent = (rate) => `${Math.round(rate * 100)}%`;
const without = (cards, card) => cards.filter((other) => other !== card);

/** Lá đánh ra ảnh hưởng thế nào tới phỏm và các lá đang chờ. */
function studyDiscard({ hand, eaten, seat, revealed, layOrder }, card) {
  const locked = eaten[seat];
  const rest = without(hand, card);
  const covered = maxCovered(hand, locked);
  const restCovered = maxCovered(rest, locked);
  const meld = bestArrangement(hand, locked).melds.find((cards) => cards.includes(card)) ?? null;
  // Hạ bài xong thì không còn chờ lá nào nữa.
  const hasLaid = layOrder.includes(seat);
  const unseen = hasLaid ? [] : listCards(unseenMasks(revealed, hand));
  /** Các lá chưa thấy mà có thêm là ghép được một phỏm mới. */
  const waitsOf = (cards, base) => unseen.filter((extra) => maxCovered([...cards, extra], locked) >= base + MELD_SIZE);
  const keptWaits = new Set(waitsOf(rest, restCovered));
  return {
    hasLaid,
    isSpare: meld !== null,
    brokenMeld: covered - restCovered >= MELD_SIZE ? meld : null,
    lostWaits: waitsOf(hand, covered).filter((extra) => !keptWaits.has(extra)),
  };
}

const describeWaits = (cards) =>
  cards.length > MAX_NAMED_WAITS ? `${cards.length} lá chờ` : `lá chờ ${cardNames(cards)}`;

/** Khác biệt đáng nói nhất giữa hai nước, tính theo mức ảnh hưởng tới điểm. */
function mainDifference(played, best) {
  const threshold = Math.max(MIN_WEIGHT, MIN_SHARE * (best.ev - played.ev));
  const [reason] = [
    {
      weight: (played.fedRate - best.fedRate) * 3,
      text: `người kế tiếp ăn được ${percent(played.fedRate)} số lần, so với ${percent(best.fedRate)}`,
    },
    {
      weight: (played.momRate - best.momRate) * 5,
      text: `tỉ lệ móm lên ${percent(played.momRate)}, so với ${percent(best.momRate)}`,
    },
    {
      weight: (best.uRate - played.uRate) * 14,
      text: `cơ hội ù còn ${percent(played.uRate)}, so với ${percent(best.uRate)}`,
    },
    {
      weight: (played.avgPoints - best.avgPoints) * 0.1,
      text: `cuối ván thường còn ${played.avgPoints.toFixed(0)} điểm rác, so với ${best.avgPoints.toFixed(0)}`,
    },
  ]
    .filter(({ weight }) => weight > threshold)
    .sort((a, b) => b.weight - a.weight);
  return reason?.text;
}

/** Điều nước đánh này làm hỏng mà nước tốt nhất thì không. */
function structuralFault(view, played, best) {
  if (played.type !== 'discard' || best.type !== 'discard') return null;
  const own = studyDiscard(view, played.card);
  const other = studyDiscard(view, best.card);
  if (own.brokenMeld && !other.brokenMeld) return `phá phỏm ${cardNames(own.brokenMeld)}`;
  if (own.lostWaits.length > other.lostWaits.length) return `mất ${describeWaits(own.lostWaits)}`;
  return null;
}

function praise(view, { action, fedRate }) {
  if (action.type === 'eat') return 'Ăn là đúng: có phỏm chắc và được tiền ăn.';
  if (action.type === 'draw') return 'Bỏ qua lá này là đúng, bốc nọc có lợi hơn.';
  if (action.type === 'lay') return 'Cách hạ này để lại ít rác nhất.';
  const { hasLaid, isSpare, brokenMeld, lostWaits } = studyDiscard(view, action.card);
  const reasons = [];
  if (isSpare && !brokenMeld) reasons.push('bỏ lá này vẫn còn đủ phỏm');
  else if (lostWaits.length === 0) reasons.push(hasLaid ? null : 'lá lẻ, không mất lá chờ nào');
  else if (lostWaits.length <= MAX_NAMED_WAITS) reasons.push(`chỉ mất ${describeWaits(lostWaits)}`);
  if (fedRate < SAFE_FED_RATE) reasons.push('người kế tiếp khó ăn');
  if (pointsOf(action.card) >= HEAVY_CARD) reasons.push('bỏ được lá nặng điểm');
  const text = reasons.filter(Boolean).join(', ');
  return text ? `${capitalize(text)}.` : 'Lá này ít thiệt nhất trong các lá có thể đánh.';
}

/** `played` và `best` là hai mục trong kết quả `evaluateActions`, `grade` là hạng của nước đã đánh. */
export function explain(view, played, best, grade) {
  const better = capitalize(describeAction(best.action, view.offered));
  if (grade === 'best') {
    return played === best ? praise(view, played) : `${praise(view, played)} ${better} cũng tương đương.`;
  }
  const lead = grade === 'good' ? `${better} nhỉnh hơn một chút` : `${better} tốt hơn`;
  const fault = structuralFault(view, played.action, best.action);
  const difference = mainDifference(played, best);
  if (fault) {
    const cause = `Đánh ${cardName(played.action.card)} ${fault}`;
    return `${lead}. ${difference ? `${cause}, ${difference}` : cause}.`;
  }
  if (difference) return `${lead}. Với nước đã chọn, ${difference}.`;
  return `${lead}, chênh khoảng ${(best.ev - played.ev).toFixed(1).replace('.', ',')} điểm mỗi ván.`;
}
