// PFMT — quick add, shared by pfmt-telegram and pfmt-watch-add (design:
// .claude/team/review/watch-add/design.md §5). Plain JavaScript with no Deno
// or network, so the tests run it under Node exactly as the functions run it.
//
// One reading for both functions, so a message logs the same row from
// Telegram and from an Apple Watch or iPhone Shortcut:
//   quickAddText(raw)        spoken-text clean-up and 中文 amounts (§5.2)
//   readQuickAdd(raw)        clean-up + parseQuickAdd, or why nothing is logged
//   loadQuickAddBook(get, …) the three reads pfmt-telegram makes, by user_id
//   decideQuickAdd({…})      the row to log, or a refusal code (pure)
//   usualAmount / farAbove   "far above your usual" (§6.2; the watch asks)
// Each function keeps its own wording: Telegram's HTML replies, the watch's
// cards (pfmt-watch-add/cards.js).
//
// The parser below (parseQuickAdd … findOwed) moved here unchanged from
// pfmt-telegram/parse.js, which re-exports it, so the Telegram suite runs as
// before. owedItems is still a copy of index.html's: test/pfmt-telegram.test.mjs
// compares them on random books.

import { PFMT_MARKET_CATEGORY, PFMT_CORRECTION_CATEGORY } from './shared-money-rules.js';

// ── Two owner answers still pending (design.md §14). Built as recommended;
// flip a switch here and both functions follow. ─────────────────────────────
// Q1 "grab 12.40 transport": a word after the amount that is one of your
//    category names sets the category, unless it names an account. true = yes
//    (recommended). false = it is only ever an account hint (as before 2.9).
export const CATEGORY_WORD_AFTER_AMOUNT = true;
// Q2 a bare amount ("5.80"): true = log it as Expense · Other (recommended,
//    as Telegram always has). false = log nothing and ask what it was for
//    (refusal code bare_amount; money in such as "+3000" still logs).
export const BARE_AMOUNT_LOGS = true;

// "lunch 12.50", "grab 18.40 maybank", "12.50 kopi", "+4000 salary dbs",
// "rent 1,234.50", "S$8 coffee", "RM25 nasi lemak", "lunch 25 usd".
//
// The amount: every number standing on its own is a candidate. One with a
// currency mark, a + or −, cents or a thousands comma is plainly money, so it
// wins over a bare whole number ("2 coffees 9.80" is 9.80, "grab to terminal
// 3 18.40" is 18.40). Two candidates that are equally likely ("lunch 12 15")
// are never guessed between: the message is answered with a question instead.
//
// The currency: a mark before the amount (S$, RM, US$, A$, SGD, MYR, USD, AUD,
// USDT) or a code after it ("25 MYR", "25rm") is kept, and only accounts in
// that currency are used. A bare $ says nothing about which dollar.
//
// Words before the amount are the description (or the words after, when the
// amount comes first); words after it are an account hint.
//
// Money in (Finance's rules, S-02 and S-06):
//   1. A leading +, or "income" / "salary in" first → income, always.
//   1a. "dividend(s)" or "payroll" anywhere → income ("dbs dividend 120"),
//      unless a cost word says it is a cost of them ("dividend tax 30",
//      "payroll fee 25", "payroll software 30").
//   1b. A pay word that is the WHOLE description, not counting an account
//      hint after the amount → income: "salary 4000", "4000 salary",
//      "bonus 2000 dbs", "interest 3.50" (not bare "pay": "pay 50" is you
//      paying). With more words it is spending as
//      typed: "maid salary 750", "pay rent 1500", "card interest 25",
//      "kids allowance 50". "pay back 46" is you paying someone back. A
//      typed minus always means money out: "-4000 salary" is spending.
//   2. "got" / "received" with a pay word (salary, pay, payroll, bonus, wages,
//      allowance, commission, dividend, interest) → income. "pay back" is not
//      a pay word: "got 46 from alex pay back" is still from Alex.
//   3. "got" / "received" with "reimburse(ment)" or "claim" → `claim: true`:
//      the function files it as a Claims payback (refund only).
//   4. "got 46 from alex [to maybank]" → `person`: the function files it as a
//      payback only if the book shows Alex owes at least about that much;
//      otherwise it stays income (see findOwed, and index.ts).
// In spending, "claim" or "reimburse" as the first or last word, or after
// "to" / "for" ("taxi claim 18.40", "claim taxi 18.40", "taxi 18.40 to claim"),
// sets `claim` too: the expense goes in Claims, to be claimed back. A claim
// word in the middle ("insurance claim excess 500") is just a description.
const NUMBER = /(^|\s)([+-]?)(S\$|US\$|A\$|USDT|SGD|MYR|USD|AUD|RM|\$)?\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?:\s?(USDT|SGD|MYR|USD|AUD|RM|S\$|US\$|A\$))?(?=\s|$)/gi;
const CUR_MARK = { 'S$': 'SGD', SGD: 'SGD', RM: 'MYR', MYR: 'MYR', 'US$': 'USD', USD: 'USD', 'A$': 'AUD', AUD: 'AUD', USDT: 'USDT', $: null };
const INCOME_WORDS = /^(income|salary in)\b\s*/i;
const GOT_WORDS = /^(got|received|receive)\b\s*/i;
// After got / received, any of these anywhere is pay, never "pay back".
const PAY_WORDS = /\b(salary|pay(?!\s*back\b)|payroll|bonus|wages|allowance|commission|dividends?|interest)\b/i;
// With no got / + / income (S-06): these anywhere, unless a cost word is there…
const INCOME_ANYWHERE = /\b(dividends?|payroll)\b/i;
const COST_WORDS = /\b(tax(?![\s-]*free\b)|taxes|fee|fees|charge|charges|cost|costs|software|subscription)\b/i;   // "tax-free" is no cost
// …and these only as the whole description.
const PAY_ALONE = /^(salary|wages|bonus|allowance|commission|interest)$/i;
const CLAIM_WORDS_IN = /\b(reimburse|reimbursed|reimbursements?|claims?)\b/i;
const CW = '(?:claims?|claimable|reimburse|reimbursable)';
const CLAIM_SPEND = new RegExp(`^${CW}\\b|\\b${CW}$|\\b(?:to|for)\\s+${CW}\\b`, 'i');
const PAID_BACK = /\s+(?:pay(?:ing)?\s*back|paid\s*back|payback|back)$/i;

