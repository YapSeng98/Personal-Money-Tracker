/*
 * Runs the REAL pfmt-notify Edge Function — supabase/functions/pfmt-notify —
 * under Node, with a stubbed Deno runtime and a stubbed network.
 *
 *   node test/pfmt-notify.test.mjs
 *
 * The point is to exercise the actual deployed code without a deploy, without a
 * Telegram bot and without touching the live database: the tests below drive its
 * request handler directly and inspect the messages it tried to send.
 *
 * What they protect:
 *   1. Nothing is sent without a valid user token or the cron secret (checked
 *      against Vault, migration 010), and only to the chat linked with a code
 *      (telegram_links, M-05).
 *   2. A key is claimed before a message goes out, so the same alert is never
 *      sent twice — and a failed send releases its claims to retry.
 *   3. Everything pending arrives as ONE message, not one per item.
 *   4. Bill names are HTML-escaped; an unescaped "&" makes Telegram reject the
 *      whole message, which would silently lose every alert in it.
 *   5. The figures quoted match the budget card exactly.
 *
 * Deno is not needed locally. Node's own type stripping loads the .ts directly.
 */
import fs from 'node:fs';
let handler = null;
const sent = [];        // telegram messages
const writes = [];      // notifications_sent POSTs
const claimed = new Set();

const ENV = {
  SUPABASE_URL: 'https://proj.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'svc-key',
  TELEGRAM_BOT_TOKEN: 'bot-token'
};
// The daily run's secret, as Vault holds it (64 hex, migration 010).
const CRON = 'ab'.repeat(32);
globalThis.Deno = {
  env: { get: (k) => ENV[k] },
  serve: (h) => { handler = h; }
};

const PREFS = [{
  user_id: 'u1', currency: 'SGD',
  notify_budget: true, notify_bills: true, bill_lead_days: 3,
  display_name: 'YC <Seng>'
}];
const TXNS = [
  { id: 'x1', type: 'expense', amount: 400, description: 'Groceries run', category: 'Other',
    account: 'DBS Checking', date: '2026-09-04', currency: 'SGD', transfer_group: null }
];
const BUDGETS = [
  // Alert at an AMOUNT the user typed, not a percentage: warn once 380 is spent.
  { id: 'g1', category: 'Other', amount: 440, alert_amount: 380, currency: 'SGD', rollover: false }
];
const BILLS = [
  { id: 'bill-1', name: 'Rent & Utilities <flat>', amount: 1500, currency: 'SGD',
    category: 'Bills', account: null, due_day: 12, amount_varies: false, is_active: true }
];

// telegram_links: the chat each account linked with a code (M-05).
let LINKS = [{ user_id: 'u1', chat_id: '12345' }];
const USAGE = {}, cronAsked = [], prefsAsked = [], usageDeletes = [];
let tg429 = 0;
let FAIL_BUDGETS = false;
const txnUrls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const J = (body, status = 200) => new Response(JSON.stringify(body), { status });

  if (u.includes('api.telegram.org')) {
    if (tg429 > 0) { tg429--; return J({ ok: false, error_code: 429, description: 'Too Many Requests: retry after 1', parameters: { retry_after: 1 } }, 429); }
    sent.push(JSON.parse(init.body));
    return J({ ok: true, result: { message_id: sent.length } });
  }
  if (u.includes('/auth/v1/user')) {
    return init.headers?.Authorization === 'Bearer good-jwt'
      ? J({ id: 'u1', email: 'a@b.c' }) : J({ error: 'bad jwt' }, 401);
  }
  if (u.includes('/rest/v1/preferences')) {
    prefsAsked.push(u);
    const q = new URL(u).searchParams, one = (q.get('user_id') || '').match(/^eq\.(.+)$/), many = (q.get('user_id') || '').match(/^in\.\((.*)\)$/);
    const ids = one ? [one[1]] : many ? many[1].split(',') : PREFS.map(p => p.user_id);
    return J(PREFS.filter(p => ids.includes(p.user_id) && (!q.get('or') || p.notify_budget || p.notify_bills)));
  }
  if (u.includes('/rest/v1/telegram_links')) {
    const q = new URL(u).searchParams, one = (q.get('user_id') || '').match(/^eq\.(.+)$/);
    const rows = LINKS.filter(l => l.chat_id !== null && (!one || l.user_id === one[1])).sort((a, b) => a.user_id.localeCompare(b.user_id));
    const off = +(q.get('offset') || 0), lim = +(q.get('limit') || 1000);
    return J(rows.slice(off, off + lim).map(l => one ? { chat_id: l.chat_id } : { user_id: l.user_id, chat_id: l.chat_id }));
  }
  if (u.includes('/rest/v1/rpc/pfmt_cron_secret_ok')) { const c = JSON.parse(init.body).candidate; cronAsked.push(c); return J(c === CRON); }
  if (u.includes('/rest/v1/rpc/pfmt_count_use')) {
    const b = JSON.parse(init.body), k = `${b.p_subject}|${b.p_kind}|${b.p_bucket}`;
    USAGE[k] = (USAGE[k] || 0) + 1; return J(USAGE[k]);
  }
  if (u.includes('/rest/v1/pfmt_usage') && init.method === 'DELETE') { usageDeletes.push(u); return new Response(null, { status: 204 }); }
  if (u.includes('/rest/v1/transactions')) {
    // Like Supabase: limit and offset are honoured, and no request gets more
    // than 1,000 rows whatever it asks for.
    txnUrls.push(u);
    const q = new URL(u).searchParams, off = +(q.get('offset') || 0);
    const lim = Math.min(+(q.get('limit') || 1000), 1000);
    return J(TXNS.slice(off, off + lim));
  }
  if (FAIL_BUDGETS && u.includes('/rest/v1/budgets')) return new Response('relation "public.budgets" permission denied for secret_thing', { status: 500 });
  if (u.includes('/rest/v1/budgets'))       return J(BUDGETS);
  if (u.includes('/rest/v1/bills'))         return J(BILLS);
  if (u.includes('/rest/v1/notifications_sent')) {
    if (init.method === 'POST') {
      const row = JSON.parse(init.body);
      const k = `${row.kind}|${row.dedupe_key}`, uk = `${row.user_id}|${k}`;   // the primary key includes the user
      if (claimed.has(uk)) return new Response(null, { status: 409 });
      claimed.add(uk); writes.push(k);
      return new Response(null, { status: 201 });
    }
    if (init.method === 'DELETE') return new Response(null, { status: 204 });
    return J([]);
  }
  throw new Error('unstubbed fetch: ' + u);
};

