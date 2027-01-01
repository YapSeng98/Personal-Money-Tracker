#!/usr/bin/env node
/*
 * Telegram, v2.8 against today (cr-1 SHOULD-2). Two new handlers that share
 * the code always agree, so this runs the bot that is live (v2.8, 2fd4b82,
 * frozen byte for byte in test/fixtures/telegram-v2.8/) and today's bot on the
 * same seeded messages and books, under a stubbed Deno with the stand-in
 * project (test/watch-stub.mjs). Nothing touches the network.
 *
 * Every difference must be an intended one, and each is proved, not assumed:
 *   • the clean-up (design §5.2: 中文 amounts, currency words such as 马币,
 *     commas, colons and end marks, the space before an amount): v2.8, sent
 *     the cleaned-up words, must answer exactly as today's bot does, so the
 *     deciding itself is unchanged;
 *   • owner Q1 ("grab 12.40 transport" files Transport): a copy of today's bot
 *     with the switch off must answer exactly as today's does, except the
 *     category (or a top-up refused because the word was Investment);
 *   • two new refusals: a currency PFMT doesn't keep (no_currency), and a
 *     Chinese amount next to another number or digits left over (two amounts).
 *     A no_currency counts as intended only when its code touches the amount
 *     ("1000 yen", "JPY1000") or a Chinese currency word was said (日元): a code
 *     used as a word ("CNY dinner 120", "lunch with yen 12") must answer as
 *     v2.8 did (cr-2 MUST-1);
 *   • the tie order (design §5.1): of two rows on the same day, the newest now
 *     decides; shown on a book of its own (the seeded books keep the two
 *     orders equal, so a tie can't hide another change).
 * And the rule for live users: a message v2.8 logs is never logged with
 * another amount; it is refused only for those two new reasons, a top-up (Q1)
 * or two amounts a stray comma used to hide ("coffee 5.80, cake 4.20").
 * A fixed table of everyday phrases (measure words, times, 一块儿, the CEO's
 * acceptance cases) gives both bots' exact answers. SEED=n replays a run.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeServer } from './watch-stub.mjs';

let pass = 0, fail = 0;
const ok = (c, name, detail) => { if (c) { pass++; return; } fail++; console.log(`  ✗ ${name}${detail !== undefined ? ' — ' + String(detail).slice(0, 900) : ''}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const group = name => console.log(`\n── ${name}`);
console.log('\nTelegram: v2.8 (2fd4b82) against today, the same messages and books\n');

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const FIX = path.join(HERE, 'fixtures', 'telegram-v2.8');
const blob = f => { const b = fs.readFileSync(f); return crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex'); };

// ── the three bots ──────────────────────────────────────────────────
group('the bots');
ok(blob(path.join(FIX, 'pfmt-telegram/index.ts')) === '2b8911d27e3992d6b5700d3b8e699010fbf3a052' &&
   blob(path.join(FIX, 'pfmt-telegram/parse.js')) === '690d0997ea9f653447714b7b1ba5589429189458',
   'the old bot is v2.8\'s pfmt-telegram byte for byte (git blobs of 2fd4b82:index.ts and parse.js)');
ok(blob(path.join(ROOT, 'supabase/functions/_shared/shared-money-rules.js')) === 'f9b1d04ac9d2968138cd610a04308aa858273077',
   'shared-money-rules.js is still v2.8\'s, so both bots read the same category labels');
const QA = await import('../supabase/functions/_shared/quick-add.js').catch(() => null);
if (!QA || !QA.quickAddText) { ok(false, 'today\'s shared quick add loads', 'supabase/functions/_shared/quick-add.js'); console.log(`\nFAIL — ${pass} checks passed, ${fail} failed\n`); process.exit(1); }
let last = null;
const ENV = { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'svc', TELEGRAM_BOT_TOKEN: 'bot' };
globalThis.Deno = { env: { get: k => ENV[k] }, serve: h => { last = h; } };
let SRV = makeServer();
globalThis.fetch = (...a) => SRV.fetch(...a);
const load = async file => { last = null; await import(pathToFileURL(file).href); const h = last; last = null; return h; };
const OLD = await load(path.join(FIX, 'pfmt-telegram/index.ts'));
const NEW = await load(path.join(ROOT, 'supabase/functions/pfmt-telegram/index.ts'));
// Today's bot with owner Q1 switched off: a copy in a scratch folder, the same files but that one line.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pfmt-ovn-'));
fs.mkdirSync(path.join(TMP, 'pfmt-telegram')); fs.mkdirSync(path.join(TMP, '_shared'));
for (const f of ['index.ts', 'parse.js']) fs.copyFileSync(path.join(ROOT, 'supabase/functions/pfmt-telegram', f), path.join(TMP, 'pfmt-telegram', f));
fs.copyFileSync(path.join(ROOT, 'supabase/functions/_shared/shared-money-rules.js'), path.join(TMP, '_shared/shared-money-rules.js'));
const qaSrc = fs.readFileSync(path.join(ROOT, 'supabase/functions/_shared/quick-add.js'), 'utf8');
ok(qaSrc.includes('export const CATEGORY_WORD_AFTER_AMOUNT = true;'), 'owner Q1 is built as "yes" (the switch this test turns off in its copy)');
fs.writeFileSync(path.join(TMP, '_shared/quick-add.js'), qaSrc.replace('export const CATEGORY_WORD_AFTER_AMOUNT = true;', () => 'export const CATEGORY_WORD_AFTER_AMOUNT = false;'));
const NOQ1 = await load(path.join(TMP, 'pfmt-telegram/index.ts'));
fs.rmSync(TMP, { recursive: true, force: true });
ok(OLD && NEW && NOQ1, 'v2.8\'s bot, today\'s, and today\'s with Q1 off all load');
const { webhookSecret } = await import('../supabase/functions/pfmt-telegram/parse.js');
const secret = await webhookSecret('svc');

// One message through one bot, on a copy of the book: the row it wrote, and its reply.
async function send(bot, text, snap, chat) {
  SRV.tables = JSON.parse(snap); SRV.sent.length = 0; SRV.usage = {};
  const before = SRV.tables.transactions.length;
  await bot(new Request('https://fn/pfmt-telegram', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret },
    body: JSON.stringify({ message: { chat: { id: chat, type: 'private' }, text } }) }));
  const r = SRV.tables.transactions.length > before ? SRV.tables.transactions[SRV.tables.transactions.length - 1] : null;
  return { row: r ? { type: r.type, amount: r.amount, description: r.description, category: r.category, account: r.account, currency: r.currency, settles: r.settles || null } : null,
           reply: (SRV.sent[0] || {}).text || '' };
}
const say = a => a.row ? `logs ${a.row.currency} ${a.row.amount} "${a.row.description}"${a.row.category !== 'Other' ? ' · ' + a.row.category : ''}`
  : /couldn't find an amount/.test(a.reply) ? 'no amount'
  : /more than one amount \((.+?)\)/.test(a.reply) ? `asks (${a.reply.match(/more than one amount \((.+?)\)/)[1]})`
  : /^No (\S+) account/.test(a.reply) ? `no ${a.reply.match(/^No (\S+) account/)[1]} account`
  : 'refuses: ' + a.reply.slice(0, 60);

// ── 1. everyday phrases: both bots' exact answers ──────────────────
group('everyday phrases: v2.8 and today, word for word');
const UID = '55555555-5555-4555-8555-555555555555';
SRV = makeServer();
SRV.tables.preferences.push({ user_id: UID, currency: 'SGD', language: 'en' });
SRV.tables.telegram_links.push({ user_id: UID, chat_id: '55' });
SRV.tables.accounts.push({ user_id: UID, name: 'DBS Checking', currency: 'SGD', is_active: true, type: 'Checking' }, { user_id: UID, name: 'Maybank', currency: 'MYR', is_active: true, type: 'Savings' });
SRV.tables.transactions.push({ id: crypto.randomUUID(), user_id: UID, type: 'expense', amount: 18.4, description: 'grab', category: 'Food & Drink', account: 'DBS Checking', currency: 'SGD',
                               date: new Date(Date.now() + 480 * 60000 - 86400000).toISOString().slice(0, 10), created_at: new Date(Date.now() - 86400000).toISOString(), owed_by: null, settles: null, transfer_group: null, notes: '' });
const BOOK1 = JSON.stringify(SRV.tables);
const SAME = Symbol('same');
// [said, v2.8's answer, today's answer (SAME = unchanged), why it changed]
const TABLE = [
  // 块 as a measure word or "together", times, counts: unchanged (cr-1 MUST-1)
  ['一块蛋糕 5', 'logs SGD 5 "一块蛋糕"', SAME], ['和朋友一块吃饭 30', 'logs SGD 30 "和朋友一块吃饭"', SAME], ['跟同事一块儿午饭 15', 'logs SGD 15 "跟同事一块儿午饭"', SAME],
  ['两块面包 4', 'logs SGD 4 "两块面包"', SAME], ['买了一块蛋糕', 'no amount', SAME], ['一块蛋糕 12.50', 'logs SGD 12.5 "一块蛋糕"', SAME],
  ['1块蛋糕 5', 'logs SGD 5 "1块蛋糕"', SAME], ['3个人吃饭 45', 'logs SGD 45 "3个人吃饭"', SAME], ['2杯咖啡 10', 'logs SGD 10 "2杯咖啡"', SAME],
  ['三点一刻 咖啡 5', 'logs SGD 5 "三点一刻 咖啡"', SAME], ['十二点三刻 午餐 12', 'logs SGD 12 "十二点三刻 午餐"', SAME], ['三点半 咖啡 4', 'logs SGD 4 "三点半 咖啡"', SAME],
  ['三点二十 咖啡 5', 'logs SGD 5 "三点二十 咖啡"', SAME], ['三点一起吃饭 20', 'logs SGD 20 "三点一起吃饭"', SAME], ['三点20 咖啡 5', 'logs SGD 5 "三点20 咖啡"', SAME],
  ['午餐2人 30', 'logs SGD 30 "午餐2人"', SAME], ['电影3点20 12.50', 'logs SGD 12.5 "电影3点20"', SAME], ['lunch 12.50', 'logs SGD 12.5 "lunch"', SAME], ['12:30 lunch 8', 'logs SGD 8 "12:30 lunch"', SAME], ['Mr. Tan lunch 12.50', 'logs SGD 12.5 "Mr. Tan lunch"', SAME],
  // the design's 中文 amounts (§5.2) and the CEO's acceptance table
  ['五块钱咖啡', 'no amount', 'logs SGD 5 "咖啡"', '中文 amount'], ['咖啡五块钱', 'no amount', 'logs SGD 5 "咖啡"', '中文 amount'], ['咖啡五块八', 'no amount', 'logs SGD 5.8 "咖啡"', '中文 amount'],
  ['三块五毛五', 'no amount', 'logs SGD 3.55 "Expense"', '中文 amount'], ['九块九毛九', 'no amount', 'logs SGD 9.99 "Expense"', '中文 amount'],
  ['咖啡五块八毛五', 'no amount', 'logs SGD 5.85 "咖啡"', '中文 amount'], ['五块八五', 'no amount', 'logs SGD 5.85 "Expense"', '中文 amount'], ['八毛五', 'no amount', 'logs SGD 0.85 "Expense"', '中文 amount'],
  ['十块零五毛', 'no amount', 'logs SGD 10.5 "Expense"', '中文 amount'], ['十块零五', 'no amount', 'logs SGD 10.05 "Expense"', '中文 amount'], ['十块零五分', 'no amount', 'logs SGD 10.05 "Expense"', '中文 amount'],
  ['买八角三块', 'no amount', 'logs SGD 3 "买八角"', '中文 amount'], ['八角3块', 'no amount', 'logs SGD 3 "八角"', '中文 amount'], ['统一绿茶3块', 'no amount', 'logs SGD 3 "统一绿茶"', '中文 amount'],
  ['点心12块', 'no amount', 'logs SGD 12 "点心"', '中文 amount'], ['咖啡5.8元', 'no amount', 'logs SGD 5.8 "咖啡"', '中文 amount'], ['咖啡五点八', 'no amount', 'logs SGD 5.8 "咖啡"', '中文 amount'],
  ['电影3点20 12块', 'no amount', 'logs SGD 12 "电影3点20"', '中文 amount'], ['停车八毛', 'no amount', 'logs SGD 0.8 "停车"', '中文 amount'],
  ['两杯咖啡9.8', 'no amount', 'logs SGD 9.8 "两杯咖啡"', 'space before an amount'], ['12.50午餐', 'no amount', 'logs SGD 12.5 "午餐"', 'space before an amount'],
  ['马币二十五块 nasi lemak', 'no amount', 'logs MYR 25 "nasi lemak"', 'currency word (马币)'],
  // end marks, commas, colons
  ['Coffee, $5.80.', 'no amount', 'logs SGD 5.8 "Coffee"', 'end marks and commas'], ['lunch 12.50.', 'no amount', 'logs SGD 12.5 "lunch"', 'end marks and commas'],
  ['咖啡，5.80', 'no amount', 'logs SGD 5.8 "咖啡"', 'end marks and commas'], ['咖啡：5.8', 'no amount', 'logs SGD 5.8 "咖啡"', 'end marks and commas'],
  ['lunch, 12.50 dbs', 'logs SGD 12.5 "lunch,"', 'logs SGD 12.5 "lunch"', 'end marks and commas'], ['coffee 5.80, cake 4.20', 'logs SGD 4.2 "coffee 5.80, cake"', 'asks (5.8 and 4.2)', 'end marks and commas'],
  // two amounts, or digits left over: ask, never pick one
  ['十块一杯', 'no amount', 'asks (10 and 1)', 'asks: digits left over'], ['五块两杯', 'no amount', 'asks (5 and 2)', 'asks: digits left over'],
  ['咖啡五块八 5', 'logs SGD 5 "咖啡五块八"', 'asks (5.8 and 5)', 'asks: a 中文 amount next to another number'], ['八角 5', 'logs SGD 5 "八角"', 'asks (0.8 and 5)', 'asks: a 中文 amount next to another number'],
  // currencies PFMT doesn't keep: never S$
  ['拉面1000日元', 'no amount', 'no JPY account', 'other currency'], ['50块人民币', 'no amount', 'no CNY account', 'other currency'],
  ['港币200 lunch', 'no amount', 'no HKD account', 'other currency'], ['ramen 1000 yen', 'logs SGD 1000 "ramen"', 'no JPY account', 'other currency'],
  ['yen 1000 ramen', 'logs SGD 1000 "yen"', 'no JPY account', 'other currency'], ['ramen JPY 1000', 'logs SGD 1000 "ramen JPY"', 'no JPY account', 'other currency'],
  ['JPY1000 ramen', 'no amount', 'no JPY account', 'other currency'], ['ramen 1000jpy', 'no amount', 'no JPY account', 'other currency'],
  // a currency code used as a word: unchanged (CNY = Chinese New Year; Yen, a name) (cr-2 MUST-1)
  ['CNY dinner 120', 'logs SGD 120 "CNY dinner"', SAME], ['cny goodies 45', 'logs SGD 45 "cny goodies"', SAME], ['CNY angbao 88', 'logs SGD 88 "CNY angbao"', SAME],
  ['pre-CNY shopping 200', 'logs SGD 200 "pre-CNY shopping"', SAME], ['lunch with yen 12', 'logs SGD 12 "lunch with yen"', SAME], ['got 46 from yen', 'logs SGD 46 "from yen"', SAME],
  ['Yen birthday gift 30', 'logs SGD 30 "Yen birthday gift"', SAME],
  // owner Q1
  ['grab 12.40 transport', 'logs SGD 12.4 "grab" · Food & Drink', 'logs SGD 12.4 "grab" · Transport', 'Q1'],
];
const changed = {};
for (const [said, was, now, why] of TABLE) {
  const o = say(await send(OLD, said, BOOK1, 55)), n = say(await send(NEW, said, BOOK1, 55));
  const want = now === SAME ? was : now;
  ok(o === was && n === want, `"${said}": v2.8 ${was}${now === SAME ? ' — the same today' : ` → today ${now} (${why})`}`, `v2.8: ${o} | today: ${n}`);
  if (now !== SAME) (changed[why] ||= []).push(said);
}
console.log(`    ${TABLE.length} phrases: ${TABLE.filter(r => r[2] === SAME).length} answer as v2.8 did; the changed ones, by reason:`);
for (const [why, list] of Object.entries(changed)) console.log(`      ${why}: ${list.join(' · ')}`);

// ── 2. the tie order (design §5.1) ─────────────────────────────────
group('the tie order: of two rows on the same day, the newest decides');
{
  SRV = makeServer();
  SRV.tables.preferences.push({ user_id: UID, currency: 'SGD', language: 'en' });
  SRV.tables.telegram_links.push({ user_id: UID, chat_id: '55' });
  SRV.tables.accounts.push({ user_id: UID, name: 'DBS Checking', currency: 'SGD', is_active: true, type: 'Checking' }, { user_id: UID, name: 'UOB Card', currency: 'SGD', is_active: true, type: 'Credit' });
  const day = new Date(Date.now() + 480 * 60000 - 2 * 86400000).toISOString().slice(0, 10);
  // Stored first: the older row (UOB Card at 08:00); stored second: the newer one (DBS at 12:00). v2.8 read
  // "order=date.desc" and took whichever came back first; 2.9 reads "date.desc,created_at.desc,id.asc".
  SRV.tables.transactions.push(
    { id: 'aaaaaaaa-0000-4000-8000-000000000001', user_id: UID, type: 'expense', amount: 2, description: 'kopi', category: 'Food & Drink', account: 'UOB Card', currency: 'SGD', date: day, created_at: `${day}T00:00:00Z`, owed_by: null, settles: null, transfer_group: null, notes: '' },
    { id: 'aaaaaaaa-0000-4000-8000-000000000002', user_id: UID, type: 'expense', amount: 2, description: 'kopi', category: 'Food & Drink', account: 'DBS Checking', currency: 'SGD', date: day, created_at: `${day}T04:00:00Z`, owed_by: null, settles: null, transfer_group: null, notes: '' });
  const snap = JSON.stringify(SRV.tables);
  const o = await send(OLD, 'kopi 2.20', snap, 55), n = await send(NEW, 'kopi 2.20', snap, 55);
  ok(o.row && o.row.account === 'UOB Card' && n.row && n.row.account === 'DBS Checking' && same({ ...o.row, account: 0 }, { ...n.row, account: 0 }),
     '"kopi 2.20": v2.8 took the row stored first (UOB Card); today takes the newest (DBS Checking, 12:00). Nothing else differs', `${say(o)} ${o.row && o.row.account} | ${say(n)} ${n.row && n.row.account}`);
}

// ── 3. seeded messages over seeded books ───────────────────────────
const SEED = Number(process.env.SEED || 20261231), BOOKS = Number(process.env.BOOKS || 60), PER = Number(process.env.PER || 25);
group(`${BOOKS * PER} seeded messages over ${BOOKS} books (seed ${SEED}): every difference explained`);
function sfc32(a, b, c, d) { return () => { a |= 0; b |= 0; c |= 0; d |= 0; const t = (((a + b) | 0) + d) | 0; d = (d + 1) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); c = (c + t) | 0; return (t >>> 0) / 4294967296; }; }
const rnd = sfc32(SEED, 0x9e3779b9, 0x243f6a88, 0xb7e15162);
const pick = a => a[Math.floor(rnd() * a.length)];
const amt = () => pick(['5', '12.50', '18.40', '46', '1,234.50', '0.80', '3000', '30', '580', '9.80', '120', '7', '2']);
const zhAmt = () => pick(['五块八', '5块8', '十二块五', '八毛', '5.8元', '二十五块', '一千二百块', '三块五毛五分', '三块五毛五', '五块八五', '八毛五', '十块零五毛', '十块零五', '五块钱', '十块', '两块钱', '五点八', '12块50']);
const zhWords = () => pick(['咖啡', '午餐', '面包', '一块蛋糕', '两杯咖啡', '统一绿茶', '买了一块蛋糕', '和朋友一块吃饭', '跟同事一块儿午饭', '两块面包', '三点一刻 咖啡',
                            '十二点三刻 午餐', '三点半 咖啡', '三个人吃饭', '3个人吃饭', '2杯咖啡', '买八角', '三角梅', '羽毛球', '点心', '电影3点20', '三点一起吃饭']);
const MSG = [
  () => `${pick(['coffee', 'lunch', 'grab', 'kopi', 'parking', 'books', 'Coffee', 'Mr. Tan lunch', 'pay rent', 'maid salary'])} ${amt()}`,
  () => `${pick(['lunch', 'grab', 'coffee'])} ${amt()} ${pick(['maybank', 'dbs', 'card', 'transport', 'food', 'drinks', 'travel', 'wise', 'kentrade', 'claim', 'other', 'groceries', 'shopping', 'cash', 'salary', 'investment', 'health', 'bills', 'car', 'taxi'])}`,
  () => `got ${amt()} from ${pick(['alex', 'Alex Tan', 'mei', 'company', 'kentrade', 'dad', 'bob', 'work'])}${pick(['', ' to maybank', ' into dbs', ' pay back', ' transport'])}`,
  () => `${pick(['got', 'received'])} ${pick(['', 'RM', 'S$'])}${amt()} ${pick(['reimbursement', 'claim', 'salary', 'bonus'])}`,
  () => `${pick(['taxi claim', 'claim taxi', 'taxi'])} ${amt()}${pick(['', ' to claim', ' claim', ' transport'])}`,
  () => `${pick(['salary', 'bonus', 'dbs dividend', 'income', 'interest', 'salary in'])} ${amt()}${pick(['', ' dbs', ' salary', ' investment', ' freelance'])}`,
  () => `${pick(['+', '-', ''])}${amt()} ${pick(['kentrade', 'kentrade withdrawal', 'salary', 'moomoo', 'coffee', 'other', 'food'])}`,
  () => `${pick(['kentrade', 'top up', 'top up kentrade', 'transfer to moomoo', 'kentrade fee', 'ezlink top up', 'binance spot'])} ${amt()}${pick(['', ' dbs', ' investment'])}`,
  () => `${pick(['RM', 'S$', 'US$', 'A$', '$', '', 'SGD ', 'USD '])}${amt()} ${pick(['nasi lemak', 'coffee', 'hotel'])}${pick(['', ' transport', ' maybank'])}`,
  () => `${pick(['lunch', 'Coffee', 'grab', '咖啡'])}${pick([',', ':', ';', '', '，', '：'])} ${pick(['$', ''])}${amt()}${pick(['.', ',', '!', '?', '', '...', '。'])}`,
  () => `${zhWords()}${pick([' ', ''])}${pick([amt(), zhAmt(), ''])}`,
  () => `${pick(['', '买了'])}${zhAmt()}${pick(['咖啡', '的咖啡', ' 咖啡', '', '一杯', '两杯', ' 5'])}`,
  () => `${pick(['拉面', 'ramen', 'lunch', '寿司', 'taxi'])}${pick([' ', ''])}${amt()}${pick(['日元', '円', ' yen', ' JPY', ' rmb', '人民币', ' hkd', '港币', ' eur', '欧元', ' gbp', '英镑', ' thb', '泰铢', '台币', '韩元', ''])}`,
  () => `${pick(['CNY dinner', 'cny goodies', 'CNY angbao', 'pre-CNY shopping', 'CNY reunion dinner', 'lunch with yen', 'dinner with Yen', 'Yen birthday gift', 'THB massage', 'EUR trip deposit'])} ${amt()}`,
  () => `got ${amt()} from ${pick(['yen', 'Yen', 'cny'])}`,
  () => `${pick(['马币', '新币', '美元', '澳元', '令吉', '美金'])}${pick(['二十五块', '10块', '25', '5.80'])} ${pick(['nasi lemak', 'lunch', '咖啡'])}`,
  () => `${pick(['一块蛋糕', '两块面包', '和朋友一块吃饭', '跟同事一块儿午饭', '买了一块蛋糕', '三点一刻 咖啡', '十二点三刻 午餐', '三点半 咖啡', '三个人吃饭', '3个人吃饭', '2杯咖啡', '三点一起吃饭', '电影3点20', '午餐2人'])} ${amt()}`,
  () => pick(['lunch 12 15', 'hello', 'coffee', 'lunch 12.50 15', '12.50', '+3000', 'USD 40 hotel', 'lunch RM25 dbs', 'grab to terminal 3 18.40', 'coffee 5.80 5.80', 'rent 1,234', '3:30 coffee 5',
              'coffee 5.80 at 3:30', 'meeting 10:30 lunch 12', 'lunch, 12.50 dbs', 'a,b 5', 'kopi 1.20 + toast 2.50', 'x'.repeat(198) + ' 5', 'x'.repeat(199) + ', 5', '咖啡，5.80',
              'coffee 5.80 food & drink', 'coffee 5.80 food', 'coffee 5.80 Food & Drink', 'ｃｏｆｆｅｅ　５.８０', 'coffee 5.80, cake 4.20', 'Europe trip 500', '五块的咖啡']),
];
const ACCS = [{ name: 'DBS Checking', currency: 'SGD', type: 'Checking' }, { name: 'Maybank', currency: 'MYR', type: 'Savings' }, { name: 'UOB Card', currency: 'SGD', type: 'Credit' },
  { name: 'Wise', currency: 'USD', type: 'Checking' }, { name: 'Old card', currency: 'SGD', type: 'Credit', is_active: false }, { name: 'Cash', currency: '', type: 'Cash' },
  { name: 'KenTrade', currency: 'MYR', type: 'Investment' }, { name: 'Moomoo', currency: 'SGD', type: 'Investment' }, { name: 'Binance Spot', currency: 'USD', type: 'Crypto' },
  { name: 'Travel card', currency: 'SGD', type: 'Credit' }, { name: 'Food card', currency: 'SGD', type: 'Credit' }];
const DESC = ['coffee', 'lunch', 'grab', 'kopi', 'salary', 'parking', 'top up', 'kentrade fee', 'ezlink top up', 'Coffee', '咖啡', 'taxi', '一块蛋糕', '午餐'];
const CATS = ['Food & Drink', 'Transport', 'Drinks', 'Investment', 'Salary', 'Car', 'Other', 'Claims', 'Travel', 'Taxi', 'Food court'];

// What the clean-up changed in the words (for the list; the proof is v2.8's answer to the cleaned words).
const kinds = (said, cleaned) => {
  const k = [];
  if (said !== said.normalize('NFKC')) k.push('full-width');
  if (/[零〇一二两三四五六七八九十百千万\d](?:\s?(?:块|元|毛|角|点))|(?:块|元)/.test(said) && /\d/.test(cleaned)) k.push('中文 amount');
  if (/新加坡元|新元|新币|令吉|马币|美元|美金|澳元|澳币/.test(said)) k.push('currency word');
  if (/[,，、;；:：.!?。！？]/.test(said)) k.push('end marks and commas');
  if (/\p{Script=Han}(?=[\d+\-$]|S\$|US\$|A\$|RM)|\d\.\d{1,2}(?=\p{Script=Han})/u.test(said)) k.push('space before an amount');
  return k;
};
// The same words with only commas, colons and end marks taken out, as the clean-up does.
const punctOnly = s => s.replace(/(?<!\d)[,，、;；]+|[,，、;；]+(?!\d)/gu, ' ').replace(/[:：]+(?=\s)|(?<!\d)[:：]+/gu, ' ').replace(/[.!?。！？:：]+\s*$/u, '').replace(/\s+/g, ' ').trim();
const asksTwo = a => !a.row && /more than one amount/.test(a.reply);
const isTopUp = a => !a.row && /looks like a transfer to your own investment account|into an investment account looks like a transfer/.test(a.reply);

// Everyday phrases with a measure word, "together", a time or a count, then an amount: exactly as v2.8.
// A currency code used as a word, with an amount away from it: exactly as v2.8 (cr-2 MUST-1).
const CODE_WORDS = /^((CNY dinner|cny goodies|CNY angbao|pre-CNY shopping|CNY reunion dinner|lunch with yen|dinner with Yen|Yen birthday gift|THB massage|EUR trip deposit) [\d,.]+|got [\d,.]+ from (yen|Yen|cny))$/;
const EVERYDAY = /^(一块蛋糕|两块面包|和朋友一块吃饭|跟同事一块儿午饭|买了一块蛋糕|三点一刻 咖啡|十二点三刻 午餐|三点半 咖啡|三个人吃饭|3个人吃饭|2杯咖啡|三点一起吃饭|电影3点20|午餐2人) [\d,.]+$/;
// OVN_OUT=<file> writes every difference (reason, message, both answers) as JSON, for review.
const OUT = process.env.OVN_OUT || '', listed = [];
let n = 0, agree = 0, everyday = 0, codeWords = 0;
const why = {}, bad = [], oldLoggedChanged = {}, everydayBad = [], codeWordsBad = [];
const note = (k, msg) => { (why[k] ||= { n: 0, eg: new Set() }).n++; if (why[k].eg.size < 4) why[k].eg.add(msg); };
for (let b = 0; b < BOOKS; b++) {
  SRV = makeServer();
  const uid = `00000000-0000-4000-8000-${String(b).padStart(12, '0')}`, home = rnd() < 0.8 ? 'SGD' : 'MYR';
  SRV.tables.preferences.push({ user_id: uid, currency: home, language: 'en' });
  SRV.tables.telegram_links.push({ user_id: uid, chat_id: String(1000 + b) });
  const accs = ACCS.filter(() => rnd() < 0.7);
  accs.forEach(a => SRV.tables.accounts.push({ user_id: uid, ...a }));
  const live = accs.filter(a => a.is_active !== false);
  const T = SRV.tables.transactions;
  // Within a day, rows are stored newest first (created_at falls as they are stored), so v2.8's order
  // (date, then as stored) and 2.9's (date, created_at desc, id) are the same: a tie can't hide a change.
  for (let i = 0; i < 40 && live.length; i++) {
    const a = pick(live), type = pick(['expense', 'expense', 'expense', 'income', 'payback']);
    const ex = T.filter(t => t.type === 'expense' && t.user_id === uid);
    const days = Math.floor(rnd() * 200);
    T.push({ id: crypto.randomUUID(), user_id: uid, type, amount: Math.round(rnd() * 20000) / 100 + 0.01, description: pick(DESC), category: pick(CATS), account: a.name,
             currency: a.currency || home, date: new Date(Date.now() + 480 * 60000 - days * 86400000).toISOString().slice(0, 10),
             created_at: new Date(Date.now() - days * 86400000 - i * 1000).toISOString(),
             owed_by: type === 'expense' && rnd() < 0.3 ? pick(['Alex', 'Alex Tan', 'Mei', 'Company claim']) : null,
             settles: type === 'payback' && ex.length && rnd() < 0.5 ? pick(ex).id : null, transfer_group: rnd() < 0.08 ? 'tg' + i : null, notes: '' });
  }
  const snap = JSON.stringify(SRV.tables), chat = 1000 + b;
  for (let m = 0; m < PER; m++) {
    const msg = pick(MSG)(); n++;
    if (EVERYDAY.test(msg)) everyday++;
    if (CODE_WORDS.test(msg)) codeWords++;
    const o = await send(OLD, msg, snap, chat), w = await send(NEW, msg, snap, chat);
    if (same(o, w)) { agree++; continue; }
    if (CODE_WORDS.test(msg)) codeWordsBad.push(msg);
    const q = await send(NOQ1, msg, snap, chat);
    const read = QA.readQuickAdd(msg), cleaned = QA.quickAddText(msg);
    const tags = [];
    let fine = true;
    // Owner Q1: today against today-with-Q1-off may differ only in the category, or a top-up refused.
    if (!same(w, q)) {
      if ((w.row && q.row && same({ ...w.row, category: 0 }, { ...q.row, category: 0 })) || (isTopUp(w) && q.row)) tags.push('Q1');
      else fine = false;
    }
    // The rest: v2.8 against today-with-Q1-off.
    if (fine && !same(o, q)) {
      // Only a code that touches the amount, or a Chinese currency word: a code used as a word must answer as v2.8 did.
      if (read.refuse === 'no_currency' && (QA.otherCurrency(cleaned) || QA.zhOtherCurrency(msg))) tags.push('other currency (no_currency)');
      else if (read.refuse === 'ambiguous' && (!(QA.parseQuickAdd(cleaned) || {}).ambiguous || kinds(msg, cleaned).includes('中文 amount'))) tags.push('asks: a 中文 amount next to another number, or digits left over');
      else {
        const oc = await send(OLD, cleaned, snap, chat);
        const k = kinds(msg, cleaned);
        if (!same(oc, q) || !k.length) fine = false;
        // A message v2.8 logged keeps its amount. Only commas, colons and end marks may change its answer: two
        // amounts a comma hid now ask, or the description loses its mark ("Coffee:" → "Coffee") and so matches
        // your past rows, whose account and category it then takes (as "Coffee" always did).
        else if (o.row && !(punctOnly(msg) === cleaned && (asksTwo(q) || (q.row && q.row.amount === o.row.amount && q.row.type === o.row.type &&
                 punctOnly(o.row.description) === q.row.description)))) fine = false;
        else tags.push('clean-up: ' + k.join(' + '));
      }
    }
    if (EVERYDAY.test(msg)) everydayBad.push(msg);
    if (!fine) { bad.push({ msg, v28: o, today: w, q1off: q }); continue; }
    const k = tags.join(' + ');
    note(k, msg);
    if (OUT) listed.push({ why: k, msg, v28: say(o), today: say(w) });
    if (o.row && !(w.row && w.row.amount === o.row.amount && w.row.currency === o.row.currency && w.row.type === o.row.type)) (oldLoggedChanged[k] ||= new Set()).add(msg);
  }
}
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ seed: SEED, messages: n, agree, differences: listed, unexplained: bad.map(d => ({ msg: d.msg, v28: say(d.v28), today: say(d.today) })) }, null, 1));
console.log(`    ${n} messages: ${agree} answered exactly as v2.8; ${n - agree} differ, by reason:`);
for (const [k, v] of Object.entries(why).sort((a, b) => b[1].n - a[1].n)) console.log(`      ${String(v.n).padStart(4)}  ${k}   e.g. ${[...v.eg].map(s => JSON.stringify(s.slice(0, 40))).join(' · ')}`);
console.log('    v2.8 logged these, today does not (or with another amount):');
for (const [k, v] of Object.entries(oldLoggedChanged)) console.log(`      ${k}: ${[...v].slice(0, 12).map(s => JSON.stringify(s.slice(0, 40))).join(' · ')}${v.size > 12 ? ` (+${v.size - 12} more)` : ''}`);
for (const d of bad.slice(0, 6)) console.log(`    unexplained: ${JSON.stringify(d.msg)}\n      v2.8   ${say(d.v28)} ${JSON.stringify(d.v28.row)}\n      today  ${say(d.today)} ${JSON.stringify(d.today.row)}\n      Q1 off ${say(d.q1off)}`);
ok(bad.length === 0, `seed ${SEED}: every one of the ${n - agree} differences is an intended one`, `${bad.length} unexplained (above)`);
ok(codeWords >= 20 && codeWordsBad.length === 0, `${codeWords} messages with a currency code used as a word ("CNY dinner 120", "lunch with yen 12", "got 46 from yen") answer exactly as v2.8 did`, codeWordsBad.join(' | '));
ok(everyday >= 20 && everydayBad.length === 0, `${everyday} everyday phrases with an amount (一块蛋糕 5, 三点一刻 咖啡 5, 3个人吃饭 45…) answer exactly as v2.8 did`, everydayBad.join(' | '));
ok(n === BOOKS * PER && agree > n / 2, `most messages answer exactly as v2.8 did (${agree} of ${n})`);
const seen = Object.keys(why).join(' | ');
for (const k of ['中文 amount', 'end marks and commas', 'currency word', 'Q1', 'other currency', 'asks: a 中文 amount'])
  ok(seen.includes(k), `the run covers "${k}"`, seen);
ok(Object.keys(oldLoggedChanged).every(k => /Q1|other currency|asks: a 中文 amount|end marks and commas/.test(k)),
   'a message v2.8 logs is refused only for a currency PFMT doesn\'t keep, a top-up (Q1), a 中文 amount next to another number, or two amounts a comma hid', Object.keys(oldLoggedChanged).join(' | '));
ok(SRV.unfiltered.length === 0, 'no read without user_id');

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} — ${pass} checks passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
