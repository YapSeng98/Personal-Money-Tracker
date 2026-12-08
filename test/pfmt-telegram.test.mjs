#!/usr/bin/env node
/*
 * Quick add from Telegram (supabase/functions/pfmt-telegram), under a stubbed
 * Deno and a stubbed Supabase and Telegram.
 *
 *   • reading a message: the amount, the description, money in or out, an
 *     account hint, and messages with no amount;
 *   • choosing the account (the hint, else what was used before, else the
 *     usual one) and the category (what was used before for the same thing);
 *   • the webhook: refused without Telegram's secret; a chat linked to no
 *     account, or to two, adds nothing; a message is logged in the right
 *     account and currency with today's date and is replied to; undo takes
 *     the last one back; setup registers the webhook only for a signed-in user.
 *   • money in (S-02, Finance's rule): a payback only when the book shows the
 *     person owes about that much (≤ 1.25×); a claim paid back always goes in
 *     Claims; anything else is income; no existing row is ever changed.
 */
import { parseQuickAdd, chooseAccount, pickAccount, chooseCategory, topUpInto, withdrawalFrom, owedItems, findOwed, sameSecret, webhookSecret } from '../supabase/functions/pfmt-telegram/parse.js';
import { pfmtBudgetSpent } from '../supabase/functions/_shared/shared-money-rules.js';
import fs from 'node:fs';

let pass = 0, fail = 0;
const ok = (c, name, detail) => { if (c) { pass++; return; } fail++; console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); };
console.log('\npfmt-telegram, running under a stubbed Deno\n');

// ── reading a message ──
const P = t => parseQuickAdd(t);
const same = (got, want) => JSON.stringify(got) === JSON.stringify(want);
ok(same(P('lunch 12.50'), { type: 'expense', amount: 12.5, description: 'lunch', hint: '' }), 'lunch 12.50', JSON.stringify(P('lunch 12.50')));
ok(same(P('grab 18.40 maybank'), { type: 'expense', amount: 18.4, description: 'grab', hint: 'maybank' }), 'an account after the amount is a hint');
ok(same(P('12.50 kopi and toast'), { type: 'expense', amount: 12.5, description: 'kopi and toast', hint: '' }), 'the amount may come first');
ok(same(P('+4000 salary dbs'), { type: 'income', amount: 4000, description: 'salary dbs', hint: '' }), 'a + makes it money in');
ok(same(P('got 46 from alex'), { type: 'income', amount: 46, description: 'from alex', hint: '', person: 'alex' }),
   '"got … from <name>" is money in that names who from (the function decides if it is a payback)', JSON.stringify(P('got 46 from alex')));
ok(P('received RM46 from Mei Ling to maybank').person === 'Mei Ling' && P('received RM46 from Mei Ling to maybank').hint === 'maybank' &&
   P('received RM46 from Mei Ling to maybank').currency === 'MYR', 'the name follows "from", an account may follow "to"');
ok(P('got 46').type === 'income' && P('received 3000 salary').type === 'income' && P('income 500 bonus').type === 'income',
   '"got" with nobody named, and "income", stay money in');
// Finance's rule (S-02): which words make what.
ok(same(P('received 4000 salary from company'), { type: 'income', amount: 4000, description: 'salary from company', hint: '' }),
   'a pay word (salary, bonus, …) is income, even "from company"', JSON.stringify(P('received 4000 salary from company')));
ok(['got 500 bonus from work', 'got 80 interest from dbs', 'received 3000 pay from employer', 'got 200 allowance from office']
     .every(m => P(m).type === 'income' && !('person' in P(m)) && !('claim' in P(m))), 'every pay word keeps it plain income');
ok(!('person' in P('+46 from bob')) && !('person' in P('income 46 from bob')) && P('+46 from bob').type === 'income',
   'a leading + or "income" is income, never a payback');
ok(P('got 3500 from employer').person === 'employer' && P('got 46 from the company into dbs').person === 'company' &&
   P('got 46 from the company into dbs').hint === 'dbs', '"the", "my", "our" are not part of the name; "into" names the account');
ok(same(P('got 120 reimbursement'), { type: 'income', amount: 120, description: 'reimbursement', hint: '', claim: true }) &&
   P('received 45 claim').claim === true && P('got 30 reimbursed for parking').claim === true,
   '"reimbursement", "reimbursed" or "claim" in money in marks a claim paid back', JSON.stringify(P('got 120 reimbursement')));
ok(same(P('taxi claim 18.40'), { type: 'expense', amount: 18.4, description: 'taxi claim', hint: '', claim: true }),
   '"taxi claim 18.40" is spending to claim back', JSON.stringify(P('taxi claim 18.40')));
ok(!('claim' in P('pay rent 1800')) && P('pay rent 1800').type === 'expense' && !('claim' in P('+120 reimbursement')),
   'pay words only matter in money in; a leading + is plain income even with "reimbursement"');
ok(same(P('got 46 from alex pay back'), { type: 'income', amount: 46, description: 'from alex', hint: '', person: 'alex' }) &&
   P('got 46 from alex paid back into dbs').person === 'alex' && P('got 46 from alex paid back into dbs').hint === 'dbs',
   '"pay back" is not a pay word, and is not part of the name', JSON.stringify(P('got 46 from alex pay back')));
ok(P('claim taxi 18.40').claim === true && P('taxi 18.40 to claim').claim === true && same(P('taxi 18.40 claim'), { type: 'expense', amount: 18.4, description: 'taxi', hint: '', claim: true }),
   'a claim word first, last, or after "to" marks spending to claim (and is not taken as an account)', JSON.stringify(P('taxi 18.40 claim')));
ok(!('claim' in P('insurance claim excess 500')), 'a claim word in the middle ("insurance claim excess 500") is just a description');
// S-06 (Finance): a pay word with just an amount is money in; with more words, as typed.
for (const m of ['salary 4000', '4000 salary', 'bonus 2000 dbs', 'interest 3.50', 'wages 2000', 'allowance 200', 'commission 500',
                 'dbs dividend 120', 'payroll 3800', 'dividends 50', '+250 maid salary', 'income 750 maid salary'])
  ok(P(m).type === 'income', `S-06: "${m}" is money in`, JSON.stringify(P(m)));
ok(P('bonus 2000 dbs').hint === 'dbs' && P('bonus 2000 dbs').description === 'bonus', 'S-06: an account after the amount is still a hint');
// Finance: a cost word means a cost of the dividend or payroll; bare "pay" is you paying.
for (const m of ['dividend tax 30', 'payroll fee 25', 'payroll software 30', 'dividends charges 5', 'dividend withholding taxes 12', 'payroll subscription 40', 'pay 50'])
  ok(P(m).type === 'expense', `S-06: "${m}" stays spending`, JSON.stringify(P(m)));
for (const m of ['dbs dividend 120', '+30 dividend tax', 'got 30 dividend tax refund', '+50 pay', 'got 50 pay', 'dividend 50 tax-free', 'tax free dividend 50'])
  ok(P(m).type === 'income', `S-06: "${m}" is money in`, JSON.stringify(P(m)));