await import('../supabase/functions/pfmt-notify/index.ts');

let pass = 0, fail = 0;
const ok = (c, n, d) => { c ? (pass++, console.log('  ✓ ' + n)) : (fail++, console.log('  ✗ ' + n + (d ? ' — ' + d : ''))); };
const post = (body, headers = {}) => handler(new Request('https://fn/x', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body)
}));

console.log('\npfmt-notify, running under a stubbed Deno\n');
ok(typeof handler === 'function', 'the function registers a request handler');

// ── method and auth gates ──
let r = await handler(new Request('https://fn/x', { method: 'GET' }));
ok(r.status === 405, 'GET is refused', `got ${r.status}`);
r = await handler(new Request('https://fn/x', { method: 'OPTIONS' }));
ok(r.status === 204 && r.headers.get('Access-Control-Allow-Origin') === '*',
   'the CORS preflight is answered', `got ${r.status}`);
r = await post({ mode: 'check' });
ok(r.status === 401, 'no token, no action', `got ${r.status}`);
r = await post({ mode: 'check' }, { Authorization: 'Bearer wrong-jwt' });
ok(r.status === 401, 'a bad token is rejected', `got ${r.status}`);
r = await post({ mode: 'check' }, { 'x-pfmt-cron-secret': 'not-it' });
ok(r.status === 401 && !cronAsked.length, 'a cron header that isn\'t 64 hex isn\'t even checked: it falls through to the user path and is rejected',
   `got ${r.status}`);
r = await post({ mode: 'check' }, { 'x-pfmt-cron-secret': 'cd'.repeat(32) });
ok(r.status === 401 && cronAsked.length === 1, 'a wrong 64-hex secret is checked against Vault, refused, and rejected', `got ${r.status}`);

// ── test message ──
sent.length = 0;
r = await post({ mode: 'test' }, { Authorization: 'Bearer good-jwt' });
let b = await r.json();
ok(r.status === 200 && b.sent === 1, 'a test message is sent', JSON.stringify(b));
ok(sent[0].chat_id === '12345', 'to the chat linked to the account (telegram_links)');
ok(/connected/i.test(sent[0].text), 'and says the connection works');
ok(sent[0].text.startsWith('Dear YC &lt;Seng&gt;,\n\n\u2705'),
   'the test message opens with the greeting, HTML-escaped', sent[0].text.slice(0, 40));

// ── the manual check: every budget at or past its amount, and bills ──
sent.length = 0; writes.length = 0; claimed.clear();
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09' },
               { Authorization: 'Bearer good-jwt' });
b = await r.json();
ok(r.status === 200 && b.sent === 2, 'one message covering both alerts', JSON.stringify(b));
ok(sent.length === 1, 'sent as ONE telegram message, not two', `got ${sent.length}`);
const text = sent[0]?.text ?? '';
ok(text.startsWith('Dear YC &lt;Seng&gt;,\n\n<b>PFMT - 9 Sep 2026</b>\n\n<b>SGD</b>\n'),
   'greeting, blank line, dated header, blank line, then the currency section',
   JSON.stringify(text.slice(0, 80)));
ok(/Other/.test(text) && /has passed S\$380\.00/.test(text),
   'names the budget and the amount it passed', text);
ok(/S\$400\.00/.test(text) && /S\$440\.00/.test(text), 'quotes spent of limit', text);
ok(/Rent &amp; Utilities &lt;flat&gt;/.test(text),
   'the bill name is HTML-escaped so telegram accepts it', text);
ok(/due in 3 days/.test(text), 'says how long until the bill is due', text);
// Budgets are no longer limited to once a month, so nothing is claimed for
// them — only the bill, which keeps its limit.
ok(writes.length === 1 && writes[0] === 'bill|bill-1|2026-09|due',
   'only the bill is claimed — budget alerts carry no monthly limit', writes.join(' / '));

// ── pressing it again: the budget repeats, the bill does not ──
sent.length = 0;
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09' },
               { Authorization: 'Bearer good-jwt' });
b = await r.json();
const again = sent[0]?.text ?? '';
ok(b.sent === 1 && /Other/.test(again) && !/Rent/.test(again),
   'a second check re-sends the budget with its total, but not the bill',
   JSON.stringify(b) + ' ' + again);
ok(Array.isArray(b.already) && b.already.some(x => /Rent/.test(x)) && !b.already.includes('Other'),
   'and names only the bill as already reported', JSON.stringify(b.already));

// ── the expense path: only the category that was just spent in ──
sent.length = 0; writes.length = 0;
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09',
                 category: 'Other', currency: 'SGD' },
               { Authorization: 'Bearer good-jwt' });
b = await r.json();
const exp1 = sent[0]?.text ?? '';
ok(b.sent === 1 && /Other/.test(exp1) && /has passed S\$380\.00/.test(exp1),
   'an expense in a category past its amount alerts for that category', JSON.stringify(b));
ok(!/Rent/.test(exp1), 'and never drags a bill into it', exp1);
ok(writes.length === 0, 'and claims nothing — it can fire again', writes.join(' / '));

sent.length = 0;
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09',
                 category: 'Other', currency: 'SGD' },
               { Authorization: 'Bearer good-jwt' });
b = await r.json();
ok(b.sent === 1 && sent.length === 1,
   'the NEXT expense in that category alerts again — every expense that hits',
   JSON.stringify(b));

sent.length = 0;
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09',
                 category: 'Transport', currency: 'SGD' },
               { Authorization: 'Bearer good-jwt' });
b = await r.json();
ok(b.sent === 0 && sent.length === 0,
   'an expense in a quiet category sends nothing, even while Other is past its amount',
   JSON.stringify(b));

sent.length = 0;
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09',
                 category: 'Other', currency: 'MYR' },
               { Authorization: 'Bearer good-jwt' });
b = await r.json();
ok(b.sent === 0, 'the same category in another currency is a different budget', JSON.stringify(b));

// ── overdue is a separate, second bill reminder ──
sent.length = 0;
r = await post({ mode: 'check', today: '2026-09-20', month: '2026-09' },
               { Authorization: 'Bearer good-jwt' });
