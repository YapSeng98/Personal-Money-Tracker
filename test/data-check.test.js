#!/usr/bin/env node
/*
 * Data check (Batch 1b): expenses that may be top-ups (B-37), budgets that
 * probably carry the old bug's S$80 alert (B-41), and Year in review's "Kept"
 * on the Dashboard's N/A rule (B-14).
 *
 * Run:  node test/data-check.test.js
 *
 * Loads the REAL topupFlags(), topupWhyText(), alertBugBudgets() and
 * savingsRateDisplay() out of index.html and checks them against every Listed
 * and Not listed figure in PLAN.md B-37 and B-41, plus the edges of each rule:
 *
 *   (a) a whole account name, any case, unless booked on that account, the
 *       name is a plain word, or the account is closed;
 *   (b) a top-up word, only in Investment;
 *   (c) the first market update 0 to 35 days later, a gain, the expense at
 *       least half of it, the rest within ±10% (Investment) or ±25% (Crypto)
 *       of the balance before the update plus the expense, same currency, one
 *       gain per expense, closest fit first.
 *
 * Nothing here writes anything: the rules only read.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function extract(name) {
  for (const p of [new RegExp(`\\nfunction ${name}\\s*\\(`), new RegExp(`\\nconst ${name}\\s*=`)]) {
    const m = HTML.match(p);
    if (!m) continue;
    const start = m.index + 1;
    const line = HTML.slice(start, HTML.indexOf('\n', start));
    if (line.startsWith('const ') && /;\s*$/.test(line)) return line;
    const brace = HTML.indexOf('{', start);
    let depth = 0;
    for (let i = brace; i < HTML.length; i++) {
      if (HTML[i] === '{') depth++;
      else if (HTML[i] === '}' && --depth === 0) return HTML.slice(start, i + 1);
    }
  }
  throw new Error(`could not find ${name} in index.html`);
}
const NAMES = ['TRANSLATIONS', 't', 'tFill', 'CUR_SYM', 'fmtWithCur', 'PFMT_CLAIMS_CATEGORY', 'pfmtIsFlow', 'PFMT_MARKET_CATEGORY', 'PFMT_CORRECTION_CATEGORY',
  'pfmtAdjustKind', 'pfmtIsEarnOrSpend', 'pfmtPaybackOffsets', 'pfmtNetSpent', 'pfmtPrevMonth', 'pfmtSetUpMonth', 'pfmtDaysInMonth', 'pfmtBudgetSpent', 'pfmtCategorySpentTo',
  'pfmtBudgetRollover', 'pfmtBudgetLimit', 'pfmtAlertAt', 'txnBalanceEffect', 'effectiveBal', 'balanceOn', 'yearReview',
  'SAVINGS_RATE_MAX_MULTIPLE', 'pctText', 'savingsRateDisplay', 'isMarketAccount', 'addDaysStr',
  'TOPUP_WORD_RE', 'TOPUP_PLAIN_NAMES', 'TOPUP_GAIN_DAYS', 'TOPUP_GAIN_CATS', 'topupFlags', 'topupWhyText', 'alertBugBudgets'];
const state = { currency: 'SGD', language: 'en', transactions: [], accounts: [] };
const API = new Function('state', NAMES.map(extract).join('\n') + `; return {${NAMES.join(',')}};`)(state);

let failed = 0, passed = 0;
function ok(cond, label, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); return; }
  failed++;
  console.log(`  FAIL  ${label}${detail ? '\n        ' + detail : ''}`);
}
const group = name => console.log('\n' + name);

let nid = 0;
const row = o => Object.assign({ id: 'r' + (++nid), type: 'expense', category: 'Investment', description: '', notes: '', currency: 'MYR' }, o);
const gain = (account, amount, date, cur = 'MYR') => row({ type: 'income', category: 'Gain/Loss', description: 'Market gain', account, amount, date, currency: cur, notes: 'Balance updated to …' });
const loss = (account, amount, date, cur = 'MYR') => row({ type: 'expense', category: 'Gain/Loss', description: 'Market loss', account, amount, date, currency: cur, notes: 'Balance updated to …' });
const acct = (name, type, currency, balance = 0, extra = {}) => Object.assign({ id: 'a-' + name, name, type, currency, balance }, extra);
// The book as the app would hold it: state follows, because balanceOn reads it.
function flags(txns, accounts, confirmed) {
  state.transactions = txns; state.accounts = accounts;
  return API.topupFlags(txns, accounts, confirmed || [], 'SGD');
}
const flagOf = (list, x) => list.find(f => f.t === x);
const rules = (list, x) => { const f = flagOf(list, x); return f ? f.why.map(w => w.rule).join('') : ''; };

const DBS = acct('DBS', 'Checking', 'SGD', 5000), MAYBANK = acct('Maybank', 'Savings', 'MYR', 20000);

group('Listed (PLAN.md B-37)');
{
  const ken = acct('KenTrade', 'Investment', 'MYR', 0);
  const x = row({ description: 'Top up KenTrade', amount: 1000, account: 'DBS', currency: 'SGD', date: '2026-12-03' });
  const f = flags([x], [DBS, MAYBANK, ken]);
  const a = flagOf(f, x) && flagOf(f, x).why.find(w => w.rule === 'a');
  ok(a && a.account === 'KenTrade', '"Top up KenTrade" S$1,000 from DBS names your account KenTrade');
  ok(a && API.topupWhyText(a) === 'Mentions your account KenTrade.', 'its reason line reads "Mentions your account KenTrade."', a && API.topupWhyText(a));
}
{
  const x = row({ description: 'Moomoo deposit', amount: 2000, account: 'Maybank', date: '2026-12-03' });
  const f = flags([x], [DBS, MAYBANK]);
  const b = flagOf(f, x) && flagOf(f, x).why.find(w => w.rule === 'b');
  ok(b && b.word === 'deposit' && API.topupWhyText(b) === 'Says “deposit” in an Investment expense.', '"Moomoo deposit" RM2,000 in Investment says deposit', b && API.topupWhyText(b));
}
{
  const ken = acct('KenTrade', 'Investment', 'MYR', 10000);
  const x = row({ description: 'Fund', amount: 5000, account: 'Maybank', date: '2026-12-02' });
  const g = gain('KenTrade', 4950, '2026-12-30');
  const f = flags([x, g], [DBS, MAYBANK, ken]);
  const c = flagOf(f, x) && flagOf(f, x).why.find(w => w.rule === 'c');
  ok(c && c.days === 28 && Math.abs(c.share - (-50 / 15000)) < 1e-12, 'KenTrade at RM10,000, "Fund" RM5,000 on 2 Dec, a RM4,950 gain on 30 Dec: listed, −50 ÷ 15,000', JSON.stringify(c));
  ok(c && API.topupWhyText(c) === 'Your next update on KenTrade, 28 days later, gained RM4,950.00, which matches this RM5,000.00 with a −0.33% market move.',
     'its reason line has the figures', c && API.topupWhyText(c));
  state.language = 'zh';
  ok(c && API.topupWhyText(c) === '28 天后你在 KenTrade 的下一次余额更新增加了 RM4,950.00，与这笔 RM5,000.00 相符，市场变动为 −0.33%。', 'and in Chinese', c && API.topupWhyText(c));
  state.language = 'en';
}
{
  const ken = acct('KenTrade', 'Investment', 'MYR', 50000);
  const x = row({ description: 'Deposit', category: 'Other', amount: 5000, account: 'Maybank', date: '2026-11-10' });
  const g = gain('KenTrade', 5550, '2026-11-30');
  const f = flags([x, g], [DBS, MAYBANK, ken]);
  const c = flagOf(f, x) && flagOf(f, x).why.find(w => w.rule === 'c');
  ok(rules(f, x) === 'c' && Math.abs(c.share - 0.01) < 1e-12, 'KenTrade at RM50,000, "Deposit" RM5,000 in Other, a RM5,550 gain: listed at +1.0% of RM55,000 (not (b): Other)', rules(f, x));
  ok(c && API.topupWhyText(c).endsWith('with a +1.00% market move.'), 'a gain over the expense shows a + sign', c && API.topupWhyText(c));
}
{
  const ken = acct('KenTrade', 'Investment', 'MYR', 0);
  const x = row({ description: 'Fund', amount: 5000, account: 'Maybank', date: '2026-12-02' });
  const f = flags([x, gain('KenTrade', 4800, '2026-12-20')], [MAYBANK, ken]);
  const c = flagOf(f, x) && flagOf(f, x).why[0];
  ok(c && c.rule === 'c' && Math.abs(c.share + 0.04) < 1e-12, '"Fund" RM5,000 into a new KenTrade, a RM4,800 gain: listed at −4.0%', JSON.stringify(c));
}

group('Not listed (PLAN.md B-37)');
{
  const ken = acct('KenTrade', 'Investment', 'MYR', 10000), crypto = acct('Crypto', 'Crypto', 'MYR', 3000);
  const ez = row({ description: 'EZ-Link Top-Up', category: 'Transport', amount: 20, account: 'DBS', currency: 'SGD', date: '2026-12-01' });
  const fee = row({ description: 'KenTrade platform fee', amount: 12, account: 'KenTrade', date: '2026-12-05' });
  const course = row({ description: 'Crypto course', category: 'Education', amount: 300, account: 'Maybank', date: '2026-12-06' });
  // A small gain two days after the fee: it would "explain" the fee if (c)
  // looked at rows booked inside KenTrade itself.
  const f = flags([ez, fee, course, gain('KenTrade', 20, '2026-12-07')], [DBS, MAYBANK, ken, crypto]);
  ok(!flagOf(f, ez), '"EZ-Link Top-Up" S$20 in Transport (top-up words count only in Investment)');
  ok(!flagOf(f, fee), '"KenTrade platform fee" RM12 booked on KenTrade, even with a RM20 gain two days later', rules(f, fee));
  ok(!flagOf(f, course), '"Crypto course" RM300 in Education, with an account named Crypto (a plain word)', rules(f, course));
}
{
  const ken = acct('KenTrade', 'Investment', 'MYR', 0);
  const x = row({ description: 'Fund', amount: 5000, account: 'Maybank', date: '2026-12-02' });
  ok(!flagOf(flags([x, gain('KenTrade', 2000, '2026-12-20')], [MAYBANK, ken]), x), '"Fund" RM5,000 with a RM2,000 gain: the rest is −60%');
}
{
  const ken = acct('KenTrade', 'Investment', 'MYR', 10000);
  const x = row({ description: 'Groceries', category: 'Groceries', amount: 200, account: 'Maybank', date: '2026-12-02' });
  ok(!flagOf(flags([x, gain('KenTrade', 900, '2026-12-20')], [MAYBANK, ken]), x), '"Groceries" RM200 before a RM900 KenTrade gain: wrong category, and under half');
  const y = row({ description: 'Fund', category: 'Other', amount: 400, account: 'Maybank', date: '2026-12-02' });
  ok(!flagOf(flags([y, gain('KenTrade', 900, '2026-12-20')], [MAYBANK, ken]), y), 'RM400 in Other before a RM900 gain: under half the gain');
}
{
  const ken = acct('KenTrade', 'Investment', 'MYR', 10000);
  const x = row({ description: 'Fund', amount: 5000, account: 'DBS', currency: 'SGD', date: '2026-12-02' });
  ok(!flagOf(flags([x, gain('KenTrade', 4950, '2026-12-30')], [DBS, ken]), x), 'an SGD expense matched only by an MYR gain');
}

group('(a) whole names, any case');
{
  const ken = acct('KenTrade', 'Investment', 'MYR'), sp = acct('S&P 500 (ETF)', 'Investment', 'USD'), ken2 = acct('Ken', 'Investment', 'MYR');
  const gold = acct('Gold', 'Investment', 'SGD'), old = acct('Tiger', 'Investment', 'USD', 0, { isActive: false }), cash = acct('Wallet', 'Cash', 'SGD');
  const books = [DBS, ken, sp, ken2, gold, old, cash];
  const cases = [
    ['top up kentrade', 'a', 'in lower case'],
    ['KENTRADE', 'a', 'in capitals'],
    ['KenTrades', '', 'not inside a longer word'],
    ['to KenTrade.', 'a', 'next to punctuation'],
    ['buy S&P 500 (ETF) units', 'a', 'a name with & and brackets'],
    ['Gold necklace', '', 'a plain-word name (Gold) never counts'],
    ['Tiger', '', 'a closed account never counts'],
    ['Wallet refill', '', 'a Cash account never counts'],
  ];
  cases.forEach(([desc, want, label]) => {
    const x = row({ description: desc, category: 'Shopping', amount: 50, account: 'DBS', currency: 'SGD', date: '2026-12-01' });
    ok(rules(flags([x], books), x) === want, `"${desc}": ${label}`, rules(flags([x], books), x));
  });
  const n = row({ description: 'Shopping', notes: 'sent to KenTrade', category: 'Shopping', amount: 50, account: 'DBS', currency: 'SGD', date: '2026-12-01' });
  ok(rules(flags([n], books), n) === 'a', 'the note counts as well as the description');
}

group('(b) top-up words, Investment only');
['top up', 'top-up', 'TopUp', 'Deposit', 'transfer to', '充值', '入金'].forEach(w => {
  const x = row({ description: 'Broker ' + w, amount: 100, account: 'DBS', currency: 'SGD', date: '2026-12-01' });
  ok(rules(flags([x], [DBS]), x) === 'b', `"${w}" in Investment`);
});
['Laptop upgrade', 'Desktop update', 'Deposits app', 'Stop-up valve', 'Pretransfer tool'].forEach(d => {
  const x = row({ description: d, amount: 100, account: 'DBS', currency: 'SGD', date: '2026-12-01' });
  ok(!flagOf(flags([x], [DBS]), x), `"${d}" in Investment: the words count only as whole words (Finance)`, rules(flags([x], [DBS]), x));
});
{
  const x = row({ description: '账户充值', amount: 100, account: 'DBS', currency: 'SGD', date: '2026-12-01' });
  const f = flagOf(flags([x], [DBS]), x);
  ok(f && f.why[0].word === '充值', '充值 inside Chinese text still counts (as Telegram reads it)');
}
{
  const x = row({ description: 'Broker deposit', category: 'Shopping', amount: 100, account: 'DBS', currency: 'SGD', date: '2026-12-01' });
  ok(!flagOf(flags([x], [DBS]), x), 'the same words in another category are not listed');
  const inc = row({ type: 'income', description: 'deposit', amount: 100, account: 'DBS', currency: 'SGD', date: '2026-12-01' });
  const pb = row({ type: 'payback', description: 'deposit', amount: 100, account: 'DBS', currency: 'SGD', date: '2026-12-01' });
  const leg = row({ description: 'top up', amount: 100, account: 'DBS', currency: 'SGD', date: '2026-12-01', transferGroup: 'g1' });
  const f = flags([inc, pb, leg], [DBS]);
  ok(!flagOf(f, inc) && !flagOf(f, pb) && !flagOf(f, leg), 'income, paybacks and transfer legs are never listed');
}

group('(c) the window, the first update, one gain each');
{
  const ken = acct('KenTrade', 'Investment', 'MYR', 10000);
  const at = (d, desc = 'Fund') => row({ description: desc, amount: 5000, account: 'Maybank', date: d });
  const same = at('2026-12-02');
  let f = flags([same, gain('KenTrade', 4950, '2026-12-02')], [MAYBANK, ken]);
  ok(flagOf(f, same) && API.topupWhyText(flagOf(f, same).why[0]).includes('KenTrade, the same day, gained'), 'an update the same day counts, and says "the same day"');
  const next = at('2026-12-01');
  f = flags([next, gain('KenTrade', 4950, '2026-12-02')], [MAYBANK, ken]);
  ok(flagOf(f, next) && API.topupWhyText(flagOf(f, next).why[0]).includes('KenTrade, 1 day later, gained'), '"1 day later"');
  const d35 = at('2026-12-01');
  ok(!!flagOf(flags([d35, gain('KenTrade', 4950, '2027-01-05')], [MAYBANK, ken]), d35), '35 days later still counts');
  const d36 = at('2026-12-01');
  ok(!flagOf(flags([d36, gain('KenTrade', 4950, '2027-01-06')], [MAYBANK, ken]), d36), '36 days later does not');
  const before = at('2026-12-10');
  ok(!flagOf(flags([before, gain('KenTrade', 4950, '2026-12-09')], [MAYBANK, ken]), before), 'an update before the expense does not');
  const first = at('2026-12-01');
  ok(!flagOf(flags([first, loss('KenTrade', 30, '2026-12-05'), gain('KenTrade', 4950, '2026-12-20')], [MAYBANK, ken]), first),
     'only the first update counts: a loss first means no match, whatever comes after');
  const correction = row({ type: 'expense', category: 'Other', description: 'Balance correction', notes: 'Balance updated to RM1.00', amount: 5000, account: 'Maybank', date: '2026-12-01' });
  f = flags([correction, gain('KenTrade', 4950, '2026-12-20')], [MAYBANK, ken]);
  ok(!flagOf(f, correction), 'a balance correction (old or new) is never listed');
}
{
  // Known gap: two top-ups before one update. One gain explains one expense.
  const ken = acct('KenTrade', 'Investment', 'MYR', 10000);
  const x1 = row({ description: 'Fund', amount: 2500, account: 'Maybank', date: '2026-12-01' });
  const x2 = row({ description: 'Fund', amount: 4900, account: 'Maybank', date: '2026-12-03' });
  const f = flags([x1, x2, gain('KenTrade', 4950, '2026-12-20')], [MAYBANK, ken]);
  ok(!flagOf(f, x1) && rules(f, x2) === 'c', 'one gain explains one expense: the closer fit (RM4,900 of RM4,950) wins');
  const k2 = acct('Moomoo', 'Investment', 'MYR', 10000);
  const y1 = row({ description: 'Fund', amount: 5000, account: 'Maybank', date: '2026-12-01' });
  const y2 = row({ description: 'Fund', amount: 3000, account: 'Maybank', date: '2026-12-01' });
  const g = flags([y1, y2, gain('KenTrade', 4950, '2026-12-20'), gain('Moomoo', 3020, '2026-12-21')], [MAYBANK, ken, k2]);
  const c1 = flagOf(g, y1) && flagOf(g, y1).why[0], c2 = flagOf(g, y2) && flagOf(g, y2).why[0];
  ok(c1 && c2 && c1.account === 'KenTrade' && c2.account === 'Moomoo', 'two gains on two accounts each explain their own expense', JSON.stringify([c1, c2]));
}
{
  const coin = acct('Binance', 'Crypto', 'USDT', 0), ken = acct('KenTrade', 'Investment', 'USDT', 0);
  const x = row({ description: 'Fund', amount: 1000, account: 'Wise', currency: 'USDT', date: '2026-12-01' });
  ok(rules(flags([x, gain('Binance', 800, '2026-12-10', 'USDT')], [coin]), x) === 'c', 'Crypto allows ±25%: −20% is listed');
  ok(!flagOf(flags([x, gain('KenTrade', 800, '2026-12-10', 'USDT')], [ken]), x), 'Investment allows ±10%: −20% is not');
  ok(!flagOf(flags([x, gain('Binance', 740, '2026-12-10', 'USDT')], [coin]), x), 'Crypto past ±25% (−26%) is not');
}

group('"It\'s a cost, don\'t ask again"');
{
  const ken = acct('KenTrade', 'Investment', 'MYR', 10000);
  const x = row({ description: 'Top up KenTrade', amount: 5000, account: 'Maybank', date: '2026-12-02' });
  const y = row({ description: 'Fund', amount: 4900, account: 'Maybank', date: '2026-12-03' });
  const g = gain('KenTrade', 4950, '2026-12-20');
  ok(!flagOf(flags([x, y, g], [MAYBANK, ken], [String(x.id)]), x), 'a row marked as a cost is not listed');
  ok(rules(flags([x, y, g], [MAYBANK, ken], [x.id]), y) === 'c', 'and it no longer takes a gain another expense matches');
}

group('B-41: budgets that probably carry the old S$80 alert');
{
  const b480 = { id: 'b1', category: 'Food & Drink', amount: 480, alertAmount: 80, currency: 'SGD' };
  const b100 = { id: 'b2', category: 'Transport', amount: 100, alertAmount: 80, currency: 'SGD' };
  const b500 = { id: 'b3', category: 'Shopping', amount: 500, alertAmount: 400, currency: 'SGD' };
  const b384 = { id: 'b4', category: 'Bills', amount: 480, alertAmount: 384, currency: 'SGD' };
  const auto = { id: 'b5', category: 'Health', amount: 480, alertAmount: 0, currency: 'SGD' };
  const myr = { id: 7, category: 'Investment', amount: 480, alertAmount: '80', currency: 'MYR' };
  const list = API.alertBugBudgets([b480, b100, b500, b384, auto, myr], []);
  ok(list.includes(b480), 'S$80 on S$480 is listed');
  ok(!list.includes(b100), 'S$80 on S$100 is not (80% of 100 is 80)');
  ok(!list.includes(b500) && !list.includes(b384), 'S$400 on S$500, and S$384 on S$480, are not');
  ok(!list.includes(auto), 'an automatic alert (0) is not');
  ok(list.includes(myr), 'an 80 read back as text counts too');
  ok(!API.alertBugBudgets([b480, myr], ['b1', '7']).length, '"Keep" (ids kept as text) takes them off the list');
  state.transactions = [];
  const at = API.pfmtAlertAt(Object.assign({}, b480, { alertAmount: 0 }), API.pfmtBudgetLimit(b480, [], '2026-12', 'SGD'));
  ok(at === 384, '"Set to automatic" warns at 80% of the limit: S$384.00', at);
  const roll = Object.assign({}, b480, { rollover: true });
  const atRoll = API.pfmtAlertAt(Object.assign({}, roll, { alertAmount: 0 }), API.pfmtBudgetLimit(roll, [], '2026-12', 'SGD'));
  ok(atRoll === 768, 'with roll over and nothing spent last month, 80% of S$960: S$768.00', atRoll);
  ok(API.tFill('dc_alert_why', { category: 'Food & Drink', alert: API.fmtWithCur(80, 'SGD'), limit: API.fmtWithCur(480, 'SGD') })
     === 'Food & Drink: alert set to S$80.00 on a S$480.00 budget, probably from an old bug.', 'the reason line');
}

group('B-14: Year in review "Kept" on the Dashboard\'s rule');
{
  const d = API.savingsRateDisplay({ inc: 522, exp: 3026, savingsRate: Math.round((522 - 3026) / 522 * 1000) / 10 });
  ok(d.text === 'N/A' && d.note === 'spent 6× income', 'MYR income RM522, spending RM3,026: N/A, spent 6× income', JSON.stringify(d));
  // USDT: 821.80 came in, of which an 805.00 market gain is not income (B-36).
  const accs = [acct('Binance', 'Crypto', 'USDT', 0)];
  const txns = [
    row({ type: 'income', category: 'Salary', description: 'Bounty', amount: 16.8, account: 'Binance', currency: 'USDT', date: '2026-03-01' }),
    gain('Binance', 805, '2026-06-30', 'USDT'),
    row({ category: 'Shopping', description: 'Gift card', amount: 100, account: 'Binance', currency: 'USDT', date: '2026-04-01' }),
  ];
  state.transactions = txns; state.accounts = accs;
  const x = API.yearReview(txns, accs, 2026, '2026-12-08', 'SGD').byCur.USDT;
  const show = API.savingsRateDisplay({ inc: x.income, exp: x.spent, savingsRate: x.kept === null ? 0 : x.kept });
  ok(x.income === 16.8 && x.spent === 100, 'USDT: the market gain stays out of income (16.8) and spending (100)', JSON.stringify([x.income, x.spent]));
  ok(show.text === 'N/A', 'so Kept reads N/A, not −495.2%', JSON.stringify(show));
  const fine = API.savingsRateDisplay({ inc: 1000, exp: 750, savingsRate: 25 });
  ok(fine.text === '25.0%', 'a normal year still shows its rate');
  const none = API.savingsRateDisplay({ inc: 0, exp: 50, savingsRate: 0 });
  ok(none.text === 'N/A' && none.note === 'no income recorded', 'spending with no income: N/A, no income recorded');
}

console.log(`\n${failed ? 'FAIL' : 'PASS'} — ${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
