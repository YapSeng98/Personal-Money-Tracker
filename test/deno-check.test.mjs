// The Edge Functions type-check the way Supabase deploys them: `deno check` on every supabase/functions/*/index.ts
// (2027-01-01: the watch switch-on stopped at two TS7053 errors, a string index on a .js object, that no node suite
// could see). Offline only (--cached-only): a missing deno, or remote imports not in deno's cache, is a skip with a
// note, never a pass that checked nothing.
//   node test/deno-check.test.mjs        DENO=<path to deno> to pick one
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FN = join(ROOT, 'supabase/functions');
const found = () => {
  if (process.env.DENO) return process.env.DENO;
  const onPath = spawnSync('sh', ['-c', 'command -v deno'], { encoding: 'utf8' }).stdout.trim();
  if (onPath) return onPath;
  const npx = join(homedir(), '.npm/_npx');
  if (existsSync(npx)) for (const d of readdirSync(npx)) { const p = join(npx, d, 'node_modules/.bin/deno'); if (existsSync(p)) return p; }
  return '';
};
const deno = found();
const files = readdirSync(FN).filter((d) => !d.startsWith('_') && existsSync(join(FN, d, 'index.ts'))).map((d) => `supabase/functions/${d}/index.ts`);
if (!deno) { console.log(`SKIP  deno check: no deno on this computer (set DENO=…); ${files.length} functions not type-checked`); process.exit(0); }
const r = spawnSync(deno, ['check', '--cached-only', ...files], { cwd: ROOT, encoding: 'utf8', timeout: 300000 });
const out = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, '');
if (r.status !== 0 && /not found in cache|--cached-only|Specifier not found/i.test(out) && !/TS\d{4}/.test(out)) {
  console.log(`SKIP  deno check: remote imports aren't in deno's cache offline; run once online: ${deno} cache ${files.join(' ')}`);
  process.exit(0);
}
const errs = out.split('\n').filter((l) => /TS\d{4}|error:/.test(l));
console.log(r.status === 0 ? `PASS  deno check: ${files.length} functions type-check clean (${files.join(', ')})` : `FAIL  deno check:\n${errs.slice(0, 20).join('\n')}\n${out.split('\n').filter((l) => /at file:/.test(l)).slice(0, 10).join('\n')}`);
process.exit(r.status === 0 ? 0 : 1);