b = await r.json();
ok(/8 days late/.test(sent[0]?.text ?? ''),
   'once a bill is actually late, one more reminder goes out',
   JSON.stringify(b) + ' ' + (sent[0]?.text ?? ''));

// ── the cron path: bills only ──
sent.length = 0; claimed.clear(); writes.length = 0;
// The cron path takes no date — it reads the clock. Pin it to 10 Sep (8am in
// Singapore), two days before Rent is due, or this check passes or fails with
// the calendar: on the 5th the bill is still outside its 3-day window.
const realNow = Date.now;
Date.now = () => Date.parse('2026-09-10T00:00:00Z');
r = await post({}, { 'x-pfmt-cron-secret': CRON });
Date.now = realNow;
b = await r.json();
ok(r.status === 200 && b.users === 1 && b.sent > 0,
   'the cron path runs for every subscribed user with no JWT', JSON.stringify(b));
ok(Array.isArray(b.failures) && b.failures.length === 0, 'and reports no failures', JSON.stringify(b.failures));
ok(!/Other/.test(sent[0]?.text ?? '') && /Rent/.test(sent[0]?.text ?? ''),
   'the daily run sends bills, never a budget with no new expense behind it',
   sent[0]?.text ?? '');

// ── one section per currency, the book's own currency first ──
BUDGETS.push({ id: 'g-myr', category: 'Food & Drink', amount: 600, alert_amount: 500,
               currency: 'MYR', rollover: false });
TXNS.push({ id: 'x-myr', type: 'expense', amount: 540, description: 'Makan', category: 'Food & Drink',
            account: 'Maybank', date: '2026-09-04', currency: 'MYR', transfer_group: null });
sent.length = 0; claimed.clear();
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09' },
               { Authorization: 'Bearer good-jwt' });
const mixed = sent[0]?.text ?? '';
const sgdAt = mixed.indexOf('<b>SGD</b>'), myrAt = mixed.indexOf('<b>MYR</b>');
ok(sgdAt > 0 && myrAt > sgdAt, 'SGD and MYR get their own sections, SGD first', mixed);
ok(mixed.indexOf('RM540.00') > myrAt && mixed.indexOf('S$400.00') < myrAt,
   'each line sits under its own currency, never mixed', mixed);
ok(/\n\n<b>MYR<\/b>\n/.test(mixed), 'a blank line separates the sections', JSON.stringify(mixed));

// ── the LIVE post-expense path also fires for a non-primary currency ──
// Only the manual check above (no category/currency in the request) was
// proven to include a MYR budget. notifyAfterSpend() — what actually fires
// the moment a user saves an expense in the app — passes { category,
// currency } and index.ts:222-225 filters alerts down to that exact pair.
// That's a different code path with its own filter, so prove it separately
// rather than assuming the manual check's pass covers it too.
sent.length = 0;
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09',
                 category: 'Food & Drink', currency: 'MYR' },
               { Authorization: 'Bearer good-jwt' });
b = await r.json();
const myrExp = sent[0]?.text ?? '';
ok(/Food &amp; Drink/.test(myrExp) && /RM540\.00/.test(myrExp),
   'a MYR expense triggers its own MYR budget through the live post-save path, not just the manual check',
   JSON.stringify(b) + ' ' + myrExp);

// ── after an expense: the budget just hit first, then the rest already past ──
const justAt = myrExp.indexOf('<b>Just now · MYR</b>');
const alsoAt = myrExp.indexOf('<b>Also past their alert</b>');
ok(justAt > 0 && myrExp.indexOf('RM540.00') > justAt && myrExp.indexOf('RM540.00') < alsoAt,
   'the budget the expense just hit leads the message, under "Just now"', myrExp);
ok(alsoAt > justAt && myrExp.indexOf('<b>SGD</b>') > alsoAt && myrExp.indexOf('S$400.00') > alsoAt,
   'every other budget already past its alert follows below, in its own currency section', myrExp);
ok(myrExp.split('RM540.00').length === 2, 'and the budget just hit is not listed twice', myrExp);
ok(b.sent === 2, 'both lines are counted as sent', JSON.stringify(b));

sent.length = 0;
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09',
                 category: 'Transport', currency: 'SGD' },
               { Authorization: 'Bearer good-jwt' });
b = await r.json();
ok(b.sent === 0 && sent.length === 0,
   'an expense in a quiet category still sends nothing, even with two budgets past their alert',
   JSON.stringify(b));

sent.length = 0;
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09',
                 category: 'Other', currency: 'SGD' },
               { Authorization: 'Bearer good-jwt' });
const sgdExp = sent[0]?.text ?? '';
ok(sgdExp.indexOf('<b>Just now · SGD</b>') < sgdExp.indexOf('S$400.00') &&
   sgdExp.indexOf('S$400.00') < sgdExp.indexOf('<b>Also past their alert</b>') &&
   sgdExp.indexOf('<b>Also past their alert</b>') < sgdExp.indexOf('RM540.00'),
   'the same works the other way round: SGD just hit, MYR listed below', sgdExp);

// ── every currency past its alert is listed, not just SGD and MYR ──
BUDGETS.push({ id: 'g-usd', category: 'Travel', amount: 1000, alert_amount: 800, currency: 'USD', rollover: false },
             { id: 'g-aud', category: 'Shopping', amount: 300, alert_amount: 250, currency: 'AUD', rollover: false },
             { id: 'g-aud2', category: 'Health', amount: 500, alert_amount: 400, currency: 'AUD', rollover: false });
TXNS.push({ id: 'x-usd', type: 'expense', amount: 1100, description: 'Flight', category: 'Travel',
            account: 'Wise', date: '2026-09-05', currency: 'USD', transfer_group: null },
          { id: 'x-aud', type: 'expense', amount: 260, description: 'Shoes', category: 'Shopping',
            account: 'CommBank', date: '2026-09-06', currency: 'AUD', transfer_group: null },
          { id: 'x-aud2', type: 'expense', amount: 50, description: 'Pharmacy', category: 'Health',
            account: 'CommBank', date: '2026-09-06', currency: 'AUD', transfer_group: null });
sent.length = 0;
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09',
                 category: 'Food & Drink', currency: 'MYR' },
               { Authorization: 'Bearer good-jwt' });
b = await r.json();
const allCur = sent[0]?.text ?? '';
const at = s => allCur.indexOf(s);
ok(at('<b>Just now · MYR</b>') > 0 && at('RM540.00') < at('<b>Also past their alert</b>'),
   'with four currencies, the MYR budget just hit still leads', allCur);
