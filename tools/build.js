/** Đóng gói giao diện vào dist/: gộp và nén mã, đặt tên tệp theo nội dung, chuẩn bị bản chạy không cần mạng. */
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const DIST = join(ROOT, 'dist');
/** Phông dùng ngay ở màn hình đầu, tải sớm để chữ không nhảy. */
const PRELOADED_FONTS = [/latin-400/, /vietnamese-400/, /latin-wght/, /vietnamese-wght/];

const shared = {
  absWorkingDir: ROOT,
  bundle: true,
  minify: true,
  legalComments: 'none',
  target: ['chrome111', 'safari16', 'firefox121'],
  outdir: 'dist/assets',
  publicPath: '/assets',
  entryNames: '[name]-[hash]',
  assetNames: '[name]-[hash]',
  loader: { '.woff2': 'file' },
  metafile: true,
  logLevel: 'warning',
};

/** Đóng gói một tệp, trả về địa chỉ của kết quả. */
async function bundle(entry, options = {}) {
  const { metafile } = await build({ ...shared, entryPoints: [entry], ...options });
  const [path] = Object.entries(metafile.outputs).find(([, output]) => output.entryPoint === entry);
  return `/assets/${basename(path)}`;
}

const filesIn = async (directory) =>
  (await readdir(directory, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();

const urlOf = (file) => file.slice(DIST.length).replaceAll('\\', '/');

await rm(DIST, { recursive: true, force: true });
await mkdir(DIST);
await cp(join(ROOT, 'web/public'), DIST, { recursive: true });

const engine = await bundle('web/js/engine-worker.js', { format: 'iife' });
const [script, style] = await Promise.all([
  bundle('web/js/main.js', { format: 'esm', define: { ENGINE_URL: JSON.stringify(engine) } }),
  bundle('web/css/main.css'),
]);

const assets = (await filesIn(join(DIST, 'assets'))).map(urlOf);
const fonts = PRELOADED_FONTS.map((pattern) => assets.find((url) => pattern.test(url)));
const head = [
  ...fonts.map((url) => `<link rel="preload" href="${url}" as="font" type="font/woff2" crossorigin />`),
  `<link rel="stylesheet" href="${style}" />`,
  `<script type="module" src="${script}"></script>`,
];
const page = (await readFile(join(ROOT, 'web/index.html'), 'utf8')).replace('<!-- build -->', head.join('\n    '));
await writeFile(join(DIST, 'index.html'), page);

const shell = await filesIn(DIST);
const hash = createHash('sha256');
for (const file of shell) hash.update(urlOf(file)).update(await readFile(file));
await build({
  ...shared,
  entryPoints: ['web/js/sw.js'],
  outdir: 'dist',
  entryNames: '[name]',
  define: {
    SHELL: JSON.stringify(['/', ...shell.map(urlOf).filter((url) => url !== '/index.html')]),
    VERSION: JSON.stringify(hash.digest('hex').slice(0, 12)),
  },
});
console.log(`Đã đóng gói ${shell.length + 1} tệp vào dist/`);
