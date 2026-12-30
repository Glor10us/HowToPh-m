/** Biểu đồ SVG tự vẽ: đường nhiều chuỗi và cột điểm mất. Tự co theo bề rộng khung. */
import { h, svg } from '../dom.js';
import { formatNumber } from '../format.js';

const MARGIN = { top: 14, right: 16, bottom: 26, left: 44 };
const BAR_MAX = 24;
const BAR_GAP = 2;
const TICKS = 4;

/** Các mốc tròn (1, 2, 5 × 10ⁿ) phủ kín đoạn [min, max]. */
function niceTicks(min, max) {
  const span = max - min || 1;
  const power = 10 ** Math.floor(Math.log10(span / TICKS));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((size) => span / size <= TICKS);
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

/** Khung chung: vẽ lại khi đổi bề rộng, có chú giải nổi. */
function chartFrame({ label, height, draw, legend }) {
  const tip = h('div', { class: 'chart__tip', hidden: true });
  const plot = h('div', { class: 'chart__plot' }, tip);
  const figure = h('figure', { class: 'chart' }, legend, plot);
  let width = 0;

  const showTip = (x, y, content) => {
    tip.replaceChildren(...content);
    tip.hidden = false;
    const left = Math.min(Math.max(x - tip.offsetWidth / 2, 0), width - tip.offsetWidth);
    tip.style.transform = `translate(${left}px, ${Math.max(0, y - tip.offsetHeight - 10)}px)`;
  };
  const hideTip = () => (tip.hidden = true);

  const redraw = () => {
    plot.querySelector('svg')?.remove();
    const canvas = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'group', 'aria-label': label });
    draw(canvas, { width, height, showTip, hideTip });
    plot.prepend(canvas);
  };
  new ResizeObserver(([entry]) => {
    const next = Math.floor(entry.contentRect.width);
    if (next === width || next === 0) return;
    width = next;
    redraw();
  }).observe(plot);
  return figure;
}

function drawGrid(canvas, { ticks, y, width, format }) {
  for (const tick of ticks) {
    canvas.append(
      svg('line', {
        class: tick === 0 ? 'chart__zero' : 'chart__grid',
        x1: MARGIN.left,
        x2: width - MARGIN.right,
        y1: y(tick),
        y2: y(tick),
      }),
      svg('text', { class: 'chart__tick', x: MARGIN.left - 8, y: y(tick) + 4, 'text-anchor': 'end' }, format(tick)),
    );
  }
}

const seriesClass = (slot) => `series-${slot + 1}`;

function seriesLegend(series) {
  if (series.length < 2) return null;
  return h(
    'figcaption',
    { class: 'chart__legend' },
    series.map(({ name, slot }) => h('span', null, h('i', { class: `chart__key ${seriesClass(slot)}` }), name)),
  );
}

/**
 * Biểu đồ đường. `series`: [{ name, slot, values }] cùng độ dài, `slot` là màu cố định của chuỗi.
 * `titleOf(index)` là tên của một điểm trên trục ngang.
 */
