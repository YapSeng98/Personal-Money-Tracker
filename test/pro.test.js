#!/usr/bin/env node
/*
 * The Pro theme's overview panels.
 *
 * Run:  node test/pro.test.js
 *       SEED=n node test/pro.test.js
 *
 * Loads the REAL shared money rules and budgetPace(), proMovers(),
 * upcomingItems(), upcomingDue(), monthsEndingAt() and shortMoney() out of
 * index.html, and checks them against figures worked out here:
 *
 *   • Budget pace, on random books: each day's figure is what the budgeted
 *     categories cost up to that day (expenses, less paybacks that aren't
 *     Claims, a payback bigger than the spending stopping at it), the pace is
 *     the budget spread evenly over the month, and a month not started has no
 *     days while a past one has them all.
 *   • Movers, on random books: each category against the average of the three
 *     months before counted to the same day, needing two of them with
 *     spending; biggest change first, in one currency, no more than six.
 *   • Next 14 days, on hand-made cases: an unpaid bill soon, a late one, one
 *     already paid, next month's within reach, notes with a date, repeating
 *     transactions, and what each one takes out.
 *   • Goal pace: what a goal needs each month to land on its date, against
 *     what is planned, on hand-made cases and random goals.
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
const RULES = HTML.slice(HTML.indexOf('/* ═══════════════ PFMT SHARED MONEY RULES — v1 — BEGIN'), HTML.indexOf('/* ═══════════════ PFMT SHARED MONEY RULES — v1 — END'));
// TRANSLATIONS, t and tFill: Next 14 days names last month's late bill in the page's language (v2.8 round 2).
const NAMES = ['CUR_SYM', 'nextMonthKey', 'monthsEndingAt', 'shortMoney', 'budgetPace', 'proMovers', 'addDaysStr', 'recurDate', 'recurNextAfter', 'upcomingItems', 'upcomingDue', 'spendVsLastMonth', 'goalPace', 'TRANSLATIONS', 't', 'tFill'];
const API = new Function('state', RULES + NAMES.map(extract).join('\n') + `; return {${NAMES.join(',')}, pfmtDaysInMonth, pfmtPrevMonth};`)({ language: 'en' });
const { budgetPace, proMovers, upcomingItems, upcomingDue, monthsEndingAt, shortMoney, spendVsLastMonth, goalPace, pfmtDaysInMonth, pfmtPrevMonth } = API;

let seed = Number(process.env.SEED) || 20261129;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = a => a[Math.floor(rnd() * a.length)];
const r2 = v => Math.round(v * 100) / 100;
let pass = 0, fail = 0;
const ok = (c, name, detail) => { if (c) { pass++; return; } fail++; console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); };
console.log('\nPro overview panels\n');

const CATS = ['Food & Drink', 'Transport', 'Shopping', 'Health', 'Claims', 'Other'];
const CURS = ['SGD', 'MYR'];
const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
function randomBook(n) {
  const txns = [];
  for (let i = 0; i < n; i++) {
    const mk = pick(MONTHS), day = 1 + Math.floor(rnd() * pfmtDaysInMonth(mk));
    const type = rnd() < 0.8 ? 'expense' : rnd() < 0.5 ? 'payback' : 'income';
    const t = { id: 't' + i, type, amount: r2(1 + rnd() * 120), category: pick(CATS), currency: rnd() < 0.85 ? pick(CURS) : undefined,
                date: `${mk}-${String(day).padStart(2, '0')}`, account: 'A' };
    if (rnd() < 0.06) t.transferGroup = 'g' + i;       // a transfer leg: never spending
    txns.push(t);
  }
  return txns;
}

// ── Budget pace ──
for (let run = 0; run < 40; run++) {
  const txns = randomBook(260);
  const cur = pick(CURS), month = pick(MONTHS);
  const budgets = CATS.filter(() => rnd() < 0.5).map((c, k) => ({ id: 'b' + k, category: c, amount: r2(50 + rnd() * 400), currency: rnd() < 0.7 ? cur : pick(CURS) }));
  const today = pick(['2026-11-15', '2026-11-30', '2026-12-02', '2026-10-01']);
  const p = budgetPace(txns, budgets, cur, month, today, 'SGD');
  const mine = budgets.filter(b => (b.currency || 'SGD') === cur), cats = [...new Set(mine.map(b => b.category))];
  const dim = pfmtDaysInMonth(month);
  const lastDay = today.slice(0, 7) === month ? +today.slice(8) : today.slice(0, 7) > month ? dim : 0;
  const total = r2(mine.reduce((s, b) => s + b.amount, 0));
  const spentToCat = (c, d) => {
    const rows = txns.filter(t => t.date.slice(0, 7) === month && t.category === c && (t.currency || 'SGD') === cur && +t.date.slice(8) <= d);
    const out = rows.filter(t => t.type === 'expense' && !t.transferGroup).reduce((a, t) => a + t.amount, 0);
    const back = rows.filter(t => t.type === 'payback' && t.category !== 'Claims').reduce((a, t) => a + t.amount, 0);
    return r2(Math.max(0, out - back));
  };
  const spentTo = d => r2(cats.reduce((s, c) => s + spentToCat(c, d), 0));
  const want = Array.from({ length: lastDay }, (_, i) => spentTo(i + 1));
  const got = p.days.map(d => d.spent);
  ok(JSON.stringify(got) === JSON.stringify(want), 'pace: each day is what the budgeted categories cost up to it', `run ${run}: ${got.slice(0, 5)} vs ${want.slice(0, 5)}`);
  ok(p.total === total && p.dim === dim && p.lastDay === lastDay, 'pace: the budget, the month length and the days so far', `run ${run}: ${p.total}/${total} ${p.lastDay}/${lastDay}`);
  // v2.8 (Ruling 2): the pace runs on the room left after fixed spending and what is still to go out this month.
  // These books have no bills or repeats, so nothing is fixed; in the month in progress the rows dated after
  // today are still to go out, and they take up each budget's room first (never more than its limit).
  const c100 = v => Math.round(v * 100);
  const room = mine.reduce((s, b) => {
    const whole = cats.includes(b.category) && today.slice(0, 7) <= month
      ? c100(spentToCat(b.category, 31)) - c100(spentToCat(b.category, lastDay)) : 0;
    return s + c100(b.amount) - Math.min(c100(b.amount), Math.max(0, whole));
  }, 0);
  const pace = Math.round(room * lastDay / dim) / 100, spent = lastDay ? want[want.length - 1] : 0;
  ok(p.pace === pace && p.spent === spent && p.diff === r2(pace - spent), 'pace: the even pace on the room left, to today, and how far under or over it', `run ${run}: ${p.pace}/${pace} ${p.spent}/${spent}`);
}

// ── Movers ──
for (let run = 0; run < 30; run++) {
  const txns = randomBook(400), cur = pick(CURS), month = '2026-11', today = pick(['2026-11-10', '2026-11-30', '2026-12-05']);
  const got = proMovers(txns, cur, month, today, 'SGD');
  const day = today.slice(0, 7) === month ? +today.slice(8) : 30;
  const spent = (c, mk, d, skip) => {
    const rows = txns.filter(t => t.date.slice(0, 7) === mk && t.category === c && (t.currency || 'SGD') === cur && +t.date.slice(8) <= d);
    const out = rows.filter(t => t.type === 'expense' && !t.transferGroup && !(skip && skip(t))).reduce((a, t) => a + t.amount, 0);
    const back = rows.filter(t => t.type === 'payback' && t.category !== 'Claims').reduce((a, t) => a + t.amount, 0);
    return r2(Math.max(0, out - back));
  };
  const want = [];
  CATS.forEach(c => {
    if (!txns.some(t => t.type === 'expense' && !t.transferGroup && t.category === c && (t.currency || 'SGD') === cur)) return;
    // v2.8 G5: a month in progress leaves out, on both sides, every row of at least half the category's usual
    // whole month (3 whole months before, averaged); these books have no bills or repeats to count as fixed.
    let skip = null;
    if (day < 30) {
      let m3 = month, sum = 0;
      for (let i = 0; i < 3; i++) { m3 = pfmtPrevMonth(m3); sum += Math.round(spent(c, m3, 31) * 100); }
      skip = t => sum > 0 && Math.round(t.amount * 100) * 2 >= sum / 3;
    }
    const now = spent(c, month, day, skip);
    let m = month; const past = [];
    for (let i = 0; i < 3; i++) { m = pfmtPrevMonth(m); past.push(spent(c, m, day >= 30 ? pfmtDaysInMonth(m) : Math.min(day, pfmtDaysInMonth(m)), skip)); }
    if (past.filter(v => v > 0).length < 2) return;
    const usual = r2((past[0] + past[1] + past[2]) / 3);
    if (!(usual > 0)) return;
    const pct = Math.round((now / usual - 1) * 100);
    if (pct === 0 || Math.abs(now - usual) < 1) return;
    want.push({ c, pct });
  });
  want.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct) || (a.c < b.c ? -1 : 1));
  ok(JSON.stringify(got.map(x => [x.category, x.pct])) === JSON.stringify(want.slice(0, 6).map(x => [x.c, x.pct])),
     'movers: against the 3 months before, to the same day, biggest change first', `run ${run}: ${JSON.stringify(got.map(x => [x.category, x.pct]))} vs ${JSON.stringify(want.slice(0, 6).map(x => [x.c, x.pct]))}`);
  ok(got.every(x => x.currency === cur) && got.length <= 6, 'movers: one currency, six at most');
}

// ── Next 14 days ──
{
  const today = '2026-11-25';
  const bills = [
    { id: 'phone', name: 'Phone plan', amount: 30, dueDay: 28, category: 'Bills', currency: 'SGD' },            // in 3 days
    { id: 'gym', name: 'Gym', amount: 88, dueDay: 20, category: 'Sport', currency: 'SGD' },                     // 5 days late
    { id: 'rent', name: 'Rent', amount: 1000, dueDay: 26, category: 'Rental', currency: 'SGD' },                // paid
    { id: 'ins', name: 'Insurance', amount: 128.4, dueDay: 3, category: 'Bills', currency: 'MYR' },             // 3 Dec: in 8 days
    { id: 'far', name: 'Car tax', amount: 400, dueDay: 15, category: 'Bills', currency: 'SGD' },                // 15 Dec: too far
    { id: 'off', name: 'Old', amount: 5, dueDay: 27, category: 'Bills', currency: 'SGD', isActive: false },     // paused
  ];
  const txns = [
    { id: 'p1', type: 'expense', amount: 1000, category: 'Rental', currency: 'SGD', date: '2026-11-24', account: 'A' },
    // November's insurance and car tax were paid; their December dates are what's ahead.
    { id: 'p2', type: 'expense', amount: 128.4, category: 'Bills', currency: 'MYR', date: '2026-11-03', account: 'A' },
    { id: 'p3', type: 'expense', amount: 400, category: 'Bills', currency: 'SGD', date: '2026-11-15', account: 'A' },
    { id: 'r1', type: 'expense', amount: 12, description: 'Netflix', category: 'Entertainment', currency: 'SGD', date: '2026-10-30', isRecurring: true, nextRunDate: '2026-11-30', account: 'A' },
    { id: 'r1b', type: 'expense', amount: 12, description: 'Netflix', category: 'Entertainment', currency: 'SGD', date: '2026-10-30', isRecurring: true, nextRunDate: '2026-11-30', account: 'A' },
    { id: 'r2', type: 'income', amount: 4000, description: 'Salary', category: 'Salary', currency: 'SGD', date: '2026-10-27', isRecurring: true, nextRunDate: '2026-11-27', account: 'A' },
    { id: 'r3', type: 'expense', amount: 9, description: 'Far away', category: 'Other', currency: 'SGD', date: '2026-10-01', isRecurring: true, nextRunDate: '2026-12-20', account: 'A' },
    { id: 'r4', type: 'expense', amount: 500, description: 'Savings move', category: 'Transfer', currency: 'SGD', date: '2026-10-01', isRecurring: true, nextRunDate: '2026-11-26', transferGroup: 'g', account: 'A' },
  ];
  const notes = [
    { id: 'n1', text: 'Pay Mei for concert', amount: 85, currency: 'SGD', dueDate: '2026-11-27', kind: 'expense' },
    { id: 'n2', text: 'Collect deposit', amount: 300, currency: 'SGD', dueDate: '2026-12-01', kind: 'income' },
    { id: 'n3', text: 'Done already', amount: 10, dueDate: '2026-11-26', kind: 'expense', doneAt: '2026-11-24T10:00:00Z' },
    { id: 'n4', text: 'Later', amount: 10, dueDate: '2026-12-31', kind: 'expense' },
    { id: 'n5', text: 'No date', amount: 10, kind: 'expense' },
  ];
  const up = upcomingItems(bills, txns, notes, today, 'SGD', 14);
  const names = up.map(i => i.name);
  ok(JSON.stringify(names) === JSON.stringify(['Gym', 'Pay Mei for concert', 'Salary', 'Phone plan', 'Netflix', 'Collect deposit', 'Insurance']),
     'next 14 days: late bills first, then soonest; paid, paused, done, undated and too-far items left out; a repeat listed once; transfers never', JSON.stringify(names));
  const by = n => up.find(i => i.name === n) || {};
  ok(by('Gym').days === -5 && by('Phone plan').days === 3 && by('Insurance').days === 8 && by('Insurance').date === '2026-12-03', 'next 14 days: days to each, negative when late, next month counted');
  ok(by('Salary').in && !by('Salary').out && by('Collect deposit').in && by('Netflix').out && by('Pay Mei for concert').out && by('Phone plan').out, 'next 14 days: what comes in and what goes out');
  const due = upcomingDue(up);
  ok(due.SGD === r2(88 + 85 + 30 + 12) && due.MYR === 128.4 && Object.keys(due).length === 2, 'next 14 days: what is due, per currency, counts only money going out', JSON.stringify(due));
  ok(upcomingItems([], [], [], today, 'SGD', 14).length === 0, 'next 14 days: nothing to show is an empty list');
}

// ── Insights: spending against the month before, to the same day ──
for (let run = 0; run < 40; run++) {
  const txns = randomBook(320), cur = pick(CURS), month = pick(['2026-09', '2026-10', '2026-11']);
  const today = pick(['2026-11-05', '2026-11-18', '2026-11-30', '2026-12-03']);
  const got = spendVsLastMonth(txns, cur, month, today, 'SGD');
  const whole = today.slice(0, 7) > month, day = whole ? pfmtDaysInMonth(month) : +today.slice(8);
  const prevM = pfmtPrevMonth(month), prevDay = whole ? pfmtDaysInMonth(prevM) : Math.min(day, pfmtDaysInMonth(prevM));
  // Spent to a day, category by category, worked out here.
  const spentTo = (m, d) => {
    const cats = new Set(txns.filter(t => t.type === 'expense' && !t.transferGroup && (t.currency || 'SGD') === cur && (t.date.slice(0, 7) === month || t.date.slice(0, 7) === prevM)).map(t => t.category));
    return r2([...cats].reduce((s, c) => {
      const rows = txns.filter(t => t.date.slice(0, 7) === m && t.category === c && (t.currency || 'SGD') === cur && +t.date.slice(8) <= d);
      const out = rows.filter(t => t.type === 'expense' && !t.transferGroup).reduce((a, t) => a + t.amount, 0);
      const back = rows.filter(t => t.type === 'payback' && t.category !== 'Claims').reduce((a, t) => a + t.amount, 0);
      return s + (r2(Math.max(0, out - back)));
    }, 0));
  };
  const now = spentTo(month, day), prev = spentTo(prevM, prevDay);
  const pct = prev > 0 ? Math.round((now / prev - 1) * 1000) / 10 : null;
  ok(got && got.now === now && got.prev === prev && got.pct === pct && got.day === day && got.whole === whole,
     'insights: spent so far against the month before, counted to the same day', `run ${run}: ${JSON.stringify(got)} vs now ${now} prev ${prev} pct ${pct}`);
}
ok(spendVsLastMonth([], 'SGD', '2026-12', '2026-11-29', 'SGD') === null, 'insights: a month not started has nothing to compare');

// ── Goal pace ──
{
  const G = o => Object.assign({ target: 20000, current: 13001.61, monthly: 500, date: '2027-12-31' }, o);
  const a = goalPace(G(), '2026-12-01');
  ok(a && a.kind === 'date' && a.months === 12 && a.needed === 583.2 && a.status === 'behind' && a.gap === 83.2 && a.month === '2027-12',
     'goals: S$6,998.39 to go in 12 months needs S$583.20 a month, S$83.20 more than the S$500 planned', JSON.stringify(a));
  const b = goalPace(G({ monthly: 600 }), '2026-12-01');
  ok(b.status === 'ontrack' && b.gap === 0, 'goals: planning more than is needed is on track', JSON.stringify(b));
  const c = goalPace(G({ monthly: 0 }), '2026-12-01');
  ok(c.status === '' && c.gap === 0 && c.plan === 0 && c.needed === 583.2, 'goals: with no plan it only says what is needed', JSON.stringify(c));
  const d = goalPace(G({ date: '2026-12-31' }), '2026-12-15');
  ok(d.months === 1 && d.needed === 6998.39, 'goals: due this month, the whole remainder is needed now', JSON.stringify(d));
  ok(goalPace(G({ date: '2026-10-31' }), '2026-12-01') === null, 'goals: a date already passed says nothing (the card says overdue)');
  ok(goalPace(G({ current: 20000 }), '2026-12-01') === null && goalPace(G({ current: 25000 }), '2026-12-01') === null, 'goals: a goal reached says nothing');
  const e = goalPace(G({ date: '' }), '2026-12-01');
  ok(e && e.kind === 'plan' && e.months === 14 && e.month === '2028-02', 'goals: without a date, S$500 a month reaches S$6,998.39 in 14 months, February 2028', JSON.stringify(e));
  ok(goalPace(G({ date: '', monthly: 0 }), '2026-12-01') === null, 'goals: no date and no plan says nothing');
  const f = goalPace(G({ date: '', monthly: 500, current: 19500 }), '2026-11-30');
  ok(f.months === 1 && f.month === '2026-12', 'goals: one more month from the end of November is December', JSON.stringify(f));
  for (let run = 0; run < 300; run++) {
    const target = r2(100 + rnd() * 50000), current = r2(rnd() * target * 1.2), monthly = rnd() < 0.3 ? 0 : r2(rnd() * 2000);
    const today = `2026-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`;
    const ahead = Math.floor(rnd() * 40) - 4, mi = 2026 * 12 + (+today.slice(5, 7) - 1) + ahead;
    const date = rnd() < 0.2 ? '' : `${Math.floor(mi / 12)}-${String(mi % 12 + 1).padStart(2, '0')}-15`;
    const g = { target, current, monthly, date }, p = goalPace(g, today), left = r2(target - current);
    if (!(left > 0) || (date && ahead < 0) || (!date && !monthly)) { ok(p === null, 'goals: nothing to say when reached, overdue, or with neither date nor plan', `run ${run}: ${JSON.stringify(g)} ${today} → ${JSON.stringify(p)}`); continue; }
    if (date) {
      const months = Math.max(1, ahead);
      ok(p.months === months && p.needed * months >= left - 1e-9 && (p.needed - 0.01) * months < left + 1e-9
         && p.status === (monthly ? (monthly >= p.needed ? 'ontrack' : 'behind') : '') && p.gap === (monthly && monthly < p.needed ? r2(p.needed - monthly) : 0),
         'goals: the monthly figure is the least, to the cent, that reaches the target by its month', `run ${run}: ${JSON.stringify(g)} ${today} → ${JSON.stringify(p)}`);
    } else {
      ok(p.months === Math.ceil(left / monthly) && p.months * monthly >= left - 1e-9 && (p.months - 1) * monthly < left,
         'goals: at the planned amount, the month the target is reached', `run ${run}: ${JSON.stringify(g)} ${today} → ${JSON.stringify(p)}`);
    }
  }
}

// ── Helpers ──
ok(JSON.stringify(monthsEndingAt('2026-02', 4)) === JSON.stringify(['2025-11', '2025-12', '2026-01', '2026-02']), 'months ending at a month, across a year');
ok(shortMoney(18000, 'SGD') === 'S$18k' && shortMoney(1500, 'SGD') === 'S$1.5k' && shortMoney(-2500, 'MYR') === '−RM2.5k' && shortMoney(950, 'USD') === '$950'
   && shortMoney(0, 'SGD') === 'S$0' && shortMoney(2500000, 'SGD') === 'S$2.5M', 'axis labels: short amounts with the currency sign');

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} — ${pass} checks passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
