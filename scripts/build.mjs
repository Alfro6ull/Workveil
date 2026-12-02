import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = new URL('../dist/', import.meta.url);
const makeZip = process.argv.includes('--zip');
await mkdir(dist, { recursive: true });
const result = await build({
  absWorkingDir: root,
  entryPoints: {
    background: 'src/background/index.ts',
    content: 'src/content/index.ts',
    auto: 'src/content/auto.ts',
    popup: 'src/ui/popup.ts',
    library: 'src/ui/library.ts',
    studio: 'src/ui/studio.ts',
    'work-note-frame': 'src/ui/work-note-frame.ts',
  },
  outdir: 'dist',
  bundle: true,
  format: 'iife',
  target: 'chrome106',
  charset: 'utf8',
  metafile: makeZip,
});
const assets = [
  ['../manifest.json', 'manifest.json'],
  ['../src/ui/popup.html', 'popup.html'],
  ['../src/ui/popup.css', 'popup.css'],
  ['../src/content/work-mode.css', 'work-mode.css'],
  ['../src/ui/library.html', 'library.html'],
  ['../src/ui/library.css', 'library.css'],
  ['../src/ui/studio.html', 'studio.html'],
  ['../src/ui/studio.css', 'studio.css'],
  ['../src/ui/work-note.html', 'work-note.html'],
  ['../src/ui/work-note.css', 'work-note.css'],
  ['../node_modules/@mozilla/readability/LICENSE.md', 'Readability-LICENSE.md'],
  ['../third-party/Apache-2.0.txt', 'Apache-2.0.txt'],
  ['../node_modules/fflate/LICENSE', 'fflate-LICENSE.txt'],
  ...[16, 32, 48, 128].map(size => [`../src/assets/icon${size}.png`, `icon${size}.png`]),
];
for (const [source, name] of assets) {
  await copyFile(new URL(source, import.meta.url), new URL(name, dist));
}

if (makeZip) {
  const { zipSync } = await import('fflate');
  const { version } = JSON.parse(await readFile(new URL('manifest.json', dist), 'utf8'));
  const compiled = Object.keys(result.metafile.outputs).map(path =>
    relative(fileURLToPath(dist), resolve(root, path)).split(sep).join('/'));
  const names = [...compiled, ...assets.map(([, name]) => name)].sort();
  const files = {};
  for (const name of names) files[name] = await readFile(new URL(name, dist));

  const releaseDir = new URL('../release/', import.meta.url);
  const archive = new URL(`workveil-${version}-chrome.zip`, releaseDir);
  await mkdir(releaseDir, { recursive: true });
  // Use a fixed ZIP timestamp so identical inputs produce the same downloadable file.
  await writeFile(archive, zipSync(files, { level: 9, mtime: new Date(2000, 0, 1) }));
  console.log(fileURLToPath(archive));
}