for (const m of ['-4000 salary', '-50 bonus', 'salary -4000', '-120 dbs dividend', '-3800 payroll'])
  ok(P(m).type === 'expense', `S-06: a typed minus is money out: "${m}" stays spending`, JSON.stringify(P(m)));
for (const m of ['maid salary 750', 'helper wages 600', 'pay rent 1500', 'card interest 25', 'agent commission 300', 'kids allowance 50',
                 'pay back 46', 'pay back alex 20'])
  ok(P(m).type === 'expense', `S-06: "${m}" stays spending`, JSON.stringify(P(m)));
ok(P('+50 S$').currency === 'SGD' && P('+50 S$').amount === 50 && P('lunch 12 S$').currency === 'SGD', 'S$ may follow the amount');
ok(P('rent 1,234.50').amount === 1234.5 && P('rent 1,234.50').description === 'rent', 'thousands separators');
ok(P('S$8 coffee').amount === 8 && P('S$8 coffee').description === 'coffee', 'a currency sign before the amount');
ok(P('taxi 18 to the airport via card').hint === 'the airport via card', 'words after the amount go to the hint');
ok(P('hello') === null && P('') === null && P('lunch 0') === null && P('x'.repeat(300) + ' 5') === null, 'no amount, a zero, or a very long message is not logged');
ok(P('lunch 12.505') === null || P('lunch 12.505').amount !== 12.505, 'three decimals are not taken as cents');

// ── the currency typed, and which number is the amount (S-01) ──
ok(P('RM25 nasi lemak').currency === 'MYR' && P('RM25 nasi lemak').amount === 25 && P('RM25 nasi lemak').description === 'nasi lemak', 'RM25 is ringgit');
ok(P('USD 40 hotel').currency === 'USD' && P('USD 40 hotel').amount === 40, 'USD 40 is US dollars');
ok(P('lunch 25 usd').currency === 'USD' && P('lunch 25rm').currency === 'MYR' && P('taxi A$30').currency === 'AUD' && P('fee 12 USDT').currency === 'USDT',
   'a code after the amount, A$ and USDT');
ok(P('S$8 coffee').currency === 'SGD' && !('currency' in P('$8 coffee')) && !('currency' in P('lunch 12.50')), 'S$ is SGD; a bare $ or no mark leaves the account to decide');
ok(P('2 coffees 9.80').amount === 9.8 && P('2 coffees 9.80').description === '2 coffees', '"2 coffees 9.80" is S$9.80, not 2', JSON.stringify(P('2 coffees 9.80')));
ok(P('grab to terminal 3 18.40').amount === 18.4 && P('grab to terminal 3 18.40').description === 'grab to terminal 3', '"grab to terminal 3 18.40" is 18.40', JSON.stringify(P('grab to terminal 3 18.40')));
ok(same(P('lunch 12 15'), { ambiguous: [12, 15] }) && same(P('lunch 12.50 13.20'), { ambiguous: [12.5, 13.2] }), 'two equally likely amounts are not guessed between');
ok(P('7-11 3.50').amount === 3.5 && P('lunch at 12:30 8.50').amount === 8.5 && P('farm 25').amount === 25, 'numbers inside words and times are not amounts');

// ── choosing the account and category ──
const ACC = [{ name: 'DBS Checking', currency: 'SGD' }, { name: 'Maybank', currency: 'MYR' }, { name: 'UOB Card', currency: 'SGD' }, { name: 'Old', currency: 'SGD', is_active: false }];
const RECENT = [
  { description: 'Grab', category: 'Transport', account: 'UOB Card', type: 'expense' },
  { description: 'grab', category: 'Transport', account: 'UOB Card', type: 'expense' },
  { description: 'Lunch', category: 'Food & Drink', account: 'DBS Checking', type: 'expense' },
  { description: 'Lunch', category: 'Food & Drink', account: 'DBS Checking', type: 'expense' },
  { description: 'Lunch', category: 'Other', account: 'Maybank', type: 'expense' },
  { description: 'Kopi', category: 'Food & Drink', account: 'DBS Checking', type: 'expense' }];
ok(chooseAccount(ACC, RECENT, P('grab 18.40 maybank')).name === 'Maybank', 'the hint picks the account');
ok(chooseAccount(ACC, RECENT, P('grab 18.40 card')).name === 'UOB Card', 'a word of the account name is enough');
ok(chooseAccount(ACC, RECENT, P('grab 18.40')).name === 'UOB Card', 'without a hint, the account used before for the same thing');
ok(chooseAccount(ACC, RECENT, P('books 30')).name === 'DBS Checking', 'otherwise the account used most');
ok(chooseAccount(ACC, RECENT, P('books 30 old')).name !== 'Old', 'a closed account is never used');
ok(chooseAccount([], RECENT, P('books 30')) === null, 'no accounts, no account');
ok(pickAccount(ACC, RECENT, P('RM25 nasi lemak')).account.name === 'Maybank', 'a typed currency picks an account in it');
ok(pickAccount(ACC, RECENT, P('USD 40 hotel')).problem === 'no-currency', 'no account in that currency: none is picked');
ok(pickAccount(ACC, RECENT, P('lunch RM25 dbs')).problem === 'hint-other-currency' && pickAccount(ACC, RECENT, P('lunch RM25 dbs')).named.name === 'DBS Checking',
   'an account named in another currency is not used');
ok(chooseCategory(RECENT, P('lunch 9')) === 'Food & Drink' && chooseCategory(RECENT, P('Grab 9')) === 'Transport' && chooseCategory(RECENT, P('books 9')) === 'Other',
   'the category used most before for the same thing, else Other');

