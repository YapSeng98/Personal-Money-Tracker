#!/usr/bin/env node
/*
 * The month calendar (Txns → List | Calendar): the figures, held without a
 * browser. calendar-spec.md §3–§5 and the mock's rules (review/mock/calendar/
 * README.md); the browser checks are test/e2e/calendar.js (run.js --calendar).
 *
 *   Day Spent   the date's rows in one currency with type 'expense' and
 *               pfmtIsEarnOrSpend: the Wall's "Spent today" rule. Paybacks,
 *               income, transfer and asset legs, market moves, balance
 *               corrections and old-style transfers never count.
 *   Month line  Spent = curStats().exp, the Dashboard tile. Days add up to the
 *               sum of the day boxes; paybacks took off = days − Spent ≥ 0.
 *   Steps       A = days' total ÷ days so far (this month) or ÷ all its days.
 *   Box text    calShort (phones, ≤ 4 characters) and calFull (laptop).
 *   Dates       the stored 'YYYY-MM-DD' text; weekdays from its numbers; today
 *               is the phone's own date (CAL-07: another time zone).
 *   Storage     the List | Calendar choice stays on this device: saved with
 *               the book on the device, never synced, never in the backup.
 *
 * Test book CAL-1 (spec §4): made-up rows, home SGD, phone clock Wed 23 Dec
 * 2026 10:00 Singapore. Random books use sfc32, seeded (SEED=n to replay).
 *
 * Run:  node test/calendar.test.js
 * Loads the REAL functions out of index.html; on a build without the calendar
 * the checks fail (they do not crash).
 */
'use strict';
const fs = require('fs');
const path = require('path');

process.env.TZ = 'Asia/Singapore';
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// A top-level function, or a const of one line or one braced block; null when
// the page doesn't have it.
function extract(name) {
  for (const p of [new RegExp(`\\nfunction ${name}\\s*\\(`), new RegExp(`\\n(?:const|let) ${name}\\s*=`)]) {
    const m = HTML.match(p);
    if (!m) continue;
    const start = m.index + 1;
    const line = HTML.slice(start, HTML.indexOf('\n', start));
    if (/^(const|let) /.test(line) && /;\s*(\/\/.*)?$/.test(line) && (line.match(/[{[(]/g) || []).length === (line.match(/[}\])]/g) || []).length) return line;
    let from = HTML.indexOf('{', start);
    if (/^function /.test(line)) {
      let pd = 0, j = HTML.indexOf('(', start);
      for (; j < HTML.length; j++) { if (HTML[j] === '(') pd++; else if (HTML[j] === ')' && --pd === 0) break; }
      from = HTML.indexOf('{', j);
    }
    let depth = 0;
    for (let i = from; i < HTML.length; i++) {
      if (HTML[i] === '{') depth++;
      else if (HTML[i] === '}' && --depth === 0) return HTML.slice(start, i + 1);
    }
  }
  return null;
}

const NEEDED = ['PFMT_CLAIMS_CATEGORY', 'pfmtIsFlow', 'PFMT_MARKET_CATEGORY', 'PFMT_CORRECTION_CATEGORY', 'pfmtAdjustKind', 'pfmtIsEarnOrSpend',
  'pfmtPaybackOffsets', 'pfmtNetSpent', 'paybackOffsets', 'isFlow', 'legsByGroup', 'transferPartner', 'isCrossCurrencyLeg', 'isAssetGroup',
  'localYM', 'localDateStr', 'daysInMonth', 'daysSoFarIn', 'pfmtDaysInMonth', 'sortTxnsDesc', 'getMonthTxns', 'curStats', 'CUR_SYM', 'fmtWithCur', 'soFarRows'];
const CAL = ['isDaySpending', 'calCents', 'calWeekday', 'calAddMonth', 'calStepDate', 'calShort', 'calFull', 'calStep', 'calMonthModel', 'calMonthLine',
  'CAL_DATE_WORDS', 'calZh', 'calMonthName', 'calDayTitle', 'calDayLong', 'TRANSLATIONS', 't', 'tFill'];
const missing = [];
const parts = NEEDED.concat(CAL).map(n => { const s = extract(n); if (!s) { missing.push(n); return `const ${n} = undefined;`; } return s; });

// The phone's clock: a fixed instant that still ticks (spec §4: 23 Dec 2026, 10:00 Singapore = 02:00 UTC).
let NOW = Date.UTC(2026, 11, 23, 2, 0, 0);
const RealDate = Date;
class FixedDate extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
}
const state = { currency: 'SGD', language: 'en', filterMonth: '2026-12', transactions: [], accounts: [] };
const src = 'let _legIndex = null, _legIndexOf = null, _legIndexLen = -1, _legIndexVer = -1, _txnVersion = 0;\n' + parts.join('\n');
const API = new Function('state', 'console', 'Date', src + `; return {${NEEDED.concat(CAL).join(',')}};`)(state, console, FixedDate);

let failed = 0, passed = 0;
const shown = new Map();
function ok(cond, label, detail) {
  if (cond) { passed++; return; }
  failed++;
  const n = (shown.get(label) || 0) + 1;
  shown.set(label, n);
  if (n === 1) console.log(`  FAIL  ${label}${detail !== undefined ? '\n        ' + detail : ''}`);
}
const group = name => console.log('\n' + name);
function section(name, fn) {
  group(name);
  const before = failed;
  try { fn(); } catch (e) { ok(false, `${name}: the checks ran to the end`, e && e.message); }
  console.log(failed === before ? '  ✓ all passed' : `  ${failed - before} failed`);
}

// ── Test book CAL-1 (calendar-spec.md §4) ───────────────────────────────────
let id = 0;
const row = (date, type, amount, category, extra = {}) => Object.assign({ id: 'c' + (++id), date, type, amount, category,
  description: extra.description || category, account: extra.account || 'DBS', currency: extra.currency || 'SGD', created: `${date} 0${id % 10}:00:00` }, extra);