ok(at('<b>SGD</b>') > at('<b>Also past their alert</b>') && at('S$400.00') > at('<b>SGD</b>'),
   'SGD is listed below it', allCur);
ok(at('<b>AUD</b>') > 0 && at('A$260.00') > at('<b>AUD</b>'), 'AUD is listed below it', allCur);
ok(at('<b>USD</b>') > 0 && at('US$1,100.00') > at('<b>USD</b>') && /Travel<\/b> is over budget/.test(allCur),
   'USD is listed below it, over budget', allCur);
ok(at('<b>SGD</b>') < at('<b>AUD</b>') && at('<b>AUD</b>') < at('<b>USD</b>'),
   'main currency first, then the rest alphabetically', allCur);
ok(!/Health/.test(allCur), 'a budget still under its alert is left out', allCur);
ok(b.sent === 4, 'all four lines are counted', JSON.stringify(b));
BUDGETS.splice(-3); TXNS.splice(-3);

BUDGETS.pop(); TXNS.pop();

// ── a failed telegram send must release its claims ──
sent.length = 0; claimed.clear(); writes.length = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url).includes('api.telegram.org')) {
    return new Response(JSON.stringify({ ok: false, description: 'chat not found' }), { status: 400 });
  }
  return realFetch(url, init);
};
const quiet = console.error; console.error = () => {};   // the function logs the failure; expected here
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09' },
               { Authorization: 'Bearer good-jwt' });
b = await r.json();
console.error = quiet;
globalThis.fetch = realFetch;
ok(r.status === 500 && /chat not found/.test(b.error ?? ''),
   "a telegram failure surfaces telegram's own reason", JSON.stringify(b));

// ── running high: once a month per category from the daily run ──
// Dining: 100 in each of June, July and August by the 10th (four dinners of 25), then 190 by 10 Sep (six
// dinners). v2.8 G5: every row is under half the usual month (S$50), so none is a "one payment" left out.
sent.length = 0; claimed.clear(); writes.length = 0;
const trendRows = [];
['2026-06', '2026-07', '2026-08'].forEach((m, i) => [2, 4, 6, 8].forEach((d, k) => trendRows.push({ id: `tr${i}${k}`, type: 'expense', amount: 25, description: 'Dinner', category: 'Dining <out>',
  account: 'DBS Checking', date: `${m}-0${d}`, currency: 'SGD', transfer_group: null })));
[40, 40, 40, 30, 20, 20].forEach((amount, k) => trendRows.push({ id: 'tr9' + k, type: 'expense', amount, description: 'Dinner', category: 'Dining <out>', account: 'DBS Checking', date: '2026-09-0' + (k + 1), currency: 'SGD', transfer_group: null }));
TXNS.push(...trendRows);
Date.now = () => Date.parse('2026-09-10T00:00:00Z');
r = await post({}, { 'x-pfmt-cron-secret': CRON });
const firstRun = sent.map(m => m.text).join('\n');
r = await post({}, { 'x-pfmt-cron-secret': CRON });
const secondRun = sent.slice(1).map(m => m.text).join('\n');
Date.now = realNow;
ok(/Dining &lt;out&gt;<\/b> is running high — S\$190\.00 so far, usually S\$100\.00 by now \(▲90%\)/.test(firstRun) && writes.includes('trend|2026-09|SGD|Dining <out>'),
   'the daily run says when a category is running high, escaped, and records it', firstRun);
ok(!/running high/.test(secondRun), 'the next daily run does not say it again that month', secondRun);
sent.length = 0;
r = await post({ mode: 'check', today: '2026-09-10', month: '2026-09' }, { Authorization: 'Bearer good-jwt' });
ok(/Dining &lt;out&gt;<\/b> is running high/.test(sent.map(m => m.text).join('\n')), 'a manual check shows it again');
sent.length = 0; claimed.clear();
r = await post({ mode: 'check', today: '2026-09-05', month: '2026-09' }, { Authorization: 'Bearer good-jwt' });
ok(!/running high/.test(sent.map(m => m.text).join('\n')), 'not before the 7th, when a few days say little');
sent.length = 0;
r = await post({ mode: 'check', kind: 'expense', category: 'Dining <out>', currency: 'SGD', today: '2026-09-10', month: '2026-09' }, { Authorization: 'Bearer good-jwt' });
ok(!/running high/.test(sent.map(m => m.text).join('\n')), 'never right after an expense');
TXNS.splice(-4);


// ── S-03: the notifier sees what the app sees ──
// A row added by Repeat never pays a bill — the app's rule. Netflix S$19.98
// due on the 15th, a Repeat row of S$19.98 on the 15th: on the 20th the app
// says Overdue, so the notifier must remind rather than call it paid.
sent.length = 0; claimed.clear(); writes.length = 0;
BILLS.push({ id: 'bill-nf', name: 'Netflix', amount: 19.98, currency: 'SGD', category: 'Entertainment',
             account: null, due_day: 15, amount_varies: false, is_active: true });
TXNS.push({ id: 'x-nf', type: 'expense', amount: 19.98, description: 'Netflix', category: 'Entertainment',
            account: 'DBS Checking', date: '2026-09-15', currency: 'SGD', transfer_group: null, recurring_source: 'tpl-nf' });
r = await post({ mode: 'check', today: '2026-09-20', month: '2026-09' }, { Authorization: 'Bearer good-jwt' });
ok(/Netflix<\/b> S\$19\.98 — 5 days late/.test(sent.map(m => m.text).join('\n')) && writes.includes('bill|bill-nf|2026-09|overdue'),
   'a Repeat row does not tick the bill, so the late Netflix bill is reminded (as the app shows it)', sent.map(m => m.text).join('\n'));
TXNS[TXNS.length - 1].recurring_source = null;
sent.length = 0; claimed.clear(); writes.length = 0;
r = await post({ mode: 'check', today: '2026-09-20', month: '2026-09' }, { Authorization: 'Bearer good-jwt' });
ok(!/Netflix/.test(sent.map(m => m.text).join('\n')), 'and the same row entered by hand does tick it');
BILLS.pop(); TXNS.pop();
// B-36 (Batch 1b) tells an old balance correction from spending by its note,
// so the notifier must hand the shared rules each row's notes, as the page has.
ok(txnUrls.length && txnUrls.every(u => /[?&]select=[^&]*\bnotes\b/.test(u)) &&
   /notes: t\.notes \|\| ''/.test(fs.readFileSync(new URL('../supabase/functions/pfmt-notify/index.ts', import.meta.url), 'utf8')),
   'each row\'s notes are read and passed on, so old balance corrections can be told from spending');

