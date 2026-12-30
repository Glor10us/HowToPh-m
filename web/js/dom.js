const SVG_NS = 'http://www.w3.org/2000/svg';
const DOM_PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'open']);

function setProp(element, key, value) {
  if (value === null || value === undefined || value === false) return;
  if (key.startsWith('on')) element.addEventListener(key.slice(2).toLowerCase(), value);
  else if (key === 'style') for (const [name, item] of Object.entries(value)) element.style.setProperty(name, item);
  else if (key === 'dataset') Object.assign(element.dataset, value);
  else if (DOM_PROPS.has(key)) element[key] = value;
  else element.setAttribute(key, value === true ? '' : value);
}

function build(element, props, children) {
  for (const [key, value] of Object.entries(props ?? {})) setProp(element, key, value);
  element.append(
    ...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false),
  );
  return element;
}

/** Tạo phần tử HTML: h('p', { class: 'muted' }, 'Xin chào'). */
export const h = (tag, props, ...children) => build(document.createElement(tag), props, children);
export const svg = (tag, props, ...children) => build(document.createElementNS(SVG_NS, tag), props, children);

export const icon = (path, size = 20) =>
  svg(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svg('path', { d: path }),
  );

export const button = (label, onClick, { kind = '', ...props } = {}) =>
  h(
    'button',
    { type: 'button', class: `button ${kind}`.trim(), onClick, ...props },
    Array.isArray(label) ? h('span', null, label) : label,
  );

/** Nút chỉ có biểu tượng. `label` để đọc màn hình và hiện khi rê chuột. */
export const iconButton = (path, label, onClick, { kind = '' } = {}) =>
  h(
    'button',
    { type: 'button', class: `button button--icon ${kind}`.trim(), 'aria-label': label, title: label, onClick },
    icon(path),
  );

/** Liên kết trông như nút bấm. */
export const link = (label, href, kind = '') => h('a', { href, class: `button ${kind}`.trim() }, label);

/** Nhóm nút chọn một trong nhiều. `options`: [{ value, label }]. */
export function segmented({ options, value, label, onChange }) {
  const group = h('div', { class: 'segmented', role: 'group', 'aria-label': label });
  const draw = (current) => {
    group.replaceChildren(
      ...options.map((option) =>
        h(
          'button',
          { type: 'button', 'aria-pressed': String(option.value === current), onClick: () => select(option.value) },
          option.label,
        ),
      ),
    );
  };
  const select = (next) => {
    draw(next);
    const index = options.findIndex((option) => option.value === next);
    group.children[index].focus();
    onChange(next);
  };
  draw(value);
  return group;
}
