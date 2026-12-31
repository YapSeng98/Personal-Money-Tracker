// GENERATED — do not edit by hand.
//
// The block below is copied verbatim out of index.html by
// tools/sync-shared-rules.js. index.html is where money maths is edited; this
// file exists so both Edge Functions (pfmt-notify and pfmt-telegram) can reach
// the same rules, and so the copies can be compared character for character in
// the tests.
//
// It stays a .js file on purpose: the shared block carries no type annotations
// (it has to parse in a browser too), and Deno does not type-check plain .js,
// so index.ts keeps its own type checking.

/* ═══════════════ PFMT SHARED MONEY RULES — v1 — BEGIN ═══════════════ */

// Work money you front and later get back. The expense counts in the month you
// paid it — you really were out of pocket then — but the reimbursement is a
// pure in-and-out: it credits the account it lands in and touches nothing else,
// because the spending it settles was already counted in its own month.
// Netting it again where it lands would make an unrelated month look cheaper.
const PFMT_CLAIMS_CATEGORY = 'Claims';

// A transfer or asset purchase moves money without spending or earning it, so
// its two legs are excluded from every income/expense figure.
function pfmtIsFlow(t) { return !t.transferGroup; }

// Update balance records the difference between what an account holds and what
// the app had as one row. On an investment or crypto account that difference
// is the market's doing (Gain/Loss); on any other account it is a balance
// correction. Neither was earned or spent: each moves Net and the balances on
// a line of its own, never income, spending, the savings rate or a budget.
// A correction written before the category existed was filed under Other; it
// is recognised from exactly what Update balance wrote, so no stored row has
// to change (a row the owner has edited since no longer matches).
const PFMT_MARKET_CATEGORY = 'Gain/Loss';
const PFMT_CORRECTION_CATEGORY = 'Balance correction';
function pfmtAdjustKind(t) {
  if (t.transferGroup) return null;
  if (t.category === PFMT_MARKET_CATEGORY) return 'market';
  if (t.category === PFMT_CORRECTION_CATEGORY) return 'correction';
  if (t.category === 'Other' && String(t.description || '').trim() === 'Balance correction' &&
      String(t.notes || '').indexOf('Balance updated to ') === 0) return 'correction';
  return null;
}
// Earning or spending: not a transfer leg, and not a balance adjustment.
function pfmtIsEarnOrSpend(t) { return pfmtIsFlow(t) && !pfmtAdjustKind(t); }

// What a category is called on screen; the stored name never changes. Money
// spent under Investment is a cost of investing (platform fees, courses,
// tools): money moved into your own investment account is a transfer. So an
// expense or payback in Investment reads "Investment costs"; income
// (dividends), asset rows and both legs of an asset purchase keep
// "Investment". Budgets and bills are spending, so pass type 'expense'.
function pfmtCategoryLabel(category, type, transferGroup) {
  return category === 'Investment' && (type === 'expense' || type === 'payback') && !transferGroup
    ? 'Investment costs' : category;
}

// THE definition of whether a payback comes off what a month cost you, used by
// every spending figure in the app — the dashboard tile, the trend chart, both
// category breakdowns, the budgets, and now the alerts. It lives in one place
// because it did not: the Claims rule was added to four of those five and the
// Analytics trend kept its own copy, so the same month read S$1,886.70 on the
// dashboard and S$1,758.50 on the chart below it.
function pfmtPaybackOffsets(t) {
  return t.type === 'payback' && t.category !== PFMT_CLAIMS_CATEGORY;
}
// What a category cost in a month once its paybacks come off, and what was paid
// back beyond that (B-39). A payback lowers its category's spending but never
// below zero: S$91 back on S$90 of Food means Food cost nothing this month, and
// the extra S$1 is money back, a refund in net. Every place that nets paybacks
// against spending goes through this, so they cannot disagree.
function pfmtNetSpent(spent, back) {
  const s = Number(spent) || 0, b = Number(back) || 0;
  return { spent: Math.round(Math.max(0, s - b) * 100) / 100, refund: Math.round(Math.max(0, b - s) * 100) / 100 };
}

