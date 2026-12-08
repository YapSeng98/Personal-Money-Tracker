#!/usr/bin/env node
/*
 * Invariant tests for the money maths in index.html.
 *
 * Run:  node test/budget-invariants.test.js
 *
 * These load the REAL functions out of index.html rather than copies, so the
 * tests fail if the shipped code drifts. They exist because of a bug where a
 * payback larger than the month's spending made net spend negative, and the
 * budget card then rendered "-S$87.36 spent of S$440.00 / -20% (S$527.36
 * left)" over a FULL green bar — a negative CSS width is dropped by the
 * browser, "left" exceeded the whole budget, and the minus sign was swallowed
 * by fmtWithCur's Math.abs. Meanwhile the Transactions page for the same
 * filter plainly listed S$40.84 of spending.
 *
 * The rules being protected:
 *   1. A budget figure is never negative.
 *   2. A budget never reports more spent than the Transactions list shows.
 *   3. A bar width is always a usable 0-100%.
 *   4. "Left" never exceeds the budget, and rollover never exceeds it either.
 *   5. Nothing is ever NaN.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// ── lift the real functions out of the page ────────────────────────────────
function extract(name) {
  for (const p of [new RegExp(`\\nfunction ${name}\\s*\\(`), new RegExp(`\\nconst ${name}\\s*=`)]) {
    const m = HTML.match(p);
    if (!m) continue;
    const start = m.index + 1;
    const brace = HTML.indexOf('{', start);
    // A plain `const X = ...;` with no body of its own ends at its semicolon.
    const semi = HTML.indexOf(';', start);
    if (semi !== -1 && (brace === -1 || semi < brace)) return HTML.slice(start, semi + 1);
    if (HTML.slice(start, brace).includes('=>') &&
        /^const [^=]+=\s*[^{]*=>[^{]/.test(HTML.slice(start))) {
      return HTML.slice(start, HTML.indexOf(';', start) + 1);
    }
    let depth = 0;
    for (let i = brace; i < HTML.length; i++) {
      if (HTML[i] === '{') depth++;
      else if (HTML[i] === '}' && --depth === 0) return HTML.slice(start, i + 1);
    }
  }
  throw new Error(`could not find ${name}() in index.html`);
}

const NAMES = ['pfmtMatchBills', 'PFMT_CLAIMS_CATEGORY', 'pfmtIsFlow', 'PFMT_MARKET_CATEGORY', 'PFMT_CORRECTION_CATEGORY', 'pfmtAdjustKind', 'pfmtIsEarnOrSpend', 'pfmtPaybackOffsets', 'pfmtNetSpent', 'pfmtCategoryLabel', 'spendCatName', 'pfmtPrevMonth', 'pfmtSetUpMonth',
  'pfmtDaysInMonth', 'pfmtBudgetSpent', 'pfmtCategorySpentTo', 'pfmtBudgetRollover', 'pfmtBudgetLimit',
  'CLAIMS_CATEGORY', 'paybackOffsets', 'trendTotals', 'monthlyInOut', 'summaryMonthKeys', 'isFlow', 'legsByGroup', 'transferPartner', 'isCrossCurrencyLeg', 'isAssetGroup', 'sortTxnsDesc', 'getMonthTxns',
  'localYM', 'localDateStr', 'daysInMonth', 'daysSoFarIn', 'countEvents', 'curStats',
  'getBudgetSpent', 'getBudgetPayback', 'prevMonthKey', 'getBudgetRollover',
  'getBudgetLimit', 'isBudgetOver', 'effectiveBal',
  'parseTxnSearch', 'txnMatchesSearch',
  'monthFlowData', 'txnBalanceEffect', 'stmtKind', 'monthsBetween', 'buildStatement', 'stmtNum', 'crc32',
  'stmtMonthEnd', 'netWorthSeries', 'niceTicks',
  'addDaysStr', 'recurDate', 'recurNextAfter', 'recurHalfWindow', 'recurAlreadyEntered'];

const state = { currency: 'SGD', filterMonth: '2026-09', transactions: [], budgets: [], goals: [], accounts: [] };
// legsByGroup()'s cache lives in these page-level variables.
const src = 'let _legIndex = null, _legIndexOf = null, _legIndexLen = -1, _legIndexVer = -1, _txnVersion = 0;\n' +
  NAMES.map(extract).join('\n');
const API = new Function('state', 'console', src + `; return {${NAMES.join(',')}};`)(state, console);

const pfmtMatch = (bills, txns) => API.pfmtMatchBills(bills, txns, '2026-09', 'SGD');

// ── tiny assertion harness ─────────────────────────────────────────────────
let failed = 0, passed = 0;
const near = (a, b) => Math.abs(a - b) < 0.005;
function ok(cond, label, detail) {
  if (cond) { passed++; return; }
  failed++;
  console.log(`  FAIL  ${label}${detail ? '\n        ' + detail : ''}`);
}
function group(name) { console.log('\n' + name); }

const txn = (o) => Object.assign({
  type: 'expense', amount: 0, description: '', category: 'Other',
  account: 'A', date: '2026-09-10', notes: '', currency: 'SGD',
  transferGroup: '', transferPeer: '',
}, o);

/**
 * Drives one month of a category through the real functions and asserts every
 * invariant the budget card depends on.
 */
