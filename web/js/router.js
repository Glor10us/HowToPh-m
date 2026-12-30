/** Định tuyến phía trình duyệt. Mỗi trang là hàm (root, params) → hàm dọn dẹp. */
import { button, h } from './dom.js';
import { showFailure } from './ui/failure.js';

const routes = [];
let cleanup = null;
let visit = 0;

export function route(path, load) {
  const keys = [];
  const source = path.replace(/:(\w+)/g, (_, key) => {
    keys.push(key);
    return '([^/]+)';
  });
  routes.push({ pattern: new RegExp(`^${source}/?$`), keys, load });
}

/** Trang ứng với đường dẫn, null nếu không có trang nào. */
function match(path) {
  for (const { pattern, keys, load } of routes) {
    const found = pattern.exec(path);
    if (found) return { load, params: Object.fromEntries(keys.map((key, i) => [key, found[i + 1]])) };
  }
  return null;
}

async function render() {
  const found = match(location.pathname);
  if (!found) return navigate('/', { replace: true });
  const current = ++visit;
  const { load, params } = found;
  cleanup?.();
  cleanup = null;
  // Mỗi lần chuyển trang dùng một khung mới, để trang cũ còn đang tải không vẽ lẫn vào trang mới.
  const root = h('main', { id: 'page', tabindex: -1 });
  document.getElementById('page').replaceWith(root);
  scrollTo(0, 0);
  if (current > 1) root.focus({ preventScroll: true });
  dispatchEvent(new CustomEvent('navigated'));

  let dispose;
  try {
    dispose = await load(root, params);
  } catch (error) {
    console.error(error);
    showFailure(root, {
      title: 'Không mở được trang',
      message: error.message,
      action: button('Thử lại', render, { kind: 'button--primary' }),
    });
  }
  if (current === visit) cleanup = dispose ?? null;
  else dispose?.();
}

export function navigate(path, { replace = false } = {}) {
  history[replace ? 'replaceState' : 'pushState'](null, '', path);
  return render();
}

export function startRouter() {
  addEventListener('popstate', render);
  document.addEventListener('click', (event) => {
    const anchor = event.target.closest('a[href]');
    const isPlain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    if (!anchor || !isPlain || anchor.target || anchor.origin !== location.origin) return;
    event.preventDefault();
    navigate(anchor.pathname + anchor.search);
  });
  return render();
}