function cal1() {
  id = 0;
  return [
    row('2026-11-30', 'expense', 8.00, 'Food & Drink', { description: 'Breakfast' }),
    row('2026-12-01', 'expense', 1800.00, 'Rental', { description: 'Room rent' }),
    row('2026-12-05', 'expense', 90.00, 'Food & Drink', { description: 'Dinner' }),
    row('2026-12-05', 'expense', 12.50, 'Transport', { description: 'Grab home' }),
    row('2026-12-08', 'payback', 45.00, 'Food & Drink', { description: 'Friend paid back dinner' }),
    row('2026-12-10', 'expense', 500.00, 'Transfer', { description: 'To OCBC', transferGroup: 'tg_1', transferPeer: 'OCBC' }),
    row('2026-12-10', 'income', 500.00, 'Transfer', { description: 'From DBS', account: 'OCBC', transferGroup: 'tg_1', transferPeer: 'DBS' }),
    row('2026-12-12', 'income', 5000.00, 'Salary', { description: 'Salary' }),
    row('2026-12-15', 'expense', 30.00, 'Claims', { description: 'Taxi to client' }),
    row('2026-12-18', 'expense', 200.00, 'Gain/Loss', { description: 'Market move', account: 'Investment' }),
    row('2026-12-20', 'expense', 1000.00, 'Gold', { description: 'Gold bar', transferGroup: 'ag_1', transferPeer: 'Gold' }),
    row('2026-12-20', 'asset', 1000.00, 'Gold', { description: 'Gold bar', account: 'Gold', transferGroup: 'ag_1', transferPeer: 'DBS' }),
    row('2026-12-20', 'payback', 30.00, 'Claims', { description: 'Claim repaid' }),
    row('2026-12-21', 'payback', 20.00, 'Transport', { description: 'Friend paid back Grab' }),
    row('2026-12-22', 'expense', 25.00, 'Food & Drink', { description: 'Lunch in JB', currency: 'MYR', account: 'Maybank' }),
    row('2026-12-23', 'expense', 6.80, 'Food & Drink', { description: 'Kopi and toast' }),
    row('2026-12-23', 'expense', 13.20, 'Food & Drink', { description: 'Lunch' }),
    row('2026-12-28', 'expense', 120.00, 'Entertainment', { description: 'Concert tickets' }),
  ];
}
const CAL_ACCOUNTS = [{ id: 'a1', name: 'DBS', currency: 'SGD', balance: 0 }, { id: 'a2', name: 'OCBC', currency: 'SGD', balance: 0 },
  { id: 'a3', name: 'Investment', type: 'Investment', currency: 'SGD', balance: 0 }, { id: 'a4', name: 'Gold', currency: 'SGD', balance: 0 },
  { id: 'a5', name: 'Maybank', currency: 'MYR', balance: 0 }];
const useBook = txns => { state.transactions = txns; state.accounts = CAL_ACCOUNTS; API.getMonthTxns && (state._v = (state._v || 0) + 1); };
const cellsOf = (model, cur) => Object.fromEntries(Object.keys(model.days).sort().filter(d => (model.days[d][cur] || {}).spentC > 0).map(d => [d, model.days[d][cur].spentC]));

section('The calendar is in this build', () => {
  ok(!missing.length, 'every calendar function and its money rules are in index.html', `missing: ${missing.join(', ')}`);
});

section('CAL-02: the day boxes of December 2026 (SGD)', () => {
  useBook(cal1());
  const m = API.calMonthModel('2026-12');
  ok(JSON.stringify(cellsOf(m, 'SGD')) === JSON.stringify({ '2026-12-01': 180000, '2026-12-05': 10250, '2026-12-15': 3000, '2026-12-23': 2000, '2026-12-28': 12000 }),
     'only 1, 5, 15, 23 and 28 Dec have a figure: 1,800.00 · 102.50 · 30.00 · 20.00 · 120.00', JSON.stringify(cellsOf(m, 'SGD')));
  ok(JSON.stringify(cellsOf(m, 'MYR')) === JSON.stringify({ '2026-12-22': 2500 }), 'MYR: only 22 Dec, RM25.00', JSON.stringify(cellsOf(m, 'MYR')));
  const inDays = Object.keys(m.days).filter(d => Object.values(m.days[d]).some(v => v.inC > 0 || v.backC > 0)).sort();
  ok(inDays.join() === '2026-12-08,2026-12-12,2026-12-20,2026-12-21', 'green dots (money in) on 8, 12, 20 and 21 Dec', inDays.join());
  const fx = Object.keys(m.days).filter(d => Object.entries(m.days[d]).some(([c, v]) => c !== 'SGD' && v.spentC > 0)).sort();
  ok(fx.join() === '2026-12-22', 'the hollow mark (another currency) only on 22 Dec', fx.join());
  ok(m.totals.SGD === 207250, 'the SGD days add up to S$2,072.50', m.totals.SGD);
  ok(API.daysSoFarIn('2026-12') === 23, 'on 23 Dec the month has run 23 days', API.daysSoFarIn('2026-12'));
  const steps = ['2026-12-01', '2026-12-05', '2026-12-15', '2026-12-23', '2026-12-28'].map(d => API.calStep(m.days[d].SGD.spentC, m.totals.SGD, 23));
  ok(steps.join() === '4,3,1,1,3', 'steps 4 / 3 / 1 / 1 / 3 (A = S$90.11)', steps.join());
  ok(Math.round(m.totals.SGD / 23) === 9011, 'A = 207,250 ÷ 23 = 9,011 cents', m.totals.SGD / 23);
  ok(API.localDateStr() === '2026-12-23', 'today is 23 Dec (the ring)', API.localDateStr());
  ok(m.curs.join() === 'SGD,MYR', 'the currency chips read "SGD MYR", home first', m.curs.join());
  ok(m.multiCur === true, 'the month holds two currencies, so the rows carry their badge', m.multiCur);
});

section('CAL-03 / CAL-06: the month line', () => {
  useBook(cal1());
  const m = API.calMonthModel('2026-12');
  const sgd = API.calMonthLine(m, 'SGD'), myr = API.calMonthLine(m, 'MYR');
  ok(sgd.spentC === 201500 && sgd.daysC === 207250 && sgd.tookC === 5750, 'Spent S$2,015.00 · Days add up to S$2,072.50 · paybacks took off S$57.50', JSON.stringify(sgd));
  ok(sgd.spentC === Math.round(API.curStats('SGD', API.getMonthTxns('2026-12'), '2026-12').exp * 100), 'Spent is the Dashboard tile (curStats().exp)');
  ok(myr.spentC === 2500 && myr.daysC === 2500 && myr.tookC === 0, 'MYR: Spent RM25.00 and no "took off" line', JSON.stringify(myr));
  const wall = API.getMonthTxns('2026-12').filter(t => t.date === '2026-12-23' && t.type === 'expense' && API.pfmtIsEarnOrSpend(t) && t.currency === 'SGD').reduce((s, t) => s + Math.round(t.amount * 100), 0);
  ok(m.days['2026-12-23'].SGD.spentC === wall, '23 Dec equals the Wall display\'s "Spent today" (the same rule)', `${m.days['2026-12-23'].SGD.spentC} vs ${wall}`);
  ok(!('total' in m) && Object.keys(m.totals).every(c => typeof m.totals[c] === 'number'), 'the model has no all-currency total');
});