function checkBudget(label, { rows, amount, alertPct = 80, rollover = false, expectSpent }) {
  state.transactions = rows;
  state.budgets = [{ id: 'b1', category: 'Other', amount, spent: 0, alertPct, currency: 'SGD', rollover }];
  const b = state.budgets[0];

  const spent = API.getBudgetSpent('Other', 'SGD');
  const limit = API.getBudgetLimit(b);
  const roll  = API.getBudgetRollover(b);

  // what the Transactions page lists for the same filter (expenses, this month)
  const listed = rows
    .filter(t => t.type === 'expense' && !t.transferGroup && t.date.startsWith('2026-09') && t.category === 'Other')
    .reduce((s, t) => s + t.amount, 0);

  // exactly the arithmetic the card performs
  const pctReal  = limit > 0 ? (spent / limit) * 100 : 0;
  const barWidth = Math.max(0, Math.min(pctReal, 100));
  const left     = Math.min(limit, limit - spent);

  if (expectSpent !== undefined) {
    ok(near(spent, expectSpent), `${label}: spent`, `got ${spent}, expected ${expectSpent}`);
  }
  ok(spent >= 0,                  `${label}: spent is never negative`, `got ${spent}`);
  ok(spent <= listed + 0.005,     `${label}: budget never claims more than the Transactions list`,
                                  `budget ${spent} vs listed ${listed}`);
  ok(barWidth >= 0 && barWidth <= 100, `${label}: bar width usable`, `got ${barWidth}%`);
  ok(left <= limit + 0.005,       `${label}: "left" never exceeds the budget`, `left ${left} vs limit ${limit}`);
  ok(roll >= 0 && roll <= b.amount + 0.005, `${label}: rollover within the budget`, `got ${roll}`);
  ok([spent, limit, pctReal, barWidth, left, roll].every(n => !Number.isNaN(n)), `${label}: no NaN`);
}

group('Budgets — paybacks, the case that broke production');
checkBudget('plain spending', {
  rows: [txn({ amount: 75.39 })], amount: 160, expectSpent: 75.39,
});
checkBudget('over budget', {
  rows: [txn({ amount: 500 })], amount: 160, expectSpent: 500,
});
checkBudget('same-month split (100 out, 60 back) still nets', {
  rows: [txn({ amount: 100 }), txn({ type: 'payback', amount: 60 })],
  amount: 440, expectSpent: 40,
});
checkBudget('payback settles the month exactly', {
  rows: [txn({ amount: 50 }), txn({ type: 'payback', amount: 50 })],
  amount: 440, expectSpent: 0,
});
// The regression: a payback bigger than this month's spend must never drive
// the budget below zero. Filed under Other (not Claims), it clears the month's
// S$40.84 and the extra is a refund in net (B-39: 0, was 40.84). A real claim
// filed under Claims stays neutral and never touches a budget.
checkBudget('payback for an earlier month exceeds this month\'s spend', {
  rows: [txn({ amount: 30.84, description: 'CLAUDE Monthly' }),
         txn({ amount: 10, description: 'Income tax charge' }),
         txn({ type: 'payback', amount: 128.20, description: 'Claim for Jun' })],
  amount: 440, expectSpent: 0,
});
checkBudget('a claim (Claims) never lowers a budget', {
  rows: [txn({ amount: 30.84, description: 'CLAUDE Monthly' }),
         txn({ type: 'payback', category: 'Claims', amount: 128.20, description: 'Claim for Jun' })],
  amount: 440, expectSpent: 30.84,
});
checkBudget('payback with no spending at all', {
  rows: [txn({ type: 'payback', amount: 300 })], amount: 440, expectSpent: 0,
});
checkBudget('transfer legs never count as spending', {
  rows: [txn({ amount: 1000, transferGroup: 'tg_1', transferPeer: 'B' })],
  amount: 440, expectSpent: 0,
});

group('Budget rollover cap');
{
  // Last month ran a big payback; the unused amount must not inflate this
  // month's limit beyond the budget that was actually set.
  state.transactions = [txn({ amount: 5, date: '2026-08-05' }),
                        txn({ type: 'payback', amount: 500, date: '2026-08-06' })];
  const b = { id: 'b1', category: 'Other', amount: 440, alertPct: 80, currency: 'SGD', rollover: true };
  state.budgets = [b];
  const roll = API.getBudgetRollover(b, '2026-09');
  ok(roll >= 0 && roll <= b.amount + 0.005, 'rollover stays within the budget', `got ${roll}`);
  ok(API.getBudgetLimit(b, '2026-09') <= b.amount * 2 + 0.005, 'limit stays sane', 'rollover doubled the budget');
}

group('Goal bars');
for (const g of [
  { name: 'normal',       target: 8000,  current: 1400.05 },
  { name: 'achieved',     target: 100,   current: 250 },
  { name: 'empty',        target: 10000, current: 0 },
  { name: 'gone negative',target: 10000, current: -250 },   // linked account overdrawn
  { name: 'zero target',  target: 0,     current: 500 },
]) {
  const pct = g.target > 0 ? Math.max(0, Math.min((g.current / g.target) * 100, 100)) : 0;
  ok(pct >= 0 && pct <= 100 && !Number.isNaN(pct), `goal "${g.name}" bar usable`, `got ${pct}%`);
}

group('Account allocation bars');
for (const [label, bal, total] of [['normal', 500, 1000], ['net debt', -500, 1000], ['zero total', 100, 0]]) {
  const pct = total > 0 ? Math.max(0, (bal / total * 100)) : 0;
  ok(pct >= 0 && !Number.isNaN(pct), `allocation "${label}" bar usable`, `got ${pct}%`);
}

group('Dashboard KPIs survive a payback-heavy month');
{
  state.transactions = [
    txn({ type: 'income', amount: 4001.60, category: 'Salary', date: '2026-09-01' }),
    txn({ amount: 40.84 }),
    txn({ type: 'payback', amount: 128.20 }),
  ];
  const st = API.curStats('SGD', state.transactions, '2026-09');
  ok(!Number.isNaN(st.inc) && !Number.isNaN(st.exp) && !Number.isNaN(st.net), 'KPIs are numbers');
  ok(st.avgDaily >= 0, 'average daily spend is never negative', `got ${st.avgDaily}`);
  // curStats used to net every payback straight into one running total with no
  // floor — unlike pfmtBudgetSpent, which explicitly clamps (see this file's
  // header). A payback (S$128.20) bigger than the month's only spend (S$40.84)
  // drove exp to -87.36, and fmtWithCur()'s Math.abs() then rendered that
  // negative "gain" as an ordinary-looking S$87.36 EXPENSE on the dashboard.
  ok(st.exp >= 0, 'the Expenses tile never goes negative, even when a payback outweighs the month', `got ${st.exp}`);
}


