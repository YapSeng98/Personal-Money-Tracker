#!/usr/bin/env node
/*
 * What the transaction form works out as it is filled in.
 *
 * Run:  node test/form-sums.test.js
 *       SEED=n node test/form-sums.test.js
 *
 * Loads the REAL calcAmount(), transferRate(), marketRateFor() and txnAfter()
 * out of index.html, and checks them against figures worked out here:
 *
 *   • Sums, on hand-made cases (thousands commas, a decimal comma, service and
 *     GST, half-typed sums, things that are not sums) and on random ones put
 *     through JavaScript's own arithmetic.
 *   • The rate a transfer got, and how it sits beside the market rate.
 *   • "After this", on random books: the balance and budget it promises are the
 *     ones effectiveBal() and the budget rules give once the rows really are
 *     saved, for new rows and edited ones, single rows and pairs.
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
const state = { currency: 'SGD', transactions: [], accounts: [], budgets: [], fx: {} };
const NAMES = ['fxCode', 'fxManualSets', 'fxManual', 'fxRate', 'txnBalanceEffect', 'effectiveBal', 'calcAmount', 'transferRate', 'marketRateFor', 'rateText', 'txnAfter'];
let today = '2026-12-03';
const { calcAmount, transferRate, marketRateFor, rateText, txnAfter, effectiveBal, txnBalanceEffect, pfmtBudgetSpent, pfmtBudgetLimit, pfmtAlertAt } =
  new Function('state', 'localDateStr', RULES + NAMES.map(extract).join('\n') + `; return {${NAMES.join(',')}, pfmtBudgetSpent, pfmtBudgetLimit, pfmtAlertAt};`)(state, () => today);

let seed = Number(process.env.SEED) || 20261203;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = a => a[Math.floor(rnd() * a.length)];
const r2 = v => Math.round(+(v * 100).toFixed(6)) / 100;
let pass = 0, fail = 0;
const ok = (c, name, detail) => { if (c) { pass++; return; } fail++; console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); };
console.log('\nSums in the transaction form\n');

// ── Sums ──
const is = (text, value, sum) => { const c = calcAmount(text); ok(Object.is(c.value, value) && c.sum === sum, `"${text}" is ${value}`, JSON.stringify(c)); };
is('12.50', 12.5, false); is('500', 500, false); is('1,234.50', 1234.5, false); is('1,234,567', 1234567, false); is('12,50', 12.5, false); is('.5', 0.5, false); is('7.', 7, false);
is('0.123456', 0.123456, false);                       // a plain figure is never rounded
is('12.50+8', 20.5, true); is('90/3', 30, true); is('90÷3', 30, true); is('3 × 4.20', 12.6, true); is('20−5.5', 14.5, true); is('2x6', 12, true);
is('2+3*4', 14, true); is('(2+3)*4', 20, true); is('10-2-3', 5, true); is('100/4/5', 5, true); is('-5+12', 7, true); is('1,200+50.50', 1250.5, true);
is('50+10%+9%', 59.95, true); is('100-20%', 80, true); is('100*9%', 9, true); is('80+5*10%', 80.5, true); is('(20+30)+10%', 55, true); is('9%', 0.09, true);
is('10/3', 3.33, true); is('1.005*1', 1.01, true); is('0.1+0.2', 0.3, true); is('2.675*1', 2.68, true);
is('12.50+', 12.5, false); is('12.50+8×', 20.5, true);  // half typed: what is there so far
['', ' ', '+', 'abc', '12..5', '1.2.3', '1,23,4', '1,2345', '12,345,6', '(2+3', '2+3)', '5/0', '0/0', '()', '5 5 (', '%', '2**3', '1'.repeat(201), null, undefined]
  .forEach(x => ok(Number.isNaN(calcAmount(x).value), `${JSON.stringify(x === null || x === undefined ? String(x) : x.slice(0, 20))} is not an amount`, JSON.stringify(calcAmount(x))));
for (let run = 0; run < 4000; run++) {
  const num = () => String(pick([r2(rnd() * 500), Math.floor(rnd() * 90) + 1, r2(rnd() * 9)]) || 1);
  const build = d => { const n = 1 + Math.floor(rnd() * 4); let s = d > 0 && rnd() < 0.3 ? `(${build(d - 1)})` : num(); for (let i = 0; i < n; i++) s += pick(['+', '-', '*', '/']) + (d > 0 && rnd() < 0.3 ? `(${build(d - 1)})` : num()); return s; };
  const text = build(2), v = eval(text), c = calcAmount(text.replace(/\*/g, () => pick(['*', '×', 'x'])).replace(/\//g, () => pick(['/', '÷'])).replace(/-/g, () => pick(['-', '−'])));
  if (!Number.isFinite(v) || Math.abs(v) > 1e9) continue;
  ok(Math.abs(c.value - v) < 0.00501 && c.value === r2(c.value) && c.sum, 'random sums agree with ordinary arithmetic, to the cent', `${text} = ${v}, got ${c.value}`);
}