// Rent due on the 1st, 3 days' lead: one reminder on 29 Dec, none again on 1 Jan.
sent.length = 0; claimed.clear(); writes.length = 0;
const savedBills = BILLS.splice(0);
BILLS.push({ id: 'bill-rent', name: 'Rent', amount: 1800, currency: 'SGD', category: 'Rental',
             account: null, due_day: 1, amount_varies: false, is_active: true });
Date.now = () => Date.parse('2026-12-29T00:00:00Z');
r = await post({}, { 'x-pfmt-cron-secret': CRON });
const dec29 = sent.map(m => m.text).join('\n');
Date.now = () => Date.parse('2027-01-01T00:00:00Z');
const before = sent.length;
r = await post({}, { 'x-pfmt-cron-secret': CRON });
const jan1 = sent.slice(before).map(m => m.text).join('\n');
Date.now = realNow;
ok(/Rent<\/b> S\$1,800\.00 — due in 3 days \(2027-01-01\)/.test(dec29) && writes.includes('bill|bill-rent|2027-01|due'),
   "on 29 Dec, January's rent is reminded 3 days ahead, under January's key", dec29 + ' / ' + writes.join(' '));
ok(!/Rent/.test(jan1), 'and on 1 Jan it is not said again', jan1);
sent.length = 0; claimed.clear(); writes.length = 0;
Date.now = () => Date.parse('2026-12-20T00:00:00Z');
r = await post({}, { 'x-pfmt-cron-secret': CRON });
Date.now = realNow;
ok(!/2027-01-01/.test(sent.map(m => m.text).join('\n')) && !writes.some(w => /2027-01/.test(w)),
   "on 20 Dec, January's rent is still outside the lead days (December's own late rent is a separate reminder)", sent.map(m => m.text).join('\n'));
BILLS.splice(0); BILLS.push(...savedBills);

// Every row, not the first 1,000: 1,500 S$1 rows against a S$1,400 budget.
sent.length = 0;
const bulk = Array.from({ length: 1500 }, (_, i) => ({ id: 'b' + i, type: 'expense', amount: 1, description: 'Bulk', category: 'Bulk',
  account: 'DBS Checking', date: '2026-09-0' + (1 + i % 8), currency: 'SGD', transfer_group: null }));
TXNS.push(...bulk);
BUDGETS.push({ id: 'g-bulk', category: 'Bulk', amount: 1400, alert_amount: 1000, currency: 'SGD', rollover: false });
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09' }, { Authorization: 'Bearer good-jwt' });
const bulkText = sent.map(m => m.text).join('\n');
ok(/Bulk<\/b> is over budget — S\$1,500\.00 of S\$1,400\.00/.test(bulkText),
   'with Supabase capping each answer at 1,000 rows, all 1,500 are counted', bulkText);
TXNS.splice(-1500); BUDGETS.pop();

// ── B-42: a row stored with transfer_group '' is spending, as in the app ──
// The app tests !transferGroup, so '' and null are both "not a transfer". A
// S$20 row with '' counts; a S$1,000 transfer leg does not.
sent.length = 0; writes.length = 0;
TXNS.push({ id: 'x-blank', type: 'expense', amount: 20, description: 'Snacks', category: 'Other', account: 'DBS Checking',
            date: '2026-09-05', currency: 'SGD', transfer_group: '' },
          { id: 'x-leg', type: 'expense', amount: 1000, description: 'To savings', category: 'Other', account: 'DBS Checking',
            date: '2026-09-05', currency: 'SGD', transfer_group: 'tg-9' });
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09', category: 'Other', currency: 'SGD' }, { Authorization: 'Bearer good-jwt' });
ok(/S\$420\.00 of S\$440\.00/.test(sent[0]?.text ?? ''), 'a row with transfer_group \'\' counts as spending, a transfer leg does not (S$400 + S$20)', sent[0]?.text);
TXNS.splice(-2);

// ── B-36: an old balance correction is not spending (the alerts agree with the app) ──
// Update balance used to write "Other / Balance correction" with the note
// "Balance updated to …"; the shared rules know it by those three, and by the
// new "Balance correction" category. Neither moves the Other budget.
sent.length = 0; writes.length = 0;
TXNS.push({ id: 'x-oldfix', type: 'expense', amount: 300, description: 'Balance correction', category: 'Other', account: 'DBS Checking',
            date: '2026-09-06', currency: 'SGD', transfer_group: null, notes: 'Balance updated to S$1,200.00' },
          { id: 'x-newfix', type: 'expense', amount: 50, description: 'Balance correction', category: 'Balance correction', account: 'DBS Checking',
            date: '2026-09-06', currency: 'SGD', transfer_group: null, notes: 'Balance updated to S$1,150.00' },
          { id: 'x-real', type: 'expense', amount: 10, description: 'Balance correction', category: 'Other', account: 'DBS Checking',
            date: '2026-09-06', currency: 'SGD', transfer_group: null, notes: 'typed by hand' });
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09', category: 'Other', currency: 'SGD' }, { Authorization: 'Bearer good-jwt' });
ok(/S\$410\.00 of S\$440\.00/.test(sent[0]?.text ?? ''),
   'old and new balance corrections are not Other spending; a row that only looks like one still is (S$400 + S$10)', sent[0]?.text);
TXNS.splice(-3);

// ── B-37: a budget on Investment reads "Investment costs" in the alert ──
sent.length = 0; writes.length = 0;
BUDGETS.push({ id: 'g-inv', category: 'Investment', amount: 100, alert_amount: 80, currency: 'SGD', rollover: false });
TXNS.push({ id: 'x-fee', type: 'expense', amount: 90, description: 'Platform fee', category: 'Investment', account: 'DBS Checking',
            date: '2026-09-07', currency: 'SGD', transfer_group: null });
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09', category: 'Investment', currency: 'SGD' }, { Authorization: 'Bearer good-jwt' });
ok(/<b>Investment costs<\/b> has passed S\$80\.00/.test(sent[0]?.text ?? '') && !/<b>Investment<\/b>/.test(sent[0]?.text ?? ''),
   'the alert names the budget "Investment costs", as the app does', sent[0]?.text);