// ── Financial structure audit ──────────────────────────────────────────────
// The app keeps two separate ledgers and they must not contaminate each other:
//   cash ledger  (effectiveBal) — every movement of money counts
//   P&L  ledger  (curStats)     — only what you actually earned or spent
// Money that merely moves (a transfer between your own accounts, funding a
// holding, a work claim coming back) must move the cash ledger and leave the
// P&L alone, or a month reports spending that never happened.
const acct = (name, balance, currency = 'SGD') => ({ name, type: 'Savings', institution: '', balance, currency, isActive: true });
function scenario(accounts, transactions) {
  state.accounts = accounts; state.transactions = transactions; state.budgets = [];
}
const netWorth = (cur) => state.accounts.filter(a => a.currency === cur)
  .reduce((s, a) => s + API.effectiveBal(a), 0);

group('Financial structure — cash ledger vs P&L ledger');
{
  // 1. Same-currency transfer: money moves, wealth does not, P&L untouched.
  scenario([acct('A', 1000), acct('B', 0)], [
    txn({ type: 'expense', amount: 100, account: 'A', category: 'Transfer', transferGroup: 'tg_1', transferPeer: 'B' }),
    txn({ type: 'income',  amount: 100, account: 'B', category: 'Transfer', transferGroup: 'tg_1', transferPeer: 'A' }),
  ]);
  const st = API.curStats('SGD', state.transactions, '2026-09');
  ok(near(netWorth('SGD'), 1000), 'transfer leaves net worth unchanged', `got ${netWorth('SGD')}`);
  ok(near(API.effectiveBal(state.accounts[0]), 900) && near(API.effectiveBal(state.accounts[1]), 100),
     'transfer moves both account balances', `A=${API.effectiveBal(state.accounts[0])} B=${API.effectiveBal(state.accounts[1])}`);
  ok(near(st.inc, 0) && near(st.exp, 0), 'transfer is not income or spending', `inc=${st.inc} exp=${st.exp}`);

  // 2. Funding a holding out of an account: same rule.
  scenario([acct('Bank', 1000), acct('Broker', 0)], [
    txn({ type: 'expense', amount: 300, account: 'Bank',   category: 'Investment', transferGroup: 'ag_1', transferPeer: 'Broker' }),
    txn({ type: 'asset',   amount: 300, account: 'Broker', category: 'Investment', transferGroup: 'ag_1', transferPeer: 'Bank' }),
  ]);
  const st2 = API.curStats('SGD', state.transactions, '2026-09');
  ok(near(netWorth('SGD'), 1000), 'funding a holding leaves net worth unchanged', `got ${netWorth('SGD')}`);
  ok(near(st2.exp, 0), 'funding a holding is not spending', `exp=${st2.exp}`);

  // 3. Real income and real spending DO reach the P&L and the balance.
  scenario([acct('A', 0)], [
    txn({ type: 'income',  amount: 5000, account: 'A', category: 'Salary' }),
    txn({ type: 'expense', amount: 200,  account: 'A', category: 'Food & Drink' }),
  ]);
  const st3 = API.curStats('SGD', state.transactions, '2026-09');
  ok(near(st3.inc, 5000) && near(st3.exp, 200), 'income and spending reach the P&L');
  ok(near(netWorth('SGD'), 4800), 'income and spending reach the balance', `got ${netWorth('SGD')}`);
  ok(near(st3.net, 4800), 'net equals income minus spending', `got ${st3.net}`);
}

group('Financial structure — work claims are in-and-out');
{
  // The month the money left your pocket: it is spending, and the budget feels it.
  scenario([acct('UOB', 1000)], [
    txn({ type: 'expense', amount: 128.20, account: 'UOB', category: 'Claims', description: 'OT dinner + Grab' }),
  ]);
  state.budgets = [{ id: 'c', category: 'Claims', amount: 500, alertPct: 80, currency: 'SGD', rollover: false }];
  const stOut = API.curStats('SGD', state.transactions, '2026-09');
  ok(near(stOut.exp, 128.20), 'a claimable expense counts as spending when you pay it', `exp=${stOut.exp}`);
  ok(near(API.getBudgetSpent('Claims', 'SGD'), 128.20), 'and it counts against a Claims budget');
  ok(near(netWorth('SGD'), 871.80), 'and the money really left the account', `got ${netWorth('SGD')}`);

  // The month it comes back: balance only. Nothing else may move.
  scenario([acct('UOB', 1000)], [
    txn({ type: 'expense', amount: 40.84,  account: 'UOB', category: 'Other' }),
    txn({ type: 'payback', amount: 128.20, account: 'UOB', category: 'Claims', description: 'Claim for Jun' }),
  ]);
  const stIn = API.curStats('SGD', state.transactions, '2026-09');
  ok(near(stIn.exp, 40.84), 'a claim coming back does NOT reduce this month\'s spending', `exp=${stIn.exp} (want 40.84)`);
  ok(near(stIn.inc, 0),     'a claim coming back is not income', `inc=${stIn.inc}`);
  ok(near(netWorth('SGD'), 1087.36), 'but the money does arrive in the account', `got ${netWorth('SGD')}`);
  ok(near(API.getBudgetSpent('Other', 'SGD'), 40.84), 'and an unrelated budget is untouched');
  ok(near(API.getBudgetSpent('Claims', 'SGD'), 0), 'and it does not credit a Claims budget either');

  // A friend settling their share of THIS month's dinner still nets off.
  scenario([acct('A', 1000)], [
    txn({ type: 'expense', amount: 100, account: 'A', category: 'Food & Drink' }),
    txn({ type: 'payback', amount: 60,  account: 'A', category: 'Food & Drink' }),
  ]);
  const stSplit = API.curStats('SGD', state.transactions, '2026-09');
  ok(near(stSplit.exp, 40), 'a same-category payback still lowers what you bore', `exp=${stSplit.exp} (want 40)`);
  ok(near(netWorth('SGD'), 960), 'and the balance reflects both movements', `got ${netWorth('SGD')}`);
}

