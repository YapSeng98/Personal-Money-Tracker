// PFMT — pfmt-telegram
//
// Quick add from Telegram: message the PFMT bot "lunch 12.50" or "grab 18.40
// maybank" and the transaction is logged in your book; "undo" takes the last
// one back; "help" explains. Three ways in:
//
//   • From Telegram (the bot's webhook). Every update carries the secret set
//     when the webhook was registered (X-Telegram-Bot-Api-Secret-Token); one
//     without it is refused. The chat is matched to the account it is linked
//     to in telegram_links (M-05). A chat that isn't linked is told how to
//     link it, and nothing is written. A link code sent from a private chat
//     links that chat to the account that asked for the code.
//   • From the app, with the signed-in user's token and {action: 'link-code'}:
//     a new one-time code for Settings → Alerts → Link Telegram (10 minutes,
//     works once; a new code replaces the old one).
//   • {action: 'register-webhook'} with the project's service key as the
//     bearer: registers this function as the bot's webhook. Run once by the
//     System Designer at L-03, never from the app (M-05 (4)).
//
// Deploy:  supabase functions deploy pfmt-telegram --no-verify-jwt
//   It imports ../_shared/shared-money-rules.js (the "Investment costs"
//   label), Supabase's layout for shared code, which the deploy bundles; after
//   any change to the shared rules redeploy BOTH functions.
//   (Telegram sends no Supabase token; the webhook secret, and the user's or
//    service token checked below by hand, are what guard it.)
//   Needs migration 012 (telegram_links, telegram_link_codes, pfmt_usage).
// Secrets: TELEGRAM_BOT_TOKEN (the one pfmt-notify uses). The secret Telegram
//   sends back with each update is derived from the project's own service
//   key, which never leaves Supabase, so there is nothing new to set. (If that
//   key is ever rotated, register the webhook again.) PFMT_OWNER_IDS is no
//   longer read and can be removed.

import { pfmtCategoryLabel } from '../_shared/shared-money-rules.js';
import { parseQuickAdd, pickAccount, chooseCategory, topUpInto, withdrawalFrom, owedItems, findOwed, sameSecret, webhookSecret, QUICK_ADD_NOTE, CLAIMS,
         newLinkCode, readLinkCode, linkCodeHash } from './parse.js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY') ?? '';
const BOT_TOKEN    = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const TZ_OFFSET_MIN = 480;   // the book is kept in Singapore time
// Finance, S-02: money in from someone is a payback only when it is at most
// this many times what they owe (a round-up or a small extra is still them
// paying you back; much more is something else, so it stays income).
const PAYBACK_CAP = 1.25;
// Finance, S-07: an amount this close to what is open in another currency
// (and not to what is open in the home one) is probably that debt, so the bot
// asks rather than book it in the home currency.
const NEAR = 0.02;
// Per-person limits (M-03), counted in pfmt_usage by Singapore day or hour.
// Each sits far above real use: a heavy day of quick add is a few dozen
// messages.
const LIMITS = {
  quickAdd : 200,   // messages a day from a linked chat
  linkCodes: 20,    // new link codes a day per account
  linkTries: 10     // link codes tried per chat per hour, right or wrong
};
const CODE_MINUTES = 10;

const CORS = {
  'Access-Control-Allow-Origin' : '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const SYM: Record<string, string> = { SGD: 'S$', USD: 'US$', AUD: 'A$', MYR: 'RM', USDT: 'USDT ' };
const money = (n: number, cur: string) => (SYM[cur] ?? cur + ' ') +
  Number(n).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date(Date.now() + TZ_OFFSET_MIN * 60000).toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() + TZ_OFFSET_MIN * 60000 - n * 86400000).toISOString().slice(0, 10);