section('CAL-05 in order, without reloading the book (Accountant C1-C4): edit, delete, Undo, edit back', () => {
  const book = cal1(); useBook(book);
  const L = () => { const m = API.calMonthModel('2026-12'), l = API.calMonthLine(m, 'SGD'); return [m, [l.spentC, l.daysC, l.tookC, l.roundC]]; };
  const dinner = book.find(t => t.description === 'Dinner');
  dinner.amount = 100.00;
  let [m, line] = L();
  ok(m.days['2026-12-05'].SGD.spentC === 11250 && line.join() === '202500,208250,5750,0', 'C1 Dinner S$100.00: 5 Dec S$112.50 · Spent S$2,025.00 · days S$2,082.50', `${m.days['2026-12-05'].SGD.spentC} ${line}`);
  const at = book.findIndex(t => t.description === 'Lunch');
  const [gone] = book.splice(at, 1);
  [m, line] = L();
  ok(m.days['2026-12-23'].SGD.spentC === 680 && line.join() === '201180,206930,5750,0', 'C2 delete the lunch, the edit kept: 23 Dec S$6.80 · Spent S$2,011.80 · days S$2,069.30', `${m.days['2026-12-23'].SGD.spentC} ${line}`);
  book.splice(at, 0, gone);
  [m, line] = L();
  ok(m.days['2026-12-23'].SGD.spentC === 2000 && line.join() === '202500,208250,5750,0', 'C3 Undo restores only the lunch: 23 Dec S$20.00 · Spent S$2,025.00 (the edit stays)', `${m.days['2026-12-23'].SGD.spentC} ${line}`);
  dinner.amount = 90.00;
  [m, line] = L();
  ok(m.days['2026-12-05'].SGD.spentC === 10250 && line.join() === '201500,207250,5750,0', 'C4 Dinner back to S$90.00: 5 Dec S$102.50 · Spent S$2,015.00', `${m.days['2026-12-05'].SGD.spentC} ${line}`);
});

section('The Accountant\'s book K (acct-kit/acct-cal-book.js): K2/K10, K7, K8, K11/K12', () => {
  let kid = 0;
  const r = (date, type, amount, category, x = {}) => Object.assign({ id: 'k' + (++kid), date, type, amount, category, description: x.description || category,
    account: x.account || (x.currency === 'MYR' ? 'Maybank' : 'DBS'), currency: x.currency || 'SGD', created: x.created || date + ' 12:00:00' }, x);
  const bookK = () => { kid = 0; return [
    r('2026-11-28', 'expense', 70.00, 'Shopping', { description: 'Shoes' }),
    r('2026-11-30', 'expense', 12.00, 'Food & Drink', { description: 'Supper', created: '2026-11-30 23:59:59' }),
    r('2026-12-01', 'expense', 1500.00, 'Rental', { description: 'Room rent', created: '2026-12-01 00:00:01' }),
    r('2026-12-02', 'expense', 200.00, 'Shopping', { description: 'Jacket' }),
    r('2026-12-03', 'expense', 40.00, 'Food & Drink', { description: 'Dinner' }),
    r('2026-12-04', 'payback', 60.00, 'Food & Drink', { description: 'Friend paid back dinner (more than it cost)' }),
    r('2026-12-06', 'expense', 300.00, 'Transfer', { description: 'To OCBC', transferGroup: 'tg_k1', transferPeer: 'OCBC' }),
    r('2026-12-06', 'income', 300.00, 'Transfer', { description: 'From DBS', account: 'OCBC', transferGroup: 'tg_k1', transferPeer: 'DBS' }),
    r('2026-12-07', 'expense', 100.00, 'Transfer', { description: 'To Maybank', transferGroup: 'tg_k2', transferPeer: 'Maybank' }),
    r('2026-12-07', 'income', 320.00, 'Transfer', { description: 'From DBS', currency: 'MYR', transferGroup: 'tg_k2', transferPeer: 'DBS' }),
    r('2026-12-09', 'payback', 80.00, 'Shopping', { description: 'Jacket refund (part)' }),
    r('2026-12-11', 'expense', 9.90, 'Transport', { description: 'Bus' }),
    r('2026-12-11', 'expense', 48.00, 'Food & Drink', { description: 'Lunch in JB', currency: 'MYR' }),
    r('2026-12-14', 'payback', 70.00, 'Shopping', { description: 'Shoes refund (bought in November)' }),
    r('2026-12-16', 'income', 4000.00, 'Salary', { description: 'Salary' }),
    r('2026-12-23', 'expense', 15.00, 'Food & Drink', { description: 'Lunch' }),
    r('2026-12-31', 'expense', 50.00, 'Entertainment', { description: 'Countdown tickets (entered early)' }),
    r('2027-01-01', 'expense', 1500.00, 'Rental', { description: 'Room rent' }),
    r('2027-01-05', 'expense', 26.50, 'Food & Drink', { description: 'Dinner' }),
    r('2027-01-05', 'payback', 10.00, 'Food & Drink', { description: 'Friend paid back' }),
    r('2027-01-20', 'expense', 120.00, 'Insurance', { description: 'Insurance' }),
  ]; };
  const line = (mk, cur = 'SGD') => { const l = API.calMonthLine(API.calMonthModel(mk), cur); return [l.spentC, l.daysC, l.tookC, l.roundC, l.show]; };
  const steps = (mk, cur = 'SGD') => { const m = API.calMonthModel(mk), T = m.totals[cur] || 0, n = API.daysSoFarIn(mk); return [n, Object.keys(m.days).sort().filter(d => (m.days[d][cur] || {}).spentC > 0).map(d => d.slice(8) + ':' + API.calStep(m.days[d][cur].spentC, T, n)).join(' ')]; };   // '01:4 05:1' (day order)
  useBook(bookK());
  ok(line('2026-12').join() === '160990,181490,20500,0,true', 'K2 a payback larger than its category: Spent S$1,609.90 · days S$1,814.90 · took off S$205.00 (Food held at 0; its extra S$5 is Net only)', line('2026-12'));
  useBook(bookK().filter(t => t.description !== 'Lunch'));
  const k10 = API.calMonthModel('2026-12');
  ok(!(k10.days['2026-12-23'] || {}).SGD && line('2026-12').join() === '160990,179990,19000,0,true', 'K10 delete 23 Dec\'s S$15 lunch while Food is held at 0: the day goes, Spent stays S$1,609.90, days S$1,799.90, took off S$190.00', line('2026-12'));
  useBook(bookK());
  ok(JSON.stringify(cellsOf(API.calMonthModel('2026-11'), 'SGD')) === '{"2026-11-28":7000,"2026-11-30":1200}' && line('2026-11').join() === '8200,8200,0,0,false', 'K7 a December refund of a November purchase leaves November alone: S$82.00, no line', line('2026-11'));
  NOW = Date.UTC(2026, 11, 23, 2);
  ok(JSON.stringify(steps('2027-01')) === '[31,"01:4 05:1 20:4"]' && line('2027-01').join() === '163650,164650,1000,0,true', 'K8 a future month: n = 31, 5 Jan step 1 by the days\' total (S$1,646.50 ÷ 31), line S$1,636.50 / S$1,646.50 / S$10.00', JSON.stringify(steps('2027-01')) + ' ' + line('2027-01'));
  NOW = Date.UTC(2026, 11, 31, 15, 59, 59);   // 31 Dec 23:59:59 SGT
  ok([API.localDateStr(), API.daysSoFarIn('2026-12'), API.daysSoFarIn('2027-01'), steps('2026-12')[1]].join('|') === '2026-12-31|31|31|01:4 02:4 03:2 11:1 23:1 31:2', 'K11 31 Dec 23:59:59 SGT: today 31 Dec, December n = 31, its steps', [API.localDateStr(), API.daysSoFarIn('2026-12'), JSON.stringify(steps('2026-12')[1])].join(' '));
  NOW = Date.UTC(2026, 11, 31, 16, 0, 0);     // 1 Jan 00:00:00 SGT
  ok([API.localDateStr(), API.daysSoFarIn('2026-12'), API.daysSoFarIn('2027-01'), steps('2027-01')[1], line('2026-12').join()].join('|') === '2027-01-01|31|1|01:2 05:1 20:1|160990,181490,20500,0,true', 'K12 1 Jan 00:00:00 SGT: today 1 Jan, December finished (n = 31, line unchanged), January n = 1', [API.localDateStr(), API.daysSoFarIn('2027-01'), JSON.stringify(steps('2027-01')[1])].join(' '));
  NOW = Date.UTC(2026, 11, 23, 2);
});

