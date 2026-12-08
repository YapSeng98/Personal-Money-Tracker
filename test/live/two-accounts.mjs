#!/usr/bin/env node
/*
 * M-04: each person sees only their own data. A repeatable test against the
 * LIVE project with two throwaway accounts (never the owner's).
 *
 *   PFMT_LIVE_OK=throwaway \
 *   PFMT_A_EMAIL=… PFMT_A_PASSWORD=… PFMT_B_EMAIL=… PFMT_B_PASSWORD=… \
 *   node test/live/two-accounts.mjs
 *
 * Both accounts must exist and be confirmed (sign each up in the app with a
 * throwaway inbox). Uses only the app's publishable key: exactly what anyone
 * on the internet has. A puts one marked row in every table and one receipt;
 * B then tries to read, list, change, delete and overwrite them by id, and to
 * add rows carrying A's user_id; a caller who isn't signed in tries the same.
 * Every try must fail, and A's rows must be unchanged. A then removes what it
 * added. Exit code 0 only if every check passed.
 *
 * Not part of run-all: it needs the network and two real accounts.
 */
const URL_ = 'https://oqsqfrpblinvsizitmgl.supabase.co';
const KEY = 'sb_publishable_hlOJjm-R-R58RLqRw273rQ_jxJUSjJc';   // index.html, SUPABASE_KEY

const env = k => process.env[k] || '';
if (env('PFMT_LIVE_OK') !== 'throwaway') {
  console.log('Refusing: set PFMT_LIVE_OK=throwaway to confirm both accounts are throwaway test accounts.');
  process.exit(2);
}
const A = { email: env('PFMT_A_EMAIL'), password: env('PFMT_A_PASSWORD') };
const B = { email: env('PFMT_B_EMAIL'), password: env('PFMT_B_PASSWORD') };
if (!A.email || !A.password || !B.email || !B.password || A.email.toLowerCase() === B.email.toLowerCase()) {
  console.log('Needs PFMT_A_EMAIL, PFMT_A_PASSWORD, PFMT_B_EMAIL and PFMT_B_PASSWORD, for two different accounts.');
  process.exit(2);
}

let pass = 0, fail = 0, skip = 0;
const ok = (c, name, detail) => { if (c) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (detail ? ' — ' + String(detail).slice(0, 300) : '')); } };
const skipped = (name, why) => { skip++; console.log(`  - ${name} (skipped: ${why})`); };