function amountsIn(t) {
  const out = [];
  NUMBER.lastIndex = 0;
  for (let m; (m = NUMBER.exec(t)); ) {
    const value = Number(m[4].replace(/,/g, '') + (m[5] ? '.' + m[5] : ''));
    const mark = (m[3] || m[6] || '').toUpperCase();
    out.push({
      value, sign: m[2], at: m.index + m[1].length, end: m.index + m[0].length,
      currency: mark ? CUR_MARK[mark] : null,
      marked: !!(m[2] || m[3] || m[6] || m[5] !== undefined || m[4].includes(','))
    });
  }
  return out;
}

export function parseQuickAdd(text) {
  let t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 200) return null;
  let type = 'expense', got = false;
  if (INCOME_WORDS.test(t)) { type = 'income'; t = t.replace(INCOME_WORDS, ''); }
  else if (GOT_WORDS.test(t)) { type = 'income'; got = true; t = t.replace(GOT_WORDS, ''); }
  const all = amountsIn(t);
  if (!all.length) return null;
  const marked = all.filter(a => a.marked);
  const pool = marked.length ? marked : all;
  if (pool.length > 1) return { ambiguous: pool.map(a => a.value) };
  const a = pool[0];
  if (a.sign === '+') type = 'income';
  if (!(a.value > 0) || a.value > 10000000) return null;
  const before = t.slice(0, a.at).trim(), after = t.slice(a.end).trim();
  let description = before, hint = after;
  if (!description) { description = after; hint = ''; }
  // A typed minus is money out, whatever the words say ("-4000 salary").
  if (type === 'expense' && a.sign !== '-' &&
      ((INCOME_ANYWHERE.test(t) && !COST_WORDS.test(t)) || PAY_ALONE.test(description.replace(/^(for|on)\s+/i, '').trim()))) type = 'income';
  // "got 46 from alex [to maybank]": money in from a person, named after
  // "from"; an account may follow "to" or "into". It is still income here —
  // only the book can say whether they owed it (index.ts).
  let person = '', claim = false;
  if (type === 'expense' && CLAIM_SPEND.test((before + ' ' + after).trim())) {
    claim = true;
    hint = hint.replace(new RegExp(`(?:^|\\s+)(?:(?:to|for)\\s+)?${CW}$`, 'i'), '');   // "taxi 18.40 claim": not an account
  }
  if (got && a.sign !== '+' && !PAY_WORDS.test(t)) {
    claim = CLAIM_WORDS_IN.test(t);
    const m = claim ? null : (before + ' ' + after).trim().match(/(?:^|\s)from\s+(.+)$/i);
    if (m) {
      const [said, acct] = m[1].split(/\s+(?:to|into)\s+/i);
      const who = said.trim().replace(PAID_BACK, '');
      person = who.replace(/^(the|my|our)\s+/i, '');
      hint = (acct || '').trim();
      description = 'from ' + who;
    }
  }
  description = description.replace(/^(for|on)\s+/i, '').slice(0, 100).trim();
  hint = hint.replace(/^(from|to|into|on|via|by|with)\s+/i, '').trim();
  if (!description) description = type === 'income' ? 'Income' : 'Expense';
  return { type, amount: Math.round(a.value * 100) / 100, description, hint,
           ...(a.currency ? { currency: a.currency } : {}), ...(person ? { person } : {}), ...(claim ? { claim } : {}) };
}

const norm = s => String(s || '').trim().toLowerCase();

// The account to use, or why there isn't one:
//   { account }                        — use this one
//   { problem: 'no-accounts' }         — the book has no open account
//   { problem: 'no-currency' }         — a currency was typed and no open account holds it
//   { problem: 'hint-other-currency', named, exact } — the account named is in another currency
//                                        (exact: the words were its whole name; the watch names it only then)
// With a currency typed, only accounts in it are considered. Then: the account
// a hint names ("maybank", "dbs", "card"), a name that starts with it first,
// then one that contains it; the account the payback's expense was paid from;
// the account last used for this description; the one used most in the recent
// rows; else the first account.
export function pickAccount(accounts, recent, parsed, homeCur = 'SGD') {
  let live = accounts.filter(a => a.is_active !== false);
  if (!live.length) return { problem: 'no-accounts' };
  const h = norm(parsed.hint);
  const words = h.split(' ');
  const hintTests = [a => norm(a.name) === h, a => norm(a.name).startsWith(h), a => norm(a.name).includes(h),
                     a => words.some(w => w.length >= 3 && norm(a.name).split(/\s+/).some(n => n.startsWith(w)))];
  const byHint = list => { if (!h) return null; for (const test of hintTests) { const hit = list.find(test); if (hit) return hit; } return null; };
  if (parsed.currency) {
    const inCur = live.filter(a => (a.currency || homeCur) === parsed.currency);
    if (!inCur.length) return { problem: 'no-currency' };
    const named = byHint(live);
    if (h && named && !byHint(inCur)) return { problem: 'hint-other-currency', named, exact: norm(named.name) === h };
    live = inCur;
  }
  const hit = byHint(live);
  if (hit) return { account: hit };
  const byName = name => live.find(a => a.name === name);
  if (parsed.preferAccount && byName(parsed.preferAccount)) return { account: byName(parsed.preferAccount) };
  const same = recent.find(r => norm(r.description) === norm(parsed.description) && r.type === parsed.type && byName(r.account));
  if (same) return { account: byName(same.account) };
  const count = {};
  recent.forEach(r => { if (byName(r.account)) count[r.account] = (count[r.account] || 0) + 1; });
  const top = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
  return { account: top ? byName(top) : live[0] };
}

export function chooseAccount(accounts, recent, parsed, homeCur) {
  return pickAccount(accounts, recent, parsed, homeCur).account || null;
}

// The category used most for this description before; otherwise Other.
export function chooseCategory(recent, parsed) {
  const count = {};
  recent.forEach(r => {
    if (r.type === parsed.type && norm(r.description) === norm(parsed.description) && r.category && r.category !== 'Transfer') count[r.category] = (count[r.category] || 0) + 1;
  });
  return Object.keys(count).sort((a, b) => count[b] - count[a])[0] || 'Other';
}