section('Categories named __proto__ and constructor are only names (CR 2026-12-29, cal-proto probe)', () => {
  const R = (date, amount, category, type = 'expense') => ({ id: 'p' + date + category + type, date, type, amount, category, description: category, account: 'DBS', currency: 'SGD', created: date + ' 09:00:00' });
  for (const name of ['__proto__', 'constructor', 'hasOwnProperty', 'toString']) {
    useBook([R('2026-12-05', 10.00, name), R('2026-12-06', 5.00, 'Food & Drink')]);
    const m = API.calMonthModel('2026-12'), l = API.calMonthLine(m, 'SGD');
    ok(m.days['2026-12-05'].SGD.spentC === 1000 && l.daysC === 1500 && l.tookC === 0 && !l.show, `"${name}": the day is S$10.00, days S$15.00, nothing taken off, no line`, JSON.stringify(l));
    ok(({}).s === undefined && ({}).p === undefined && typeof ({}).constructor === 'function', `"${name}": Object.prototype is untouched`);
    useBook([R('2026-12-05', 10.00, name), R('2026-12-07', 4.00, name, 'payback')]);
    const l2 = API.calMonthLine(API.calMonthModel('2026-12'), 'SGD');
    ok(l2.tookC === 400 && l2.daysC === 1000 && l2.show, `"${name}": its payback takes off S$4.00`, JSON.stringify(l2));
  }
});

section('Amounts with more than 2 decimals (Accountant S1 ruling, tests 1-8): each figure rounded once, the line only for real paybacks', () => {
  const R = (date, amount, category, x = {}) => Object.assign({ id: 's' + date + category + amount + (x.type || ''), date, type: x.type || 'expense', amount, category, description: category, account: 'DBS', currency: x.currency || 'SGD', created: date + ' 09:00:00' }, x);
  const look = (cur = 'SGD') => { const m = API.calMonthModel('2026-12'), l = API.calMonthLine(m, cur); return { days: cellsOf(m, cur), spent: l.spentC, total: l.daysC, took: l.tookC, round: l.roundC, show: l.show }; };
  const wall = (date, cur = 'SGD') => Math.round(+(state.transactions.filter(t => t.date === date && t.type === 'expense' && API.pfmtIsEarnOrSpend(t) && (t.currency || 'SGD') === cur).reduce((s, t) => s + t.amount, 0) * 100).toFixed(6));
  useBook([R('2026-12-05', 4.995, 'Food & Drink'), R('2026-12-06', 4.995, 'Food & Drink')]);
  let x = look();
  ok(JSON.stringify(x.days) === '{"2026-12-05":500,"2026-12-06":500}' && x.spent === 999 && !x.show, '1 · S$4.995 on 5 and 6 Dec: boxes 5.00 / 5.00, Spent S$9.99, no line (no payback)', JSON.stringify(x));
  useBook([R('2026-12-05', 4.995, 'Food & Drink'), Object.assign(R('2026-12-05', 4.995, 'Food & Drink'), { id: 'two' })]);
  x = look();
  ok(x.days['2026-12-05'] === 999 && x.days['2026-12-05'] === wall('2026-12-05') && !x.show, '2 · both on 5 Dec: the day is S$9.99, the Wall\'s "Spent today" too; no line', JSON.stringify(x) + ' wall ' + wall('2026-12-05'));
  useBook([R('2026-12-05', 12.345, 'Food & Drink', { currency: 'USDT' }), R('2026-12-06', 7.105, 'Food & Drink', { currency: 'USDT' })]);
  x = look('USDT');
  ok(JSON.stringify(x.days) === '{"2026-12-05":1235,"2026-12-06":711}' && x.spent === 1945 && !x.show, '3 · USDT 12.345 + 7.105: boxes 12.35 / 7.11, Spent 19.45, no line', JSON.stringify(x));
  useBook([R('2026-12-05', 4.995, 'Food & Drink'), R('2026-12-06', 4.995, 'Food & Drink'), R('2026-12-08', 2.00, 'Food & Drink', { type: 'payback' })]);
  x = look();
  ok(x.spent === 799 && x.total === 999 && x.took === 200 && x.round === 0 && x.show, '4 · with a S$2.00 Food payback: Spent S$7.99 · "Days add up to S$9.99 · paybacks took off S$2.00"', JSON.stringify(x));
  useBook([R('2026-12-05', 4.995, 'Food & Drink'), R('2026-12-05', 4.995, 'Transport'), R('2026-12-08', 1.00, 'Food & Drink', { type: 'payback' })]);
  x = look();
  ok(x.spent === 900 && x.total === 999 && x.took === 100 && x.round === 1 && x.show && x.total - x.took + x.round === x.spent, '5 · Food + Transport S$4.995, Food paid back S$1.00: Spent S$9.00 · days S$9.99 · took off S$1.00 · rounding +S$0.01', JSON.stringify(x));
  useBook([R('2026-12-05', 4.995, 'Claims'), R('2026-12-09', 4.995, 'Claims', { type: 'payback' })]);
  x = look();
  ok(!x.show && x.took === 0, '6 · a Claims payback offsets nothing: no line', JSON.stringify(x));
  useBook([R('2026-12-05', 250.4567, 'Shopping'), R('2026-12-09', 10.00, 'Food & Drink')]);
  x = look();
  ok(x.days['2026-12-05'] === 25046 && x.spent === 26046 && !x.show, '7 · an old row of 250.4567 and S$10.00: day S$250.46, Spent S$260.46, no line', JSON.stringify(x));
  useBook(cal1());
  x = look();
  ok(x.spent === 201500 && x.total === 207250 && x.took === 5750 && x.round === 0, '8 · 2-decimal books unchanged (CAL-1 S$2,015.00 / S$2,072.50 / S$57.50, no rounding)', JSON.stringify(x));
  // the rounding words, signed as R18 says
  ok(API.tFill('cal_rounding', { amt: '+S$0.01' }) === 'rounding +S$0.01', 'EN "rounding +S$0.01"');
  state.language = 'zh';
  ok(API.tFill('cal_rounding', { amt: '−S$0.01' }) === '四舍五入 −S$0.01', '中文 "四舍五入 −S$0.01"');
  state.language = 'en';
});