group('Financial structure — currencies never mix');
{
  scenario([acct('SG', 1000, 'SGD'), acct('MY', 0, 'MYR')], [
    txn({ type: 'expense', amount: 1000,    account: 'SG', currency: 'SGD', category: 'Transfer', transferGroup: 'tg_x', transferPeer: 'MY' }),
    txn({ type: 'income',  amount: 3190.20, account: 'MY', currency: 'MYR', category: 'Transfer', transferGroup: 'tg_x', transferPeer: 'SG' }),
  ]);
  const sgd = API.curStats('SGD', state.transactions, '2026-09');
  const myr = API.curStats('MYR', state.transactions, '2026-09');
  ok(near(sgd.xOut, 1000) && near(sgd.xIn, 0), 'SGD side records money exchanged out', `xOut=${sgd.xOut}`);
  ok(near(myr.xIn, 3190.20) && near(myr.xOut, 0), 'MYR side records money exchanged in', `xIn=${myr.xIn}`);
  ok(near(sgd.inc, 0) && near(sgd.exp, 0) && near(myr.inc, 0) && near(myr.exp, 0),
     'an exchange is neither income nor spending on either side');
  ok(near(netWorth('SGD'), 0) && near(netWorth('MYR'), 3190.20),
     'each currency keeps its own balance, never summed together',
     `SGD=${netWorth('SGD')} MYR=${netWorth('MYR')}`);
}


// ── Every surface must agree about what a month cost ───────────────────────
// The Analytics trend kept a private copy of the payback rule, so the same
// September read S$1,886.70 on the dashboard and S$1,758.50 on the chart under
// it. Everything now runs through paybackOffsets(); this proves it stays that
// way, because one figure drifting from another is the bug that keeps recurring.
group('Cross-surface agreement — one month, every page');
{
  const month = '2026-09';
  const rows = [
    txn({ type: 'income',  amount: 4001.60, category: 'Salary',       date: '2026-09-01' }),
    txn({ type: 'expense', amount: 1000,    category: 'Food & Drink', date: '2026-09-02' }),
    txn({ type: 'expense', amount: 40.84,   category: 'Other',        date: '2026-09-03' }),
    txn({ type: 'payback', amount: 60,      category: 'Food & Drink', date: '2026-09-04' }),  // friend's share
    txn({ type: 'payback', amount: 128.20,  category: 'Claims',       date: '2026-09-15' }),  // company claim
    // a transfer pair, which must stay invisible to every spending figure
    txn({ type: 'expense', amount: 500, account: 'A', category: 'Transfer', transferGroup: 'tg_9', transferPeer: 'B', date: '2026-09-06' }),
    txn({ type: 'income',  amount: 500, account: 'B', category: 'Transfer', transferGroup: 'tg_9', transferPeer: 'A', date: '2026-09-06' }),
  ];
  state.transactions = rows;
  state.budgets = [
    { id: '1', category: 'Food & Drink', amount: 2000, alertPct: 80, currency: 'SGD', rollover: false },
    { id: '2', category: 'Other',        amount: 440,  alertPct: 80, currency: 'SGD', rollover: false },
  ];

  // 1,000 − 60 friend's share + 40.84, with the Claims 128.20 and the transfer ignored
  const expected = 980.84;

  const tile  = API.curStats('SGD', API.getMonthTxns(month), month).exp;
  const trend = API.trendTotals([month], 'expense').SGD[month];
  const budgetSum = state.budgets.reduce((s, b) => s + API.getBudgetSpent(b.category, b.currency, month), 0);

  ok(near(tile, expected),  'dashboard Expenses tile', `got ${tile}, expected ${expected}`);
  ok(near(trend, expected), 'Analytics spending trend', `got ${trend}, expected ${expected}`);
  ok(near(budgetSum, expected), 'budgets add up to the same figure', `got ${budgetSum}, expected ${expected}`);
  ok(near(tile, trend) && near(tile, budgetSum),
     'the tile, the trend and the budgets all report the SAME month',
     `tile=${tile} trend=${trend} budgets=${budgetSum}`);

  // The Monthly In/Out table on Analytics reads the same month too.
  const io = API.monthlyInOut();
  const ioExp = io.byCur && io.byCur.SGD && io.byCur.SGD[month] ? io.byCur.SGD[month].exp : null;
  if (ioExp === null) {
    ok(false, 'Monthly In/Out table covers this month', 'month missing from the table');
  } else {
    ok(near(ioExp, expected), 'Monthly In/Out table agrees', `got ${ioExp}, expected ${expected}`);
  }

  // And the income side, where a payback must never appear.
  const incTile  = API.curStats('SGD', API.getMonthTxns(month), month).inc;
  const incTrend = API.trendTotals([month], 'income').SGD[month];
  ok(near(incTile, 4001.60) && near(incTrend, 4001.60),
     'income agrees across tile and trend, and excludes the transfer leg',
     `tile=${incTile} trend=${incTrend}`);
}

