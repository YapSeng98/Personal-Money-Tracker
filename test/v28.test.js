#!/usr/bin/env node
/*
 * v2.8 · honest figures (Finance Manager, Rulings 1–3 and the Accountant's 5 points, handoff 30 Dec 2026).
 *
 * The page's own functions, read out of index.html by name, on made-up books only:
 *   • a month in progress counts rows dated up to today ("so far"); later rows are "scheduled" = whole − so far, in
 *     cents, so so far + scheduled = the whole month exactly; past months never change;
 *   • Net so far = the change in balances from last month end to today (and the net worth point is today);
 *   • "fixed" = a row that ticks a bill or comes from a repeat; fixed + everyday = Spent to the cent; everyday per day;
 *   • budget pace runs on the room left after fixed spending, scheduled rows and unpaid bills;
 *   • G5: a month in progress leaves fixed and one-payment rows out of same-day comparisons (categories and the total);
 *   • the Monthly Review chip: same days, 20% and S$20.00; Kept "of income received"; shares in tenths add to 100.0;
 *   • S6: last month's unpaid bill is late, not missed, for 7 days, and named with its month in Next 14 days.
 * Hand figures are from the Finance Manager's tables and the Accountant's kit (qa/acct-kit/acct-v28-honest-figures.js).
 *   TZ=Asia/Singapore node test/v28.test.js        SEED=n replays the random books
 */
'use strict';
const fs = require('fs'), path = require('path');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function extract(name) {
  for (const p of [new RegExp(`\\nfunction ${name}\\s*\\(`), new RegExp(`\\n(?:const|let) ${name}\\s*=`)]) {
    const m = HTML.match(p);
    if (!m) continue;
    const start = m.index + 1, line = HTML.slice(start, HTML.indexOf('\n', start));
    if (/^(const|let) /.test(line) && /;\s*(\/\/.*)?$/.test(line) && (line.match(/[{[(]/g) || []).length === (line.match(/[}\])]/g) || []).length) return line;
    let from = HTML.indexOf('{', start);
    if (/^function /.test(line)) { let pd = 0, j = HTML.indexOf('(', start); for (; j < HTML.length; j++) { if (HTML[j] === '(') pd++; else if (HTML[j] === ')' && --pd === 0) break; } from = HTML.indexOf('{', j); }
    let d = 0;
    for (let i = from; i < HTML.length; i++) { if (HTML[i] === '{') d++; else if (HTML[i] === '}' && --d === 0) return HTML.slice(start, i + 1); }
  }
  return `const ${name} = undefined;`;   // missing on an older build: its checks fail, they don't crash the run
}
const N = ['PFMT_CLAIMS_CATEGORY', 'pfmtIsFlow', 'PFMT_MARKET_CATEGORY', 'PFMT_CORRECTION_CATEGORY', 'pfmtAdjustKind', 'pfmtIsEarnOrSpend', 'pfmtPaybackOffsets',
  'pfmtNetSpent', 'pfmtPrevMonth', 'pfmtSetUpMonth', 'pfmtDaysInMonth', 'pfmtBudgetSpent', 'pfmtCategorySpentTo', 'PFMT_TREND_MIN_PCT', 'PFMT_TREND_MIN_AMT',
  'PFMT_TOTAL_MIN_AMT', 'pfmtFixedRowIds', 'pfmtFixedSplit', 'pfmtG5Skip', 'pfmtMonthRows', 'pfmtFixedByMonth', 'pfmtSpendTrends', 'pfmtTotalVsUsual', 'pfmtBudgetRollover',
  'pfmtBudgetLimit', 'pfmtBillDueDate', 'pfmtMatchBills', 'PFMT_LATE_WINDOW_DAYS', 'pfmtLateWindow', 'pfmtBillStatus', 'pfmtDaysUntil', 'pfmtBillsToRemind', 'pfmtLatePaid',
  'paybackOffsets', 'isFlow', 'legsByGroup', 'transferPartner', 'isCrossCurrencyLeg', 'isAssetGroup', 'localYM', 'localDateStr', 'daysInMonth', 'daysSoFarIn',
  'sortTxnsDesc', 'getMonthTxns', 'curStats', 'txnBalanceEffect', 'balanceOn', 'balanceToday', 'stmtMonthEnd', 'netWorthSeries', 'getBudgetSpent', 'prevMonthKey',
  'nextMonthKey', 'addDaysStr', 'recurNextAfter', 'upcomingItems', 'budgetPace', 'yearReview', 'soFarRows', 'monthStatsSoFar', 'monthScheduled', 'monthCutDay',
  'monthEveryday', 'SAVINGS_RATE_MAX_MULTIPLE', 'pctText', 'keptRate', 'keptSummary', 'keptHeadlineText', 'reviewPrev', 'reviewChip', 'tenthPercents', 'CUR_SYM', 'fmtWithCur', 'fmtSigned', 'TRANSLATIONS', 't', 'tFill', 'monthlyInOut', 'monthFlowData', 'summaryMonthKeys', 'allTimeStats', 'pfmtCategoryLabel', 'spendCatName', 'esc', 'soFarTag', 'laterText', 'msumOpen', 'renderMonthlySummary', 'monthFlowDetail', 'lineIcon', 'getMonthLabel', 'fmtDate',
  // Round 4 (1 Jan 2027): the count ruling and QA gate 1's words
  'countEvents', 'monthCountSoFar', 'monthCountSub', 'getBudgetLimit', 'isBudgetOver', 'upcomingDue', 'dashboardInsights', 'budgetSchedNote',
  'savingsRateDisplay', '_reviewYear', 'reviewYears', 'openYearReview', 'renderYearReview'];
