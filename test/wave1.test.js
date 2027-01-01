#!/usr/bin/env node
/*
 * Easy to use, wave 1 (wave1-specs.md) and D-34, the version and What's new
 * (PLAN.md D-34, wave1-specs.md §9, whats-new.md).
 *
 * Run:  node test/wave1.test.js
 *
 * The D-34 checks fail when:
 *   - the version shown is not the newest What's new entry (number or date);
 *   - an entry has fewer than 3 or more than 5 lines, or a line without EN or ZH;
 *   - the numbers don't go up;
 *   - index.html changed but the version didn't move (the bump check). Against
 *     the last commit while index.html has changes not yet committed, else
 *     against the commit before it (as CI sees a push). Without git, or without
 *     that commit, it says so plainly and skips only that check.
 *
 * Loads the REAL code out of index.html and runs it against stubs.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function extract(name) {
  // A list or an object: from "const NAME = [" or "{" to its closing line.
  const list = HTML.match(new RegExp(`\\nconst ${name} = ([\\[{])\\n`));
  if (list) {
    const start = list.index + 1, close = list[1] === '[' ? '\n];' : '\n};';
    return HTML.slice(start, HTML.indexOf(close, start) + close.length);
  }
  for (const p of [new RegExp(`\\n(?:async )?function ${name}\\s*\\(`), new RegExp(`\\n(?:const|let) ${name}\\s*=`)]) {
    const m = HTML.match(p);
    if (!m) continue;
    const start = m.index + 1;
    const line = HTML.slice(start, HTML.indexOf('\n', start));
    if (/^(const|let) /.test(line)) return line;
    const opens = (line.match(/{/g) || []).length, closes = (line.match(/}/g) || []).length;
    if (opens && opens === closes) return line;
    return HTML.slice(start, HTML.indexOf('\n}', start) + 2);
  }
  throw new Error(`could not find ${name} in index.html`);
}

const NAMES = ['TRANSLATIONS', 't', 'tFill', 'esc', 'WHATS_NEW', 'APP_VERSION', 'fmtVersionDate', 'versionLabel', 'wnLines', 'wnListHTML',
  'renderVersionBits', 'fillWhatsNew', 'openWhatsNew', 'closeWhatsNew', 'SEEN_KEY', 'fillUpdatedCard', 'maybeShowUpdated', 'closeUpdatedCard',
  'renderUpdateTitle', 'checkForUpdate', 'applyUpdate'];

// ── The stubs ────────────────────────────────────────────────────────────────
const el = id => {
  const cls = new Set(), attrs = {};
  return { id, dataset: {}, hidden: false, disabled: false, textContent: '', innerHTML: '', style: {},
    setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: k => attrs[k],
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) } };
};
let boxes = {};
const keyed = [];   // the elements with a data-lkey the code fills
const document = { getElementById: id => boxes[id] || (boxes[id] = el(id)), querySelectorAll: () => keyed };
let overlayShown = false;
const store = {};
const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
const state = { language: 'en' };
let fetched = { ok: true, text: '' }, newPage = true, reloaded = 0;
const STUBS = {
  state, document, localStorage,
  getComputedStyle: () => ({ display: overlayShown ? 'flex' : 'none' }),
  location: { protocol: 'https:', pathname: '/Personal-Money-Tracker/', reload: () => { reloaded++; } },
  navigator: { onLine: true },
  fetch: async () => ({ ok: fetched.ok, text: async () => fetched.text }),
  isNewVersionText: () => newPage
};
let bookAtBoot = true;
const prelude = `let _wnSkipped = 0, _updateVersion = '', _updateCheckedAt = 0, _updateReady = false, _updateDismissed = false;`;
const src = prelude + `\nconst _bookAtBoot = __book();\n` + NAMES.map(extract).join('\n') + `
  ; return { ${NAMES.join(',')}, skipped: () => _wnSkipped, updateVersion: () => _updateVersion,
    resetUpdate() { _updateVersion = ''; _updateCheckedAt = 0; _updateReady = false; _updateDismissed = false; } };`;
const load = () => new Function(...Object.keys(STUBS), '__book', src)(...Object.values(STUBS), () => bookAtBoot);
let API = load();

let failed = 0, passed = 0;
function ok(cond, label, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); return; }
  failed++;
  console.log(`  FAIL  ${label}${detail ? '\n        ' + detail : ''}`);
}
const group = name => console.log('\n' + name);
const EN = API.TRANSLATIONS.en, ZH = API.TRANSLATIONS.zh;
const box = id => document.getElementById(id);
const reset = () => { boxes = {}; Object.keys(store).forEach(k => delete store[k]); overlayShown = false; state.language = 'en'; box('wn-card').hidden = true; };
const W = API.WHATS_NEW, V = API.APP_VERSION;
const verParts = v => v.split('.').map(Number);
const newer = (a, b) => { const x = verParts(a), y = verParts(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The same pattern the New version bar reads a fetched page with.
const VER_RE = new RegExp(extract('checkForUpdate').match(/text\.match\(\/(.+)\/\);/)[1].replace(/\\\\/g, '\\'));
const pageVersion = text => {
  const m = text.match(VER_RE);
  if (m) return { v: m[1], from: 'list' };
  const old = text.match(/PFMT v([0-9.]+) · Supabase/);   // the fixed label every page had before the list
  return old ? { v: old[1], from: 'label' } : null;
};

// ── D-34 (1), (2), (5): one version, one place ─────────────────────────────
group('D-34: one version, one place, and the list is sound');
{
  ok(V === W[0], 'the version shown is the newest What\'s new entry (APP_VERSION is taken from the list)');
  ok(W.length >= 6 && W.map(e => e.v).slice(-5).join() === '2.5,2.4,2.3,2.2,2.1', 'the list goes back to v2.1, after v2.5 (Batch M)', W.map(e => e.v).join());
  ok(W.every((e, i) => i === 0 || newer(W[i - 1].v, e.v)), 'the numbers go up, newest first', W.map(e => e.v).join(' > '));
  ok(W.every(e => /^\d+\.\d+$/.test(e.v)), 'every number is major.minor', W.map(e => e.v).join());
  ok(W.every(e => /^\d{4}-\d{2}-\d{2}$/.test(e.date) && !isNaN(Date.parse(e.date + 'T00:00:00Z'))), 'every date is YYYY-MM-DD');
  ok(W.every((e, i) => i === 0 || W[i - 1].date >= e.date), 'a newer version never has an older date', W.map(e => e.date).join(' '));
  const bad = W.filter(e => !Array.isArray(e.en) || !Array.isArray(e.zh) || e.en.length < 3 || e.en.length > 5 || e.zh.length !== e.en.length
    || e.en.concat(e.zh).some(l => typeof l !== 'string' || !l.trim()));
  ok(!bad.length, 'every entry has 3 to 5 lines, each in EN and ZH', bad.map(e => `v${e.v}: ${e.en && e.en.length} EN, ${e.zh && e.zh.length} ZH`).join('; '));
  ok(W.every(e => e.zh.every(l => /[一-鿿]/.test(l))), 'the ZH lines are Chinese');
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  ok(!W.some(e => e.en.concat(e.zh).some(l => emoji.test(l))), 'no emoji in the lines (whats-new.md\'s rules)');
  ok(!W.some(e => e.en.concat(e.zh).some(l => /security check|安全验证/.test(l))), 'Batch M\'s "security check" line is left out while the check is off');
  { const i6 = W.findIndex(e => e.v === '2.6');
    ok(i6 >= 0 && W[i6 + 1] && W[i6 + 1].v === '2.5' && W[i6 + 1].date === '2026-12-09', 'wave 1 is v2.6, after Batch M\'s v2.5 of 9 Dec 2026', W.map(e => e.v + ' ' + e.date).join(', ')); }
  // v2.7 · Month calendar (calendar-spec.md §9, PM 2026-12-29): the top entry, dated on or after v2.6; the CEO sets the push day.
  { const i7 = W.findIndex(e => e.v === '2.7');
    ok(i7 >= 0 && W[i7 + 1] && W[i7 + 1].v === '2.6' && W[i7].date >= W[i7 + 1].date, 'v2.7 (the month calendar) comes after v2.6, dated YYYY-MM-DD and not before it', W.map(e => e.v + ' ' + e.date).join(', ')); }
  // v2.9 · Quick add from Apple Watch or iPhone (31 Dec 2026): the top entry, dated on or after v2.8; the CEO sets the push day.
  const V8 = W[1];
  ok(V.v === '2.9' && /^\d{4}-\d{2}-\d{2}$/.test(V.date) && V.date >= V8.date && V8.v === '2.8', 'the top entry is v2.9 (quick add from Apple Watch or iPhone), dated YYYY-MM-DD and not before v2.8', `${V.v} ${V.date} after ${V8.v} ${V8.date}`);
  ok(V.en.length === 5 && V.zh.length === 5 && /Apple Watch/.test(V.en[0]) && /Settings › Apple Watch & Shortcuts/.test(V.en[0]) && V.zh[0].includes('Apple Watch 与快捷指令') && /咖啡五块八/.test(V.en[3]),
     'v2.9 has five lines in each language, naming the Settings tab and the 中文 amounts', V.en.join(' | '));
  // iCloud can copy a Shortcut, and its key, to the owner's other Apple devices: never "only that device stops" (cr-2 SHOULD-1).
  ok(!/only that device/.test(HTML) && !/只有那台/.test(HTML) && /revoke all keys/.test(V.en[1]) && V.zh[1].includes('请停用所有密钥')
     && HTML.includes("wa_foot:'Each device gets its own key. iCloud can copy your Shortcuts to your other Apple devices, so if you lose any device, revoke all keys.'")
     && HTML.includes("wa_foot:'每台设备各有一个密钥。iCloud 可能会把快捷指令同步到你的其他 Apple 设备，所以丢失任何一台设备时，请停用所有密钥。'"),
     'the watch tab and What\'s new v2.9 say iCloud can copy Shortcuts: lose any device, revoke all keys (EN and 中文)', V.en[1]);
  // v2.8 · Honest figures (Finance Manager, 30 Dec 2026), now the entry under it, dated on or after v2.7.
  ok(/^\d{4}-\d{2}-\d{2}$/.test(V8.date) && V8.date >= W[2].date && W[2].v === '2.7', 'v2.8 (honest figures) follows v2.7, dated YYYY-MM-DD and not before it', `${V8.v} ${V8.date} after ${W[2].v} ${W[2].date}`);
  ok(V8.en.length === 5 && V8.zh.length === 5 && /later this month/.test(V8.en[0]) && /Net this month/.test(V8.en[1]) && V8.zh[1].includes('本月净额'), 'v2.8 has five lines in each language, naming "later this month" and "Net this month"', V8.en.join(' | '));
  ok(new Set(W.map(e => e.v)).size === W.length, 'no version appears twice', W.map(e => e.v).join(' '));
  { const v7 = W.find(e => e.v === '2.7');
    ok(v7 && v7.en.length === 5 && v7.en[0].startsWith('Transactions has a Calendar') && v7.zh[2].includes('主页') && /Esc/.test(v7.en[4]), 'v2.7 keeps the five lines of calendar-spec.md §9', v7 && v7.en.join(' | ')); }

  // The shown label is built from the entry, in both languages.
  const [y, m, d] = V.date.split('-').map(Number);
  state.language = 'en';
  ok(API.versionLabel() === `PFMT v${V.v} · ${d} ${MON[m - 1]} ${y}`, 'sign-in and Settings read "PFMT v… · 9 Dec 2026" from the newest entry', API.versionLabel());
  state.language = 'zh';
  ok(API.versionLabel() === `PFMT v${V.v} · ${y}年${m}月${d}日`, '…and "PFMT v… · 2026年12月9日" in 中文', API.versionLabel());
  state.language = 'en';
  ok(API.fmtVersionDate('2026-09-01') === '1 Sep 2026' && API.fmtVersionDate('2027-01-31') === '31 Jan 2027', 'September is "Sep", not "Sept", and no time zone moves the day');
  // Nothing else on the page names a version of its own.
  const markup = HTML.replace(/<script>[\s\S]*?<\/script>/g, '');
  ok(!/PFMT v\d/.test(markup) && /<div class="l-version" id="l-version"><\/div>/.test(HTML), 'no fixed version in the page: the sign-in line is filled from the list',
     (markup.match(/.{0,40}PFMT v\d.{0,40}/) || [''])[0]);
  ok(/id="set-about-ver"/.test(HTML) && /id="set-about"[^>]*onclick="openWhatsNew\(\)"/.test(HTML), 'Settings has the About line, and it opens What\'s new');
  ok(pageVersion(HTML) && pageVersion(HTML).v === V.v && pageVersion(HTML).from === 'list', 'the New version bar can read this page\'s number', JSON.stringify(pageVersion(HTML)));
}

// ── D-34 (5): the bump check ─────────────────────────────────────────────────
group('D-34: a changed page has a new version (the bump check)');
{
  const git = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
  let base = null, baseName = '', skip = '';
  try { git(['rev-parse', '--git-dir']); } catch (e) { skip = 'no git here (git isn\'t installed, or this copy isn\'t a git repository), so the bump check can\'t compare with the last commit'; }
  if (!skip) {
    let head = null;
    try { head = git(['show', 'HEAD:index.html']); } catch (e) { skip = 'there is no last commit with index.html to compare with'; }
    if (head !== null && head !== HTML) { base = head; baseName = 'the last commit'; }
    else if (head !== null) {
      try { base = git(['show', 'HEAD~1:index.html']); baseName = 'the commit before the last (as CI compares a push)'; }
      catch (e) { skip = 'the commit before the last isn\'t in this copy (a shallow clone: CI needs fetch-depth 2), so the bump check can\'t run'; }
    }
  }
  if (skip) console.log(`  NOTE  ${skip}. Skipped this one check.`);
  else if (base === HTML) ok(true, `index.html is the same as ${baseName}, so no new version is needed`);
  else {
    const was = pageVersion(base);
    ok(!!was, `the page in ${baseName} has a version to compare with`, 'neither a What\'s new list nor the old "PFMT v… · Supabase" line');
    if (was) {
      ok(was.v !== V.v, was.v !== V.v ? `index.html changed since ${baseName}, and the version moved: v${was.v} → v${V.v}` : `index.html changed since ${baseName}, so the version must move`,
         `index.html differs from ${baseName}, but both are v${V.v}. Add the next version at the top of WHATS_NEW (whats-new.md has the lines).`);
      const at = W.findIndex(e => e.v === was.v);
      ok(was.from === 'label' || at === 1, `exactly one new entry on top of v${was.v}`, at === -1 ? `v${was.v} isn't in the list any more` : `v${was.v} is entry ${at + 1}`);
    }
  }
}

// ── D-34 (3): "Updated to v…", once per device ───────────────────────────────
group('D-34: the Updated card shows once, after an update, never over sign-in or the PIN');
{
  const card = () => box('wn-card');
  reset(); bookAtBoot = true; API = load();
  API.maybeShowUpdated();
  ok(!card().hidden && box('wn-card-title').textContent === `Updated to v${V.v}`, 'a device that holds a book and saw no version: "Updated to v…"', box('wn-card-title').textContent);
  ok(box('wn-card-list').innerHTML === V.en.map(l => `<li>${API.esc(l)}</li>`).join(''), '…with this version\'s lines', box('wn-card-list').innerHTML);
  ok(box('wn-card-more').hidden, '…and no "Plus" line');
  ok(store.pfmt_seen_version === V.v, 'it is marked seen when shown', store.pfmt_seen_version);
  API.closeUpdatedCard();
  ok(card().hidden, 'Got it closes it');
  API.maybeShowUpdated();
  ok(card().hidden, 'a reload doesn\'t bring it back');

  reset(); bookAtBoot = false; API = load();
  API.maybeShowUpdated();
  ok(card().hidden && store.pfmt_seen_version === V.v, 'a brand-new device shows nothing, and the seen version is set');

  reset(); bookAtBoot = true; API = load();
  store.pfmt_seen_version = W[2].v;   // two behind: one skipped
  API.maybeShowUpdated();
  ok(!card().hidden && !box('wn-card-more').hidden && box('wn-card-more').textContent === "Plus 1 earlier update you haven't seen.",
     `seen v${W[2].v}, now v${V.v}: the newest lines, plus "Plus 1 earlier update you haven't seen."`, box('wn-card-more').textContent);
  reset(); store.pfmt_seen_version = W[4].v;
  API.maybeShowUpdated();
  ok(box('wn-card-more').textContent === "Plus 3 earlier updates you haven't seen.", 'three skipped: "Plus 3 earlier updates…"', box('wn-card-more').textContent);
  reset(); store.pfmt_seen_version = '1.9';
  API.maybeShowUpdated();
  ok(!card().hidden && box('wn-card-more').hidden, 'a seen version not in the list: the card, with no "Plus" line');
  reset(); store.pfmt_seen_version = W[1].v;
  API.maybeShowUpdated();
  ok(!card().hidden && box('wn-card-more').hidden, 'one version behind: no "Plus" line');

  reset(); overlayShown = true;
  API.maybeShowUpdated();
  ok(card().hidden && !('pfmt_seen_version' in store), 'with the sign-in screen or the PIN lock on screen: nothing shows, and nothing is marked seen');

  reset(); state.language = 'zh'; store.pfmt_seen_version = W[2].v;
  API.maybeShowUpdated();
  ok(box('wn-card-title').textContent === `已更新到 v${V.v}` && box('wn-card-list').innerHTML.includes(API.esc(V.zh[0]))
     && box('wn-card-more').textContent === '另有 1 次你还没看过的更新。', 'in 中文: 已更新到, the ZH lines and the ZH "Plus" line', box('wn-card-title').textContent);
  state.language = 'en'; API.renderVersionBits();
  ok(box('wn-card-title').textContent === `Updated to v${V.v}` && box('wn-card-list').innerHTML.includes(API.esc(V.en[0])), 'a language change while it is open refills it');

  // See all changes: opens the window, closes the card.
  reset(); store.pfmt_seen_version = W[1].v; API.maybeShowUpdated();
  API.openWhatsNew();
  ok(card().hidden && box('whatsnew-modal').classList.contains('open'), 'See all changes closes the card and opens What\'s new');
  const body = box('wn-body').innerHTML;
  const heads = [...body.matchAll(/<h3 class="wn-ver-h">v([0-9.]+) <span>([^<]+)<\/span><\/h3>/g)];
  ok(heads.length === W.length && heads.every((h, i) => h[1] === W[i].v), 'What\'s new lists every version, newest first', heads.map(h => h[1]).join());
  ok(heads[0][2] === API.fmtVersionDate(V.date) && (body.match(/<li>/g) || []).length === W.reduce((n, e) => n + e.en.length, 0), '…each with its date and all its lines');
  ok(/&quot;To OCBC Savings&quot;/.test(body), 'the lines are escaped');
  API.closeWhatsNew();
  ok(!box('whatsnew-modal').classList.contains('open'), '✕ and Escape close it (closeWhatsNew is in the Escape list too)');
  ok(/closeOwedModal\(\); closeWhatsNew\(\);/.test(HTML), 'Escape closes What\'s new');
  ok(/function _hideSNLogin\(\) \{[\s\S]*?setTimeout\(maybeShowUpdated, 0\);\n\}/.test(HTML), 'the card is offered only once the sign-in screen is gone (sign-in, PIN unlock, a signed-in start)');
  ok(/const LS_KEY = 'pfmt_state_v2';\n[\s\S]{0,200}const _bookAtBoot = /.test(HTML), 'whether the device held a book is read before anything loads');
  ok(!/removeItem\(SEEN_KEY\)|pfmt_seen_version'\)\s*\.remove/.test(HTML) && API.SEEN_KEY === 'pfmt_seen_version', 'the seen version is a device setting that nothing removes (Sign out keeps it)');
}

// ── D-34 (4): the New version bar ────────────────────────────────────────────
group('D-34: the New version bar names the new version when it can');
(async () => {
  reset(); API = load();
  fetched = { ok: true, text: HTML.replace(/const WHATS_NEW = \[\n  \{ v: '[0-9.]+'/, "const WHATS_NEW = [\n  { v: '9.9'") }; newPage = true;
  box('update-bar').hidden = true;
  ok(await API.checkForUpdate(true) === true && !box('update-bar').hidden, 'a new page shows the bar');
  ok(box('ub-title').textContent === 'New version available: v9.9', 'a fetched page whose number is read: "New version available: v…"', box('ub-title').textContent);
  state.language = 'zh'; API.renderVersionBits();
  ok(box('ub-title').textContent === '有新版本：v9.9', '…in 中文: 有新版本：v…', box('ub-title').textContent);
  state.language = 'en';
  reset(); API.resetUpdate();
  fetched = { ok: true, text: '<html><script>let x = 1;</script></html>' };
  ok(await API.checkForUpdate(true) === true && box('ub-title').textContent === 'New version available', 'a page whose number can\'t be read still shows the bar, with the plain title', box('ub-title').textContent);
  reset(); API.resetUpdate(); newPage = false;
  fetched = { ok: true, text: HTML };
  ok(await API.checkForUpdate(true) === false && !box('ub-title').textContent, 'the same page: no bar (found by the fingerprint, as before)');
  newPage = true;
  reset(); state.language = 'zh'; box('update-reload').disabled = false;
  await API.applyUpdate();
  ok(box('update-reload').textContent === '正在重新加载…' && reloaded === 1, 'Reload says 正在重新加载… while it reloads');
  API.renderVersionBits();
  ok(box('update-reload').textContent === '正在重新加载…', '…and a language pass meanwhile doesn\'t turn it back to Reload');
  state.language = 'en';

  // ── Texts: every new key in EN and ZH ──────────────────────────────────────
  group('Wave 1 and D-34: every new text in EN and ZH');
  const KEYS = ['nav_backup', 'xfer_desc_to', 'xfer_desc_fx', 'up_pay', 'up_pay_aria', 'bills_log', 'bills_log_hint', 'set_backup_sub', 'set_backup_btn',
    'about_whats_new', 'about_aria', 'wn_title', 'wn_updated', 'wn_more_one', 'wn_more_many', 'wn_see_all', 'wn_got_it',
    'ub_title_v', 'ub_title', 'ub_sub', 'ub_reload', 'ub_reloading', 'ub_later'];
  const missing = KEYS.filter(k => !EN[k] || !ZH[k] || !/[一-鿿]/.test(ZH[k]));
  ok(!missing.length, `${KEYS.length} keys, each in EN and ZH`, missing.join());
  ok(EN.bills_log === 'Mark paid' && ZH.bills_log === '标记已付' && EN.set_backup_btn === 'Back up now' && ZH.set_backup_btn === '立即备份' && ZH.nav_backup === '立即备份',
     'D-27, D-29: Mark paid / 标记已付, Back up now / 立即备份');
  ok(EN.xfer_desc_to === 'To {account}' && EN.xfer_desc_fx === '{from} to {to}' && ZH.xfer_desc_to === '转到 {account}' && ZH.xfer_desc_fx === '{from} 换 {to}', 'D-28: the transfer names match the app\'s own suggestions');
  const placeholders = s => (s.match(/\{\w+\}/g) || []).sort().join();
  const mism = KEYS.filter(k => placeholders(EN[k]) !== placeholders(ZH[k]));
  ok(!mism.length, 'EN and ZH fill the same {placeholders}', mism.join());

  // ── Wave 1 in the page itself (the behaviour is in test/e2e/checks.js) ─────
  group('Wave 1: what each item put in the page');
  ok(/\.modal > \.form-actions\{position:sticky;bottom:-28px;/.test(HTML), 'D-25: the Save bar sticks to the bottom of every form window');
  ok(/if \(id == null\) \{\n\s+if \(noAcct\) document\.getElementById\('txn-noacct-btn'\)\.focus\(\);\n\s+else if \(opts\.focus !== false\) amt\.focus\(\); else document\.querySelector\('#txn-modal \.modal'\)\.focus\(\{ preventScroll: true \}\);\n\s+\}/.test(HTML) && /openTxnModal\(null, \{ focus: !!bill\.amountVaries \}\)/.test(HTML),
     'D-26: + focuses Amount in the same tap; a filled form (a fixed bill) focuses the dialog itself, so the late focus fallback leaves the keyboard down (with no account yet, "Add an account", QA-S3)');
  ok(/  \.type-tab\{min-height:40px;\}[^\n]*\n\}\n@media\(max-width:400px\)/.test(HTML), 'D-27: the type tabs are 40px tall on the phone (the 600px block)');
  ok(/id="nav-backup" onclick="closeSidebar\(\);exportFullBackup\(\)" data-ico="download"/.test(HTML), 'D-29: Back up now in the menu, closing it first');
  ok(/billId: r\.bill\.id,/.test(HTML) && /class="btn btn-ghost btn-sm pr-pay" onclick="logBillPayment\(/.test(HTML), 'D-30: bills in Next 14 days carry their id and a Pay button');
  ok(!/\.toast\.(success|error|info|has-action)::before\{content:/.test(HTML), 'D-20: toasts use a line icon, not an emoji');
  const BADGE = /budget-badpct-badge" title="[^"]*">([^ ]+) /.exec(HTML);
  ok(BADGE && BADGE[1] === "${lineIcon('warn',", 'D-20: the budget alert warning uses the line icon too', BADGE && BADGE[1]);

  // ── D-30: which month a bill payment counts in (the Code Reviewer's must-fix) ──
  group('D-30: Pay and Mark paid date the payment from the tapped row, never the month bar');
  {
    const form = {}, st = { bills: [], currency: 'SGD', filterMonth: '' };
    let today = '', opened = null;
    const pay = new Function('state', 'document', 'localDateStr', 'openTxnModal', 'setType', 'setSelectVal',
      ['pfmtDaysInMonth', 'pfmtBillDueDate', 'logBillPayment'].map(extract).join('\n') + '\n; return logBillPayment;')(
      st, { getElementById: id => form[id] || (form[id] = { id, value: '' }) }, () => today, (id, opts) => { opened = opts; }, () => {}, () => {});
    st.bills = [{ id: 'p', name: 'Phone plan', amount: 40, category: 'Bills', dueDay: 14 }, { id: 'e', name: 'Electricity', amount: 120, category: 'Bills', dueDay: 3, amountVaries: true }];
    const dateFor = (id, due, inView, on) => { today = on; st.filterMonth = inView; opened = null; form['txn-date'] = { value: '' }; pay(id, due); return form['txn-date'].value; };
    let d = dateFor('p', '2026-12-14', '2026-11', '2026-12-09');
    ok(d === '2026-12-09' && opened && opened.focus === false, 'case A: on 9 Dec with November in view, Pay on a bill due 14 Dec is dated 2026-12-09 (it was 2026-11-14), keyboard down', d);
    d = dateFor('e', '2026-12-03', '2026-11', '2026-12-09');
    ok(d === '2026-12-03' && opened && opened.focus === true, '…and on a bill late since 3 Dec, 2026-12-03 (it was 2026-11-03); its varying amount gets the cursor', d);
    d = dateFor('p', '2026-12-14', '2026-12', '2026-12-09');
    ok(d === '2026-12-09', '(control) December in view: 2026-12-09', d);
    d = dateFor('p', '2026-11-14', '2026-11', '2026-12-09');
    ok(d === '2026-11-14', 'Bills with November in view: Mark paid dates November\'s bill its due day, as before', d);
    d = dateFor('p', undefined, '2026-11', '2026-12-09');
    ok(d === '2026-12-09', 'with no due date passed, today\'s month, never the month bar', d);
    ok(!/filterMonth/.test(extract('logBillPayment')), 'logBillPayment never reads the month bar');
    ok(/const payable = i => i\.kind === 'bill' && i\.billId != null && String\(i\.date\)\.slice\(0, 7\) === today\.slice\(0, 7\);/.test(HTML)
       && /\$\{payable\(i\) \? `<button type="button" class="btn btn-ghost btn-sm pr-pay" onclick="logBillPayment\('\$\{esc\(String\(i\.billId\)\)\}', '\$\{esc\(i\.date\)\}'\)"/.test(HTML),
       'Home: Pay only on bills due in today\'s month, passing the row\'s own due date (next month\'s waits for M-4)');
    ok(/onclick="logBillPayment\('\$\{b\.id\}', '\$\{r\.due\}'\)"/.test(HTML), 'Bills: Mark paid passes its row\'s due date');
    ok(/const later = r\.due\.slice\(0, 7\) > today\.slice\(0, 7\);/.test(HTML) && /const log = !paid && !paused && !notyet && !later \? `<button type="button" class="btn btn-ghost btn-sm bill-log"/.test(HTML),
       'Bills: no Mark paid on a later month\'s rows, as for Pay on Home (until M-4)');
    ok(/openTxnModal\(null, \{ focus: !hasAmount \}\);/.test(extract('recordPlanNote')) && /openTxnModal\(null, \{ focus: false \}\);/.test(extract('markOwedPaid')),
       'D-26: a note with an amount, and Mark paid on money owed, open the filled-in form with the keyboard down');
  }

  console.log(`\n${failed ? 'FAIL' : 'PASS'} — ${passed} checks passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