BUDGETS.pop(); TXNS.pop();

// ── B-39: a payback stops at zero, and the alerts use the app's figure ──
// Gym S$100 in June and July; August S$90 spent and S$200 paid back; S$90 so
// far in September. The app now reads August as S$0 spent (the S$110 extra
// is a refund in net), so "usual" is S$66.67 and S$90 is 35% high. The old
// rule ignored a payback bigger than the spending: August S$90, usual
// S$96.67, and no alert, disagreeing with the app.
sent.length = 0; writes.length = 0;
// v2.8 G5: each visit under half the usual month (S$33.33), so none is a "one payment" left out.
const GYM = [['2026-06-02', 'expense', 25], ['2026-06-03', 'expense', 25], ['2026-06-04', 'expense', 25], ['2026-06-05', 'expense', 25],
             ['2026-07-02', 'expense', 25], ['2026-07-03', 'expense', 25], ['2026-07-04', 'expense', 25], ['2026-07-05', 'expense', 25],
             ['2026-08-02', 'expense', 30], ['2026-08-03', 'expense', 30], ['2026-08-04', 'expense', 30],
             ['2026-08-05', 'payback', 200], ['2026-09-02', 'expense', 30], ['2026-09-03', 'expense', 30], ['2026-09-04', 'expense', 30]]
  .map(([date, type, amount], i) => ({ id: 'gym' + i, type, amount, description: 'Gym', category: 'Gym', account: 'DBS Checking',
                                      date, currency: 'SGD', transfer_group: null }));
TXNS.push(...GYM);
r = await post({ mode: 'check', today: '2026-09-10', month: '2026-09' }, { Authorization: 'Bearer good-jwt' });
ok(r.status === 200 && /<b>Gym<\/b> is running high — S\$90\.00 so far, usually S\$66\.67 by now \(▲35%\)/.test(sent.map(m => m.text).join('\n')),
   'a month paid back more than spent counts as S$0 in "usual", as in the app (S$66.67, not S$96.67)', sent.map(m => m.text).join('\n'));
TXNS.splice(-GYM.length);

// ── B-10: no roll over from a month before the budget existed, in Singapore time ──
// Food S$100 with roll over, made at 00:30 on 1 Sep in Singapore (16:30 on
// 31 Aug in UTC, the server's clock). August had nothing spent, but the
// budget didn't exist then, so September's limit is S$100, not S$200, and
// S$90 is past the automatic 80% alert (S$80).
sent.length = 0; writes.length = 0;
BUDGETS.push({ id: 'g-new', category: 'Food', amount: 100, alert_amount: 0, currency: 'SGD', rollover: true, created_at: '2026-08-31T16:30:00+00:00' });
TXNS.push({ id: 'x-food', type: 'expense', amount: 90, description: 'Groceries', category: 'Food', account: 'DBS Checking',
            date: '2026-09-05', currency: 'SGD', transfer_group: null });
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09', category: 'Food', currency: 'SGD' }, { Authorization: 'Bearer good-jwt' });
ok(/<b>Food<\/b> has passed S\$80\.00 — S\$90\.00 of S\$100\.00/.test(sent[0]?.text ?? ''),
   'a budget made just after midnight on the 1st in Singapore gets no roll over from the month before', sent[0]?.text);
BUDGETS[BUDGETS.length - 1].created_at = '2026-08-30T10:00:00+00:00';   // 30 Aug in Singapore: August did exist
sent.length = 0;
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09', category: 'Food', currency: 'SGD' }, { Authorization: 'Bearer good-jwt' });
ok(!/Food/.test(sent[0]?.text ?? ''), 'made in August, it rolls August\'s unused S$100 over (limit S$200, so S$90 is no alert)', sent[0]?.text);
BUDGETS.pop(); TXNS.pop();

// ── S-04: a server fault is answered in plain words, the detail only logged ──
FAIL_BUDGETS = true;
const realError = console.error; const logged = []; console.error = (...a) => logged.push(a.map(String).join(' '));
r = await post({ mode: 'check', today: '2026-09-09', month: '2026-09' }, { Authorization: 'Bearer good-jwt' });
b = await r.json();
console.error = realError; FAIL_BUDGETS = false;
ok(r.status === 500 && /failed on the server/.test(b.error) && !/budgets|secret_thing|rest\/v1|user_id/.test(b.error),
   'a database fault returns a plain message, with no query or database text', JSON.stringify(b));
ok(logged.some(l => /secret_thing/.test(l)), 'and the detail is logged for the owner', logged.join(' | '));

