#!/usr/bin/env node
'use strict';

const path = require('path');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');
const pkg = require('../package.json');

function gitSha() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: path.resolve(__dirname, '../..'),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'nogit';
  }
}

function resolverVersion() {
  const explicita = String(process.env.APP_VERSION || '').trim();
  if (explicita) return explicita;
  return `${pkg.version}+${gitSha()}`;
}

async function main() {
  const version = resolverVersion();
  const salida = path.resolve(__dirname, '../dist/index.js');
  await esbuild.build({
    entryPoints: [path.resolve(__dirname, '../src/lambda.ts')],
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    outfile: salida,
    define: { __BUILD_VERSION__: JSON.stringify(version) },
    logLevel: 'info',
  });
  console.log(`[build-lambda] bundle generado: ${salida} (version=${version})`);
}

main().catch((error) => {
  console.error('[build-lambda] Error:', error instanceof Error ? error.message : error);
  process.exit(1);
});