// ── The payback-outweighs-the-month regression, on every surface at once ───
// A category's paybacks come off that category's OWN spend, never below zero
// (pfmtNetSpent, B-39): what is paid back beyond the spend is a refund in net,
// not negative spending. Before B-39 a payback bigger than the spend stopped
// offsetting entirely (the category reported the full spend and the whole
// payback was a refund); Finance's ruling moves both by the spend, and net is
// the same either way. Long before that, curStats/monthlyInOut/trendTotals
// netted every payback into one running total, so the dashboard tile read
// "−S$87.36" for a month that only ever spent S$40.84: no surface may ever go
// negative, and every surface must agree with the budget card.
group('Cross-surface agreement — a payback bigger than its own category, or the whole month');
{
  const month = '2026-09';

  // A: single category, payback bigger than that category's spend — the
  // exact regression (S$40.84 spent, S$128.20 paid back). B-39: the category
  // reports 0 (was 40.84), and the extra S$87.36 is a refund (was 128.20).
  {
    const rows = [
      txn({ type: 'expense', amount: 40.84,  category: 'Other', date: '2026-09-03' }),
      txn({ type: 'payback', amount: 128.20, category: 'Other', date: '2026-09-10' }),
    ];
    state.transactions = rows;
    state.budgets = [{ id: '1', category: 'Other', amount: 440, alertPct: 80, currency: 'SGD', rollover: false }];

    const tile   = API.curStats('SGD', rows, month).exp;
    const trend  = API.trendTotals([month], 'expense').SGD?.[month] || 0;
    const io     = API.monthlyInOut();
    const ioExp  = io.byCur?.SGD?.[month]?.exp ?? 0;
    const budget = API.getBudgetSpent('Other', 'SGD', month);

    ok(tile  >= 0, 'dashboard Expenses tile never goes negative',   `got ${tile}`);
    ok(trend >= 0, 'Analytics spending trend never goes negative',  `got ${trend}`);
    ok(ioExp >= 0, 'Monthly In/Out table never goes negative',      `got ${ioExp}`);
    ok(near(budget, 0), 'sanity: the budget card reports 0, never below (B-39; was 40.84)', `got ${budget}`);
    const st = API.curStats('SGD', rows, month);
    ok(near(st.back, 87.36) && near(st.net, 87.36), 'the extra S$87.36 is a refund, and net is +S$87.36 as before (B-39; refund was 128.20)', `back=${st.back} net=${st.net}`);
    ok(near(tile, budget) && near(trend, budget) && near(ioExp, budget),
       'all four surfaces agree with the budget card',
       `tile=${tile} trend=${trend} io=${ioExp} budget=${budget}`);
  }

  // B: two categories, payback tagged to the LIGHT one exceeds only that
  // category — real spend in the OTHER category must survive untouched, and
  // the exceeded category reports 0 (B-39; was 50). A fix that just floors the
  // grand total at zero, or subtracts the payback from a shared running total,
  // would eat into Food's 200.
  {
    const rows = [
      txn({ type: 'expense', amount: 200, category: 'Food & Drink', date: '2026-09-02' }),
      txn({ type: 'expense', amount: 50,  category: 'Transport',    date: '2026-09-03' }),
      txn({ type: 'payback', amount: 300, category: 'Transport',    date: '2026-09-10' }),
    ];
    state.transactions = rows;
    state.budgets = [
      { id: '1', category: 'Food & Drink', amount: 2000, alertPct: 80, currency: 'SGD', rollover: false },
      { id: '2', category: 'Transport',    amount: 200,  alertPct: 80, currency: 'SGD', rollover: false },
    ];

    const tile           = API.curStats('SGD', rows, month).exp;
    const trend          = API.trendTotals([month], 'expense').SGD?.[month] || 0;
    const foodSpent       = API.getBudgetSpent('Food & Drink', 'SGD', month);
    const transportSpent  = API.getBudgetSpent('Transport', 'SGD', month);

    ok(near(transportSpent, 0), 'a payback bigger than its category takes that category to 0, never below (B-39; was 50)', `got ${transportSpent}`);
    ok(near(foodSpent, 200),     "an unrelated category's real spend survives untouched",                          `got ${foodSpent}`);
    ok(near(tile, 200) && near(trend, 200),
       'the month total is the SUM of the two categories (200 + 0), not corrupted by the oversized payback (B-39; was 250)',
       `tile=${tile} trend=${trend}, expected 200`);
    const st = API.curStats('SGD', rows, month);
    ok(near(st.back, 250) && near(st.net, 50), 'the extra S$250 is a refund and net stays +S$50 (B-39; refund was 300)', `back=${st.back} net=${st.net}`);
  }
}

// ── A cross-currency funded asset purchase must still count as an exchange ─
// curStats/monthlyInOut filtered on transaction type before checking whether
// a paired leg crossed currencies, so the holding side of a funded asset
// purchase (type:'asset', not 'income'/'expense') was silently dropped —
// understating "exchanged in" whenever money bought a holding rather than
// landing in cash. Account balances were never affected (effectiveBal reads
// the asset leg directly), only this reported figure.
group('Cross-currency funded asset purchases count as money exchanged in, not lost');
{
  const month = '2026-09';
  scenario([acct('SG', 1000, 'SGD'), acct('MY', 0, 'MYR')], [
    txn({ type: 'expense', amount: 1000,    account: 'SG', currency: 'SGD', category: 'Investment', transferGroup: 'ag_1', transferPeer: 'MY', date: '2026-09-05' }),
    txn({ type: 'asset',   amount: 3190.20, account: 'MY', currency: 'MYR', category: 'Investment', transferGroup: 'ag_1', transferPeer: 'SG', date: '2026-09-05' }),
  ]);
  const sgd = API.curStats('SGD', state.transactions, month);
  const myr = API.curStats('MYR', state.transactions, month);
  ok(near(sgd.xOut, 1000), 'the funding side records money exchanged out', `xOut=${sgd.xOut}`);
  ok(near(myr.xIn, 3190.20),
     'the holding side records the SAME money exchanged in, even though it landed in an asset, not cash',
     `xIn=${myr.xIn}`);
  ok(near(sgd.exp, 0) && near(myr.exp, 0), 'funding a holding is never counted as spending on either side');

  const io = API.monthlyInOut();
  ok(near(io.byCur?.MYR?.[month]?.xIn || 0, 3190.20),
     'the Monthly In/Out table agrees',
     `got ${io.byCur?.MYR?.[month]?.xIn}`);
}

