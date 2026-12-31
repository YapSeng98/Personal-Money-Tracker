#!/usr/bin/env node
/*
 * Batch 2: one group per item, each checked against the figures in its
 * acceptance in .claude/team/review/PLAN.md.
 *
 * Run:  node test/batch2.test.js
 *
 * Loads the REAL functions out of index.html (the same brace-matching extract
 * as the other suites) and runs them on small books. Nothing here writes
 * anything to a database: the few functions that read the page get a stub
 * document with only the boxes they read.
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

const NAMES = [
  // shared money rules
  'PFMT_CLAIMS_CATEGORY', 'pfmtIsFlow', 'PFMT_MARKET_CATEGORY', 'PFMT_CORRECTION_CATEGORY', 'pfmtAdjustKind', 'pfmtIsEarnOrSpend',
  'pfmtPaybackOffsets', 'pfmtNetSpent', 'pfmtCategoryLabel', 'spendCatName', 'pfmtPrevMonth', 'pfmtSetUpMonth', 'pfmtDaysInMonth', 'pfmtBudgetSpent',
  'pfmtCategorySpentTo', 'pfmtBudgetRollover', 'pfmtBudgetLimit', 'pfmtBillDueDate', 'pfmtMatchBills', 'pfmtBillStatus', 'pfmtDaysUntil', 'pfmtBillsToRemind', 'pfmtLatePaid', 'PFMT_LATE_WINDOW_DAYS', 'pfmtLateWindow',
  'TRANSLATIONS', 't', 'tFill',
  // the page
  'CUR_SYM', 'fmtWithCur', 'fmtSigned', 'CUR_DECIMALS', 'curDecimals', 'roundAmount', 'calcAmount', 'amountSaved', 'fillAmountBox',
  'parseImportAmount', 'parseImportDate', 'detectDateOrder', 'dateParts', 'fullYear', 'MONTHS3', 'readImportRows',
  'CLAIMS_CATEGORY', 'paybackOffsets', 'isFlow', 'legsByGroup', 'transferPartner', 'isCrossCurrencyLeg', 'isAssetGroup',
  'localYM', 'daysInMonth', 'daysSoFarIn', 'curStats',
  'SAVINGS_RATE_MAX_MULTIPLE', 'pctText', 'savingsRateDisplay',
  'txnBalanceEffect', 'effectiveBal', 'balanceOn', 'yearReview', 'allTimeStats', 'monthlyInOut',
  'sortTxnsDesc', 'getMonthTxns', 'getBudgetSpent', 'prevMonthKey', 'getBudgetRollover', 'getBudgetLimit', 'budgetOverviewByCur',
  'goalNegativeBox', 'refreshRollHint',
  'nextMonthKey', 'addDaysStr', 'recurDate', 'recurNextAfter', 'upcomingItems', 'upcomingDue',
  'FX_KNOWN', 'fxCode', 'fxManualSets', 'fxManual', 'fxStoreManual', 'setHomeCurrency', 'fxRate',
  'balanceToday', 'scheduledOf', 'scheduledLine', 'fxCurrencies', 'netWorthInHome', '_snId', '_goalsOnToday', 'syncLinkedGoals'];

// An input box: like the browser's, its value is always a string.
const box = () => { let v = ''; return { dataset: {}, get value() { return v; }, set value(x) { v = String(x); } }; };
const boxes = {};
const document = { getElementById: id => boxes[id] || (boxes[id] = box()) };
const state = { currency: 'SGD', language: 'en', filterMonth: '2026-12', transactions: [], budgets: [], goals: [], accounts: [] };
const src = 'let _legIndex = null, _legIndexOf = null, _legIndexLen = -1, _legIndexVer = -1, _txnVersion = 0;\n' +
  NAMES.map(extract).join('\n');
// A clock the checks can set: localDateStr() with no date is "today".
let TODAY = '2026-12-08';
const localDateStr = d => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : TODAY;
// Writes are recorded, never sent.
const writes = [];
const dbUpdate = (table, id, body) => { writes.push({ table, id, body }); return Promise.resolve(); };
const API = new Function('state', 'document', 'localDateStr', 'dbUpdate', src + `; return {${NAMES.join(',')}};`)(state, document, localDateStr, dbUpdate);

let failed = 0, passed = 0;
function ok(cond, label, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); return; }
  failed++;
  console.log(`  FAIL  ${label}${detail ? '\n        ' + detail : ''}`);
}
const group = name => console.log('\n' + name);
const near = (a, b) => Math.abs(a - b) < 0.0001;

let nid = 0;
const txn = o => Object.assign({ id: 'r' + (++nid), type: 'expense', category: 'Food & Drink', description: 'x', notes: '',
  account: 'DBS', currency: 'SGD', date: '2026-12-03' }, o);

// ── B-13 ──────────────────────────────────────────────────────────────────
group('B-13 — no −S$0.00 and no −0.0%');
{
  const rows = [txn({ type: 'income', category: 'Salary', amount: 10.10 }),
                txn({ type: 'income', category: 'Salary', amount: 20.20 }),
                txn({ amount: 30.30 })];
  const raw = 10.10 + 20.20 - 30.30;
  ok(raw !== 0, 'the floating-point sum really is off zero (the bug this fixes)', `raw ${raw}`);
  const st = API.curStats('SGD', rows, '2026-12');
  ok(st.net === 0 && Object.is(st.net, 0), 'net is exactly 0, not −0 or −3.6e-15', `net ${st.net}`);
  ok(!(st.net < 0), 'so the hero is not drawn in red (st.net < 0 is false)');
  ok(API.fmtSigned(st.net, 'SGD') === 'S$0.00', 'and it reads "S$0.00"', API.fmtSigned(st.net, 'SGD'));
  ok(API.savingsRateDisplay(st).text === '0.0%', 'the savings rate reads "0.0%"', API.savingsRateDisplay(st).text);
  ok(st.inc === 30.3 && st.exp === 30.3 && st.earned === 0, 'income and spending are in cents', JSON.stringify([st.inc, st.exp, st.earned]));
  ok(API.pctText(-0.04) === '0.0%' && API.pctText(-0.0000001) === '0.0%', 'a rate just below zero reads "0.0%", never "−0.0%"');
  ok(API.pctText(-0.05) === '-0.1%' && API.pctText(12.34) === '12.3%', 'a real negative rate keeps its sign; others to one decimal');
  ok(API.fmtSigned(-0.004, 'SGD') === 'S$0.00' && API.fmtSigned(-0.006, 'SGD') === '-S$0.01', 'a sign is shown only when the cents shown are below zero');
  // Exchange in and out are in cents too, so a net built from them can't drift.
  const x = API.curStats('SGD', [txn({ type: 'income', category: 'Salary', amount: 0.1 }), txn({ type: 'income', category: 'Salary', amount: 0.2 }), txn({ amount: 0.3 })], '2026-12');
  ok(x.net === 0 && x.inc === 0.3, 'S$0.10 + S$0.20 − S$0.30 is S$0.00', JSON.stringify([x.inc, x.net]));
}

group('B-13 — amounts saved to the cent, one decimals table');
{
  ok(['SGD', 'USD', 'AUD', 'MYR', 'USDT'].every(c => API.CUR_DECIMALS[c] === 2), 'all five currencies keep 2 decimals (USDT too, Finance)');
  ok(API.curDecimals('XYZ') === 2, 'a currency not in the table keeps 2');
  ok(API.roundAmount(12.345, 'SGD') === 12.35, '"12.345" saves as 12.35 (12.345 × 100 is 1234.4999… in floating point)', API.roundAmount(12.345, 'SGD'));
  ok(API.roundAmount(1.005, 'USD') === 1.01 && API.roundAmount(0.005, 'SGD') === 0.01, '1.005 → 1.01 and 0.005 → 0.01');
  ok(API.roundAmount(12.344, 'USDT') === 12.34, 'USDT 12.344 → 12.34');
  ok(API.roundAmount(-12.345, 'SGD') === -12.35, 'half away from zero both ways');
  ok(Object.is(API.roundAmount(-0.004, 'SGD'), 0), 'never −0');
  ok(API.roundAmount(250, 'SGD') === 250 && API.roundAmount(19.98, 'SGD') === 19.98, 'whole and two-decimal amounts are unchanged');

  // The form: a new row is rounded; an edit only when the box was changed.
  const amt = boxes['txn-amount'] = box();
  const edit = boxes['txn-edit-id'] = box();
  amt.value = '12.345';
  ok(API.amountSaved('txn-amount', 'SGD') === 12.35, 'a new row typed as 12.345 saves 12.35');
  amt.value = '10+2.345';
  ok(API.amountSaved('txn-amount', 'SGD') === 12.35, 'a sum saves to the cent as before');
  // Editing an old 250.4567 row: the form fills the box and notes what it put there.
  edit.value = 'r1'; API.fillAmountBox('txn-amount', 250.4567);
  ok(amt.value === '250.4567' && amt.dataset.orig === '250.4567', 'the edit form fills the box with the stored amount and remembers it');
  ok(API.amountSaved('txn-amount', 'SGD') === 250.4567, 'left as it was (only the category changed): the stored amount is kept exactly');
  amt.value = '250.4568';
  ok(API.amountSaved('txn-amount', 'SGD') === 250.46, 'changed: the new amount is rounded');
  amt.value = '250.4567';
  ok(API.amountSaved('txn-amount', 'SGD') === 250.4567, 'typed back to what it was: kept, the same as never touched');
  // "Repeat today" opens the row like an edit, then turns it into a new row.
  edit.value = '';
  ok(API.amountSaved('txn-amount', 'SGD') === 250.46, 'the same box on a new row (Repeat today) is rounded');
  delete amt.dataset.orig;
}

group('B-13 — import: shown rows add up to the balance');
{
  ok(API.parseImportAmount('12.345') === 12.35 && API.parseImportAmount('(0.005)') === -0.01, 'an imported 12.345 is 12.35; (0.005) is −0.01');
  const table = { rows: [['01/12/2026', 'a', '0.005'], ['02/12/2026', 'b', '0.005'], ['03/12/2026', 'c', '0.005'], ['04/12/2026', 'd', '12.345']] };
  const rows = API.readImportRows(table, { date: 0, desc: [1], amount: 2, out: -1, in: -1, sign: -1 }, { dateOrder: 'DMY' });
  const shown = rows.map(r => API.fmtWithCur(r.amount, 'SGD'));
  const shownSum = rows.reduce((s, r) => s + Number(API.fmtWithCur(r.amount, 'SGD').replace(/[^0-9.]/g, '')), 0);
  state.accounts = [{ name: 'DBS', currency: 'SGD', balance: 0 }];
  state.transactions = rows.map(r => txn({ type: r.type, amount: r.amount, date: r.date }));
  const bal = API.effectiveBal(state.accounts[0]);
  ok(JSON.stringify(shown) === JSON.stringify(['S$0.01', 'S$0.01', 'S$0.01', 'S$12.35']), 'rows show S$0.01 ×3 and S$12.35', JSON.stringify(shown));
  ok(rows.every(r => r.type === 'income'), 'money in (positive amounts) imports as income');
  ok(near(bal, shownSum) && near(bal, 12.38), 'the balance (S$12.38) equals the shown rows added up', `balance ${bal}, shown ${shownSum}`);
}

// ── B-08 ──────────────────────────────────────────────────────────────────
group('B-08 — Next 14 days: each repeat date, and a bill-and-repeat pair once');
{
  const today = '2026-12-07';
  const groceries = txn({ description: 'Grocery delivery', category: 'Groceries', amount: 50, date: '2026-11-30',
    isRecurring: true, recurringFrequency: 'weekly', nextRunDate: '2026-12-14' });
  const netflixRow = txn({ description: 'Netflix', category: 'Bills', amount: 19.98, date: '2026-11-15',
    isRecurring: true, recurringFrequency: 'monthly', nextRunDate: '2026-12-15' });
  // Set up in December (v2.8, Ruling 3): on 7 Dec a bill also set up for November would be late from November,
  // which these December pairing checks are not about (test/v28.test.js covers it).
  const netflixBill = { id: 'nb', name: 'Netflix', amount: 19.98, currency: 'SGD', category: 'Bills', dueDay: 15, createdAt: '2026-12-01' };
  const up = API.upcomingItems([netflixBill], [groceries, netflixRow], [], today, 'SGD', 14);
  const list = up.map(i => `${i.kind} ${i.name} ${i.date}`);
  ok(JSON.stringify(list) === JSON.stringify(['repeat Grocery delivery 2026-12-14', 'repeat Netflix 2026-12-15', 'repeat Grocery delivery 2026-12-21']),
     'on 7 Dec: Groceries 14 Dec, Netflix once, Groceries 21 Dec', JSON.stringify(list));
  ok(API.upcomingDue(up).SGD === 119.98, 'total S$119.98 (was S$89.96)', JSON.stringify(API.upcomingDue(up)));

  // The pair needs the same category, currency and an amount within the bill's tolerance.
  const other = { ...netflixBill, category: 'Entertainment' };
  ok(API.upcomingItems([other], [netflixRow], [], today, 'SGD', 14).length === 2, 'a different category: the bill and the repeat are both listed');
  const pricier = { ...netflixBill, amount: 25.98 };
  ok(API.upcomingItems([pricier], [netflixRow], [], today, 'SGD', 14).length === 2, 'S$25.98 against S$19.98 (beyond 2%, at least S$1): both listed');
  const close = { ...netflixBill, amount: 20.50 };
  ok(API.upcomingItems([close], [netflixRow], [], today, 'SGD', 14).length === 1, 'S$20.50 against S$19.98 (within S$1): counted once');
  const power = { id: 'pw', name: 'Electricity', amount: 120, currency: 'SGD', category: 'Bills', dueDay: 12, amountVaries: true, createdAt: '2026-12-01' };
  const both = API.upcomingItems([power, netflixBill], [netflixRow], [], today, 'SGD', 14);
  ok(both.some(i => i.kind === 'bill' && i.name === 'Electricity') && !both.some(i => i.kind === 'bill' && i.name === 'Netflix'),
     'a varying electricity bill never vanishes behind the Netflix repeat in the same category', JSON.stringify(both.map(i => i.kind + ' ' + i.name)));
  // Finance's case: a varying S$120 Electricity bill on DBS (due 20 Dec) and a
  // S$100 Internet repeat on Citi (18 Dec), both Bills: S$220, not S$100.
  const elec = { id: 'el', name: 'Electricity', amount: 120, currency: 'SGD', category: 'Bills', account: 'DBS', dueDay: 20, amountVaries: true, createdAt: '2026-12-01' };
  const internet = txn({ description: 'Internet', category: 'Bills', amount: 100, account: 'Citi', date: '2026-11-18', isRecurring: true, recurringFrequency: 'monthly', nextRunDate: '2026-12-18' });
  const fin = API.upcomingItems([elec], [internet], [], today, 'SGD', 14);
  ok(fin.length === 2 && API.upcomingDue(fin).SGD === 220, 'Electricity S$120 (DBS) and Internet S$100 (Citi): both listed, S$220 (was S$100)', JSON.stringify(fin.map(i => i.kind + ' ' + i.name)));
  const internetDbs = { ...internet, account: 'DBS' };
  ok(API.upcomingItems([elec], [internetDbs], [], today, 'SGD', 14).length === 2, 'same account but a varying bill with another name: still both listed');
  const elecRow = { ...internetDbs, description: 'SP electricity', amount: 110 };
  const named = API.upcomingItems([elec], [elecRow], [], today, 'SGD', 14);
  ok(named.length === 1 && named[0].kind === 'repeat', 'a varying bill pairs with its own repeat (name in the description, same account, within 25%)', JSON.stringify(named.map(i => i.kind + ' ' + i.name)));
  ok(API.upcomingItems([{ ...elec, account: '' }], [{ ...elecRow, account: 'Citi' }], [], today, 'SGD', 14).length === 1, 'a bill with no account pairs on any account, as pfmtMatchBills reads it');
  const fixedOther = { ...netflixBill, account: 'DBS' }, netflixCiti = { ...netflixRow, account: 'Citi' };
  ok(API.upcomingItems([fixedOther], [netflixCiti], [], today, 'SGD', 14).length === 2, 'a fixed bill on DBS does not pair with a repeat on Citi');
  ok(API.upcomingItems([fixedOther], [{ ...netflixRow, account: 'DBS', description: 'Streaming' }], [], today, 'SGD', 14).length === 1, 'a fixed bill needs no name match: same account, category, currency and amount pair');
  const twoBills = API.upcomingItems([netflixBill, { ...netflixBill, id: 'nb2' }], [netflixRow], [], today, 'SGD', 14);
  ok(twoBills.filter(i => i.kind === 'bill').length === 1, 'one run pairs with one bill at most: a second identical bill is still listed');
  // A repeat whose run that month is outside the window doesn't hide the bill.
  const lateRow = { ...netflixRow, date: '2026-11-28', nextRunDate: '2026-12-28' };
  const lateUp = API.upcomingItems([netflixBill], [lateRow], [], today, 'SGD', 14);
  ok(lateUp.length === 1 && lateUp[0].kind === 'bill', 'a run outside the window (28 Dec) leaves the bill (15 Dec) listed, so it still counts once', JSON.stringify(lateUp.map(i => i.kind + ' ' + i.date)));
  // Across the month end: a bill due 3 Jan and its repeat on 3 Jan, seen on 22 Dec.
  const rent = txn({ description: 'Rent', category: 'Housing', amount: 1800, date: '2026-11-03', isRecurring: true, recurringFrequency: 'monthly', nextRunDate: '2027-01-03' });
  const rentBill = { id: 'rb', name: 'Rent', amount: 1800, currency: 'SGD', category: 'Housing', dueDay: 3 };
  const paidDec = txn({ description: 'Rent', category: 'Housing', amount: 1800, date: '2026-12-03' });   // December's is paid
  const jan = API.upcomingItems([rentBill], [rent, paidDec], [], '2026-12-22', 'SGD', 14);
  ok(jan.length === 1 && jan[0].kind === 'repeat' && API.upcomingDue(jan).SGD === 1800, 'next month\'s bill and repeat pair too (S$1,800 once)', JSON.stringify(jan.map(i => i.kind + ' ' + i.date)));
  // Income repeats list each run but are not taken out.
  const pay = txn({ type: 'income', description: 'Part-time pay', category: 'Salary', amount: 300, date: '2026-11-30', isRecurring: true, recurringFrequency: 'weekly', nextRunDate: '2026-12-14' });
  const inc = API.upcomingItems([], [pay], [], today, 'SGD', 14);
  ok(inc.length === 2 && inc.every(i => i.in && !i.out) && !API.upcomingDue(inc).SGD, 'a weekly income lists 14 and 21 Dec and takes nothing out');
  // A monthly repeat on the 31st keeps the last day of a shorter month.
  const eom = txn({ description: 'Card', category: 'Bills', amount: 10, date: '2026-10-31', isRecurring: true, recurringFrequency: 'monthly', nextRunDate: '2026-11-30' });
  const eomUp = API.upcomingItems([], [eom], [], '2026-11-25', 'SGD', 14);
  ok(JSON.stringify(eomUp.map(i => i.date)) === '["2026-11-30"]', '31 Oct monthly: 30 Nov in the window, 31 Dec outside it', JSON.stringify(eomUp.map(i => i.date)));
  const eomDec = API.upcomingItems([], [{ ...eom, nextRunDate: '2026-12-31' }], [], '2026-12-25', 'SGD', 14);
  ok(JSON.stringify(eomDec.map(i => i.date)) === '["2026-12-31"]', 'and 31 Dec, then 31 Jan outside the window', JSON.stringify(eomDec.map(i => i.date)));
  // A transfer that repeats is still left out, and a duplicate schedule is listed once per date.
  ok(API.upcomingItems([], [{ ...groceries, transferGroup: 'tg' }], [], today, 'SGD', 14).length === 0, 'a repeating transfer is left out, as before');
  ok(API.upcomingItems([], [groceries, { ...groceries, id: 'dup' }], [], today, 'SGD', 14).length === 2, 'two copies of one schedule list each date once');
}

// ── B-09 ──────────────────────────────────────────────────────────────────
group('B-09 — Analytics all time equals the months added up');
{
  // PLAN.md's book. Its "S$120" was the figure under the old payback rule; with
  // B-39 October's S$60 back clears its own S$20 and the S$40 extra is a
  // refund, so every page agrees on S$100 (Finance has the before and after).
  state.accounts = [{ name: 'DBS', currency: 'SGD', balance: 0 }];
  state.transactions = [
    txn({ type: 'income', category: 'Salary', amount: 1000, date: '2026-09-01' }),
    txn({ category: 'Food & Drink', amount: 100, date: '2026-09-10' }),
    txn({ type: 'payback', category: 'Food & Drink', amount: 60, date: '2026-10-05' }),
    txn({ category: 'Food & Drink', amount: 20, date: '2026-10-12' }),
  ];
  const all = API.allTimeStats(state.transactions, ['SGD']).SGD;
  const { byCur } = API.monthlyInOut(['2026-09', '2026-10']);
  const monthsExp = Object.values(byCur.SGD).reduce((s, m) => s + m.exp, 0);
  const yr = API.yearReview(state.transactions, state.accounts, 2026, '2026-12-08', 'SGD').byCur.SGD;
  ok(all.exp === 100, 'Total Expenses (all time) S$100 (one pass over the whole book said S$60)', all.exp);
  ok(near(all.exp, monthsExp), 'equals the Monthly In & Out months added up', `${all.exp} vs ${monthsExp}`);
  ok(near(all.exp, yr.spent), 'equals Year in review', `${all.exp} vs ${yr.spent}`);
  ok(all.back === 40 && all.net === 940, 'the S$40 over October\'s Food spending is money back in net (S$940)', JSON.stringify([all.back, all.net]));
  ok(API.savingsRateDisplay(all).text === '90.0%' && yr.kept === 90, 'and the savings rates agree (90.0%)', `${API.savingsRateDisplay(all).text} vs ${yr.kept}`);
  // Net all time equals what the account moved.
  ok(near(all.net, API.effectiveBal(state.accounts[0])), 'net all time equals the balance it moved (S$940)');
  // Several currencies, kept apart.
  state.transactions.push(txn({ category: 'Food & Drink', amount: 30, currency: 'MYR', account: 'MBB', date: '2026-10-02' }));
  const two = API.allTimeStats(state.transactions, ['SGD', 'MYR']);
  ok(two.SGD.exp === 100 && two.MYR.exp === 30 && two.MYR.savingsRate === null, 'each currency on its own');
  // v2.8 (Ruling 1): all time counts rows up to today.
  ok(/soFarAll = allTxns\.filter\(t => t\.date <= today8\);\s*const statsByCur = allTimeStats\(soFarAll, currencies\);/.test(HTML), 'renderAnalytics uses it, on the rows up to today');
  state.transactions = []; state.accounts = [];
}

// ── B-10 ──────────────────────────────────────────────────────────────────
group('B-10 — no roll over for months before a budget existed');
{
  const groceries = { id: 'g', category: 'Groceries', amount: 400, currency: 'SGD', rollover: true, createdAt: '2026-12-01' };
  const lim = (b, txns, m) => API.pfmtBudgetLimit(b, txns, m, 'SGD');
  ok(lim(groceries, [], '2026-12') === 400, 'Groceries S$400 made 1 Dec, roll over on, nothing spent in November: December S$400 (was S$800)', lim(groceries, [], '2026-12'));
  const dec = [txn({ category: 'Groceries', amount: 100, date: '2026-12-05' })];
  ok(lim(groceries, dec, '2027-01') === 700, 'in January, December\'s unused S$300 rolls over as before (S$700)', lim(groceries, dec, '2027-01'));
  const old = { ...groceries }; delete old.createdAt;
  ok(lim(old, [], '2026-12') === 800, 'a budget with no created_at behaves exactly as today (S$800)');
  ok(lim({ ...groceries, createdAt: '' }, [], '2026-12') === 800, 'an empty created_at too');
  // The server's own timestamp, read on this runtime's clock (the phone's in the app).
  const mid = { ...groceries, createdAt: '2026-12-15T04:00:00+00:00' };
  ok(API.pfmtSetUpMonth(mid) === '2026-12' && lim(mid, [], '2026-12') === 400, 'a full created_at timestamp works the same');
  const local = new Date(2026, 11, 1, 1, 30).toISOString();   // 01:30 on 1 Dec on this machine's clock
  ok(API.pfmtSetUpMonth({ createdAt: local }) === '2026-12', 'a timestamp is read on the local clock: 01:30 on 1 Dec is December even where UTC says 30 Nov', local);
  ok(API.pfmtSetUpMonth({ createdAt: '2026-12-01' }) === '2026-12', 'a plain date (what pfmt-notify sends, in Singapore time) is taken as local');
  ok(API.pfmtSetUpMonth({ createdAt: 'not a date' }) === '' && API.pfmtSetUpMonth(null) === '', 'an unreadable or missing created_at means "as before"');
  const nov = { ...groceries, createdAt: '2026-11-20' };
  ok(lim(nov, [], '2026-12') === 800, 'made in November: December rolls November over, as before');
  ok(lim({ ...groceries, rollover: false }, [], '2026-12') === 400, 'roll over off: unchanged');

  // The raise case is L-10; for now Edit Budget says how roll over works it out.
  state.budgets = [{ id: 't', category: 'Transport', amount: 300, currency: 'SGD', rollover: true }, { id: 'f', category: 'Food & Drink', amount: 300, currency: 'SGD' }];
  const hint = boxes['budget-roll-hint'] = box(), eid = boxes['budget-edit-id'] = box(), amt = boxes['budget-amount'] = box();
  eid.value = 't'; amt.value = '500'; API.refreshRollHint();
  ok(hint.hidden === false && hint.textContent === "Roll over works out last month's unused amount with the new limit.", 'Edit Budget, roll over on, amount changed: the hint shows', hint.textContent);
  amt.value = '300'; API.refreshRollHint();
  ok(hint.hidden === true, 'amount as it was: no hint');
  eid.value = 'f'; amt.value = '500'; API.refreshRollHint();
  ok(hint.hidden === true, 'roll over off: no hint');
  eid.value = ''; amt.value = '500'; API.refreshRollHint();
  ok(hint.hidden === true, 'a new budget: no hint');
  state.language = 'zh'; eid.value = 't'; amt.value = '500'; API.refreshRollHint();
  ok(hint.textContent === '结转会按新的限额计算上月未用的金额。', 'and in Chinese', hint.textContent);
  state.language = 'en'; state.budgets = [];
  ok(/createdAt: new Date\(\)\.toISOString\(\) \};\s*state\.budgets\.push\(bgt\)/.test(HTML), 'a budget made in the app has its createdAt at once, not only after a reload');
}

// ── B-11 ──────────────────────────────────────────────────────────────────
group('B-11 — bills aren\'t MISSED for months before they existed');
{
  const phone = { id: 'p', name: 'Phone', amount: 45, currency: 'SGD', category: 'Bills', dueDay: 10, createdAt: '2026-12-07' };
  const today = '2026-12-08';
  ok(API.pfmtBillStatus(phone, null, '2026-06', today) === 'notyet', 'a phone bill added in December: June is "Not set up yet", not MISSED');
  ok(API.pfmtBillStatus(phone, null, '2026-11', today) === 'notyet', 'November too');
  ok(API.pfmtBillStatus(phone, null, '2026-12', today) === 'due', 'December, its first month, is due as usual');
  ok(API.pfmtBillStatus(phone, null, '2027-01', today) === 'upcoming', 'January is upcoming');
  ok(API.pfmtBillStatus(phone, { id: 'x', amount: 45 }, '2026-06', today) === 'paid', 'a month before created_at with a matching payment is Paid (the book wins, PM)');
  const old = { ...phone }; delete old.createdAt;
  ok(API.pfmtBillStatus(old, null, '2026-06', today) === 'missed', 'a bill with no created_at behaves exactly as today (MISSED)');
  ok(/if \(r\.bill\.isActive === false \|\| r\.status === 'notyet'\) return;/.test(HTML), '"Not set up yet" months are left out of Paid and Still to pay, so S$45 is not in June\'s Outstanding');
  ok(/!paid && !paused && !notyet(?: && !later)? \?/.test(HTML), 'and offer no "Log payment"');
  ok(/bills_status_notyet:'Not set up yet'/.test(HTML) && /bills_status_notyet:'尚未设立'/.test(HTML), 'the label is in English and Chinese');
  ok(/createdAt: new Date\(\)\.toISOString\(\) \};\s*state\.bills\.push\(bill\)/.test(HTML), 'a bill made in the app has its createdAt at once');
}

// ── B-12 ──────────────────────────────────────────────────────────────────
group('B-12 — Budgets overview: Remaining is each budget\'s room added up');
{
  state.filterMonth = '2026-12';
  state.budgets = [{ id: 'b1', category: 'Food & Drink', amount: 500, currency: 'SGD' },
                   { id: 'b2', category: 'Transport', amount: 300, currency: 'SGD' }];
  state.transactions = [txn({ category: 'Food & Drink', amount: 700 }), txn({ category: 'Transport', amount: 100 })];
  const o = API.budgetOverviewByCur(state.budgets).SGD;
  ok(o.room === 200, 'Food S$700 of S$500 and Transport S$100 of S$300: Remaining S$200 (was S$0)', JSON.stringify(o));
  ok(o.over === 200, '"S$200 over" is shown on its own', JSON.stringify(o));
  ok(o.total === 800 && o.spent === 800, 'the bar above still reads S$800 of S$800');
  state.transactions = [txn({ category: 'Food & Drink', amount: 120 }), txn({ category: 'Transport', amount: 30 })];
  const u = API.budgetOverviewByCur(state.budgets).SGD;
  ok(u.room === 650 && u.over === 0, 'nothing over: Remaining is the plain difference (S$650) and no over line', JSON.stringify(u));
  // Each currency on its own.
  state.budgets.push({ id: 'b3', category: 'Food & Drink', amount: 1000, currency: 'MYR' });
  state.transactions.push(txn({ category: 'Food & Drink', amount: 1100, currency: 'MYR', account: 'MBB' }));
  const m = API.budgetOverviewByCur(state.budgets);
  ok(m.MYR.room === 0 && m.MYR.over === 100 && m.SGD.room === 650, 'each currency is added up on its own', JSON.stringify(m));
  state.budgets = []; state.transactions = [];
}

// ── B-15 ──────────────────────────────────────────────────────────────────
group('B-15 — your rates belong to the home currency they were set against');
{
  state.currency = 'SGD';
  state.fx = { base: 'SGD', rates: { MYR: 3.30, USD: 0.74 }, manual: { MYR: 3.20 } };   // a book from before B-15
  ok(API.fxRate('MYR') === 3.20, 'an old book: your MYR 3.20 applies, exactly as before');
  API.setHomeCurrency('USD');
  state.fx = { ...state.fx, base: 'USD', rates: { MYR: 4.40, SGD: 1.35 } };            // the ECB rates for the new home
  ok(API.fxRate('MYR') === 4.40, 'home switched to USD: MYR uses the ECB rate (4.40), not 3.20', API.fxRate('MYR'));
  ok(state.fx.manualBy && state.fx.manualBy.SGD && state.fx.manualBy.SGD.MYR === 3.20, 'your 3.20 is kept, against SGD (ignored, not deleted)', JSON.stringify(state.fx.manualBy));
  ok(JSON.stringify(state.fx.manual) === '{}', 'and nothing still reads it as a USD rate');
  // A rate set under USD is its own.
  state.fx.manualBy.USD = { MYR: 4.50 }; API.fxStoreManual(state.fx.manualBy);
  ok(API.fxRate('MYR') === 4.50, 'a rate set while home is USD applies under USD');
  API.setHomeCurrency('SGD');
  state.fx = { ...state.fx, base: 'SGD', rates: { MYR: 3.30 } };
  ok(API.fxRate('MYR') === 3.20, 'switching back to SGD brings MYR 3.20 back', API.fxRate('MYR'));
  ok(state.fx.manualBy.USD.MYR === 4.50, 'and the USD set waits for USD');
  API.setHomeCurrency('SGD');
  ok(API.fxRate('MYR') === 3.20, 'choosing the same home again changes nothing');
  // An old set saved with its home noted is read against that home.
  ok(JSON.stringify(API.fxManualSets({ manual: { MYR: 3.1 }, manualHome: 'AUD' }, 'SGD')) === '{"AUD":{"MYR":3.1}}', 'fx.manualHome, when known, says whose set it is');
  ok(JSON.stringify(API.fxManualSets({}, 'SGD')) === '{}' && JSON.stringify(API.fxManualSets(undefined, 'SGD')) === '{}', 'no rates set: nothing');
  // No rates of your own: switching home writes nothing to fx.
  state.fx = { base: 'SGD', rates: { MYR: 3.30 } };
  API.setHomeCurrency('USD');
  ok(!('manualBy' in state.fx) && state.currency === 'USD', 'no rates of your own: the switch leaves fx as it was');
  state.currency = 'SGD'; state.fx = undefined;
}

// ── B-16 ──────────────────────────────────────────────────────────────────
group('B-16 — goals refuse negative amounts');
{
  ok(API.goalNegativeBox(-500, 0) === 'goal-current', 'Saved so far −500 is refused (that box gets the focus)');
  ok(API.goalNegativeBox(0, -50) === 'goal-monthly', 'Monthly −50 is refused');
  ok(API.goalNegativeBox(0, 0) === null && API.goalNegativeBox(1200, 300) === null, '0 and positive amounts are fine');
  // QA: a goal linked to a card at −S$200 shows −200.00 in the locked box; that is the account, not a typo.
  ok(API.goalNegativeBox(-200, 0, true) === null, 'a goal linked to an account below zero saves (its Saved so far is the account\'s balance)');
  ok(API.goalNegativeBox(-200, -50, true) === 'goal-monthly', 'but its Monthly, which is typed, still cannot be below 0');
  ok(/id="goal-current" min="0"/.test(HTML) && /id="goal-monthly" min="0"/.test(HTML) && /id="goal-target" min="0"/.test(HTML), 'the boxes have min=0');
  ok(/toast_goal_min_zero:'Must be 0 or more'/.test(HTML) && /toast_goal_min_zero:'必须为 0 或以上'/.test(HTML), '"Must be 0 or more", in English and Chinese');
  ok(/const negBox = goalNegativeBox\(current, monthly, !!linkedAccount\);\s*if \(negBox\) \{ showToast\(t\('toast_goal_min_zero'\)/.test(HTML), 'saveGoal checks before anything is written');
}

// ── B-40 ──────────────────────────────────────────────────────────────────
group('B-40 — Accounts show the balance today; later rows are scheduled');
{
  TODAY = '2026-12-07';
  state.currency = 'SGD'; state.fx = undefined;
  const dbs = { id: 'a1', name: 'DBS', currency: 'SGD', balance: 5000 };
  state.accounts = [dbs];
  state.transactions = [txn({ description: 'Rent', category: 'Housing', amount: 1800, date: '2027-01-01' })];
  ok(API.balanceToday(dbs) === 5000, 'DBS opens at S$5,000; January rent entered on 7 Dec: Accounts shows S$5,000 (was S$3,200)', API.balanceToday(dbs));
  ok(API.scheduledLine(dbs, TODAY) === '−S$1,800.00 scheduled · 1 Jan', 'with "−S$1,800.00 scheduled · 1 Jan" under it', API.scheduledLine(dbs, TODAY));
  ok(API.effectiveBal(dbs) === 3200, 'the Statement and the backup still count every row (S$3,200)');
  ok(API.netWorthInHome().net === 5000, 'the ≈ total uses S$5,000');
  // A goal linked to DBS.
  const uuid = '11111111-2222-3333-4444-555555555555';
  state.userId = 'u1';
  state.goals = [{ id: uuid, name: 'House', target: 10000, current: 3200, currency: 'SGD', linkedAccount: 'DBS' }];
  writes.length = 0;
  API.syncLinkedGoals();
  ok(state.goals[0].current === 5000, 'a goal linked to DBS shows S$5,000');
  ok(writes.length === 0, 'and a goal saved under the old rule (S$3,200, every row counted) is not re-saved for it', JSON.stringify(writes));
  state.goals[0].current = 4100;   // stale for another reason: the usual sync writes today's figure
  API.syncLinkedGoals();
  ok(writes.length === 1 && writes[0].table === 'goals' && writes[0].body.current === 5000, 'a goal that is out of date anyway is written with today\'s S$5,000', JSON.stringify(writes));
  writes.length = 0;
  API.syncLinkedGoals();
  ok(writes.length === 0, 'and only once');
  // On 1 Jan everything moves together.
  TODAY = '2027-01-01';
  ok(API.balanceToday(dbs) === 3200 && API.scheduledLine(dbs, TODAY) === '' && API.netWorthInHome().net === 3200, 'on 1 Jan: S$3,200 everywhere and nothing scheduled');
  API.syncLinkedGoals();
  ok(state.goals[0].current === 3200, 'the goal follows (S$3,200)');
  // Several rows to come, in and out.
  TODAY = '2026-12-07';
  state.transactions.push(txn({ type: 'income', category: 'Salary', amount: 4000, date: '2026-12-25' }));
  ok(API.scheduledLine(dbs, TODAY) === '+S$2,200.00 scheduled · 2 from 25 Dec', 'two rows to come: their sum and the first date', API.scheduledLine(dbs, TODAY));
  ok(API.balanceToday(dbs) === 5000, 'still S$5,000 today');
  state.language = 'zh';
  ok(API.scheduledLine(dbs, TODAY) === '+S$2,200.00 已排期 · 2 笔，自 25 Dec 起', 'in Chinese', API.scheduledLine(dbs, TODAY));
  state.language = 'en';
  // A row dated today is today's.
  state.transactions = [txn({ amount: 50, date: '2026-12-07' })];
  ok(API.balanceToday(dbs) === 4950 && API.scheduledLine(dbs, TODAY) === '', 'a row dated today counts today, with nothing scheduled');
  // Another account's or currency's rows never count.
  state.transactions = [txn({ amount: 50, date: '2027-01-01', account: 'OCBC' }), txn({ amount: 50, date: '2027-01-01', currency: 'MYR' })];
  ok(API.scheduledOf(dbs, TODAY).n === 0, 'only this account\'s rows in its own currency are scheduled');
  ok(/\$\{later \? `<span class="account-sched">\$\{state\.balancesMasked \? esc\(t\('acc_scheduled_masked'\)\) : esc\(later\)\}/.test(HTML), 'the line sits under the balance, and hidden balances hide its amount');
  state.accounts = []; state.transactions = []; state.goals = []; state.userId = null; TODAY = '2026-12-08';
}

// ── B-40 and Release 1: a goal at today's figure saves a row moved past today ──
// Found by fuzz.js (seed 5) on the Release 1 build: with no later rows the
// old and new rules agree, so "the old rule" was read into a goal that was
// already at today's figure, and moving a row past today never reached the
// server (the screen showed one figure, the server kept the other).
group('B-40: a goal already at today\'s figure saves a row moved past today');
{
  TODAY = '2026-12-07';
  const dbs = { id: 'a1', name: 'DBS', balance: 5000, currency: 'SGD' };
  state.accounts = [dbs]; state.userId = 'u1';
  const rent = txn({ description: 'Rent', category: 'Housing', amount: 1800, date: '2026-12-01' });
  state.transactions = [rent];
  state.goals = [{ id: '11111111-2222-3333-4444-666666666666', name: 'Flat', target: 10000, current: 3200, currency: 'SGD', linkedAccount: 'DBS' }];
  writes.length = 0;
  API.syncLinkedGoals();
  ok(writes.length === 0 && state.goals[0].current === 3200, '(set-up) the goal is at today\'s S$3,200: nothing to write', JSON.stringify(writes));
  rent.date = '2027-01-01';   // the rent's date moved past today
  API.syncLinkedGoals();
  ok(state.goals[0].current === 5000 && writes.length === 1 && writes[0].body.current === 5000, 'moving the rent past today shows S$5,000 and saves S$5,000', JSON.stringify(writes));
  state.accounts = []; state.transactions = []; state.goals = []; state.userId = null; TODAY = '2026-12-08';
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'} — ${passed} checks passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