// ── Money into your own investment account (B-37 (4)) ─────────────
// A top-up is a transfer, not spending, and quick add can't make a transfer:
// anything it booked would count as spending (and learning "Investment" from
// past rows would file it as Investment costs again). So such a message adds
// nothing, and the reply says to add it in the app as a Transfer. An expense
// message (not a claim) is a top-up when (PLAN.md B-37 (4), PM and Finance):
//   T1  its description names one of your active Investment or Crypto
//       accounts, not the one paying, and holds nothing but that name and
//       top-up words ("kentrade 5000", "transfer to kentrade 5000 dbs");
//   T2  it has a top-up word and the category learned from past rows would be
//       Investment ("top up 500").
// Any other word lets it through as a cost ("kentrade fee 12"), with Data
// check as the safety net. Also still spending: "fee 12 kentrade" (paid from
// KenTrade), "ezlink top up 20" (learned Transport), "crypto course 300" (a
// plain word, as in Data check: Investment, Crypto, Gold, Savings and Fund
// name no one).
const TOPUP_WORD = '(?:(?<![\\p{L}\\p{N}])(?:top[\\s-]?up|deposit|transfer\\s+to)(?![\\p{L}\\p{N}])|充值|入金)';
const TOPUP = new RegExp(TOPUP_WORD, 'iu');
const PLAIN_NAME = /^(investment|crypto|gold|savings|fund)$/i;
const FILLER = /^(to|into|in|my|the)$/i;
const asWord = name => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu');
export function topUpInto(parsed, accounts, paying, learned) {
  if (!parsed || parsed.type !== 'expense' || parsed.claim) return null;
  const d = String(parsed.description || '').trim();
  const named = (accounts || [])
    .filter(a => a.is_active !== false && (a.type === 'Investment' || a.type === 'Crypto') && a.name !== paying &&
                 norm(a.name) && !PLAIN_NAME.test(norm(a.name)))
    .sort((a, b) => b.name.length - a.name.length)
    .find(a => asWord(norm(a.name)).test(d));
  if (named) {
    const rest = d.replace(asWord(norm(named.name)), ' ').replace(new RegExp(TOPUP_WORD, 'giu'), ' ')
                  .split(/\s+/).filter(w => w && !FILLER.test(w));
    if (!rest.length) return { into: named.name };                       // T1
  }
  if (TOPUP.test(d) && learned === 'Investment') return { into: '' };     // T2
  return null;
}

// ── Money out of your own investment account (S-08) ───────────────
// The mirror of a top-up: money in from your own Investment or Crypto
// account is a transfer out of it, not income, so it adds nothing and the
// reply says to add it as a Transfer. Only for money in (got, received,
// income or a leading +) with no pay word and no claim word, when "from X"
// is such an account ("got 500 from kentrade [to dbs]"), or the whole
// description is that account plus withdraw / withdrawal / from ("+500
// kentrade withdrawal", "+500 kentrade"). Pay words win: "got 120 dividend
// from kentrade" stays income, which is also the way through the reply offers
// ("dividend 500 KenTrade").
const WITHDRAW_WORD = /^(withdraw|withdrawal|withdrawn|from|my|the)$/i;
export function withdrawalFrom(parsed, accounts, text) {
  if (!parsed || parsed.type !== 'income' || PAY_WORDS.test(text) || CLAIM_WORDS_IN.test(text)) return null;
  const said = norm(parsed.person || parsed.description);
  const acc = (accounts || [])
    .filter(a => a.is_active !== false && (a.type === 'Investment' || a.type === 'Crypto') && norm(a.name) && !PLAIN_NAME.test(norm(a.name)))
    .sort((a, b) => b.name.length - a.name.length)
    .find(a => asWord(norm(a.name)).test(said) &&
               !said.replace(asWord(norm(a.name)), ' ').split(/\s+/).some(w => w && !WITHDRAW_WORD.test(w)));
  return acc ? { from: acc.name, currency: acc.currency || '' } : null;
}

// ── Money owed to you ─────────────────────────────────────────────
// A COPY of owedItems() in index.html, so a payback sent from Telegram settles
// exactly what the app lists as owed. test/pfmt-telegram.test.mjs runs both on
// random books and fails if they ever disagree: change them together.
// An expense someone will pay back (owed_by set, or any Claims expense), less
// the paybacks that settle it (settles = its id). Claims paybacks recorded
// before settling existed have no link, so in each currency they pay off the
// oldest claims first. Oldest first; only what still has money left on it.
export const CLAIMS = 'Claims';
export function owedItems(txns, today, fallbackCur) {
  const linked = {};
  const exists = new Set(txns.filter(t => t.type === 'expense').map(t => String(t.id)));
  txns.forEach(t => { if (t.type === 'payback' && t.settles && exists.has(String(t.settles))) linked[t.settles] = (linked[t.settles] || 0) + t.amount; });
  const loose = {};
  txns.forEach(t => {
    if (t.type === 'payback' && t.category === CLAIMS && !(t.settles && exists.has(String(t.settles)))) {
      const c = t.currency || fallbackCur; loose[c] = (loose[c] || 0) + t.amount;
    }
  });
  const days = d => Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z')) / 86400000);
  return txns.filter(t => t.type === 'expense' && !t.transferGroup && (t.owedBy || t.category === CLAIMS))
    .slice().sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)))
    .map(t => {
      const cur = t.currency || fallbackCur;
      let back = Math.min(t.amount, linked[t.id] || 0);
      if (t.category === CLAIMS && back < t.amount && (loose[cur] || 0) > 0) {
        const use = Math.min(t.amount - back, loose[cur]);
        back += use; loose[cur] -= use;
      }
      back = Math.round(back * 100) / 100;
      return { txn: t, who: t.owedBy || 'Claim', back, left: Math.round((t.amount - back) * 100) / 100, currency: cur, days: days(t.date) };
    })
    .filter(x => x.left > 0.004);
}

// What "from <person>" refers to among the open owed items, newest first:
// the exact name, else a name whose first word matches ("alex" → "Alex Tan",
// "company" → "Company claim"), else, for "company", "work", "office",
// "employer" or "claim", the open Claims. Only items in `currency`, if given.
const CLAIM_WORDS = /^(company|work|office|employer|claims?)$/;
export function findOwed(items, person, currency) {
  const p = norm(person);
  if (!p) return [];
  const first = p.split(/\s+/)[0];
  const pool = items.filter(x => !currency || x.currency === currency);
  let hits = pool.filter(x => norm(x.who) === p);
  if (!hits.length) hits = pool.filter(x => norm(x.who).split(/\s+/)[0] === first);
  if (!hits.length && CLAIM_WORDS.test(first)) hits = pool.filter(x => x.txn.category === CLAIMS);
  return hits.slice().sort((a, b) => b.txn.date.localeCompare(a.txn.date) || String(b.txn.id).localeCompare(String(a.txn.id)));
}