let CLOCK = '2026-12-23T10:00:00+08:00';
const RealDate = Date;
class FakeDate extends RealDate { constructor(...a) { a.length ? super(...a) : super(CLOCK); } static now() { return new RealDate(CLOCK).getTime(); } }
const SRC = 'let _legIndex=null,_legIndexOf=null,_legIndexLen=-1,_legIndexVer=-1,_txnVersion=0;\n' + N.map(extract).join('\n') + `;return {${N.join(',')}}`;
function at(clock, txns, accounts, budgets, bills) {
  CLOCK = clock;
  const state = { currency: 'SGD', language: 'en', transactions: txns, accounts: accounts || [], budgets: budgets || [], bills: bills || [], filterMonth: clock.slice(0, 7) };
  return new Function('state', 'Date', SRC)(state, FakeDate);
}
let pass = 0, fail = 0;
const ok = (c, name, detail) => { if (c) pass++; else { fail++; console.log(`  FAIL  ${name}${detail !== undefined ? '\n        ' + String(detail).slice(0, 300) : ''}`); } };
const check = (name, fn, want) => { let got; try { got = fn(); } catch (e) { got = 'ERROR ' + e.message; } ok(JSON.stringify(got) === JSON.stringify(want), name, `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
const group = n => console.log('\n' + n);
const c = v => Math.round(v * 100);
let id = 0;
const r = (date, type, amount, category, account = 'DBS', description = '', cur = 'SGD', x = {}) => Object.assign({ id: 'r' + (++id), date, type, amount, category, currency: cur, account, description }, x);

// CAL-1 (calendar-spec §4) with the R2 bills and budgets, as the Accountant's kit has it.
const bookC = () => [r('2026-11-30', 'expense', 8, 'Food & Drink'), r('2026-12-01', 'expense', 1800, 'Rental', 'DBS', 'Room rent'), r('2026-12-05', 'expense', 90, 'Food & Drink', 'DBS', 'Dinner'),
  r('2026-12-05', 'expense', 12.5, 'Transport'), r('2026-12-08', 'payback', 45, 'Food & Drink'), r('2026-12-10', 'expense', 500, 'Transfer', 'DBS', '', 'SGD', { transferGroup: 'tg_1' }),
  r('2026-12-10', 'income', 500, 'Transfer', 'OCBC', '', 'SGD', { transferGroup: 'tg_1' }), r('2026-12-12', 'income', 5000, 'Salary'), r('2026-12-15', 'expense', 30, 'Claims'),
  r('2026-12-18', 'expense', 200, 'Gain/Loss', 'Investment'), r('2026-12-20', 'expense', 1000, 'Gold', 'DBS', '', 'SGD', { transferGroup: 'ag_1' }), r('2026-12-20', 'asset', 1000, 'Gold', 'Gold', '', 'SGD', { transferGroup: 'ag_1' }),
  r('2026-12-20', 'payback', 30, 'Claims'), r('2026-12-21', 'payback', 20, 'Transport'), r('2026-12-22', 'expense', 25, 'Food & Drink', 'Maybank', '', 'MYR'),
  r('2026-12-23', 'expense', 6.8, 'Food & Drink'), r('2026-12-23', 'expense', 13.2, 'Food & Drink', 'DBS', 'Lunch'), r('2026-12-28', 'expense', 120, 'Entertainment', 'DBS', 'Concert tickets')];
const accC = ['DBS', 'OCBC', 'Investment', 'Gold'].map(name => ({ name, currency: 'SGD', balance: 0 })).concat([{ name: 'Maybank', currency: 'MYR', balance: 0 }]);
const rentBill = { id: 'b-rent', name: 'Room rent', amount: 1800, category: 'Rental', account: 'DBS', currency: 'SGD', dueDay: 1, isActive: true };
const billsC = [rentBill, { id: 'b-net', name: 'Internet', amount: 49.9, category: 'Bills', currency: 'SGD', dueDay: 21, isActive: true },
  { id: 'b-phone', name: 'Phone', amount: 45, category: 'Bills', currency: 'SGD', dueDay: 28, isActive: true },
  { id: 'b-elec', name: 'Electricity', amount: 96.4, category: 'Bills', currency: 'SGD', dueDay: 31, isActive: true, amountVaries: true, createdAt: '2026-12-01' }];
const budC = [{ category: 'Rental', amount: 1800, currency: 'SGD' }, { category: 'Entertainment', amount: 100, currency: 'SGD' }, { category: 'Food & Drink', amount: 400, currency: 'SGD' }, { category: 'Shopping', amount: 200, currency: 'SGD' }];
// The Analyst's probe book (fa-probe.js), budgets Rental 1,800 · Food 500 · Shopping 100.
const bookP = () => [r('2026-09-01', 'expense', 1800, 'Rental', 'DBS', 'Room rent'), r('2026-09-10', 'expense', 400, 'Food & Drink'), r('2026-09-25', 'income', 5000, 'Salary'),
  r('2026-10-01', 'expense', 1800, 'Rental', 'DBS', 'Room rent'), r('2026-10-12', 'expense', 450, 'Food & Drink'), r('2026-10-25', 'income', 5000, 'Salary'),
  r('2026-11-01', 'expense', 1800, 'Rental', 'DBS', 'Room rent'), r('2026-11-03', 'expense', 4, 'Transport'), r('2026-11-14', 'expense', 380, 'Food & Drink'), r('2026-11-20', 'expense', 6, 'Shopping'), r('2026-11-25', 'income', 5000, 'Salary'),
  r('2026-12-01', 'expense', 1800, 'Rental', 'DBS', 'Room rent'), r('2026-12-03', 'expense', 10, 'Transport'), r('2026-12-05', 'expense', 60, 'Food & Drink'), r('2026-12-08', 'expense', 15, 'Shopping'), r('2026-12-15', 'expense', 190, 'Food & Drink'),
  r('2026-12-31', 'expense', 210, 'Bills', 'DBS', 'Insurance (entered early)'), r('2026-09-20', 'expense', 300, 'Food & Drink', 'Maybank', 'JB trip', 'MYR'), r('2026-12-22', 'expense', 25, 'Food & Drink', 'Maybank', 'Lunch in JB', 'MYR')];
const accP = [{ name: 'DBS', currency: 'SGD', balance: 2000 }, { name: 'OCBC Savings', currency: 'SGD', balance: 10000 }, { name: 'Maybank', currency: 'MYR', balance: 1000 }];
const budP = [{ category: 'Rental', amount: 1800, currency: 'SGD' }, { category: 'Food & Drink', amount: 500, currency: 'SGD' }, { category: 'Shopping', amount: 100, currency: 'SGD' }];

console.log('\nv2.8 · honest figures');

group('Ruling 1: one cut, rows up to today; later rows are scheduled');
{ const A = at('2026-12-23T10:00:00+08:00', bookC(), accC, budC, billsC);
  check('CAL-1 23 Dec: Spent so far S$1,895.00 (the Concert on 28 Dec is later)', () => c(A.monthStatsSoFar('SGD', '2026-12').exp), 189500);
  check('CAL-1: scheduled +S$120.00 spending and no income; so far + scheduled = the whole month S$2,015.00', () => { const s = A.monthScheduled('SGD', '2026-12'); return [c(s.spent), c(s.income), c(A.monthStatsSoFar('SGD', '2026-12').exp) + c(s.spent)]; }, [12000, 0, 201500]);
  check('CAL-1: Net this month so far +S$2,942.50 (5,000 − 1,895 − 200 + 37.50)', () => c(A.monthStatsSoFar('SGD', '2026-12').net), 294250);
  check('CAL-1: … = Σ SGD balances today − Σ at 30 Nov', () => accC.filter(a => a.currency === 'SGD').reduce((s, a) => s + c(A.balanceToday(a)) - c(A.balanceOn(a, '2026-11-30')), 0), 294250);
  check('CAL-1: MYR so far RM25.00, nothing scheduled', () => [c(A.monthStatsSoFar('MYR', '2026-12').exp), c(A.monthScheduled('MYR', '2026-12').spent)], [2500, 0]);
  check('CAL-1, Room rent a bill: everyday S$95.00, fixed S$1,800.00, per day S$4.13 (95 ÷ 23)', () => { const e = A.monthEveryday('SGD', '2026-12'); return [c(e.everyday), c(e.fixed), c(e.perDay), e.days]; }, [9500, 180000, 413, 23]);
  check('November is a past month: so far is the whole month, nothing scheduled', () => [c(A.monthStatsSoFar('SGD', '2026-11').exp), c(A.monthScheduled('SGD', '2026-11').spent)], [800, 0]);
  check('January is a future month: so far S$0.00', () => c(A.monthStatsSoFar('SGD', '2027-01').exp), 0); }
{ const T = [r('2026-12-03', 'expense', 50, 'Food & Drink'), r('2026-12-04', 'payback', 60, 'Food & Drink'), r('2026-12-28', 'expense', 30, 'Food & Drink')], A = at('2026-12-23T10:00:00+08:00', T, accP);
  check('a payback beyond its category so far: so far S$0.00, whole S$20.00, scheduled +S$20.00 (a difference, not the S$30.00 row)', () => [c(A.monthStatsSoFar('SGD', '2026-12').exp), c(A.monthScheduled('SGD', '2026-12').spent)], [0, 2000]);
  const T2 = [r('2026-12-03', 'expense', 50, 'Food & Drink'), r('2026-12-28', 'payback', 20, 'Food & Drink'), r('2026-12-28', 'income', 5000, 'Salary')], B = at('2026-12-23T10:00:00+08:00', T2, accP);
  check('a payback and a salary dated 28 Dec: scheduled −S$20.00 (payback) and +S$5,000.00 income', () => { const s = B.monthScheduled('SGD', '2026-12'); return [c(s.spent), c(s.income)]; }, [-2000, 500000]); }
{ const A = at('2026-12-23T10:00:00+08:00', bookP(), accP, budP);
  check('probe 23 Dec: Year in review Spent S$8,715.00 so far, +S$210.00 later', () => { const y = A.yearReview(bookP(), accP, 2026, '2026-12-23', 'SGD').byCur.SGD; return [c(y.spent), c(y.later)]; }, [871500, 21000]);
  check('probe 23 Dec: the net worth point for December is today, S$18,285.00 = Accounts', () => [c(A.netWorthSeries(['2026-12']).SGD[0].total), accP.filter(a => a.currency === 'SGD').reduce((s, a) => s + c(A.balanceToday(a)), 0)], [1828500, 1828500]);
  check('probe: November stays its month end, S$20,360.00', () => c(A.netWorthSeries(['2026-11']).SGD[0].total), 2036000);
  const B = at('2026-12-23T10:00:00+08:00', bookP().concat([r('2026-12-05', 'expense', 10, '__proto__'), r('2026-12-06', 'expense', 5, 'constructor')]), accP, budP);
  check('F15: categories named "__proto__" and "constructor" stay in Spent: S$2,090.00 so far', () => c(B.monthStatsSoFar('SGD', '2026-12').exp), 209000); }

group('Kept, of income received (A-M6)');
{ const A = at('2026-12-23T10:00:00+08:00', bookP(), accP, budP);
  check('probe 23 Dec (no December income yet): the headline is November and the last 3 months', () => A.keptSummary('SGD', '2026-12').headline, 'Nov: kept 56.2% (S$2,810.00) · last 3 months 55.7% of income received');
  check('… and this month is not shown until it has income', () => A.keptSummary('SGD', '2026-12').soFar, null);
  const B = at('2026-12-23T10:00:00+08:00', bookC(), accC, budC, billsC);
  check('CAL-1 23 Dec: this month so far kept 62.1% (S$3,105.00); November N/A', () => { const k = B.keptSummary('SGD', '2026-12'); return [k.soFar.text, c(k.soFar.kept), k.lastKept.text, k.headline]; }, ['62.1%', 310500, null, 'Nov: no income recorded']);
  check('spent beyond twice the income: no rate, "spent 3× income"', () => { const k = A.keptRate(100, 300); return [k.text, k.note]; }, [null, 'spent 3× income']); }

group('Monthly Review chip: same days, 20% and S$20.00 (A-M4)');
{ const P = bookP().filter(t => t.date <= '2026-12-05' || t.date === '2026-12-31'), A = at('2026-12-05T10:00:00+08:00', P, accP, budP);
  check('5 Dec Food S$60 against nothing by 5 Nov: no chip (was ▼ 84%)', () => A.reviewChip('Food & Drink', 'SGD', '2026-12'), '');
  check('5 Dec Transport S$10 against S$4: +S$6 is under S$20: no chip (was ▲ 150%)', () => A.reviewChip('Transport', 'SGD', '2026-12'), '');
  const B = at('2026-12-23T10:00:00+08:00', bookP(), accP, budP);
  check('23 Dec Food S$250 against S$380 by 23 Nov: ▼ 34%', () => B.reviewChip('Food & Drink', 'SGD', '2026-12'), '▼ 34%');
  check('23 Dec Shopping S$15 against S$6: no chip', () => B.reviewChip('Shopping', 'SGD', '2026-12'), '');
  check('a whole month against a whole month: November Food S$380 vs October S$450 is −16%: no chip', () => B.reviewChip('Food & Drink', 'SGD', '2026-11'), ''); }

group('G5 and the total line (A-M5)');
{ const T = [r('2026-09-01', 'expense', 1800, 'Rental'), r('2026-10-01', 'expense', 1800, 'Rental'), r('2026-11-03', 'expense', 1800, 'Rental'), r('2026-12-01', 'expense', 1800, 'Rental')], A = at('2026-12-02T10:00:00+08:00', T, accP);
  check('2 Dec, rent on the 1st (Nov on the 3rd): Rental is not running high (was +50%)', () => A.pfmtSpendTrends(T, '2026-12', 2, 'SGD').some(x => x.category === 'Rental' && x.high), false);
  check('2 Dec total line: silent, but it still states S$1,800.00 so far', () => { const s = A.pfmtTotalVsUsual(T, '2026-12', 2, 'SGD', 'SGD', []); return [s.speak, c(s.now)]; }, [false, 180000]);
  check('a whole month compares whole with whole: December S$1,800 vs usual S$1,800, no change', () => { const s = A.pfmtTotalVsUsual(T, '2026-12', 31, 'SGD', 'SGD', []); return [s.whole, s.pct, s.speak]; }, [true, 0, false]);
  const F = [];
  ['2026-09', '2026-10', '2026-11'].forEach(m => F.push(r(m + '-03', 'expense', 50, 'Food & Drink'), r(m + '-08', 'expense', 50, 'Food & Drink'), r(m + '-20', 'expense', 200, 'Food & Drink')));
  ['03', '05', '07', '09'].forEach(d => F.push(r('2026-12-' + d, 'expense', 50, 'Food & Drink')));
  const B = at('2026-12-10T10:00:00+08:00', F, accP);
  check('10 Dec Food S$200 against S$100 by that day: running high (+100%)', () => { const x = B.pfmtSpendTrends(F, '2026-12', 10, 'SGD').find(x => x.category === 'Food & Drink'); return [x.high, x.pct, c(x.usual)]; }, [true, 100, 10000]);
  check('… and the total line speaks: +100%, S$200.00 vs S$100.00', () => { const s = B.pfmtTotalVsUsual(F, '2026-12', 10, 'SGD', 'SGD', []); return [s.speak, s.pct, c(s.cmp), c(s.usual)]; }, [true, 100, 20000, 10000]);
  const S = [r('2026-11-02', 'expense', 2, 'Food & Drink'), r('2026-12-02', 'expense', 5, 'Food & Drink')], D = at('2026-12-02T10:00:00+08:00', S, accP);
  check('S$5.00 against S$2.00: no comparison (was "150.0% more")', () => D.pfmtTotalVsUsual(S, '2026-12', 2, 'SGD', 'SGD', []).speak, false);
  // A bill-ticked row is fixed: Phone S$45 every month on the 2nd is left out of a same-day comparison, small as it is.
  const PH = [];
  ['2026-09', '2026-10', '2026-11'].forEach(m => PH.push(r(m + '-05', 'expense', 45, 'Bills', 'DBS', 'Phone'), r(m + '-06', 'expense', 30, 'Bills', 'DBS', 'Apps'), r(m + '-07', 'expense', 30, 'Bills', 'DBS', 'Apps'), r(m + '-08', 'expense', 30, 'Bills', 'DBS', 'Apps')));
  PH.push(r('2026-12-02', 'expense', 45, 'Bills', 'DBS', 'Phone'), r('2026-12-03', 'expense', 30, 'Bills', 'DBS', 'Apps'));
  const phone = { id: 'b-ph', name: 'Phone', amount: 45, category: 'Bills', currency: 'SGD', dueDay: 5, isActive: true }, E = at('2026-12-04T10:00:00+08:00', PH, accP, [], [phone]);
  check('a bill-ticked row is fixed: with the Phone bill, 4 Dec Bills compares S$30 with S$0 (no usual), not S$75', () => {
    const w = E.pfmtSpendTrends(PH, '2026-12', 4, 'SGD', [phone]).find(x => x.category === 'Bills'), wo = E.pfmtSpendTrends(PH, '2026-12', 4, 'SGD').find(x => x.category === 'Bills');
    return [w ? c(w.now) : null, wo ? c(wo.now) : null]; }, [null, null]);
  check('… and the fixed rows of a month are the bill-ticked and repeat rows only', () => Object.keys(E.pfmtFixedRowIds([phone], PH.concat([r('2026-12-03', 'expense', 9, 'Bills', 'DBS', 'Cloud', 'SGD', { recurringSource: 'tpl' })]), '2026-12', 'SGD')).length, 2); }

group('Budget pace on the room after fixed (A-M7, Ruling 2)');
{ const P = bookP().filter(t => t.date <= '2026-12-05' || t.date === '2026-12-31'), A = at('2026-12-05T10:00:00+08:00', P, accP, budP, [rentBill]);
  check('probe 5 Dec, rent a bill: everyday S$60.00 against pace S$96.77', () => { const p = A.budgetPace(P, budP, 'SGD', '2026-12', '2026-12-05', 'SGD'); return [c(p.spent), c(p.pace)]; }, [6000, 9677]);
  const B = at('2026-12-23T10:00:00+08:00', bookC(), accC, budC, billsC);
  check('CAL-1 23 Dec: everyday S$65.00 against S$445.16 on S$600.00 of room; Rental Paid, Entertainment Scheduled', () => {
    const p = B.budgetPace(bookC(), budC, 'SGD', '2026-12', '2026-12-23', 'SGD');
    return [c(p.spent), c(p.pace), c(p.room), p.rows.map(x => x.budget.category + ':' + (x.status || 'pace')).join(' ')]; },
    [6500, 44516, 60000, 'Rental:paid Entertainment:scheduled Food & Drink:pace Shopping:pace']);
  const noRent = bookC().filter(t => t.description !== 'Room rent'), C2 = at('2026-12-23T10:00:00+08:00', noRent, accC, budC, billsC);
  check('the rent not paid yet: Rental reads Not paid yet, its room still reserved', () => { const p = C2.budgetPace(noRent, budC, 'SGD', '2026-12', '2026-12-23', 'SGD'); return [p.rows[0].status, c(p.room)]; }, ['unpaid', 60000]); }

group('S6: last month\'s unpaid bill is late for 7 days (Ruling 3)');
{ const elec = billsC[3], A = at('2027-01-01T09:00:00+08:00', bookC(), accC, budC, billsC);
  check('1 Jan: Electricity (due 31 Dec, unpaid) is overdue (was missed)', () => A.pfmtBillStatus(elec, null, '2026-12', '2027-01-01'), 'overdue');
  check('7 Jan: still overdue', () => A.pfmtBillStatus(elec, null, '2026-12', '2027-01-07'), 'overdue');
  check('8 Jan: missed', () => A.pfmtBillStatus(elec, null, '2026-12', '2027-01-08'), 'missed');
  check('two months back is missed, even in the first week', () => A.pfmtBillStatus(Object.assign({}, elec, { createdAt: '' }), null, '2026-11', '2027-01-03'), 'missed');
  check('November, before the bill was set up (1 Dec), is not yet', () => A.pfmtBillStatus(elec, null, '2026-11', '2027-01-03'), 'notyet');
  check('a bill set up on 3 Jan: December is not yet', () => A.pfmtBillStatus(Object.assign({}, elec, { createdAt: '2027-01-03' }), null, '2026-12', '2027-01-03'), 'notyet');
  check('due day 30 in February 2027 (due 28 Feb): 1 Mar overdue', () => A.pfmtBillStatus(Object.assign({}, elec, { dueDay: 30 }), null, '2027-02', '2027-03-01'), 'overdue');
  const B = at('2027-01-03T09:00:00+08:00', bookC().concat([r('2026-12-21', 'expense', 49.9, 'Bills', 'DBS', 'Internet'), r('2026-12-28', 'expense', 45, 'Bills', 'DBS', 'Phone')]), accC, budC, billsC);
  check('3 Jan, Next 14 days: Electricity · December, late 3 days, listed once with its month; January\'s bills are not late', () => {
    const up = B.upcomingItems(billsC, B.getMonthTxns('2026-12').concat(B.getMonthTxns('2027-01')), [], '2027-01-03', 'SGD', 14).filter(i => i.kind === 'bill');
    return up.map(i => `${i.name}|${i.days}|${i.lateFrom || ''}`); }, ['Room rent|-2|', 'Electricity · December|-3|2026-12'].sort((a, b) => Number(a.split('|')[1]) - Number(b.split('|')[1])));
  check('8 Jan: December\'s Electricity has gone from Next 14 days', () => B.upcomingItems(billsC, [], [], '2027-01-08', 'SGD', 14).some(i => i.lateFrom), false);
  check('a bill set up in January has no December reminder', () => B.pfmtBillsToRemind([Object.assign({}, elec, { createdAt: '2027-01-02' })], [], '2026-12', '2027-01-03', 14, 'SGD').length, 0); }

group('Shares of a whole: tenths by largest remainder (point 5)');
{ const A = at('2026-12-23T10:00:00+08:00', [], accP);
  check('CAL-1: Rental 95.0, Food 3.4, Claims 1.6', () => A.tenthPercents([{ cents: 180000, name: 'Rental' }, { cents: 6500, name: 'Food & Drink' }, { cents: 3000, name: 'Claims' }]), [950, 34, 16]);
  check('probe 23 Dec: 86.7 / 12.1 / 0.7 / 0.5 (12.1, not 12.0)', () => A.tenthPercents([{ cents: 180000, name: 'Rental' }, { cents: 25000, name: 'Food & Drink' }, { cents: 1500, name: 'Shopping' }, { cents: 1000, name: 'Transport' }]), [867, 121, 7, 5]);
  check('a tie goes to the larger amount, then the name with plain <', () => A.tenthPercents([{ cents: 1, name: 'B' }, { cents: 1, name: 'A' }, { cents: 1, name: 'C' }]), [333, 334, 333]); }

group('Words');
{ const A = at('2026-12-23T10:00:00+08:00', [], accP);
  check('"Net this month" / "本月净额" (was "Net Balance")', () => [A.TRANSLATIONS.en.lbl_net_balance, A.TRANSLATIONS.zh.lbl_net_balance], ['Net this month', '本月净额']);
  const keys = ['so_far', 'later_spent', 'later_income', 'later_payback', 'sched_spent', 'kept_head', 'kept_none', 'kept_roll', 'kept_of', 'incl_scheduled', 'whole_month', 'cal_l_later', 'cal_lg_later'];
  check('every new word is in English and 中文', () => keys.filter(k => !(A.TRANSLATIONS.en[k] && A.TRANSLATIONS.zh[k])), []); }

// ── Review round 2 (cr-1 SHOULD 2–4, the NITs, the 中文 words), 31 Dec 2026 ──
// Each check fails on beea813; the hand figures are the reviewer's probes (P2a, P2b, P4b).
function atS(clock, st) { CLOCK = clock; return new Function('state', 'Date', SRC)(Object.assign({ currency: 'SGD', language: 'en', accounts: [], budgets: [], bills: [] }, st), FakeDate); }
group('Round 2: the Monthly Review chip\'s tooltip names the figure the chip compared (cr-1 SHOULD 2, P2a)');
{ const tx = [r('2026-10-31', 'expense', 100, 'Food & Drink'), r('2026-10-05', 'expense', 50, 'Food & Drink'), r('2026-11-10', 'expense', 60, 'Food & Drink')];
  const st = { transactions: tx, filterMonth: '2026-11' }, A = atS('2026-12-23T10:00:00+08:00', st);
  check('November review, Food: the chip compares the whole of October (S$150): ▼ 60%', () => A.reviewChip('Food & Drink', 'SGD', '2026-11'), '▼ 60%');
  // The Review's own tooltip line, run as written in the page.
  const line = (HTML.match(/\n\s*const prevAmt = ([^;]+);/) || [])[1];
  check('… and its tooltip says October 2026: S$150.00 (was S$50.00, October to the 30th)', () => {
    const f = new Function('A', 'state', 'cat', 'cur', 'mk', 'prevMk', `with (A) { return (${line}); }`);
    return c(f(A, st, 'Food & Drink', 'SGD', '2026-11', '2026-10')); }, 15000);
  const B = atS('2026-12-23T10:00:00+08:00', { transactions: bookP(), filterMonth: '2026-12' });
  check('the month in progress: last month to the same day (23 Nov, S$380.00)', () => { const p = B.reviewPrev('Food & Drink', 'SGD', '2026-12'); return [p.month, p.pday, c(p.amount)]; }, ['2026-11', 23, 38000]); }

group('Round 2: Kept with a future month in view counts the month in progress so far (cr-1 SHOULD 3, P2b)');
{ const tx = [r('2026-12-12', 'income', 5000, 'Salary'), r('2026-12-05', 'expense', 1000, 'Food & Drink'), r('2026-12-28', 'expense', 2000, 'Shopping')];
  const A = atS('2026-12-23T10:00:00+08:00', { transactions: tx, filterMonth: '2027-01' });
  check('viewing January on 23 Dec: "Dec: kept 80.0% (S$4,000.00)", December so far (was 40.0%, with the 28 Dec row)', () => {
    const k = A.keptSummary('SGD', '2027-01'); return [k.lastKept.text, c(k.lastKept.kept), k.lastSoFar, k.headline.split(' · ')[0]]; }, ['80.0%', 400000, true, 'Dec: kept 80.0% (S$4,000.00)']);
  check('… and December viewed itself still says the same 80.0% so far', () => A.keptSummary('SGD', '2026-12').soFar.text, '80.0%');
  check('a past month in view is unchanged: November is whole', () => { const k = A.keptSummary('SGD', '2026-11'); return [k.last, k.lastSoFar]; }, ['2026-11', false]); }

group('Round 2: 中文 words (Designer, 31 Dec)');
{ const tx = [r('2026-11-12', 'income', 100, 'Salary'), r('2026-11-15', 'expense', 300, 'Shopping')];
  const Z = atS('2026-12-23T10:00:00+08:00', { transactions: tx, filterMonth: '2026-12', language: 'zh' }), E = atS('2026-12-23T10:00:00+08:00', { transactions: tx, filterMonth: '2026-12' });
  check('the Kept note "spent 3× income" in 中文: 11月：支出是收入的 3 倍', () => Z.keptHeadlineText(Z.keptSummary('SGD', '2026-12'), 'SGD').split(' · ')[0], '11月：支出是收入的 3 倍');
  check('… and in English: Nov: spent 3× income', () => E.keptHeadlineText(E.keptSummary('SGD', '2026-12'), 'SGD').split(' · ')[0], 'Nov: spent 3× income');
  const elec = billsC[3];
  const lateName = lang => atS('2027-01-03T09:00:00+08:00', { transactions: [], filterMonth: '2027-01', language: lang, bills: [elec] })
    .upcomingItems([elec], [], [], '2027-01-03', 'SGD', 14).filter(i => i.lateFrom).map(i => i.name);
  check('the late bill\'s month: "Electricity（12月）" in 中文 (designer-zh3), "Electricity · December" in English', () => [lateName('zh'), lateName('en')], [['Electricity（12月）'], ['Electricity · December']]);
  const T = atS('2026-12-23T10:00:00+08:00', { transactions: [] }).TRANSLATIONS;
  check('Settings › Alerts rows have keys: 账单提醒 · 账单快到期或已逾期时提醒你; "When a bill is coming due or already late"', () =>
    [T.zh.notify_bills_label, T.zh.notify_bills_sub, T.en.notify_bills_sub, !!(T.zh.notify_budget_label && T.zh.notify_budget_sub),
     /data-lkey="notify_bills_sub"/.test(HTML) && /data-lkey="notify_budget_label"/.test(HTML), /A daily check for bills/.test(HTML)],
    ['账单提醒', '账单快到期或已逾期时提醒你', 'When a bill is coming due or already late', true, true, false]);
  const W = (HTML.match(/\{ v: '2\.8'[\s\S]*?\] \},/) || [''])[0];
  check('What\'s new v2.8: the PM\'s English and the Designer\'s 中文', () => [/Savings Rate is now \\"Kept\\", the share of income received that you kept/.test(W), /“储蓄率”改为“结余”：已收收入中存下的比例/.test(W), /one late note/.test(W)], [true, true, false]); }

group('Round 2: Monthly In & Out counts the month in progress so far (Finance Manager, ruling 1 on cr-1 MUST 1)');
{ const st = { transactions: bookC(), accounts: accC, budgets: budC, bills: billsC, filterMonth: '2026-12', trendMonths: 6 };
  const A = atS('2026-12-23T10:00:00+08:00', st), today = '2026-12-23';
  const months = A.summaryMonthKeys();
  const cut = A.monthlyInOut(months, today).byCur.SGD, whole = A.monthlyInOut(months).byCur.SGD;
  const net = x => Math.round((x.inc - x.exp + x.xIn - x.xOut + x.back + x.mktIn - x.mktOut + x.corIn - x.corOut) * 100);
  check('CAL-1 23 Dec, December: Spending S$1,895.00 so far, Income S$5,000.00, Net +S$2,942.50 (was S$2,015.00 and +S$2,822.50)', () => [c(cut['2026-12'].exp), c(cut['2026-12'].inc), net(cut['2026-12'])], [189500, 500000, 294250]);
  check('… = Home: Spent so far and Net this month', () => [c(A.monthStatsSoFar('SGD', '2026-12').exp), c(A.monthStatsSoFar('SGD', '2026-12').net)], [189500, 294250]);
  check('the Statement (no cut) is unchanged: December S$2,015.00, Net +S$2,822.50', () => [c(whole['2026-12'].exp), net(whole['2026-12'])], [201500, 282250]);
  check('row + later = the Statement month, in cents (S$1,895.00 + S$120.00 = S$2,015.00)', () => c(cut['2026-12'].exp) + c(A.monthScheduled('SGD', '2026-12', today).spent), c(whole['2026-12'].exp));
  check('November is a past month: the same with or without the cut (S$8.00)', () => [c(cut['2026-11'].exp), c(whole['2026-11'].exp)], [800, 800]);
  const at2 = A.allTimeStats(bookC().filter(t => t.date <= today), ['SGD']).SGD;
  const tot = k => Math.round(Object.values(cut).reduce((s, x) => s + c(x[k]), 0));
  check('the Total row = All time in every column (income, spending, refunds, exchange, market, corrections, net)', () =>
    [tot('inc'), tot('exp'), tot('back'), tot('xIn'), tot('xOut'), tot('mktIn') - tot('mktOut'), tot('corIn') - tot('corOut'), Object.values(cut).reduce((s, x) => s + net(x), 0)],
    [c(at2.inc), c(at2.exp), c(at2.back), c(at2.xIn), c(at2.xOut), c(at2.market), c(at2.corr), c(at2.net)]);
  check('… All time: Spending S$1,903.00, Net +S$2,934.50', () => [c(at2.exp), c(at2.net)], [190300, 293450]);
  check('the row detail adds up to the row: Rental 1,800.00, Food 65.00, Claims 30.00, Transport 0.00 (paid back), no Entertainment', () => {
    const d = A.monthFlowData('SGD', '2026-12', today), lines = {};
    Object.keys(d.spentByCat).sort().forEach(k => { lines[k] = c(d.spentByCat[k] - (d.backByCat[k] || 0)); });
    return lines; }, { Claims: 3000, 'Food & Drink': 6500, Rental: 180000, Transport: 0 });
  check('a row dated today counts, one dated tomorrow does not', () => {
    const T = [r('2026-12-23', 'expense', 7, 'Food & Drink'), r('2026-12-24', 'expense', 9, 'Food & Drink')], B = atS('2026-12-23T10:00:00+08:00', { transactions: T, filterMonth: '2026-12' });
    return c(B.monthlyInOut(['2026-12'], '2026-12-23').byCur.SGD['2026-12'].exp); }, 700);
  // The page itself: the table, its "so far" tag and the later line.
  const els = { 'monthly-summary': { innerHTML: '' }, 'msum-range-note': { textContent: '' } };
  globalThis.document = { getElementById: id => els[id] || null };
  globalThis.catMark = () => '';            // the category's icon: drawing only, not under test here
  globalThis.adjLabel = kind => kind;
  A.renderMonthlySummary();
  const html = els['monthly-summary'].innerHTML;
  const decRow = (html.match(/Dec 2026[\s\S]*?<\/tr>/) || [''])[0];
  check('the table: December reads 1,895.00 "so far" with "+S$120.00 later this month" under it; the Total row is 1,903.00', () =>
    [/<td class="msum-out">1,895\.00<\/td>/.test(decRow), /so far/.test(decRow), /\+S\$120\.00 later this month/.test(decRow), /<td>Total<\/td>[\s\S]*?<td class="msum-out">1,903\.00<\/td>/.test(html), /2,015\.00/.test(html)],
    [true, true, true, true, false]);
  A.msumOpen.add('SGD|2026-12'); A.renderMonthlySummary();
  const det = els['monthly-summary'].innerHTML;
  check('… its detail ends with the same later line, and the Statement button says "whole month"', () =>
    [/msum-later">\+S\$120\.00 later this month/.test(det), /Statement for December 2026 · whole month/.test(det)], [true, true]);
  const J = atS('2027-01-01T10:00:00+08:00', Object.assign({}, st));
  check('on 1 Jan, December is a whole month again (S$2,015.00) and has no "so far" tag', () => [c(J.monthlyInOut(['2026-12'], '2027-01-01').byCur.SGD['2026-12'].exp), J.soFarTag('2026-12')], [201500, '']);
  const L = atS('2026-12-23T10:00:00+08:00', { transactions: [r('2026-12-02', 'expense', 50, 'Food & Drink'), r('2026-12-28', 'payback', 20, 'Food & Drink'), r('2026-12-30', 'income', 300, 'Salary')], filterMonth: '2026-12' });
  check('a payback and income dated later read "−S$20.00 later this month (payback) · +S$300.00 income later this month"', () => L.laterText(L.monthScheduled('SGD', '2026-12', today), 'SGD', '2026-12'),
    '−S$20.00 later this month (payback) · +S$300.00 income later this month'); }

group('Round 2: the month in progress with only later rows still has its row (CEO, 31 Dec)');
{ const T = [r('2026-12-10', 'expense', 40, 'Food & Drink'), r('2027-01-25', 'income', 3000, 'Salary')];
  const els = { 'monthly-summary': { innerHTML: '' }, 'msum-range-note': { textContent: '' } };
  globalThis.document = { getElementById: id => els[id] || null };
  const A = atS('2027-01-01T09:00:00+08:00', { transactions: T, filterMonth: '2027-01', trendMonths: 6 });
  A.renderMonthlySummary();
  const html = els['monthly-summary'].innerHTML, jan = (html.match(/Jan 2027[\s\S]*?<\/tr>/) || [''])[0];
  check('1 Jan, only a salary dated 25 Jan: the January row shows "—" with "+S$3,000.00 income later this month" under it', () =>
    [!!jan, /so far/.test(jan), /\+S\$3,000\.00 income later this month/.test(jan), (jan.match(/msum-zero[^>]*>—</g) || []).length >= 2], [true, true, true, true]);
  check('… so row + later = the Statement: S$0.00 + S$3,000.00 = January income S$3,000.00', () =>
    c(((A.monthlyInOut(['2027-01'], '2027-01-01').byCur.SGD || {})['2027-01'] || { inc: 0 }).inc) + c(A.monthScheduled('SGD', '2027-01', '2027-01-01').income), c(A.monthlyInOut(['2027-01']).byCur.SGD['2027-01'].inc));
  check('… and December, a past month, reads its whole S$40.00', () => /Dec 2026[\s\S]*?<td class="msum-out">40\.00<\/td>/.test(html), true); }

group('Round 2: last month\'s late bill clears once a matching payment is in (Finance Manager, ruling 2 on cr-1 SHOULD 1)');
{ const elec = { id: 'b-elec', name: 'Electricity', amount: 96.4, category: 'Bills', account: 'DBS', currency: 'SGD', dueDay: 31, isActive: true, amountVaries: true, createdAt: '2026-12-01' };
  const lateOn = (bills, tx, today = '2027-01-03') => { const A = atS(today + 'T09:00:00+08:00', { transactions: tx, filterMonth: today.slice(0, 7), bills });
    return A.pfmtBillsToRemind(bills, tx, '2026-12', today, 14, 'SGD').map(x => x.bill.name); };
  check('P5: "Electricity" S$97.10 on 3 Jan clears "Electricity · December" (was late 3 days until the 7th)', () => lateOn([elec], [r('2027-01-03', 'expense', 97.1, 'Bills', 'DBS', 'Electricity')]), []);
  check('… Next 14 days, too: no late item, nothing to pay for December', () => {
    const tx = [r('2027-01-03', 'expense', 97.1, 'Bills', 'DBS', 'Electricity')], A = atS('2027-01-03T09:00:00+08:00', { transactions: tx, filterMonth: '2027-01', bills: [elec] });
    return A.upcomingItems([elec], tx, [], '2027-01-03', 'SGD', 14).filter(i => i.lateFrom).length; }, 0);
  check('… and which bill it ticks does not change: January\'s Electricity reads paid', () => {
    const tx = [r('2027-01-03', 'expense', 97.1, 'Bills', 'DBS', 'Electricity')], A = atS('2027-01-03T09:00:00+08:00', { transactions: tx, bills: [elec] });
    return [!!A.pfmtMatchBills([elec], tx, '2027-01', 'SGD')['b-elec'], !!A.pfmtMatchBills([elec], tx, '2026-12', 'SGD')['b-elec']]; }, [true, false]);
  check('stays: "SP Group" S$97.10 (no name match for a bill whose amount varies)', () => lateOn([elec], [r('2027-01-03', 'expense', 97.1, 'Bills', 'DBS', 'SP Group')]), ['Electricity']);
  check('stays: paid from another account (OCBC)', () => lateOn([elec], [r('2027-01-03', 'expense', 97.1, 'Bills', 'OCBC', 'Electricity')]), ['Electricity']);
  check('stays: dated the 8th, or a repeat\'s row', () => [lateOn([elec], [r('2027-01-08', 'expense', 97.1, 'Bills', 'DBS', 'Electricity')], '2027-01-07'),
    lateOn([elec], [r('2027-01-03', 'expense', 97.1, 'Bills', 'DBS', 'Electricity', 'SGD', { recurringSource: 'tpl' })])], [['Electricity'], ['Electricity']]);
  const rent = { id: 'b-rent', name: 'Room rent', amount: 1800, category: 'Rental', account: 'DBS', currency: 'SGD', dueDay: 1, isActive: true, createdAt: '2026-11-01' };
  check('stays: Room rent due on the 1st, paid with "Rent" S$1,800 on 1 Jan (0 days from January\'s due date, 31 from December\'s)', () => lateOn([rent], [r('2027-01-01', 'expense', 1800, 'Rental', 'DBS', 'Rent')]), ['Room rent']);
  const internet = { id: 'b-net', name: 'Internet', amount: 40, category: 'Bills', currency: 'SGD', dueDay: 21, isActive: true, createdAt: '2026-11-01' };
  const phone = { id: 'b-ph', name: 'Phone plan', amount: 40, category: 'Bills', currency: 'SGD', dueDay: 5, isActive: true, createdAt: '2026-11-01' };
  check('stays: a "Phone plan" S$40 row that ticks January\'s Phone plan never clears "Internet · December"', () =>
    lateOn([internet, phone], [r('2026-12-05', 'expense', 40, 'Bills', 'DBS', 'Phone plan'), r('2027-01-02', 'expense', 40, 'Bills', 'DBS', 'Phone plan')]), ['Internet']);
  check('a fixed S$40 Internet bill: an unnamed S$40.50 on 2 Jan clears it; S$41.20 does not', () =>
    [lateOn([internet], [r('2027-01-02', 'expense', 40.5, 'Bills', 'DBS', 'Payment')]), lateOn([internet], [r('2027-01-02', 'expense', 41.2, 'Bills', 'DBS', 'Payment')])], [[], ['Internet']]);
  check('Bills still reads December as overdue on the 3rd and missed on the 8th (status untouched)', () => {
    const A = atS('2027-01-03T09:00:00+08:00', { transactions: [], bills: [elec] });
    return [A.pfmtBillStatus(elec, null, '2026-12', '2027-01-03'), A.pfmtBillStatus(elec, null, '2026-12', '2027-01-08')]; }, ['overdue', 'missed']);
  check('outside the 7 days nothing changes: December asked on 10 Jan with the payment in is still listed', () => lateOn([elec], [r('2027-01-03', 'expense', 97.1, 'Bills', 'DBS', 'Electricity')], '2027-01-10'), ['Electricity']); }

group('Round 2: budget pace counts a bill paid ahead from another account once (cr-1 NIT, P4b)');
{ const bill = { id: 'ins', name: 'Insurance', amount: 210, currency: 'SGD', category: 'Bills', account: 'DBS', dueDay: 31, isActive: true };
  const tx = [r('2026-12-31', 'expense', 210, 'Bills', 'OCBC', 'Insurance')], bud = [{ category: 'Bills', amount: 300, currency: 'SGD' }];
  const A = atS('2026-12-23T10:00:00+08:00', { transactions: tx, filterMonth: '2026-12', budgets: bud, bills: [bill] });
  check('limit S$300, the S$210 Insurance entered for 31 Dec on OCBC: still to go out S$210.00, room S$90.00 (was S$420.00, room S$0.00)', () => {
    const p = A.budgetPace(tx, bud, 'SGD', '2026-12', '2026-12-23', 'SGD', [bill]); return [c(p.rows[0].still), c(p.room), p.rows[0].status]; }, [21000, 9000, null]);
  const B = atS('2026-12-23T10:00:00+08:00', { transactions: [r('2026-12-31', 'expense', 50, 'Bills', 'OCBC', 'Gift')], filterMonth: '2026-12', budgets: bud, bills: [bill] });
  check('… but a later row that isn\'t the bill (S$50 gift) doesn\'t cover it: S$260.00 still to go out', () => {
    const p = B.budgetPace([r('2026-12-31', 'expense', 50, 'Bills', 'OCBC', 'Gift')], bud, 'SGD', '2026-12', '2026-12-23', 'SGD', [bill]); return [c(p.rows[0].still), p.rows[0].room === 40 ? 'room S$40.00' : p.rows[0].room]; }, [26000, 'room S$40.00']); }

group('Round 3: a row paid ahead covers a bill only when it names the bill (Accountant\'s MUST-1 on round 2; CEO, 31 Dec)');
{ const room = (bills, tx, bud) => { const A = atS('2026-12-23T10:00:00+08:00', { transactions: tx, filterMonth: '2026-12', budgets: bud, bills });
    const p = A.budgetPace(tx, bud, 'SGD', '2026-12', '2026-12-23', 'SGD', bills); return c(p.room); };
  const elec = { id: 'b-el', name: 'Electricity', amount: 96.4, currency: 'SGD', category: 'Bills', account: 'DBS', dueDay: 28, isActive: true, amountVaries: true };
  check('Case A: Electricity ~S$96.40 unpaid, a "Water" S$30 row on OCBC on 26 Dec: room S$150 − (30 + 96.40) = S$23.60 (round 2 showed S$120.00)', () =>
    room([elec], [r('2026-12-26', 'expense', 30, 'Bills', 'OCBC', 'Water')], [{ category: 'Bills', amount: 150, currency: 'SGD' }]), 2360);
  const net = { id: 'b-net', name: 'Internet', amount: 40, currency: 'SGD', category: 'Bills', account: 'DBS', dueDay: 28, isActive: true };
  check('Case B: Internet S$40 fixed unpaid, a "Netflix" S$40.50 row on OCBC on 27 Dec: room S$19.50 (round 2 showed S$59.50)', () =>
    room([net], [r('2026-12-27', 'expense', 40.5, 'Bills', 'OCBC', 'Netflix')], [{ category: 'Bills', amount: 100, currency: 'SGD' }]), 1950);
  const ins = { id: 'ins', name: 'Insurance', amount: 210, currency: 'SGD', category: 'Bills', account: 'DBS', dueDay: 31, isActive: true };
  check('P4b still holds: "Insurance" S$210 paid ahead from OCBC on 26 Dec, budget S$300: room S$90.00', () =>
    room([ins], [r('2026-12-26', 'expense', 210, 'Bills', 'OCBC', 'Insurance')], [{ category: 'Bills', amount: 300, currency: 'SGD' }]), 9000);
  check('… and a name that contains the bill\'s ("Electricity Dec") covers a varying bill: room S$150 − 97.10 = S$52.90', () =>
    room([elec], [r('2026-12-26', 'expense', 97.1, 'Bills', 'OCBC', 'Electricity Dec')], [{ category: 'Bills', amount: 150, currency: 'SGD' }]), 5290);
  const TT = atS('2026-12-23T10:00:00+08:00', { transactions: [] }).TRANSLATIONS;
  check('the budget alert row says "alert amount", not %: EN and 中文 (Designer, 31 Dec)', () => [TT.en.notify_budget_sub, TT.zh.notify_budget_sub, /alert %/.test(HTML)],
    ['When a category reaches its alert amount, and again if it goes over', '某个类别的支出达到提醒金额时提醒你，超出预算时再提醒一次', false]); }

group('Round 2: the work per render (cr-1 SHOULD 4): one pass per month, not one per category and day');
{ // Every read of a row's date is counted: the old code read each row once per category, month and day.
  let reads = 0;
  const N = 6000, CATS = Array.from({ length: 12 }, (_, i) => 'Cat' + i), tx = [];
  let s = 7; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < N; i++) {
    const d = `2026-${String(7 + Math.floor(rnd() * 6)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`;
    const row = { id: 'w' + i, type: rnd() < 0.1 ? 'income' : 'expense', amount: Math.round(rnd() * 9000) / 100 + 1, category: CATS[Math.floor(rnd() * 12)], currency: 'SGD', account: 'DBS', description: 'row' + (i % 40) };
    Object.defineProperty(row, 'date', { get() { reads++; return d; }, enumerable: true });
    tx.push(row);
  }
  const bills = CATS.slice(0, 4).map((c2, i) => ({ id: 'b' + i, name: 'row' + i, amount: 50, currency: 'SGD', category: c2, dueDay: 2 + i, isActive: true, amountVaries: true }));
  const bud = CATS.slice(0, 8).map(c2 => ({ category: c2, amount: 5000, currency: 'SGD' }));
  const A = atS('2026-12-23T10:00:00+08:00', { transactions: tx, filterMonth: '2026-12', budgets: bud, bills });
  const per = f => { reads = 0; f(); return Math.round(reads / N); };
  const insight = per(() => { const fb = A.pfmtFixedByMonth(bills, tx, '2026-12', 'SGD'); A.pfmtTotalVsUsual(tx, '2026-12', 23, 'SGD', 'SGD', bills, fb); A.pfmtSpendTrends(tx, '2026-12', 23, 'SGD', bills, fb); });
  const pace = per(() => A.budgetPace(tx, bud, 'SGD', '2026-12', '2026-12-23', 'SGD', bills));
  const everyday = per(() => A.monthEveryday('SGD', '2026-12', '2026-12-23'));
  console.log(`        reads per row: insight ${insight}, budget pace ${pace}, everyday ${everyday}`);
  ok(insight <= 16, 'Home insight (the total line + running high, fixed rows shared): at most 16 reads per row', `${insight} per row`);
  ok(pace <= 40, 'budget pace (23 days × 8 budgets): at most 40 reads per row', `${pace} per row`);
  ok(everyday <= 6, 'everyday per day: at most 6 reads per row', `${everyday} per row`); }

group('The turn of the year and day 1 of a month (1 Jan 2027: the e2e suite\'s date effects)');
{ // The app was right on 1 Jan; these pin what it shows then, so a test that assumes "not the 1st" or "not January" can't hide a change.
  const T = [r('2026-06-15', 'income', 5000, 'Salary'), r('2026-12-31', 'expense', 9.99, 'Food & Drink', 'DBS', 'New Year\'s Eve'),
    r('2027-01-01', 'expense', 12.5, 'Food & Drink', 'DBS', 'Kopi and toast'), r('2027-01-06', 'expense', 40, 'Entertainment', 'DBS', 'Concert'),
    r('2027-01-06', 'expense', 135, 'Transfer', 'DBS', 'Buy USDT', 'SGD', { transferGroup: 'tg_u' }), r('2027-01-06', 'income', 100, 'Transfer', 'OKX', 'Buy USDT', 'USDT', { transferGroup: 'tg_u' })];
  const acc = [{ name: 'DBS', currency: 'SGD', balance: 1000 }, { name: 'OKX', currency: 'USDT', balance: 0 }];
  const J = atS('2027-01-01T12:00:00+08:00', { transactions: T, accounts: acc, filterMonth: '2027-01', trendMonths: 6 });
  check('1 Jan: 2027 in review is 1 Jan – 1 Jan, Spent S$12.50 so far, +S$40.00 later; the 6 Jan exchange moves no USDT yet', () => {
    const y = J.yearReview(T, acc, 2027, '2027-01-01', 'SGD'); return [y.end, y.months, c(y.byCur.SGD.spent), c(y.byCur.SGD.later), c(y.byCur.SGD.income), y.byCur.USDT.worthChange]; },
    ['2027-01-01', ['2027-01'], 1250, 4000, 0, 0]);
  check('1 Jan: 2026 in review is the whole year to 31 Dec: income S$5,000.00, Spent S$9.99, nothing later', () => {
    const y = J.yearReview(T, acc, 2026, '2027-01-01', 'SGD'); return [y.end, y.months.length, c(y.byCur.SGD.income), c(y.byCur.SGD.spent), y.byCur.SGD.later]; },
    ['2026-12-31', 12, 500000, 999, 0]);
  check('1 Jan, Monthly In & Out so far: SGD S$12.50 and no USDT row; the Statement\'s whole month has the exchange (SGD out 135.00, USDT in 100.00)', () => {
    const so = J.monthlyInOut(['2027-01'], '2027-01-01').byCur, whole = J.monthlyInOut(['2027-01']).byCur;
    return [c(so.SGD['2027-01'].exp), c(so.SGD['2027-01'].xOut), 'USDT' in so, c(whole.SGD['2027-01'].xOut), c(whole.USDT['2027-01'].xIn)]; }, [1250, 0, false, 13500, 10000]);
  check('… the later line names spending and income only (ruling 1): "+S$40.00 later this month"; USDT has nothing later', () =>
    [J.laterText(J.monthScheduled('SGD', '2027-01', '2027-01-01'), 'SGD', '2027-01'), J.monthScheduled('USDT', '2027-01', '2027-01-01')], ['+S$40.00 later this month', { spent: 0, income: 0 }]);
  check('1 Jan: so far counts day 1 only (cut day 1); December is whole again (cut day 31)', () => [J.monthCutDay('2027-01', '2027-01-01'), J.monthCutDay('2026-12', '2027-01-01'), c(J.monthStatsSoFar('SGD', '2027-01', '2027-01-01').exp)], [1, 31, 1250]);
  const D = atS('2026-12-31T23:59:00+08:00', { transactions: T, accounts: acc, filterMonth: '2026-12' });
  check('31 Dec 23:59: today is still 31 Dec; December has nothing later and 2026 in review has nothing later', () =>
    [D.localDateStr(), D.monthScheduled('SGD', '2026-12'), D.yearReview(T, acc, 2026, D.localDateStr(), 'SGD').byCur.SGD.later], ['2026-12-31', { spent: 0, income: 0 }, 0]);
  const F = [r('2027-02-01', 'expense', 12.5, 'Food & Drink'), r('2027-02-06', 'expense', 40, 'Entertainment')];
  const Fb = atS('2027-02-01T12:00:00+08:00', { transactions: F, filterMonth: '2027-02' });
  check('1 Feb: Spent so far S$12.50, +S$40.00 later, everyday per day S$12.50 (÷ 1 day)', () => {
    const e = Fb.monthEveryday('SGD', '2027-02', '2027-02-01'); return [c(Fb.monthStatsSoFar('SGD', '2027-02', '2027-02-01').exp), c(Fb.monthScheduled('SGD', '2027-02', '2027-02-01').spent), c(e.perDay), e.days]; },
    [1250, 4000, 1250, 1]);
  check('1 Mar: February is whole again (28 days), March counts day 1', () => [Fb.monthCutDay('2027-02', '2027-03-01'), Fb.monthCutDay('2027-03', '2027-03-01')], [28, 1]); }

group('Round 4 (1 Jan 2027): the month\'s count is "so far" (Finance Manager\'s count ruling)');
{ const A = atS('2026-12-23T10:00:00+08:00', { transactions: bookC(), accounts: accC, filterMonth: '2026-12' });
  check('CAL-1, 23 Dec: 14 so far, +1 later (the Concert on 28 Dec); 14 + 1 = the whole month\'s 15', () => { const k = A.monthCountSoFar('2026-12'); return [k.n, k.later, k.n + k.later, A.countEvents(A.getMonthTxns('2026-12'))]; }, [14, 1, 15, 15]);
  check('… the transfer and the gold purchase are two rows each and count once: 17 December rows, 15 transactions', () => A.getMonthTxns('2026-12').length, 17);
  check('… the same 14 as Monthly Review counts (its rows up to today)', () => A.countEvents(A.soFarRows(A.getMonthTxns('2026-12'), '2026-12')), 14);
  check('… the tile\'s sub-line: "so far · +1 later" / 「截至今天 · 稍后还有 1 笔」', () => {
    const k = A.monthCountSoFar('2026-12'), en = A.monthCountSub('2026-12', k);
    const Z = atS('2026-12-23T10:00:00+08:00', { transactions: bookC(), filterMonth: '2026-12', language: 'zh' }); return [en, Z.monthCountSub('2026-12', Z.monthCountSoFar('2026-12'))]; },
    ['so far · +1 later', '截至今天 · 稍后还有 1 笔']);
  const J = atS('2027-01-01T10:00:00+08:00', { transactions: bookC(), filterMonth: '2026-12' });
  check('1 Jan: December reads 15 with nothing later, and its sub-line is the old "This month"', () => { const k = J.monthCountSoFar('2026-12'); return [k.n, k.later, J.monthCountSub('2026-12', k)]; }, [15, 0, 'This month']);
  const F = atS('2026-12-23T10:00:00+08:00', { transactions: bookC().concat([r('2027-01-05', 'expense', 30, 'Food & Drink')]), filterMonth: '2027-01' });
  check('January in view on 23 Dec, one row dated 5 Jan: 0, "+1 scheduled" / 「已排定 1 笔」', () => { const k = F.monthCountSoFar('2027-01');
    const Z = atS('2026-12-23T10:00:00+08:00', { transactions: bookC().concat([r('2027-01-05', 'expense', 30, 'Food & Drink')]), filterMonth: '2027-01', language: 'zh' });
    return [k.n, k.later, F.monthCountSub('2027-01', k), Z.monthCountSub('2027-01', Z.monthCountSoFar('2027-01'))]; }, [0, 1, '+1 scheduled', '已排定 1 笔']);
  // The three places that showed the whole month's count now read the so-far count.
  const src = name => { const m = HTML.match(new RegExp(`\\nfunction ${name}\\s*\\([\\s\\S]*?\\n}`)); return m ? m[0] : ''; };
  check('the Home tile, the Pro status footer and calcStats() count with monthCountSoFar (not the whole month)', () =>
    [/kpi-txn-count'\)\.textContent = cnt\.n/.test(src('renderDashboard')), /cnt = monthCountSoFar\(m\)/.test(src('renderProStatus')), /count\s*: monthCountSoFar\(state\.filterMonth\)\.n/.test(src('calcStats')),
     /countEvents\(getMonthTxns|countEvents\(monthTxns/.test(src('renderDashboard') + src('renderProStatus') + src('calcStats'))], [true, true, true, false]); }

group('Round 4 (1 Jan 2027): QA gate 1, the 中文 words');
{ const zh = (clock, st) => atS(clock, Object.assign({ language: 'zh' }, st)), en = (clock, st) => atS(clock, st);
  check('MUST-1: the Telegram budget row is 「预算阈值提醒」, never 「预算提醒」 (B-17); English unchanged', () => {
    const T = en('2026-12-23T10:00:00+08:00', { transactions: [] }).TRANSLATIONS; return [T.zh.notify_budget_label, T.en.notify_budget_label]; }, ['预算阈值提醒', 'Budget threshold alerts']);
  check('What\'s new v2.8 is dated 1 Jan 2027, the push day', () => /\nconst WHATS_NEW = \[\n[\s\S]*?\n  \{ v: '2\.8', date: '2027-01-01',/.test(HTML), true);
  const st = { transactions: bookC(), accounts: accC, budgets: budC, filterMonth: '2026-12' };
  check('Budgets\' note: 「 · 整月，含已排定 S$120.00」 with a Chinese comma; English " · whole month, incl. S$120.00 scheduled"', () =>
    [zh('2026-12-23T10:00:00+08:00', st).budgetSchedNote('SGD'), en('2026-12-23T10:00:00+08:00', st).budgetSchedNote('SGD')], [' · 整月，含已排定 S$120.00', ' · whole month, incl. S$120.00 scheduled']);
  check('the insight\'s total line is one language: 「本月截至今天已支出 S$1,895.00 · 本月稍后还有 +S$120.00。」; English as before', () =>
    [zh('2026-12-23T10:00:00+08:00', st).dashboardInsights()[0].html, en('2026-12-23T10:00:00+08:00', st).dashboardInsights()[0].html],
    ['本月截至今天已支出 <b>S$1,895.00</b> · 本月稍后还有 +S$120.00。', 'You\'ve spent <b>S$1,895.00</b> so far · +S$120.00 later this month.']);
  const elec = billsC[3], late = { transactions: [], filterMonth: '2027-01', bills: [elec] };
  const billLine = A => (A.dashboardInsights().find(i => /14/.test(i.html)) || {}).html;
  // 中文 (designer-zh3, 1 Jan 2027): the name in 「」 and its month in （）, so 「12月已逾期」 no longer reads as "December is late".
  check('the bills line on 3 Jan: 「未来 14 天内到期 S$96.40。「Electricity（12月）」已逾期 3 天。」; English "… Electricity · December is 3 days late."', () =>
    [billLine(zh('2027-01-03T09:00:00+08:00', late)), billLine(en('2027-01-03T09:00:00+08:00', late))],
    ['未来 14 天内到期 <b>S$96.40</b>。「Electricity（12月）」已逾期 3 天。', '<b>S$96.40</b> due in the next 14 days. Electricity · December is 3 days late.']);
  check('… due today, and due in 1 day (one day, not "1 days"); 中文 「「Electricity」今天到期。」 and 「「Electricity」还有 1 天到期。」', () => {
    const b = Object.assign({}, elec, { dueDay: 4, createdAt: '2027-01-01' });
    return [billLine(en('2027-01-04T09:00:00+08:00', { transactions: [], filterMonth: '2027-01', bills: [b] })), billLine(en('2027-01-03T09:00:00+08:00', { transactions: [], filterMonth: '2027-01', bills: [b] })),
            billLine(zh('2027-01-03T09:00:00+08:00', { transactions: [], filterMonth: '2027-01', bills: [b] })), billLine(zh('2027-01-04T09:00:00+08:00', { transactions: [], filterMonth: '2027-01', bills: [b] }))]; },
    ['<b>S$96.40</b> due in the next 14 days. Electricity is due today.', '<b>S$96.40</b> due in the next 14 days. Electricity is due in 1 day.', '未来 14 天内到期 <b>S$96.40</b>。「Electricity」还有 1 天到期。',
     '未来 14 天内到期 <b>S$96.40</b>。「Electricity」今天到期。']);
  check('the In & Out detail\'s Statement button: 「2026年12月结单 · 整月」; English "Statement for December 2026 · whole month"', () =>
    [/2026年12月结单 · 整月/.test(zh('2026-12-23T10:00:00+08:00', st).monthFlowDetail('SGD', '2026-12', '2026-12-23')), /Statement for December 2026 · whole month/.test(en('2026-12-23T10:00:00+08:00', st).monthFlowDetail('SGD', '2026-12', '2026-12-23'))], [true, true]);
  // The page's own downloadInOut(), with the file save stubbed out: the message it shows (designer-zh3, 1 Jan 2027).
  const inOutToast = (clock, lang, keys) => { const A = (lang === 'zh' ? zh : en)(clock, st); let msg = null;
    const f = new Function('summaryMonthKeys', 'buildStatement', 'downloadStatementFile', 'showToast', 'state', 'localYM', 'getMonthLabel', 'tFill', 't', extract('downloadInOut') + '\nreturn downloadInOut;')(
      () => keys, () => ({ sections: [{}] }), () => {}, m => { msg = m; }, { language: lang }, A.localYM, A.getMonthLabel, A.tFill, A.t);
    f('csv'); return msg; };
  const six = ['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07'];
  check('the In & Out download message: 「已下载 2026年7月至2026年12月的收支表（本月按整月计）」; English unchanged', () =>
    [inOutToast('2026-12-23T10:00:00+08:00', 'zh', six), inOutToast('2026-12-23T10:00:00+08:00', 'en', six)],
    ['已下载 2026年7月至2026年12月的收支表（本月按整月计）', 'Money in and out for July 2026 – December 2026 (whole month) downloaded']);
  check('… covering one month, it names the month once: 「已下载 2026年12月的收支表（本月按整月计）」 / "Money in and out for December 2026 (whole month) downloaded"; a past month has no whole-month note', () =>
    [inOutToast('2026-12-23T10:00:00+08:00', 'zh', ['2026-12']), inOutToast('2026-12-23T10:00:00+08:00', 'en', ['2026-12']),
     inOutToast('2027-01-01T10:00:00+08:00', 'zh', ['2026-12']), inOutToast('2027-01-01T10:00:00+08:00', 'en', ['2026-12'])],
    ['已下载 2026年12月的收支表（本月按整月计）', 'Money in and out for December 2026 (whole month) downloaded', '已下载 2026年12月的收支表', 'Money in and out for December 2026 downloaded']);
  check('the Home insight\'s usual line: 「日常支出比平时同期高 12%（S$80.00，平时 S$71.40）」 and 「比平常月份高 12%（…，平时 …）」; English unchanged', () => {
    const Z = zh('2026-12-23T10:00:00+08:00', st), E = en('2026-12-23T10:00:00+08:00', st);
    const w = A => ({ cls: 'down', pct: 12, dir: A.t('dir_above'), now: 'S$80.00', usual: 'S$71.40' });
    return [Z.tFill('insight_dtd', w(Z)), Z.tFill('insight_whole', w(Z)), E.tFill('insight_dtd', w(E))]; },
    ['日常支出比平时同期<b class="down">高 12%</b>（S$80.00，平时 S$71.40）', '比平常月份<b class="down">高 12%</b>（S$80.00，平时 S$71.40）',
     'day-to-day spending is <b class="down">12% above</b> your usual by this day (S$80.00 vs S$71.40)']);
  check('Home\'s everyday sub-line: 「截至今天的支出，已扣除账单和定期支出 S$1,800.00」 (定期 alone reads as a fixed deposit); English unchanged', () => {
    const Z = zh('2026-12-23T10:00:00+08:00', st), E = en('2026-12-23T10:00:00+08:00', st);
    return [Z.tFill('kpi_everyday_fixed', { amt: 'S$1,800.00' }), E.tFill('kpi_everyday_fixed', { amt: 'S$1,800.00' })]; },
    ['截至今天的支出，已扣除账单和定期支出 S$1,800.00', 'Spent so far less S$1,800.00 of bills and repeats']);
  check('the Statement document stays all English: its title reads "December 2026 · whole month" in both app languages', () => {
    const m = HTML.match(/<div class="m">\$\{label\}[^\n]*<\/div>/); return m ? [/<small class="stmt-whole">· whole month<\/small>/.test(m[0]), /t\('whole_month'\)/.test(m[0])] : 'no title line'; }, [true, false]);
  // Year in review's Spent line, drawn into a stand-in window.
  const yearLine = A => { const els = {}; ['year-title', 'year-label', 'year-prev', 'year-next', 'year-span', 'year-body', 'year-modal'].forEach(id => { els[id] = { textContent: '', innerHTML: '', disabled: false, classList: { add() {} } }; });
    globalThis.document = { getElementById: id => els[id] || null }; A.openYearReview(2026); return (els['year-body'].innerHTML.match(/<span class="yr-tile-l">Spent<\/span><span[^>]*>[^<]*<\/span><span class="yr-tile-s">([^<]*)<\/span>/) || [])[1]; };
  check('Year in review\'s Spent line: 「扣除还款后 · 截至今天 · 本月稍后还有 +S$120.00」; English "after paybacks · so far · +S$120.00 later this month"', () =>
    [yearLine(zh('2026-12-23T10:00:00+08:00', st)), yearLine(en('2026-12-23T10:00:00+08:00', st))], ['扣除还款后 · 截至今天 · 本月稍后还有 +S$120.00', 'after paybacks · so far · +S$120.00 later this month']);
  check('the "so far" tag never splits (截至 / 今天), and the hero\'s later line spans the card on a phone instead of widening the code\'s column', () =>
    [/\.so-far\{[^}]*white-space:nowrap/.test(HTML), /@media\(max-width:600px\)\{[^@]*\.hero-cur-card \.hero-later\{grid-column:1\/-1;\}/.test(HTML)], [true, true]);
  check('on a phone the Kept tile\'s note spans the tile under the code, so 「（S$1,419.60）」 is never cut (320 中文)', () =>
    /@media\(max-width:600px\)\{\.kpi-multi \.km-n\{margin-left:-46px;\}\}/.test(HTML) && /\.kpi-multi\{display:flex;align-items:baseline;gap:8px;\}/.test(HTML) && /\.kpi-multi \.km-c\{flex:0 0 38px;/.test(HTML), true); }

// ── Random books (sfc32, seeded): the invariants hold on any book ──
group('Random books: so far + scheduled = whole; fixed + everyday = Spent; Net so far = balances; past months unchanged');
{ const seed0 = Number(process.env.SEED) || 20261231;
  function sfc32(a, b, c2, d) { return () => { a >>>= 0; b >>>= 0; c2 >>>= 0; d >>>= 0; let t = (a + b) | 0; a = b ^ b >>> 9; b = c2 + (c2 << 3) | 0; c2 = (c2 << 21 | c2 >>> 11); d = d + 1 | 0; t = t + d | 0; c2 = c2 + t | 0; return (t >>> 0) / 4294967296; }; }
  const rnd = sfc32(0x9E3779B9, 0x243F6A88, 0xB7E15162, seed0); for (let i = 0; i < 15; i++) rnd();
  const pick = a => a[Math.floor(rnd() * a.length)];
  console.log(`  seed ${seed0}`);
  const CATS = ['Food & Drink', 'Transport', 'Rental', 'Shopping', 'Claims', 'Bills', '__proto__'], MONTHS = ['2026-10', '2026-11', '2026-12'];
  for (let run = 0; run < 60; run++) {
    const txns = [], accounts = [{ name: 'A1', currency: 'SGD', balance: 500 }, { name: 'A2', currency: 'SGD', balance: 0 }, { name: 'M1', currency: 'MYR', balance: 100 }];
    for (let i = 0; i < 90; i++) {
      const mk = pick(MONTHS), day = 1 + Math.floor(rnd() * 31), date = `${mk}-${String(Math.min(day, 31)).padStart(2, '0')}`;
      if (date.slice(8) > String(new Date(+mk.slice(0, 4), +mk.slice(5), 0).getDate())) continue;
      const cur = rnd() < 0.8 ? 'SGD' : 'MYR', acc = cur === 'MYR' ? 'M1' : pick(['A1', 'A2']), amt = Math.round((1 + rnd() * 300) * 100) / 100, k = rnd();
      if (k < 0.62) txns.push(r(date, 'expense', amt, pick(CATS), acc, '', cur, rnd() < 0.08 ? { recurringSource: 'tpl' } : {}));
      // Amounts are kept to the cent, as the app stores them (roundAmount on save).
      else if (k < 0.75) txns.push(r(date, 'payback', Math.round(amt / 3 * 100) / 100, pick(CATS), acc, '', cur));
      else if (k < 0.86) txns.push(r(date, 'income', amt * 4, 'Salary', acc, '', cur));
      else if (k < 0.93 && cur === 'SGD') { const g = 'g' + (++id); txns.push(r(date, 'expense', amt, 'Transfer', 'A1', '', 'SGD', { transferGroup: g }), r(date, 'income', amt, 'Transfer', 'A2', '', 'SGD', { transferGroup: g })); }
      else txns.push(r(date, rnd() < 0.5 ? 'income' : 'expense', Math.round(amt / 2 * 100) / 100, 'Gain/Loss', acc, '', cur));
    }
    const bills = [{ id: 'rb', name: 'Rent', amount: 120, category: 'Rental', currency: 'SGD', dueDay: 3, isActive: true, amountVaries: true }];
    const clock = pick(['2026-12-01', '2026-12-09', '2026-12-17', '2026-12-30']) + 'T12:00:00+08:00', today = clock.slice(0, 10), A = at(clock, txns, accounts, [], bills);
    for (const cur of ['SGD', 'MYR']) try {
      const whole = A.curStats(cur, A.getMonthTxns('2026-12'), '2026-12'), part = A.monthStatsSoFar(cur, '2026-12'), sch = A.monthScheduled(cur, '2026-12');
      ok(c(part.exp) + c(sch.spent) === c(whole.exp) && c(part.inc) + c(sch.income) === c(whole.inc), 'so far + scheduled = the whole month, spending and income, to the cent', `run ${run} ${cur}`);
      const ev = A.monthEveryday(cur, '2026-12');
      ok(c(ev.fixed) + c(ev.everyday) === c(part.exp) && ev.fixed >= 0 && ev.everyday >= 0, 'fixed + everyday = Spent so far, neither below zero', `run ${run} ${cur}: ${ev.fixed} + ${ev.everyday} vs ${part.exp}`);
      const bal = accounts.filter(a => a.currency === cur).reduce((s, a) => s + c(A.balanceOn(a, today)) - c(A.balanceOn(a, '2026-11-30')), 0);
      ok(c(part.net) === bal, 'Net so far = the change in balances from 30 Nov to today', `run ${run} ${cur}: ${part.net} vs ${bal / 100}`);
      ok(c(A.monthStatsSoFar(cur, '2026-11').exp) === c(A.curStats(cur, A.getMonthTxns('2026-11'), '2026-11').exp) && c(A.monthScheduled(cur, '2026-11').spent) === 0, 'a past month never changes', `run ${run} ${cur}`);
      const cats = [...new Set(A.soFarRows(txns, '2026-12', today).filter(t => t.type === 'expense' && A.pfmtIsEarnOrSpend(t) && t.currency === cur).map(t => t.category))];
      const tenths = A.tenthPercents(cats.map(k => ({ cents: c(A.pfmtCategorySpentTo(txns, k, cur, '2026-12', Number(today.slice(8)), 'SGD')), name: k })));
      ok(!tenths.some(v => v) || tenths.reduce((s, v) => s + v, 0) === 1000, 'shares add up to exactly 100.0', `run ${run} ${cur}: ${tenths}`);
    } catch (e) { ok(false, 'the invariants could be checked at all', `run ${run} ${cur}: ${e.message}`); }
  }
}

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} — ${pass} checks passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