// ── Net must equal what actually happened to the accounts ─────────────────
// The Monthly In & Out note promises Net "matches the change in that currency's
// accounts". A payback that didn't lower spending — a work claim, or one bigger
// than its category's spend — was dropped from every column, so August 2026
// read S$336.24 while the SGD accounts rose S$470.92, and September missed a
// S$128.20 claim. Both shapes from the real book, on both surfaces.
group('Net equals the change in the accounts');
{
  const month = API.localYM();
  const on = month + '-10';
  const cases = [
    ['a claim coming back', [
      txn({ type: 'income',  amount: 4001.60, account: 'A', category: 'Salary', date: on }),
      txn({ type: 'expense', amount: 2043.64, account: 'A', category: 'Food & Drink', date: on }),
      txn({ type: 'payback', amount: 128.20,  account: 'A', category: 'Claims', date: on }),
    ], 128.20],
    ['a payback bigger than its category', [
      txn({ type: 'income',  amount: 4002.06, account: 'A', category: 'Salary', date: on }),
      txn({ type: 'expense', amount: 40.75,   account: 'A', category: 'Bills', date: on }),
      txn({ type: 'payback', amount: 134.68,  account: 'A', category: 'Bills', date: on }),
    ], 93.93],   // B-39: only the extra over S$40.75 is a refund (was 134.68)
    ['a payback with no spend in its category', [
      txn({ type: 'payback', amount: 50, account: 'A', category: 'Shopping', date: on }),
    ], 50],
    ['a payback that does offset (not a refund line)', [
      txn({ type: 'expense', amount: 100, account: 'A', category: 'Food & Drink', date: on }),
      txn({ type: 'payback', amount: 60,  account: 'A', category: 'Food & Drink', date: on }),
    ], 0],
  ];
  for (const [label, txns, back] of cases) {
    scenario([acct('A', 1000)], txns);
    const change = netWorth('SGD') - 1000;
    const st = API.curStats('SGD', state.transactions, month);
    const io = API.monthlyInOut().byCur.SGD[month];
    const ioNet = io.inc - io.exp + io.xIn - io.xOut + io.back;
    ok(near(st.net, change), `${label}: dashboard net matches the accounts`, `net=${st.net} change=${change}`);
    ok(near(ioNet, change), `${label}: Monthly In & Out net matches the accounts`, `net=${ioNet} change=${change}`);
    ok(near(st.back, back) && near(io.back, back), `${label}: shows ${back} as refunds & claims`, `curStats=${st.back} table=${io.back}`);
  }
}

// ── Recurring transactions ─────────────────────────────────────────────────
group('Recurring — dates');
{
  ok(API.recurDate('2026-01-31', 'monthly', 1) === '2026-02-28', 'a 31st lands on the last day of a short month', API.recurDate('2026-01-31', 'monthly', 1));
  ok(API.recurDate('2026-01-31', 'monthly', 2) === '2026-03-31', '…and goes back to the 31st after it', API.recurDate('2026-01-31', 'monthly', 2));
  ok(API.recurDate('2026-11-25', 'monthly', 2) === '2027-01-25', 'months roll over the year');
  ok(API.recurDate('2026-09-28', 'weekly', 1) === '2026-10-05', 'weekly is seven days');
  ok(API.recurDate('2028-02-29', 'yearly', 1) === '2029-02-28', 'a leap-day yearly falls back to the 28th');
  ok(API.recurNextAfter('2026-08-25', 'monthly', '2026-09-30') === '2026-10-25', 'next after today is the coming occurrence');
  ok(API.recurNextAfter('2026-08-25', 'monthly', '2026-09-25') === '2026-10-25', 'a due date that is today counts as handled');
}

group('Recurring — a salary you entered yourself is not added twice');
{
  const tpl = txn({ id: 'tpl', type: 'income', amount: 4000, category: 'Salary', account: 'DBS', date: '2026-08-25',
                    isRecurring: true, recurringFrequency: 'monthly' });
  const early = txn({ id: 'early', type: 'income', amount: 4001.60, category: 'Salary', account: 'DBS', date: '2026-09-23' });
  const none = new Set();
  ok(API.recurAlreadyEntered(tpl, '2026-09-25', [tpl, early], none) === early, 'paid two days early: that month is skipped');
  ok(API.recurAlreadyEntered(tpl, '2026-10-25', [tpl, early], none) === null, "…but it doesn't also cover next month");
  ok(API.recurAlreadyEntered(tpl, '2026-09-25', [tpl, early], new Set(['early'])) === null, 'one entry covers one occurrence only');
  const other = txn({ id: 'o', type: 'income', amount: 4000, category: 'Salary', account: 'UOB', date: '2026-09-24' });
  ok(API.recurAlreadyEntered(tpl, '2026-09-25', [tpl, other], none) === null, 'a different account is a different income');
  const bonus = txn({ id: 'b', type: 'income', amount: 12000, category: 'Salary', account: 'DBS', date: '2026-09-24' });
  ok(API.recurAlreadyEntered(tpl, '2026-09-25', [tpl, bonus], none) === null, 'a bonus far off the amount is not the salary');
  const auto = txn({ id: 'a', type: 'income', amount: 4000, category: 'Salary', account: 'DBS', date: '2026-09-25', recurringSource: 'tpl' });
  ok(API.recurAlreadyEntered(tpl, '2026-09-25', [tpl, auto], none) === null, 'an auto-added row is never mistaken for a hand-entered one');
}