async function db(path: string, init: RequestInit = {}) {
  return await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) }
  });
}
async function dbGet(path: string) {
  const res = await db(path);
  if (!res.ok) throw new Error(`${path.split('?')[0]} → ${res.status}`);
  return await res.json();
}
// Every row, a page at a time: Supabase returns at most 1,000 per request.
// Stops on an empty page, not a short one (a lower server cap would make
// every page look short).
async function dbGetAll(path: string, page = 1000) {
  const all: unknown[] = [];
  for (let n = 0; n < 200; n++) {
    const rows = await dbGet(`${path}&limit=${page}&offset=${all.length}`) as unknown[];
    if (!rows.length) return all;
    all.push(...rows);
  }
  throw new Error(`${path.split('?')[0]} → more than ${200 * page} rows`);
}
async function reply(chatId: string, text: string) {
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true })
  });
}

const HELP = [
  '<b>Quick add to PFMT</b>',
  'Send what and how much, e.g.',
  '• <code>lunch 12.50</code>',
  '• <code>grab 18.40 maybank</code> (an account after the amount)',
  '• <code>RM25 nasi lemak</code> or <code>lunch 25 usd</code> (in an account in that currency)',
  '• <code>salary 4000</code>, <code>dbs dividend 120</code> or <code>+4000</code> for money in (a + always means money in)',
  '• <code>got 46 from alex</code>: a payback if Alex owes you about that much, otherwise income',
  '• <code>got 120 reimbursement</code> for a claim paid back, <code>taxi claim 18.40</code> for spending to claim',
  'The category and account are taken from what you entered before for the same thing.',
  'Send <code>undo</code> to remove the last one added here.'
].join('\n');

// ── Link Telegram (M-05) ──
// Bot replies, wording from pfmt-uiux (batch3-m-wording.md §6c). Once a chat
// is linked they follow the account's language; before that there is no
// account to ask, so English comes first and Chinese on the next line.
const T = {
  linked   : ['Linked to PFMT. Send <code>lunch 12.50</code> to add an expense.', '已关联到 PFMT。发送 <code>lunch 12.50</code> 即可记一笔支出。'],
  moved    : ['Linked to PFMT. The account this chat was linked to before is no longer linked.', '已关联到 PFMT。此聊天之前关联的账户已解除关联。'],
  notLinked: ["This chat isn't linked to PFMT. In PFMT, open Settings → Alerts → Link Telegram.", '此聊天尚未关联 PFMT。请在 PFMT 中打开 设置 → 提醒 → 关联 Telegram。'],
  badCode  : ["That code didn't work: it may have expired or been used. In PFMT, open Settings → Alerts → Link Telegram for a new one.",
              '验证码无效：可能已过期或已使用。请在 PFMT 中打开 设置 → 提醒 → 关联 Telegram 获取新验证码。'],
  // §6d.
  private  : ['Send the code in a private chat with the bot, not in a group.', '请在与机器人的私聊中发送验证码，不要在群组里发送。'],
  tries    : ['Too many tries. Wait {m} {minutes} and try again.', '尝试次数过多。请等待 {m} 分钟后再试。'],
  failed   : ["Couldn't link this chat. In PFMT, get a new code and send it again.", '未能关联此聊天。请在 PFMT 中获取新验证码，然后重新发送。'],
  // §7, for transactions.
  rowLimit : ["Not saved: you've reached the limit of {cap} transactions. Everything already saved is safe.", '未保存：你的交易已达 {cap} 条上限。已保存的内容不受影响。'],
  dayLimit : ["You've reached today's limit of {n} messages to the bot, so nothing was added. Add it in PFMT, or send it again tomorrow.",
              '你今天发给机器人的消息已达 {n} 条上限，因此没有添加任何内容。请在 PFMT 中添加，或明天再发送。']
};
type Lang = 'en' | 'zh' | 'both';
const say = (key: keyof typeof T, lang: Lang, fill: Record<string, string | number> = {}) => {
  const [en, zh] = T[key].map(x => x.replace(/\{(\w+)\}/g, (_, k) => String(fill[k] ?? '')));
  return lang === 'zh' ? zh : lang === 'en' ? en : `${en}\n${zh}`;
};
type Me = { uid: string; home: string; lang: Lang };
const nowSgt = () => new Date(Date.now() + TZ_OFFSET_MIN * 60000).toISOString();   // "2026-12-08T09:41…", Singapore

