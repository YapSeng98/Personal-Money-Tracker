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
//   It also imports ../_shared/quick-add.js (reading a message and deciding
//   the row, shared with pfmt-watch-add since v2.9): after a change there,
//   redeploy pfmt-telegram and pfmt-watch-add together.
//   (Telegram sends no Supabase token; the webhook secret, and the user's or
//    service token checked below by hand, are what guard it.)
//   Needs migration 012 (telegram_links, telegram_link_codes, pfmt_usage).
// Secrets: TELEGRAM_BOT_TOKEN (the one pfmt-notify uses). The secret Telegram
//   sends back with each update is derived from the project's own service
//   key, which never leaves Supabase, so there is nothing new to set. (If that
//   key is ever rotated, register the webhook again.) PFMT_OWNER_IDS is no
//   longer read and can be removed.

import { pfmtCategoryLabel } from '../_shared/shared-money-rules.js';
import { readQuickAdd, loadQuickAddBook, decideQuickAdd, SYM, money } from '../_shared/quick-add.js';
import { parseQuickAdd, pickAccount, chooseCategory, topUpInto, withdrawalFrom, sameSecret, webhookSecret, QUICK_ADD_NOTE,
         newLinkCode, readLinkCode, linkCodeHash } from './parse.js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY') ?? '';
const BOT_TOKEN    = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const TZ_OFFSET_MIN = 480;   // the book is kept in Singapore time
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
type Row = { type: string; amount: number; description: string; category: string; account: string; currency: string; settles?: string };
// What decideQuickAdd (../_shared/quick-add.js) gives back; fill holds what the words need.
type Fill = Record<string, any>;
type Decision = { row?: Row; note?: { code: string; fill: Fill } | null; refuse?: string; fill?: Fill };
const KIND: Record<string, string> = { expense: 'Expense', income: 'Income', payback: 'Payback' };
// A currency's mark ("RM", "S$"), or the code itself for one SYM doesn't list. SYM comes from a .js module, so its
// type has only its five keys: this reads it by any string without an implicit any (deno check, TS7053).
const symOf = (code: string): string => (SYM as Record<string, string>)[code] ?? code;
// The amount as it would be typed again: digits, no separators, and the
// currency mark if one was typed ("RM5000"); with cents if `cents`.
const retyped = (p: { amount: number; currency?: string }, cents = false) =>
  (p.currency ? symOf(p.currency).trim() : '') + (Number.isInteger(p.amount) && !cents ? String(p.amount) : p.amount.toFixed(2));