section('Refunds, transfers, paybacks: what never counts on a day', () => {
  useBook([
    row('2027-03-02', 'expense', 50.00, 'Food & Drink'),
    row('2027-03-02', 'payback', 80.00, 'Food & Drink'),                                    // beyond the cost: a refund in Net only
    row('2027-03-03', 'expense', 40.00, 'Claims'), row('2027-03-03', 'payback', 40.00, 'Claims'),   // Claims repaid: neutral
    row('2027-03-04', 'expense', 300.00, 'Transfer', { transferGroup: 'tg_9' }), row('2027-03-04', 'income', 300.00, 'Transfer', { transferGroup: 'tg_9', account: 'OCBC' }),
    row('2027-03-05', 'expense', 100.00, 'Transfer', { transferGroup: 'tg_8' }), row('2027-03-05', 'income', 310.00, 'Transfer', { transferGroup: 'tg_8', account: 'Maybank', currency: 'MYR' }),
    row('2027-03-06', 'expense', 999.00, 'Investment', { transferGroup: 'ag_7' }), row('2027-03-06', 'asset', 999.00, 'Investment', { transferGroup: 'ag_7', account: 'Investment' }),
    row('2027-03-07', 'expense', 70.00, 'Gain/Loss', { account: 'Investment' }), row('2027-03-07', 'income', 75.00, 'Gain/Loss', { account: 'Investment' }),
    row('2027-03-08', 'expense', 12.00, 'Balance correction'),
    row('2027-03-09', 'expense', 33.00, 'Other', { description: 'Balance correction', notes: 'Balance updated to 1,000.00' }),
    row('2027-03-10', 'transfer', 44.00, 'Transfer'),
    row('2027-03-11', 'expense', 5.00, 'Investment'),                                         // an investment fee entered as an expense counts
    row('2027-03-12', 'income', 900.00, 'Salary'),
  ]);
  NOW = Date.UTC(2027, 2, 15, 2);
  const m = API.calMonthModel('2027-03'), line = API.calMonthLine(m, 'SGD');
  const cells = cellsOf(m, 'SGD');
  ok(JSON.stringify(cells) === JSON.stringify({ '2027-03-02': 5000, '2027-03-03': 4000, '2027-03-11': 500 }),
     'only real spending fills a day: transfers, an exchange, an asset buy, market moves, corrections and old-style transfers do not', JSON.stringify(cells));
  ok(m.days['2027-03-02'].SGD.backC === 8000 && m.days['2027-03-02'].SGD.spentC === 5000, 'a payback never lowers its day (S$50 stays S$50, S$80 shows as paid back)');
  ok(line.spentC === 4500 && line.daysC === 9500 && line.tookC === 5000, 'Spent S$45.00 (Food nets to 0, Claims 40, fee 5) · days S$95.00 · took off S$50.00 (not the S$80 received)', JSON.stringify(line));
  ok(m.days['2027-03-12'].SGD.inC === 90000 && !(m.days['2027-03-07'].SGD.inC > 0) && !(m.days['2027-03-04'].SGD.inC > 0), 'income is money in; a market gain and a transfer\'s arriving leg are not');
  ok(!m.curs.includes('MYR'), 'an exchange into MYR is not MYR spending, so no MYR chip', m.curs.join());
  NOW = Date.UTC(2026, 11, 23, 2);
});

section('Two currencies are never added or converted', () => {
  useBook([row('2027-04-01', 'expense', 10, 'Food & Drink'), row('2027-04-01', 'expense', 20, 'Food & Drink', { currency: 'MYR' }),
    row('2027-04-02', 'expense', 30, 'Food & Drink', { currency: 'USDT' }), row('2027-04-03', 'expense', 40, 'Food & Drink', { currency: 'AUD' })]);
  const m = API.calMonthModel('2027-04');
  ok(m.curs.join() === 'SGD,AUD,MYR,USDT', 'home first, then A to Z', m.curs.join());
  ok(m.days['2027-04-01'].SGD.spentC === 1000 && m.days['2027-04-01'].MYR.spentC === 2000, 'one day keeps S$10.00 and RM20.00 apart');
  ok(['SGD', 'AUD', 'MYR', 'USDT'].map(c => API.calMonthLine(m, c).spentC).join() === '1000,4000,2000,3000', 'each currency has its own Spent', ['SGD', 'AUD', 'MYR', 'USDT'].map(c => API.calMonthLine(m, c).spentC).join());
  state.currency = 'MYR';
  ok(API.calMonthModel('2027-04').curs[0] === 'MYR', 'with home MYR, MYR comes first');
  state.currency = 'SGD';
});

