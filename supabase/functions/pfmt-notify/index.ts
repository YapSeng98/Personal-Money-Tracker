// PFMT — pfmt-notify
//
// Sends budget and bill alerts to Telegram. Two ways in, one body of logic:
//
//   • With a signed-in user's JWT — the app calls this right after an expense is
//     recorded, and from the "Send test message" / "Check my alerts now" buttons
//     in Settings. Scope is that one user.
//   • With the x-pfmt-cron-secret header — the daily pg_cron job (migration
//     010, 09:00 Singapore) calls it with no user present. Scope is every user
//     whose chat is linked and who has alerts switched on, split into shards
//     ({shard, shards} in the body) so each call stays well inside the
//     function's time limits however many people use PFMT.
//
// Alerts go only to the chat linked to the account in telegram_links (M-05):
// a chat id typed into preferences before M-05 is no longer read.
//
// The bot token lives only here, as an Edge Function secret. The app never holds
// it: a page served from GitHub Pages cannot keep a secret, and the token is
// shared across every user of the bot, so it belongs on the server side of the
// call. All the app stores is the chat id — an address, which on its own lets
// nobody send anything.
//
// Deploy:  supabase functions deploy pfmt-notify --no-verify-jwt
//   (--no-verify-jwt because the cron path authenticates with its own header
//    rather than a user token; the user path still verifies the JWT below, by
//    hand, before touching anything.)
//   The money rules are in ../_shared/shared-money-rules.js, which the deploy
//   bundles; pfmt-telegram imports it too, so after any change to the shared
//   rules redeploy BOTH functions.
//
// Secrets it needs:  TELEGRAM_BOT_TOKEN. The daily run's secret lives only in
//   Vault (migration 010 makes it there, and nobody ever sees it); the header
//   is checked against it by public.pfmt_cron_secret_ok, which only the
//   service role may call. PFMT_CRON_SECRET is no longer read.
// Needs migration 012 (telegram_links, pfmt_usage); the daily run needs 010.
// See TELEGRAM_SETUP.md for the one-time setup.

// The money maths, copied verbatim from index.html — see that file's
// "PFMT SHARED MONEY RULES" block, and tools/sync-shared-rules.js.
import {
  pfmtPrevMonth, pfmtBudgetAlerts, pfmtBillsToRemind, pfmtSpendTrends, pfmtCategoryLabel,
  pfmtCategorySpentTo, pfmtLateWindow
} from '../_shared/shared-money-rules.js';
// A category as the app shows it: an expense under Investment reads
// "Investment costs" (B-37). Budgets and running-high are spending.
const spendLabel = (category: string) => pfmtCategoryLabel(category, 'expense', '') as string;

const SUPABASE_URL  = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY   = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ??
                      Deno.env.get('SUPABASE_SECRET_KEY') ?? '';
const BOT_TOKEN     = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
// Per-person limit (M-03): calls from the app a day (one after each expense,
// plus Check my alerts now and Send test message). A heavy day is a few dozen.
const CHECKS_PER_DAY = 300;
// The daily run: users handled at once within one call, and the most shards.
const AT_ONCE = 4, MAX_SHARDS = 16;

// The book is kept in Singapore time. The cron job fires on a UTC clock, and
// "today" there is still yesterday here for the first eight hours of it — which
// would have reminded about bills a day late, every day.
const TZ_OFFSET_MIN = 480;

