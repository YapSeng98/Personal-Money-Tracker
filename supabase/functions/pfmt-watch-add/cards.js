// PFMT — pfmt-watch-add: the cards the Shortcut shows (design.md §2.3–2.4,
// direction A "Say it"; the Designer's words with the CEO's "Logged"). Plain
// JavaScript with no Deno or network, so the tests run it under Node.
//
// Every reply is one JSON object:
//   { ok, v: 1, status, lang, show, menu, pick, …extra }
//   status  logged · confirm · undone · too_late · nothing · gone · refused · error
//           (error reasons: bad_key · bad_request · slow_down · day_limit · row_limit · not_saved · maybe_saved)
//   show    the card: at most 3 short lines (⏎ = "\n")
//   menu    the buttons, in the key's language
//   pick    each button → done · undo · again (send again with confirm) · retry (run the shortcut again)
// Nothing else comes back: no balance, total, account list, other row or
// usual amount; no stored name or item text either: a payback reads "{person}
// paid back" as said, and an account is named only on its exact name.
// lang 'both' is for the replies sent before the key's language is known
// (bad_key, bad_request, a fault before the key was read): English first,
// then 中文.

import { money, SYM } from '../_shared/quick-add.js';
import { pfmtCategoryLabel } from '../_shared/shared-money-rules.js';