// The account a chat is linked to, with its home currency and language.
async function linkedTo(chatId: string): Promise<Me | null> {
  const links = await dbGet(`telegram_links?chat_id=eq.${encodeURIComponent(chatId)}&select=user_id`) as { user_id: string }[];
  if (!links.length) return null;
  return await account(links[0].user_id);
}
async function account(uid: string): Promise<Me> {
  const prefs = await dbGet(`preferences?user_id=eq.${uid}&select=currency,language`) as { currency?: string; language?: string }[];
  return { uid, home: prefs[0]?.currency || 'SGD', lang: prefs[0]?.language === 'zh' ? 'zh' : 'en' };
}

// One more use of a limited thing; returns the count so far. A counter that
// can't be reached (logged) never stops anyone: the limit is a guard against
// abuse, not a lock.
async function countUse(subject: string, kind: string, bucket: string): Promise<number> {
  try {
    const res = await db('rpc/pfmt_count_use', { method: 'POST', body: JSON.stringify({ p_subject: subject, p_kind: kind, p_bucket: bucket }) });
    if (!res.ok) throw new Error(`pfmt_count_use → ${res.status}`);
    return Number(await res.json()) || 0;
  } catch (e) { console.error('pfmt-telegram usage:', e); return 0; }
}

// A code sent from a chat. Only private chats can be linked, so a code
// pasted in a group links nobody; and a chat gets LIMITS.linkTries an hour,
// right or wrong. The rest is one transaction in the database
// (pfmt_link_chat, migration 012): the code is used up only while fresh, a
// chat another account held moves (that account keeps a row with no chat and
// moved_at set, M-05 (2)), and the code's account gets the chat. If any step
// fails nothing changes and the code still works.
async function useCode(chatId: string, chatType: string, code: string):
    Promise<{ me?: Me; moved?: boolean; refused?: 'tries' | 'private' | 'bad' | 'failed'; minutes?: number }> {
  const now = nowSgt();
  if (await countUse(`chat:${chatId}`, 'link-try', now.slice(0, 13)) > LIMITS.linkTries) {
    return { refused: 'tries', minutes: 60 - Number(now.slice(14, 16)) };
  }
  if (chatType !== 'private') return { refused: 'private' };
  const res = await db('rpc/pfmt_link_chat', { method: 'POST', body: JSON.stringify({ p_code_hash: await linkCodeHash(code), p_chat_id: chatId }) });
  if (!res.ok) { console.error('pfmt-telegram link:', res.status, await res.text().catch(() => '')); return { refused: 'failed' }; }
  const out = await res.json() as { linked_user: string; moved: boolean }[];
  if (!out.length) return { refused: 'bad' };
  return { me: await account(out[0].linked_user), moved: !!out[0].moved };
}

// Who is calling from the app: the signed-in user behind the token, or null.
async function signedIn(req: Request): Promise<{ id: string } | null> {
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return null;
  const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: auth } });
  if (!who.ok) return null;
  const user = await who.json().catch(() => ({})) as { id?: string };
  return user.id ? { id: user.id } : null;
}