section('Month edges and the grid', () => {
  // Weekdays from the numbers: every day 1900-2100 against the calendar's own UTC count.
  let bad = 0, first = '';
  for (let y = 1900; y <= 2100; y++) for (let mo = 1; mo <= 12; mo++) for (let d = 1, n = API.pfmtDaysInMonth(`${y}-${String(mo).padStart(2, '0')}`); d <= n; d++) {
    const want = (new RealDate(RealDate.UTC(y, mo - 1, d)).getUTCDay() + 6) % 7;
    if (API.calWeekday(y, mo, d) !== want) { bad++; first = first || `${y}-${mo}-${d}`; }
  }
  ok(!bad, 'Monday-first weekday right for every day 1900-2100', `${bad} wrong, first ${first}`);
  const rowsOf = ym => Math.ceil((API.calWeekday(+ym.slice(0, 4), +ym.slice(5, 7), 1) + API.pfmtDaysInMonth(ym)) / 7);
  ok(rowsOf('2026-12') === 5 && API.calWeekday(2026, 12, 1) === 1, 'December 2026: 5 rows, 1 Dec a Tuesday (Mon 30 Nov blank)');
  ok(rowsOf('2026-08') === 6 && rowsOf('2027-02') === 4, 'August 2026 has 6 rows, February 2027 has 4', `${rowsOf('2026-08')} ${rowsOf('2027-02')}`);
  ok(API.calAddMonth('2026-12', 1) === '2027-01' && API.calAddMonth('2027-01', -1) === '2026-12' && API.calAddMonth('2026-05', -17) === '2024-12', 'months move across years on the text');
  ok(API.calStepDate('2026-12-31', 1) === '2027-01-01' && API.calStepDate('2027-01-01', -1) === '2026-12-31', 'the day ‹ › crosses the year');
  ok(API.calStepDate('2028-02-28', 1) === '2028-02-29' && API.calStepDate('2028-03-01', -1) === '2028-02-29' && API.calStepDate('2027-03-01', -1) === '2027-02-28', 'leap days');
  useBook(cal1().concat([row('2026-12-31', 'expense', 9.99, 'Food & Drink'), row('2027-01-01', 'expense', 1.01, 'Food & Drink')]));
  const dec = API.calMonthModel('2026-12'), nov = API.calMonthModel('2026-11'), jan = API.calMonthModel('2027-01');
  ok(dec.days['2026-12-31'].SGD.spentC === 999 && !dec.days['2027-01-01'] && !dec.days['2026-11-30'], 'a row on the 31st stays in its month; 1 Jan and 30 Nov stay out of December');
  ok(nov.days['2026-11-30'].SGD.spentC === 800 && API.calMonthLine(nov, 'SGD').spentC === 800, '30 Nov\'s S$8.00 shows only in November');
  ok(jan.days['2027-01-01'].SGD.spentC === 101 && API.calMonthLine(jan, 'SGD').spentC === 101, '1 Jan\'s S$1.01 is January\'s');
  ok(API.daysSoFarIn('2026-11') === 30 && API.daysSoFarIn('2027-01') === 31, 'a past month and a future month use all their days (future: month spent ÷ days in month)');
  const janLine = API.calMonthLine(API.calMonthModel('2027-02'), 'SGD');
  ok(janLine.spentC === 0 && janLine.daysC === 0, 'an empty month: Spent S$0.00, nothing to square');
});

section('CAL-07: another time zone moves only "today"', () => {
  useBook(cal1());
  process.env.TZ = 'America/Los_Angeles';
  const today = API.localDateStr(), so = API.daysSoFarIn('2026-12'), m = API.calMonthModel('2026-12');
  process.env.TZ = 'Asia/Singapore';
  ok(today === '2026-12-22', 'the same instant in Los Angeles: today is 22 Dec', today);
  ok(so === 22, '…so A divides by 22 days', so);
  ok(JSON.stringify(cellsOf(m, 'SGD')) === JSON.stringify({ '2026-12-01': 180000, '2026-12-05': 10250, '2026-12-15': 3000, '2026-12-23': 2000, '2026-12-28': 12000 }), 'every row stays on its stored date');
  ok(API.localDateStr() === '2026-12-23', 'back in Singapore, today is 23 Dec again');
});

section('The day box text (README rule 1)', () => {
  const S = [[1, '<1'], [99, '<1'], [100, '1'], [680, '7'], [10250, '103'], [99949, '999'], [99950, '1k'], [100000, '1k'], [123400, '1.2k'], [180000, '1.8k'],
    [994900, '9.9k'], [994999, '9.9k'], [995000, '10k'], [4567800, '46k'], [99949999, '999k'], [99950000, '1M'], [99999949, '1M'], [123400000, '1.2M'],
    [880000000, '8.8M'], [994999999, '9.9M'], [995000000, '10M'], [8800000000, '88M']];
  S.forEach(([c, w]) => ok(API.calShort(c) === w, `short ${c} cents → "${w}"`, API.calShort(c)));
  const F = [[680, '7'], [10250, '103'], [180000, '1,800'], [99999900, '999,999'], [99999949, '999,999'], [99999950, '1M'], [880000000, '8.8M']];
  F.forEach(([c, w]) => ok(API.calFull(c) === w, `wide ${c} cents → "${w}"`, API.calFull(c)));
  const r = sfc32(7);
  let long = 0;
  for (let i = 0; i < 200000; i++) { const c = 1 + Math.floor(r() * 99949999999); if (API.calShort(c).length > 4) long++; }
  ok(!long, 'the short form is never longer than 4 characters below 999.5M', long);
});

section('Steps at their edges (README rule 2, whole cents, no division)', () => {
  // T = 1,000 over n = 10 days: A = 100.
  ok([1, 50, 51, 100, 101, 200, 201].map(s => API.calStep(s, 1000, 10)).join() === '1,1,2,2,3,3,4', 'A/2 is step 1, A is step 2, 2A is step 3, above is 4');
  ok(API.calStep(0, 1000, 10) === 0 && API.calStep(5, 0, 10) === 0 && API.calStep(5, 1000, 0) === 0, 'nothing spent: no step');
});

