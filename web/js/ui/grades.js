import { h } from '../dom.js';

export const GRADES = {
  best: { name: 'Chuẩn', symbol: '✓' },
  good: { name: 'Tốt', symbol: '•' },
  inaccuracy: { name: 'Chưa chuẩn', symbol: '?!' },
  mistake: { name: 'Sai', symbol: '?' },
  blunder: { name: 'Sai nặng', symbol: '??' },
};

export const gradeBadge = (grade, { withName = false } = {}) =>
  h(
    'span',
    { class: `grade is-${grade}`, title: GRADES[grade].name },
    h(
      'span',
      {
        class: 'grade__symbol',
        'aria-hidden': withName ? 'true' : null,
        'aria-label': withName ? null : GRADES[grade].name,
        role: withName ? null : 'img',
      },
      GRADES[grade].symbol,
    ),
    withName && GRADES[grade].name,
  );
