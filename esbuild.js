const esbuild = require('esbuild');
const fs = require('node:fs');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');
const tests = process.argv.includes('--tests');

/** Shared settings. Webview CSS and JS are inlined as text so nothing is fetched at runtime. */
const common = {
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  external: ['vscode'],
  loader: { '.css': 'text', '.client.js': 'text' },
  logLevel: 'info',
};

const extension = {
  ...common,
  entryPoints: ['src/extension.ts'],
  outfile: 'dist/extension.js',
  minify: production,
  sourcemap: !production,
  sourcesContent: false,
};

function testBuild() {
  fs.rmSync('out', { recursive: true, force: true });
  const entryPoints = fs
    .readdirSync('src/test')
    .filter((name) => name.endsWith('.test.ts'))
    .map((name) => `src/test/${name}`);
  return { ...common, entryPoints, outdir: 'out/test' };
}

async function main() {
  if (watch) {
    const context = await esbuild.context(extension);
    await context.watch();
    return;
  }
  if (production) {
    fs.rmSync('dist', { recursive: true, force: true });
  }
  await esbuild.build(tests ? testBuild() : extension);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