// ── Money as the replies write it (pfmt-telegram's format) ─────────
export const SYM = { SGD: 'S$', USD: 'US$', AUD: 'A$', MYR: 'RM', USDT: 'USDT ' };
export const money = (n, cur) => (SYM[cur] ?? cur + ' ') +
  Number(n).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ── Spoken text and 中文 amounts (design.md §5.2) ──────────────────
// Dictation and typing on a watch give "Coffee, $5.80.", "咖啡5.8元" or
// "咖啡五块八", which parseQuickAdd can't read (an amount must stand on its
// own, and it knows no 块 or 元). quickAddText rewrites them into what it
// reads, in this order:
//   1. Unicode NFKC: full-width "５.８０" is "5.80".
//   2. Currency words become codes. 新币 新元 新加坡元 → SGD; 马币 令吉 → MYR;
//      美元 美金 → USD; 澳元 澳币 → AUD. Currencies PFMT doesn't keep (日元 円,
//      人民币, 港币, 欧元, 英镑, 泰铢, 台币, 韩元) become their codes too, and
//      readQuickAdd refuses them (no_currency), wherever they are: never logged
//      as S$. An English code (yen, JPY, eur, rmb…) is refused only where it
//      touches the amount (see otherCurrency): "CNY dinner 120" and "lunch with
//      yen 12" log as they always did.
//   3. A decimal (or a 1,234 figure) before 元 / 块 / 块钱 drops the word.
//   4. Spoken amounts, in Chinese or Arabic digits:
//      • N块 / N元 / N块钱 = N; then a digit D (毛 or 角 optional) = N.D, and a
//        further digit E (分 optional) = N.DE: 五块八 5.80, 三块五毛五 3.55,
//        五块八五 5.85. D分 = N.0D (五块八分 5.08); 零D or 零D分 = N.0D
//        (十块零五 10.05); 零D毛 = N.D0 (十块零五毛 10.50). 两 only before
//        毛 / 角 (五块两毛 5.20).
//      • N点D or N点DD = N.D(D). Not a time: 点 then 十, 分, 刻, 钟 or 半
//        (三点二十, 三点一刻) stays words, and so does N点 then a Chinese word
//        (三点一起) or N点 then two Arabic digits (3点20, a time; kept whole).
//      • D毛 / D角 (E, 分 optional) alone = 0.DE (八毛五 0.85), only with no
//        Chinese word or digit right after it, checked on the words as said
//        (三角梅, 羽毛球, 买八角三块 and 八角3块 keep 八角 as words).
//      N may use 十 百 千 万 and the spoken short form (一百二 = 120, 一千二 =
//      1,200). Chinese digits with no money word stay words ("两杯咖啡",
//      "统一绿茶"). 块 on its own before a Chinese word is a measure word or
//      "together", not money: 一块蛋糕, 两块面包, 一块儿, 和朋友一块吃饭 stay words
//      (块钱 and 元 are always money: 五块钱咖啡 is 5).
//      Digits said right after an amount, or a last digit that counts the next
//      word (十块一杯, 五块两杯), are read as a second amount, so the message asks.
//   5. A space between a Han character and a following amount (a number,
//      with its sign or currency mark), and between a decimal (or a 1,234
//      figure) and a following Han character. A whole number before a
//      Chinese word is a count or a time (3个人, 2杯咖啡, 午餐2人, 3点20), so it
//      keeps no space and is no amount.
//   6. Commas (, ， 、 ; ；) go, except one between two digits (1,234.50):
//      "Coffee, $5.80", "午餐，12.5". A colon goes unless a digit is before it
//      ("coffee: 5.80", "咖啡：5.8"); one in a time stays ("12:30").
//   7. One end mark (. ! ? 。 ！ ？ :) at the very end goes; one inside stays
//      ("Mr. Tan").
//   8. Spaces are collapsed and trimmed.
// readQuickAdd then asks rather than logs when a Chinese amount was read and
// the message holds another number too (八角 5, 咖啡五块八 5).
const ZH_D = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const ZH_U = { 十: 10, 百: 100, 千: 1000 };
const ZD = '零〇一二两三四五六七八九', ZD9 = '一二两三四五六七八九', ZN = ZD + '十百千万';
// "二十五" 25, "一百二" 120, "一万二千" 12,000, "15" 15; null for what is no number ("五五").
export function zhInt(s) {
  if (/^\d+$/.test(s)) return Number(s);
  let total = 0, sec = 0, num = null, lastUnit = 1;
  for (const ch of s) {
    if (ch in ZH_D) { if (num !== null && num !== 0) return null; num = ZH_D[ch]; }
    else if (ch in ZH_U) { sec += (num ?? 1) * ZH_U[ch]; lastUnit = ZH_U[ch]; num = null; }
    else if (ch === '万') { total += (sec + (num ?? 0)) * 10000; sec = 0; num = null; lastUnit = 10000; }
    else return null;
  }
  // The spoken short form: a last digit right after 百 / 千 / 万 is the next place down.
  if (num !== null) sec += lastUnit >= 10 && /[百千万]$/.test(s.slice(0, -1)) ? num * (lastUnit / 10) : num;
  return total + sec;
}
const d1 = x => /^\d$/.test(x) ? Number(x) : ZH_D[x];
const HAN = '\\p{Script=Han}';
const IS_HAN = new RegExp(HAN, 'u');
// A Chinese word character: Han, and not a digit, 十 百 千 万 or 钱.
const isWord = c => !!c && IS_HAN.test(c) && !ZN.includes(c) && c !== '钱';
const ZH_N = `[${ZN}]+|(?<![\\d.,])\\d+`;
const ZH_CUR = [[/新加坡元|新元|新币/gu, ' SGD '], [/马来西亚令吉|令吉|马币/gu, ' MYR '], [/美元|美金/gu, ' USD '], [/澳元|澳币/gu, ' AUD ']];
// Currencies PFMT doesn't keep (accounts hold SGD, MYR, USD, AUD or USDT).
const ZH_OTHER_CUR = [[/日元|日币|日圆|円/gu, ' JPY '], [/人民币/gu, ' CNY '], [/港币|港元/gu, ' HKD '], [/欧元/gu, ' EUR '], [/英镑/gu, ' GBP '],
                      [/泰铢/gu, ' THB '], [/新台币|台币/gu, ' TWD '], [/韩元|韩币/gu, ' KRW ']];
