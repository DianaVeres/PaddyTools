import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const baseline = '.lint-baseline.json';
const result = spawnSync('oxlint', ['--format=json'], {
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
});
if (result.error) throw result.error;
if (result.stderr) process.stderr.write(result.stderr);
const { diagnostics } = JSON.parse(result.stdout);
if (
  ![0, 1].includes(result.status) ||
  (result.status && !diagnostics.some((d) => d.severity === 'error'))
)
  throw new Error('Oxlint no pudo completar el análisis.');

const entries = JSON.parse(readFileSync(baseline, 'utf8'));
const remaining = new Map();
for (const key of entries) remaining.set(key, (remaining.get(key) ?? 0) + 1);
const retained = [];
const files = new Map();
let failures = 0;
for (const d of diagnostics) {
  const file = d.filename.replaceAll('\\', '/');
  const span = d.labels?.[0]?.span;
  const location = file + ':' + span?.line + ':' + span?.column;
  if (d.severity !== 'error') {
    console.log(location, d.code, d.message);
    continue;
  }
  if (!files.has(file))
    files.set(file, readFileSync(file, 'utf8').split(/\r?\n/));
  const line = files.get(file)[span.line - 1];
  // Desplazar una línea no cambia su identidad. Cada repetición consume una entrada.
  const hash = createHash('sha256')
    .update(JSON.stringify([d.message, line]))
    .digest('hex')
    .slice(0, 24);
  const key = [file, d.code, hash].join(' ');
  const known = !/^app\/(api\/)?tic\//.test(file) && remaining.get(key) > 0;
  if (known) {
    remaining.set(key, remaining.get(key) - 1);
    retained.push(key);
  } else {
    failures++;
  }
  console.log(known ? 'Pendiente' : 'ERROR', location, d.code, d.message);
}
console.log('Errores conocidos:', retained.length, 'Nuevos:', failures);
if (process.argv.includes('--prune')) {
  writeFileSync(baseline, JSON.stringify(retained.sort(), null, 2) + '\n');
} else if (retained.length < entries.length) {
  console.error(
    'Retira las entradas resueltas con pnpm lint:ci --prune y guarda el archivo actualizado.',
  );
  process.exitCode = 1;
}
if (failures) process.exitCode = 1;