// The bot's @name, for the Open the bot link (asked once per instance).
let botName = '';
async function bot() {
  if (botName) return botName;
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getMe`);
  const out = await res.json().catch(() => ({})) as { result?: { username?: string } };
  return (botName = out.result?.username || '');
}

// {action: 'link-code'}: a new code for the signed-in account. Only its hash
// is kept; the code goes back to the app once, with the link that opens the
// bot and sends it ("/start CODE").
async function handleLinkCode(req: Request) {
  const user = await signedIn(req);
  if (!user) return json({ ok: false, error: 'Not signed in' }, 401);
  if (await countUse(user.id, 'link-code', today()) > LIMITS.linkCodes) {
    // `limit` is the number the app's message shows (batch3-m-wording.md §7).
    return json({ ok: false, error: `That's ${LIMITS.linkCodes} codes today, the most for one day. Try again tomorrow.`, limit: LIMITS.linkCodes }, 429);
  }
  for (let i = 0; i < 3; i++) {
    const code = newLinkCode() as string;
    const expiresAt = new Date(Date.now() + CODE_MINUTES * 60000).toISOString();
    const res = await db('telegram_link_codes?on_conflict=user_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: user.id, code_hash: await linkCodeHash(code), expires_at: expiresAt, created_at: new Date(Date.now()).toISOString() })
    });
    if (res.ok) {
      const name = await bot();
      return json({ ok: true, code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt, bot: name, url: name ? `https://t.me/${name}?start=${code}` : '' });
    }
    if (res.status !== 409) throw new Error(`telegram_link_codes → ${res.status}`);   // 409: the same hash as another account's code; try another
  }
  throw new Error('telegram_link_codes → no free code');
}