async function signIn(who) {
  const res = await fetch(`${URL_}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: who.email, password: who.password })
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.access_token) throw new Error(`sign-in failed for ${who === A ? 'A' : 'B'}: ${out.error_description || out.msg || res.status}`);
  return { token: out.access_token, id: out.user.id };
}
// A REST call as a user (token) or as nobody (token null).
async function rest(token, path, init = {}) {
  const res = await fetch(`${URL_}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${token || KEY}`, 'Content-Type': 'application/json',
               Prefer: 'return=representation', ...(init.headers || {}) }
  });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body };
}
const rows = r => (Array.isArray(r.body) ? r.body : []);
// Refused: an error status, or (for reads, updates and deletes) no rows at all.
const refused = r => r.status >= 400 || rows(r).length === 0;

const uuid = () => crypto.randomUUID();
const today = new Date().toISOString().slice(0, 10);
const MARK = `pfmt-m04-${Date.now()}`;
// One minimal row per table, marked so it can be found and removed.
const make = (uid) => ({
  transactions: { id: uuid(), user_id: uid, type: 'expense', amount: 1.23, description: MARK, category: 'Other', account: 'M04', date: today },
  accounts:     { id: uuid(), user_id: uid, name: MARK },
  budgets:      { id: uuid(), user_id: uid, category: MARK, amount: 10 },
  goals:        { id: uuid(), user_id: uid, name: MARK, target: 10 },
  bills:        { id: uuid(), user_id: uid, name: MARK, amount: 10 },
  notes:        { id: uuid(), user_id: uid, body: MARK },
  backups:      { id: uuid(), user_id: uid, file_name: MARK }
});
// What B writes when it tries to change A's row.
const CHANGE = { transactions: { amount: 999 }, accounts: { name: 'hacked' }, budgets: { amount: 999 }, goals: { target: 999 },
                 bills: { amount: 999 }, notes: { body: 'hacked' }, backups: { file_name: 'hacked' } };

console.log('\nM-04: two accounts on the live project\n');
const a = await signIn(A), b = await signIn(B);
ok(a.id !== b.id, 'A and B are two different accounts');
const mine = make(a.id);
const added = {};

for (const [t, row] of Object.entries(mine)) {
  const r = await rest(a.token, t, { method: 'POST', body: JSON.stringify(row) });
  if (r.status >= 400) { ok(false, `A can add a row to ${t}`, JSON.stringify(r.body)); continue; }
  added[t] = row.id;
  const id = row.id;
  // Read.
  ok(refused(await rest(b.token, `${t}?id=eq.${id}&select=*`)), `${t}: B can't read A's row by id`);
  const all = await rest(b.token, `${t}?select=user_id&limit=1000`);
  ok(!rows(all).some(x => x.user_id === a.id), `${t}: B's own list holds nothing of A's`);
  ok(refused(await rest(b.token, `${t}?user_id=eq.${a.id}&select=*`)), `${t}: B can't list A's rows by A's user_id`);
  ok(refused(await rest(null, `${t}?select=*&limit=5`)), `${t}: someone not signed in reads nothing`);
  // Change, delete, overwrite.
  ok(refused(await rest(b.token, `${t}?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(CHANGE[t] || {}) })), `${t}: B can't change A's row`);
  if (t !== 'backups') ok(refused(await rest(b.token, `${t}?id=eq.${id}`, { method: 'DELETE' })), `${t}: B can't delete A's row`);
  const over = await rest(b.token, `${t}?on_conflict=id`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
                                                           body: JSON.stringify({ ...row, user_id: b.id, ...(CHANGE[t] || {}) }) });
  ok(over.status >= 400, `${t}: B can't overwrite A's row by its id (upsert)`, `${over.status} ${JSON.stringify(over.body)}`);
  // Add as A.
  const fake = { ...make(a.id)[t] };
  const ins = await rest(b.token, t, { method: 'POST', body: JSON.stringify(fake) });
  ok(ins.status >= 400, `${t}: B can't add a row carrying A's user_id`, `${ins.status} ${JSON.stringify(ins.body)}`);
  if (ins.status < 400) added[t + ':fake'] = fake.id;
  ok((await rest(null, t, { method: 'POST', body: JSON.stringify({ ...make(a.id)[t] }) })).status >= 400, `${t}: someone not signed in can't add a row`);
  // A's row is as it was.
  const still = rows(await rest(a.token, `${t}?id=eq.${id}&select=*`));
  ok(still.length === 1 && Object.keys(CHANGE[t] || {}).every(k => String(still[0][k]) !== String(CHANGE[t][k])) && still[0].user_id === a.id,
     `${t}: A's row is still there, unchanged`, JSON.stringify(still));
}

// Preferences: one row per account, keyed by user_id.
const prefA = rows(await rest(a.token, `preferences?user_id=eq.${a.id}&select=user_id,currency`));
if (!prefA.length) skipped('preferences', 'A has no preferences row yet: sign A in to the app once');
else {
  ok(refused(await rest(b.token, `preferences?user_id=eq.${a.id}&select=*`)), "preferences: B can't read A's");
  ok(refused(await rest(b.token, `preferences?user_id=eq.${a.id}`, { method: 'PATCH', body: JSON.stringify({ currency: 'USD' }) })), "preferences: B can't change A's");
  ok(refused(await rest(null, 'preferences?select=*&limit=5')), 'preferences: someone not signed in reads nothing');
  ok(rows(await rest(a.token, `preferences?user_id=eq.${a.id}&select=currency`))[0]?.currency === prefA[0].currency, "preferences: A's is unchanged");
}

// notifications_sent: written only by the functions.
const ns = await rest(b.token, 'notifications_sent', { method: 'POST', body: JSON.stringify({ user_id: b.id, kind: 'test', dedupe_key: MARK }) });
ok(ns.status >= 400, "notifications_sent: no one can add a row from the app, not even their own", `${ns.status}`);
ok(refused(await rest(b.token, `notifications_sent?user_id=eq.${a.id}&select=*`)), "notifications_sent: B can't read A's");

// Migration 012's tables (M-05), once it has run.
const tl = await rest(b.token, 'telegram_links?select=user_id&limit=1');
if (tl.status === 404 || /does not exist|schema cache/i.test(JSON.stringify(tl.body))) skipped('telegram_links, link codes, usage', 'migration 012 not run yet');
else {
  ok(rows(tl).every(x => x.user_id === b.id), 'telegram_links: B sees only its own link, if any');
  const put = await rest(b.token, 'telegram_links', { method: 'POST', body: JSON.stringify({ user_id: b.id, chat_id: '1' + Date.now() }) });
  ok(put.status >= 400, 'telegram_links: no one can link a chat from the app (only a code sent to the bot does)', `${put.status}`);
  ok(refused(await rest(b.token, `telegram_links?user_id=eq.${a.id}`, { method: 'DELETE' })), "telegram_links: B can't unlink A");
  ok(refused(await rest(b.token, 'telegram_link_codes?select=*&limit=5')), 'telegram_link_codes: unreadable from the app');
  ok(refused(await rest(b.token, 'pfmt_usage?select=*&limit=5')), 'pfmt_usage: unreadable from the app');
  for (const [fn, args] of [['pfmt_count_use', { p_subject: a.id, p_kind: 'quick-add', p_bucket: today }], ['pfmt_cron_secret_ok', { candidate: 'x' }],
                          ['pfmt_link_chat', { p_code_hash: 'x', p_chat_id: '1' }]]) {
    const rb = await rest(b.token, `rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });
    const rn = await rest(null, `rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });
    ok(rb.status >= 400 && rn.status >= 400, `${fn}: callable by neither B nor someone not signed in`, `${rb.status} / ${rn.status}`);
  }
}

// Receipts: A's folder is A's alone.
const tinyJpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');
const path = `${a.id}/${uuid()}.jpg`;
const st = (token, method, p, body, type) => fetch(`${URL_}/storage/v1/${p}`, {
  method, headers: { apikey: KEY, Authorization: `Bearer ${token || KEY}`, ...(type ? { 'Content-Type': type } : {}) }, body });
const up = await st(a.token, 'POST', `object/receipts/${path}`, tinyJpeg, 'image/jpeg');
if (!up.ok) ok(false, 'A can add a receipt to its own folder', `${up.status} ${await up.text()}`);
else {
  ok((await st(b.token, 'GET', `object/authenticated/receipts/${path}`)).status >= 400, "receipts: B can't open A's receipt");
  ok((await st(null, 'GET', `object/authenticated/receipts/${path}`)).status >= 400, "receipts: someone not signed in can't open it");
  ok((await st(null, 'GET', `object/public/receipts/${path}`)).status >= 400, 'receipts: the bucket is not public');
  const sign = await st(b.token, 'POST', `object/sign/receipts/${path}`, JSON.stringify({ expiresIn: 60 }), 'application/json');
  ok(sign.status >= 400, "receipts: B can't make a link to A's receipt", `${sign.status}`);
  const list = await st(b.token, 'POST', 'object/list/receipts', JSON.stringify({ prefix: `${a.id}/`, limit: 100 }), 'application/json');
  const listed = list.ok ? await list.json() : [];
  ok(!list.ok || !listed.length, "receipts: B can't list A's folder", JSON.stringify(listed).slice(0, 200));
  const into = await st(b.token, 'POST', `object/receipts/${a.id}/${uuid()}.jpg`, tinyJpeg, 'image/jpeg');
  ok(into.status >= 400, "receipts: B can't put a file in A's folder", `${into.status}`);
  await st(b.token, 'DELETE', `object/receipts/${path}`);
  ok((await st(a.token, 'GET', `object/authenticated/receipts/${path}`)).ok, "receipts: B's delete left A's receipt in place");
  await st(a.token, 'DELETE', `object/receipts/${path}`);
}

// A removes what it added (backups is a log the app can't delete from: its
// marked row stays, named pfmt-m04-…).
for (const [t, id] of Object.entries(added)) {
  const table = t.split(':')[0];
  if (table === 'backups') continue;
  await rest(a.token, `${table}?id=eq.${id}`, { method: 'DELETE' });
}

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} — ${pass} checks passed, ${fail} failed, ${skip} skipped\n`);
process.exit(fail === 0 ? 0 : 1);