// ── The rate a transfer got ──
let r = transferRate(500, 1591.35, 3.1733);
ok(r.estimate === 1586.65 && Math.abs(r.got - 3.1827) < 1e-9 && r.diff === 4.7 && !r.far, 'rate: S$500 that arrived as RM1,591.35 got 3.1827, RM4.70 over the market', JSON.stringify(r));
ok(rateText(r.got, 'SGD', 'MYR') === '1 SGD = 3.1827 MYR' && rateText(500 / 1591.35, 'MYR', 'SGD') === '1 SGD = 3.1827 MYR', 'rate: said the same way round in both directions');
r = transferRate(500, 1400, 3.1733);
ok(r.diff === -186.65 && !r.far, 'rate: RM1,400 is RM186.65 under the market', JSON.stringify(r));
ok(transferRate(1591.35, 500, 3.1733).far && transferRate(500, 159.13, 3.1733).far, 'rate: boxes swapped, or a slipped decimal point, are far off');
r = transferRate(500, 1591.35, null);
ok(r.estimate === null && r.diff === null && !r.far && r.got > 3.18, 'rate: with no market rate, only what was got');
ok(transferRate(NaN, NaN, 3).got === null && transferRate(500, NaN, 3).estimate === 1500, 'rate: an estimate needs only the amount sent');

state.fx = { base: 'SGD', date: '2026-12-02', fetchedOn: '2026-12-03', rates: { MYR: 3.1733, USD: 0.77634 } };
let m = marketRateFor('SGD', 'MYR', '2026-12-03');
ok(m && m.rate === 3.1733 && !m.own && m.date === '2026-12-02', 'market: the rate the Accounts total uses', JSON.stringify(m));
ok(Math.abs(marketRateFor('USD', 'MYR', '2026-12-01').rate - 3.1733 / 0.77634) < 1e-12 && Math.abs(marketRateFor('MYR', 'SGD', '2026-12-01').rate - 1 / 3.1733) < 1e-12, 'market: between any two currencies, either way round');
ok(marketRateFor('USDT', 'USD', '2026-12-03').rate === 1, 'market: USDT counts as the US dollar, as it does in the total');
ok(marketRateFor('SGD', 'MYR', '2026-11-20') === null && marketRateFor('SGD', 'MYR', '2026-12-20') === null && marketRateFor('SGD', 'MYR', '') === null, 'market: no rate for a transfer more than a week from when it was fetched');
ok(marketRateFor('SGD', 'SGD', '2026-12-03') === null && marketRateFor('SGD', 'AUD', '2026-12-03') === null, 'market: none for one currency, or one with no rate');
state.fx.manual = { MYR: 3.2 };
ok(marketRateFor('SGD', 'MYR', '2026-12-03').rate === 3.2 && marketRateFor('SGD', 'MYR', '2026-12-03').own, 'market: a rate you set is used, and called yours');

