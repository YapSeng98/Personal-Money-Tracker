// A stand-in for the PFMT Supabase project, for test/quick-add.test.mjs and
// test/pfmt-watch-add.test.mjs. Nothing touches the network.
//
//   makeServer({ now })      an in-memory project: tables, the PostgREST reads
//                            pfmt-telegram and pfmt-watch-add make, Telegram's
//                            RPCs, and migration 021's begin / book / undo as
//                            the SQL does them (the same checks, limits, the
//                            60-second question and the 2-minute undo).
//   server.fetch(url, init)  answers like Supabase (and like Telegram's API).
//   server.reads             every PostgREST read, in order; a read of
//                            accounts or transactions without user_id=eq.<id>
//                            is answered with a 400 and kept in
//                            server.unfiltered, so a test can fail on it.
//
// test/pfmt-watch-add.test.mjs runs the same scenarios against migration 021
// itself in PGlite (pgliteServer below), so this stand-in can't drift from the
// SQL unnoticed.
import crypto from 'node:crypto';

export const SGT = ms => new Date(ms + 480 * 60000).toISOString().slice(0, 10);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });

// PostgREST's filters, as the two functions use them.
function splitTop(s) { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && d === 0) { out.push(cur); cur = ''; } else cur += ch; } if (cur) out.push(cur); return out; }
function term(row, t) {
  const [col, op, ...rest] = t.split('.'); const v = rest.join('.');
  if (op === 'not' && v === 'is.null') return row[col] !== null && row[col] !== undefined;
  if (op === 'eq') return String(row[col]) === v;
  if (op === 'is' && v === 'null') return row[col] === null || row[col] === undefined;
  throw new Error('stub: unknown or-term ' + t);
}
const cmp = (x, y) => (x ?? '') < (y ?? '') ? -1 : (x ?? '') > (y ?? '') ? 1 : 0;
export function restSelect(rows, url) {
  const q = new URL(url).searchParams;
  let out = rows.slice();
  for (const [k, v] of q) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    if (k === 'or') { const terms = splitTop(v.replace(/^\(|\)$/g, '')); out = out.filter(r => terms.some(t => term(r, t))); continue; }
    const [op, ...rest] = v.split('.'); const val = rest.join('.');
    if (op === 'eq') out = out.filter(r => String(r[k]) === decodeURIComponent(val));
    else if (op === 'gte') out = out.filter(r => String(r[k]) >= val);
    else if (op === 'in') { const ids = val.replace(/^\(|\)$/g, '').split(','); out = out.filter(r => ids.includes(String(r[k]))); }
    else throw new Error('stub: unknown filter ' + k + '=' + v);
  }
  const order = (q.get('order') || '').split(',').filter(Boolean).map(o => o.split('.'));
  if (order.length) out.sort((a, b) => { for (const [c, dir] of order) { const x = cmp(a[c], b[c]); if (x) return dir === 'desc' ? -x : x; } return 0; });
  const off = +(q.get('offset') || 0), lim = q.has('limit') ? +q.get('limit') : Infinity;
  out = out.slice(off, off + lim);
  const cols = (q.get('select') || '*').split(',');
  return cols[0] === '*' ? out : out.map(r => Object.fromEntries(cols.map(c => [c, r[c] === undefined ? null : r[c]])));
}

