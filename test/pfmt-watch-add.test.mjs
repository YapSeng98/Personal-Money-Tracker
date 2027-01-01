#!/usr/bin/env node
/*
 * Quick add from an Apple Watch or iPhone Shortcut (supabase/functions/pfmt-watch-add;
 * design .claude/team/review/watch-add/design.md §2–§4, item D4), under a stubbed Deno.
 *
 * Every scenario runs twice:
 *   • on the stand-in (test/watch-stub.mjs: migration 021's begin / book / undo written in JS), and
 *   • on migration 021 itself, in PGlite, on the schema as live (001–009, 011, 012), with the
 *     function's reads answered by real SQL. That run needs the team Mac's PGlite copy
 *     (PGLITE=<dir> to point elsewhere); CI has none and runs the stand-in only (it says so).
 *     Off CI a missing PGlite is a failure, so a skipped half can't pass unseen.
 *
 * Checked: the HTTP rules (POST only, 2,048 bytes, no CORS, no-store, a bad key shape makes no
 * call); every card (status, reason, note) in EN and 中文, word for word from design.md §2.4;
 * the 30-character cuts; money per currency; menu and pick on each card; the repeat and the
 * far-above questions; undo, too late, gone and nothing; revoke; the limits; the row cap; a
 * fault is "not saved", never a crash, and a lost answer to the book call "may not have saved"; only the key's hash reaches the database; every read is
 * by user_id and touches only accounts and transactions; and the log holds codes only (a
 * console spy over the whole run).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { makeServer, loadFunctions, pgliteServer, PGLITE_DIR, SGT } from './watch-stub.mjs';

let pass = 0, fail = 0;
const ok = (c, name, detail) => { if (c) { pass++; return; } fail++; console.log(`  ✗ ${name}${detail !== undefined ? ' — ' + String(detail).slice(0, 700) : ''}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
console.log('\npfmt-watch-add, under a stubbed Deno\n');

// ── the console spy: the function may log only "pfmt-watch-add: <code>" ──
// Every line printed while the function runs is kept (and still shown).
const logged = [];
let inCall = false;
for (const k of ['log', 'error', 'warn', 'info', 'debug']) {
  const real = console[k].bind(console);
  console[k] = (...a) => { if (inCall) logged.push(a.map(String).join(' ')); real(...a); };
}

const fns = await loadFunctions({ telegram: false });
if (!fns.watch) { console.log('  the watch function did not load: ' + (fns.watchError && (fns.watchError.code || fns.watchError.message))); process.exit(1); }
const watch = fns.watch;

// ── backends ──
function memoryBackend() {
  const S = makeServer();
  return {
    name: 'stand-in', S, fetch: S.fetch, get rpcs() { return S.rpcs; }, get reads() { return S.reads; }, get unfiltered() { return S.unfiltered; },
    fail(fn) { S.fail = fn; },
    addUser: async (uid, home = 'SGD', lang = 'en') => { S.tables.preferences.push({ user_id: uid, currency: home, language: lang }); },
    addAccount: async (uid, a) => { S.tables.accounts.push({ user_id: uid, is_active: true, type: 'Checking', ...a }); },
    addTxn: async (uid, t) => { S.tables.transactions.push({ id: crypto.randomUUID(), user_id: uid, account: 'DBS', currency: 'SGD', notes: '', owed_by: null, settles: null, transfer_group: null,
                                                            created_at: new Date(Date.now() - 86400000).toISOString(), ...t }); },
    addKey: async (uid, hash, label = 'Apple Watch', lang = 'en', device = 'watch') => S.addKey(uid, hash, label, lang, device),
    revoke: async (uid, id) => S.revoke(id),
    rows: async uid => S.tables.transactions.filter(t => t.user_id === uid).map(t => ({ ...t, amount: +t.amount })),
    backdate: async (txnId, secs) => { const b = S.bookings.find(x => x.txn_id === txnId); b.created_at = new Date(Date.parse(b.created_at) - secs * 1000).toISOString(); },
    deleteTxn: async id => { S.tables.transactions = S.tables.transactions.filter(t => t.id !== id); },
    setCounters: async (hash, m, d) => { const k = S.keys.find(x => x.key_hash === hash); k.minute_start = new Date().toISOString(); k.minute_n = m; k.day = SGT(Date.now()); k.day_n = d; },
    setRowCap: async (uid, cap) => { S.rowCap = cap; S.rowCapShown = cap ? 50000 : 0; },   // as 013 words it (its own cap)
    close: async () => {},
  };
}
async function pgBackend() {
  const S = await pgliteServer();
  return {
    name: 'migration 021 in PGlite', S, fetch: S.fetch, get rpcs() { return S.rpcs; }, get reads() { return S.reads; }, get unfiltered() { return S.unfiltered; },
    fail(fn) { S.fail = fn; },
    addUser: (uid, home, lang) => S.addUser(uid, home, lang),
    addAccount: (uid, a) => S.addAccount(uid, a),
    addTxn: (uid, t) => S.addTxn(uid, { account: 'DBS', ...t }),
    addKey: (uid, hash, label, lang, device) => S.addKey(uid, hash, label, lang, device),
    revoke: (uid, id) => S.revoke(uid, id),
    rows: async uid => (await S.q(`select id::text, type, amount::float8 as amount, description, category, account, currency, date::text, notes, settles::text from public.transactions where user_id = $1 order by created_at, id`, [uid])),
    backdate: (txnId, secs) => S.q(`update public.pfmt_watch_bookings set created_at = created_at - make_interval(secs => $2) where txn_id = $1`, [txnId, secs]),
    deleteTxn: id => S.q(`delete from public.transactions where id = $1`, [id]),
    setCounters: (hash, m, d) => S.setCounters(hash, m, d),
    setRowCap: async (uid, cap) => {
      if (!cap) { await S.db.exec('drop trigger if exists test_cap on public.transactions'); return; }
      await S.db.exec(`create or replace function public.test_cap() returns trigger language plpgsql as $$ begin
          if new.user_id = '${uid}' and (select count(*) from public.transactions t where t.user_id = new.user_id) >= ${cap} then
            raise exception 'PFMT_LIMIT transactions 50000' using errcode = '23514'; end if; return new; end $$;
        drop trigger if exists test_cap on public.transactions;
        create trigger test_cap before insert on public.transactions for each row execute function public.test_cap();`);
    },
    close: () => S.close(),
  };
}

// ── helpers ──
const newKey = () => 'pfw_' + crypto.randomBytes(32).toString('base64url');
const hashOf = k => crypto.createHash('sha256').update(k).digest('hex');
const clock = iso => new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(11, 16);
let uidN = 0;
const newUid = () => `00000000-0000-4000-a000-${String(++uidN).padStart(12, '0')}`;
let B = null, calls = 0;
globalThis.fetch = (...a) => { calls++; return B.fetch(...a); };
const send = async (body, init = {}) => {
  let res;
  inCall = true;
  try { res = await watch(new Request('https://proj.supabase.co/functions/v1/pfmt-watch-add', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), ...init })); }
  finally { inCall = false; }
  let json = null; try { json = await res.clone().json(); } catch (_) { /* not JSON */ }
  return { status: res.status, json, headers: res.headers };
};
const KEYS_OK = new Set(['ok', 'v', 'status', 'lang', 'show', 'menu', 'pick', 'id', 'undo_until', 'ask', 'reason']);
const PICKS = new Set(['done', 'undo', 'again', 'retry']);
function shape(r, name) {
  const j = r.json || {};
  ok(r.status === 200 && j.v === 1 && typeof j.show === 'string' && Array.isArray(j.menu) && j.menu.length >= 1 &&
     j.menu.every(m => PICKS.has(j.pick[m])) && Object.keys(j.pick).length === j.menu.length && Object.keys(j).every(k => KEYS_OK.has(k)) &&
     j.show.split('\n').length <= (j.lang === 'both' ? 6 : 3),
     `${name}: one card (200, v 1, at most 3 lines, every button has a pick, nothing else in the reply)`, JSON.stringify(j));
  ok(r.headers.get('cache-control') === 'no-store' && !r.headers.get('access-control-allow-origin'), `${name}: no-store, no CORS`);
}
// A user with a key and accounts; returns what the scenarios need.
async function user({ home = 'SGD', lang = 'en', label = 'Apple Watch', device = 'watch', accounts = [{ name: 'DBS', currency: 'SGD' }], rows = [] } = {}) {
  const uid = newUid(), key = newKey();
  await B.addUser(uid, home, lang);
  for (const a of accounts) await B.addAccount(uid, a);
  for (const t of rows) await B.addTxn(uid, { account: 'DBS', currency: 'SGD', ...t });
  const keyId = await B.addKey(uid, hashOf(key), label, lang, device);
  return { uid, key, keyId, hash: hashOf(key) };
}
const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const daysAgo = n => new Date(Date.now() + 8 * 3600000 - n * 86400000).toISOString().slice(0, 10);