export function lineChart({ label, series, titleOf, format = formatNumber, height = 260, includeZero = false }) {
  const count = series[0].values.length;
  const all = series.flatMap(({ values }) => values);
  const ticks = niceTicks(Math.min(...all, ...(includeZero ? [0] : [])), Math.max(...all, ...(includeZero ? [0] : [])));

  const draw = (canvas, { width, showTip, hideTip }) => {
    const right = width - MARGIN.right;
    const bottom = height - MARGIN.bottom;
    const x = (index) => MARGIN.left + ((right - MARGIN.left) * index) / Math.max(1, count - 1);
    const y = (value) => bottom - ((bottom - MARGIN.top) * (value - ticks[0])) / (ticks.at(-1) - ticks[0]);
    drawGrid(canvas, { ticks, y, width, format });
    canvas.append(
      svg('text', { class: 'chart__tick', x: MARGIN.left, y: height - 6 }, titleOf(0)),
      svg('text', { class: 'chart__tick', x: right, y: height - 6, 'text-anchor': 'end' }, titleOf(count - 1)),
    );

    const crosshair = svg('line', { class: 'chart__crosshair', y1: MARGIN.top, y2: bottom, visibility: 'hidden' });
    canvas.append(crosshair);
    for (const { values, slot } of series) {
      const points = values.map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
      canvas.append(
        svg('polyline', { class: `chart__line ${seriesClass(slot)}`, points }),
        svg('circle', { class: `chart__dot ${seriesClass(slot)}`, cx: x(count - 1), cy: y(values.at(-1)), r: 4 }),
      );
    }
    const markers = series.map(({ slot }) =>
      svg('circle', { class: `chart__dot ${seriesClass(slot)}`, r: 4, visibility: 'hidden' }),
    );
    canvas.append(...markers);

    let current = count - 1;
    const show = (index) => {
      current = Math.min(count - 1, Math.max(0, index));
      crosshair.setAttribute('visibility', 'visible');
      crosshair.setAttribute('x1', x(current));
      crosshair.setAttribute('x2', x(current));
      markers.forEach((marker, i) => {
        marker.setAttribute('visibility', 'visible');
        marker.setAttribute('cx', x(current));
        marker.setAttribute('cy', y(series[i].values[current]));
      });
      const highest = Math.min(...series.map(({ values }) => y(values[current])));
      showTip(x(current), highest, [
        h('div', { class: 'chart__tip-title' }, titleOf(current)),
        ...series.map(({ name, slot, values }) =>
          h(
            'div',
            null,
            h('i', { class: `chart__key ${seriesClass(slot)}` }),
            h('strong', { class: 'num' }, format(values[current])),
            series.length > 1 && ` ${name}`,
          ),
        ),
      ]);
    };
    const hide = () => {
      hideTip();
      crosshair.setAttribute('visibility', 'hidden');
      for (const marker of markers) marker.setAttribute('visibility', 'hidden');
    };
    const hit = svg('rect', {
      class: 'chart__hit',
      x: MARGIN.left,
      y: 0,
      width: Math.max(0, right - MARGIN.left),
      height: bottom,
      tabindex: 0,
      role: 'img',
      'aria-label': `${label}. Dùng phím mũi tên để xem từng điểm.`,
    });
    hit.addEventListener('pointermove', (event) => {
      const ratio = (event.clientX - hit.getBoundingClientRect().left) / hit.getBoundingClientRect().width;
      show(Math.round(ratio * (count - 1)));
    });
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('focus', () => show(current));
    hit.addEventListener('blur', hide);
    hit.addEventListener('keydown', (event) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!step) return;
      event.stopPropagation();
      show(current + step);
    });
    canvas.append(hit);
  };
  return chartFrame({ label, height, draw, legend: seriesLegend(series) });
}

/** Cột bo tròn ở đầu, vuông ở chân. */
function columnPath(x, top, width, bottom) {
  const radius = Math.min(4, width / 2, bottom - top);
  return `M${x} ${bottom}V${top + radius}Q${x} ${top} ${x + radius} ${top}H${x + width - radius}Q${x + width} ${top} ${x + width} ${top + radius}V${bottom}Z`;
}

/**
 * Cột điểm mất của từng nước. `items`: [{ id, value, grade, title, note }].
 * Trả về { node, select } để đánh dấu nước đang xem.
 */
export function lossChart({ label, items, onSelect, height = 170 }) {
  const ticks = niceTicks(0, Math.max(1, ...items.map(({ value }) => value)));
  const MIN_BAR = 3;
  let selected = null;
  const bars = new Map();

  const draw = (canvas, { width, showTip, hideTip }) => {
    const bottom = height - MARGIN.bottom;
    const slot = (width - MARGIN.left - MARGIN.right) / items.length;
    const barWidth = Math.min(BAR_MAX, slot - BAR_GAP);
    const y = (value) => bottom - ((bottom - MARGIN.top) * value) / ticks.at(-1);
    drawGrid(canvas, { ticks, y, width, format: formatNumber });
    canvas.append(
      svg('text', { class: 'chart__tick', x: MARGIN.left, y: height - 6 }, 'Đầu ván'),
      svg('text', { class: 'chart__tick', x: width - MARGIN.right, y: height - 6, 'text-anchor': 'end' }, 'Cuối ván'),
    );
    bars.clear();
    items.forEach(({ id, value, grade, title, note }, index) => {
      const left = MARGIN.left + slot * index;
      const top = Math.min(y(value), bottom - MIN_BAR);
      const show = () => showTip(left + slot / 2, top, [h('strong', null, title), h('div', null, note)]);
      const bar = svg(
        'g',
        { class: `chart__bar is-${grade}`, tabindex: 0, role: 'button', 'aria-label': `${title}. ${note}` },
        svg('rect', { class: 'chart__hit', x: left, y: MARGIN.top, width: slot, height: bottom - MARGIN.top }),
        svg('path', { d: columnPath(left + (slot - barWidth) / 2, top, barWidth, bottom) }),
      );
      bar.addEventListener('pointerenter', show);
      bar.addEventListener('pointerleave', hideTip);
      bar.addEventListener('focus', show);
      bar.addEventListener('blur', hideTip);
      bar.addEventListener('click', () => onSelect(id));
      bar.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        onSelect(id);
      });
      bars.set(id, bar);
      canvas.append(bar);
    });
    mark();
  };
  const mark = () => {
    for (const [id, bar] of bars) bar.classList.toggle('is-selected', id === selected);
  };
  return {
    node: chartFrame({ label, height, draw }),
    select: (id) => {
      selected = id;
      mark();
    },
  };
}