// The English codes of those currencies are words too: "CNY" is Chinese New Year in Singapore ("CNY dinner 120"),
// and Yen is a name ("lunch with yen 12"). So a code counts only where it touches the amount, as the parser's own
// marks do (S$, RM, SGD…): right after it ("1000 yen", "1000jpy"), or right before it when joined ("JPY1000"), at
// the start of the message ("yen 1000 ramen") or in capitals ("ramen JPY 1000"). CNY is no English code at all
// (人民币 and rmb are). The signs € and £ count anywhere (cr-2 MUST-1, 1 Jan 2027).
const OTHER_CODES = 'jpy|yen|rmb|hkd|eur|gbp|thb|twd|krw';
const OTHER_AFTER = new RegExp(`(?<=\\d)\\s?(${OTHER_CODES})(?![\\p{L}\\p{N}])`, 'iu');
const OTHER_BEFORE = new RegExp(`(^|\\s)[+-]?(${OTHER_CODES})(\\s?)[+-]?\\d`, 'giu');
const OTHER_CODE = { yen: 'JPY', rmb: 'CNY', '€': 'EUR', '£': 'GBP' };
const codeOf = c => OTHER_CODE[c.toLowerCase()] || c.toUpperCase();
export function otherCurrency(text) {
  const t = String(text ?? '');
  const sign = /[€£]/u.exec(t);
  if (sign) return codeOf(sign[0]);
  const after = OTHER_AFTER.exec(t);
  if (after) return codeOf(after[1]);
  OTHER_BEFORE.lastIndex = 0;
  for (let m; (m = OTHER_BEFORE.exec(t)); ) {
    if (!m[3] || (m.index === 0 && !m[1]) || m[2] === m[2].toUpperCase()) return codeOf(m[2]);
    OTHER_BEFORE.lastIndex = m.index + m[1].length + 1;
  }
  return '';
}
// The code of a Chinese currency word PFMT doesn't keep (日元, 港币…), anywhere in what was said, or ''.
export function zhOtherCurrency(raw) { return cleanUp(raw).zhOther; }
const ZH_DECIMAL = new RegExp(`(?<![\\d.,])(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+\\.\\d{1,2})\\s?(?:块钱|块|元)(钱)?([${ZN}\\d]*)`, 'gu');
const ZH_POINT = new RegExp(`([${ZN}]+|(?<![\\d.,])\\d+)点([${ZD}]{1,2}|\\d{1,2})(?![\\d${ZN}分刻钟半])(\\s?(?:块钱|块|元))?(钱)?([${ZN}\\d]*)`, 'gu');
const ZH_MAO = new RegExp(`(?<![\\d${ZN}块元])([${ZD9}]|\\d)(毛|角)(?:([${ZD9}]|\\d)(分)?)?(钱)?`, 'gu');
const ZH_AMT = new RegExp(`(${ZH_N})\\s?(块钱|块|元)(?:(零)?([${ZD}]|\\d)(毛|角|分)?(?:([${ZD}]|\\d)(分)?)?)?(钱)?([${ZN}\\d]*)`, 'gu');
// (Only before a number that stands on its own: "咖啡5", "两杯咖啡9.8"; digits that run into a Chinese word are
// a count or a time, "午餐2人", "电影3点20", and stay as said.)
const HAN_THEN_NUMBER = new RegExp(`(${HAN})(?=(?:[+\\-]|S\\$|US\\$|A\\$|RM|\\$)?\\s?\\d[\\d,]*(?:\\.\\d+)?(?!\\d|${HAN}))`, 'giu');
const DECIMAL_THEN_HAN = new RegExp(`(?<![\\d.,])(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+\\.\\d{1,2})(?=${HAN})`, 'gu');
// The cents of N块 + 零? D 毛|角|分? E? (as two digits), or null when that is
// no amount as said: 十块零五毛 "50", 十块零五(分) "05", 五块八分 "08",
// 五块八 "80", 五块八毛五 / 五块八五 "85"; 两 only before 毛 / 角.
function centsOf(zero, d, dUnit, e) {
  const D = d1(d), E = e === undefined ? undefined : d1(e);
  if (e === '两') return null;
  if (zero) return dUnit === '毛' || dUnit === '角' ? `${D}${E ?? 0}` : E === undefined ? `0${D}` : null;
  if (dUnit === '分') return E === undefined ? `0${D}` : null;
  if (d === '两' && !dUnit) return null;
  return `${D}${E ?? 0}`;
}
// The clean-up, with what readQuickAdd needs to know: how many Chinese
// amounts were read (zh), and whether digits were left over after one (ask).
function cleanUp(raw) {
  let zh = 0, ask = false, zhOther = '';
  // Digits left over after an amount: a second amount, so the message asks.
  const second = s => {
    const digits = [...String(s || '')].filter(c => /\d/.test(c) || ZN.includes(c)).join('');
    if (!digits) return '';
    ask = true;
    const n = zhInt(digits) ?? (/^[\d零〇一二两三四五六七八九]+$/.test(digits) ? Number([...digits].map(d1).join('')) : d1(digits[0]) ?? ZH_U[digits[0]] ?? 10000);
    return ` ${n} `;
  };
  let t = String(raw ?? '').normalize('NFKC');
  for (const [re, code] of ZH_OTHER_CUR) t = t.replace(re, () => { zhOther ||= code.trim(); return code; });
  for (const [re, code] of ZH_CUR) t = t.replace(re, code);
  t = t.replace(ZH_DECIMAL, (m, n, qian, rest) => { zh++; return ` ${n} ` + second(rest); });
  t = t.replace(ZH_POINT, (m, a, b, unit, qian, rest, at, str) => {
    const i = zhInt(a);
    if (i === null) return m;
    if (!unit && /^\d{2}$/.test(b)) return m;                             // 3点20: a time
    if (!unit && !qian && isWord(str[at + m.length])) return m;            // 三点一起: words
    zh++;
    return ` ${i}.${[...b].map(d1).join('')} ` + second(rest);
  });
  t = t.replace(ZH_MAO, (m, d, unit, e, fen, qian, at, str) => {
    const next = str[at + m.length] || '';
    if (!qian && (IS_HAN.test(next) || /\d/.test(next))) return m;         // 三角梅, 八角三块, 八角3块
    zh++;
    return ` 0.${d1(d)}${e !== undefined ? d1(e) : ''} `;
  });
  t = t.replace(ZH_AMT, (m, n, unit, zero, d, dUnit, e, eUnit, qian, rest, at, str) => {
    const i = zhInt(n);
    if (i === null) return m;
    const next = str[at + m.length];
    if (d === undefined) {
      if (unit === '块' && !qian && !rest && isWord(next)) return m;      // 一块蛋糕, 一块儿: no money
      zh++;
      return ` ${i} ` + second(rest);
    }
    let cents = centsOf(zero, d, dUnit, e);
    // A last digit with no 毛 / 角 / 分 before a Chinese word counts that word (十块一杯).
    if (cents !== null && !(e !== undefined ? eUnit : dUnit) && !qian && !rest && isWord(next)) cents = null;
    zh++;
    if (cents !== null) return ` ${i}.${cents} ` + second(rest);
    // Not cents as said: keep what is (五块八五咖啡: 5.80), and the digit after it is a second amount (5).
    const kept = e !== undefined ? centsOf(zero, d, dUnit) : null;
    if (kept !== null) return ` ${i}.${kept} ` + second(e + (eUnit || '') + rest);
    return ` ${i} ` + second(m.slice(m.indexOf(unit, n.length) + unit.length));
  });
  // (A time stays in one piece: "3点20", "三点20".)
  t = t.replace(HAN_THEN_NUMBER, (m, h, at, str) => h === '点' && (/\d/.test(str[at - 1] || '') || ZN.includes(str[at - 1] || '_')) ? h : h + ' ').replace(DECIMAL_THEN_HAN, '$1 ');
  t = t.replace(/(?<!\d)[,，、;；]+|[,，、;；]+(?!\d)/gu, ' ').replace(/[:：]+(?=\s)|(?<!\d)[:：]+/gu, ' ');
  t = t.replace(/[.!?。！？:：]+\s*$/u, '');
  return { text: t.replace(/\s+/g, ' ').trim(), zh, ask, zhOther };
}
export function quickAddText(raw) { return cleanUp(raw).text; }

