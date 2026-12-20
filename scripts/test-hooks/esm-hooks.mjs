import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

const root = process.cwd();
let jsxMode = 'automatic';
try {
  const tsconfig = JSON.parse(readFileSync(resolvePath(root, 'tsconfig.json'), 'utf8'));
  const jsx = tsconfig?.compilerOptions?.jsx;
  if (jsx === 'react') jsxMode = 'transform';
  else if (jsx === 'react-jsx' || jsx === 'react-jsxdev') jsxMode = 'automatic';
} catch {
  jsxMode = 'automatic';
}

const TS_EXTS = new Set(['.ts', '.tsx', '.mts', '.cts']);
const ASSET_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.svg',
  '.gif',
  '.webp',
  '.ico',
  '.mp3',
  '.mp4',
  '.wav',
  '.ogg',
  '.webm',
  '.mov',
]);
const CSS_EXTS = new Set(['.css', '.scss', '.sass', '.less']);

const isFile = (candidate) => {
  try {
    return existsSync(candidate) && statSync(candidate).isFile();
  } catch {
    return false;
  }
};

const isDir = (candidate) => {
  try {
    return existsSync(candidate) && statSync(candidate).isDirectory();
  } catch {
    return false;
  }
};

const resolveCandidate = (basePath) => {
  if (isFile(basePath)) return basePath;

  const ext = extname(basePath);
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
    const stem = basePath.slice(0, -ext.length);
    for (const replacement of ['.ts', '.tsx', '.mts', '.cts']) {
      if (isFile(stem + replacement)) return stem + replacement;
    }
  }

  for (const suffix of ['.ts', '.tsx', '.js', '.mjs', '.jsx', '.mts', '.cts']) {
    if (isFile(basePath + suffix)) return basePath + suffix;
  }

  if (isDir(basePath)) {
    for (const indexFile of ['index.ts', 'index.tsx', 'index.js', 'index.mjs']) {
      const idx = resolvePath(basePath, indexFile);
      if (isFile(idx)) return idx;
    }
  }

  return null;
};

export async function initialize() {
  // No-op; config loaded at module evaluation.
}

export async function resolve(specifier, context, nextResolve) {
  if (process.env.ALLOW_GEMINI_IN_TESTS !== '1' && specifier.startsWith('@google/genai')) {
    throw new Error(`Blocked @google/genai import in test runner: "${specifier}"`);
  }

  const qIdx = specifier.indexOf('?');
  const specPath = qIdx >= 0 ? specifier.slice(0, qIdx) : specifier;
  const query = qIdx >= 0 ? specifier.slice(qIdx + 1) : '';
  const hasRaw = query.split('&').filter(Boolean).some((part) => part === 'raw' || part.startsWith('raw='));

  const isRelativeOrAbs = specPath.startsWith('./') || specPath.startsWith('../') || specPath.startsWith('/');
  if (isRelativeOrAbs && context.parentURL && context.parentURL.startsWith('file:')) {
    const parentDir = dirname(fileURLToPath(context.parentURL.split('?')[0]));
    const basePath = specPath.startsWith('/') ? specPath : resolvePath(parentDir, specPath);
    const hit = resolveCandidate(basePath);
    if (hit) {
      return {
        url: pathToFileURL(hit).href + (hasRaw ? '?raw' : ''),
        shortCircuit: true,
      };
    }
  }

  if (hasRaw && specPath.startsWith('file:')) {
    const hit = resolveCandidate(fileURLToPath(specPath));
    if (hit) {
      return {
        url: pathToFileURL(hit).href + '?raw',
        shortCircuit: true,
      };
    }
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.startsWith('file:')) {
    const parsed = new URL(url);
    const filePath = fileURLToPath(url.split('?')[0]);

    if (parsed.searchParams.has('raw')) {
      const content = readFileSync(filePath, 'utf8');
      return {
        format: 'module',
        shortCircuit: true,
        source: `export default ${JSON.stringify(content)};\n`,
      };
    }

    const ext = extname(parsed.pathname).toLowerCase();
    if (CSS_EXTS.has(ext)) {
      return {
        format: 'module',
        shortCircuit: true,
        source: 'export default "";\n',
      };
    }

    if (ASSET_EXTS.has(ext)) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `export default ${JSON.stringify(filePath)};\n`,
      };
    }

    if (TS_EXTS.has(ext)) {
      const source = readFileSync(filePath, 'utf8');
      const loader = ext === '.tsx' ? 'tsx' : 'ts';
      const result = esbuild.transformSync(source, {
        loader,
        format: 'esm',
        platform: 'node',
        target: 'node22.12',
        sourcemap: 'inline',
        sourcefile: filePath,
        jsx: jsxMode,
      });
      return {
        format: 'module',
        shortCircuit: true,
        source: result.code,
      };
    }
  }

  return nextLoad(url, context);
}
