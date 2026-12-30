/** Cột bên của bàn chơi: A05 nhận xét và diễn biến ván. */
import { h } from '../dom.js';
import { formatDelta, formatPercent } from '../format.js';
import { withCardLabels } from './cards.js';
import { gradeBadge } from './grades.js';
import { cardName, cardNames } from '#shared/cards.js';
import { capitalize, describeAction } from '#shared/describe.js';
import { U_NAMES } from '#shared/rules.js';

/** Bản gọn bỏ câu mở đầu, vì nước A05 chọn đã nằm ngay dòng đầu danh sách. */
function hintView(options, offered, compact) {
  return [
    !compact &&
      h('p', null, h('strong', null, withCardLabels(`A05 sẽ ${describeAction(options[0].action, offered)}.`))),
    h(
      'ul',
      { class: 'hint-list num' },
      options.map(({ action, ev, momRate }) =>
        h(
          'li',
          null,
          h('span', null, withCardLabels(capitalize(describeAction(action, offered)))),
          h('span', { class: 'muted' }, `kỳ vọng ${formatDelta(ev)}, móm ${formatPercent(momRate)}`),
        ),
      ),
    ),
  ];
}

function judgementView({ grade, action, offered, comment }) {
  return [
    h(
      'p',
      { class: 'coach__verdict' },
      gradeBadge(grade, { withName: true }),
      h('strong', null, withCardLabels(capitalize(describeAction(action, offered)))),
    ),
    h('p', null, withCardLabels(comment)),
  ];
}

/** `compact` là bản nằm ngay trên bài, dùng cho màn hình hẹp. */
export function coachPanel({ judgement, hint, offered, compact = false }) {
  const content = hint
    ? hintView(hint, offered, compact)
    : judgement
      ? judgementView(judgement)
      : [h('p', { class: 'muted' }, 'Đánh một nước, A05 sẽ nhận xét ngay. Bí thì bấm Gợi ý.')];
  return h(
    'section',
    { class: `coach${compact ? ' coach--compact' : ' panel'}` },
    !compact && h('h2', null, 'A05 nhận xét'),
    content,
  );
}

function describeEntry(entry) {
  switch (entry.type) {
    case 'draw':
      return entry.card === null ? 'bốc nọc' : `bốc ${cardName(entry.card)}`;
    case 'eat':
      return `ăn ${cardName(entry.card)}, được ${entry.price} điểm`;
    case 'lay':
      return `hạ ${entry.melds.map(cardNames).join(' và ')}`;
    case 'send':
      return `gửi ${cardName(entry.card)}`;
    case 'mom':
      return 'móm';
    case 'u':
      return U_NAMES[entry.kind].toLowerCase();
    default:
      return `đánh ${cardName(entry.card)}`;
  }
}

export function historyPanel({ log, players }) {
  return h(
    'section',
    { class: 'panel history' },
    h('h2', null, 'Diễn biến'),
    log.length === 0 && h('p', { class: 'muted' }, 'Ván vừa bắt đầu.'),
    h(
      'ol',
      { class: 'history__list' },
      [...log]
        .reverse()
        .map((entry) =>
          h('li', null, h('strong', null, players[entry.seat].name), ' ', withCardLabels(describeEntry(entry))),
        ),
    ),
  );
}