// ── After this ──
const CATS = ['Food & Drink', 'Transport', 'Claims'], ACC = [['Bank', 'SGD'], ['Card', 'SGD'], ['May', 'MYR'], ['Fund', 'SGD']];
for (let run = 0; run < 1500; run++) {
  state.accounts = ACC.map(([name, currency], i) => ({ id: i + 1, name, currency, balance: r2(rnd() * 5000 - 500) }));
  state.budgets = CATS.flatMap(category => ['SGD', 'MYR'].filter(() => rnd() < 0.8).map(currency => ({ category, currency, amount: r2(50 + rnd() * 900), alertAmount: rnd() < 0.5 ? r2(rnd() * 400) : 0, rollover: rnd() < 0.3 })));
  let id = 1;
  const date = () => `2026-${pick(['11', '12'])}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`;
  const plain = () => { const [account, currency] = pick(ACC); return { id: id++, type: pick(['expense', 'expense', 'income', 'payback', 'asset']), amount: r2(1 + rnd() * 400), account, currency, category: pick(CATS), date: date() }; };
  const pair = () => { const [a, b] = rnd() < 0.5 ? [ACC[0], ACC[2]] : [ACC[1], ACC[0]], g = 'g' + id, d = date(), amt = r2(1 + rnd() * 400);
    return [{ id: id++, type: 'expense', amount: amt, account: a[0], currency: a[1], category: 'Transfer', date: d, transferGroup: g }, { id: id++, type: 'income', amount: a[1] === b[1] ? amt : r2(amt * 3.1), account: b[0], currency: b[1], category: 'Transfer', date: d, transferGroup: g }]; };
  state.transactions = Array.from({ length: 25 }, plain).concat(pair(), pair());
  const kind = pick(['single', 'transfer', 'asset']), editing = rnd() < 0.5;
  const pool = state.transactions.filter(t => kind === 'single' ? !t.transferGroup : kind === 'transfer' && t.transferGroup && t.type === 'expense');
  const old = editing && pool.length ? pick(pool) : null;
  const [account, currency] = kind === 'transfer' ? pick([ACC[0], ACC[2]]) : kind === 'asset' ? ACC[3] : pick(ACC);
  const [to, toCur] = account === 'Bank' ? ACC[2] : ACC[0], amt = r2(1 + rnd() * 600);
  const d = { type: kind === 'single' ? pick(['expense', 'income', 'payback']) : kind, amt, recv: r2(amt * 3.2), cat: pick(CATS), account, currency, to, toCur, fund: kind === 'asset' && rnd() < 0.7 ? 'Bank' : '', date: date(), editId: old ? old.id : '' };
  // B-40: the balance as Accounts shows it, today, or on the row's own date when
  // that is later; rows after that date are scheduled and not counted yet.
  const asOf = d.date > today ? d.date : today;
  const balAsOf = a => r2(state.transactions.filter(t => t.account === a.name && t.currency === a.currency && !(t.date > asOf)).reduce((s, t) => s + txnBalanceEffect(t), +a.balance || 0));
  const got = txnAfter(d), before = Object.fromEntries(state.accounts.map(a => [a.name, balAsOf(a)]));
  ok(got.asOf === (asOf > today ? asOf : ''), 'after: a row dated after today says the date its balances are for', `${got.asOf} vs ${asOf}`);
  // Really save it, as saveTransaction() would.
  const gone = old ? (old.transferGroup ? t => t.transferGroup === old.transferGroup : t => t === old) : () => false;
  const base = { category: d.cat, date: d.date };
  state.transactions = state.transactions.filter(t => !gone(t)).concat(
    d.type === 'transfer' ? [{ ...base, type: 'expense', amount: amt, account, currency, transferGroup: 'n' }, { ...base, type: 'income', amount: d.recv, account: to, currency: toCur, transferGroup: 'n' }]
      : d.type === 'asset' && d.fund ? [{ ...base, type: 'expense', amount: amt, account: d.fund, currency, transferGroup: 'n' }, { ...base, type: 'asset', amount: amt, account, currency, transferGroup: 'n' }]
        : [{ ...base, type: d.type, amount: amt, account, currency }]);
  const changed = state.accounts.map(a => ({ name: a.name, before: before[a.name], after: balAsOf(a) })).filter(a => a.before !== a.after);
  const key = list => JSON.stringify(list.map(a => [a.name, a.before, a.after]).sort());
  ok(key(got.accounts) === key(changed), 'after: every account that changes, and only those, with the balance it really ends on', `run ${run} ${JSON.stringify(d)}: ${key(got.accounts)} vs ${key(changed)}`);
  const b = (d.type === 'expense' || d.type === 'payback') && state.budgets.find(x => x.category === d.cat && x.currency === currency);
  if (!b) { ok(got.budget === null, 'after: no budget line without a budget for that category and currency', JSON.stringify(got.budget)); continue; }
  const mk = d.date.slice(0, 7), spent = pfmtBudgetSpent(state.transactions, b.category, b.currency, mk, 'SGD'), limit = pfmtBudgetLimit(b, state.transactions, mk, 'SGD');
  ok(got.budget && got.budget.left === r2(limit - spent) && got.budget.limit === limit && got.budget.level === (spent > limit ? 'over' : spent >= pfmtAlertAt(b, limit) ? 'near' : ''),   // B-07: the default alert is 80% of the limit, rollover included
     'after: what is left of the budget is what its card will say', `run ${run}: ${JSON.stringify(got.budget)} vs ${r2(limit - spent)} of ${limit}`);
}

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} — ${pass} checks passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