// ── money owed: the copy here against the app's own owedItems (S-02) ──
{
  const HTML = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const extract = name => {
    const m = HTML.match(new RegExp(`\\n(?:function ${name}\\s*\\(|const ${name}\\s*=)`));
    if (!m) throw new Error('could not find ' + name + ' in index.html');
    const start = m.index + 1, line = HTML.slice(start, HTML.indexOf('\n', start));
    if (line.startsWith('const ') && /;\s*$/.test(line)) return line;
    let depth = 0;
    for (let i = HTML.indexOf('{', start); i < HTML.length; i++) {
      if (HTML[i] === '{') depth++; else if (HTML[i] === '}' && --depth === 0) return HTML.slice(start, i + 1);
    }
  };
  const appOwed = new Function(extract('PFMT_CLAIMS_CATEGORY') + '\n' + extract('owedItems') + '; return owedItems;')();
  let seed = 20261207;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  let differ = 0, books = 0, items = 0, serverDiffer = 0;
  // What the function reads (index.ts openOwed): owed expenses, Claims and
  // paybacks, then the expenses those paybacks point at, owed or not.
  const serverRows = T => {
    const rows = T.filter(t => t.owedBy || t.category === 'Claims' || t.type === 'payback');
    const have = new Set(rows.map(t => t.id));
    const need = new Set(rows.filter(t => t.type === 'payback' && t.settles && /^[0-9a-f-]{36}$/i.test(t.settles)).map(t => t.settles));
    return rows.concat(T.filter(t => need.has(t.id) && !have.has(t.id)));
  };
  for (let b = 0; b < 300; b++) {
    const T = [];
    for (let i = 0; i < 25; i++) {
      const type = pick(['expense', 'expense', 'expense', 'payback', 'income']);
      const exp = T.filter(t => t.type === 'expense');
      T.push({ id: '00000000-0000-4000-8000-' + String(b * 100 + i).padStart(12, '0'), type, amount: Math.round(rnd() * 20000) / 100 + 0.01, description: 'Row ' + i,
               category: pick(['Food & Drink', 'Claims', 'Travel', 'Claims']), currency: pick(['SGD', 'SGD', 'MYR', undefined]),
               date: '2026-' + String(1 + Math.floor(rnd() * 12)).padStart(2, '0') + '-' + String(1 + Math.floor(rnd() * 28)).padStart(2, '0'),
               owedBy: type === 'expense' && rnd() < 0.5 ? pick(['Alex', 'Mei', 'Company claim']) : '',
               settles: type === 'payback' && exp.length && rnd() < 0.6 ? pick(exp).id : (rnd() < 0.05 ? '99999999-0000-4000-8000-000000000000' : ''),
               transferGroup: rnd() < 0.08 ? 'tg' + i : '' });
    }
    const a = appOwed(T, '2026-12-07', 'SGD'), c = owedItems(T, '2026-12-07', 'SGD');
    books++; items += a.length;
    if (JSON.stringify(a) !== JSON.stringify(c)) differ++;
    if (JSON.stringify(a) !== JSON.stringify(owedItems(serverRows(T), '2026-12-07', 'SGD'))) serverDiffer++;
  }
  ok(differ === 0 && items > 300, `the Telegram copy of owedItems matches the app's on ${books} random books (${items} owed items)`, `${differ} books differ`);
  ok(serverDiffer === 0, 'and on only the rows the function reads, it still lists exactly what the app lists', `${serverDiffer} books differ`);
  const I = owedItems([
    { id: 'e1', type: 'expense', amount: 46, description: 'Dinner (Alex)', category: 'Food & Drink', currency: 'SGD', date: '2026-11-20', owedBy: 'Alex Tan' },
    { id: 'e2', type: 'expense', amount: 30, description: 'Taxi', category: 'Transport', currency: 'MYR', date: '2026-11-25', owedBy: 'Alex Tan' },
    { id: 'e3', type: 'expense', amount: 120, description: 'Client lunch', category: 'Claims', currency: 'SGD', date: '2026-11-02', owedBy: '' }], '2026-12-07', 'SGD');
  ok(findOwed(I, 'alex', 'SGD').map(x => x.txn.id).join() === 'e1' && findOwed(I, 'Alex', '').map(x => x.txn.id).join() === 'e2,e1' &&
     findOwed(I, 'company', '').map(x => x.txn.id).join() === 'e3' && findOwed(I, 'bob', '').length === 0,
     'a name finds its open items, newest first, in the currency typed; "company" finds the open claims');
}

// ── the webhook ──
let handler = null;
// No PFMT_CRON_SECRET: the live project has none, and quick add must not need it.
const ENV = { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'svc', TELEGRAM_BOT_TOKEN: 'bot' };
globalThis.Deno = { env: { get: k => ENV[k] }, serve: h => { handler = h; } };
const sent = [], inserted = [], deleted = [], hooks = [];
let PREFS = [{ user_id: 'u1', currency: 'SGD' }];
let ACCOUNTS = ACC;
const accountsAsked = [];
const ADDED = [];
const owedAsked = [], idsAsked = [], rewrites = [];
let OWED = [], EXTRA = [], RECENT_ROWS = null;
const recentAsked = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), J = (b, s = 200) => new Response(JSON.stringify(b), { status: s });
  if (u.includes('/sendMessage')) { sent.push(JSON.parse(init.body)); return J({ ok: true }); }
  if (u.includes('/setWebhook')) { hooks.push(JSON.parse(init.body)); return J({ ok: true }); }
  if (u.includes('/auth/v1/user')) return init.headers.Authorization === 'Bearer good-jwt' ? J({ id: 'u1' })
                                     : init.headers.Authorization === 'Bearer other-jwt' ? J({ id: 'u2' }) : J({}, 401);
  if (u.includes('/rest/v1/preferences')) return J(u.includes('telegram_chat_id=eq.555') ? PREFS : []);
  if (u.includes('/rest/v1/accounts')) { accountsAsked.push(u); return J(ACCOUNTS); }
  if (u.includes('/rest/v1/transactions')) {
    if (init.method === 'POST') {
      const row = JSON.parse(init.body);
      if (Array.isArray(row) || /on_conflict|resolution=merge/.test(u + JSON.stringify(init.headers || {}))) rewrites.push(u);
      inserted.push(row); ADDED.unshift(row); return new Response(null, { status: 201 });
    }
    if (init.method === 'PATCH' || init.method === 'PUT') { rewrites.push(u); return new Response(null, { status: 204 }); }
    if (init.method === 'DELETE') { deleted.push(u); return new Response(null, { status: 204 }); }
    if (u.includes('notes=eq.')) return J(ADDED.slice(0, 1));
    if (u.includes('or=(owed_by')) { owedAsked.push(u); return J(new URL(u).searchParams.get('offset') === '0' ? OWED : []); }
    if (u.includes('id=in.(')) {
      idsAsked.push(u);
      const ids = u.match(/id=in\.\(([^)]*)\)/)[1].split(',');
      return J([...OWED, ...EXTRA].filter(t => ids.includes(t.id)));
    }
    recentAsked.push(u);
    return J(RECENT_ROWS || RECENT);
  }
  throw new Error('unstubbed fetch: ' + u);
};
await import('../supabase/functions/pfmt-telegram/index.ts');
const secret = await webhookSecret('svc');
ok(secret.length === 48 && secret !== await webhookSecret('other'), 'the webhook secret comes from the service key');
const tg = (text, chat = 555, s = secret) => handler(new Request('https://fn/pfmt-telegram', {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': s },
  body: JSON.stringify({ update_id: 1, message: { chat: { id: chat }, text } }) }));