export function makeServer({ now = () => Date.now(), rowCap = 0 } = {}) {
  const S = {
    tables: { accounts: [], transactions: [], preferences: [], telegram_links: [] },
    keys: [], bookings: [], reads: [], unfiltered: [], rpcs: [], sent: [], usage: {}, rowCap,
    now, fail: null,   // fail(url, init): a Response to answer with instead (a fault), or null
  };
  // ── migration 021, as its SQL does it ──
  const live = h => S.keys.find(k => k.key_hash === h && !k.revoked_at);
  const prefs = uid => S.tables.preferences.find(p => p.user_id === uid);
  S.addKey = (uid, keyHash, label = 'Apple Watch', lang = 'en', device = 'watch') => {
    const k = { id: crypto.randomUUID(), user_id: uid, key_hash: keyHash, label, device, lang, created_at: new Date(S.now()).toISOString(),
                last_used_at: null, uses: 0, minute_start: null, minute_n: 0, day: null, day_n: 0, revoked_at: null };
    S.keys.push(k); return k.id;
  };
  S.revoke = id => { const k = S.keys.find(x => x.id === id && !x.revoked_at); if (k) k.revoked_at = new Date(S.now()).toISOString(); return !!k; };
  S.begin = h => {
    if (!/^[0-9a-f]{64}$/.test(String(h))) return { ok: false, error: 'bad_key' };
    const k = live(h); if (!k) return { ok: false, error: 'bad_key' };
    const t = S.now(), today = SGT(t);
    if (!k.minute_start || Date.parse(k.minute_start) <= t - 60000) { k.minute_start = new Date(t).toISOString(); k.minute_n = 0; }
    if (k.day !== today) { k.day = today; k.day_n = 0; }
    const other = S.keys.filter(w => w.user_id === k.user_id && w.id !== k.id && w.day === today).reduce((s, w) => s + w.day_n, 0);
    if (k.minute_n >= 10) return { ok: false, error: 'slow_down', lang: k.lang };
    if (k.day_n >= 100 || k.day_n + other >= 200) return { ok: false, error: 'day_limit', lang: k.lang };
    k.minute_n++; k.day_n++; k.uses++; k.last_used_at = new Date(t).toISOString();
    return { ok: true, key_id: k.id, user_id: k.user_id, lang: k.lang, home: (prefs(k.user_id) || {}).currency || 'SGD', today };
  };
  S.book = (h, row, confirm = false) => {
    if (!/^[0-9a-f]{64}$/.test(String(h))) return { ok: false, error: 'bad_key' };
    const k = live(h); if (!k) return { ok: false, error: 'bad_key' };
    const bad = field => ({ ok: false, error: 'bad_row', field, lang: k.lang });
    if (!row || typeof row !== 'object' || Array.isArray(row)) return bad('row');
    const type = row.type, desc = String(row.description ?? '').trim(), cat = String(row.category ?? '').trim();
    const acct = String(row.account ?? ''), cur = String(row.currency ?? '');
    if (!['expense', 'income', 'payback'].includes(type)) return bad('type');
    const amt = typeof row.amount === 'number' ? row.amount : null;
    if (amt === null || !(amt > 0) || amt > 10000000 || Math.round(amt * 100) / 100 !== amt) return bad('amount');
    if (desc.length < 1 || desc.length > 100) return bad('description');
    if (cat.length < 1 || cat.length > 200) return bad('category');
    const home = (prefs(k.user_id) || {}).currency;
    if (!S.tables.accounts.some(a => a.user_id === k.user_id && a.name === acct && a.is_active !== false && ((a.currency || home || 'SGD') === cur))) return bad('account');
    let settles = null;
    if (row.settles !== undefined && row.settles !== null) {
      if (type !== 'payback' || typeof row.settles !== 'string' || !UUID.test(row.settles)) return bad('settles');
      if (!S.tables.transactions.some(t => t.id === row.settles && t.user_id === k.user_id && t.type === 'expense')) return bad('settles');
      settles = row.settles;
    }
    const t = S.now();
    if (!confirm) {
      const prev = S.bookings.filter(b => b.user_id === k.user_id && !b.undone_at && Date.parse(b.created_at) > t - 60000)
        .map(b => [b, S.tables.transactions.find(x => x.id === b.txn_id && x.user_id === b.user_id)])
        .filter(([, x]) => x && x.type === type && +x.amount === amt && x.currency === cur && String(x.description).trim().toLowerCase() === desc.toLowerCase())
        .sort((a, b) => cmp(b[0].created_at, a[0].created_at))[0];
      if (prev) return { ok: true, status: 'confirm', lang: k.lang, prev_at: prev[0].created_at, ago_s: Math.max(0, Math.floor((t - Date.parse(prev[0].created_at)) / 1000)) };
    }
    if (S.rowCap && S.tables.transactions.filter(x => x.user_id === k.user_id).length >= S.rowCap) return { ok: false, error: 'row_limit', cap: S.rowCapShown || S.rowCap, lang: k.lang };
    const id = crypto.randomUUID(), at = new Date(t).toISOString();
    S.tables.transactions.push({ id, user_id: k.user_id, type, amount: amt, description: desc, category: cat, account: acct, currency: cur, date: SGT(t),
                                 notes: 'Added from ' + k.label, settles, owed_by: null, transfer_group: null, created_at: at });
    S.bookings.push({ txn_id: id, user_id: k.user_id, key_id: k.id, created_at: at, undone_at: null });
    S.bookings = S.bookings.filter(b => b.user_id !== k.user_id || Date.parse(b.created_at) >= t - 86400000);
    return { ok: true, status: 'booked', id, date: SGT(t), undo_until: new Date(t + 120000).toISOString(), lang: k.lang };
  };
  S.undo = (h, txn) => {
    if (!/^[0-9a-f]{64}$/.test(String(h))) return { ok: false, error: 'bad_key' };
    const k = live(h); if (!k) return { ok: false, error: 'bad_key' };
    const b = S.bookings.find(x => x.txn_id === txn && x.key_id === k.id);
    if (!b || b.undone_at) return { ok: true, status: 'nothing', lang: k.lang };
    if (S.now() > Date.parse(b.created_at) + 120000) return { ok: true, status: 'too_late', lang: k.lang, undo_until: new Date(Date.parse(b.created_at) + 120000).toISOString() };
    const i = S.tables.transactions.findIndex(x => x.id === b.txn_id && x.user_id === b.user_id);
    b.undone_at = new Date(S.now()).toISOString();
    if (i < 0) return { ok: true, status: 'gone', lang: k.lang };
    const [x] = S.tables.transactions.splice(i, 1);
    // (021 e4fc4f5a: a payback comes back without its description, the stored expense's text.)
    return { ok: true, status: 'undone', lang: k.lang, type: x.type, amount: x.amount, currency: x.currency, ...(x.type === 'payback' ? {} : { description: x.description }) };
  };
  // ── the HTTP side ──
  S.fetch = async (url, init = {}) => {
    const u = String(url);
    if (S.fail) { const f = S.fail(u, init); if (f) return f; }
    if (u.startsWith('https://api.telegram.org/')) {
      if (u.endsWith('/sendMessage')) { S.sent.push(JSON.parse(init.body)); return json({ ok: true }); }
      return json({ ok: true, result: { username: 'pfmt_test_bot' } });
    }
    const m = u.match(/\/rest\/v1\/(rpc\/)?([a-z_]+)/);
    if (!m) throw new Error('stub: unstubbed fetch ' + u);
    if (m[1]) {
      const a = JSON.parse(init.body || '{}');
      S.rpcs.push({ name: m[2], args: a });
      if (m[2] === 'pfmt_watch_begin') return json(S.begin(a.p_key_hash));
      if (m[2] === 'pfmt_watch_book') return json(S.book(a.p_key_hash, a.p_row, a.p_confirm));
      if (m[2] === 'pfmt_watch_undo') return json(S.undo(a.p_key_hash, a.p_txn));
      if (m[2] === 'pfmt_link_chat') return json([]);   // a code-shaped message: no such code
      if (m[2] === 'pfmt_count_use') { const k = `${a.p_subject}|${a.p_kind}|${a.p_bucket}`; S.usage[k] = (S.usage[k] || 0) + 1; return json(S.usage[k]); }
      throw new Error('stub: unknown rpc ' + m[2]);
    }
    const table = m[2], method = init.method || 'GET';
    if (method === 'GET') {
      S.reads.push(u);
      if ((table === 'accounts' || table === 'transactions') && !/[?&]user_id=eq\.[0-9a-f-]{36}(&|$)/.test(u)) { S.unfiltered.push(u); return json({ message: 'unfiltered read' }, 400); }
      const rows = table === 'telegram_links'
        ? S.tables.telegram_links.filter(l => l.chat_id === decodeURIComponent(new URL(u).searchParams.get('chat_id').slice(3))).map(l => ({ user_id: l.user_id }))
        : restSelect(S.tables[table] || [], u);
      return json(rows);
    }
    if (table === 'transactions' && method === 'POST') {
      const row = JSON.parse(init.body);
      if (S.rowCap && S.tables.transactions.filter(x => x.user_id === row.user_id).length >= S.rowCap) return json({ code: '23514', message: `PFMT_LIMIT transactions ${S.rowCap}` }, 400);
      S.tables.transactions.push({ owed_by: null, transfer_group: null, settles: null, created_at: new Date(S.now()).toISOString(), ...row });
      return new Response(null, { status: 201 });
    }
    if (table === 'transactions' && method === 'DELETE') {
      const q = new URL(u).searchParams, id = q.get('id').slice(3), uid = q.get('user_id').slice(3);
      S.tables.transactions = S.tables.transactions.filter(x => !(x.id === id && x.user_id === uid));
      return new Response(null, { status: 204 });
    }
    throw new Error(`stub: ${method} ${u}`);
  };
  return S;
}