// The words, cleaned up and read: { text, parsed }, or { text, refuse, fill }
// when nothing can be logged: too_long, no_currency (a currency PFMT doesn't
// keep, with a figure), no_amount, ambiguous (two amounts; also a Chinese
// amount next to another number, or digits left over after one), bare_amount.
export function readQuickAdd(raw) {
  const { text, zh, ask, zhOther } = cleanUp(raw);
  if (text.length > 200) return { text, refuse: 'too_long', fill: {} };
  const parsed = parseQuickAdd(text);
  const other = zhOther || otherCurrency(text);
  if (other && (parsed || /\d/.test(text))) return { text, refuse: 'no_currency', fill: { currency: other } };
  if (!parsed) return { text, refuse: 'no_amount', fill: {} };
  if (parsed.ambiguous) return { text, refuse: 'ambiguous', fill: { amounts: parsed.ambiguous } };
  if (ask || zh) {
    const all = amountsIn(text.replace(INCOME_WORDS, '').replace(GOT_WORDS, '')).map(a => a.value);
    if (all.length > 1) return { text, refuse: 'ambiguous', fill: { amounts: all } };
    if (ask) return { text, refuse: 'no_amount', fill: {} };
  }
  if (!BARE_AMOUNT_LOGS && parsed.type === 'expense' && parsed.description === 'Expense' && !parsed.hint && !/expense/i.test(text)) {
    return { text, refuse: 'bare_amount', fill: {} };
  }
  return { text, parsed };
}

