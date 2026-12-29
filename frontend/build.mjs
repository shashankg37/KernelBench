import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../', import.meta.url));
const renderBundle = './node_modules/.cache/kernelbench-render.cjs';
const common = {
  absWorkingDir: repo,
  bundle: true,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.KERNELBENCH_LAYER_B_ENABLED': JSON.stringify(process.env.KERNELBENCH_LAYER_B_ENABLED || 'false') },
};

execFileSync(process.execPath, [fileURLToPath(new URL('../node_modules/@tailwindcss/cli/dist/index.mjs', import.meta.url)),
  '-i', 'frontend/charts.css', '-o', 'workbench/enhancements.css', '--minify'], { cwd: repo, stdio: 'inherit' });

await build({
  ...common,
  entryPoints: { monaco: 'frontend/monaco-runtime.js', 'editor.worker': 'node_modules/monaco-editor/esm/vs/editor/editor.worker.js',
    'json.worker': 'node_modules/monaco-editor/esm/vs/language/json/json.worker.js' },
  outdir: 'workbench/editor', minify: true, format: 'esm', loader: { '.ttf': 'file' }, assetNames: '[name]-[hash]',
});
const editorVersion = createHash('sha256').update(await readFile(new URL('../workbench/editor/monaco.js', import.meta.url))).digest('hex').slice(0, 12);
common.define.__EDITOR_VERSION__ = JSON.stringify(editorVersion);

await Promise.all([
  build({
    ...common,
    entryPoints: ['frontend/client.jsx'],
    outfile: 'workbench/react-app.js',
    minify: true,
    format: 'esm',
  }),
  build({
    ...common,
    entryPoints: ['frontend/render.jsx'],
    outfile: renderBundle,
    platform: 'node',
    packages: 'external',
  }),
]);

const require = createRequire(new URL('../package.json', import.meta.url));
const { renderedPages } = require(renderBundle);
const bundle = await readFile(new URL('../workbench/react-app.js', import.meta.url));
const version = createHash('sha256').update(bundle).update(await readFile(new URL('../workbench/enhancements.css', import.meta.url))).update(await readFile(new URL('../workbench/clean-interface.css', import.meta.url))).update(await readFile(new URL('../workbench/react-app.css', import.meta.url))).digest('hex').slice(0, 12);
for (const { page, path, html } of renderedPages) {
  const file = new URL('../' + path, import.meta.url);
  const original = await readFile(file, 'utf8');
  const document = original.match(/^([\s\S]*?)(<body\b[^>]*>)[\s\S]*?<\/body>([\s\S]*)$/i);
  if (!document) throw new Error('Missing HTML body in ' + path);
  const [, originalHead, body, tail] = document;
  let head = originalHead.replace(/[ \t]*<script\s[^>]*src="\/(?:workbench|sign-in)\/[^"]+"[^>]*><\/script>[ \t]*\r?\n?/g, '');
  head = head.replace(/href="\/workbench\/react-app\.css(?:\?[^"]*)?"/g, 'href="/workbench/react-app.css?v=' + version + '"');
  if (!head.includes('/workbench/react-app.css')) head = head.replace('</head>', '<link rel="stylesheet" href="/workbench/react-app.css?v=' + version + '">\n</head>');
  if (page !== 'signin' && !head.includes('/workbench/skeleton.css')) {
    head = head.replace('</head>', '  <link rel="stylesheet" href="/workbench/skeleton.css">\n</head>');
  }
  if (page !== 'signin') {
    // Motion icons and editor layout use inline styles on workbench routes.
    if (!head.includes("style-src ")) head = head.replace("default-src 'self';", "default-src 'self'; style-src 'self' 'unsafe-inline';");
    head = head.replace(/href="\/workbench\/flow\.css(?:\?[^"]*)?"/g,
      'href="/workbench/flow.css?v=chart-palette"');
    if (page === 'workspace' && !head.includes('/workbench/flow.css')) {
      head = head.replace('</head>', '<link rel="stylesheet" href="/workbench/flow.css">\n</head>');
    }
    head = head.replace(/href="\/workbench\/enhancements\.css(?:\?[^"]*)?"/g, `href="/workbench/enhancements.css?v=${version}"`);
    if (!head.includes('/workbench/enhancements.css')) head = head.replace('</head>', '<link rel="stylesheet" href="/workbench/enhancements.css?v=' + version + '">\n</head>');
    if (['setup', 'candidates', 'evaluation', 'workspace', 'replay'].includes(page)) {
      head = head.replace(/<link rel="stylesheet" href="\/workbench\/editor\/monaco\.css(?:\?[^"]*)?">\n?/g, '');
      head = head.replace('</head>', `<link rel="stylesheet" href="/workbench/editor/monaco.css?v=${editorVersion}">\n</head>`);
      if (!head.includes("worker-src ")) head = head.replace("default-src 'self';", "default-src 'self'; worker-src 'self';");
      // Avoid duplicate directives on subsequent builds.
      head = head.replace(/(?: style-src 'self' 'unsafe-inline'; worker-src 'self';){2,}/g, " style-src 'self' 'unsafe-inline'; worker-src 'self';");
    }
  }
  head = head.replace(/<link[^>]+href="\/workbench\/clean-interface\.css(?:\?[^"]*)?"[^>]*>\s*/g, '');
  if (page !== 'signin') head = head.replace('</head>', `<link rel="stylesheet" href="/workbench/clean-interface.css?v=${version}">\n</head>`);
  const routeHtml = ['candidates', 'evaluation'].includes(page)
    ? html.replace(/href="\/workbench\/(candidates|evaluation)"/g, 'href="/workbench/$1?run=__KERNELBENCH_RUN__"')
    : html;
  const root = `<div id="kernelbench-app" data-react-page="${page}">${routeHtml}</div>`;
  const entry = `<script type="module" src="/workbench/react-app.js?v=${version}"></script>`;
  await writeFile(file, `${head}${body}\n${root}\n${entry}\n</body>${tail}`);
}