// {action: 'register-webhook'}, bearer = the project's service key: points
// the bot at this function, with the secret Telegram must send back.
async function handleRegister(req: Request) {
  const key = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!key || !sameSecret(key, SERVICE_KEY)) return json({ ok: false, error: 'forbidden' }, 403);
  const secret = await webhookSecret(SERVICE_KEY);
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/setWebhook`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: `${SUPABASE_URL}/functions/v1/pfmt-telegram`, secret_token: secret, allowed_updates: ['message'], drop_pending_updates: true })
  });
  const out = await res.json().catch(() => ({}));
  return out.ok ? json({ ok: true }) : json({ ok: false, error: out.description || `telegram ${res.status}` }, 502);
}

type Parsed = { type: string; amount: number; description: string; hint: string; currency?: string; person?: string;
                claim?: boolean; preferAccount?: string; ambiguous?: number[] };
type Account = { name: string; currency?: string; is_active?: boolean; type?: string };
type Owed = { txn: Record<string, unknown>; who: string; left: number; currency: string };
const round2 = (n: number) => Math.round(n * 100) / 100;
const KIND: Record<string, string> = { expense: 'Expense', income: 'Income', payback: 'Payback' };
const titled = (s: string) => s.replace(/(^|\s)\S/g, c => c.toUpperCase());
// The amount as it would be typed again: digits, no separators, and the
// currency mark if one was typed ("RM5000"); with cents if `cents`.
const retyped = (p: { amount: number; currency?: string }, cents = false) =>
  (p.currency ? (SYM[p.currency] ?? p.currency).trim() : '') + (Number.isInteger(p.amount) && !cents ? String(p.amount) : p.amount.toFixed(2));
// The "send this instead" line of a refusal: the first message that would
// really go through as meant, else no line rather than one that refuses
// again. (With an account named "Moomoo 2", "moomoo 2 fee 300" is two
// amounts, so "moomoo 2 fee 300.00" is offered: a figure with cents wins.)
const offer = (what: string, msgs: string[], ok: (p: Parsed) => boolean) => {
  const msg = msgs.find(m => { const p = parseQuickAdd(m) as Parsed | null; return !!p && !p.ambiguous && ok(p); });
  return msg ? `\nIf it's ${what}, send: <code>${esc(msg)}</code>` : '';
};
const listed = (xs: string[], last = 'and') => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${last} ${xs[xs.length - 1]}`;

// What the app lists as owed to this user (index.html owedItems, copied in
// parse.js). Only the rows that can matter are read: owed expenses, Claims,
// paybacks, and the expenses those paybacks point at, owed or not — the app
// counts a payback against its linked expense whenever that expense exists,
// so the server must know it exists too (else it would pay off a claim).
async function openOwed(uid: string, home: string): Promise<Owed[]> {
  const cols = 'id,type,amount,description,category,account,currency,date,owed_by,settles,transfer_group';
  const rows = await dbGetAll(`transactions?user_id=eq.${uid}&or=(owed_by.not.is.null,category.eq.${CLAIMS},type.eq.payback)` +
                              `&select=${cols}&order=date.desc,id.asc`) as Record<string, unknown>[];
  const have = new Set(rows.map(r => String(r.id)));
  const need = [...new Set(rows.filter(r => r.type === 'payback' && r.settles).map(r => String(r.settles)))]
    .filter(id => !have.has(id) && /^[0-9a-f-]{36}$/i.test(id));
  for (let i = 0; i < need.length; i += 100) {
    rows.push(...await dbGet(`transactions?user_id=eq.${uid}&id=in.(${need.slice(i, i + 100).join(',')})&select=${cols}`) as Record<string, unknown>[]);
  }
  const book = rows.map(r => ({ id: r.id, type: r.type, amount: +(r.amount as number), description: r.description, category: r.category,
                                account: r.account, currency: r.currency, date: r.date, owedBy: r.owed_by || '', settles: r.settles || '',
                                transferGroup: r.transfer_group || '' }));
  return owedItems(book, today(), home) as Owed[];
}

async function handleMessage(msg: { chat?: { id?: number | string; type?: string }; text?: string }) {
  const chatId = String(msg?.chat?.id ?? '');
  const text = String(msg?.text ?? '').trim();
  if (!chatId || !text) return json({ ok: true });
  const holder = await linkedTo(chatId);

  // A link code: "/start CODE" from the Open the bot button, or the code typed
  // alone. From a linked chat, a code-shaped message that matches no code is
  // read as quick add instead (it counts as a try all the same).
  const lc = readLinkCode(text) as { code: string; start: boolean } | null;
  if (lc?.code) {
    const out = await useCode(chatId, String(msg?.chat?.type ?? ''), lc.code);
    if (out.me) {
      await reply(chatId, say(out.moved ? 'moved' : 'linked', out.me.lang));
      return json({ ok: true, linked: true, moved: !!out.moved });
    }
    if (!holder || lc.start || out.refused !== 'bad') {
      const lang = holder ? holder.lang : 'both';
      await reply(chatId, out.refused === 'tries' ? say('tries', lang, { m: out.minutes ?? 60, minutes: out.minutes === 1 ? 'minute' : 'minutes' }) : say(out.refused === 'bad' ? 'badCode' : out.refused!, lang));
      return json({ ok: true, linked: false, refused: out.refused });
    }
  }
  // Not linked: say how, and write nothing (M-05 (3)).
  if (!holder) { await reply(chatId, say('notLinked', 'both')); return json({ ok: true, linked: false }); }
  const uid = holder.uid;
  if (await countUse(uid, 'quick-add', today()) > LIMITS.quickAdd) {
    await reply(chatId, say('dayLimit', holder.lang, { n: LIMITS.quickAdd }));
    return json({ ok: true, added: false, limit: LIMITS.quickAdd });
  }
  // "/start" with no code (the bot's own Start button) shows the help, as
  // "help" does; a code-shaped message that matched no code goes on below.
  if ((lc && !lc.code) || /^\/?(start|help)\b/i.test(text)) { await reply(chatId, HELP); return json({ ok: true }); }

  if (/^\/?undo$/i.test(text)) {
    const last = await dbGet(`transactions?user_id=eq.${uid}&notes=eq.${encodeURIComponent(QUICK_ADD_NOTE)}&created_at=gte.${daysAgo(1)}` +
                             `&select=id,description,amount,currency&order=created_at.desc&limit=1`);
    if (!last.length) { await reply(chatId, 'Nothing added here in the last day to undo.'); return json({ ok: true }); }
    const res = await db(`transactions?id=eq.${last[0].id}&user_id=eq.${uid}`, { method: 'DELETE' });
    await reply(chatId, res.ok ? `↩️ Removed <b>${esc(last[0].description)}</b> ${money(last[0].amount, last[0].currency)}.` : 'Could not remove it just now; try again.');
    return json({ ok: res.ok });
  }

  const parsed = parseQuickAdd(text) as Parsed | null;
  if (!parsed) { await reply(chatId, "I couldn't find an amount in that. Try <code>lunch 12.50</code>, or send <code>help</code>."); return json({ ok: true, parsed: false }); }
  if (parsed.ambiguous) {
    await reply(chatId, `I found more than one amount (${parsed.ambiguous.map((n: number) => esc(n)).join(' and ')}), so nothing was added. ` +
                        'Send it again with just the amount, e.g. <code>coffee 9.80</code>.');
    return json({ ok: true, parsed: false, ambiguous: parsed.ambiguous });
  }
  const home = holder.home;
  // What you entered before, to suggest the account and category. Transfers
  // are left out here in JS by the app's own test (!transfer_group), so a row
  // stored with '' counts like one with null (B-42); trade-off: transfer legs
  // now use up some of the 2,000 rows, so a very busy book sees fewer.
  const [accounts, recentRows] = await Promise.all([
    dbGet(`accounts?user_id=eq.${uid}&select=name,currency,is_active,type`),
    dbGet(`transactions?user_id=eq.${uid}&date=gte.${daysAgo(180)}&select=description,category,account,type,transfer_group&order=date.desc&limit=2000`)
  ]);
  const recent = (recentRows as Record<string, unknown>[]).filter(r => !r.transfer_group);

  // Money in from your own investment account is a transfer out of it: add
  // nothing, say so, and give the message that books a dividend instead (S-08).
  const outOf = withdrawalFrom(parsed, accounts, text) as { from: string; currency: string } | null;
  if (outOf) {
    const named = (accounts as Account[]).find(a => a.name === outOf.from);
    await reply(chatId, `${money(parsed.amount, parsed.currency || outOf.currency || home)} out of <b>${esc(outOf.from)}</b> looks like a transfer ` +
                        `from your own investment account, not income. Nothing was added. Add it in PFMT as a Transfer from ${esc(outOf.from)}.` +
                        offer('a dividend', [false, true].map(c => `dividend ${retyped(parsed, c)} ${outOf.from.toLowerCase()}`), p => p.type === 'income' &&
                              !withdrawalFrom(p, accounts, `dividend ${p.hint}`) && pickAccount(accounts, recent, p, home).account === named));
    return json({ ok: true, added: false, withdrawal: true });
  }

  // Money in, by Finance's rule (S-02; parse.js says which words do what):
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
  // booked whole, even when it is more than what was owed.
  // With no currency typed, and what is owed spread over more than one
  // currency, the amount is taken in the home currency if it fits there; if
  // it fits only another currency, nothing is added and the reply asks which
  // (a claim refund always asks, since it is never income). It also asks when
  // the amount is within 2% of what is open in another currency but not of
  // what is open in the home one (S-07: S$46 and RM30 open, "got 30").
  // In spending, "taxi claim 18.40" goes in Claims, to be claimed back.
  let owed: Owed[] = [], settles = '', note = '', open = 0;
  let category = '', description = parsed.description;
  const claimIn = parsed.type === 'income' && !!parsed.claim;
  if (parsed.type === 'expense' && parsed.claim) category = CLAIMS;
  if (claimIn || parsed.person) {
    const items = await openOwed(uid, home);
    const found = claimIn
      ? items.filter(x => x.txn.category === CLAIMS && (!parsed.currency || x.currency === parsed.currency))
             .sort((a, b) => String(b.txn.date).localeCompare(String(a.txn.date)) || String(b.txn.id).localeCompare(String(a.txn.id)))
      : findOwed(items, parsed.person, parsed.currency) as Owed[];
    const curs = [...new Set(found.map(x => x.currency))].sort((a, b) => a === home ? -1 : b === home ? 1 : a.localeCompare(b));
    const openIn = (c: string) => round2(found.filter(x => x.currency === c).reduce((sum, x) => sum + x.left, 0));
    const fits = (c: string) => parsed.amount <= PAYBACK_CAP * openIn(c) + 0.005;
    const near = (c: string) => openIn(c) > 0 && Math.abs(parsed.amount - openIn(c)) <= NEAR * openIn(c) + 0.005;
    const owedText = listed(curs.map(c => money(openIn(c), c)));
    const ref = found[0];
    const claims = ref ? ref.who === 'Claim' || claimIn : /^(company|work|office|employer)\b/i.test(String(parsed.person));
    const who = ref ? ref.who : titled(String(parsed.person));
    let useCur = ref ? ref.currency : '';   // typed, or only one: that currency (else the newest item's)
    if (!parsed.currency && curs.length > 1) {
      const otherDebt = !near(home) && curs.some(c => c !== home && near(c));
      if (!otherDebt && curs.includes(home) && fits(home)) useCur = home;
      else if (claimIn || otherDebt || curs.some(fits)) {
        await reply(chatId, `${claims ? 'Your open claims are' : esc(who) + ' owes you'} ${owedText}, so nothing was added. ` +
                            `Send it again with ${listed(curs.map(c => (SYM[c] ?? c).trim()), 'or')} before the amount.`);
        return json({ ok: true, parsed: false, currencies: curs });
      } else useCur = '';                  // fits none of them: income
    }
    owed = found.filter(x => x.currency === useCur);
    open = useCur ? openIn(useCur) : 0;
    const top = owed[0];
    if (claimIn || (top && fits(useCur))) {
      parsed.type = 'payback';
      category = claimIn ? CLAIMS : String(top.txn.category);
      if (top) {
        parsed.currency = top.currency;
        parsed.preferAccount = String(top.txn.account || '');
        if (owed.length === 1 && parsed.amount <= PAYBACK_CAP * top.left + 0.005) {
          settles = String(top.txn.id);
          description = (top.who === 'Claim' || claimIn ? `Claim paid: ${top.txn.description}` : `${top.who} paid back: ${top.txn.description}`).slice(0, 100);
        } else if (!claimIn) {
          description = top.who === 'Claim' ? 'Claim paid' : `${top.who} paid back`;
        }
      }
    } else {
      const inCur = parsed.currency ? ` in ${esc(parsed.currency)}` : '';
      const ifBack = claims ? 'If a claim was being paid back' : `If ${esc(who)} was paying you back`;
      note = (ref
        ? `\nThat's more than ${claims ? 'your open claims' : esc(who) + ' owes you'} (${owedText}), so it's income. `
        : (claims ? `\nYou have no open claims${inCur}, so it's income. ` : `\nNobody owes you this${inCur}, so it's income. `)) +
        `${ifBack}, change it to a payback in the app.`;
    }
  }

  const pick = pickAccount(accounts, recent, parsed, home) as { account?: Account; problem?: string; named?: Account };
  if (pick.problem === 'no-currency') { await reply(chatId, `No ${esc(parsed.currency)} account. Nothing was added.`); return json({ ok: true, account: false }); }
  if (pick.problem === 'hint-other-currency') {
    await reply(chatId, `${esc(pick.named?.name)} is in ${esc(pick.named?.currency || home)}, not ${esc(parsed.currency)}. Nothing was added.`);
    return json({ ok: true, account: false });
  }
  const acc = pick.account;
  if (!acc) { await reply(chatId, 'Add an account in PFMT first, then try again.'); return json({ ok: true, account: false }); }
  const cur = acc.currency || home;
  // Money into your own investment account is a transfer: add nothing, say
  // so, and give the message that books a fee instead (B-37 (4); topUpInto).
  const into = topUpInto(parsed, accounts, acc.name, chooseCategory(recent, parsed)) as { into: string } | null;
  if (into) {
    await reply(chatId, (into.into
      ? `${money(parsed.amount, cur)} into <b>${esc(into.into)}</b> looks like a transfer to your own investment account, not spending. Nothing was added. Add it in PFMT as a Transfer to ${esc(into.into)}.`
      : `${money(parsed.amount, cur)} into an investment account looks like a transfer, not spending. Nothing was added. Add it in PFMT as a Transfer.`) +
      offer('a fee', [false, true].map(c => (into.into ? into.into.toLowerCase() + ' ' : '') + `fee ${retyped(parsed, c)}`), p => {
        const via = pickAccount(accounts, recent, p, home) as { account?: Account };
        return p.type === 'expense' && !!via.account && !topUpInto(p, accounts, via.account.name, chooseCategory(recent, p));
      }));
    return json({ ok: true, added: false, topUp: true });
  }
  const row: Record<string, unknown> = { id: crypto.randomUUID(), user_id: uid, type: parsed.type, amount: parsed.amount, description,
                category: category || chooseCategory(recent, parsed), account: acc.name, currency: cur, date: today(), notes: QUICK_ADD_NOTE };
  if (settles) row.settles = settles;
  const res = await db('transactions', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) });
  if (!res.ok) {
    // Over the per-person limit (migration 013): "PFMT_LIMIT transactions 50000".
    const cap = (await res.text().catch(() => '')).match(/PFMT_LIMIT transactions (\d+)/);
    await reply(chatId, cap ? say('rowLimit', holder.lang, { cap: Number(cap[1]).toLocaleString('en-SG') }) : `Not saved (${res.status}). Nothing was added.`);
    return json({ ok: false, status: res.status }, 200);
  }
  let after = note;
  if (parsed.type === 'payback') {
    const top = owed[0];
    const over = round2(parsed.amount - open);
    const extra = over > 0.004 ? ` ${money(over, cur)} of it is more than was owed.` : '';
    if (settles) {
      const left = round2(top.left - parsed.amount);
      after = left > 0.004 ? `\nPays back “${esc(top.txn.description)}”: ${money(left, cur)} still owed.`
            : left < -0.004 ? `\nPays back “${esc(top.txn.description)}” in full, ${money(-left, cur)} more than was owed.`
            : `\nPays back “${esc(top.txn.description)}” in full.`;
    } else if (!top) {
      after = '\nNo open claim to match, so it is booked as a refund in Claims.';
    } else if (category === CLAIMS) {
      after = `\nNot linked to one claim: the app takes it off your oldest open claims (${money(open, cur)} open).${extra}`;
    } else {
      after = `\n${esc(top.who)} owes you for ${owed.length} things (${money(open, cur)}), so it isn't linked to one. ` +
              `Link it to one in the app so it comes off what ${esc(top.who)} owes.${extra}`;
    }
  } else if (row.category === CLAIMS && parsed.type === 'expense') {
    after = '\nIn Claims, to be claimed back.';
  }
  await reply(chatId, `✅ Logged <b>${esc(row.description)}</b> ${row.type === 'expense' ? '−' : '+'}${money(parsed.amount, cur)}\n` +
                      `${KIND[row.type as string] ?? esc(row.type)} · ${esc(pfmtCategoryLabel(row.category, row.type, ''))} · ${esc(row.account)} · today${after}\n` +
                      'Send <code>undo</code> to remove it.');
  return json({ ok: true, id: row.id });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!SERVICE_KEY || !BOT_TOKEN) return json({ error: 'the function is missing a secret' }, 500);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  try {
    if (body.action === 'link-code') return await handleLinkCode(req);
    if (body.action === 'register-webhook') return await handleRegister(req);
    // The old "Turn on quick add" button: the System Designer registers the
    // bot once now (M-05 (4)), and each person links their own chat.
    if (body.action === 'setup') return json({ ok: false, error: 'Quick add is set up by PFMT now. Link your chat in Settings → Alerts → Link Telegram.' }, 410);
    if (!sameSecret(req.headers.get('x-telegram-bot-api-secret-token'), await webhookSecret(SERVICE_KEY))) return json({ error: 'forbidden' }, 403);
    return await handleMessage((body.message ?? {}) as { chat?: { id?: number; type?: string }; text?: string });
  } catch (e) {
    console.error('pfmt-telegram:', e);
    // Telegram retries anything but a 200; a fault is logged, not retried forever.
    return json({ ok: false, error: String((e as Error).message || e) });
  }
});