section('Dates and words (EN, 中文)', () => {
  state.language = 'en';
  ok(API.calDayTitle('2026-12-05') === 'Sat 5 Dec' && API.calDayLong('2026-12-05') === 'Saturday 5 December' && API.calMonthName('2027-01') === 'January 2027', 'EN: "Sat 5 Dec", "Saturday 5 December", "January 2027"');
  ok(API.tFill('cal_nothing_in', { month: API.calMonthName('2027-01') }) === 'Nothing spent in January 2027', '"Nothing spent in January 2027"');
  state.language = 'zh';
  ok(API.calDayTitle('2026-12-05') === '12月5日 周六' && API.calDayLong('2026-12-23') === '12月23日 星期三' && API.calMonthName('2026-12') === '2026年12月', '中文: "12月5日 周六", "12月23日 星期三", "2026年12月"');
  ok(API.tFill('cal_nothing_in', { month: API.calMonthName('2027-01') }) === '2027年1月无支出', '"2027年1月无支出"');
  state.language = 'en';
  const keys = Object.keys(API.TRANSLATIONS.en).filter(k => k.startsWith('cal_'));
  ok(keys.length >= 27 && keys.every(k => API.TRANSLATIONS.zh[k] && /[一-鿿]/.test(API.TRANSLATIONS.zh[k])), 'every calendar word has its 中文', keys.filter(k => !API.TRANSLATIONS.zh[k]).join());
  const spec = { cal_list: ['List', '列表'], cal_calendar: ['Calendar', '日历'], cal_days_add: ['Days add up to {a}', '每日合计 {a}'], cal_took_off: ['paybacks took off {b}', '还款抵扣 {b}'],
    cal_nothing: ['Nothing spent', '无支出'], cal_in: ['In {amt}', '收入 {amt}'], cal_back: ['Paid back {amt}', '还款 {amt}'], cal_legend: ['Darker = more than your usual day this month', '颜色越深，当天支出越高于本月日均'],
    cal_hint: ['Tap a day to see its spending', '点按日期查看当天支出'], cal_fx: ['Also spent in another currency', '另有其他货币支出'], cal_add: ['+ Add for this day', '+ 添加当天交易'],
    cal_money_in: ['Money in', '有进账'], cal_rounded: ['Day amounts in {cur}, rounded', '每日金额以 {cur} 计，已取整'], cal_swipe: ['‹  Swipe for another month  ›', '‹  左右滑动切换月份  ›'] };
  const off = Object.keys(spec).filter(k => !API.TRANSLATIONS.en || API.TRANSLATIONS.en[k] !== spec[k][0] || API.TRANSLATIONS.zh[k] !== spec[k][1]);
  ok(!off.length, 'the words are the spec\'s and the mock\'s, as approved', off.join());
});

section('Storage: the List | Calendar choice stays on this device', () => {
  const save = extract('saveState') || '', prefCols = extract('PREF_COLUMNS') || '';
  ok(/txnView:\s*state\.txnView/.test(save), 'saved with the book on this device (saveState)');
  ok(prefCols && !/txnView|txn_view/.test(prefCols), 'not a synced preference (PREF_COLUMNS)');
  const backup = (HTML.match(/preferences: \{[\s\S]*?\n    \},/) || [''])[0];
  ok(backup && !/txnView|txn_view/.test(backup), 'not in the backup file\'s preferences');
  ok(/txnView: 'list'/.test(HTML), 'a new device starts on List');
});

section('Esc on a page where no statement was opened (found with the calendar sheet\'s Esc; v2.6 does the same)', () => {
  // The page's Esc handler closes every window in turn, the statement too (closeStatement → stmtPrintMode(false)).
  // With _stmtMonth still null, getMonthLabel(null) threw, so the windows after it in that list stayed open.
  const fnSrc = ['stmtPrintMode', 'closeStatement', 'getMonthLabel'].map(extract);
  ok(fnSrc.every(Boolean), 'stmtPrintMode, closeStatement and getMonthLabel are in index.html');
  const style = { id: '', textContent: 'x' };
  const doc = { body: { classList: { toggle() {} } }, head: { appendChild() {} }, createElement: () => style,
    getElementById: id => (id === 'stmt-modal' ? { classList: { remove() {} } } : id === 'stmt-page-style' && style.id ? style : null) };
  const run = new Function('document', 'Date', `let _stmtMonth = null;\n${fnSrc.join('\n')}\nreturn { closeStatement, open: m => { _stmtMonth = m; stmtPrintMode(true); } };`)(doc, FixedDate);
  let threw = null;
  try { run.closeStatement(); } catch (e) { threw = e.message; }
  ok(!threw, 'closing the statement before any was opened does not throw', threw);
  ok(style.textContent === '', '…and leaves no print footer');
  run.open('2026-12');
  ok(/Monthly statement · December 2026/.test(style.textContent), 'printing a statement still names its month in the footer', style.textContent.slice(0, 120));
  run.closeStatement();
  ok(style.textContent === '', 'closing it clears the footer again');
});