group('Recurring — an auto-added row never pays a bill');
{
  const bill = { id: 'rent', amount: 1500, currency: 'SGD', category: 'Housing', account: '', dueDay: 1, isActive: true };
  const auto = txn({ id: 'x', amount: 1500, category: 'Housing', date: '2026-09-01', recurringSource: 'tpl' });
  const real = txn({ id: 'y', amount: 1500, category: 'Housing', date: '2026-09-02' });
  ok(!pfmtMatch([bill], [auto]).rent, 'auto-added rent leaves the bill unpaid');
  ok(pfmtMatch([bill], [auto, real]).rent === real, 'the rent you entered yourself still pays it');
}

group('Search — every field, amounts and ranges');
{
  const grab = txn({ id: 'g', amount: 27.9, description: 'Grab to office', category: 'Transport', account: 'DBS Saving', notes: 'late meeting' });
  const tfr  = txn({ id: 't', amount: 200, description: 'Money transfer', category: 'Transfer', account: 'CIMB MLY Saving',
                     currency: 'MYR', transferGroup: 'tg_1', transferPeer: 'TNG' });
  const find = (q, t) => API.txnMatchesSearch(t, API.parseTxnSearch(q));
  ok(find('grab', grab), 'description');
  ok(find('meeting', grab), 'notes');
  ok(find('transport', grab), 'category');
  ok(find('dbs', grab), 'account');
  ok(find('grab dbs', grab) && !find('grab uob', grab), 'every word must match');
  ok(find('27.9', grab) && find('27.90', grab) && find('27', grab), '27.9 / 27.90 / 27 find S$27.90');
  ok(!find('27.95', grab) && !find('2', grab), 'a different amount does not');
  ok(find('>20', grab) && !find('>30', grab) && find('<28', grab), '>20 and <28 bound the amount');
  ok(find('$27.90', grab) && find('1,500', txn({ amount: 1500 })), 'currency signs and thousands commas are ignored');
  ok(find('tng', tfr), 'the other side of a transfer');
  ok(find('myr', tfr) && find('transfer', tfr), 'currency and type');
  ok(!find('uber', grab), 'no match, no row');
}

