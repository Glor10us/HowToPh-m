import { h } from '../dom.js';

/**
 * Bảng cuộn ngang được khi màn hình hẹp.
 * Mỗi cột: { name, kind, cell(entry), tone(entry) }, trong đó `kind` là lớp CSS của cả cột
 * và `tone` là lớp riêng của từng ô.
 */
export const table = (columns, rows, kind = 'num') =>
  h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: kind },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          columns.map((column) => h('th', { class: column.kind }, column.name)),
        ),
      ),
      h('tbody', null, rows),
    ),
  );

export const tableRow = (columns, entry, kind = null) =>
  h(
    'tr',
    { class: kind },
    columns.map((column) => {
      const classes = [column.kind, column.tone?.(entry)].filter(Boolean).join(' ');
      return h('td', { class: classes || null }, column.cell(entry));
    }),
  );