// 'YYYY-MM' arithmetic done on the string, never through a Date — a Date built
// from a month key is midnight UTC, which is the previous day in Singapore and
// silently moved month boundaries.
function pfmtPrevMonth(ym) {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
  return py + '-' + String(pm).padStart(2, '0');
}
// The month (YYYY-MM) a budget or bill was set up, from its createdAt, or ''
// when that isn't known: a row from before created_at was loaded, or one made
// on this device that hasn't come back from the server yet. '' always means
// "as before" (B-10, B-11). A plain date is taken as already local: a server
// whose clock is UTC passes created_at as its own local date (pfmt-notify sends
// the Singapore date, so 01:30 on 1 Dec there is 1 Dec, not 30 Nov). A full
// timestamp (the app keeps the server's own, for the backup file) is read on
// this runtime's clock, which in the app is the phone's, as its "today" is.
function pfmtSetUpMonth(x) {
  const s = x && x.createdAt ? String(x.createdAt) : '';
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.slice(0, 7);
  const d = new Date(s);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
function pfmtDaysInMonth(ym) {
  return new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
}

// What a category cost in one month, in one currency. The single figure behind
// every budget bar, the dashboard tile and the alerts.
function pfmtBudgetSpent(txns, category, currency, month, fallbackCur) {
  return pfmtCategorySpentTo(txns, category, currency, month, 31, fallbackCur);
}
// The same figure counted only up to a day of the month (that day included),
// so a month in progress can be set beside the same days of earlier months.
// `skip` (optional) leaves some spending rows out: the v2.8 guards (G5) take
// fixed rows and one-payment rows out of a same-day comparison. Paybacks stay.
function pfmtCategorySpentTo(txns, category, currency, month, lastDay, fallbackCur, skip) {
  const cur  = currency || fallbackCur;
  const mine = txns.filter(function (t) {
    return t.date.slice(0, 7) === month && t.category === category &&
           (t.currency || fallbackCur) === cur && Number(t.date.slice(8, 10)) <= lastDay &&
           !(skip && t.type === 'expense' && skip(t));
  });
  const spent = mine.filter(function (t) { return t.type === 'expense' && pfmtIsEarnOrSpend(t); })
                    .reduce(function (s, t) { return s + t.amount; }, 0);
  // Money paid back to you for this category was never really your cost — so a
  // friend settling their share of this month's dinner correctly lowers what
  // the budget counts. Claims reimbursements are neutral (see
  // PFMT_CLAIMS_CATEGORY), so they never reduce a budget.
  const back = mine.filter(pfmtPaybackOffsets)
                   .reduce(function (s, t) { return s + t.amount; }, 0);
  // Never below zero: anything paid back beyond the spending is a refund in
  // net, not negative spending (pfmtNetSpent).
  return pfmtNetSpent(spent, back).spent;
}

// Categories running well above their usual: a month's spending (to `lastDay`)
// against the average of the three months before it, each counted to the same
// day, so a month in progress is never set beside whole ones. A finished month
// is compared with whole months. A category needs spending in at least two of
// those three months to have a "usual" at all, so a once-a-year trip is never
// flagged. Flagged only when both 20% and 20 (in its own currency) above.
const PFMT_TREND_MIN_PCT = 20;
const PFMT_TREND_MIN_AMT = 20;
// The total line (all spending in a currency) speaks only from 50 (G4).
const PFMT_TOTAL_MIN_AMT = 50;

// "Fixed" is stored evidence only (Finance Manager, Ruling 2, 30 Dec 2026): a
// spending row is fixed when it ticks a bill (pfmtMatchBills, or the bill link
// a row carries, billId) or a repeat made it (recurringSource, or the repeat's
// own isRecurring row). Nothing is guessed from the category or the amount, and
// nothing is stored: bill matching is recomputed, as everywhere. Returns the
// fixed rows' ids for one month.
function pfmtFixedRowIds(bills, txns, month, fallbackCur) {
  const ids = Object.create(null);
  const matched = pfmtMatchBills(bills || [], txns, month, fallbackCur);
  Object.keys(matched).forEach(function (k) { if (matched[k]) ids[matched[k].id] = true; });
  txns.forEach(function (t) {
    if (t.date.slice(0, 7) !== month || t.type !== 'expense' || !pfmtIsEarnOrSpend(t)) return;
    if (t.recurringSource || t.isRecurring || t.billId) ids[t.id] = true;
  });
  return ids;
}
// One category's spending to a day, split into its fixed part and its everyday
// part (K3): fixed = min(spent, the fixed rows), everyday = the rest, so a
// payback comes off everyday first and fixed + everyday = spent to the cent.
function pfmtFixedSplit(txns, category, currency, month, lastDay, fallbackCur, fixedIds) {
  const cur = currency || fallbackCur;
  const spent = Math.round(pfmtCategorySpentTo(txns, category, cur, month, lastDay, fallbackCur) * 100);
  let rows = 0;
  txns.forEach(function (t) {
    if (fixedIds[t.id] && t.date.slice(0, 7) === month && t.category === category &&
        (t.currency || fallbackCur) === cur && Number(t.date.slice(8, 10)) <= lastDay) rows += Math.round(t.amount * 100);
  });
  const fixed = Math.min(spent, rows);
  return { spent: spent / 100, fixed: fixed / 100, everyday: (spent - fixed) / 100 };
}
// G5 for a month in progress (Ruling 1 point 1 and A-M5): a same-day comparison
// leaves out, on both sides, the fixed rows and every row of at least half the
// category's usual whole month (the average of the 3 whole months before), so
// rent paid on the 1st this month and the 3rd last month is never "running
// high". A category with no usual keeps its rows: they are real new spending.
// `rowsOf` (optional): a month's rows (pfmtMonthRows), so each sum reads one
// month's rows instead of the whole book (cr-1 SHOULD 4); the figures are the same.
function pfmtG5Skip(txns, category, cur, month, fallbackCur, fixedBy, rowsOf) {
  const of = rowsOf || function () { return txns; };
  let m = month, sum = 0;
  for (let i = 0; i < 3; i++) { m = pfmtPrevMonth(m); sum += Math.round(pfmtCategorySpentTo(of(m, category), category, cur, m, 31, fallbackCur) * 100); }
  const usual = sum / 3;
  return function (t) {
    const ids = fixedBy[t.date.slice(0, 7)];
    return !!(ids && ids[t.id]) || (usual > 0 && Math.round(t.amount * 100) * 2 >= usual);
  };
}
// A month and the 3 before it, each with its own rows in book order, read in
// one pass over the book (cr-1 SHOULD 4: every per-category sum then reads only
// its month's and category's rows, not the whole book; every figure is the
// same, since each sum keeps only those rows anyway). rowsOf(m) gives a
// month's rows, rowsOf(m, category) that category's rows in it.
function pfmtMonthRows(txns, month) {
  const by = Object.create(null), byCat = Object.create(null);
  let m = month;
  for (let i = 0; i < 4; i++) { by[m] = []; byCat[m] = Object.create(null); m = pfmtPrevMonth(m); }
  txns.forEach(function (t) {
    const mk = t.date.slice(0, 7), list = by[mk];
    if (!list) return;
    list.push(t);
    (byCat[mk][t.category] = byCat[mk][t.category] || []).push(t);
  });
  return function (mk, category) {
    if (category === undefined) return by[mk] || [];
    return (byCat[mk] && byCat[mk][category]) || [];
  };
}
function pfmtFixedByMonth(bills, txns, month, fallbackCur, rowsOf) {
  const of = rowsOf || pfmtMonthRows(txns, month);
  const by = Object.create(null);
  let m = month;
  for (let i = 0; i < 4; i++) { by[m] = pfmtFixedRowIds(bills, of(m), m, fallbackCur); m = pfmtPrevMonth(m); }
  return by;
}
// `bills` (optional) lets the fixed rows be found; without it only repeats are fixed.
// `fixedBy` (optional): pfmtFixedByMonth for this month, worked out once by the
// caller and shared with pfmtTotalVsUsual (cr-1 SHOULD 4).
function pfmtSpendTrends(txns, month, lastDay, fallbackCur, bills, fixedBy) {
  const whole = lastDay >= pfmtDaysInMonth(month);
  const keys = {};
  txns.forEach(function (t) {
    if (t.type === 'expense' && pfmtIsEarnOrSpend(t)) keys[(t.currency || fallbackCur) + '|' + t.category] = true;
  });
  const of = pfmtMonthRows(txns, month);
  const fixed = whole ? null : (fixedBy || pfmtFixedByMonth(bills, txns, month, fallbackCur, of));
  const out = [];
  Object.keys(keys).forEach(function (k) {
    const cur = k.slice(0, k.indexOf('|')), cat = k.slice(k.indexOf('|') + 1);
    // Whole months compare whole with whole; a month in progress leaves out what G5 names.
    const skip = whole ? null : pfmtG5Skip(txns, cat, cur, month, fallbackCur, fixed, of);
    const now = pfmtCategorySpentTo(of(month, cat), cat, cur, month, lastDay, fallbackCur, skip);
    const past = [];
    let m = month;
    for (let i = 0; i < 3; i++) {
      m = pfmtPrevMonth(m);
      const dim = pfmtDaysInMonth(m);
      past.push(pfmtCategorySpentTo(of(m, cat), cat, cur, m, whole ? dim : Math.min(lastDay, dim), fallbackCur, skip));
    }
    if (past.filter(function (v) { return v > 0; }).length < 2) return;
    const usual = Math.round((past[0] + past[1] + past[2]) / 3 * 100) / 100;
    if (!(usual > 0)) return;
    const pct = Math.round((now / usual - 1) * 100);
    out.push({ category: cat, currency: cur, now: now, usual: usual, pct: pct, past: past,
               high: pct >= PFMT_TREND_MIN_PCT && now - usual >= PFMT_TREND_MIN_AMT });
  });
  return out.sort(function (a, b) { return b.pct - a.pct || (a.category < b.category ? -1 : 1); });
}

// The total line: one currency's spending to a day against its usual by that
// day (the average of the 3 months before, each to the same day; whole months
// against whole). G3: a usual needs spending in at least 2 of those months.
// G4: news only at 20% and 50 or more. G5 as the category lines, on both sides.
// `now` is the full Spent to that day (the line always states it); `cmp` is
// what was compared. The insight and the Wall both read this one function.
function pfmtTotalVsUsual(txns, month, lastDay, cur, fallbackCur, bills, fixedBy) {
  const whole = lastDay >= pfmtDaysInMonth(month);
  const months = [month];
  for (let i = 0; i < 3; i++) months.push(pfmtPrevMonth(months[i]));
  const of = pfmtMonthRows(txns, month);
  const cats = Object.create(null);
  months.forEach(function (mk) {
    of(mk).forEach(function (t) {
      if (t.type === 'expense' && pfmtIsEarnOrSpend(t) && (t.currency || fallbackCur) === cur) cats[t.category] = true;
    });
  });
  const fixed = whole ? null : (fixedBy || pfmtFixedByMonth(bills, txns, month, fallbackCur, of));
  const dayOf = function (mk) { const d = pfmtDaysInMonth(mk); return whole ? d : Math.min(lastDay, d); };
  let full = 0, cmp = 0;
  const past = [0, 0, 0];
  Object.keys(cats).forEach(function (cat) {
    const skip = whole ? null : pfmtG5Skip(txns, cat, cur, month, fallbackCur, fixed, of);
    full += Math.round(pfmtCategorySpentTo(of(month, cat), cat, cur, month, dayOf(month), fallbackCur) * 100);
    cmp += Math.round(pfmtCategorySpentTo(of(month, cat), cat, cur, month, dayOf(month), fallbackCur, skip) * 100);
    for (let i = 1; i <= 3; i++) past[i - 1] += Math.round(pfmtCategorySpentTo(of(months[i], cat), cat, cur, months[i], dayOf(months[i]), fallbackCur, skip) * 100);
  });
  const real = past.filter(function (v) { return v > 0; }).length >= 2;
  const usual = Math.round((past[0] + past[1] + past[2]) / 3);
  const pct = real && usual > 0 ? Math.round((cmp / usual - 1) * 100) : null;
  const speak = pct !== null && Math.abs(pct) >= PFMT_TREND_MIN_PCT && Math.abs(cmp - usual) >= PFMT_TOTAL_MIN_AMT * 100;
  return { cur: cur, month: month, day: dayOf(month), whole: whole, now: full / 100, cmp: cmp / 100,
           usual: usual / 100, past: past.map(function (v) { return v / 100; }), pct: pct, speak: speak };
}

// Last month's unspent room, for budgets with rollover switched on. Capped at
// the budget itself so a payback-heavy month can't raise this month's limit
// above what was set.
function pfmtBudgetRollover(b, txns, month, fallbackCur) {
  if (!b.rollover) return 0;
  // Nothing rolls over from a month before the budget existed (B-10): a
  // Groceries budget made on 1 Dec had no November to leave unused.
  const made = pfmtSetUpMonth(b);
  if (made && pfmtPrevMonth(month) < made) return 0;
  const prev   = pfmtBudgetSpent(txns, b.category, b.currency, pfmtPrevMonth(month), fallbackCur);
  const unused = Math.round((b.amount - prev) * 100) / 100;
  return Math.min(b.amount, Math.max(0, unused));
}
function pfmtBudgetLimit(b, txns, month, fallbackCur) {
  return Math.round((b.amount + pfmtBudgetRollover(b, txns, month, fallbackCur)) * 100) / 100;
}

// The amount at which a budget starts warning — an amount of money in the
// budget's own currency, typed by the user: "tell me when I've spent 380 of my
// 400." Not a percentage of anything.
//
// It used to be a percentage, and that was wrong about how people actually
// think: nobody decides to be warned at 79%, they decide to be warned at $380.
// Falls back to 80% of the limit only when nothing has been set at all. The
// limit is the one the bar is judged against, rollover included, so pass it in
// (pfmtBudgetLimit); without it, 80% of the budget amount, as it always was.
// A typed amount is used as typed.
function pfmtAlertAt(b, limit) {
  const at = Number(b.alertAmount);
  if (at > 0) return at;
  const base = Number(limit) > 0 ? Number(limit) : b.amount;
  return Math.round(base * 0.8 * 100) / 100;
}

// Which budgets have earned a warning this month. Judged against the same
// effective limit the card draws, rollover included, so an alert can never
// contradict the bar the user is looking at.
function pfmtBudgetAlerts(budgets, txns, month, fallbackCur) {
  const out = [];
  budgets.forEach(function (b) {
    const limit = pfmtBudgetLimit(b, txns, month, fallbackCur);
    if (!(limit > 0)) return;
    const spent = pfmtBudgetSpent(txns, b.category, b.currency, month, fallbackCur);
    const pct   = (spent / limit) * 100;
    const at    = pfmtAlertAt(b, limit);
    // 'over' and 'near' are separate levels, not one escalating message, so
    // crossing the threshold notifies once and going over notifies once more —
    // rather than a message per expense for the rest of the month.
    if (spent > limit)    out.push({ budget: b, spent: spent, limit: limit, pct: pct, at: at, level: 'over' });
    else if (spent >= at) out.push({ budget: b, spent: spent, limit: limit, pct: pct, at: at, level: 'near' });
  });
  return out;
}

// The day a bill falls due in a given month, clamped to months that are too
// short for it — a 31st-of-the-month bill is due on the 30th in September.
function pfmtBillDueDate(bill, month) {
  const day = Math.min(Math.max(Number(bill.dueDay) || 1, 1), pfmtDaysInMonth(month));
  return month + '-' + String(day).padStart(2, '0');
}

// Which transaction, if any, paid each bill this month.
//
// The bill is an expectation the user typed once; the transaction is what
// actually left the account. Nothing is stored — matching is recomputed on
// every render, the same way budgets and savings rate are — so there is no
// "paid" flag that can fall out of step with the ledger.
//
// One transaction can only settle one bill, and it goes to the bill it names.
// Pairing runs in three rounds: (1) the description is the bill's name,
// (2) one contains the other, (3) any payment that qualifies. Names compare
// trimmed, in any case, after NFKC (full-width letters and spaces) and with
// runs of spaces as one. In each round the bills with the fewest unclaimed
// candidates in that round go first, so a bill whose only possible payment is
// a single row is never robbed of it by a looser bill that had other options;
// then the fewest unclaimed candidates of any name (two "Phone plan" bills:
// the one that can use only the named payment takes it, the other can still
// take an unnamed one); then a fixed bill before one that varies; then by id.
// Each bill takes the unclaimed candidate closest to its amount, to the cent,
// then the earliest, then the lowest id.
// Without the rounds, paying "Phone plan" S$40 could tick a varying
// "Electricity" bill instead, depending only on which bill's id sorted first.
function pfmtMatchBills(bills, txns, month, fallbackCur) {
  const pool = txns.filter(function (t) {
    // A row the app added on a schedule can't prove you paid anything, and
    // nor can a market loss or a balance correction (pfmtAdjustKind).
    return t.type === 'expense' && pfmtIsEarnOrSpend(t) && !t.recurringSource && t.date.slice(0, 7) === month;
  });
  const ranked = bills.filter(function (b) { return b.isActive !== false; }).map(function (b) {
    const cur = b.currency || fallbackCur;
    // A fixed bill has to match its amount, within rounding and small fee
    // drift. A bill marked as varying (utilities, phone) matches on category
    // and account alone, because its amount is never the same twice.
    const tol = b.amountVaries ? Infinity : Math.max(1, Math.abs(b.amount) * 0.02);
    return { bill: b, cands: pool.filter(function (t) {
      return (t.currency || fallbackCur) === cur && t.category === b.category &&
             (!b.account || t.account === b.account) &&
             Math.abs(t.amount - b.amount) <= tol;
    }) };
  });
  // 2: the description is the bill's name; 1: one contains the other; 0: neither.
  const norm = function (s) { return String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim(); };
  const named = function (b, t) {
    const n = norm(b.name), d = norm(t.description);
    if (!n || !d) return 0;
    return n === d ? 2 : (n.indexOf(d) >= 0 || d.indexOf(n) >= 0) ? 1 : 0;
  };
  // Distance in whole cents, so float noise can't decide a tie (S$40.30 is as far from 40.40 as from 40.20).
  const cents = function (t, b) { return Math.round(Math.abs(t.amount - b.amount) * 100); };
  const claimed = {}, out = {};
  ranked.forEach(function (r) { out[r.bill.id] = null; });
  [2, 1, 0].forEach(function (min) {
    const open = ranked.filter(function (r) { return !out[r.bill.id]; }).map(function (r) {
      const free = r.cands.filter(function (t) { return !claimed[t.id]; });
      return { r: r, all: free.length, cands: free.filter(function (t) { return named(r.bill, t) >= min; }) };
    });
    open.sort(function (a, b) {
      const x = String(a.r.bill.id), y = String(b.r.bill.id);
      return a.cands.length - b.cands.length || a.all - b.all ||
             (!!a.r.bill.amountVaries - !!b.r.bill.amountVaries) || (x < y ? -1 : x > y ? 1 : 0);
    });
    open.forEach(function (o) {
      let best = null;
      o.cands.forEach(function (t) {
        if (claimed[t.id]) return;
        const d = cents(t, o.r.bill), bd = best ? cents(best, o.r.bill) : Infinity;
        if (!best || d < bd || (d === bd && (t.date < best.date || (t.date === best.date && String(t.id) < String(best.id))))) best = t;
      });
      if (best) { claimed[best.id] = true; out[o.r.bill.id] = best; }
    });
  });
  return out;
}

// 'paid' | 'overdue' | 'due' | 'upcoming' | 'missed' | 'notyet'.
// A month that has already ended and never got a matching transaction reads as
// 'missed' when you page back to it, except in the first 7 days of the next
// month (PFMT_LATE_WINDOW_DAYS), when last month's unpaid bill is still
// 'overdue' (Ruling 3, 30 Dec 2026): a bill due on its month's last day can
// only be late in the next month, and it gets that one week to be paid. Nothing
// else about a bill is carried forward. A month before the bill was
// set up, with no payment for it, is 'notyet' (B-11): a phone bill added in
// December was never missed in June. A matching payment still wins: created_at
// can be later than the real start (an import or a restore), and the book is
// the evidence.
const PFMT_LATE_WINDOW_DAYS = 7;
function pfmtLateWindow(month, today) {
  return month === pfmtPrevMonth(today.slice(0, 7)) && Number(today.slice(8, 10)) <= PFMT_LATE_WINDOW_DAYS;
}
function pfmtBillStatus(bill, matched, month, today) {
  if (matched) return 'paid';
  const made = pfmtSetUpMonth(bill);
  if (made && month < made) return 'notyet';
  const thisMonth = today.slice(0, 7);
  if (month < thisMonth) return pfmtLateWindow(month, today) ? 'overdue' : 'missed';
  if (month > thisMonth) return 'upcoming';
  return pfmtBillDueDate(bill, month) < today ? 'overdue' : 'due';
}

// Days from today until a bill is due — negative once it is late.
function pfmtDaysUntil(dateStr, today) {
  return Math.round((Date.parse(dateStr + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
}

// Unpaid bills close enough to due to be worth a message, soonest first.
// Anything already late is included, however late it is.
// Last month's late bill, in days 1–7 (Ruling 3), clears once the book has a
// matching payment for it (Finance Manager, ruling 2 on cr-1 SHOULD 1). Which
// bill that payment ticks does not change. A payment matches when all five hold:
//   1. the bill's currency and category, and its account if it has one;
//   2. a real spending row: not a transfer leg, market move or correction, and
//      not added by a repeat;
//   3. a fixed bill: the matcher's own amount tolerance, max(1, 2%); a bill whose
//      amount varies: a name match (the description is the bill's name, or one
//      contains the other);
//   4. dated the 1st–7th of this month, and nearer last month's due date than
//      this month's, in whole days (a tie is this month's);
//   5. it ticks no other bill this month.
function pfmtLatePaid(bill, txns, month, today, fallbackCur, matchedNow) {
  const thisMonth = today.slice(0, 7), cur = bill.currency || fallbackCur;
  const dueLast = pfmtBillDueDate(bill, month), dueThis = pfmtBillDueDate(bill, thisMonth);
  const norm = function (x) { return String(x || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim(); };
  const ticksOther = function (t) {
    return Object.keys(matchedNow).some(function (id) { return id !== String(bill.id) && matchedNow[id] && matchedNow[id].id === t.id; });
  };
  return txns.some(function (t) {
    if (t.type !== 'expense' || !pfmtIsEarnOrSpend(t) || t.recurringSource) return false;
    if ((t.currency || fallbackCur) !== cur || t.category !== bill.category || (bill.account && t.account !== bill.account)) return false;
    if (t.date.slice(0, 7) !== thisMonth || Number(t.date.slice(8, 10)) > PFMT_LATE_WINDOW_DAYS) return false;
    if (bill.amountVaries) {
      const n = norm(bill.name), d = norm(t.description);
      if (!n || !d || !(n === d || n.indexOf(d) >= 0 || d.indexOf(n) >= 0)) return false;
    } else if (!(Math.abs(t.amount - bill.amount) <= Math.max(1, Math.abs(bill.amount) * 0.02))) return false;
    if (!(Math.abs(pfmtDaysUntil(t.date, dueLast)) < Math.abs(pfmtDaysUntil(dueThis, t.date)))) return false;
    return !ticksOther(t);
  });
}
function pfmtBillsToRemind(bills, txns, month, today, leadDays, fallbackCur) {
  const matched = pfmtMatchBills(bills, txns, month, fallbackCur);
  const late = pfmtLateWindow(month, today);
  const matchedNow = late ? pfmtMatchBills(bills, txns, today.slice(0, 7), fallbackCur) : null;
  const out = [];
  bills.filter(function (b) { return b.isActive !== false; }).forEach(function (b) {
    if (matched[b.id]) return;
    // A bill set up after this month was never due in it (B-11, Ruling 3).
    const made = pfmtSetUpMonth(b);
    if (made && month < made) return;
    if (late && pfmtLatePaid(b, txns, month, today, fallbackCur, matchedNow)) return;
    const due  = pfmtBillDueDate(b, month);
    const days = pfmtDaysUntil(due, today);
    if (days <= leadDays) out.push({ bill: b, due: due, days: days });
  });
  return out.sort(function (a, b) { return a.days - b.days; });
}

/* ═══════════════ PFMT SHARED MONEY RULES — v1 — END ═══════════════ */

export {
  PFMT_CLAIMS_CATEGORY,
  pfmtIsFlow,
  PFMT_MARKET_CATEGORY,
  PFMT_CORRECTION_CATEGORY,
  pfmtAdjustKind,
  pfmtIsEarnOrSpend,
  pfmtCategoryLabel,
  pfmtPaybackOffsets,
  pfmtNetSpent,
  pfmtPrevMonth,
  pfmtSetUpMonth,
  pfmtDaysInMonth,
  pfmtBudgetSpent,
  pfmtCategorySpentTo,
  pfmtSpendTrends,
  PFMT_TREND_MIN_PCT,
  PFMT_TREND_MIN_AMT,
  pfmtBudgetRollover,
  pfmtBudgetLimit,
  pfmtAlertAt,
  pfmtBudgetAlerts,
  pfmtBillDueDate,
  pfmtMatchBills,
  pfmtBillStatus,
  pfmtDaysUntil,
  pfmtBillsToRemind,
  PFMT_TOTAL_MIN_AMT,
  pfmtFixedRowIds,
  pfmtFixedSplit,
  pfmtTotalVsUsual,
  PFMT_LATE_WINDOW_DAYS,
  pfmtLateWindow
};