section('Random books (sfc32): the days always square with Spent', () => {
  const seed = +(process.env.SEED || 20261229), r = sfc32(seed), N = +(process.env.N || 30000);
  console.log(`  seed ${seed}, ${N} books (SEED=n N=n to replay)`);
  const pick = a => a[Math.floor(r() * a.length)], int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  const CATS = ['Food & Drink', 'Transport', 'Rental', 'Claims', 'Investment', 'Shopping', 'Gain/Loss', 'Balance correction', 'Other'];
  let months = 0, badLine = 0, badDays = 0, badIndep = 0, badStep = 0, ex = '';
  for (let b = 0; b < N; b++) {
    const ym = `2026-${String(int(1, 12)).padStart(2, '0')}`, nd = API.pfmtDaysInMonth(ym), T = [];
    for (let i = 0, n = int(0, 24); i < n; i++) {
      const date = `${r() < 0.06 ? API.calAddMonth(ym, pick([-1, 1])) : ym}-${String(int(1, nd > 28 ? 28 : nd)).padStart(2, '0')}`;
      const cur = r() < 0.75 ? 'SGD' : pick(['MYR', 'USD', 'USDT']), amount = Math.round((r() < 0.1 ? int(1000, 99999) : int(1, 400)) * 100 + int(0, 99)) / 100;
      const k = r();
      if (k < 0.55) T.push(row(date, 'expense', amount, pick(CATS), { currency: cur }));
      else if (k < 0.72) T.push(row(date, 'payback', amount, pick(CATS), { currency: cur }));
      else if (k < 0.82) T.push(row(date, 'income', amount, pick(['Salary', 'Gain/Loss']), { currency: cur }));
      else { const g = 'tg_' + b + '_' + i; T.push(row(date, 'expense', amount, 'Transfer', { transferGroup: g, currency: cur }), row(date, 'income', amount, 'Transfer', { transferGroup: g, account: 'OCBC', currency: cur })); }
    }
    useBook(T);
    const m = API.calMonthModel(ym);
    new Set(T.map(t => t.currency)).forEach(cur => {
      months++;
      const line = API.calMonthLine(m, cur);
      const cells = Object.values(m.days).reduce((s, d) => s + ((d[cur] && d[cur].spentC) || 0), 0);
      const indep = T.filter(t => t.date.startsWith(ym) && t.currency === cur && t.type === 'expense' && !t.transferGroup && !['Gain/Loss', 'Balance correction'].includes(t.category)).reduce((s, t) => s + Math.round(t.amount * 100), 0);
      if (cells !== line.daysC) { badDays++; ex = ex || `${seed}/${b} ${cur}`; }
      if (line.daysC - line.spentC < 0 || line.tookC !== line.daysC - line.spentC || line.roundC !== 0 || line.show !== (line.tookC >= 1)) { badLine++; ex = ex || `${seed}/${b} ${cur} ${JSON.stringify(line)}`; }
      if (indep !== line.daysC) { badIndep++; ex = ex || `${seed}/${b} ${cur} ${indep} vs ${line.daysC}`; }
      const days = Object.keys(m.days).filter(d => (m.days[d][cur] || {}).spentC > 0).sort((a, c) => m.days[a][cur].spentC - m.days[c][cur].spentC);
      for (let i = 1; i < days.length; i++) if (API.calStep(m.days[days[i]][cur].spentC, line.daysC, nd) < API.calStep(m.days[days[i - 1]][cur].spentC, line.daysC, nd)) { badStep++; break; }
    });
  }
  ok(!badDays, `the day boxes add up to "Days add up to" in all ${months} currency-months`, `${badDays} wrong, e.g. ${ex}`);
  ok(!badLine, 'with 2-decimal amounts "took off" (from the real offsets) = days − Spent, never negative, no rounding term: the line always closes', `${badLine} wrong, e.g. ${ex}`);
  ok(!badIndep, 'the days equal an independent sum of the month\'s spending rows', `${badIndep} wrong, e.g. ${ex}`);
  ok(!badStep, 'a bigger day never has a lighter step', badStep);
});

section('Random books with 3- and 4-decimal amounts (S1 ruling): the line shows only for a real payback, and adds up exactly as printed', () => {
  const seed = +(process.env.SEED || 20261230), r = sfc32(seed), N = +(process.env.N || 30000);
  console.log(`  seed ${seed}, ${N} books`);
  const pick = a => a[Math.floor(r() * a.length)], int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  const CATS = ['Food & Drink', 'Transport', 'Shopping', 'Claims'];
  const cents = v => { const x = Math.sign(v) * Math.round(+(Math.abs(v) * 100).toFixed(6)); return x === 0 ? 0 : x; };
  let months = 0, falseLine = 0, notClosing = 0, badDay = 0, badTook = 0, bigRound = 0, ex = '';
  for (let b = 0; b < N; b++) {
    const ym = '2026-12', T = [];
    for (let i = 0, n = int(1, 14); i < n; i++) {
      const date = `${ym}-${String(int(1, 28)).padStart(2, '0')}`, cur = r() < 0.8 ? 'SGD' : 'USDT', dec = pick([2, 3, 4]);
      const amount = Math.round(r() * 300 * 10 ** dec) / 10 ** dec + 10 ** -dec;
      T.push(row(date, r() < 0.75 ? 'expense' : 'payback', amount, pick(CATS), { currency: cur }));
    }
    useBook(T);
    const m = API.calMonthModel(ym);
    new Set(T.map(t => t.currency)).forEach(cur => {
      months++;
      const line = API.calMonthLine(m, cur), mine = T.filter(t => t.currency === cur);
      const byCat = {}; mine.forEach(t => { const c = (byCat[t.category] = byCat[t.category] || { s: 0, p: 0 }); if (t.type === 'expense') c.s += t.amount; else if (t.category !== 'Claims') c.p += t.amount; });
      const realOffset = Object.values(byCat).some(c => c.s > 0 && c.p > 0);
      const took = cents(Object.values(byCat).reduce((x, c) => x + Math.min(c.s, c.p), 0));
      if (line.show && !realOffset) { falseLine++; ex = ex || `${seed}/${b} ${cur} ${JSON.stringify(line)}`; }
      if (line.tookC !== took) { badTook++; ex = ex || `${seed}/${b} ${cur} took ${line.tookC} vs ${took}`; }
      if (line.show && line.daysC - line.tookC + line.roundC !== line.spentC) { notClosing++; ex = ex || `${seed}/${b} ${cur} ${JSON.stringify(line)}`; }
      if (Math.abs(line.roundC) > Object.keys(byCat).length + 1) { bigRound++; ex = ex || `${seed}/${b} ${cur} ${JSON.stringify(line)}`; }
      Object.keys(m.days).forEach(d => { const want = cents(mine.filter(t => t.date === d && t.type === 'expense').reduce((x, t) => x + t.amount, 0)); if (((m.days[d][cur] || {}).spentC || 0) !== want) badDay++; });
    });
  }
  ok(!falseLine, `the line never shows without a payback that really offsets spending (${months} currency-months)`, `${falseLine} wrong, e.g. ${ex}`);
  ok(!badTook, '"took off" = the rounded sum over categories of min(spent, paid back), Claims left out', `${badTook} wrong, e.g. ${ex}`);
  ok(!notClosing, 'when it shows, days − took off + rounding = Spent, exactly as printed', `${notClosing} wrong, e.g. ${ex}`);
  ok(!bigRound, 'the rounding term is only ever a cent or so per category', `${bigRound} wrong, e.g. ${ex}`);
  ok(!badDay, 'each day box = its rows\' unrounded sum, rounded once (the Wall\'s "Spent today" rule)', `${badDay} wrong`);
});

function sfc32(seed) {   // Small Fast Counter (PractRand-tested), seeded through a short warm-up
  let a = 0x9E3779B9, b = 0x243F6A88, c = 0xB7E15162, d = seed >>> 0;
  const next = () => { a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0; const t = (a + b | 0) + d | 0; d = d + 1 | 0; a = b ^ b >>> 9; b = c + (c << 3) | 0; c = (c << 21 | c >>> 11); c = c + t | 0; return (t >>> 0) / 4294967296; };
  for (let i = 0; i < 15; i++) next();
  return next;
}

console.log(`\n${failed ? 'FAIL' : 'PASS'} — ${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