// ── The book: the reads pfmt-telegram makes, every one by user_id ───
// get(path) answers a PostgREST path (after /rest/v1/) with its rows, or
// throws. The open owed items are read only for money in from someone or a
// claim paid back, and not when the message is a transfer out of your own
// investment account (that is refused before anything owed matters).
const OWED_COLS = 'id,type,amount,description,category,account,currency,date,owed_by,settles,transfer_group';
export const shiftDate = (ymd, days) => new Date(Date.parse(ymd + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
export function needsOwed(parsed, accounts, text) {
  return !!((parsed.type === 'income' && parsed.claim) || parsed.person) && !withdrawalFrom(parsed, accounts, text);
}
// Every row, a page at a time: Supabase returns at most 1,000 per request.
// Stops on an empty page, not a short one (a lower server cap would make
// every page look short).
async function getAll(get, path, page = 1000) {
  const all = [];
  for (let n = 0; n < 200; n++) {
    const rows = await get(`${path}&limit=${page}&offset=${all.length}`);
    if (!rows.length) return all;
    all.push(...rows);
  }
  throw new Error(`${path.split('?')[0]} → more than ${200 * page} rows`);
}
// What the app lists as owed to this user (index.html owedItems, copied
// above). Only the rows that can matter are read: owed expenses, Claims,
// paybacks, and the expenses those paybacks point at, owed or not — the app
// counts a payback against its linked expense whenever that expense exists,
// so the server must know it exists too (else it would pay off a claim).
async function openOwed(get, uid, home, today) {
  const rows = await getAll(get, `transactions?user_id=eq.${uid}&or=(owed_by.not.is.null,category.eq.${CLAIMS},type.eq.payback)` +
                                 `&select=${OWED_COLS}&order=date.desc,id.asc`);
  const have = new Set(rows.map(r => String(r.id)));
  const need = [...new Set(rows.filter(r => r.type === 'payback' && r.settles).map(r => String(r.settles)))]
    .filter(id => !have.has(id) && /^[0-9a-f-]{36}$/i.test(id));
  for (let i = 0; i < need.length; i += 100) {
    rows.push(...await get(`transactions?user_id=eq.${uid}&id=in.(${need.slice(i, i + 100).join(',')})&select=${OWED_COLS}`));
  }
  const book = rows.map(r => ({ id: r.id, type: r.type, amount: +r.amount, description: r.description, category: r.category,
                                account: r.account, currency: r.currency, date: r.date, owedBy: r.owed_by || '', settles: r.settles || '',
                                transferGroup: r.transfer_group || '' }));
  return owedItems(book, today, home);
}
// The accounts, the last 180 days of rows (newest first, ties in a fixed
// order so "the first match" is the same every time; transfer legs are left
// out here in JS by the app's own test, so a row stored with '' counts like
// one with null, B-42), and the open owed items when they matter (else null).
export async function loadQuickAddBook(get, { uid, home, today, parsed, text }) {
  const [accounts, recentRows] = await Promise.all([
    get(`accounts?user_id=eq.${uid}&select=name,currency,is_active,type`),
    get(`transactions?user_id=eq.${uid}&date=gte.${shiftDate(today, -180)}&select=description,category,account,type,transfer_group,amount,currency` +
        '&order=date.desc,created_at.desc,id.asc&limit=2000')
  ]);
  const recent = recentRows.filter(r => !r.transfer_group);
  const owed = parsed && needsOwed(parsed, accounts, text) ? await openOwed(get, uid, home, today) : null;
  return { accounts, recent, owed };
}

// ── Deciding: the row to log, or why not (pure) ────────────────────
// Finance, S-02: money in from someone is a payback only when it is at most
// this many times what they owe (a round-up or a small extra is still them
// paying you back; much more is something else, so it stays income).
export const PAYBACK_CAP = 1.25;
// Finance, S-07: an amount this close to what is open in another currency
// (and not to what is open in the home one) is probably that debt, so it
// asks rather than log it in the home currency.
export const NEAR = 0.02;
const round2 = n => Math.round(n * 100) / 100;
export const titled = s => String(s).replace(/(^|\s)\S/g, c => c.toUpperCase());
// The standard category lists of the app's form (index.html EXPENSE_CATS and
// the income list; test/quick-add.test.mjs checks they match).
export const STANDARD_CATEGORIES = {
  expense: ['Food & Drink', 'Transport', 'Groceries', 'Shopping', 'Bills', 'Rental', 'Health', 'Entertainment', 'Sport', 'Education', 'Travel', 'Investment', 'Claims', 'Other'],
  income: ['Salary', 'Freelance', 'Investment', 'Other']
};
// Owner Q1: the category a word after the amount names ("grab 12.40
// transport"), or ''. Never when the word names an account (by the same tests
// pickAccount uses), and never a balance adjustment's or a transfer's
// category. Your category names are the form's list for that type plus every
// category you used for that type in the last 180 days; the word is a whole
// name ("food & drink") or the first word of exactly one ("food").
function hintNamesAccount(accounts, hint) {
  const h = norm(hint), words = h.split(' ');
  return (accounts || []).filter(a => a.is_active !== false).some(a =>
    norm(a.name) === h || norm(a.name).startsWith(h) || norm(a.name).includes(h) ||
    words.some(w => w.length >= 3 && norm(a.name).split(/\s+/).some(n => n.startsWith(w))));
}
export function categoryWord(parsed, accounts, recent) {
  if (!CATEGORY_WORD_AFTER_AMOUNT || !parsed.hint || (parsed.type !== 'expense' && parsed.type !== 'income')) return '';
  if (hintNamesAccount(accounts, parsed.hint)) return '';
  const skip = new Set(['Transfer', PFMT_MARKET_CATEGORY, PFMT_CORRECTION_CATEGORY]);
  const names = [...new Set([...STANDARD_CATEGORIES[parsed.type],
                             ...(recent || []).filter(r => r.type === parsed.type && r.category).map(r => String(r.category))])].filter(c => !skip.has(c));
  const h = norm(parsed.hint);
  const whole = names.find(c => norm(c) === h);
  if (whole) return whole;
  if (h.length >= 3 && !h.includes(' ')) {
    const first = names.filter(c => norm(c).split(/\s+/)[0] === h);
    if (first.length === 1) return first[0];
  }
  return '';
}

// The pure logic of pfmt-telegram's handleMessage (index.ts before 2.9), for
// a message readQuickAdd has read. Returns
//   { row: { type, amount, description, category, account, currency, settles? }, note }
//   { refuse: code, fill }
// note is null or { code, fill }: what the reply adds after the row (a
// payback, a claim, money in nobody owes). Codes and their fill:
//   refuse: withdrawal {account, amount, currency} · which_currency {claims, person, owed[{currency, amount}], currencies}
//           no_currency {currency} · hint_other_currency {account, accountCurrency, currency, exact} · no_accounts
//           top_up {account ('' if none named), amount, currency}
//   note:   claim_spend · payback_part / payback_full / payback_over {item, left, currency}
//           payback_unlinked_claims {open, over, currency} · payback_unlinked_person {person, count, open, over, currency}
//           refund_no_claim · income_more_than_owed {claims, person, owed} · income_no_claims / income_nobody_owes {claims, person, currency}
// Money in, by Finance's rule (S-02; parse words above):
//   • "got 120 reimbursement" → a payback in Claims, always (a refund, never
//     income). It settles the open claim when there is exactly one, in that
//     currency, and the money is at most PAYBACK_CAP × what is left on it;
//     otherwise it is unlinked, and the app takes it off the oldest claims.
//   • "got 46 from alex" → a payback only when the book shows Alex owes you
//     in that currency and 46 ≤ PAYBACK_CAP × that ("company", "work",
//     "office" or "employer" mean your open claims). Anything else is
//     income: a salary "from company" or a gift "from dad" must never
//     cancel a claim.
// Only the new row is written; no existing row is touched. A payback is
// booked whole, even when it is more than what was owed. With no currency
// typed, and what is owed spread over more than one currency, the amount is
// taken in the home currency if it fits there; if it fits only another
// currency, nothing is added and the reply asks which (a claim refund always
// asks, since it is never income). It also asks when the amount is within 2%
// of what is open in another currency but not of what is open in the home
// one (S-07: S$46 and RM30 open, "got 30").
export function decideQuickAdd({ text, parsed, accounts, recent, owed, home }) {
  const p = { ...parsed };
  accounts = accounts || []; recent = recent || [];
  // Money in from your own investment account is a transfer out of it (S-08).
  const outOf = withdrawalFrom(p, accounts, text);
  if (outOf) return { refuse: 'withdrawal', fill: { account: outOf.from, amount: p.amount, currency: p.currency || outOf.currency || home } };

  let items = [], settles = '', note = null, open = 0;
  let category = '', description = p.description;
  const claimIn = p.type === 'income' && !!p.claim;
  if (p.type === 'expense' && p.claim) category = CLAIMS;   // "taxi claim 18.40": to be claimed back
  if (claimIn || p.person) {
    const all = owed || [];
    const found = claimIn
      ? all.filter(x => x.txn.category === CLAIMS && (!p.currency || x.currency === p.currency))
           .sort((a, b) => String(b.txn.date).localeCompare(String(a.txn.date)) || String(b.txn.id).localeCompare(String(a.txn.id)))
      : findOwed(all, p.person, p.currency);
    const curs = [...new Set(found.map(x => x.currency))].sort((a, b) => a === home ? -1 : b === home ? 1 : a.localeCompare(b));
    const openIn = c => round2(found.filter(x => x.currency === c).reduce((sum, x) => sum + x.left, 0));
    const fits = c => p.amount <= PAYBACK_CAP * openIn(c) + 0.005;
    const near = c => openIn(c) > 0 && Math.abs(p.amount - openIn(c)) <= NEAR * openIn(c) + 0.005;
    const owedList = curs.map(c => ({ currency: c, amount: openIn(c) }));
    const ref = found[0];
    const claims = ref ? ref.who === 'Claim' || claimIn : /^(company|work|office|employer)\b/i.test(String(p.person));
    const who = ref ? ref.who : titled(String(p.person));
    let useCur = ref ? ref.currency : '';   // typed, or only one: that currency (else the newest item's)
    if (!p.currency && curs.length > 1) {
      const otherDebt = !near(home) && curs.some(c => c !== home && near(c));
      if (!otherDebt && curs.includes(home) && fits(home)) useCur = home;
      else if (claimIn || otherDebt || curs.some(fits)) return { refuse: 'which_currency', fill: { claims, person: who, owed: owedList, currencies: curs } };
      else useCur = '';                  // fits none of them: income
    }
    items = found.filter(x => x.currency === useCur);
    open = useCur ? openIn(useCur) : 0;
    const top = items[0];
    if (claimIn || (top && fits(useCur))) {
      p.type = 'payback';
      category = claimIn ? CLAIMS : String(top.txn.category);
      if (top) {
        p.currency = top.currency;
        p.preferAccount = String(top.txn.account || '');
        if (items.length === 1 && p.amount <= PAYBACK_CAP * top.left + 0.005) {
          settles = String(top.txn.id);
          description = (top.who === 'Claim' || claimIn ? `Claim paid: ${top.txn.description}` : `${top.who} paid back: ${top.txn.description}`).slice(0, 100);
        } else if (!claimIn) {
          description = top.who === 'Claim' ? 'Claim paid' : `${top.who} paid back`;
        }
      }
    } else {
      note = ref ? { code: 'income_more_than_owed', fill: { claims, person: who, owed: owedList } }
                 : { code: claims ? 'income_no_claims' : 'income_nobody_owes', fill: { claims, person: who, currency: p.currency || '' } };
    }
  }
  // Owner Q1: "grab 12.40 transport" files it in Transport.
  if (!category) {
    const word = categoryWord(p, accounts, recent);
    if (word) { category = word; p.hint = ''; }
  }

  const pick = pickAccount(accounts, recent, p, home);
  if (pick.problem === 'no-currency') return { refuse: 'no_currency', fill: { currency: p.currency } };
  if (pick.problem === 'hint-other-currency') {
    return { refuse: 'hint_other_currency', fill: { account: pick.named.name, accountCurrency: pick.named.currency || home, currency: p.currency, exact: pick.exact === true } };
  }
  const acc = pick.account;
  if (!acc) return { refuse: 'no_accounts', fill: {} };
  const cur = acc.currency || home;
  // Money into your own investment account is a transfer (B-37 (4)).
  const into = topUpInto(p, accounts, acc.name, category || chooseCategory(recent, p));
  if (into) return { refuse: 'top_up', fill: { account: into.into, amount: p.amount, currency: cur } };
  const row = { type: p.type, amount: p.amount, description, category: category || chooseCategory(recent, p), account: acc.name, currency: cur };
  if (settles) row.settles = settles;
  if (p.type === 'payback') {
    const top = items[0];
    const over = round2(p.amount - open);
    if (settles) {
      const left = round2(top.left - p.amount);
      note = { code: left > 0.004 ? 'payback_part' : left < -0.004 ? 'payback_over' : 'payback_full', fill: { item: String(top.txn.description), left, currency: cur } };
    } else if (!top) note = { code: 'refund_no_claim', fill: {} };
    else if (category === CLAIMS) note = { code: 'payback_unlinked_claims', fill: { open, over, currency: cur } };
    else note = { code: 'payback_unlinked_person', fill: { person: top.who, count: items.length, open, over, currency: cur } };
  } else if (row.category === CLAIMS && p.type === 'expense') {
    note = { code: 'claim_spend', fill: {} };
  }
  return { row, note };
}

// ── "Far above your usual" (design.md §6.2; the watch asks first) ──
// "coffee five eighty" may arrive as "coffee 580". The usual amount is the
// median of the same type, currency and description (at least 3 rows in the
// last 180 days), else of the same type, currency and category (at least 5),
// else there is none and nothing is asked. Worked in cents; transfer legs are
// left out. Far above: at least 5 times the usual AND at least 30 more.
const cents = n => Math.round(Number(n) * 100);
function medianCents(xs) {   // even count: the mean of the middle two, rounded
  const s = xs.map(cents).sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}
export function usualAmount(row, recent, home) {
  const same = (recent || []).filter(r => !r.transfer_group && r.type === row.type && (r.currency || home) === row.currency && Number.isFinite(+r.amount));
  const item = same.filter(r => norm(r.description) === norm(row.description));
  if (item.length >= 3) return { usual: medianCents(item.map(r => +r.amount)) / 100, basis: 'item' };
  const cat = same.filter(r => r.category === row.category);
  if (cat.length >= 5) return { usual: medianCents(cat.map(r => +r.amount)) / 100, basis: 'category' };
  return null;
}
export const farAbove = (amount, usual) => cents(amount) >= 5 * cents(usual) && cents(amount) - cents(usual) >= 3000;