// ── M-05: alerts go only to the chat linked with a code ──
sent.length = 0;
LINKS = [];
r = await post({ mode: 'test' }, { Authorization: 'Bearer good-jwt' });
b = await r.json();
ok(r.status === 409 && /isn't linked/.test(b.error) && !sent.length, 'M-05 (3): an account with no linked chat gets nothing, and the app is told to link', JSON.stringify(b));
LINKS = [{ user_id: 'u1', chat_id: null }];   // the chat moved to another account
r = await post({ mode: 'test' }, { Authorization: 'Bearer good-jwt' });
ok(r.status === 409 && !sent.length, 'nor does an account whose chat moved to another account');
LINKS = [{ user_id: 'u1', chat_id: '12345' }];
const NSRC = fs.readFileSync(new URL('../supabase/functions/pfmt-notify/index.ts', import.meta.url), 'utf8');
ok(!/telegram_chat_id/.test(NSRC) && !/env\.get\('PFMT_CRON_SECRET'\)/.test(NSRC) && prefsAsked.every(u => !/telegram_chat_id/.test(u)),
   'the typed chat id and PFMT_CRON_SECRET are no longer read');

// ── M-06: the daily run, every linked user, in shards ──
// Seven users with alerts on: six linked (one per first hex digit 0, 3, 7, a,
// c, f), and one not linked; one more linked with alerts off. Each has Rent
// due in two days.
const uid = h => `${h}0000000-0000-4000-8000-000000000000`;
const many = ['0', '3', '7', 'a', 'c', 'f'];
PREFS.push(...many.map(h => ({ user_id: uid(h), currency: 'SGD', notify_budget: false, notify_bills: true, bill_lead_days: 3, display_name: null })),
           { user_id: uid('5'), currency: 'SGD', notify_budget: false, notify_bills: true, bill_lead_days: 3, display_name: null },
           { user_id: uid('9'), currency: 'SGD', notify_budget: false, notify_bills: false, bill_lead_days: 3, display_name: null });
LINKS.push(...many.map(h => ({ user_id: uid(h), chat_id: 'c' + h })), { user_id: uid('9'), chat_id: 'c9' });
sent.length = 0; claimed.clear(); writes.length = 0; usageDeletes.length = 0;
Date.now = () => Date.parse('2026-09-10T01:00:00Z');   // 09:00 in Singapore
const runs = [];
for (let s = 0; s < 4; s++) runs.push(await (await post({ shard: s, shards: 4 }, { 'x-pfmt-cron-secret': CRON })).json());
Date.now = realNow;
const chats = sent.map(m => m.chat_id).sort();
ok(runs.every(x => x.ok && x.shards === 4 && !x.failures.length) && runs.reduce((n, x) => n + x.users, 0) === 7,
   'M-06: four shards cover the seven linked users with alerts on, each once', JSON.stringify(runs));
ok(JSON.stringify(chats) === JSON.stringify(['12345', ...many.map(h => 'c' + h)].sort()) && sent.every(m => /Rent/.test(m.text)),
   'each linked user gets their own reminder, in their own chat; the unlinked user and the one with alerts off get nothing', chats.join(' '));
ok(runs.reduce((n, x) => n + x.sent, 0) === 7, 'and the counts add up, with users run four at a time', JSON.stringify(runs.map(x => x.sent)));
ok(usageDeletes.length === 1 && /pfmt_usage\?bucket=lt\.2026-09-03$/.test(usageDeletes[0]), 'shard 0 clears usage counts older than a week; the others don\'t', usageDeletes.join(' '));
r = await post({ shard: 4, shards: 4 }, { 'x-pfmt-cron-secret': CRON });
ok(r.status === 400 && !sent.slice(7).length, 'a shard out of range runs nobody');
// One user's failure doesn't stop the others.
sent.length = 0; claimed.clear();
const fetchOk = globalThis.fetch;
globalThis.fetch = async (url, init) => String(url).includes('api.telegram.org') && JSON.parse(init.body).chat_id === 'c3'
  ? new Response(JSON.stringify({ ok: false, description: 'Forbidden: bot was blocked by the user' }), { status: 403 }) : fetchOk(url, init);
const quietErr = console.error; console.error = () => {};
Date.now = () => Date.parse('2026-09-10T01:00:00Z');
const whole = await (await post({}, { 'x-pfmt-cron-secret': CRON })).json();
Date.now = realNow; console.error = quietErr; globalThis.fetch = fetchOk;
ok(whole.users === 7 && whole.sent === 6 && whole.failures.length === 1 && /blocked/.test(whole.failures[0]) && sent.length === 6,
   'with no shard given, one call runs everyone; a chat that blocked the bot is reported and the other six still get theirs', JSON.stringify(whole));
PREFS.splice(1); LINKS.splice(1);
// 100 users, each send taking 50 ms: four shards of about 25, each running
// four users at a time, so no call waits on more than a few dozen sends.
const hex = '0123456789abcdef';
for (let i = 0; i < 100; i++) {
  const id = `${hex[i % 16]}${String(i).padStart(7, '0')}-0000-4000-8000-000000000000`;
  PREFS.push({ user_id: id, currency: 'SGD', notify_budget: false, notify_bills: true, bill_lead_days: 3, display_name: null });
  LINKS.push({ user_id: id, chat_id: 'h' + i });
}
sent.length = 0; claimed.clear();
let inFlight = 0, most = 0;
globalThis.fetch = async (url, init) => {
  if (!String(url).includes('api.telegram.org')) return fetchOk(url, init);
  inFlight++; most = Math.max(most, inFlight);
  await new Promise(res => setTimeout(res, 50));
  inFlight--; return fetchOk(url, init);
};
Date.now = () => Date.parse('2026-09-10T01:00:00Z');
const t100 = realNow();
const shards100 = [];
for (let s = 0; s < 4; s++) shards100.push(await (await post({ shard: s, shards: 4 }, { 'x-pfmt-cron-secret': CRON })).json());
const took = realNow() - t100;
Date.now = realNow; globalThis.fetch = fetchOk;
ok(shards100.reduce((n, x) => n + x.users, 0) === 101 && shards100.every(x => x.users <= 30 && !x.failures.length) && sent.length === 101 && most <= 4,
   `M-06: 100 linked users (and u1) split ${shards100.map(x => x.users).join('/')} over four shards, at most four sends at once, every one reminded (${took} ms here)`,
   JSON.stringify(shards100.map(x => [x.users, x.sent, x.failures.length])) + ' most ' + most);
PREFS.splice(1); LINKS.splice(1);

// ── Telegram says "too many at once": wait and send again, once ──
sent.length = 0; tg429 = 1;
r = await post({ mode: 'test' }, { Authorization: 'Bearer good-jwt' });
ok(r.status === 200 && sent.length === 1 && tg429 === 0, 'a 429 from Telegram waits retry_after (≤ 5 s) and sends again');

// ── v2.8 honest figures (Finance Manager, Rulings 1–3, 30 Dec 2026) ──
{
  const keep = { t: TXNS.splice(0), b: BILLS.splice(0), g: BUDGETS.splice(0) };
  const auth = { Authorization: 'Bearer good-jwt' }, text = () => sent.map(m => m.text).join('\n');
  const fresh = () => { sent.length = 0; claimed.clear(); writes.length = 0; };
  // S6: Electricity ~S$96.40, due on the 31st, set up in November, unpaid in December.
  BILLS.push({ id: 'bill-el', name: 'Electricity', amount: 96.4, currency: 'SGD', category: 'Bills', account: null, due_day: 31,
               amount_varies: true, is_active: true, created_at: '2026-11-15T02:00:00Z' });
  fresh();
  r = await post({ mode: 'check', today: '2027-01-01', month: '2027-01' }, auth);
  ok(/🔴 <b>Electricity<\/b> ~S\$96\.40 — 1 day late \(2026-12-31\)/.test(text()) && writes.includes('bill|bill-el|2026-12|overdue'),
     'S6: on 1 Jan, December\'s unpaid Electricity (due 31 Dec) gets one late line, keyed to December', text());
  sent.length = 0;
  r = await post({ mode: 'check', today: '2027-01-02', month: '2027-01' }, auth);
  ok(!/2026-12-31/.test(text()), 'S6: and never a second time', text());
  fresh();
  r = await post({ mode: 'check', today: '2027-01-07', month: '2027-01' }, auth);
  ok(/Electricity<\/b> ~S\$96\.40 — 7 days late \(2026-12-31\)/.test(text()), 'S6: the 7th is still inside the late week', text());
  fresh();
  r = await post({ mode: 'check', today: '2027-01-08', month: '2027-01' }, auth);
  ok(!/2026-12-31/.test(text()) && !writes.some(w => w.includes('|2026-12|')), 'S6: from 8 Jan it is Missed, with no message', text());
  BILLS[0].created_at = '2027-01-03T01:00:00Z'; fresh();
  r = await post({ mode: 'check', today: '2027-01-03', month: '2027-01' }, auth);
  ok(!/2026-12-31/.test(text()) && !writes.some(w => w.includes('|2026-12|')), 'S6: a bill set up on 3 Jan gets no December line', text());
  BILLS[0].created_at = '2026-11-15T02:00:00Z'; BILLS[0].is_active = false; fresh();
  r = await post({ mode: 'check', today: '2027-01-01', month: '2027-01' }, auth);
  ok(!/Electricity/.test(text()), 'S6: a paused bill gets nothing', text());
  BILLS[0].is_active = true; fresh();
  // Finance Manager, ruling 2 on cr-1 SHOULD 1: December's late line clears once a matching payment is in (3 Jan,
  // "Electricity" S$97.10), but not for a row that doesn't match (no name match for a bill whose amount varies).
  TXNS.push({ id: 'el-sp', type: 'expense', amount: 97.1, description: 'SP Group', category: 'Bills', account: 'DBS Checking', date: '2027-01-03', currency: 'SGD', transfer_group: null });
  r = await post({ mode: 'check', today: '2027-01-03', month: '2027-01' }, auth);
  ok(/Electricity<\/b> ~S\$96\.40 — 3 days late \(2026-12-31\)/.test(text()), 'S6: an "SP Group" row on 3 Jan doesn\'t clear December\'s late line (no name match)', text());
  TXNS.splice(0); fresh();
  TXNS.push({ id: 'el-jan', type: 'expense', amount: 97.1, description: 'Electricity', category: 'Bills', account: 'DBS Checking', date: '2027-01-03', currency: 'SGD', transfer_group: null });
  r = await post({ mode: 'check', today: '2027-01-03', month: '2027-01' }, auth);
  ok(!/2026-12-31/.test(text()) && !writes.some(w => w.includes('|2026-12|')), 'S6: once "Electricity" S$97.10 is in on 3 Jan, Telegram sends no December late line', text());
  TXNS.splice(0); fresh();
  TXNS.push({ id: 'el-paid', type: 'expense', amount: 101.2, description: 'SP Electricity', category: 'Bills', account: 'DBS Checking', date: '2026-12-30', currency: 'SGD', transfer_group: null });
  r = await post({ mode: 'check', today: '2027-01-01', month: '2027-01' }, auth);
  ok(!/2026-12-31/.test(text()), 'S6: paid on 30 Dec, nothing is late', text());
  TXNS.splice(0); BILLS.splice(0);

  // G5 (A-M5): rent on the 1st this month and on the 8th last month is one payment, never "running high" (was +50%).
  ['2026-09-01', '2026-10-01', '2026-11-08', '2026-12-01'].forEach((date, i) => TXNS.push({ id: 'rent' + i, type: 'expense', amount: 1800,
    description: 'Room rent', category: 'Rental', account: 'DBS Checking', date, currency: 'SGD', transfer_group: null }));
  fresh();
  r = await post({ mode: 'check', today: '2026-12-07', month: '2026-12' }, auth);
  ok(!/running high/.test(text()), 'G5: one payment of S$1,800 on 1 Dec (8 Nov last month) is not "running high"', text());
  ok(/is_recurring/.test(txnUrls[txnUrls.length - 1] || ''), 'the rows are read with is_recurring, so a repeat\'s own row counts as fixed', txnUrls[txnUrls.length - 1]);
  TXNS.splice(0);

  // Ruling 1: a budget counts the whole month, and its line says how much of that is booked for later.
  BUDGETS.push({ id: 'g-food', category: 'Food', amount: 100, alert_amount: 80, currency: 'SGD', rollover: false });
  TXNS.push({ id: 'f1', type: 'expense', amount: 30, description: 'Lunch', category: 'Food', account: 'DBS Checking', date: '2026-12-05', currency: 'SGD', transfer_group: null },
            { id: 'f2', type: 'expense', amount: 120, description: 'Birthday dinner', category: 'Food', account: 'DBS Checking', date: '2026-12-28', currency: 'SGD', transfer_group: null });
  fresh();
  r = await post({ mode: 'check', today: '2026-12-23', month: '2026-12' }, auth);
  ok(/🔴 <b>Food<\/b> is over budget — S\$150\.00 of S\$100\.00 \(S\$50\.00 over\) \(S\$120\.00 of it scheduled\)/.test(text()),
     'a budget line says how much of its whole-month figure is scheduled', text());
  fresh();
  r = await post({ mode: 'check', today: '2026-12-29', month: '2026-12' }, auth);
  ok(/S\$150\.00 of S\$100\.00 \(S\$50\.00 over\)$/m.test(text()) && !/scheduled/.test(text()), 'once the date has passed, nothing is scheduled', text());
  TXNS.splice(0); BUDGETS.splice(0);
  TXNS.push(...keep.t); BILLS.push(...keep.b); BUDGETS.push(...keep.g);
  sent.length = 0; claimed.clear(); writes.length = 0;
}

// ── M-03: 300 alert checks a day per account ──
const today = new Date(Date.now() + 480 * 60000).toISOString().slice(0, 10);
USAGE[`u1|notify|${today}`] = 300;
sent.length = 0;
r = await post({ mode: 'check' }, { Authorization: 'Bearer good-jwt' });
b = await r.json();
ok(r.status === 429 && /300 alert checks today/.test(b.error) && b.limit === 300 && !sent.length, 'M-03: the 301st check of the day sends nothing and says why', JSON.stringify(b));
USAGE[`u1|notify|${today}`] = 0;

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} — ${pass} checks passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
