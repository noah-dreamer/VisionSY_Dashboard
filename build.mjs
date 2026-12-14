// Dependency-free build validation: the published dashboard is static ES
// modules served as-is. Fail on syntax errors, external imports or missing
// local modules instead of bundling a payload.
import { readFile, readdir, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = join(root, 'public');
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const dependencyNames = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) });
if (dependencyNames.length) throw new Error(`Static build must not declare dependencies: ${dependencyNames.join(', ')}`);

const modules = (await readdir(publicDir)).filter(name => name.endsWith('.js')).sort();
for (const name of modules) {
  const file = join(publicDir, name);
  const source = await readFile(file, 'utf8');
  const syntax = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (syntax.status !== 0) throw new Error(`${name} has a syntax error:\n${syntax.stderr || syntax.stdout}`);
  const specifiers = [
    ...source.matchAll(/(?:^|[\s;])(?:import|export)\s+(?:[^'";]+?\s+from\s+)?['"]([^'"]+)['"]/g),
    ...source.matchAll(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/g),
  ].map(match => match[1]);
  for (const specifier of specifiers) {
    if (!specifier.startsWith('.')) throw new Error(`${name} imports external dependency "${specifier}"`);
    try {
      await stat(resolve(dirname(file), specifier));
    } catch {
      throw new Error(`${name} imports missing module "${specifier}"`);
    }
  }
}

const html = await readFile(join(publicDir, 'index.html'), 'utf8');
for (const match of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) {
  const src = match[1];
  if (!src.startsWith('/')) throw new Error(`index.html references a non-local script: ${src}`);
  try {
    await stat(join(publicDir, src.slice(1)));
  } catch {
    throw new Error(`index.html references a missing script: ${src}`);
  }
}

console.log(`Validated ${modules.length} static modules with no external dependencies.`);