group('Statement — balances carry through and agree with Monthly In & Out');
{
  state.budgets = [];
  state.accounts = [
    { name: 'DBS', balance: 1000, currency: 'SGD' },
    { name: 'OCBC', balance: 500, currency: 'SGD' },
    { name: 'MBB', balance: 0, currency: 'MYR' },
  ];
  state.transactions = [
    txn({ account: 'DBS', type: 'income', category: 'Salary', amount: 3000, date: '2026-08-01' }),
    txn({ account: 'DBS', amount: 200, date: '2026-08-20' }),
    txn({ account: 'DBS', type: 'income', category: 'Salary', amount: 3000, date: '2026-09-01' }),
    txn({ account: 'DBS', category: 'Food & Drink', amount: 120, date: '2026-09-03' }),
    txn({ account: 'DBS', type: 'payback', category: 'Food & Drink', amount: 50, date: '2026-09-04' }),
    txn({ account: 'DBS', category: 'Entertainment', amount: 20, date: '2026-09-04' }),
    // bigger than the category's spend: Entertainment S$0; the extra S$30 is a refund (B-39)
    txn({ account: 'DBS', type: 'payback', category: 'Entertainment', amount: 50, date: '2026-09-05' }),
    txn({ account: 'DBS', type: 'payback', category: 'Claims', amount: 80, date: '2026-09-05' }),
    txn({ account: 'DBS', category: 'Transfer', amount: 400, date: '2026-09-06', transferGroup: 'tg_9' }),
    txn({ account: 'OCBC', type: 'income', category: 'Transfer', amount: 400, date: '2026-09-06', transferGroup: 'tg_9' }),
    txn({ account: 'DBS', category: 'Transfer', amount: 1000, date: '2026-09-07', transferGroup: 'tg_8' }),
    txn({ account: 'MBB', type: 'income', category: 'Transfer', amount: 3300, currency: 'MYR', date: '2026-09-07', transferGroup: 'tg_8' }),
    txn({ account: 'Cash', category: 'Transport', amount: 15, date: '2026-09-08' }),   // booked to no account
    txn({ account: 'DBS', amount: 999, date: '2026-10-02' }),                         // after the month
  ];
  const { sections } = API.buildStatement('2026-09');
  const { byCur } = API.monthlyInOut(['2026-09']);
  sections.forEach(s => {
    const f = byCur[s.cur] && byCur[s.cur]['2026-09'];
    if (f) {
      ok(near(s.moneyIn, f.inc + f.back + f.xIn), `${s.cur}: money in matches Monthly In & Out`);
      ok(near(s.moneyOut, f.exp + f.xOut), `${s.cur}: money out matches Monthly In & Out`);
      ok(near(s.income.reduce((t, x) => t + x.amt, 0), f.inc), `${s.cur}: income lines add up to total income`);
      ok(near(s.spending.reduce((t, x) => t + x.amt, 0), f.exp), `${s.cur}: spending lines add up to total spending`);
    }
    s.accounts.forEach(x => {
      ok(near(x.opening + x.moneyIn - x.moneyOut, x.closing), `${s.cur} ${x.a.name}: opening + in − out = closing`);
      const last = x.lines.length ? x.lines[x.lines.length - 1].bal : x.opening;
      ok(near(last, x.closing), `${s.cur} ${x.a.name}: the running balance ends on the closing balance`);
    });
  });
  const sgd = sections.find(s => s.cur === 'SGD');
  const dbs = sgd.accounts.find(x => x.a.name === 'DBS');
  ok(near(dbs.opening, 3800), 'opening balance carries August forward', `got ${dbs.opening}`);
  ok(near(dbs.closing, 5440), 'closing balance leaves out rows after the month', `got ${dbs.closing}`);
  ok(near(API.effectiveBal(state.accounts[0]), 5440 - 999), 'effectiveBal agrees once the October row is applied');
  // B-39 (was 130): the S$50 Entertainment payback clears its S$20 spend and only
// the extra S$30 is a refund; with the S$80 claim, refunds are S$110. Spending
// drops by the same S$20, so net is unchanged.
ok(near(sgd.flow.back, 110), 'the claim and the extra over the spend land in refunds', `got ${sgd.flow.back}`);
  ok(sgd.unlinked.length === 1 && sgd.unlinked[0].account === 'Cash', 'a row booked to no account is listed, not lost');
  ok(near(sgd.gap, 15), 'the balance-vs-flow gap is exactly that unbooked row', `got ${sgd.gap}`);
  const myr = sections.find(s => s.cur === 'MYR');
  ok(myr && near(myr.moneyIn, 3300) && near(myr.gap, 0), 'the exchange lands in MYR with nothing left over');
  ok(API.stmtKind(state.transactions[8]) === 'transfer' && API.stmtKind(state.transactions[10]) === 'exchange'
     && API.stmtKind(state.transactions[7]) === 'claim', 'transfers, exchanges and claims are labelled');
  ok(API.stmtNum(-1234.5) === '(1,234.50)' && API.stmtNum(0) === '–' && API.stmtNum(0.004) === '–',
     'accounting format: brackets for negatives, a dash for nothing');

  // Monthly In & Out downloads a statement for its whole range: it must open
  // like its first month, close like its last, and be the months added up.
  const range = API.buildStatement('2026-08', '2026-09');
  const aug = API.buildStatement('2026-08').sections.find(s => s.cur === 'SGD');
  const both = range.sections.find(s => s.cur === 'SGD');
  ok(range.months.join() === '2026-08,2026-09' && both.byMonth.map(r => r.mk).join() === '2026-08,2026-09', 'a range lists its months oldest first');
  ok(near(both.openTot, aug.openTot) && near(both.closeTot, sgd.closeTot), 'a two-month statement opens like August and closes like September',
     `open ${both.openTot}/${aug.openTot}, close ${both.closeTot}/${sgd.closeTot}`);
  ok(near(both.moneyIn, aug.moneyIn + sgd.moneyIn) && near(both.moneyOut, aug.moneyOut + sgd.moneyOut), 'its money in and out are the two months added together');
  ok(near(both.spending.reduce((t, x) => t + x.amt, 0), both.flow.exp), 'its spending lines still add up to its spending total');
  const dbs2 = both.accounts.find(x => x.a.name === 'DBS');
  ok(dbs2.lines.length === state.transactions.filter(t => t.account === 'DBS' && t.date < '2026-10').length, 'every DBS row of both months is in the ledger');
  ok(API.monthsBetween('2025-11', '2026-02').join() === '2025-11,2025-12,2026-01,2026-02', 'a range crosses the new year');
  ok(API.crc32(new TextEncoder().encode('123456789')) === 0xCBF43926, 'the Excel file\'s zip checksum matches the standard check value');

  // Net worth over time is the statement's closing balance, month by month.
  const nwMonths = ['2026-07', '2026-08', '2026-09', '2026-10'];
  const nw = API.netWorthSeries(nwMonths);
  nwMonths.forEach((mk, i) => {
    API.buildStatement(mk).sections.forEach(sec => {
      const point = nw[sec.cur] && nw[sec.cur][i];
      ok(point && near(point.total, sec.closeTot), `net worth ${sec.cur} ${mk}: equals the statement's closing balance`, `${point && point.total} vs ${sec.closeTot}`);
    });
  });
  const latest = nw.SGD[nw.SGD.length - 1];
  const sgdNow = state.accounts.filter(a => a.currency === 'SGD').reduce((t, a) => t + API.effectiveBal(a), 0);
  ok(near(latest.total, sgdNow), 'net worth: the latest month end equals today\'s account balances', `${latest.total} vs ${sgdNow}`);
  ok(latest.accounts.length === 2 && near(latest.accounts.reduce((t, a) => t + a.balance, 0), latest.total), 'net worth: each point is its accounts added up');
  ok(!('USD' in nw) && 'MYR' in nw, 'net worth: one series per currency that has accounts, never mixed');
  const t1 = API.niceTicks(17000, 18813.1, 4), step = t1[1] - t1[0];
  ok(t1[0] <= 17000 && t1[t1.length - 1] >= 18813.1 && t1.length <= 6 && /^(1|2|5)0*$/.test(String(step)), 'chart ticks: round steps that cover the range', t1.join());
  ok(API.niceTicks(5, 5, 4).length >= 2, 'chart ticks: a flat line still gets an axis');

  // The Monthly Review donut lists every category spent in the month at its
  // getBudgetSpent figure; their sum must be the Expenses tile, paybacks and all.
  const monthTxns = state.transactions.filter(t => t.date.startsWith('2026-09'));
  const cats = [...new Set(monthTxns.filter(t => t.type === 'expense' && API.isFlow(t) && t.currency === 'SGD').map(t => t.category))];
  const donut = cats.reduce((t, c) => t + API.getBudgetSpent(c, 'SGD', '2026-09'), 0);
  ok(near(donut, API.curStats('SGD', monthTxns, '2026-09').exp), 'Monthly Review donut total equals the Expenses tile',
     `donut ${donut} vs tile ${API.curStats('SGD', monthTxns, '2026-09').exp}`);
  ok(cats.includes('Entertainment') && near(API.getBudgetSpent('Entertainment', 'SGD', '2026-09'), 0),
     'a category whose payback outgrew it stays on the donut at S$0, marked paid back (B-39; was S$20)');
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'} — ${passed} checks passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