let r = await tg('lunch 12.50', 555, 'wrong');
ok(r.status === 403 && !inserted.length && !sent.length, 'an update without Telegram\'s secret is refused');
r = await tg('lunch 12.50', 999);
ok(r.status === 200 && !inserted.length && /isn't linked/.test(sent[0].text) && /999/.test(sent[0].text), 'a chat linked to no account adds nothing and says which chat id to enter');
PREFS = [{ user_id: 'u1' }, { user_id: 'u2' }]; sent.length = 0;
await tg('lunch 12.50');
ok(!inserted.length && /more than one/.test(sent[0].text), 'a chat linked to two accounts adds nothing');
PREFS = [{ user_id: 'u1', currency: 'SGD' }]; sent.length = 0;
const realNow = Date.now; Date.now = () => Date.parse('2026-11-27T18:30:00Z');   // 2:30am on the 28th in Singapore
r = await tg('lunch 12.50');
const row = inserted[0];
ok(row && row.user_id === 'u1' && row.type === 'expense' && row.amount === 12.5 && row.description === 'lunch' && row.category === 'Food & Drink'
   && row.account === 'DBS Checking' && row.currency === 'SGD' && row.date === '2026-11-28' && row.notes === 'Added from Telegram' && /^[0-9a-f-]{36}$/.test(row.id),
   'a message is logged in the usual account and category, dated today in Singapore', JSON.stringify(row));
ok(/Logged <b>lunch<\/b> −S\$12\.50/.test(sent[0].text) && /undo/.test(sent[0].text), 'and the reply says what was logged and how to undo it', sent[0].text);
sent.length = 0;
await tg('grab 18.40 maybank');
ok(inserted[1].account === 'Maybank' && inserted[1].currency === 'MYR' && /−RM18\.40/.test(sent[0].text), 'a named account sets the currency');
sent.length = 0;
await tg('<b>gift</b> 20');
ok(/Logged <b>&lt;b&gt;gift&lt;\/b&gt;<\/b>/.test(sent[0].text), 'what you typed is escaped in the reply', sent[0].text);
sent.length = 0;
await tg('hello there');
ok(inserted.length === 3 && /couldn't find an amount/.test(sent[0].text), 'no amount: nothing logged, and it says how');
sent.length = 0;
await tg('undo');
ok(deleted.length === 1 && deleted[0].includes(`id=eq.${ADDED[0].id}`) && deleted[0].includes('user_id=eq.u1') && /Removed/.test(sent[0].text), 'undo removes the last one added here, for this account only');
sent.length = 0;
await tg('/help');
ok(/Quick add to PFMT/.test(sent[0].text) && inserted.length === 3, 'help explains, and logs nothing');

// ── the currency typed, and two numbers (S-01) ──
sent.length = 0;
await tg('RM25 nasi lemak');
let last = inserted[inserted.length - 1];
ok(last.amount === 25 && last.currency === 'MYR' && last.account === 'Maybank' && /−RM25\.00/.test(sent[0].text), '"RM25 nasi lemak" is RM25.00 in the ringgit account', JSON.stringify(last));
sent.length = 0; let n = inserted.length;
await tg('USD 40 hotel');
ok(inserted.length === n && sent[0].text === 'No USD account. Nothing was added.', '"USD 40 hotel" with no US dollar account adds nothing and says so', sent[0].text);
sent.length = 0;
await tg('lunch RM25 dbs');
ok(inserted.length === n && /DBS Checking is in SGD, not MYR\. Nothing was added\./.test(sent[0].text), 'ringgit into a dollar account named by hand is refused', sent[0].text);
sent.length = 0;
await tg('2 coffees 9.80');
last = inserted[inserted.length - 1];
ok(last.amount === 9.8 && last.description === '2 coffees' && last.currency === 'SGD', '"2 coffees 9.80" logs S$9.80', JSON.stringify(last));
sent.length = 0;
await tg('grab to terminal 3 18.40');
last = inserted[inserted.length - 1];
ok(last.amount === 18.4 && last.description === 'grab to terminal 3' && /−S\$18\.40/.test(sent[0].text), '"grab to terminal 3 18.40" logs S$18.40', JSON.stringify(last));
sent.length = 0; n = inserted.length;
await tg('lunch 12 15');
ok(inserted.length === n && /more than one amount \(12 and 15\)/.test(sent[0].text), 'two bare numbers: nothing logged, and it asks', sent[0].text);

// ── what you entered before: '' is not a transfer, as in the app (B-42) ──
// Newest first: a transfer leg, a row the app stored with transfer_group '',
// and another transfer leg. Counted, the legs would win (newest account, and
// two votes to one for the category).
RECENT_ROWS = [
  { description: 'Parking', category: 'Savings', account: 'DBS Checking', type: 'expense', transfer_group: 'tg-1' },
  { description: 'Parking', category: 'Car', account: 'UOB Card', type: 'expense', transfer_group: '' },
  { description: 'Parking', category: 'Savings', account: 'DBS Checking', type: 'expense', transfer_group: 'tg-2' },
  { description: 'Kopi', category: 'Drinks', account: 'UOB Card', type: 'expense', transfer_group: null }];
sent.length = 0;
await tg('parking 5');
last = inserted[inserted.length - 1];
ok(last.category === 'Car' && last.account === 'UOB Card', 'a past row stored with transfer_group \'\' counts towards the suggestion; transfer legs do not', JSON.stringify(last));
await tg('kopi 3');
last = inserted[inserted.length - 1];
ok(last.category === 'Drinks' && last.account === 'UOB Card', 'a past row with transfer_group null counts, as before', JSON.stringify(last));
ok(recentAsked.length && recentAsked.every(u => !u.includes('transfer_group=is.null') && /select=[^&]*transfer_group/.test(u) && u.includes('limit=2000')),
   'the transfer test is done after the read, not by the server\'s is.null', recentAsked[recentAsked.length - 1]);
RECENT_ROWS = null;

// ── money into your own investment account adds nothing (B-37 (4)) ──
{
  const INV = [...ACC, { name: 'KenTrade', type: 'Investment', currency: 'MYR' }, { name: 'Moomoo', type: 'Investment', currency: 'SGD' },
               { name: 'Crypto', type: 'Crypto', currency: 'USD' }, { name: 'Old Fund', type: 'Investment', currency: 'SGD', is_active: false },
               { name: 'Binance Spot', type: 'Crypto', currency: 'SGD' }, { name: 'Moomoo 2', type: 'Investment', currency: 'SGD' }];
  const T = (m, paying = 'DBS Checking', learned = 'Other') => topUpInto(P(m), INV, paying, learned);
  ok(same(T('kentrade 5000'), { into: 'KenTrade' }) && same(T('top up kentrade 5000'), { into: 'KenTrade' }) &&
     same(T('transfer to kentrade 5000 dbs'), { into: 'KenTrade' }) && same(T('moomoo deposit 2000'), { into: 'Moomoo' }) && same(T('入金 moomoo 300'), { into: 'Moomoo' }),
     'T1: nothing but your investment account and top-up words is a top-up');
  ok(same(T('top up 500', 'DBS Checking', 'Investment'), { into: '' }), 'T2: a top-up word, when past rows say Investment, is a top-up');
  ok(T('kentrade fee 12', 'DBS Checking', 'Investment') === null && T('fee 12 kentrade', 'KenTrade', 'Investment') === null &&
     T('kentrade 5000', 'KenTrade') === null && T('ezlink top up 20', 'DBS Checking', 'Transport') === null &&
     T('crypto course 300', 'DBS Checking', 'Investment') === null && T('top up 500', 'DBS Checking', 'Transport') === null &&
     T('top up kentrade for march 5000') === null && T('deposit for venue 500') === null && T('transfer to mum 500') === null &&
     T('old fund 100') === null && T('kentrades 50') === null && T('kentrade claim 50') === null && T('+5000 kentrade') === null,
     'still spending: a fee, paid from the account itself, learned Transport, a plain-word name, other words, a closed account, a claim, money in');

  ACCOUNTS = INV;
  RECENT_ROWS = [{ description: 'top up', category: 'Investment', account: 'DBS Checking', type: 'expense', transfer_group: null },
                 { description: 'kentrade fee', category: 'Investment', account: 'DBS Checking', type: 'expense', transfer_group: null },
                 { description: 'ezlink top up', category: 'Transport', account: 'DBS Checking', type: 'expense', transfer_group: null },
                 ...RECENT];
  let n0 = inserted.length;
  sent.length = 0; await tg('kentrade 5000');
  ok(inserted.length === n0 && sent[0].text === 'S$5,000.00 into <b>KenTrade</b> looks like a transfer to your own investment account, not spending. Nothing was added. Add it in PFMT as a Transfer to KenTrade.\n' +
     'If it\'s a fee, send: <code>kentrade fee 5000</code>', '"kentrade 5000" adds nothing, says it is a transfer, and how to send it as a fee', sent[0].text);
  const retype = t => (t.match(/send: <code>([^<]+)<\/code>/) || [])[1];
  // Each suggested message, sent back, must book what it says.
  const through = async (reply, check, name) => {
    const msg = retype(reply), before = inserted.length;
    if (!msg) return ok(false, name, 'no suggestion in: ' + reply);
    sent.length = 0; await tg(msg);
    const row = inserted.length === before + 1 ? inserted[inserted.length - 1] : null;
    ok(row && check(row), name, `"${msg}" → ${JSON.stringify(row)} ${sent[0] ? sent[0].text : ''}`);
    n0 = inserted.length;
  };
  await through(sent[0].text, r => r.type === 'expense' && r.amount === 5000 && r.description === 'kentrade fee', 'and "kentrade fee 5000", sent back, is booked as an expense');
  sent.length = 0; await tg('top up kentrade RM5,000');
  ok(inserted.length === n0 && /^RM5,000\.00 into <b>KenTrade<\/b>/.test(sent[0].text) && retype(sent[0].text) === 'kentrade fee RM5000',
     'a typed currency is kept on the amount, digits only ("kentrade fee RM5000")', sent[0].text);
  await through(sent[0].text, r => r.type === 'expense' && r.amount === 5000 && r.currency === 'MYR', 'and "kentrade fee RM5000" is booked as RM5,000');
  sent.length = 0; await tg('binance spot 12.50');
  ok(inserted.length === n0 && retype(sent[0].text) === 'binance spot fee 12.50', 'a two-word account name and cents', sent[0].text);
  await through(sent[0].text, r => r.type === 'expense' && r.amount === 12.5 && r.description === 'binance spot fee', 'and "binance spot fee 12.50" is booked');
  sent.length = 0; await tg('moomoo 2 300.00');
  ok(inserted.length === n0 && /into <b>Moomoo 2<\/b>/.test(sent[0].text) && retype(sent[0].text) === 'moomoo 2 fee 300.00',
     '"moomoo 2 fee 300" would be two amounts, so the suggestion keeps the cents', sent[0].text);
  await through(sent[0].text, r => r.type === 'expense' && r.amount === 300 && r.description === 'moomoo 2 fee', 'and "moomoo 2 fee 300.00" is booked as S$300');
  sent.length = 0; await tg('transfer to kentrade 5000 dbs');
  ok(inserted.length === n0 && /into <b>KenTrade<\/b> looks like a transfer/.test(sent[0].text), '"transfer to kentrade 5000 dbs" too', sent[0].text);
  sent.length = 0; await tg('top up 500');
  ok(inserted.length === n0 && sent[0].text === 'S$500.00 into an investment account looks like a transfer, not spending. Nothing was added. Add it in PFMT as a Transfer.\n' +
     'If it\'s a fee, send: <code>fee 500</code>', '"top up 500", learned as Investment, adds nothing', sent[0].text);
  await through(sent[0].text, r => r.type === 'expense' && r.amount === 500 && r.description === 'fee', 'and "fee 500", sent back, is booked as an expense');
  ok(accountsAsked.every(u => /select=[^&]*\btype\b/.test(u)), 'the account type is read, to know which are investment accounts');
  sent.length = 0; await tg('kentrade fee 12');
  ok(inserted.length === n0 + 1 && inserted[inserted.length - 1].type === 'expense' && inserted[inserted.length - 1].category === 'Investment'
     && /\nExpense · Investment costs · DBS Checking · today/.test(sent[0].text),
     '"kentrade fee 12" is still added: a cost, stored as Investment and shown as "Investment costs"', sent[0].text);
  sent.length = 0; await tg('ezlink top up 20');
  ok(inserted.length === n0 + 2 && inserted[inserted.length - 1].category === 'Transport', '"ezlink top up 20" is still added, as Transport', JSON.stringify(inserted[inserted.length - 1]));
  sent.length = 0; await tg('crypto course 300');
  ok(inserted.length === n0 + 3, '"crypto course 300" is still added: Crypto is a plain word');
  ACCOUNTS = ACC; RECENT_ROWS = null;
}

// ── money out of your own investment account adds nothing (S-08) ──
{
  const INV = [...ACC, { name: 'KenTrade', type: 'Investment', currency: 'MYR' }, { name: 'Gold', type: 'Investment', currency: 'SGD' },
               { name: 'Old Fund', type: 'Investment', currency: 'SGD', is_active: false }, { name: 'Binance Spot', type: 'Crypto', currency: 'USD' },
               { name: 'USD Wallet', type: 'Crypto', currency: 'SGD' }];
  const W = m => withdrawalFrom(P(m), INV, m);
  ok(['got 500 from kentrade', 'got 500 from kentrade to dbs', '+500 kentrade withdrawal', '+500 kentrade', 'received 500 kentrade withdrawal', 'income 500 from kentrade']
       .every(m => same(W(m), { from: 'KenTrade', currency: 'MYR' })), 'money in from your own investment account is a transfer out of it');
  ok(['got 120 dividend from kentrade', 'dividend 120 kentrade', 'got 46 from alex', 'got 50 from maybank', 'got 500 from gold', 'got 500 from old fund',
      'got 120 reimbursement from kentrade', 'kentrade 500', '+500 kentrade profit'].every(m => W(m) === null),
     'not: a pay word, a person, a bank account, a plain-word name, a closed account, a claim, spending, or other words');

  ACCOUNTS = INV;
  let n0 = inserted.length;
  sent.length = 0; await tg('got 500 from kentrade');
  ok(inserted.length === n0 && sent[0].text === 'RM500.00 out of <b>KenTrade</b> looks like a transfer from your own investment account, not income. ' +
     'Nothing was added. Add it in PFMT as a Transfer from KenTrade.\nIf it\'s a dividend, send: <code>dividend 500 kentrade</code>',
     '"got 500 from kentrade" adds nothing, says it is a transfer, and how to send it as a dividend', sent[0].text);
  const retype = t => (t.match(/send: <code>([^<]+)<\/code>/) || [])[1];
  const through = async (reply, check, name) => {
    const msg = retype(reply), before = inserted.length;
    if (!msg) return ok(false, name, 'no suggestion in: ' + reply);
    sent.length = 0; await tg(msg);
    const row = inserted.length === before + 1 ? inserted[inserted.length - 1] : null;
    ok(row && check(row), name, `"${msg}" → ${JSON.stringify(row)} ${sent[0] ? sent[0].text : ''}`);
    n0 = inserted.length;
  };
  await through(sent[0].text, r => r.type === 'income' && r.account === 'KenTrade' && r.currency === 'MYR' && r.amount === 500,
                'and "dividend 500 kentrade", sent back, is income into KenTrade');
  sent.length = 0; await tg('got US$75.20 from binance spot');
  ok(inserted.length === n0 && retype(sent[0].text) === 'dividend US$75.20 binance spot', 'a typed currency, cents and a two-word account in the suggestion', sent[0].text);
  await through(sent[0].text, r => r.type === 'income' && r.account === 'Binance Spot' && r.amount === 75.2 && r.currency === 'USD',
                'and "dividend US$75.20 binance spot" is income into Binance Spot');
  sent.length = 0; await tg('got 500 from usd wallet');
  ok(inserted.length === n0 && /out of <b>USD Wallet<\/b>/.test(sent[0].text) && !/If it's/.test(sent[0].text),
     'a suggestion that could not go through is left out ("dividend 500 usd wallet" reads as US$, and USD Wallet is in S$)', sent[0].text);
  sent.length = 0; await tg('+500 kentrade');
  ok(inserted.length === n0 && /out of <b>KenTrade<\/b>/.test(sent[0].text), 'a bare "+500 kentrade" adds nothing too', sent[0].text);
  sent.length = 0; await tg('got 50 from maybank');
  ok(inserted.length === n0 + 1 && inserted[inserted.length - 1].type === 'income', 'a bank account that is not an investment account is not affected', sent[0].text);
  ACCOUNTS = ACC;
}

// ── money in: paybacks, claims and income (S-02, Finance's rule) ──
// Each message: the row it added (or null) and the reply.
const said = [];
const send = async text => {
  sent.length = 0; const before = inserted.length;
  await tg(text);
  const row = inserted.length > before ? inserted[inserted.length - 1] : null, reply = sent[0] ? sent[0].text : '';
  if (row) said.push(reply);
  return { row, reply };
};
const exp = (id, amount, description, category, date, more = {}) => ({ id, type: 'expense', amount, description, category, account: 'DBS Checking',
  currency: 'SGD', date, owed_by: null, settles: null, transfer_group: null, ...more });
// A S$92 group dinner: your half, and Alex's half that Alex owes.
const DINNER = [
  exp('d-mine', 46, 'Group dinner', 'Food & Drink', '2026-11-20'),
  exp('d-alex', 46, 'Group dinner (Alex)', 'Food & Drink', '2026-11-20', { account: 'UOB Card', owed_by: 'Alex' })];
OWED = [DINNER[1]];
let m = await send('got 46 from alex');
last = m.row;
ok(last.type === 'payback' && last.amount === 46 && last.category === 'Food & Drink' && last.settles === 'd-alex' && last.currency === 'SGD'
   && last.description === 'Alex paid back: Group dinner (Alex)', 'Alex owes S$46: "got 46 from alex" is a payback that settles Alex\'s share', JSON.stringify(last));
ok(last.account === 'UOB Card' && /\+S\$46\.00/.test(m.reply) && /\nPayback · Food &amp; Drink · UOB Card · today/.test(m.reply) && /in full\./.test(m.reply),
   'into the account the dinner was paid from, and the reply says "Payback" and that it is settled', m.reply);
const asApp = r => ({ id: r.id, type: r.type, amount: r.amount, category: r.category, currency: r.currency, date: r.date, owedBy: r.owed_by || '', settles: r.settles || '', transferGroup: '' });
const book = [...DINNER.map(asApp), asApp({ ...last, date: '2026-11-28' })];
ok(pfmtBudgetSpent(book, 'Food & Drink', 'SGD', '2026-11', 'SGD') === 46 && !book.some(t => t.type === 'income') && owedItems(book, '2026-12-07', 'SGD').length === 0,
   'so the month reads income +S$0, Food S$46, and Alex is cleared');
ok(owedAsked.length && owedAsked.every(u => /&limit=1000&offset=\d+/.test(u) && u.includes('user_id=eq.u1')), 'what is owed is read in pages, for this account only');

m = await send('got 57.50 from alex');
ok(m.row.type === 'payback' && m.row.amount === 57.5 && m.row.settles === 'd-alex' && /in full, S\$11\.50 more than was owed/.test(m.reply),
   'up to 1.25× what is owed is still a payback, booked whole, and the reply says how much more', JSON.stringify(m.row) + ' ' + m.reply);
m = await send('got 60 from alex');
ok(m.row.type === 'income' && m.row.amount === 60 && !('settles' in m.row) && m.row.description === 'from alex' && /\nIncome · /.test(m.reply)
   && /That's more than Alex owes you \(S\$46\.00\), so it's income\. If Alex was paying you back, change it to a payback in the app\./.test(m.reply),
   'S$60 when Alex owes S$46 (more than S$57.50) is income, and the reply says why', JSON.stringify(m.row) + ' ' + m.reply);

m = await send('got 46 from alex pay back');
ok(m.row.type === 'payback' && m.row.settles === 'd-alex', '"got 46 from alex pay back" is Alex paying back', JSON.stringify(m.row));

OWED = [DINNER[1], { ...DINNER[1], id: 'd-alex2', description: 'Movie', category: 'Entertainment', date: '2026-11-30' }];
m = await send('got 20 from alex');
ok(m.row.type === 'payback' && m.row.category === 'Entertainment' && !('settles' in m.row) && m.row.description === 'Alex paid back'
   && /Alex owes you for 2 things \(S\$92\.00\), so it isn't linked to one\. Link it to one in the app/.test(m.reply),
   'two open items: the newest one\'s category, linked to neither, and the reply says to link it', JSON.stringify(m.row) + ' ' + m.reply);
OWED = [DINNER[1], exp('d-alex-rm', 30, 'Taxi (Alex)', 'Transport', '2026-11-25', { account: 'Maybank', currency: 'MYR', owed_by: 'Alex' })];
m = await send('got RM30 from alex');
ok(m.row.type === 'payback' && m.row.settles === 'd-alex-rm' && m.row.currency === 'MYR' && m.row.account === 'Maybank' && /\+RM30\.00/.test(m.reply),
   'ringgit pays back what is owed in ringgit', JSON.stringify(m.row));
// Owed in two currencies, no currency typed (the Code Checker's case): Alex
// owes S$46 for the dinner and, more recently, RM30 for a KL taxi.
m = await send('got 46 from alex');
ok(m.row && m.row.type === 'payback' && m.row.settles === 'd-alex' && m.row.currency === 'SGD' && m.row.account === 'UOB Card' && /in full\./.test(m.reply),
   'S$46 owed and RM30 owed: "got 46 from alex" is S$46 settling the dinner', JSON.stringify(m.row) + ' ' + m.reply);
n = inserted.length;
m = await send('got 30 from alex');
ok(!m.row && inserted.length === n && m.reply === 'Alex owes you S$46.00 and RM30.00, so nothing was added. Send it again with S$ or RM before the amount.',
   'S-07: "got 30 from alex" is exactly the RM30 debt and only part of the S$46, so it asks', m.reply);
m = await send('got 29.50 from alex');
ok(!m.row, 'S-07: within 2% of RM30 (29.50) asks too', m.reply);
m = await send('got 29 from alex');
ok(m.row && m.row.currency === 'SGD' && m.row.settles === 'd-alex' && /S\$17\.00 still owed/.test(m.reply), 'S-07: more than 2% off RM30 (29) is S$ towards the dinner', JSON.stringify(m.row));
m = await send('got 20 from alex');
ok(m.row && m.row.type === 'payback' && m.row.settles === 'd-alex' && m.row.currency === 'SGD' && /S\$26\.00 still owed/.test(m.reply),
   'S-07: "got 20 from alex" is near neither debt, so S$20 towards the dinner', JSON.stringify(m.row) + ' ' + m.reply);
OWED = [DINNER[1], exp('d-alex-rm46', 46, 'Hotel KL (Alex)', 'Travel', '2026-11-25', { account: 'Maybank', currency: 'MYR', owed_by: 'Alex' })];
m = await send('got 46 from alex');
ok(m.row && m.row.currency === 'SGD' && m.row.settles === 'd-alex', 'S-07: near both the S$ and the RM debt, the home currency wins', JSON.stringify(m.row));
OWED = [DINNER[1], exp('d-alex-rm', 30, 'Taxi (Alex)', 'Transport', '2026-11-25', { account: 'Maybank', currency: 'MYR', owed_by: 'Alex' })];
m = await send('got RM30 from alex');
ok(m.row && m.row.settles === 'd-alex-rm' && m.row.currency === 'MYR', 'S-07: a typed currency never asks', JSON.stringify(m.row));
OWED = [exp('a-sg', 10, 'Coffee (Alex)', 'Food & Drink', '2026-11-20', { owed_by: 'Alex' }),
        exp('a-rm', 100, 'Hotel KL (Alex)', 'Travel', '2026-11-25', { account: 'Maybank', currency: 'MYR', owed_by: 'Alex' })];
n = inserted.length;
m = await send('got 100 from alex');
ok(!m.row && inserted.length === n && m.reply === 'Alex owes you S$10.00 and RM100.00, so nothing was added. Send it again with S$ or RM before the amount.',
   'S$10 and RM100 owed: "got 100 from alex" fits only the ringgit, so nothing is added and it asks which', m.reply);
m = await send('got RM100 from alex');
ok(m.row.settles === 'a-rm' && m.row.currency === 'MYR', 'and "got RM100 from alex" settles the ringgit hotel', JSON.stringify(m.row));
m = await send('got 200 from alex');
ok(m.row.type === 'income' && m.row.currency === 'SGD' && /That's more than Alex owes you \(S\$10\.00 and RM100\.00\), so it's income\./.test(m.reply),
   'more than fits either currency is income, and the reply lists both', JSON.stringify(m.row) + ' ' + m.reply);
OWED = [exp('c-sg', 120, 'Client lunch', 'Claims', '2026-11-02'), exp('c-rm', 30, 'KL taxi', 'Claims', '2026-11-20', { account: 'Maybank', currency: 'MYR' })];
m = await send('got 120 reimbursement');
ok(m.row && m.row.type === 'payback' && m.row.settles === 'c-sg' && m.row.currency === 'SGD', 'claims in S$ and RM: "got 120 reimbursement" fits the S$ claim and settles it', JSON.stringify(m.row));
n = inserted.length;
m = await send('got 30 reimbursement');
ok(!m.row && inserted.length === n && /^Your open claims are S\$120\.00 and RM30\.00, so nothing was added\./.test(m.reply),
   'S-07: a refund matching the RM30 claim, and only part of the S$120, asks', m.reply);
m = await send('got RM30 reimbursement');
ok(m.row && m.row.settles === 'c-rm' && m.row.currency === 'MYR', 'S-07: "got RM30 reimbursement" settles the ringgit claim', JSON.stringify(m.row));
n = inserted.length;
m = await send('got 300 reimbursement');
ok(!m.row && inserted.length === n && m.reply === 'Your open claims are S$120.00 and RM30.00, so nothing was added. Send it again with S$ or RM before the amount.',
   'a claim refund that fits no single currency asks which, since it is never income', m.reply);

OWED = [];
m = await send('got 46 from bob');
ok(m.row.type === 'income' && m.row.amount === 46 && m.row.description === 'from bob' && !('settles' in m.row) && /\nIncome · Other · /.test(m.reply)
   && /Nobody owes you this, so it's income\. If Bob was paying you back, change it to a payback in the app\./.test(m.reply),
   'nobody owing: "got 46 from bob" is income, and the reply says how to change it', JSON.stringify(m.row) + ' ' + m.reply);
let asked = owedAsked.length;
m = await send('+46 from bob');
ok(m.row.type === 'income' && owedAsked.length === asked, 'a leading + is income without even looking at what is owed');

// Claims: two open claims, S$240 between them.
const CLAIMS2 = [exp('c-lunch', 120, 'Client lunch', 'Claims', '2026-11-02'), exp('c-hotel', 120, 'Hotel', 'Claims', '2026-11-12', { account: 'UOB Card' })];
OWED = CLAIMS2;
asked = owedAsked.length;
m = await send('received 4000 salary from company');
ok(m.row.type === 'income' && m.row.amount === 4000 && !('settles' in m.row) && m.row.category !== 'Claims' && owedAsked.length === asked,
   'S$240 of claims open: "received 4000 salary from company" is income, and touches no claim', JSON.stringify(m.row));
m = await send('got 3500 from employer');
ok(m.row.type === 'income' && m.row.amount === 3500 && !('settles' in m.row)
   && /That's more than your open claims \(S\$240\.00\), so it's income\. If a claim was being paid back, change it to a payback in the app\./.test(m.reply),
   '"got 3500 from employer" with S$240 of claims open is income', JSON.stringify(m.row) + ' ' + m.reply);
m = await send('got 240 from employer');
ok(m.row.type === 'payback' && m.row.category === 'Claims' && m.row.amount === 240 && !('settles' in m.row) && m.row.description === 'Claim paid'
   && /Not linked to one claim: the app takes it off your oldest open claims \(S\$240\.00 open\)\./.test(m.reply),
   '"got 240 from employer" with S$240 of claims open is a Claims payback, which the app takes off the oldest first', JSON.stringify(m.row) + ' ' + m.reply);
m = await send('got 200 reimbursement');
ok(m.row.type === 'payback' && m.row.category === 'Claims' && m.row.amount === 200 && !('settles' in m.row) && m.row.description === 'reimbursement',
   '"got 200 reimbursement" with two claims open is a Claims payback, linked to neither', JSON.stringify(m.row));
m = await send('got 300 reimbursement');
ok(m.row.type === 'payback' && m.row.category === 'Claims' && m.row.amount === 300 && /S\$60\.00 of it is more than was owed\./.test(m.reply),
   'a claim refund is never income, even when it is more than is open; it is booked whole', JSON.stringify(m.row) + ' ' + m.reply);

OWED = [CLAIMS2[1]];
m = await send('got 120 reimbursement');
ok(m.row.type === 'payback' && m.row.category === 'Claims' && m.row.settles === 'c-hotel' && m.row.description === 'Claim paid: Hotel' && m.row.account === 'UOB Card'
   && /\nPayback · Claims · UOB Card · today/.test(m.reply) && /Pays back “Hotel” in full\./.test(m.reply),
   'one open claim of S$120: "got 120 reimbursement" settles it, into the account it was paid from', JSON.stringify(m.row) + ' ' + m.reply);
m = await send('got 130 reimbursement');
ok(m.row.settles === 'c-hotel' && m.row.amount === 130 && /in full, S\$10\.00 more than was owed/.test(m.reply), 'S$130 back on a S$120 claim settles it, booked whole', m.reply);
m = await send('got 50 reimbursement');
ok(m.row.settles === 'c-hotel' && /S\$70\.00 still owed/.test(m.reply), 'part of a claim back settles part of it', m.reply);
m = await send('got 200 reimbursement');
ok(m.row.type === 'payback' && m.row.category === 'Claims' && !('settles' in m.row), 'more than 1.25× the one open claim: still a Claims payback, but not linked', JSON.stringify(m.row));
OWED = [];
m = await send('got 120 reimbursement');
ok(m.row.type === 'payback' && m.row.category === 'Claims' && m.row.amount === 120 && !('settles' in m.row) && /No open claim to match, so it is booked as a refund in Claims\./.test(m.reply),
   'no open claim at all: "got 120 reimbursement" is still a Claims payback', JSON.stringify(m.row) + ' ' + m.reply);
m = await send('got 3500 from employer');
ok(m.row.type === 'income' && /You have no open claims, so it's income\./.test(m.reply), 'no claims open: "from employer" is income', m.reply);

m = await send('insurance claim excess 500');
ok(m.row.type === 'expense' && m.row.category !== 'Claims', '"insurance claim excess 500" is a plain expense, not a claim', JSON.stringify(m.row));
asked = owedAsked.length;
m = await send('taxi claim 18.40');
ok(m.row.type === 'expense' && m.row.category === 'Claims' && m.row.amount === 18.4 && /−S\$18\.40/.test(m.reply) && /\nExpense · Claims · /.test(m.reply)
   && /In Claims, to be claimed back\./.test(m.reply) && owedAsked.length === asked,
   '"taxi claim 18.40" is spending in Claims, to be claimed back', JSON.stringify(m.row) + ' ' + m.reply);

// The Code Checker's case: a S$50 claim, and an old S$30 payback in Claims
// linked to a S$30 hotel deposit that is not owed. The app links the payback
// to the deposit, so the whole S$50 claim is open. Reading only owed rows,
// the server would have taken the S$30 off the claim and seen S$20.
const DEPOSIT = exp('00000000-0000-4000-8000-0000000000e1', 30, 'Hotel deposit', 'Travel', '2026-10-01');
OWED = [exp('c-conf', 50, 'Conference fee', 'Claims', '2026-11-10'),
        { ...exp('p-dep', 30, 'Deposit back', 'Claims', '2026-10-05'), type: 'payback', settles: DEPOSIT.id }];
EXTRA = [DEPOSIT];
const appSees = owedItems([...OWED, DEPOSIT].map(asApp), '2026-11-28', 'SGD');
ok(appSees.length === 1 && appSees[0].left === 50, 'the app shows S$50 open on the claim');
m = await send('got 50 reimbursement');
ok(m.row.settles === 'c-conf' && /Pays back “Conference fee” in full\./.test(m.reply) && idsAsked.some(u => u.includes(DEPOSIT.id) && u.includes('user_id=eq.u1')),
   'so does the function: it reads the deposit the old payback points at, and settles the S$50 claim in full', JSON.stringify(m.row) + ' ' + m.reply);
m = await send('got 50 from company');
ok(m.row.type === 'payback' && m.row.settles === 'c-conf', '"got 50 from company" settles it too (S$50 open, not S$20)', JSON.stringify(m.row));
OWED = []; EXTRA = [];

ok(said.length >= 20 && said.every(t => /\n(Expense|Income|Payback) · [^·\n]+ · [^·\n]+ · today/.test(t) && /\nSend <code>undo<\/code> to remove it\.$/.test(t)),
   'every reply says what kind it was booked as, in which category and account, and that undo removes it', said.find(t => !/ · today/.test(t) || !/undo/.test(t)));
ok(!rewrites.length && inserted.every(r => !Array.isArray(r) && /^[0-9a-f-]{36}$/.test(r.id)), 'nothing but one new row is ever written: no existing row is changed', rewrites.join(' '));

sent.length = 0;
await tg('+4000 salary');
last = inserted[inserted.length - 1];
ok(last.type === 'income' && last.amount === 4000, '"+4000 salary" stays income');
sent.length = 0;
await tg('salary 4000');
last = inserted[inserted.length - 1];
ok(last.type === 'income' && last.amount === 4000 && /\nIncome · /.test(sent[0].text), 'S-06: "salary 4000" is logged as income', JSON.stringify(last));
sent.length = 0;
await tg('maid salary 750');
last = inserted[inserted.length - 1];
ok(last.type === 'expense' && last.amount === 750 && /\nExpense · /.test(sent[0].text), 'S-06: "maid salary 750" is logged as spending', JSON.stringify(last));
sent.length = 0;
await tg('help');
ok(/got 46 from alex<\/code>: a payback if Alex owes you about that much, otherwise income/.test(sent[0].text) && /got 120 reimbursement<\/code>/.test(sent[0].text)
   && /taxi claim 18\.40<\/code>/.test(sent[0].text) && /<code>salary 4000<\/code>/.test(sent[0].text),
   'the help says what "got … from", "reimbursement", "claim" and "salary 4000" do', sent[0].text);
Date.now = realNow;
// setup
const setup = auth => handler(new Request('https://fn/pfmt-telegram', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: auth }, body: JSON.stringify({ action: 'setup' }) }));
r = await setup('Bearer bad');
ok(r.status === 401 && !hooks.length, 'setup refuses someone not signed in');
r = await setup('Bearer good-jwt');
ok(r.status === 403 && !hooks.length && /locked/.test((await r.json()).error), 'setup is locked until PFMT_OWNER_IDS names the owner (S-04)');
ENV.PFMT_OWNER_IDS = 'u9, u1';
r = await setup('Bearer other-jwt');
ok(r.status === 403 && !hooks.length, 'another signed-in account cannot re-register the bot');
r = await setup('Bearer good-jwt');
const hook = hooks[0] || {};
ok(r.status === 200 && hook.url === 'https://proj.supabase.co/functions/v1/pfmt-telegram' && hook.secret_token === secret && hook.allowed_updates.join() === 'message',
   'setup registers this function as the bot\'s webhook, with the secret', JSON.stringify(hook));

// ── the secret compare (S-04) ──
ok(sameSecret('abc', 'abc') && !sameSecret('abc', 'abd') && !sameSecret('abc', 'abcd') && !sameSecret('', 'x') && !sameSecret(null, 'x') && sameSecret('', ''),
   'secrets compare equal only when identical');
ok(/sameSecret\(req\.headers\.get\('x-telegram-bot-api-secret-token'\)/.test(fs.readFileSync(new URL('../supabase/functions/pfmt-telegram/index.ts', import.meta.url), 'utf8')),
   'the webhook secret is checked with the constant-time compare');

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} — ${pass} checks passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