// The "send this instead" line of a refusal: the first message that would
// really go through as meant, else no line rather than one that refuses
// again. (With an account named "Moomoo 2", "moomoo 2 fee 300" is two
// amounts, so "moomoo 2 fee 300.00" is offered: a figure with cents wins.)
const offer = (what: string, msgs: string[], ok: (p: Parsed) => boolean) => {
  const msg = msgs.find(m => { const p = parseQuickAdd(m) as Parsed | null; return !!p && !p.ambiguous && ok(p); });
  return msg ? `\nIf it's ${what}, send: <code>${esc(msg)}</code>` : '';
};
const listed = (xs: string[], last = 'and') => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${last} ${xs[xs.length - 1]}`;

// What the reply adds under a logged row (a payback, a claim, money in that
// nobody owes), from decideQuickAdd's note.
function afterLine(note: { code: string; fill: Fill } | null | undefined): string {
  if (!note) return '';
  const f = note.fill, cur = f.currency as string;
  const extra = f.over > 0.004 ? ` ${money(f.over, cur)} of it is more than was owed.` : '';
  const ifBack = f.claims ? 'If a claim was being paid back' : `If ${esc(f.person)} was paying you back`;
  const inCur = f.currency ? ` in ${esc(f.currency)}` : '';
  switch (note.code) {
    case 'income_more_than_owed':
      return `\nThat's more than ${f.claims ? 'your open claims' : esc(f.person) + ' owes you'} (${listed((f.owed as { currency: string; amount: number }[]).map(o => money(o.amount, o.currency)))}), so it's income. ` +
             `${ifBack}, change it to a payback in the app.`;
    case 'income_no_claims': return `\nYou have no open claims${inCur}, so it's income. ${ifBack}, change it to a payback in the app.`;
    case 'income_nobody_owes': return `\nNobody owes you this${inCur}, so it's income. ${ifBack}, change it to a payback in the app.`;
    case 'payback_part': return `\nPays back “${esc(f.item)}”: ${money(f.left, cur)} still owed.`;
    case 'payback_over': return `\nPays back “${esc(f.item)}” in full, ${money(-f.left, cur)} more than was owed.`;
    case 'payback_full': return `\nPays back “${esc(f.item)}” in full.`;
    case 'refund_no_claim': return '\nNo open claim to match, so it is booked as a refund in Claims.';
    case 'payback_unlinked_claims': return `\nNot linked to one claim: the app takes it off your oldest open claims (${money(f.open, cur)} open).${extra}`;
    case 'payback_unlinked_person':
      return `\n${esc(f.person)} owes you for ${f.count} things (${money(f.open, cur)}), so it isn't linked to one. ` +
             `Link it to one in the app so it comes off what ${esc(f.person)} owes.${extra}`;
    case 'claim_spend': return '\nIn Claims, to be claimed back.';
  }
  return '';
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

  // The words, cleaned up the way pfmt-watch-add cleans them ("Coffee,
  // $5.80.", "咖啡5.8元", "咖啡五块八"), then read (../_shared/quick-add.js).
  const read = readQuickAdd(text) as { text: string; parsed?: Parsed; refuse?: string; fill?: Fill };
  if (read.refuse === 'ambiguous') {
    const amounts = read.fill!.amounts as number[];
    await reply(chatId, `I found more than one amount (${amounts.map((n: number) => esc(n)).join(' and ')}), so nothing was added. ` +
                        'Send it again with just the amount, e.g. <code>coffee 9.80</code>.');
    return json({ ok: true, parsed: false, ambiguous: amounts, code: 'ambiguous' });
  }
  if (read.refuse === 'no_currency') {   // a currency PFMT doesn't keep ("拉面1000日元", "ramen 1000 yen")
    await reply(chatId, `No ${esc(read.fill!.currency)} account. Nothing was added.`);
    return json({ ok: true, account: false, code: 'no_currency' });
  }
  if (read.refuse === 'bare_amount') {   // only when BARE_AMOUNT_LOGS is off (owner Q2)
    await reply(chatId, 'What was it for? Nothing was added. Send it with a word, e.g. <code>coffee 5.80</code>.');
    return json({ ok: true, parsed: false, code: 'bare_amount' });
  }
  if (!read.parsed) { await reply(chatId, "I couldn't find an amount in that. Try <code>lunch 12.50</code>, or send <code>help</code>."); return json({ ok: true, parsed: false, code: read.refuse }); }
  const parsed = read.parsed;
  const home = holder.home;
  // What you entered before, to suggest the account and category, and what is
  // owed to you when it matters: the same reads pfmt-watch-add makes.
  const { accounts, recent, owed } = await loadQuickAddBook(dbGet, { uid, home, today: today(), parsed, text: read.text }) as
    { accounts: Account[]; recent: Record<string, unknown>[]; owed: unknown[] | null };
  const d = decideQuickAdd({ text: read.text, parsed, accounts, recent, owed, home }) as Decision;

  if (d.refuse) {
    const f = d.fill ?? {};
    if (d.refuse === 'withdrawal') {
      // Money in from your own investment account is a transfer out of it: add
      // nothing, say so, and give the message that books a dividend instead (S-08).
      const named = accounts.find(a => a.name === f.account);
      await reply(chatId, `${money(f.amount, f.currency)} out of <b>${esc(f.account)}</b> looks like a transfer ` +
                          `from your own investment account, not income. Nothing was added. Add it in PFMT as a Transfer from ${esc(f.account)}.` +
                          offer('a dividend', [false, true].map(c => `dividend ${retyped(parsed, c)} ${String(f.account).toLowerCase()}`), p => p.type === 'income' &&
                                !withdrawalFrom(p, accounts, `dividend ${p.hint}`) && pickAccount(accounts, recent, p, home).account === named));
      return json({ ok: true, added: false, withdrawal: true, code: d.refuse });
    }
    if (d.refuse === 'which_currency') {
      await reply(chatId, `${f.claims ? 'Your open claims are' : esc(f.person) + ' owes you'} ${listed((f.owed as { currency: string; amount: number }[]).map(o => money(o.amount, o.currency)))}, so nothing was added. ` +
                          `Send it again with ${listed((f.currencies as string[]).map(c => symOf(c).trim()), 'or')} before the amount.`);
      return json({ ok: true, parsed: false, currencies: f.currencies, code: d.refuse });
    }
    if (d.refuse === 'no_currency') { await reply(chatId, `No ${esc(f.currency)} account. Nothing was added.`); return json({ ok: true, account: false, code: d.refuse }); }
    if (d.refuse === 'hint_other_currency') {
      await reply(chatId, `${esc(f.account)} is in ${esc(f.accountCurrency)}, not ${esc(f.currency)}. Nothing was added.`);
      return json({ ok: true, account: false, code: d.refuse });
    }
    if (d.refuse === 'top_up') {
      // Money into your own investment account is a transfer: add nothing, say
      // so, and give the message that books a fee instead (B-37 (4); topUpInto).
      const into = String(f.account || '');
      await reply(chatId, (into
        ? `${money(f.amount, f.currency)} into <b>${esc(into)}</b> looks like a transfer to your own investment account, not spending. Nothing was added. Add it in PFMT as a Transfer to ${esc(into)}.`
        : `${money(f.amount, f.currency)} into an investment account looks like a transfer, not spending. Nothing was added. Add it in PFMT as a Transfer.`) +
        offer('a fee', [false, true].map(c => (into ? into.toLowerCase() + ' ' : '') + `fee ${retyped(parsed, c)}`), p => {
          const via = pickAccount(accounts, recent, p, home) as { account?: Account };
          return p.type === 'expense' && !!via.account && !topUpInto(p, accounts, via.account.name, chooseCategory(recent, p));
        }));
      return json({ ok: true, added: false, topUp: true, code: d.refuse });
    }
    await reply(chatId, 'Add an account in PFMT first, then try again.');   // no_accounts
    return json({ ok: true, account: false, code: d.refuse });
  }

  const r = d.row!;
  const row: Record<string, unknown> = { id: crypto.randomUUID(), user_id: uid, type: r.type, amount: r.amount, description: r.description,
                category: r.category, account: r.account, currency: r.currency, date: today(), notes: QUICK_ADD_NOTE };
  if (r.settles) row.settles = r.settles;
  const res = await db('transactions', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) });
  if (!res.ok) {
    // Over the per-person limit (migration 013): "PFMT_LIMIT transactions 50000".
    const cap = (await res.text().catch(() => '')).match(/PFMT_LIMIT transactions (\d+)/);
    await reply(chatId, cap ? say('rowLimit', holder.lang, { cap: Number(cap[1]).toLocaleString('en-SG') }) : `Not saved (${res.status}). Nothing was added.`);
    return json({ ok: false, status: res.status }, 200);
  }
  await reply(chatId, `✅ Logged <b>${esc(row.description)}</b> ${row.type === 'expense' ? '−' : '+'}${money(r.amount, r.currency)}\n` +
                      `${KIND[row.type as string] ?? esc(row.type)} · ${esc(pfmtCategoryLabel(row.category, row.type, ''))} · ${esc(row.account)} · today${afterLine(d.note)}\n` +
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