const CORS = {
  'Access-Control-Allow-Origin' : '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-pfmt-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};


// ── plumbing ───────────────────────────────────────────────────────────────

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body),
    { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

// Service-role REST call. Bypasses RLS by design: the cron path has no user
// session to act as, and every query below is filtered by user_id explicitly.
async function db(path: string, init: RequestInit = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`,
               'Content-Type': 'application/json', ...(init.headers ?? {}) }
  });
  return res;
}
async function dbGet(path: string) {
  const res = await db(path);
  if (!res.ok) throw new Error(`${path} → ${res.status} ${await res.text()}`);
  return await res.json();
}
// Every row, a page at a time. Supabase returns at most 1,000 rows a request
// whatever is asked for, so one request silently dropped the rest of a busy
// book — and the alert disagreed with the budget card. The app pages the same
// way (fetchAllTxns in index.html). Stops on an empty page, not a short one:
// a server cap below the page size would make every page look short.
const PAGE = 1000;
async function dbGetAll(path: string) {
  const all: unknown[] = [];
  for (let n = 0; n < 500; n++) {
    const rows = await dbGet(`${path}&limit=${PAGE}&offset=${all.length}`) as unknown[];
    if (!rows.length) return all;
    all.push(...rows);
  }
  throw new Error(`${path.split('?')[0]} → more than ${500 * PAGE} rows`);
}

// 'YYYY-MM' of the month after, on the string (see pfmtPrevMonth).
function nextMonth(ym: string) {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

// Escapes for Telegram's HTML parse mode. Bill names and categories are typed by
// the user, and an unescaped "&" or "<" makes Telegram reject the whole message.
function esc(s: unknown) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const CUR_SYM: Record<string, string> = { SGD: 'S$', USD: 'US$', AUD: 'A$', MYR: 'RM' };
function money(n: number, cur: string) {
  return (CUR_SYM[cur] ?? cur + ' ') +
    Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function todayInTz() {
  return new Date(Date.now() + TZ_OFFSET_MIN * 60000).toISOString().slice(0, 10);
}

// The daily run's header, checked against the secret in Vault (migration
// 010). Only a 64-hex header is even asked about. The comparison is done in
// the database on SHA-256 digests, so its time says nothing about the secret.
async function isCronCall(header: string) {
  if (!/^[0-9a-f]{64}$/.test(header)) return false;
  const res = await db('rpc/pfmt_cron_secret_ok', { method: 'POST', body: JSON.stringify({ candidate: header }) });
  if (!res.ok) { console.error('pfmt-notify cron check:', res.status); return false; }
  return (await res.json()) === true;
}

// One more use of a limited thing; returns the count so far (migration 012).
// A counter that can't be reached (logged) never stops anyone.
async function countUse(subject: string, kind: string, bucket: string): Promise<number> {
  try {
    const res = await db('rpc/pfmt_count_use', { method: 'POST', body: JSON.stringify({ p_subject: subject, p_kind: kind, p_bucket: bucket }) });
    if (!res.ok) throw new Error(`pfmt_count_use → ${res.status}`);
    return Number(await res.json()) || 0;
  } catch (e) { console.error('pfmt-notify usage:', e); return 0; }
}

// Runs `work` over `items`, at most `n` at a time.
async function pool<T>(items: T[], n: number, work: (x: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}

// Telegram's own refusal ("chat not found") is the one error worth showing
// the person as it is; anything else is logged and answered in plain words.
class TelegramError extends Error {}

async function sendTelegram(chatId: string, text: string, retried = false): Promise<unknown> {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body   : JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML',
                              disable_web_page_preview: true })
  });
  const body = await res.json().catch(() => ({}));
  // Too many messages at once (the daily run, many users): Telegram says how
  // long to wait. Wait once, up to 5 seconds, then try again.
  const wait = Number(body?.parameters?.retry_after);
  if (res.status === 429 && !retried && wait > 0 && wait <= 5) {
    await new Promise(r => setTimeout(r, wait * 1000));
    return await sendTelegram(chatId, text, true);
  }
  if (!res.ok || body.ok === false) {
    // Telegram's own description is far more useful than the status code —
    // "chat not found" means the user never messaged the bot, which is the
    // single most common thing to get wrong during setup.
    throw new TelegramError(body.description ?? `telegram HTTP ${res.status}`);
  }
  return body;
}

// Claims one alert before it is sent. The primary key on notifications_sent does
// the work: a second attempt at the same key collides, which is how "once per
// month" is enforced even if two runs overlap. Returns false when it was already
// claimed, meaning this alert has already gone out.
async function claim(userId: string, kind: string, key: string) {
  const res = await db('notifications_sent', {
    method : 'POST',
    headers: { Prefer: 'return=minimal' },
    body   : JSON.stringify({ user_id: userId, kind, dedupe_key: key })
  });
  if (res.status === 409) return false;         // already sent
  if (!res.ok) throw new Error(`claim → ${res.status} ${await res.text()}`);
  return true;
}
async function unclaim(userId: string, kind: string, key: string) {
  await db(`notifications_sent?user_id=eq.${userId}&kind=eq.${kind}` +
           `&dedupe_key=eq.${encodeURIComponent(key)}`, { method: 'DELETE' });
}

// ── the work, for one user ─────────────────────────────────────────────────

type Pref = {
  user_id: string; currency: string;
  notify_budget: boolean; notify_bills: boolean; bill_lead_days: number;
  display_name: string | null;
};
const PREF_COLS = 'user_id,currency,notify_budget,notify_bills,bill_lead_days,display_name';

// Opens every message. Skipped entirely when no display name is set — "Dear ,"
// reads worse than no greeting at all.
function greeting(name: string | null | undefined) {
  const n = (name ?? '').trim();
  return n ? `Dear ${esc(n)},\n\n` : '';
}

// "17 Sep 2026" — the day the message is about, read the way a person reads a date.
function dateLabel(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${d} ${MON[m - 1]} ${y}`;
}

// `scope` says who is asking, because the three callers want different things:
//   'expense' — the app, right after an expense was saved. Only that expense's
//               category is checked, and it alerts EVERY time it is at or past its
//               alert amount, so each new expense shows the updated total.
//   'manual'  — the "Check my alerts now" button. Every budget and every bill.
//   'cron'    — the daily run. Bills only: budget alerts ride on spending, and a
//               daily run repeating an over-budget message every morning would be
//               noise with no new expense behind it.
type Scope = { kind: 'expense' | 'manual' | 'cron'; category?: string; currency?: string };

// `chat` is the chat linked to this user (telegram_links), never one typed.
async function runForUser(pref: Pref, chat: string, mode: string, today: string, month: string,
                          scope: Scope = { kind: 'manual' }) {
  if (!chat) return { sent: 0, skipped: 'not linked' };
  const fallbackCur = pref.currency || 'SGD';

  if (mode === 'test') {
    await sendTelegram(chat, greeting(pref.display_name) +
      '✅ <b>PFMT is connected.</b>\nBudget alerts and bill reminders will arrive here.');
    return { sent: 1 };
  }

  // Rollover looks at the previous month, so the window starts there.
  // Three months before this one: last month for budget rollover, all three
  // for "running high", which sets this month against their average.
  const from = pfmtPrevMonth(pfmtPrevMonth(pfmtPrevMonth(month))) + '-01';
  const [txnRows, budgetRows, billRows] = await Promise.all([
    // recurring_source: a row added by Repeat never pays a bill (pfmtMatchBills).
    // is_recurring: the repeat's own row; with recurring_source it marks a row
    // "fixed", which the running-high guard leaves out (v2.8, G5).
    // notes: the shared rules tell an old balance correction ("Balance updated
    // to …") from real spending by its note, as the page does (B-36).
    dbGetAll(`transactions?user_id=eq.${pref.user_id}&date=gte.${from}` +
             `&select=id,type,amount,description,category,account,date,currency,transfer_group,recurring_source,is_recurring,notes&order=date.desc,id.asc`),
    dbGet(`budgets?user_id=eq.${pref.user_id}&select=id,category,amount,alert_amount,currency,rollover,created_at`),
    dbGet(`bills?user_id=eq.${pref.user_id}&select=id,name,amount,currency,category,account,due_day,amount_varies,is_active,created_at`)
  ]);

  // Into the shape the shared rules expect — the same shape the page holds in
  // state.transactions, so the maths below is the page's maths exactly.
  const txns = (txnRows as Record<string, unknown>[]).map(t => ({
    id: t.id, type: t.type, amount: +(t.amount as number),
    description: t.description, category: t.category, account: t.account,
    date: t.date as string, currency: t.currency, transferGroup: t.transfer_group || '',
    recurringSource: t.recurring_source || '', isRecurring: !!t.is_recurring, notes: t.notes || ''
  }));
  // When a budget or bill was set up, as the day it was in Singapore: the
  // shared rules give no roll over from, and no "missed" bill in, a month
  // before that (B-10, B-11). The runtime's clock is UTC, so the stored time
  // is turned into the Singapore date here, the form pfmtSetUpMonth takes as
  // is; 00:30 on 1 Sep in Singapore is still 31 Aug in UTC.
  const setUp = (at: unknown) => {
    const ms = Date.parse(String(at ?? ''));
    return Number.isFinite(ms) ? new Date(ms + TZ_OFFSET_MIN * 60000).toISOString().slice(0, 10) : '';
  };
  const budgets = (budgetRows as Record<string, unknown>[]).map(b => ({
    id: b.id, category: b.category, amount: +(b.amount as number),
    // An amount in the budget's own currency, not a percentage — see
    // pfmtAlertAt() in _shared/shared-money-rules.js.
    alertAmount: +(b.alert_amount as number) || 0, currency: b.currency, rollover: !!b.rollover,
    createdAt: setUp(b.created_at)
  }));
  const bills = (billRows as Record<string, unknown>[]).map(b => ({
    id: b.id, name: b.name, amount: +(b.amount as number), currency: b.currency,
    category: b.category, account: b.account || '', dueDay: (b.due_day as number) || 1,
    amountVaries: !!b.amount_varies, isActive: b.is_active !== false, createdAt: setUp(b.created_at)
  }));

  // Claim first, send after: anything claimed here is in the message, and if the
  // send fails every claim is released so the next run tries again.
  // Every line remembers its currency, because the message is laid out in one
  // section per currency — SGD and MYR are never mixed in one list, the same rule
  // the app follows everywhere else.
  const lines: Array<{ cur: string; text: string }> = [];
  const claimed: Array<[string, string]> = [];
  // What was due to be said but already had been this month. Reported back so
  // the app can say "already told you about Health" rather than the false
  // "nothing is over its threshold" — which is what it said before.
  const already: string[] = [];

  // The expense path leads with the budget that was just spent in, then lists
  // every other budget already at or past its alert amount underneath it.
  let justNow: { cur: string; text: string } | null = null;

  // Budget alerts are NOT limited to once a month. The user asked for every
  // expense that lands in a category at or past its alert amount to say so, with
  // the new total — so there is no claim here. Only the category that actually
  // changed decides whether a message goes out: a Transport expense that stays
  // under its alert sends nothing, even while Health is over.
  if (pref.notify_budget && scope.kind !== 'cron') {
    const alerts = pfmtBudgetAlerts(budgets, txns, month, fallbackCur)
      // Over budget before merely past the alert amount, within each currency.
      .sort((x, y) => (x.level === 'over' ? 0 : 1) - (y.level === 'over' ? 0 : 1));
    // A budget counts the whole month (Ruling 1): money booked for later this
    // month uses up its room. The line says how much of the figure that is.
    const later = (a: typeof alerts[number], cur: string) => {
      const soFar = pfmtCategorySpentTo(txns, a.budget.category, cur, month, Number(today.slice(8, 10)), fallbackCur);
      const c = Math.round(a.spent * 100) - Math.round(soFar * 100);
      return month === today.slice(0, 7) && c > 0 ? ` (${money(c / 100, cur)} of it scheduled)` : '';
    };
    const budgetLine = (a: typeof alerts[number], cur: string) => a.level === 'over'
      ? `🔴 <b>${esc(spendLabel(a.budget.category))}</b> is over budget — ${money(a.spent, cur)} of ${money(a.limit, cur)} (${money(a.spent - a.limit, cur)} over)${later(a, cur)}`
      : `🟠 <b>${esc(spendLabel(a.budget.category))}</b> has passed ${money(a.at, cur)} — ${money(a.spent, cur)} of ${money(a.limit, cur)}, ${money(a.limit - a.spent, cur)} left${later(a, cur)}`;
    const isJustSpent = (a: typeof alerts[number]) =>
      a.budget.category === scope.category &&
      (a.budget.currency || fallbackCur) === (scope.currency || fallbackCur);

    const hit = scope.kind === 'expense' ? alerts.find(isJustSpent) : undefined;
    if (scope.kind === 'manual' || hit) {
      if (hit) {
        const cur = hit.budget.currency || fallbackCur;
        justNow = { cur, text: budgetLine(hit, cur) };
      }
      for (const a of alerts) {
        if (a === hit) continue;
        const cur = a.budget.currency || fallbackCur;
        lines.push({ cur, text: budgetLine(a, cur) });
      }
    }
  }

  // Bills keep their limit — once as they approach, once if they go unpaid —
  // or the daily run would repeat the same bill every morning. And they are not
  // checked on the expense path: saving a coffee should not announce the rent.
  if (pref.notify_bills && scope.kind !== 'expense') {
    const lead = Number.isFinite(pref.bill_lead_days) ? pref.bill_lead_days : 3;
    // This month's bills, and next month's that fall inside the lead days — rent
    // due on the 1st is worth a word on the 29th, as the app's Next 14 days shows.
    // The claim key carries the month the bill is due in, so the reminder sent
    // on the 29th is the same one the 1st would send, and goes out once.
    type Remind = { bill: { id: string; name: string; amount: number; currency: string; amountVaries: boolean }; due: string; days: number };
    const remind = (m: string) => pfmtBillsToRemind(bills, txns, m, today, lead, fallbackCur) as Remind[];
    const next = nextMonth(month), prev = pfmtPrevMonth(month);
    // Ruling 3 (S6): in the first 7 days of a month, last month's bills still
    // unpaid are late, not lost. A bill due on its month's last day can only be
    // late in the next month. One overdue line each: the key carries the bill's
    // own month, so it is never sent twice. Paused bills and months before the
    // bill was set up are left out (pfmtBillsToRemind); from the 8th it is Missed.
    const due  = [
      ...(pfmtLateWindow(prev, today) ? remind(prev).filter(d => d.days < 0).map(d => ({ ...d, month: prev })) : []),
      ...remind(month).map(d => ({ ...d, month })),
      ...remind(next).filter(d => d.days >= 0).map(d => ({ ...d, month: next }))
    ].sort((a, b) => a.days - b.days);
    for (const d of due) {
      const cur   = d.bill.currency || fallbackCur;
      // Two levels, so a bill gets one heads-up before it is due and one more
      // if it actually goes unpaid — but never a message a day.
      const level = d.days < 0 ? 'overdue' : 'due';
      const key   = `${d.bill.id}|${d.month}|${level}`;
      if (!await claim(pref.user_id, 'bill', key)) {
        already.push(`${d.bill.name} (${level === 'overdue' ? 'late' : 'due'})`);
        continue;
      }
      claimed.push(['bill', key]);
      const when = d.days < 0  ? `${-d.days} day${d.days === -1 ? '' : 's'} late`
                 : d.days === 0 ? 'due today'
                 : `due in ${d.days} day${d.days === 1 ? '' : 's'}`;
      const amt  = d.bill.amountVaries ? `~${money(d.bill.amount, cur)}` : money(d.bill.amount, cur);
      lines.push({ cur, text: `${d.days < 0 ? '🔴' : '📅'} <b>${esc(d.bill.name)}</b> ${amt} — ${when} (${d.due})` });
    }
  }

  // Running high: a category well above its usual (pfmtSpendTrends, the same
  // rule as the Monthly Review). Sent once a month per category by the daily
  // run, and shown again by a manual check; never after an expense, and not
  // before the 7th, when a few days of a month say little.
  if (pref.notify_budget && scope.kind !== 'expense') {
    const day = Number(today.slice(8, 10));
    if (day >= 7) {
      // The bills let the shared rule find the fixed rows (bill-ticked or from a
      // repeat), which G5 leaves out of a month in progress, with any single row
      // of half the category's usual month: rent on the 1st is never "running high".
      for (const x of pfmtSpendTrends(txns, month, day, fallbackCur, bills).filter((x: { high: boolean }) => x.high)) {
        const key = `${month}|${x.currency}|${x.category}`;
        if (scope.kind === 'cron') {
          if (!await claim(pref.user_id, 'trend', key)) { already.push(`${spendLabel(x.category)} running high`); continue; }
          claimed.push(['trend', key]);
        }
        lines.push({ cur: x.currency, text: `📈 <b>${esc(spendLabel(x.category))}</b> is running high — ${money(x.now, x.currency)} so far, usually ${money(x.usual, x.currency)} by now (▲${x.pct}%)` });
      }
    }
  }

  if (!lines.length && !justNow) return { sent: 0, already };

  // Dear YC,
  //
  // PFMT - 17 Sep 2026
  //
  // SGD
  // 🟠 Health has passed …
  //
  // MYR
  // 🟠 Food & Drink has passed …
  //
  // The book's own currency leads; any others follow alphabetically. After an
  // expense, the budget it just hit comes first under "Just now", and the rest
  // follow under "Also past their alert" in the same per-currency sections.
  const byCur = new Map<string, string[]>();
  for (const l of lines) {
    if (!byCur.has(l.cur)) byCur.set(l.cur, []);
    byCur.get(l.cur)!.push(l.text);
  }
  const curs = [...byCur.keys()].sort((a, b) =>
    a === fallbackCur ? -1 : b === fallbackCur ? 1 : a.localeCompare(b));
  const sections = curs.map(c => [`<b>${esc(c)}</b>`, ...byCur.get(c)!].join('\n'));
  if (justNow) {
    if (sections.length) sections.unshift('<b>Also past their alert</b>');
    sections.unshift(`<b>Just now · ${esc(justNow.cur)}</b>\n${justNow.text}`);
  }
  const message = greeting(pref.display_name) +
    `<b>PFMT - ${dateLabel(today)}</b>\n\n` + sections.join('\n\n');
  try {
    await sendTelegram(chat, message);
  } catch (e) {
    // Nothing was delivered, so nothing should count as said.
    for (const [kind, key] of claimed) await unclaim(pref.user_id, kind, key);
    throw e;
  }
  return { sent: lines.length + (justNow ? 1 : 0), already };
}

// ── entry point ────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST')    return json({ error: 'POST only' }, 405);
  if (!BOT_TOKEN)               return json({ error: 'TELEGRAM_BOT_TOKEN is not set on this function' }, 500);
  if (!SERVICE_KEY)             return json({ error: 'service role key missing from the function environment' }, 500);

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const mode = body.mode === 'test' ? 'test' : 'check';

  const cronHeader = req.headers.get('x-pfmt-cron-secret') ?? '';

  try {
    // ── cron: every linked user who asked for alerts, in this shard ──
    if (cronHeader && await isCronCall(cronHeader)) {
      const today = todayInTz();
      const month = today.slice(0, 7);
      const shards = Math.min(MAX_SHARDS, Math.max(1, Math.floor(Number(body.shards)) || 1));
      const shard = Math.floor(Number(body.shard)) || 0;
      if (shard < 0 || shard >= shards) return json({ error: 'shard out of range' }, 400);
      // A user's shard is the first hex digit of their id: fixed, so a user
      // is in exactly one shard of every run.
      const shardOf = (id: string) => (parseInt(id[0], 16) || 0) % shards;
      const links = (await dbGetAll('telegram_links?chat_id=not.is.null&select=user_id,chat_id&order=user_id.asc') as { user_id: string; chat_id: string }[])
        .filter(l => shardOf(l.user_id) === shard);
      const chatOf = new Map(links.map(l => [l.user_id, l.chat_id]));
      const prefs: Pref[] = [];
      for (let i = 0; i < links.length; i += 100) {
        prefs.push(...await dbGet(`preferences?user_id=in.(${links.slice(i, i + 100).map(l => l.user_id).join(',')})` +
                                  `&or=(notify_budget.eq.true,notify_bills.eq.true)&select=${PREF_COLS}`) as Pref[]);
      }
      let sent = 0;
      const failures: string[] = [];
      await pool(prefs, AT_ONCE, async p => {
        // One user's bad chat must not stop everybody else's alerts. (The
        // count is added after the await: `sent += await …` would read `sent`
        // first and lose what other users added meanwhile.)
        try { const r = await runForUser(p, chatOf.get(p.user_id) ?? '', 'check', today, month, { kind: 'cron' }); sent += r.sent; }
        catch (e) { console.error('pfmt-notify cron:', p.user_id, e); failures.push(`${p.user_id}: ${(e as Error).message}`); }
      });
      // Usage counts older than a week are of no more use (shard 0 clears them).
      if (shard === 0) {
        const week = new Date(Date.now() + TZ_OFFSET_MIN * 60000 - 7 * 86400000).toISOString().slice(0, 10);
        const res = await db(`pfmt_usage?bucket=lt.${week}`, { method: 'DELETE' });
        if (!res.ok) console.error('pfmt-notify usage clean-up:', res.status);
      }
      return json({ ok: true, shard, shards, users: prefs.length, sent, failures });
    }

    // ── user: verify the JWT, then act only for that user ──
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'Not signed in' }, 401);
    const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: auth, apikey: SERVICE_KEY }
    });
    if (!who.ok) return json({ error: 'Session is not valid' }, 401);
    const user = await who.json();
    if (!user?.id) return json({ error: 'Session is not valid' }, 401);

    if (await countUse(user.id, 'notify', todayInTz()) > CHECKS_PER_DAY) {
      // `limit` is the number the app's message shows (batch3-m-wording.md §7).
      return json({ error: `That's ${CHECKS_PER_DAY} alert checks today, the most for one day. Alerts work again tomorrow.`, limit: CHECKS_PER_DAY }, 429);
    }
    const [prefs, links] = await Promise.all([
      dbGet(`preferences?user_id=eq.${user.id}&select=${PREF_COLS}`) as Promise<Pref[]>,
      dbGet(`telegram_links?user_id=eq.${user.id}&chat_id=not.is.null&select=chat_id`) as Promise<{ chat_id: string }[]>
    ]);
    if (!prefs.length) return json({ error: 'No preferences row for this account' }, 400);
    if (!links.length) return json({ error: "Telegram isn't linked. In Settings → Alerts, tap Link Telegram." }, 409);

    // The browser knows the user's real local date; trust it when it looks like
    // one, and fall back to the book's timezone when it does not.
    const today = /^\d{4}-\d{2}-\d{2}$/.test(String(body.today)) ? String(body.today) : todayInTz();
    const month = /^\d{4}-\d{2}$/.test(String(body.month)) ? String(body.month) : today.slice(0, 7);

    // The app names the category it just saved an expense in; the Settings
    // button names none and wants the full picture.
    const category = typeof body.category === 'string' ? body.category : '';
    const currency = typeof body.currency === 'string' ? body.currency : '';
    const scope: Scope = category
      ? { kind: 'expense', category, currency }
      : { kind: 'manual' };
    const r = await runForUser(prefs[0], links[0].chat_id, mode, today, month, scope);
    return json({ ok: true, ...r });
  } catch (e) {
    // The detail (a query path, a database message) goes to the log, not to
    // the person: they get Telegram's own reason, or a plain sentence.
    console.error('pfmt-notify:', e);
    return json({ error: e instanceof TelegramError ? (e as Error).message
                       : 'The alert check failed on the server, so nothing was sent. Try again in a minute.' }, 500);
  }
});