// The two functions, under a stubbed Deno, in this process. Each module
// registers its handler with Deno.serve when first imported, so the handlers
// are kept (globalThis.__pfmtFns) for later calls. A function that fails to
// load (the watch on a tree before 2.9) is left out, with its error.
export async function loadFunctions({ telegram = true, watch = true, env = {} } = {}) {
  const G = globalThis.__pfmtFns || (globalThis.__pfmtFns = {});
  const ENV = { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'svc', TELEGRAM_BOT_TOKEN: 'bot', ...env };
  let last = null;
  globalThis.Deno = { env: { get: k => ENV[k] }, serve: h => { last = h; } };
  if (telegram && !G.telegram) { try { await import('../supabase/functions/pfmt-telegram/index.ts'); G.telegram = last; } catch (e) { G.telegramError = e; } }
  last = null;
  if (watch && !G.watch) { try { await import('../supabase/functions/pfmt-watch-add/index.ts'); G.watch = last; } catch (e) { G.watchError = e; } }
  return G;
}

// ── Migration 021 itself, in PGlite (the team Mac's copy) ────────────────────
// The schema as live (APPLIED.md: 001–009, 011, 012, the hand-made type rule
// and index), Supabase's roles and default grants, then
// supabase/migrations/021_watch_quick_add.sql. The functions' PostgREST calls
// are answered by the real SQL: the RPCs as service_role, and the reads
// translated to SQL (only the shapes the two functions make).
export const PGLITE_DIR = process.env.PGLITE || '/Users/ycs/Claude System/Planning System/frontend/node_modules/@electric-sql/pglite';
const PG_STUBS = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`;
const PG_EXTRAS = `
alter table public.transactions add constraint transactions_type_check check (type in ('income','expense','transfer','payback','adjustment'));
create index if not exists transactions_user_id_date_idx on public.transactions (user_id, date desc);`;
export async function pgliteServer() {
  const fsm = await import('node:fs'), pathm = await import('node:path'), url = await import('node:url');
  const { PGlite } = await import(url.pathToFileURL(pathm.join(PGLITE_DIR, 'dist/index.js')).href);
  const migDir = pathm.join(pathm.dirname(url.fileURLToPath(import.meta.url)), '..', 'supabase', 'migrations');
  const db = new PGlite();
  await db.exec(PG_STUBS);
  for (const m of ['001', '002', '003', '004', '005', '006', '007', '008', '009', '011', '012']) {
    const f = fsm.readdirSync(migDir).find(x => x.startsWith(m + '_'));
    await db.exec(fsm.readFileSync(pathm.join(migDir, f), 'utf8'));
  }
  await db.exec(PG_EXTRAS);
  await db.exec(fsm.readFileSync(pathm.join(migDir, '021_watch_quick_add.sql'), 'utf8'));
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const as = async (who, fn) => {
    const role = who === 'service_role' ? 'service_role' : 'authenticated';
    await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${role === 'authenticated' ? who : ''}', false);`);
    try { return await fn(); } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`); }
  };
  const S = { db, q, rpcs: [], reads: [], unfiltered: [], fail: null };
  S.addUser = async (uid, home = 'SGD', lang = 'en') => {
    await q('insert into auth.users (id) values ($1)', [uid]);
    if (home) await q('insert into public.preferences (user_id, currency, language) values ($1, $2, $3)', [uid, home, lang]);
  };
  S.addAccount = (uid, a) => q('insert into public.accounts (user_id, name, currency, is_active, type) values ($1, $2, $3, $4, $5)',
    [uid, a.name, a.currency ?? 'SGD', a.is_active !== false, a.type || 'Checking']);
  S.addTxn = (uid, t) => q(`insert into public.transactions (id, user_id, type, amount, description, category, account, date, currency, notes, owed_by, settles, transfer_group)
                            values (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6, $7, $8, $9, '', $10, $11, $12)`,
    [t.id || null, uid, t.type, t.amount, t.description, t.category, t.account, t.date, t.currency || 'SGD', t.owed_by || null, t.settles || null, t.transfer_group || null]);
  S.addKey = async (uid, keyHash, label = 'Apple Watch', lang = 'en', device = 'watch') =>
    (await as(uid, () => q('select public.pfmt_watch_key_add($1, $2, $3, $4) as id', [keyHash, label, lang, device])))[0].id;
  S.revoke = async (uid, id) => (await as(uid, () => q('select public.pfmt_watch_key_revoke($1) as ok', [id])))[0].ok;
  S.rows = uid => q(`select id::text, type, amount::float8 as amount, description, category, account, currency, date::text, notes, settles::text from public.transactions where user_id = $1 order by created_at, id`, [uid]);
  S.backdate = secs => q(`update public.pfmt_watch_bookings set created_at = created_at - make_interval(secs => $1)`, [secs]);
  S.setCounters = (keyHash, minuteN, dayN) => q(`update public.pfmt_watch_keys set minute_start = now(), minute_n = $2, day = public.pfmt_sgt_date(now()), day_n = $3 where key_hash = $1`, [keyHash, minuteN, dayN]);
  S.close = () => db.close();
  const COLS = /^[a-z_]+(,[a-z_]+)*$/;
  function readSql(table, u) {
    const sp = new URL(u).searchParams, where = [], args = [];
    const arg = v => { args.push(v); return '$' + args.length; };
    for (const [k, v] of sp) {
      if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
      if (!/^[a-z_]+$/.test(k)) throw new Error('pglite stub: column ' + k);
      if (k === 'or') {
        const terms = v.replace(/^\(|\)$/g, '').split(',').map(t => {
          const [col, op, ...rest] = t.split('.'); const val = rest.join('.');
          if (!/^[a-z_]+$/.test(col)) throw new Error('pglite stub: or ' + t);
          if (op === 'not' && val === 'is.null') return `${col} is not null`;
          if (op === 'eq') return `${col}::text = ${arg(val)}`;
          throw new Error('pglite stub: or ' + t);
        });
        where.push(`(${terms.join(' or ')})`); continue;
      }
      const [op, ...rest] = v.split('.'); const val = rest.join('.');
      if (op === 'eq') where.push(`${k}::text = ${arg(val)}`);
      else if (op === 'gte') where.push(`${k}::text >= ${arg(val)}`);
      else if (op === 'in') where.push(`${k}::text = any(${arg(val.replace(/^\(|\)$/g, '').split(','))}::text[])`);
      else throw new Error('pglite stub: filter ' + k);
    }
    const cols = sp.get('select') || '*';
    if (!COLS.test(cols)) throw new Error('pglite stub: select ' + cols);
    const order = (sp.get('order') || '').split(',').filter(Boolean).map(o => { const [c, d] = o.split('.'); if (!/^[a-z_]+$/.test(c)) throw new Error('order'); return `${c} ${d === 'desc' ? 'desc' : 'asc'}`; });
    return [`select row_to_json(x) as r from (select ${cols} from public.${table}${where.length ? ' where ' + where.join(' and ') : ''}` +
            `${order.length ? ' order by ' + order.join(', ') : ''}${sp.has('limit') ? ' limit ' + (+sp.get('limit')) : ''}${sp.has('offset') ? ' offset ' + (+sp.get('offset')) : ''}) x`, args];
  }
  S.fetch = async (u, init = {}) => {
    u = String(u);
    if (S.fail) { const f = S.fail(u, init); if (f) return f; }
    const m = u.match(/\/rest\/v1\/(rpc\/)?([a-z_]+)/);
    if (!m) throw new Error('pglite stub: unstubbed fetch ' + u);
    if (m[1]) {
      const a = JSON.parse(init.body || '{}');
      S.rpcs.push({ name: m[2], args: a });
      const call = { pfmt_watch_begin: ['select public.pfmt_watch_begin($1) as r', [a.p_key_hash]],
                     pfmt_watch_book: ['select public.pfmt_watch_book($1, $2::jsonb, $3) as r', [a.p_key_hash, JSON.stringify(a.p_row), !!a.p_confirm]],
                     pfmt_watch_undo: ['select public.pfmt_watch_undo($1, $2::uuid) as r', [a.p_key_hash, a.p_txn]] }[m[2]];
      if (!call) throw new Error('pglite stub: rpc ' + m[2]);
      try { return json((await as('service_role', () => q(call[0], call[1])))[0].r); }
      catch (e) { return json({ code: e.code, message: e.message }, 400); }
    }
    const table = m[2];
    S.reads.push(u);
    if (!/[?&]user_id=eq\.[0-9a-f-]{36}(&|$)/.test(u)) { S.unfiltered.push(u); return json({ message: 'unfiltered read' }, 400); }
    const [sql, args] = readSql(table, u);
    return json((await as('service_role', () => q(sql, args))).map(r => r.r));
  };
  return S;
}
