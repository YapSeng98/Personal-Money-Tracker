// PFMT — pfmt-telegram: the parts that read a message and choose an account
// and category. Plain JavaScript with no Deno or network, so the tests run it
// under Node exactly as the function runs it.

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
//   { problem: 'hint-other-currency', named } — the account named is in another currency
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
    if (h && named && !byHint(inCur)) return { problem: 'hint-other-currency', named };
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

// Compares two secrets in a time that doesn't depend on where they differ.
export function sameSecret(a, b) {
  a = String(a ?? ''); b = String(b ?? '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// The secret Telegram sends back with every update, derived from the
// project's service key (always set, never sent anywhere), so there is no new
// secret to set.
export async function webhookSecret(base) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(base), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('pfmt-telegram-webhook'));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

export const QUICK_ADD_NOTE = 'Added from Telegram';

// ── Link Telegram (M-05) ──
// The code Settings shows: 8 characters from 32 that can't be misread (no I,
// O, 0 or 1), always with a letter and a digit, so a word like "GRABTAXI" is
// never taken for one. 32^8 is about 10^12, and the function allows a chat
// only a few tries an hour, so guessing one is hopeless.
export const LINK_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LINK_CODE = /^([A-HJ-NP-Z2-9]{4})[-\s]?([A-HJ-NP-Z2-9]{4})$/;
const hasBoth = c => /[A-Z]/.test(c) && /[2-9]/.test(c);
export function newLinkCode() {
  for (;;) {
    // 256 is a multiple of 32, so each character is equally likely.
    const code = [...crypto.getRandomValues(new Uint8Array(8))].map(b => LINK_ALPHABET[b & 31]).join('');
    if (hasBoth(code)) return code;
  }
}
// A code in a message: "/start ABCD2345" (the Open the bot button), or the
// code typed alone, with or without the dash ("abcd-2345"). Returns
// { code, start } (code '' for "/start" with no code), or null.
export function readLinkCode(text) {
  const t = String(text ?? '').trim();
  const start = t.match(/^\/start(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  const body = (start ? start[1] || '' : t).trim().toUpperCase();
  const m = body.match(LINK_CODE);
  if (m && hasBoth(m[1] + m[2])) return { code: m[1] + m[2], start: !!start };
  return start ? { code: '', start: true } : null;
}
// Only this is stored, never the code itself.
export async function linkCodeHash(code) {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(code)));
  return [...new Uint8Array(sum)].map(b => b.toString(16).padStart(2, '0')).join('');
}