async function scenarios() {
  const tag = s => `[${B.name}] ${s}`;

  // ── 1. the HTTP rules, before any database call ──
  {
    calls = 0;
    let r = await watch(new Request('https://x/fn', { method: 'GET' }));
    ok(r.status === 405 && calls === 0, tag('GET is refused with 405, and nothing is called'));
    r = await watch(new Request('https://x/fn', { method: 'OPTIONS' }));
    ok(r.status === 405 && !r.headers.get('access-control-allow-origin') && calls === 0, tag('OPTIONS gets 405 and no CORS headers (not for browsers)'));
    r = await send('{"key":"' + 'x'.repeat(2100) + '"}');
    ok(r.status === 413 && calls === 0, tag('over 2,048 bytes: 413, and nothing is called'), r.status);
    r = await send('{"text":"' + 'a'.repeat(2030) + '"}');   // 2,041 bytes
    ok(r.status === 200 && r.json.reason === 'bad_request', tag('2,048 bytes or fewer is read (and refused here as bad_request: no key)'), JSON.stringify(r.json));
    r = await send('not json');
    shape(r, tag('not JSON'));
    ok(r.json.status === 'error' && r.json.reason === 'bad_request' && r.json.lang === 'both' && same(r.json.menu, ['Done / 完成']) &&
       r.json.show === 'Not logged\nThis shortcut needs updating.\nSee PFMT › Settings › Apple Watch & Shortcuts.\n未记账\n这个快捷指令需要更新。\n请看 PFMT › 设置 › Apple Watch 与快捷指令。',
       tag('not JSON: "This shortcut needs updating", English then 中文, Done / 完成'), JSON.stringify(r.json));
    for (const [body, why] of [[{}, 'no key'], [[], 'an array'], [{ key: 5, text: 'x' }, 'a key that is no string'], [{ key: newKey(), action: 'delete' }, 'an unknown action'],
                               [{ key: newKey() }, 'add with no text'], [{ key: newKey(), text: 12 }, 'text that is no string'], [{ key: newKey(), action: 'undo', id: 'x' }, 'undo with no id']]) {
      calls = 0; r = await send(body);
      ok(r.json && r.json.reason === 'bad_request' && calls === 0, tag(`bad_request, no call: ${why}`), JSON.stringify(r.json));
    }
    calls = 0; r = await send({ key: 'pfw_short', text: 'coffee 5.80' });
    shape(r, tag('a key of the wrong shape'));
    ok(r.json.reason === 'bad_key' && calls === 0 && r.json.show === 'Key not working\nMake a new key in PFMT › Settings › Apple Watch & Shortcuts.\n密钥无效\n请在 PFMT › 设置 › Apple Watch 与快捷指令 生成新密钥。',
       tag('a key of the wrong shape: "Key not working" (EN then 中文), and not one call'), JSON.stringify(r.json));
    calls = 0; r = await send({ key: newKey(), text: 'coffee 5.80' });
    ok(r.json.reason === 'bad_key' && B.rpcs.at(-1).name === 'pfmt_watch_begin' && calls === 1, tag('a well-shaped key nobody has: bad_key after one begin call'), JSON.stringify(r.json));
  }

  // ── 2. logged, in English and 中文; only the hash goes out ──
  {
    const u = await user({ rows: [1, 2, 3].map(i => ({ type: 'expense', amount: 5.8, description: 'coffee', category: 'Food & Drink', date: daysAgo(i) })) });
    const before = B.rpcs.length;
    const r = await send({ key: u.key.replace(/(.{4})/g, '$1 '), text: 'coffee 5.80' });
    shape(r, tag('logged'));
    const t = clock(r.json.undo_until);
    ok(r.json.status === 'logged' && r.json.ok === true && r.json.lang === 'en' && r.json.show === 'Logged S$5.80\ncoffee\nFood & Drink' &&
       same(r.json.menu, ['Done', `Undo (until ${t})`]) && same(r.json.pick, { Done: 'done', [`Undo (until ${t})`]: 'undo' }) && /^[0-9a-f-]{36}$/.test(r.json.id),
       tag('"coffee 5.80" (key pasted in groups of 4): Logged S$5.80 / coffee / Food & Drink, Done · Undo (until hh:mm)'), JSON.stringify(r.json));
    const until = Date.parse(r.json.undo_until) - Date.now();
    ok(until > 110000 && until <= 121000, tag('undo_until is 2 minutes on, and hh:mm is its Singapore time'), until);
    const rows = await B.rows(u.uid), row = rows.find(x => x.id === r.json.id);
    ok(row && row.notes === 'Added from Apple Watch' && row.date === today() && row.amount === 5.8 && row.account === 'DBS' && row.currency === 'SGD',
       tag('the row: "Added from Apple Watch", dated today in Singapore, the usual account, its currency'), JSON.stringify(row));
    const out = JSON.stringify(B.rpcs.slice(before));
    ok(!out.includes(u.key) && out.includes(u.hash), tag('only the key\'s sha256 reaches the database, never the key'));
    const z = await user({ lang: 'zh', label: 'iPhone', device: 'phone' });
    const rz = await send({ key: z.key, text: '咖啡五块八' });
    const tz = clock(rz.json.undo_until);
    ok(rz.json.status === 'logged' && rz.json.lang === 'zh' && rz.json.show === '已记账 S$5.80\n咖啡\nOther' && same(rz.json.menu, ['完成', `撤销（${tz} 前）`]),
       tag('中文 key, "咖啡五块八": 已记账 S$5.80 / 咖啡 / Other, 完成 · 撤销（hh:mm 前）'), JSON.stringify(rz.json));
    ok((await B.rows(z.uid))[0].notes === 'Added from iPhone', tag('the iPhone key\'s row says "Added from iPhone"'));
  }

  // ── 3. money per currency, signs, cuts ──
  {
    const u = await user({ accounts: [{ name: 'DBS', currency: 'SGD' }, { name: 'Maybank', currency: 'MYR' }, { name: 'Wise', currency: 'USD' }, { name: 'Up', currency: 'AUD' }, { name: 'Binance', currency: 'USDT', type: 'Crypto' }] });
    // Each key gets at most 10 calls a minute, so the cases are spread over three keys.
    for (const [said, show] of [['salary 3000', 'Logged +S$3,000.00\nsalary\nOther'], ['RM25 nasi lemak', 'Logged RM25.00\nnasi lemak\nOther'], ['US$12 lunch', 'Logged US$12.00\nlunch\nOther'],
                                ['A$30 taxi', 'Logged A$30.00\ntaxi\nOther'], ['fee 5 USDT', 'Logged USDT 5.00\nfee\nOther']]) {
      const r = await send({ key: u.key, text: said }); ok(r.json.status === 'logged' && r.json.show === show, tag(`"${said}" → ${JSON.stringify(show)}`), JSON.stringify(r.json));
    }
    const s1 = await user();
    for (const [said, show] of [['rent 1,234.50', 'Logged S$1,234.50\nrent\nOther'], ['Coffee, $5.80.', 'Logged S$5.80\nCoffee\nOther'], ['taxi claim 18.40', 'Logged S$18.40\ntaxi claim\nClaims · to claim back']]) {
      const r = await send({ key: s1.key, text: said }); ok(r.json.status === 'logged' && r.json.show === show, tag(`"${said}" → ${JSON.stringify(show)}`), JSON.stringify(r.json));
    }
    let r = await send({ key: s1.key, text: 'a very long description of a lunch with friends 12.50' });
    ok(r.json.show === 'Logged S$12.50\na very long description of a …\nOther', tag('a description over 30 characters is cut at 30 with "…"'), JSON.stringify(r.json.show));
    r = await send({ key: s1.key, text: '一个非常非常长的描述文字用来测试三十个字符的截断规则是否正确了吗 12' });
    ok(r.json.show.split('\n')[1] === '一个非常非常长的描述文字用来测试三十个字符的截断规则是否正…' && Array.from(r.json.show.split('\n')[1]).length === 30,
       tag('中文 is cut by character, 30 at most'), JSON.stringify(r.json.show));
    const s2 = await user();
    r = await send({ key: s2.key, text: 'this has no amount in it at all, really none' });
    ok(r.json.show === 'Not logged\nNo amount in "this has no amount in it at a…".\nTry: coffee 5.80', tag('"No amount in …" shows what PFMT received, cut at 30'), JSON.stringify(r.json.show));
  }

  // ── 4. paybacks, claims and money in: line 3's note, EN and 中文 ──
  {
    for (const lang of ['en', 'zh']) {
      const mk = async () => { const u = await user({ lang, accounts: [{ name: 'DBS', currency: 'SGD' }, { name: 'Maybank', currency: 'MYR' }] }); return u; };
      const note = (pair) => lang === 'zh' ? pair[1] : pair[0];
      const head = lang === 'zh' ? '已记账' : 'Logged';
      let u = await mk(); const D1 = crypto.randomUUID();
      await B.addTxn(u.uid, { id: D1, type: 'expense', amount: 46, description: 'Dinner', category: 'Food & Drink', date: daysAgo(10), owed_by: 'Alex' });
      let r = await send({ key: u.key, text: 'got 20 from alex' });
      ok(r.json.show === `${head} +S$20.00\n${note(['Alex paid back', 'Alex 还款'])}\nFood & Drink · ${note(['part paid back', '部分还款'])}`, tag(`${lang}: payback_part ("Alex paid back", never the item: rev. 2)`), JSON.stringify(r.json));
      const settled = (await B.rows(u.uid)).find(x => x.id === r.json.id);
      ok(settled && settled.type === 'payback' && settled.settles === D1, tag(`${lang}: the payback settles that one expense (the database checked settles)`), JSON.stringify(settled));
      r = await send({ key: u.key, text: 'got 26 from alex' });
      ok(r.json.show.endsWith(note(['paid back in full', '已全部还清'])), tag(`${lang}: payback_full (26 more after 20)`), JSON.stringify(r.json));
      u = await mk(); await B.addTxn(u.uid, { type: 'expense', amount: 46, description: 'Dinner', category: 'Food & Drink', date: daysAgo(10), owed_by: 'Alex' });
      r = await send({ key: u.key, text: 'got 50 from alex' });
      ok(r.json.show.endsWith(note(['paid back, and more', '已还清，还多付了'])), tag(`${lang}: payback_over`), JSON.stringify(r.json));
      u = await mk();
      await B.addTxn(u.uid, { type: 'expense', amount: 30, description: 'Taxi', category: 'Transport', date: daysAgo(12), owed_by: 'Alex' });
      await B.addTxn(u.uid, { type: 'expense', amount: 20, description: 'Movie', category: 'Transport', date: daysAgo(11), owed_by: 'Alex' });
      r = await send({ key: u.key, text: 'got 40 from alex' });
      ok(r.json.show === `${head} +S$40.00\n${note(['Alex paid back', 'Alex 还款'])}\nTransport · ${note(['link it in PFMT', '请在 PFMT 中关联'])}`, tag(`${lang}: payback_unlinked_person (no amount owed is shown)`), JSON.stringify(r.json));
      u = await mk();
      await B.addTxn(u.uid, { type: 'expense', amount: 100, description: 'Client lunch', category: 'Claims', date: daysAgo(20) });
      await B.addTxn(u.uid, { type: 'expense', amount: 30, description: 'Taxi', category: 'Claims', date: daysAgo(19) });
      r = await send({ key: u.key, text: 'got 150 reimbursement' });
      ok(r.json.show === `${head} +S$150.00\n${note(['Claim paid', '报销到账'])}\nClaims · ${note(['off your oldest claims', '从最早的报销中扣除'])}`, tag(`${lang}: payback_unlinked_claims ("Claim paid" · 报销到账)`), JSON.stringify(r.json));
      u = await mk();
      r = await send({ key: u.key, text: 'got 120 reimbursement' });
      ok(r.json.show.endsWith(`Claims · ${note(['no open claim', '没有未结报销'])}`), tag(`${lang}: refund_no_claim`), JSON.stringify(r.json));
      r = await send({ key: u.key, text: 'got 46 from bob' });
      ok(r.json.show === `${head} +S$46.00\nfrom bob\nOther · ${note(['nobody owes you this', '没有人欠你这笔'])}`, tag(`${lang}: income_nobody_owes`), JSON.stringify(r.json));
      r = await send({ key: u.key, text: 'got 47 from company' });
      ok(r.json.show.endsWith(note(['no open claims', '没有未结报销'])), tag(`${lang}: income_no_claims`), JSON.stringify(r.json));
      u = await mk(); await B.addTxn(u.uid, { type: 'expense', amount: 46, description: 'Dinner', category: 'Food & Drink', date: daysAgo(10), owed_by: 'Alex' });
      r = await send({ key: u.key, text: 'got 500 from alex' });
      ok(r.json.show.endsWith(note(['more than Alex owes', '超过 Alex 欠你的'])), tag(`${lang}: income_more_than_owed names who, never how much`), JSON.stringify(r.json));
      u = await mk(); await B.addTxn(u.uid, { type: 'expense', amount: 30, description: 'Taxi', category: 'Claims', date: daysAgo(10) });
      r = await send({ key: u.key, text: 'got 500 from company' });
      ok(r.json.show.endsWith(note(['more than your open claims', '超过未结报销'])), tag(`${lang}: more than your open claims`), JSON.stringify(r.json));
    }
  }

  // ── 5. the 60-second question, and the far-above question ──
  {
    const u = await user({ rows: [1, 2, 3].map(i => ({ type: 'expense', amount: 5.8, description: 'coffee', category: 'Food & Drink', date: daysAgo(i) })) });
    const a = await send({ key: u.key, text: 'coffee 5.80' });
    const b = await send({ key: u.key, text: 'Coffee 5.80' });
    shape(b, tag('repeat'));
    ok(b.json.status === 'confirm' && b.json.ask === 'repeat' && b.json.show === `Log again?\nCoffee S$5.80 was logged at ${clock(new Date(Date.parse(a.json.undo_until) - 120000).toISOString())}.` &&
       same(b.json.menu, ['Yes, log again', 'No']) && same(b.json.pick, { 'Yes, log again': 'again', No: 'done' }),
       tag('the same again within 60 s: "Log again? Coffee S$5.80 was logged at hh:mm." Yes, log again · No'), JSON.stringify(b.json));
    const n1 = (await B.rows(u.uid)).length;
    const c = await send({ key: u.key, text: 'Coffee 5.80', confirm: true });
    ok(c.json.status === 'logged' && (await B.rows(u.uid)).length === n1 + 1, tag('Yes, log again (confirm: true) logs the second row'));
    const s = await send({ key: u.key, text: 'coffee 5.80', confirm: 'true' });
    ok(s.json.status === 'confirm', tag('confirm must be the boolean true, not the text "true"'), JSON.stringify(s.json));
    const big = await send({ key: u.key, text: 'coffee 580' });
    shape(big, tag('unusual'));
    ok(big.json.status === 'confirm' && big.json.ask === 'unusual' && big.json.show === 'Log S$580.00?\nThat\'s far above your usual for coffee.' && same(big.json.menu, ['Yes, log it', 'No']) &&
       !/5\.80/.test(JSON.stringify(big.json)), tag('"coffee 580" against a usual 5.80: "Log S$580.00? That\'s far above your usual for coffee." (the usual is never sent)'), JSON.stringify(big.json));
    const n2 = (await B.rows(u.uid)).length;
    ok(n2 === n1 + 1, tag('… and nothing is written by the question'));
    const yes = await send({ key: u.key, text: 'coffee 580', confirm: true });
    ok(yes.json.status === 'logged' && yes.json.show === 'Logged S$580.00\ncoffee\nFood & Drink', tag('Yes, log it logs S$580.00'), JSON.stringify(yes.json));
    const z = await user({ lang: 'zh', rows: [...[1, 2].map(i => ({ type: 'expense', amount: 5.8, description: 'coffee', category: 'Food & Drink', date: daysAgo(i) })),
                                             ...['lunch', 'dinner', 'noodles', 'kopi', 'rice'].map((d, i) => ({ type: 'expense', amount: [12, 10, 15, 8, 20][i], description: d, category: 'Food & Drink', date: daysAgo(3 + i) }))] });
    const zc = await send({ key: z.key, text: 'coffee 580' });
    ok(zc.json.show === '记 S$580.00？\n比你平时的Food & Drink高很多。' && same(zc.json.menu, ['是，记下', '不用']), tag('中文, by category (2 coffee rows): 记 S$580.00？ 比你平时的Food & Drink高很多。'), JSON.stringify(zc.json));
    const zr1 = await send({ key: z.key, text: 'tea 3' }), zr2 = await send({ key: z.key, text: 'tea 3' });
    ok(zr1.json.status === 'logged' && zr2.json.show === `再记一笔？\ntea S$3.00 已在 ${clock(new Date(Date.parse(zr1.json.undo_until) - 120000).toISOString())} 记过。` && same(zr2.json.menu, ['是，再记一笔', '不用']),
       tag('中文 repeat: 再记一笔？ tea S$3.00 已在 hh:mm 记过。'), JSON.stringify(zr2.json));
  }

  // ── 6. undo, too late, gone, nothing; another key ──
  {
    const u = await user(), v = await user();
    const a = await send({ key: u.key, text: 'lunch 12.50' });
    let r = await send({ key: v.key, action: 'undo', id: a.json.id });
    ok(r.json.status === 'nothing' && (await B.rows(u.uid)).some(x => x.id === a.json.id), tag('another account\'s key can\'t undo it: "Nothing to undo"'), JSON.stringify(r.json));
    r = await send({ key: u.key, action: 'undo', id: a.json.id });
    shape(r, tag('undone'));
    ok(r.json.status === 'undone' && r.json.show === 'Undone\nlunch S$12.50 is removed.' && same(r.json.menu, ['Done']) && !(await B.rows(u.uid)).some(x => x.id === a.json.id),
       tag('Undo: "Undone / lunch S$12.50 is removed." and the row is gone'), JSON.stringify(r.json));
    r = await send({ key: u.key, action: 'undo', id: a.json.id });
    ok(r.json.status === 'nothing' && r.json.show === 'Nothing to undo', tag('undo twice: "Nothing to undo"'), JSON.stringify(r.json));
    const b = await send({ key: u.key, text: 'tea 3' });
    await B.backdate(b.json.id, 180);
    r = await send({ key: u.key, action: 'undo', id: b.json.id });
    ok(r.json.status === 'too_late' && r.json.show === `Can't undo now\nIt's past ${clock(new Date(Date.parse(b.json.undo_until) - 180000).toISOString())}. Delete it in PFMT.` && (await B.rows(u.uid)).some(x => x.id === b.json.id),
       tag('after 2 minutes: "Can\'t undo now / It\'s past hh:mm" (021 now gives the deadline it missed, NIT 2), the row stays'), JSON.stringify(r.json));
    const c = await send({ key: u.key, text: 'bus 2' });
    await B.deleteTxn(c.json.id);
    r = await send({ key: u.key, action: 'undo', id: c.json.id });
    ok(r.json.status === 'gone' && r.json.show === 'Already removed\nIt was deleted in PFMT.', tag('deleted in the app first: "Already removed"'), JSON.stringify(r.json));
    const z = await user({ lang: 'zh' }), za = await send({ key: z.key, text: 'lunch 9' });
    r = await send({ key: z.key, action: 'undo', id: za.json.id });
    ok(r.json.show === '已撤销\nlunch S$9.00 已删除。' && same(r.json.menu, ['完成']), tag('中文 undo: 已撤销 / lunch S$9.00 已删除。'), JSON.stringify(r.json));
    r = await send({ key: z.key, action: 'undo', id: za.json.id });
    ok(r.json.show === '没有可撤销的记录', tag('中文: 没有可撤销的记录'));
  }

  // ── 7. revoke, the limits, the row cap ──
  {
    const u = await user();
    await B.revoke(u.uid, u.keyId);
    let r = await send({ key: u.key, text: 'coffee 5' });
    ok(r.json.reason === 'bad_key' && r.json.lang === 'both', tag('a revoked key: "Key not working"'), JSON.stringify(r.json));
    r = await send({ key: u.key, action: 'undo', id: crypto.randomUUID() });
    ok(r.json.reason === 'bad_key', tag('… and its undo too'));
    const v = await user({ lang: 'zh' });
    await B.setCounters(v.hash, 10, 10);
    r = await send({ key: v.key, text: 'coffee 5' });
    ok(r.json.reason === 'slow_down' && r.json.show === '未记账\n太频繁了，请等一分钟。', tag('10 calls in a minute: 太频繁了，请等一分钟。 (in the key\'s language)'), JSON.stringify(r.json));
    const w = await user();
    await B.setCounters(w.hash, 0, 100);
    r = await send({ key: w.key, text: 'coffee 5' });
    ok(r.json.reason === 'day_limit' && r.json.show === 'Not logged\nToday\'s limit is reached. Add it in PFMT.', tag('100 calls in a day: "Today\'s limit is reached"'), JSON.stringify(r.json));
    const x = await user({ rows: [{ type: 'expense', amount: 1, description: 'a', category: 'Other', date: daysAgo(1) }, { type: 'expense', amount: 1, description: 'b', category: 'Other', date: daysAgo(1) }] });
    await B.setRowCap(x.uid, 2);
    r = await send({ key: x.key, text: 'coffee 5' });
    await B.setRowCap(x.uid, 0);
    ok(r.json.reason === 'row_limit' && r.json.show === 'Not logged\nYour limit of 50,000 transactions is reached.' && (await B.rows(x.uid)).length === 2,
       tag('over the row cap (013): "Your limit of 50,000 transactions is reached." and nothing written'), JSON.stringify(r.json));
  }

  // ── 8. every refusal: nothing written ──
  {
    for (const lang of ['en', 'zh']) {
      const u = await user({ lang, accounts: [{ name: 'DBS Checking', currency: 'SGD' }, { name: 'Maybank', currency: 'MYR' }, { name: 'KenTrade', currency: 'MYR', type: 'Investment' }] });
      await B.addTxn(u.uid, { type: 'expense', amount: 46, description: 'Dinner', category: 'Food & Drink', date: daysAgo(10), owed_by: 'Alex', account: 'DBS Checking' });
      await B.addTxn(u.uid, { type: 'expense', amount: 30, description: 'Taxi', category: 'Transport', date: daysAgo(9), owed_by: 'Alex', account: 'Maybank', currency: 'MYR' });
      const n0 = (await B.rows(u.uid)).length;
      const W = {
        en: [['coffee', 'no_amount', 'Not logged\nNo amount in "coffee".\nTry: coffee 5.80', ['Try again', 'Done']],
             ['lunch 12 15', 'ambiguous', 'Not logged\nTwo amounts: 12 and 15.\nSay just one.', ['Try again', 'Done']],
             ['x'.repeat(205) + ' 5', 'too_long', 'Not logged\nToo long.\nTry: coffee 5.80', ['Try again', 'Done']],
             ['USD 40 hotel', 'no_currency', 'Not logged\nNo USD account in PFMT.', ['Done']],
             ['拉面1000日元', 'no_currency', 'Not logged\nNo JPY account in PFMT.', ['Done']],
             ['ramen 1000 yen', 'no_currency', 'Not logged\nNo JPY account in PFMT.', ['Done']],
             ['五块八五六', 'ambiguous', 'Not logged\nTwo amounts: 5.85 and 6.\nSay just one.', ['Try again', 'Done']],
             ['lunch RM25 dbs', 'hint_other_currency', 'Not logged\nNo MYR account matches that.', ['Done']],
             ['lunch RM25 dbs checking', 'hint_other_currency', 'Not logged\nDBS Checking is in SGD, not MYR.', ['Done']],
             ['kentrade 5000', 'top_up', 'Not logged\nLooks like a transfer to KenTrade.\nAdd it in PFMT.', ['Done']],
             ['got 500 from kentrade', 'withdrawal', 'Not logged\nLooks like a transfer from KenTrade.\nAdd it in PFMT.', ['Done']],
             ['got 30 from alex', 'which_currency', 'Not logged\nAlex owes you in S$ and RM.\nSay S$ or RM first.', ['Try again', 'Done']]],
        zh: [['coffee', 'no_amount', '未记账\n「coffee」没有金额\n试试：coffee 5.80', ['再试一次', '完成']],
             ['lunch 12 15', 'ambiguous', '未记账\n有两个金额：12 和 15。\n请只说一个。', ['再试一次', '完成']],
             ['x'.repeat(205) + ' 5', 'too_long', '未记账\n太长了。\n试试：coffee 5.80', ['再试一次', '完成']],
             ['USD 40 hotel', 'no_currency', '未记账\nPFMT 里没有 USD 账户。', ['完成']],
             ['港币200 lunch', 'no_currency', '未记账\nPFMT 里没有 HKD 账户。', ['完成']],
             ['十块一杯', 'ambiguous', '未记账\n有两个金额：10 和 1。\n请只说一个。', ['再试一次', '完成']],
             ['lunch RM25 dbs', 'hint_other_currency', '未记账\n没有符合的 MYR 账户。', ['完成']],
             ['lunch RM25 dbs checking', 'hint_other_currency', '未记账\nDBS Checking 是 SGD 账户，不是 MYR。', ['完成']],
             ['kentrade 5000', 'top_up', '未记账\n像是转入 KenTrade 的转账。\n请在 PFMT 中添加。', ['完成']],
             ['got 500 from kentrade', 'withdrawal', '未记账\n像是从 KenTrade 转出。\n请在 PFMT 中添加。', ['完成']],
             ['got 30 from alex', 'which_currency', '未记账\nAlex 欠你 S$ 和 RM 两种货币。\n请在金额前说 S$ 或 RM。', ['再试一次', '完成']]],
      }[lang];
      for (const [said, reason, show, menu] of W) {
        await B.setCounters(hashOf(u.key), 0, 0);   // more refusals than the 10-a-minute limit allows one key
        const r = await send({ key: u.key, text: said });
        shape(r, tag(`${lang} ${reason}`));
        ok(r.json.status === 'refused' && r.json.ok === false && r.json.reason === reason && r.json.show === show && same(r.json.menu, menu),
           tag(`${lang}: "${said.slice(0, 24)}" → ${reason}, word for word`), JSON.stringify(r.json));
      }
      ok((await B.rows(u.uid)).length === n0, tag(`${lang}: no refusal wrote anything`));
      const e = await user({ lang, accounts: [] });
      const r = await send({ key: e.key, text: 'lunch 12' });
      ok(r.json.reason === 'no_accounts' && r.json.show === (lang === 'zh' ? '未记账\n请先在 PFMT 添加账户。' : 'Not logged\nAdd an account in PFMT first.'), tag(`${lang}: no_accounts`), JSON.stringify(r.json));
    }
    const c = await user({ accounts: [{ name: 'DBS', currency: 'SGD' }, { name: 'Maybank', currency: 'MYR' }] });
    await B.addTxn(c.uid, { type: 'expense', amount: 100, description: 'Client lunch', category: 'Claims', date: daysAgo(10) });
    await B.addTxn(c.uid, { type: 'expense', amount: 60, description: 'Taxi', category: 'Claims', date: daysAgo(9), account: 'Maybank', currency: 'MYR' });
    const r = await send({ key: c.key, text: 'got 60 reimbursement' });
    ok(r.json.reason === 'which_currency' && r.json.show === 'Not logged\nYour open claims are in S$ and RM.\nSay S$ or RM first.', tag('which_currency for claims'), JSON.stringify(r.json));
  }

  // ── 8b. cr-1 SHOULD-1 (design §10.1): no account name on a part of it; names only as said; no item text ──
  {
    for (const lang of ['en', 'zh']) {
      const L = pair => lang === 'zh' ? pair[1] : pair[0];
      const u = await user({ lang, accounts: [{ name: 'DBS', currency: 'SGD' }, { name: 'Secret Swiss Acct', currency: 'USD' }, { name: 'Maybank', currency: 'MYR' }] });
      let r = await send({ key: u.key, text: 'x S$1 w' });
      ok(r.json.reason === 'hint_other_currency' && r.json.show === L(['Not logged\nNo SGD account matches that.', '未记账\n没有符合的 SGD 账户。']) && !/Secret|Swiss|USD/.test(r.json.show),
         tag(`${lang}: "x S$1 w" with "Secret Swiss Acct" in USD: no account named, no other currency (one letter used to reveal it)`), JSON.stringify(r.json));
      r = await send({ key: u.key, text: 'x S$1 secret swiss acct' });
      ok(r.json.show === L(['Not logged\nSecret Swiss Acct is in USD, not SGD.', '未记账\nSecret Swiss Acct 是 USD 账户，不是 SGD。']), tag(`${lang}: its whole name said: it is named`), JSON.stringify(r.json));
      const D1 = crypto.randomUUID();
      await B.addTxn(u.uid, { id: D1, type: 'expense', amount: 46, description: 'Dinner at Lau Pa Sat', category: 'Food & Drink', date: daysAgo(10), owed_by: 'Alex Tan', account: 'DBS' });
      await B.addTxn(u.uid, { type: 'expense', amount: 30, description: 'Grab home', category: 'Transport', date: daysAgo(9), owed_by: 'Mei Lin', account: 'DBS' });
      await B.addTxn(u.uid, { type: 'expense', amount: 25, description: 'Grab back', category: 'Transport', date: daysAgo(9), owed_by: 'Mei Lin', account: 'Maybank', currency: 'MYR' });
      await B.setCounters(hashOf(u.key), 0, 0);
      r = await send({ key: u.key, text: 'got 1 from alex' });
      const stored = (await B.rows(u.uid)).find(x => x.id === r.json.id);
      ok(r.json.status === 'logged' && r.json.show === `${L(['Logged', '已记账'])} +S$1.00\n${L(['Alex paid back', 'Alex 还款'])}\nFood & Drink · ${L(['part paid back', '部分还款'])}` && !/Tan|Dinner|Lau/.test(r.json.show),
         tag(`${lang}: "got 1 from alex" (Alex Tan owes for "Dinner at Lau Pa Sat"): "Alex paid back", never "Tan" or the item`), JSON.stringify(r.json));
      ok(stored && stored.type === 'payback' && stored.settles === D1 && stored.description === 'Alex Tan paid back: Dinner at Lau Pa Sat', tag(`${lang}: the row itself is as Telegram would store it`), JSON.stringify(stored));
      const again = await send({ key: u.key, text: 'got 1 from alex' });
      ok(again.json.ask === 'repeat' && again.json.show.startsWith(L(['Log again?\nAlex paid back +S$1.00 was logged at', '再记一笔？\nAlex 还款 +S$1.00 已在'])) && !/Tan|Dinner/.test(again.json.show),
         tag(`${lang}: the repeat question: "Alex paid back +S$1.00 was logged at …", no item`), JSON.stringify(again.json));
      const un = await send({ key: u.key, action: 'undo', id: r.json.id });
      ok(un.json.status === 'undone' && un.json.show === L(['Undone\nPayback +S$1.00 is removed.', '已撤销\n还款 +S$1.00 已删除。']) && !/Dinner|Tan|undefined/.test(un.json.show),
         tag(`${lang}: undo of that payback: "Payback +S$1.00 is removed.", no item`), JSON.stringify(un.json));
      r = await send({ key: u.key, text: 'got 500 from alex' });
      ok(r.json.show.endsWith(L(['more than Alex owes', '超过 Alex 欠你的'])) && !/Tan/.test(r.json.show), tag(`${lang}: "more than Alex owes", the name as said`), JSON.stringify(r.json));
      await B.setCounters(hashOf(u.key), 0, 0);
      r = await send({ key: u.key, text: 'got 25 from mei' });   // RM25 open: near that debt, not the S$30 one
      ok(r.json.reason === 'which_currency' && r.json.show.startsWith(L(['Not logged\nMei owes you in S$ and RM.', '未记账\nMei 欠你 S$ 和 RM 两种货币。'])) && !/Lin/.test(r.json.show),
         tag(`${lang}: which_currency: "Mei owes you in S$ and RM", never "Mei Lin"`), JSON.stringify(r.json));
    }
  }

  // ── 9. faults are "not saved", never a crash; reads ──
  {
    const u = await user();
    // cr-1 NIT 5: once the book call is sent, a lost answer may hide a saved row, so the card never says "Not logged".
    B.fail((url) => url.includes('rpc/pfmt_watch_book') ? new Response('{"message":"boom"}', { status: 500 }) : null);
    let r = await send({ key: u.key, text: 'coffee 5' });
    B.fail(null);
    ok(r.json.status === 'error' && r.json.ok === false && r.json.reason === 'maybe_saved' && r.json.show === 'May not have saved\nCheck PFMT before you try again.' && same(r.json.menu, ['Done']),
       tag('the book call fails with a 5xx: "May not have saved / Check PFMT before you try again." (Done only), never "Not logged"'), JSON.stringify(r.json));
    shape(r, tag('may not have saved'));
    {
      const n0 = (await B.rows(u.uid)).length, real = globalThis.fetch;
      globalThis.fetch = async (url, init) => { const res = await real(url, init); if (String(url).includes('rpc/pfmt_watch_book')) throw new TypeError('connection reset'); return res; };
      try { r = await send({ key: u.key, text: 'tea 3' }); } finally { globalThis.fetch = real; }
      ok((await B.rows(u.uid)).length === n0 + 1 && r.json.reason === 'maybe_saved' && !/Not logged/.test(r.json.show),
         tag('the row is saved and the answer lost on the way back: the card says it may not have saved, not "Not logged"'), JSON.stringify(r.json));
    }
    B.fail((url) => url.includes('rpc/pfmt_watch_book') ? new Response('{"message":"bad"}', { status: 400 }) : null);
    r = await send({ key: u.key, text: 'coffee 5' });
    B.fail(null);
    ok(r.json.status === 'error' && r.json.reason === 'not_saved' && r.json.show === 'Not logged\nPFMT couldn\'t save it. Try again.' && same(r.json.menu, ['Try again', 'Done']),
       tag('the database refuses the book call (a 4xx: nothing written): "PFMT couldn\'t save it. Try again." (Try again · Done)'), JSON.stringify(r.json));
    const z = await user({ lang: 'zh' });
    B.fail((url) => url.includes('rpc/pfmt_watch_book') ? new Response('{}', { status: 504 }) : null);
    r = await send({ key: z.key, text: 'coffee 5' });
    B.fail(null);
    ok(r.json.reason === 'maybe_saved' && r.json.show === '可能没有保存\n请先在 PFMT 中查看，再重试。' && same(r.json.menu, ['完成']), tag('中文: 可能没有保存 / 请先在 PFMT 中查看，再重试。 (完成)'), JSON.stringify(r.json));
    B.fail((url) => url.includes('rpc/pfmt_watch_begin') ? new Response('{}', { status: 503 }) : null);
    r = await send({ key: u.key, text: 'coffee 5' });
    B.fail(null);
    ok(r.json.reason === 'not_saved' && r.json.lang === 'both' && same(r.json.menu, ['Try again / 再试一次', 'Done / 完成']), tag('begin fails before the language is known: not saved, in both languages'), JSON.stringify(r.json));
    B.fail((url) => url.includes('/rest/v1/transactions') ? new Response('{}', { status: 500 }) : null);
    r = await send({ key: u.key, text: 'coffee 5' });
    B.fail(null);
    ok(r.json.reason === 'not_saved' && r.json.lang === 'en', tag('a read fails: not saved, in the key\'s language'), JSON.stringify(r.json));
    ok(B.unfiltered.length === 0, tag('every read of accounts and transactions is filtered by user_id'), B.unfiltered.join(' | '));
    const tables = new Set(B.reads.map(x => x.match(/\/rest\/v1\/([a-z_]+)/)[1]));
    ok([...tables].every(t => t === 'accounts' || t === 'transactions') && !B.reads.some(x => /starting_balance|budgets|goals|notes|bills/.test(x)),
       tag('the function reads only accounts and transactions: no balance, budget, goal, note or bill'), [...tables].join());
  }
}

