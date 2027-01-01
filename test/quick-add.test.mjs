#!/usr/bin/env node
/*
 * Quick add, shared by Telegram and the Apple Watch / iPhone Shortcut
 * (supabase/functions/_shared/quick-add.js; design .claude/team/review/watch-add/design.md §5–6):
 *
 *   • the spoken-text clean-up and 中文 amounts (§5.2): the design's 32 cases
 *     and the edges around them (times, measure words, 毛 / 角 in words);
 *   • every message in test/pfmt-telegram.test.mjs reads exactly as before;
 *   • "far above your usual" (§6.2): the design's 16 cases;
 *   • every refusal and note code decideQuickAdd gives;
 *   • the two owner switches (Q1 a category word after the amount, Q2 a bare amount);
 *   • the loader: every read filtered by user_id, a stable order, the owed
 *     items read only when they matter;
 *   • 1,000 seeded random messages over random books, through the Telegram
 *     handler and the watch handler on the same stubbed data: the same row, or
 *     the same refusal code, every time (SEED=n replays one run);
 *   • what changes for Telegram: 中文 amounts, stray commas and end marks now log.
 *   • the fix round (cr-1 MUST-1; the Accountant's MUST-1, MUST-2, SHOULD-1; the CEO's
 *     table): 块 as a measure word, times, more spoken forms, other currencies refused.
 *     test/telegram-old-vs-new.test.mjs compares the whole Telegram bot with v2.8's.
 *
 * Runs on an older tree too (the fail-before run): what needs the shared
 * module counts as failed there, and the Telegram checks run on the old bot.
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import { makeServer } from './watch-stub.mjs';

let pass = 0, fail = 0;
const ok = (c, name, detail) => { if (c) { pass++; return; } fail++; console.log(`  ✗ ${name}${detail !== undefined ? ' — ' + String(detail).slice(0, 600) : ''}`); };
const group = name => console.log(`\n── ${name}`);
console.log('\nquick add (shared by pfmt-telegram and pfmt-watch-add)\n');

const QA = await import('../supabase/functions/_shared/quick-add.js').catch(e => { console.log(`  (no shared module here: ${e.code || e.message})`); return null; });
const need = async (name, fn) => { if (!QA) return ok(false, name, 'supabase/functions/_shared/quick-add.js is missing'); try { await fn(); } catch (e) { ok(false, name, e.stack); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── 1. The clean-up and 中文 amounts (§5.2) ─────────────────────────
group('spoken text and 中文 amounts');
const CASES = [   // [said, amount, description, currency?] — the design's 32 (tools/quick-add-text.proto.mjs)
  ['咖啡五块八', 5.8, '咖啡'], ['咖啡五块八毛', 5.8, '咖啡'], ['咖啡5块8', 5.8, '咖啡'], ['午餐十二块五', 12.5, '午餐'], ['午餐12块5', 12.5, '午餐'],
  ['打车二十五块', 25, '打车'], ['停车八毛', 0.8, '停车'], ['面包三块五毛五分', 3.55, '面包'], ['糖五块零八分', 5.08, '糖'], ['糖五块零八', 5.08, '糖'],
  ['房租一千二百块', 1200, '房租'], ['房租一千二块', 1200, '房租'], ['咖啡五点八', 5.8, '咖啡'], ['咖啡5.8元', 5.8, '咖啡'], ['5.8元咖啡', 5.8, '咖啡'],
  ['两杯咖啡9.8', 9.8, '两杯咖啡'], ['统一绿茶3块', 3, '统一绿茶'], ['点心12块', 12, '点心'], ['一百块', 100, 'Expense'], ['两块', 2, 'Expense'], ['十块 咖啡', 10, '咖啡'],
  ['一万二千块', 12000, 'Expense'], ['马币二十五块 nasi lemak', 25, 'nasi lemak', 'MYR'], ['咖啡五块新币', 5, '咖啡', 'SGD'], ['咖啡五块八毛', 5.8, '咖啡'],
  ['Coffee, $5.80.', 5.8, 'Coffee'], ['ｃｏｆｆｅｅ　５.８０', 5.8, 'coffee'], ['lunch 1,234.50.', 1234.5, 'lunch'], ['Mr. Tan lunch 12.50', 12.5, 'Mr. Tan lunch'],
  ['一百二十块五毛', 120.5, 'Expense'], ['十五块', 15, 'Expense'], ['二十块零五分', 20.05, 'Expense'],
];
ok(CASES.length === 32, 'the design\'s 32 clean-up cases are all here', CASES.length);
// The edges: what must NOT be read as money, and the new forms around them.
const EDGES = [
  ['停车八毛钱', 0.8, '停车'], ['咖啡五块八毛钱', 5.8, '咖啡'], ['房租1,234元', 1234, '房租'], ['咖啡 美金5', 5, '咖啡', 'USD'], ['taxi 澳元30', 30, 'taxi', 'AUD'],
  ['二百五十块', 250, 'Expense'], ['一百零五块', 105, 'Expense'], ['两万五块', 25000, 'Expense'], ['5块8', 5.8, 'Expense'], ['咖啡五点零八', 5.08, '咖啡'],
  ['三点二十 咖啡 5', 5, '三点二十 咖啡'],          // a time (三点二十) is no amount
  ['三角梅 15', 15, '三角梅'], ['羽毛球 20', 20, '羽毛球'], // 角 / 毛 inside a word are no amount
  ['lunch 12.50!', 12.5, 'lunch'], ['lunch 12.50？', 12.5, 'lunch'], ['lunch，12.50。', 12.5, 'lunch'], ['coffee: 5.80', 5.8, 'coffee'],
];
await need('the clean-up reads every case as the design says', () => {
  for (const [said, amount, description, currency] of [...CASES, ...EDGES]) {
    const r = QA.readQuickAdd(said), p = r.parsed;
    ok(p && p.amount === amount && p.description === description && (currency ? p.currency === currency : !p.currency),
       `"${said}" reads as ${currency || ''}${amount} "${description}"`, JSON.stringify(r));
  }
  // (Before the fix round this also pinned "一块蛋糕 5" and "午餐12块50" as two amounts: cr-1 MUST-1 and the
  // CEO's acceptance table make the first log 5 "一块蛋糕" as before 2.9, and design §5.2 step 4 reads 12块50 as 12.50.)
  const refused = [['五五块', 'no_amount'], ['coffee', 'no_amount'], ['咖啡', 'no_amount'], ['万块', 'no_amount'],
                   ['x'.repeat(201) + ' 5', 'too_long'], ['零块', 'no_amount']];
  for (const [said, code] of refused) ok(QA.readQuickAdd(said).refuse === code, `"${said.slice(0, 30)}" is refused: ${code}`, JSON.stringify(QA.readQuickAdd(said)));
  ok(QA.quickAddText('Mr. Tan lunch 12.50') === 'Mr. Tan lunch 12.50' && QA.quickAddText('  a   b  ') === 'a b', 'a mark inside the text stays; spaces collapse');
  ok(QA.zhInt('一千二') === 1200 && QA.zhInt('一百二') === 120 && QA.zhInt('一万二') === 12000 && QA.zhInt('十') === 10 && QA.zhInt('五五') === null,
     'Chinese numbers: the spoken short form, and no number from "五五"');
  ok(QA.readQuickAdd('一千万块').parsed.amount === 10000000 && QA.readQuickAdd('一千万零一块').refuse === 'no_amount', 'the amount still passes the parser\'s bounds (at most 10,000,000)');
});

// ── 1b. The fix round: everyday 中文, more spoken forms, other currencies ──
// cr-1 MUST-1 (块 as a measure word or "together", 点 then 刻 / 钟 / 半 is a time),
// the Accountant's MUST-1 (N块D毛E, N块DE, D毛E, 零D毛), MUST-2 (other-currency
// words never log as S$) and SHOULD-1 (the 毛 / 角 rule on the words as said),
// and the CEO's rule: digits left over right after an amount ask.
group('the fix round: the CEO\'s acceptance table, then the edges around it');
const reads = (said, amount, description) => { const r = QA.readQuickAdd(said), p = r.parsed;
  ok(p && p.amount === amount && p.description === description && !p.currency, `"${said}" reads as ${amount} "${description}"`, JSON.stringify(r)); };
const asks = (said, amounts) => { const r = QA.readQuickAdd(said);
  ok(r.refuse === 'ambiguous' && same(r.fill.amounts, amounts), `"${said}" asks: two amounts (${amounts.join(' and ')})`, JSON.stringify(r)); };
await need('the CEO\'s acceptance table', () => {
  reads('五块钱咖啡', 5, '咖啡'); reads('咖啡五块钱', 5, '咖啡');
  reads('咖啡五块八', 5.8, '咖啡');
  reads('一块蛋糕 5', 5, '一块蛋糕');
  reads('和朋友一块吃饭 30', 30, '和朋友一块吃饭'); reads('跟同事一块儿午饭 15', 15, '跟同事一块儿午饭'); reads('两块面包 4', 4, '两块面包');
  ok(QA.readQuickAdd('买了一块蛋糕').refuse === 'no_amount', '"买了一块蛋糕" has no amount: refused, as before 2.9', JSON.stringify(QA.readQuickAdd('买了一块蛋糕')));
  reads('三点一刻 咖啡 5', 5, '三点一刻 咖啡'); reads('十二点三刻 午餐 12', 12, '十二点三刻 午餐');
  reads('三块五毛五', 3.55, 'Expense'); reads('九块九毛九', 9.99, 'Expense'); reads('咖啡五块八毛五', 5.85, '咖啡'); reads('五块八五', 5.85, 'Expense'); reads('八毛五', 0.85, 'Expense');
  reads('十块零五毛', 10.5, 'Expense'); reads('十块零五', 10.05, 'Expense'); reads('十块零五分', 10.05, 'Expense');
  for (const [said, code] of [['拉面1000日元', 'JPY'], ['50块人民币', 'CNY'], ['港币200 lunch', 'HKD'], ['ramen 1000 yen', 'JPY']]) {
    const r = QA.readQuickAdd(said);
    ok(r.refuse === 'no_currency' && r.fill.currency === code, `"${said}" is refused: no_currency (${code}), never logged as S$`, JSON.stringify(r));
  }
  reads('买八角三块', 3, '买八角');
});
await need('around the table', () => {
  // 块 as a measure word, with any digits; 块钱 and 元 are always money.
  reads('一块蛋糕 12.50', 12.5, '一块蛋糕'); reads('1块蛋糕 5', 5, '1块蛋糕'); reads('三块蛋糕十五块', 15, '三块蛋糕'); reads('一块蛋糕五块八', 5.8, '一块蛋糕');
  reads('两块钱面包', 2, '面包'); reads('五元咖啡', 5, '咖啡'); reads('两块', 2, 'Expense'); reads('十块 咖啡', 10, '咖啡');
  // A whole number right before a Chinese word is a count, not an amount (as before 2.9); a decimal still gets its space.
  reads('3个人吃饭 45', 45, '3个人吃饭'); reads('2杯咖啡 10', 10, '2杯咖啡'); reads('12.50午餐', 12.5, '午餐');
  ok(QA.readQuickAdd('100午餐').refuse === 'no_amount', '"100午餐": a count, no amount (as before 2.9)');
  // Times: 点 then 刻 / 钟 / 半 / 十 / 分, a Chinese word, or two Arabic digits.
  reads('三点半 咖啡 4', 4, '三点半 咖啡'); reads('三点钟 咖啡 4', 4, '三点钟 咖啡'); reads('三点一起吃饭 20', 20, '三点一起吃饭');
  reads('电影3点20 12块', 12, '电影3点20'); reads('午餐2人 30', 30, '午餐2人'); reads('三点20 咖啡 5', 5, '三点20 咖啡'); reads('咖啡五点八', 5.8, '咖啡'); reads('咖啡5点8', 5.8, '咖啡');
  // The spoken forms of design §5.2 step 4, Arabic digits too.
  reads('午餐12块50', 12.5, '午餐'); reads('五块两毛', 5.2, 'Expense'); reads('一百块零五毛', 100.5, 'Expense'); reads('八毛钱咖啡', 0.8, '咖啡');
  // 毛 / 角 checked on the words as said: a Chinese word or a digit right after keeps them words.
  reads('八角3块', 3, '八角'); reads('三角梅十块', 10, '三角梅'); reads('羽毛球二十块', 20, '羽毛球');
  // Digits left over right after an amount, or a last digit that counts the next word: ask.
  asks('十块一杯', [10, 1]); asks('五块两杯', [5, 2]); asks('五块八五六', [5.85, 6]); asks('十二块五十', [12.5, 10]);
  asks('买了十块零五一杯', [10.05, 1]); asks('五块八五咖啡', [5.8, 5]); asks('五块八分五', [5.08, 5]);   // the amount as said, and the stray digit
  // A Chinese amount and another number in the same message: ask, never pick one.
  asks('八角 5', [0.8, 5]); asks('咖啡五块八 5', [5.8, 5]); asks('got 50 from alex 一块', [50, 1]);
  // Other currencies: words and codes; with no figure it is "no amount"; look-alike words are words.
  for (const [said, code] of [['coffee 5 eur', 'EUR'], ['€5 coffee', 'EUR'], ['coffee £3', 'GBP'], ['taxi 300 thb', 'THB'], ['泰铢300 taxi', 'THB'], ['欧元5 咖啡', 'EUR'],
                              ['英镑3 coffee', 'GBP'], ['台币100 珍奶', 'TWD'], ['韩元5000 lunch', 'KRW'], ['lunch 50 RMB', 'CNY'], ['港元200 lunch', 'HKD'], ['寿司1000円', 'JPY']]) {
    const r = QA.readQuickAdd(said);
    ok(r.refuse === 'no_currency' && r.fill.currency === code, `"${said}" → no_currency ${code}`, JSON.stringify(r));
  }
  ok(QA.readQuickAdd('日元').refuse === 'no_amount' && QA.readQuickAdd('Yen lunch').refuse === 'no_amount', 'a currency word with no figure: no amount');
  reads('Europe trip 500', 500, 'Europe trip'); reads('eureka 5', 5, 'eureka'); reads('hyena 5', 5, 'hyena');
  ok(QA.quickAddText('拉面1000日元') === '拉面 1000 JPY' && QA.otherCurrency('ramen 1000 yen') === 'JPY' && QA.otherCurrency('lunch 12') === '', 'the clean-up names the code; otherCurrency reads it');
  // A colon with no digit before it goes (O5: "咖啡：5.8"); one in a time stays.
  reads('咖啡：5.8', 5.8, '咖啡'); reads('12:30 lunch 8', 8, '12:30 lunch');
});
await need('an English currency code counts only where it touches the amount (cr-2 MUST-1)', () => {
  // CNY is Chinese New Year in Singapore, and Yen a name: these log as v2.8 logged them.
  reads('CNY dinner 120', 120, 'CNY dinner'); reads('cny goodies 45', 45, 'cny goodies'); reads('CNY angbao 88', 88, 'CNY angbao'); reads('pre-CNY shopping 200', 200, 'pre-CNY shopping');
  reads('lunch with yen 12', 12, 'lunch with yen'); reads('Yen birthday gift 30', 30, 'Yen birthday gift'); reads('Lunch with Yen 12', 12, 'Lunch with Yen'); reads('THB massage 40', 40, 'THB massage');
  ok(QA.readQuickAdd('got 46 from yen').parsed && QA.readQuickAdd('got 46 from yen').parsed.amount === 46, '"got 46 from yen" is money in from Yen, 46', JSON.stringify(QA.readQuickAdd('got 46 from yen')));
  ok(['CNY dinner 120', 'lunch with yen 12', 'got 46 from yen', 'Yen birthday gift 30', 'pre-CNY shopping 200'].every(m => QA.otherCurrency(m) === ''), 'otherCurrency: a code away from the amount is a word');
  // Touching the amount: after it, joined before it, first in the message, or in capitals.
  for (const [said, code] of [['ramen 1000 yen', 'JPY'], ['ramen 1000yen', 'JPY'], ['yen 1000 ramen', 'JPY'], ['JPY1000 ramen', 'JPY'], ['ramen 1000jpy', 'JPY'], ['ramen JPY 1000', 'JPY'],
                              ['lunch 50 rmb', 'CNY'], ['rmb 50 lunch', 'CNY'], ['hotel 120 EUR', 'EUR'], ['EUR 120 hotel', 'EUR'], ['massage 40 thb', 'THB'], ['-JPY 50 refund', 'JPY']]) {
    const r = QA.readQuickAdd(said);
    ok(r.refuse === 'no_currency' && r.fill.currency === code, `"${said}" → no_currency ${code}`, JSON.stringify(r));
  }
  // cny is no English code (人民币 and rmb are); a Chinese currency word refuses anywhere, as before.
  ok(QA.otherCurrency('dinner 120 cny') === '' && QA.readQuickAdd('dinner 120 cny').parsed, '"dinner 120 cny": cny is no code, the message logs');
  for (const [said, code] of [['拉面1000日元', 'JPY'], ['换日元 花了 500', 'JPY'], ['人民币 换 300', 'CNY'], ['港币 午餐 80', 'HKD']]) {
    const r = QA.readQuickAdd(said);
    ok(r.refuse === 'no_currency' && r.fill.currency === code && QA.zhOtherCurrency(said) === code, `"${said}" → no_currency ${code} (a Chinese currency word, anywhere)`, JSON.stringify(r));
  }
});

await need('seeded spoken forms read to the cent (the Accountant\'s hunt, re-done: N块D毛E分, N块D毛E, N块DE, N块零E, D毛E, Arabic too)', () => {
  // Chinese numerals in the standard form: 15 十五, 105 一百零五, 1,050 一千零五十, 12,000 一万二千, 10,005 一万零五.
  const DG = '零一二三四五六七八九';
  const sec = x => { let out = '', zero = false; [[1000, '千'], [100, '百'], [10, '十'], [1, '']].forEach(([u, name]) => {
    const d = Math.floor(x / u) % 10; if (d) { out += (zero && out ? '零' : '') + DG[d] + name; zero = false; } else if (out) zero = true; }); return out; };
  const zhNum = n => { const hi = Math.floor(n / 10000), lo = n % 10000;
    const s = (hi ? sec(hi) + '万' : '') + (lo ? (hi && lo < 1000 ? '零' : '') + sec(lo) : ''); return s.startsWith('一十') ? s.slice(1) : s; };
  ok(zhNum(15) === '十五' && zhNum(105) === '一百零五' && zhNum(1050) === '一千零五十' && zhNum(12000) === '一万二千' && zhNum(10005) === '一万零五' && zhNum(9999999) === '九百九十九万九千九百九十九',
     'the test\'s numerals are the standard ones', [15, 105, 1050, 12000, 10005].map(zhNum).join(' '));
  const rnd = sfc32(20261231, 1, 2, 3), int = n => Math.floor(rnd() * n);
  let tried = 0; const wrong = [];
  for (let k = 0; k < 4000; k++) {
    const big = rnd() < 0.3, N = big ? int(10000000) : int(1000), D = int(10), E = int(10), value = Math.round((N * 100 + D * 10 + E)) / 100;
    if (!(value > 0)) continue;
    const n = rnd() < 0.5 && N ? zhNum(N) : String(N), d = n === String(N) ? String(D) : DG[D], e = n === String(N) ? String(E) : DG[E];
    const forms = [];
    if (N) {
      if (!D && !E) forms.push(`${n}块`, `${n}块钱`, `${n}元`);
      else if (!D) forms.push(`${n}块零${e}`, `${n}块零${e}分`);
      else if (!E) forms.push(`${n}块${d}`, `${n}块${d}毛`, `${n}元${d}角`);
      else forms.push(`${n}块${d}毛${e}分`, `${n}块${d}毛${e}`, `${n}块${d}${e}`, `${n}块${d}${e}分`);
    } else if (D) forms.push(E ? `${DG[D]}毛${DG[E]}分` : `${DG[D]}毛`, E ? `${DG[D]}毛${DG[E]}` : `${DG[D]}毛钱`);
    for (const f of forms) {
      for (const said of [f, '咖啡' + f]) {
        tried++;
        const r = QA.readQuickAdd(said), p = r.parsed;
        if (!p || Math.round(p.amount * 100) !== Math.round(value * 100) || p.description !== (said === f ? 'Expense' : '咖啡')) wrong.push(`${said} → ${p ? p.amount + ' "' + p.description + '"' : r.refuse} (want ${value})`);
      }
    }
  }
  ok(tried === 29706 && wrong.length === 0, `seed 20261231: ${tried} spoken forms of random amounts (to 9,999,999.99) read right to the cent`, `${wrong.length} wrong: ${wrong.slice(0, 8).join(' | ')}`);
});

// ── 2. Telegram's own test messages read exactly as before ─────────
group('every Telegram test message reads as before');
const TG_SRC = fs.readFileSync(new URL('./pfmt-telegram.test.mjs', import.meta.url), 'utf8');
const unq = s => s.replace(/\\(.)/g, '$1');
const P_LITS = [...new Set([...TG_SRC.matchAll(/(?:P|parseQuickAdd)\('((?:[^'\\]|\\.)*)'\)/g)].map(m => unq(m[1])))];
const TG_LITS = [...new Set([...TG_SRC.matchAll(/(?:tg|fromChat)\('((?:[^'\\]|\\.)*)'/g)].map(m => unq(m[1])))];
ok(P_LITS.length === 58, 'test/pfmt-telegram.test.mjs reads 58 distinct messages with the parser', P_LITS.length);
await need('the clean-up changes none of them', () => {
  const changed = [...P_LITS, ...TG_LITS].filter(m => !same(QA.parseQuickAdd(m), QA.parseQuickAdd(QA.quickAddText(m))));
  ok(changed.length === 0, `0 of ${P_LITS.length} parser messages and ${TG_LITS.length} sent messages read differently after the clean-up`, changed.join(' | '));
});

// ── 3. Far above your usual (§6.2) ─────────────────────────────────
group('far above your usual');
await need('the design\'s 16 cases', () => {
  const r = (description, amount, category = 'Food & Drink', type = 'expense', currency = 'SGD') => ({ description, amount, category, type, currency });
  const coffee3 = [r('coffee', 5.8), r('Coffee', 6), r('coffee ', 5.5)];
  const food5 = [r('lunch', 12), r('dinner', 10), r('noodles', 15), r('kopi', 8), r('rice', 20)];
  const ask = (row, recent) => { const u = QA.usualAmount(row, recent, 'SGD'); return !!u && QA.farAbove(row.amount, u.usual) ? u.basis : false; };
  const cases = [
    ['coffee 580, item usual 5.80', r('coffee', 580), coffee3, 'item'], ['coffee 58', r('coffee', 58), coffee3, 'item'],
    ['coffee 36 (30.20 more, 6.2×)', r('coffee', 36), coffee3, 'item'], ['coffee 35 (29.20 more): no', r('coffee', 35), coffee3, false],
    ['coffee 30: no', r('coffee', 30), coffee3, false], ['coffee 5.80: no', r('coffee', 5.8), coffee3, false],
    ['2 coffee rows: category usual 12 → 580', r('coffee', 580), [...coffee3.slice(0, 2), ...food5], 'category'],
    ['category usual 12 → 45: no (< 60)', r('coffee', 45), [...coffee3.slice(0, 2), ...food5], false],
    ['category usual 12 → 60 (48 more): ask', r('coffee', 60), [...coffee3.slice(0, 2), ...food5], 'category'],
    ['no history: never ask', r('coffee', 5800), [r('coffee', 5.8)], false],
    ['MYR rows ignored for an SGD row', r('coffee', 580), coffee3.map(x => ({ ...x, currency: 'MYR' })), false],
    ['salary 30000 vs 3000', r('salary', 30000, 'Salary', 'income'), [1, 2, 3].map(() => r('salary', 3000, 'Salary', 'income')), 'item'],
    ['salary 3500: no', r('salary', 3500, 'Salary', 'income'), [1, 2, 3].map(() => r('salary', 3000, 'Salary', 'income')), false],
    ['expense rows don\'t set an income usual', r('salary', 30000, 'Salary', 'income'), [1, 2, 3].map(() => r('salary', 3000, 'Salary')), false],
    ['transfer legs ignored', r('coffee', 580), coffee3.map(x => ({ ...x, transfer_group: 'g' })), false],
    ['even count: median of the middle two', r('tea', 30), [r('tea', 2), r('tea', 3), r('tea', 4), r('tea', 100)], false],
  ];
  ok(cases.length === 16, 'all 16 here');
  for (const [name, row, recent, want] of cases) ok(ask(row, recent) === want, name, ask(row, recent));
  ok(QA.usualAmount(r('tea', 1), [r('tea', 2), r('tea', 3), r('tea', 4), r('tea', 100)], 'SGD').usual === 3.5, 'the even median is 3.50');
  ok(QA.usualAmount(r('coffee', 1), [r('coffee', 0.1), r('coffee', 0.2), r('coffee', 0.7)], 'SGD').usual === 0.2 &&
     QA.farAbove(30.2, 0.2) && !QA.farAbove(30.19, 0.2), 'worked in cents: 30.20 is exactly 30 more than 0.20, 30.19 is not');
  ok(QA.usualAmount(r('coffee', 1, 'Food & Drink', 'expense', 'SGD'), coffee3.map(x => ({ ...x, currency: undefined })), 'SGD').basis === 'item',
     'a row with no currency counts in the home currency');
});

// ── 4. Deciding: every refusal and note ─────────────────────────────
group('decideQuickAdd: every refusal and note code');
const ACC = [{ name: 'DBS Checking', currency: 'SGD', type: 'Checking' }, { name: 'Maybank', currency: 'MYR', type: 'Savings' },
             { name: 'KenTrade', currency: 'MYR', type: 'Investment' }, { name: 'Old', currency: 'SGD', is_active: false }];
const RECENT = [{ description: 'grab', category: 'Transport', account: 'DBS Checking', type: 'expense', amount: 18.4, currency: 'SGD' },
                { description: 'kopi', category: 'Drinks', account: 'DBS Checking', type: 'expense', amount: 2, currency: 'SGD' },
                { description: 'top up', category: 'Investment', account: 'DBS Checking', type: 'expense', amount: 500, currency: 'SGD' }];
const OW = (id, who, amount, cur = 'SGD', category = 'Food & Drink', date = '2026-12-01', description = 'Dinner') =>
  ({ txn: { id, type: 'expense', amount, description, category, account: 'DBS Checking', currency: cur, date, owedBy: who === 'Claim' ? '' : who }, who, back: 0, left: amount, currency: cur, days: 5 });
const E1 = '00000000-0000-4000-8000-000000000001', E2 = '00000000-0000-4000-8000-000000000002', E3 = '00000000-0000-4000-8000-000000000003';
await need('each code', () => {
  const D = (msg, owed = null, accounts = ACC, recent = RECENT, home = 'SGD') => { const r = QA.readQuickAdd(msg); return r.refuse ? r : QA.decideQuickAdd({ text: r.text, parsed: r.parsed, accounts, recent, owed, home }); };
  const refuse = (msg, code, owed, accounts) => { const d = D(msg, owed, accounts); ok(d.refuse === code, `"${msg}" → ${code}`, JSON.stringify(d)); return d; };
  ok(same(refuse('got 500 from kentrade', 'withdrawal').fill, { account: 'KenTrade', amount: 500, currency: 'MYR' }), 'withdrawal names the account, the amount and its currency');
  ok(same(refuse('kentrade 5000', 'top_up').fill, { account: 'KenTrade', amount: 5000, currency: 'SGD' }), 'top_up names the account');
  ok(D('top up 500').refuse === 'top_up' && D('top up 500').fill.account === '', 'top_up with no account named (learned Investment)');
  ok(same(refuse('USD 40 hotel', 'no_currency').fill, { currency: 'USD' }), 'no_currency');
  ok(same(refuse('lunch RM25 dbs', 'hint_other_currency').fill, { account: 'DBS Checking', accountCurrency: 'SGD', currency: 'MYR', exact: false }), 'hint_other_currency (part of a name: exact false)');
  ok(same(refuse('lunch RM25 dbs checking', 'hint_other_currency').fill, { account: 'DBS Checking', accountCurrency: 'SGD', currency: 'MYR', exact: true }), 'hint_other_currency with the whole name: exact true (design §10.1: the watch names it only then)');
  ok(QA.pickAccount(ACC, RECENT, { hint: 'DBS CHECKING', currency: 'MYR', description: 'x', type: 'expense' }, 'SGD').exact === true, 'exact ignores case and spaces at the ends, as the name match does');
  refuse('lunch 12', 'no_accounts', null, []);
  refuse('lunch 12', 'no_accounts', null, [{ name: 'Old', currency: 'SGD', is_active: false }]);
  const wc = refuse('got 30 from alex', 'which_currency', [OW(E1, 'Alex', 46), OW(E2, 'Alex', 30, 'MYR')]);
  ok(same(wc.fill, { claims: false, person: 'Alex', owed: [{ currency: 'SGD', amount: 46 }, { currency: 'MYR', amount: 30 }], currencies: ['SGD', 'MYR'] }), 'which_currency lists what is owed in each currency', JSON.stringify(wc.fill));
  ok(D('got 60 reimbursement', [OW(E1, 'Claim', 100, 'SGD', 'Claims'), OW(E2, 'Claim', 60, 'MYR', 'Claims')]).fill.claims === true, 'which_currency for claims says so');
  ['too_long', 'no_amount', 'ambiguous'].forEach(c => ok(D(c === 'too_long' ? 'x'.repeat(250) + ' 5' : c === 'ambiguous' ? 'lunch 12 15' : 'hello').refuse === c, `${c} is refused before any read`));
  const note = (msg, code, owed) => { const d = D(msg, owed); ok(d.row && d.note && d.note.code === code, `"${msg}" logs with note ${code}`, JSON.stringify(d)); return d; };
  ok(D('taxi claim 18.40').row.category === 'Claims' && D('taxi claim 18.40').note.code === 'claim_spend', '"taxi claim 18.40" → Claims, note claim_spend');
  let d = note('got 20 from alex', 'payback_part', [OW(E1, 'Alex', 46)]);
  ok(d.row.type === 'payback' && d.row.settles === E1 && d.row.description === 'Alex paid back: Dinner' && same(d.note.fill, { item: 'Dinner', left: 26, currency: 'SGD' }), 'payback_part settles that one item', JSON.stringify(d));
  note('got 46 from alex', 'payback_full', [OW(E1, 'Alex', 46)]);
  ok(note('got 50 from alex', 'payback_over', [OW(E1, 'Alex', 46)]).note.fill.left === -4, 'payback_over: 4 more than owed');
  d = note('got 40 from alex', 'payback_unlinked_person', [OW(E1, 'Alex', 30), OW(E2, 'Alex', 20, 'SGD', 'Food & Drink', '2026-12-03')]);
  ok(same(d.note.fill, { person: 'Alex', count: 2, open: 50, over: -10, currency: 'SGD' }) && !d.row.settles, 'payback_unlinked_person: two things owed, not linked');
  d = note('got 150 reimbursement', 'payback_unlinked_claims', [OW(E1, 'Claim', 100, 'SGD', 'Claims'), OW(E2, 'Claim', 30, 'SGD', 'Claims')]);
  ok(d.row.category === 'Claims' && d.note.fill.over === 20, 'payback_unlinked_claims: S$20 more than the open claims');
  ok(note('got 120 reimbursement', 'refund_no_claim', []).row.category === 'Claims', 'refund_no_claim: a refund in Claims');
  ok(note('got 46 from bob', 'income_nobody_owes', []).row.type === 'income', 'income_nobody_owes');
  d = note('got 500 from alex', 'income_more_than_owed', [OW(E1, 'Alex', 46)]);
  ok(same(d.note.fill, { claims: false, person: 'Alex', owed: [{ currency: 'SGD', amount: 46 }] }), 'income_more_than_owed names who and what is owed', JSON.stringify(d.note));
  ok(note('got 46 from company', 'income_no_claims', []).note.fill.claims === true, 'income_no_claims');
  ok(D('lunch 12.50').note === null && same(D('lunch 12.50').row, { type: 'expense', amount: 12.5, description: 'lunch', category: 'Other', account: 'DBS Checking', currency: 'SGD' }),
     'a plain expense: the row, no note');
  const before = QA.readQuickAdd('got 20 from alex').parsed, copy = JSON.stringify(before);
  QA.decideQuickAdd({ text: 'got 20 from alex', parsed: before, accounts: ACC, recent: RECENT, owed: [OW(E1, 'Alex', 46)], home: 'SGD' });
  ok(JSON.stringify(before) === copy, 'deciding never changes the parsed message it was given');
  ok(D('got 20 from alex', [OW(E3, 'Alex', 46, 'MYR')]).row.currency === 'MYR' && D('got 20 from alex', [OW(E3, 'Alex', 46, 'MYR')]).row.account === 'Maybank',
     'a payback takes the owed item\'s currency, in an account that holds it');
});

// ── 5. The two owner switches ──────────────────────────────────────
group('owner switches: Q1 a category word, Q2 a bare amount');
await need('Q1 and Q2 as built (recommended answers)', () => {
  const D = (msg, accounts = ACC, recent = RECENT) => { const r = QA.readQuickAdd(msg); return QA.decideQuickAdd({ text: r.text, parsed: r.parsed, accounts, recent, owed: [], home: 'SGD' }); };
  ok(QA.CATEGORY_WORD_AFTER_AMOUNT === true && QA.BARE_AMOUNT_LOGS === true, 'built as recommended: Q1 yes, Q2 keep logging');
  let d = D('grab 12.40 transport');
  ok(d.row.category === 'Transport' && d.row.account === 'DBS Checking', '"grab 12.40 transport": Transport, the usual account', JSON.stringify(d.row));
  d = D('lunch 9 food');
  ok(d.row.category === 'Food & Drink', '"lunch 9 food": the first word of one category name', JSON.stringify(d.row));
  ok(D('tea 3 drinks').row.category === 'Drinks', 'a category from your own past rows counts ("drinks")');
  ok(D('grab 18.40 maybank').row.account === 'Maybank' && D('grab 18.40 maybank').row.category === 'Transport', 'a word that names an account stays an account');
  ok(D('cab 9 travel', [...ACC, { name: 'Travel card', currency: 'SGD' }]).row.account === 'Travel card' && D('cab 9 travel', [...ACC, { name: 'Travel card', currency: 'SGD' }]).row.category === 'Other',
     'an account wins over a category of the same word');
  ok(D('fix 30 gain/loss').row.category === 'Other' && D('fix 30 transfer').row.category === 'Other', 'never a balance adjustment\'s or a transfer\'s category');
  ok(D('bonus 500 salary').row.type === 'income' && D('bonus 500 salary').row.category === 'Salary', '"bonus 500 salary": money in, filed under Salary');
  ok(D('+500 salary').row.category === 'Other', '"+500 salary": the word comes before nothing, so it is the description, not a category');
  ok(D('top up 500 investment').refuse === 'top_up', 'a top-up word with the category word Investment is still a transfer (refused)');
  ok(QA.categoryWord({ type: 'payback', hint: 'transport', description: 'x' }, ACC, RECENT) === '', 'never on a payback (its category is the owed item\'s)');
  ok(D('taxi claim 18.40').row.category === 'Claims', 'a claim stays in Claims');
  ok(QA.readQuickAdd('5.80').parsed && D('5.80').row.description === 'Expense' && D('5.80').row.category === 'Other', 'Q2: "5.80" logs Expense · Other');
  // The switches flipped (a copy of the module with the other answers): what changes, and nothing else.
  const src = fs.readFileSync(new URL('../supabase/functions/_shared/quick-add.js', import.meta.url), 'utf8')
    .replace('export const CATEGORY_WORD_AFTER_AMOUNT = true;', () => 'export const CATEGORY_WORD_AFTER_AMOUNT = false;')
    .replace('export const BARE_AMOUNT_LOGS = true;', () => 'export const BARE_AMOUNT_LOGS = false;')
    .replace("from './shared-money-rules.js'", () => `from '${new URL('../supabase/functions/_shared/shared-money-rules.js', import.meta.url).href}'`);
  const tmp = fs.mkdtempSync('/tmp/pfmt-qa-flip-'), file = `${tmp}/quick-add.mjs`;
  fs.writeFileSync(file, src);
  return import(file).then(F => {
    const Df = msg => { const r = F.readQuickAdd(msg); return r.refuse ? r : F.decideQuickAdd({ text: r.text, parsed: r.parsed, accounts: ACC, recent: RECENT, owed: [], home: 'SGD' }); };
    ok(F.CATEGORY_WORD_AFTER_AMOUNT === false && Df('grab 12.40 transport').row.category === 'Transport' && Df('lunch 9 food').row.category === 'Other',
       'Q1 off: the word is only an account hint ("lunch 9 food" → Other; grab keeps its past category)');
    ok(Df('5.80').refuse === 'bare_amount' && Df('+3000').row.type === 'income' && Df('expense 5').row.description === 'expense' && Df('5.80 dbs').row,
       'Q2 off: "5.80" is refused (bare_amount); "+3000", "expense 5" and "5.80 dbs" still log');
    fs.rmSync(tmp, { recursive: true, force: true });
  });
});
await need('the form\'s category lists match index.html', () => {
  const HTML = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const exp = JSON.parse(HTML.match(/const EXPENSE_CATS = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
  const inc = JSON.parse(HTML.match(/const income {2}= (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
  ok(same(QA.STANDARD_CATEGORIES.expense, exp) && same(QA.STANDARD_CATEGORIES.income, inc), 'STANDARD_CATEGORIES = EXPENSE_CATS and the income list', JSON.stringify([exp, inc]));
});

// ── 6. The loader: every read by user_id ───────────────────────────
group('loadQuickAddBook');
const UID = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
await (async () => {
  if (!QA) return ok(false, 'the loader', 'no shared module');
  const S = makeServer();
  const add = (t, r) => S.tables[t].push(r);
  for (const u of [UID, OTHER]) {
    add('accounts', { user_id: u, name: u === UID ? 'DBS' : 'Other bank', currency: 'SGD', is_active: true, type: 'Checking' });
    add('transactions', { id: crypto.randomUUID(), user_id: u, type: 'expense', amount: 9, description: 'kopi', category: 'Drinks', account: 'DBS', currency: 'SGD', date: '2026-12-20', created_at: '2026-12-20T01:00:00Z', owed_by: u === UID ? 'Alex' : 'Bob', transfer_group: null, settles: null });
  }
  add('transactions', { id: 'ffffffff-0000-4000-8000-000000000001', user_id: UID, type: 'expense', amount: 5, description: 'old', category: 'Old', account: 'DBS', currency: 'SGD', date: '2026-06-01', created_at: '2026-06-01T01:00:00Z', owed_by: null, transfer_group: null });
  add('transactions', { id: 'ffffffff-0000-4000-8000-000000000002', user_id: UID, type: 'expense', amount: 50, description: 'To OCBC', category: 'Transfer', account: 'DBS', currency: 'SGD', date: '2026-12-21', created_at: '2026-12-21T01:00:00Z', owed_by: null, transfer_group: 'tg1' });
  const get = async path => { const r = await S.fetch(`https://proj.supabase.co/rest/v1/${path}`); if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); };
  const P = t => QA.readQuickAdd(t);
  let book = await QA.loadQuickAddBook(get, { uid: UID, home: 'SGD', today: '2026-12-31', parsed: P('lunch 12').parsed, text: 'lunch 12' });
  ok(book.accounts.length === 1 && book.recent.length === 1 && book.recent[0].description === 'kopi' && book.owed === null,
     'accounts and the last 180 days, this account only; transfer legs and older rows out; no owed read for a plain expense', JSON.stringify(book));
  ok(S.reads.length === 2 && S.reads.some(u => /select=description,category,account,type,transfer_group,amount,currency&order=date\.desc,created_at\.desc,id\.asc&limit=2000/.test(u)),
     'the recent read has amount and currency, a fixed tie order and 2,000 rows at most', S.reads.join(' | '));
  ok(S.reads.some(u => u.includes('date=gte.2026-07-04')), 'the 180 days count back from the Singapore day given (2026-07-04)', S.reads.join(' | '));
  S.reads.length = 0;
  book = await QA.loadQuickAddBook(get, { uid: UID, home: 'SGD', today: '2026-12-31', parsed: P('got 9 from alex').parsed, text: 'got 9 from alex' });
  ok(book.owed && book.owed.length === 1 && book.owed[0].who === 'Alex', 'money in from someone reads the open owed items, this account\'s only', JSON.stringify(book.owed));
  ok(S.reads.length >= 3 && S.unfiltered.length === 0 && S.reads.every(u => u.includes(`user_id=eq.${UID}`)), 'every read is filtered by user_id', S.reads.join(' | '));
  S.reads.length = 0;
  book = await QA.loadQuickAddBook(get, { uid: UID, home: 'SGD', today: '2026-12-31', parsed: P('got 500 from kentrade').parsed, text: 'got 500 from kentrade' });
  ok(Array.isArray(book.owed), '"got 500 from kentrade" with no KenTrade account still reads owed (a person)…');
  S.tables.accounts.push({ user_id: UID, name: 'KenTrade', currency: 'MYR', is_active: true, type: 'Investment' });
  S.reads.length = 0;
  book = await QA.loadQuickAddBook(get, { uid: UID, home: 'SGD', today: '2026-12-31', parsed: P('got 500 from kentrade').parsed, text: 'got 500 from kentrade' });
  ok(book.owed === null && S.reads.length === 2, '…but a transfer out of your own investment account reads nothing owed (it is refused first, as Telegram did)', S.reads.join(' | '));
  // A page at a time: 2,500 owed rows come back whole.
  for (let i = 0; i < 2500; i++) add('transactions', { id: `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, '0')}`, user_id: UID, type: 'expense', amount: 1, description: 'd' + i, category: 'Claims', account: 'DBS', currency: 'SGD', date: '2026-11-01', created_at: '2026-11-01T00:00:00Z', owed_by: null, transfer_group: null });
  S.reads.length = 0;
  book = await QA.loadQuickAddBook(get, { uid: UID, home: 'SGD', today: '2026-12-31', parsed: P('got 9 reimbursement').parsed, text: 'got 9 reimbursement' });
  ok(book.owed.length === 2501 && S.reads.filter(u => u.includes('or=(owed_by')).length === 4, '2,500 owed rows are read a page at a time (4 pages, the last empty)', `${book.owed.length} items, ${S.reads.length} reads`);
})().catch(e => ok(false, 'the loader ran to the end', e.stack));

// ── 7. Telegram and the watch never disagree: 1,000 random messages ─
group('1,000 random messages: the Telegram handler and the watch handler give the same row or the same refusal');
// sfc32, seeded (a sound generator; qa-gate.md). SEED=n replays a run.
const SEED = Number(process.env.SEED || 20261231);
function sfc32(a, b, c, d) { return () => { a |= 0; b |= 0; c |= 0; d |= 0; const t = (((a + b) | 0) + d) | 0; d = (d + 1) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); c = (c + t) | 0; return (t >>> 0) / 4294967296; }; }
await (async () => {
  let fns = null;
  const { loadFunctions } = await import('./watch-stub.mjs');
  globalThis.fetch = (...a) => SRV.fetch(...a);
  fns = await loadFunctions();
  if (!fns.telegram || !fns.watch) return ok(false, 'both functions load', String((fns.watchError || fns.telegramError || {}).code || (fns.watchError || fns.telegramError || {}).message));
  const rnd = sfc32(SEED, 0x9e3779b9, 0x243f6a88, 0xb7e15162);
  const pick = a => a[Math.floor(rnd() * a.length)];
  const amt = () => pick(['5', '12.50', '18.40', '46', '1,234.50', '0.80', '3000', '30', '580', '9.80', '120']);
  const zhAmt = () => pick(['五块八', '5块8', '十二块五', '八毛', '5.8元', '二十五块', '一千二百块', '三块五毛五分']);
  const MSG = [
    () => `${pick(['coffee', 'lunch', 'grab', 'kopi', 'parking', 'books', 'Coffee'])} ${amt()}`,
    () => `${pick(['coffee', 'lunch', 'grab'])} ${amt()}${pick(['.', ',', '!', ''])}`,
    () => `${pick(['Coffee', 'Lunch'])}, $${amt()}.`,
    () => `${pick(['咖啡', '午餐', '打车', '面包'])}${zhAmt()}`,
    () => `${pick(['马币', '新币', '美元'])}${pick(['二十五块', '10块'])} ${pick(['nasi lemak', 'lunch'])}`,
    () => `${pick(['RM', 'S$', 'US$', 'A$', '$', ''])}${amt()} ${pick(['nasi lemak', 'coffee', 'hotel'])}`,
    () => `${pick(['lunch', 'grab'])} ${amt()} ${pick(['maybank', 'dbs', 'card', 'transport', 'food', 'drinks', 'travel', 'wise', 'kentrade', 'claim'])}`,
    () => `got ${amt()} from ${pick(['alex', 'Alex Tan', 'mei', 'company', 'kentrade', 'dad', 'bob'])}${pick(['', ' to maybank', ' into dbs', ' pay back'])}`,
    () => `${pick(['got', 'received'])} ${pick(['', 'RM', 'S$'])}${amt()} ${pick(['reimbursement', 'claim', 'salary', 'bonus'])}`,
    () => `${pick(['taxi claim', 'claim taxi', 'taxi'])} ${amt()}${pick(['', ' to claim', ' claim'])}`,
    () => `${pick(['salary', 'bonus', 'dbs dividend', 'maid salary', 'pay rent', 'income'])} ${amt()}`,
    () => `${pick(['+', '-', ''])}${amt()} ${pick(['kentrade', 'kentrade withdrawal', 'salary', 'moomoo'])}`,
    () => `${pick(['kentrade', 'top up', 'top up kentrade', 'transfer to moomoo', 'kentrade fee', 'ezlink top up', 'binance spot'])} ${amt()}`,
    () => pick(['lunch 12 15', 'hello', 'coffee', '咖啡', '一块蛋糕 5', amt(), '+' + amt(), 'x'.repeat(205) + ' 5', 'USD 40 hotel', 'lunch RM25 dbs', 'grab to terminal 3 18.40']),
    // the fix round: everyday 中文, more spoken forms, other currencies, digits left over
    () => pick(['和朋友一块吃饭 30', '跟同事一块儿午饭 15', '两块面包 4', '买了一块蛋糕', '三点一刻 咖啡 5', '十二点三刻 午餐 12', '五块钱咖啡', '三块五毛五', '十块零五毛',
                '八毛五', '拉面1000日元', '港币200 lunch', 'ramen 1000 yen', '买八角三块', '十块一杯', '咖啡五块八 5', '3个人吃饭 45', '电影3点20 12块']),
  ];
  const ACCS = [{ name: 'DBS Checking', currency: 'SGD', type: 'Checking' }, { name: 'Maybank', currency: 'MYR', type: 'Savings' }, { name: 'UOB Card', currency: 'SGD', type: 'Credit' },
                { name: 'Wise', currency: 'USD', type: 'Checking' }, { name: 'Old card', currency: 'SGD', type: 'Credit', is_active: false }, { name: 'Cash', currency: '', type: 'Cash' },
                { name: 'KenTrade', currency: 'MYR', type: 'Investment' }, { name: 'Moomoo', currency: 'SGD', type: 'Investment' }, { name: 'Binance Spot', currency: 'USD', type: 'Crypto' },
                { name: 'Travel card', currency: 'SGD', type: 'Credit' }];
  const DESC = ['coffee', 'lunch', 'grab', 'kopi', 'salary', 'parking', 'top up', 'kentrade fee', 'ezlink top up', 'Coffee', '咖啡'];
  const CATS = ['Food & Drink', 'Transport', 'Drinks', 'Investment', 'Salary', 'Car', 'Other', 'Claims', 'Travel'];
  const today = new Date(Date.now() + 480 * 60000).toISOString().slice(0, 10);
  let n = 0, differ = 0, logged = 0;
  const codes = {};
  const BOOKS = 50, PER = 20;
  for (let b = 0; b < BOOKS; b++) {
    SRV = makeServer();
    const uid = `00000000-0000-4000-8000-${String(b).padStart(12, '0')}`, home = rnd() < 0.8 ? 'SGD' : 'MYR';
    SRV.tables.preferences.push({ user_id: uid, currency: home, language: 'en' });
    SRV.tables.telegram_links.push({ user_id: uid, chat_id: String(1000 + b) });
    const accs = ACCS.filter(() => rnd() < 0.7);
    accs.forEach(a => SRV.tables.accounts.push({ user_id: uid, ...a }));
    const live = accs.filter(a => a.is_active !== false);
    const T = SRV.tables.transactions;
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
    const key = 'pfw_' + crypto.randomBytes(32).toString('base64url');
    SRV.addKey(uid, crypto.createHash('sha256').update(key).digest('hex'), 'Apple Watch', 'en', 'watch');
    for (let m = 0; m < PER; m++) {
      const msg = pick(MSG)(); n++;
      const snap = JSON.stringify(SRV.tables);
      // Telegram
      const tgCount = SRV.tables.transactions.length;
      const secret = await (await import('../supabase/functions/pfmt-telegram/parse.js')).webhookSecret('svc');
      const tr = await (await fns.telegram(new Request('https://fn/pfmt-telegram', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret },
        body: JSON.stringify({ message: { chat: { id: 1000 + b, type: 'private' }, text: msg } }) }))).json();
      const tRow = SRV.tables.transactions.length > tgCount ? SRV.tables.transactions[SRV.tables.transactions.length - 1] : null;
      const tOut = tRow ? { row: { type: tRow.type, amount: tRow.amount, description: tRow.description, category: tRow.category, account: tRow.account, currency: tRow.currency, settles: tRow.settles || null } }
                        : { code: tr.code || JSON.stringify(tr) };
      SRV.tables = JSON.parse(snap); SRV.keys.forEach(k => { k.minute_n = 0; k.day_n = 0; }); SRV.rpcs.length = 0;
      // The watch (confirm: true, so its two questions don't stop it; they come after the decision)
      const wr = await (await fns.watch(new Request('https://fn/pfmt-watch-add', { method: 'POST', body: JSON.stringify({ key, text: msg, confirm: true }) }))).json();
      const booked = SRV.rpcs.find(r => r.name === 'pfmt_watch_book');
      const wOut = wr.status === 'logged' && booked ? { row: { ...booked.args.p_row, settles: booked.args.p_row.settles || null } } : { code: wr.reason || wr.status };
      SRV.tables = JSON.parse(snap);
      if (!same(tOut, wOut)) { differ++; if (differ <= 5) console.log(`    differ: ${JSON.stringify(msg)}\n      telegram ${JSON.stringify(tOut)}\n      watch    ${JSON.stringify(wOut)}`); }
      if (tOut.row) logged++; else codes[tOut.code] = (codes[tOut.code] || 0) + 1;
    }
  }
  console.log(`    seed ${SEED}: ${n} messages, ${differ} differ; ${logged} logged; refused ${JSON.stringify(codes)}`);
  ok(n === 1000 && differ === 0, `seed ${SEED}: ${n} messages over ${BOOKS} random books, the same answer every time (${logged} logged; refused ${JSON.stringify(codes)})`, `${differ} differ`);
  ok(logged > 400 && Object.keys(codes).length >= 8, 'the run covers logged rows and at least 8 refusal codes', JSON.stringify(codes));
  ok(SRV.unfiltered.length === 0, 'no read without user_id in the whole run');
})().catch(e => ok(false, 'the 1,000-message run ran to the end', e.stack));
var SRV;

// ── 8. What changes for Telegram (the old bot refused these) ───────
group('what changes for Telegram: 中文 amounts, commas and end marks now log');
await (async () => {
  SRV = makeServer();
  const uid = '33333333-3333-4333-8333-333333333333';
  SRV.tables.preferences.push({ user_id: uid, currency: 'SGD', language: 'en' });
  SRV.tables.telegram_links.push({ user_id: uid, chat_id: '777' });
  SRV.tables.accounts.push({ user_id: uid, name: 'DBS Checking', currency: 'SGD', is_active: true, type: 'Checking' }, { user_id: uid, name: 'Maybank', currency: 'MYR', is_active: true, type: 'Savings' });
  SRV.tables.transactions.push({ id: crypto.randomUUID(), user_id: uid, type: 'expense', amount: 18.4, description: 'grab', category: 'Taxi', account: 'DBS Checking', currency: 'SGD',
                                 date: new Date(Date.now() + 480 * 60000).toISOString().slice(0, 10), created_at: new Date().toISOString(), owed_by: null, transfer_group: null });
  globalThis.fetch = (...a) => SRV.fetch(...a);
  const { loadFunctions } = await import('./watch-stub.mjs');
  const fns = await loadFunctions({ watch: false });
  const tgFn = fns.telegram;
  const { webhookSecret } = await import('../supabase/functions/pfmt-telegram/parse.js');
  const secret = await webhookSecret('svc');
  const send = async text => { const before = SRV.tables.transactions.length; SRV.sent.length = 0;
    await tgFn(new Request('https://fn/pfmt-telegram', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret }, body: JSON.stringify({ message: { chat: { id: 777, type: 'private' }, text } }) }));
    return { row: SRV.tables.transactions.length > before ? SRV.tables.transactions[SRV.tables.transactions.length - 1] : null, reply: (SRV.sent[0] || {}).text || '' }; };
  let r = await send('咖啡五块八');
  ok(r.row && r.row.amount === 5.8 && r.row.description === '咖啡' && /Logged <b>咖啡<\/b> −S\$5\.80/.test(r.reply), 'Telegram "咖啡五块八" logs S$5.80 "咖啡"', r.reply);
  r = await send('Coffee, $5.80.');
  ok(r.row && r.row.amount === 5.8 && r.row.description === 'Coffee', 'Telegram "Coffee, $5.80." logs S$5.80 "Coffee"', r.reply);
  r = await send('咖啡5.8元');
  ok(r.row && r.row.amount === 5.8, 'Telegram "咖啡5.8元" logs S$5.80', r.reply);
  r = await send('马币二十五块 nasi lemak');
  ok(r.row && r.row.amount === 25 && r.row.currency === 'MYR' && r.row.account === 'Maybank', 'Telegram "马币二十五块 nasi lemak" logs RM25.00 in Maybank', r.reply);
  r = await send('lunch 12.50.');
  ok(r.row && r.row.amount === 12.5 && r.row.description === 'lunch', 'Telegram "lunch 12.50." logs (the end mark no longer hides the amount)', r.reply);
  r = await send('grab 12.40 transport');
  ok(r.row && r.row.category === 'Transport' && r.row.account === 'DBS Checking', 'Telegram "grab 12.40 transport" files it under Transport (owner Q1, as recommended)', JSON.stringify(r.row));
  r = await send('一块蛋糕 5');
  ok(r.row && r.row.amount === 5 && r.row.description === '一块蛋糕', 'Telegram "一块蛋糕 5" logs S$5.00 "一块蛋糕", as before 2.9 (块 is a measure word here)', r.reply);
  r = await send('拉面1000日元');
  ok(!r.row && r.reply === 'No JPY account. Nothing was added.', 'Telegram "拉面1000日元": "No JPY account. Nothing was added." (2.9 before the fix logged S$1,000.00)', r.reply);
  r = await send('ramen 1000 yen');
  ok(!r.row && r.reply === 'No JPY account. Nothing was added.', 'Telegram "ramen 1000 yen": refused too (it logged S$1,000.00 before 2.9)', r.reply);
  r = await send('lunch 12.50');
  ok(r.row && /Logged <b>lunch<\/b> −S\$12\.50\nExpense · Other · DBS Checking · today\nSend <code>undo<\/code> to remove it\./.test(r.reply), 'an ordinary message: the same reply as before', r.reply);
})().catch(e => ok(false, 'the Telegram checks ran to the end', e.stack));

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} — ${pass} checks passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