// What was said, or a description, is cut at 30 characters with "…" (by
// character, so 中文 and emoji are never split).
export const CUT = 30;
export const cut = (s, n = CUT) => { const a = Array.from(String(s ?? '')); return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
// {hh:mm}: Singapore time, 24-hour, the clock that dates the row (§7.1).
// Rounded down, so "until 10:11" never promises a second the undo won't give.
export const sgtClock = iso => { const ms = Date.parse(String(iso ?? '')); return Number.isFinite(ms) ? new Date(ms + 8 * 3600000).toISOString().slice(11, 16) : ''; };
// {amount}: pfmt-telegram's format; income and paybacks get a +.
export const amountText = (type, amount, cur) => (type === 'income' || type === 'payback' ? '+' : '') + money(amount, cur);
// A figure as it was said, for "Two amounts: 12 and 15.50".
const figure = n => Number.isInteger(n) ? String(n) : Number(n).toFixed(2);
const mark = c => (SYM[c] ?? c).trim();
const listed = (xs, last, zh) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(zh ? '、' : ', ')} ${last} ${xs[xs.length - 1]}`;
const fill = (s, f) => s.replace(/\{(\w+)\}/g, (m, k) => (k in f ? String(f[k]) : m));

const BTN = {
  done: ['Done', '完成'],
  undo: ['Undo (until {t})', '撤销（{t} 前）'],
  logAgain: ['Yes, log again', '是，再记一笔'],
  logIt: ['Yes, log it', '是，记下'],
  no: ['No', '不用'],
  retry: ['Try again', '再试一次'],
};
// The buttons of a card: [[BTN key, pick], …].
function buttons(list, lang, f = {}) {
  const menu = [], pick = {};
  for (const [k, action] of list) {
    const [en, zh] = BTN[k].map(s => fill(s, f));
    const label = lang === 'zh' ? zh : lang === 'en' ? en : `${en} / ${zh}`;
    menu.push(label); pick[label] = action;
  }
  return { menu, pick };
}
const words = (pair, lang, f = {}) => {
  const [en, zh] = pair.map(s => fill(s, f));
  return lang === 'zh' ? zh : lang === 'en' ? en : `${en}\n${zh}`;
};
const reply = (status, lang, show, btns, extra = {}) =>
  ({ ok: ['logged', 'confirm', 'undone', 'too_late', 'nothing', 'gone'].includes(status), v: 1, status, lang, show, ...btns, ...extra });

// Line 3's note on a logged row (paybacks, claims, money in), without any
// amount owed (§2.4; the same cases as Telegram's notes).
export const NOTES = {
  claim_spend: ['to claim back', '待报销'],
  payback_part: ['part paid back', '部分还款'],
  payback_full: ['paid back in full', '已全部还清'],
  payback_over: ['paid back, and more', '已还清，还多付了'],
  payback_unlinked_claims: ['off your oldest claims', '从最早的报销中扣除'],
  payback_unlinked_person: ['link it in PFMT', '请在 PFMT 中关联'],
  refund_no_claim: ['no open claim', '没有未结报销'],
  income_nobody_owes: ['nobody owes you this', '没有人欠你这笔'],
  income_more_than_owed: ['more than {person} owes', '超过 {person} 欠你的'],
  // Not in the design's table: money in from "company" / "work" that is more
  // than your open claims (Designer to confirm).
  income_more_than_claims: ['more than your open claims', '超过未结报销'],
  income_no_claims: ['no open claims', '没有未结报销'],
};
// said: what the words themselves gave, { person: "Alex" } for "got 46 from alex" (titled). The
// watch shows names only as said, never the stored full name (design §2.4 rev. 2, §10.1).
function noteText(note, lang, said = {}) {
  if (!note || !note.code) return '';
  const code = note.code === 'income_more_than_owed' && note.fill && note.fill.claims ? 'income_more_than_claims' : note.code;
  const pair = NOTES[code];
  return pair ? words(pair, lang === 'zh' ? 'zh' : 'en', { person: cut(said.person || '') }) : '';
}
// What a card prints for a row's description. A payback's stored description is the expense's own
// text ("Alex Tan paid back: Dinner at …"), so the watch never shows it: "{person} paid back" with the
// name as said, or "Claim paid" for a claim (cr-1 SHOULD-1). Every other row: its description.
export function shown(row, said = {}, lang = 'en') {
  if (row.type !== 'payback') return cut(row.description);
  if (row.category === 'Claims') return words(['Claim paid', '报销到账'], lang === 'zh' ? 'zh' : 'en');
  return said.person ? cut(words(['{p} paid back', '{p} 还款'], lang === 'zh' ? 'zh' : 'en', { p: said.person }))
                     : words(['Payback', '还款'], lang === 'zh' ? 'zh' : 'en');
}
const shownIn = (row, said, lang) => lang === 'both'
  ? [shown(row, said, 'en'), shown(row, said, 'zh')] : [shown(row, said, lang), shown(row, said, lang)];
// words() with the description slot in each language (a payback reads differently in 中文).
const wordsD = (pair, lang, f, row, said) => {
  const [en, zh] = shownIn(row, said, lang);
  const [e, z] = [fill(pair[0], { ...f, d: en }), fill(pair[1], { ...f, d: zh })];
  return lang === 'zh' ? z : lang === 'en' ? e : `${e}\n${z}`;
};

// ── Logged, the two questions, and undo ─────────────────────────────
export function loggedCard({ row, note, id, undoUntil, lang, said = {} }) {
  const t = sgtClock(undoUntil);
  const cat = pfmtCategoryLabel(row.category, row.type, '');
  const line3 = cat + (note && noteText(note, lang, said) ? ' · ' + noteText(note, lang, said) : '');
  const show = wordsD(['Logged {a}\n{d}\n{c}', '已记账 {a}\n{d}\n{c}'], lang, { a: amountText(row.type, row.amount, row.currency), c: line3 }, row, said);
  return reply('logged', lang, show, buttons([['done', 'done'], ['undo', 'undo']], lang, { t }), { id, undo_until: undoUntil });
}
export function repeatCard({ row, prevAt, lang, said = {} }) {
  const show = wordsD(['Log again?\n{d} {a} was logged at {t}.', '再记一笔？\n{d} {a} 已在 {t} 记过。'], lang,
    { a: amountText(row.type, row.amount, row.currency), t: sgtClock(prevAt) }, row, said);
  return reply('confirm', lang, show, buttons([['logAgain', 'again'], ['no', 'done']], lang), { ask: 'repeat' });
}
// basis 'item': far above the usual for this description; 'category': for its category.
export function unusualCard({ row, basis, lang, said = {} }) {
  const a = amountText(row.type, row.amount, row.currency);
  const show = basis === 'item'
    ? wordsD(["Log {a}?\nThat's far above your usual for {d}.", '记 {a}？\n比你平时的 {d} 高很多。'], lang, { a }, row, said)
    : words(["Log {a}?\nThat's far above your usual for {c}.", '记 {a}？\n比你平时的{c}高很多。'], lang, { a, c: pfmtCategoryLabel(row.category, row.type, '') });
  return reply('confirm', lang, show, buttons([['logIt', 'again'], ['no', 'done']], lang), { ask: 'unusual' });
}
// u: what pfmt_watch_undo answered (status undone · too_late · nothing · gone).
export function undoCard(u, lang) {
  const done = buttons([['done', 'done']], lang);
  if (u.status === 'undone') {
    // 021 leaves a payback's description out (that text is the stored expense's): "Payback {a}".
    const a = amountText(u.type, Number(u.amount), u.currency);
    return reply('undone', lang, u.type === 'payback'
      ? words(['Undone\nPayback {a} is removed.', '已撤销\n还款 {a} 已删除。'], lang, { a })
      : u.description
        ? words(['Undone\n{d} {a} is removed.', '已撤销\n{d} {a} 已删除。'], lang, { d: cut(u.description), a })
        : words(['Undone\n{a} is removed.', '已撤销\n{a} 已删除。'], lang, { a }), done);
  }
  if (u.status === 'too_late') {
    // 021's undo gives no deadline on too_late today; with one (undo_until), the card names it.
    const t = sgtClock(u.undo_until);
    return reply('too_late', lang, t
      ? words(["Can't undo now\nIt's past {t}. Delete it in PFMT.", '现在不能撤销\n已过 {t}，请在 PFMT 中删除。'], lang, { t })
      : words(["Can't undo now\nThe 2 minutes are up. Delete it in PFMT.", '现在不能撤销\n已超过 2 分钟，请在 PFMT 中删除。'], lang), done);
  }
  if (u.status === 'gone') return reply('gone', lang, words(['Already removed\nIt was deleted in PFMT.', '已经删除了\n它已在 PFMT 中删除。'], lang), done);
  return reply('nothing', lang, words(['Nothing to undo', '没有可撤销的记录'], lang), done);
}

// ── Not logged (status refused; nothing was written) ────────────────
const TRY = [['retry', 'retry'], ['done', 'done']], DONE = [['done', 'done']];
export function refusedCard(code, f = {}, lang, text = '', said = {}) {
  const zh = lang === 'zh';
  const one = (en, cn, btn = DONE, fl = {}) => reply('refused', lang, words([en, cn], lang, fl), buttons(btn, lang), { reason: code });
  switch (code) {
    case 'no_amount': return one('Not logged\nNo amount in "{t}".\nTry: coffee 5.80', '未记账\n「{t}」没有金额\n试试：coffee 5.80', TRY, { t: cut(text) });
    case 'ambiguous': {
      const [a, b] = (f.amounts || []).map(figure);
      return one('Not logged\nTwo amounts: {a} and {b}.\nSay just one.', '未记账\n有两个金额：{a} 和 {b}。\n请只说一个。', TRY, { a, b });
    }
    case 'too_long': return one('Not logged\nToo long.\nTry: coffee 5.80', '未记账\n太长了。\n试试：coffee 5.80', TRY);
    // Only when BARE_AMOUNT_LOGS is off (owner Q2); words for the Designer to confirm.
    case 'bare_amount': return one('Not logged\nWhat was it for?\nTry: coffee 5.80', '未记账\n这笔是什么？\n试试：coffee 5.80', TRY);
    case 'no_currency': return one('Not logged\nNo {c} account in PFMT.', '未记账\nPFMT 里没有 {c} 账户。', DONE, { c: f.currency });
    // The account is named only when the words were its whole name (rev. 2: one letter used to reveal it).
    case 'hint_other_currency': return f.exact
      ? one('Not logged\n{n} is in {c1}, not {c2}.', '未记账\n{n} 是 {c1} 账户，不是 {c2}。', DONE, { n: cut(f.account), c1: f.accountCurrency, c2: f.currency })
      : one('Not logged\nNo {c2} account matches that.', '未记账\n没有符合的 {c2} 账户。', DONE, { c2: f.currency });
    case 'no_accounts': return one('Not logged\nAdd an account in PFMT first.', '未记账\n请先在 PFMT 添加账户。');
    case 'top_up': return f.account
      ? one('Not logged\nLooks like a transfer to {n}.\nAdd it in PFMT.', '未记账\n像是转入 {n} 的转账。\n请在 PFMT 中添加。', DONE, { n: cut(f.account) })
      : one('Not logged\nLooks like a transfer.\nAdd it in PFMT.', '未记账\n像是转账。\n请在 PFMT 中添加。');
    case 'withdrawal': return one('Not logged\nLooks like a transfer from {n}.\nAdd it in PFMT.', '未记账\n像是从 {n} 转出。\n请在 PFMT 中添加。', DONE, { n: cut(f.account) });
    case 'which_currency': {
      const marks = (f.currencies || []).map(mark);
      const fl = { p: cut(said.person || ''), and: listed(marks, zh ? '和' : 'and', zh), or: listed(marks, zh ? '或' : 'or', zh) };   // the name as said
      return f.claims
        ? one('Not logged\nYour open claims are in {and}.\nSay {or} first.', '未记账\n未结报销有 {and}。\n请在金额前说 {or}。', TRY, fl)
        : one('Not logged\n{p} owes you in {and}.\nSay {or} first.', '未记账\n{p} 欠你 {and} 两种货币。\n请在金额前说 {or}。', TRY, fl);
    }
  }
  return errorCard('not_saved', lang);
}

// ── Errors (status error) ───────────────────────────────────────────
export function errorCard(code, lang, f = {}) {
  const one = (en, cn, btn = DONE, fl = {}, reason = code) => reply('error', lang, words([en, cn], lang, fl), buttons(btn, lang), { reason });
  switch (code) {
    case 'bad_key': return one('Key not working\nMake a new key in PFMT › Settings › Apple Watch & Shortcuts.', '密钥无效\n请在 PFMT › 设置 › Apple Watch 与快捷指令 生成新密钥。');
    case 'bad_request': return one('Not logged\nThis shortcut needs updating.\nSee PFMT › Settings › Apple Watch & Shortcuts.', '未记账\n这个快捷指令需要更新。\n请看 PFMT › 设置 › Apple Watch 与快捷指令。');
    case 'slow_down': return one('Not logged\nToo many tries. Wait a minute.', '未记账\n太频繁了，请等一分钟。');
    case 'day_limit': return one("Not logged\nToday's limit is reached. Add it in PFMT.", '未记账\n今天已达上限，请在 PFMT 中添加。');
    case 'row_limit': return one('Not logged\nYour limit of {cap} transactions is reached.', '未记账\n已达 {cap} 笔交易上限。', DONE,
      { cap: Number(f.cap).toLocaleString('en-SG') });
    // The book call failed after it was sent, so the row may be saved (cr-1 NIT 5;
    // words for now, the Designer to polish). No Try again: that could log it twice.
    case 'maybe_saved': return one('May not have saved\nCheck PFMT before you try again.', '可能没有保存\n请先在 PFMT 中查看，再重试。');
  }
  return one("Not logged\nPFMT couldn't save it. Try again.", '未记账\nPFMT 暂时没保存成功，请再试。', TRY, {}, 'not_saved');
}