// ── run on each backend ──
B = memoryBackend();
await scenarios().catch(e => ok(false, '[stand-in] the scenarios ran to the end', e.stack));
let pg = null;
if (fs.existsSync(PGLITE_DIR + '/dist/index.js')) {
  try { pg = await pgBackend(); } catch (e) { ok(false, 'PGlite with migration 021 could be built', e.stack); }
  if (pg) { B = pg; await scenarios().catch(e => ok(false, '[PGlite] the scenarios ran to the end', e.stack)); await pg.close(); }
} else if (process.env.CI) {
  console.log('  NOTE  CI has no PGlite: the migration-021 half did not run here (it runs on the team Mac).');
} else {
  ok(false, 'PGlite is on this Mac, so the scenarios also run on migration 021', `not found at ${PGLITE_DIR}; set PGLITE=<dir>`);
}

// ── cards.js on its own: an undone row 021 sends without its description (a payback, 021 e4fc4f5a) ──
{
  const { undoCard } = await import('../supabase/functions/pfmt-watch-add/cards.js');
  const en = undoCard({ status: 'undone', type: 'payback', amount: '40', currency: 'SGD' }, 'en'), zh = undoCard({ status: 'undone', type: 'payback', amount: 40, currency: 'MYR' }, 'zh');
  ok(en.show === 'Undone\nPayback +S$40.00 is removed.' && zh.show === '已撤销\n还款 +RM40.00 已删除。' && same(en.menu, ['Done']),
     'an undone payback (021 sends no description): "Undone / Payback +S$40.00 is removed." (已撤销 / 还款 +RM40.00 已删除。)', JSON.stringify([en.show, zh.show]));
  ok(undoCard({ status: 'undone', type: 'expense', amount: 2, currency: 'SGD' }, 'en').show === 'Undone\nS$2.00 is removed.', 'any other row without a description: no stray space, no "undefined"');
  ok(undoCard({ status: 'undone', type: 'expense', amount: 5.8, currency: 'SGD', description: 'Coffee' }, 'en').show === 'Undone\nCoffee S$5.80 is removed.', 'with its description, as before');
}

// ── the log: codes only ──
const bad = logged.filter(l => !/^pfmt-watch-add: [a-z0-9_]+$/.test(l));
ok(logged.length > 0 && bad.length === 0, `the function logged ${logged.length} lines, each only "pfmt-watch-add: <code>" (no key, words, name or amount)`, bad.slice(0, 5).join(' | '));

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} — ${pass} checks passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
