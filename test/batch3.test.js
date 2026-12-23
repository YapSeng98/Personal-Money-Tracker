#!/usr/bin/env node
/*
 * Batch 3: one group per item, each checked against its acceptance in
 * .claude/team/review/PLAN.md (B-17 to B-24 and B-42 part 1).
 *
 * Run:  node test/batch3.test.js
 *
 * Loads the REAL functions out of index.html (the same brace-matching extract
 * as the other suites) and runs them against stubs: a page with only the boxes
 * they touch, a localStorage that can be made to fail, a Supabase client and an
 * outbox that only record what they are given. Nothing is sent anywhere.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function extract(name) {
  // An array constant spans lines and starts with '[', not '{'.
  const arr = HTML.match(new RegExp(`\\nconst ${name} = \\[[\\s\\S]*?\\n\\];`));
  if (arr) return arr[0].slice(1);
  for (const p of [new RegExp(`\\n(?:async )?function ${name}\\s*\\(`), new RegExp(`\\nconst ${name}\\s*=`)]) {
    const m = HTML.match(p);
    if (!m) continue;
    const start = m.index + 1;
    const line = HTML.slice(start, HTML.indexOf('\n', start));
    if (line.startsWith('const ') && /;\s*$/.test(line)) return line;
    // A top-level function ends at the first line that is just "}" (its
    // parameters may hold braces of their own: ({ quiet = false } = {})).
    if (!line.startsWith('const ')) return HTML.slice(start, HTML.indexOf('\n}', start) + 2);
    const brace = HTML.indexOf('{', start);
    let depth = 0;
    for (let i = brace; i < HTML.length; i++) {
      if (HTML[i] === '{') depth++;
      else if (HTML[i] === '}' && --depth === 0) {
        // `const x = () => ({ … });` ends after the closing bracket.
        const tail = HTML.slice(i + 1, i + 3);
        return HTML.slice(start, i + 1) + (tail.startsWith(');') ? ');' : '');
      }
    }
  }
  throw new Error(`could not find ${name} in index.html`);
}

const NAMES = [
  'TRANSLATIONS', 't', 'tFill', 'CUR_DECIMALS', 'curDecimals', 'roundAmount', 'calcAmount', '_snId', 'LS_KEY',
  'setLocalSaveFailed', 'OPS_DONE_MAX', 'opIdsHere', 'takeDeviceRow', 'takeDeviceOps', 'saveState',
  'notesTableMissing', 'applyLoadedNotes', 'mergeWithOutbox',
  'RECUR_FREQS', 'RECUR_MAX_CATCHUP', 'addDaysStr', 'recurDate', 'recurNextAfter', 'recurHalfWindow', 'recurAlreadyEntered',
  'recurId', 'nowStamp', 'runRecurring', 'isAssetGroup', 'migrateTransferCategories',
  'fxManualSets', 'fetchAccountAIKey', 'personalDefaults', 'DEVICE_ONLY_KEYS', 'clearPersonalData', 'deviceOnlyItems', 'listText', 'signOutMessage',
  'appLockOn', 'fillAIKeyBox', 'resetAccountFields', 'snLogout', '_onSNAuthSuccess',
  'toggleSetting', 'assistOn', 'applyAssist', 'callAI',
  'DEFAULT_ACCOUNTS', 'bookEmpty', 'samplesAllowed', 'refreshSampleRow', 'sampleBook', 'loadSampleData', 'clearData'];

// ── The stubs ────────────────────────────────────────────────────────────────
const el = () => {
  let v = ''; const cls = new Set();
  return { dataset: {}, hidden: false, textContent: '', innerHTML: '', style: {},
    get value() { return v; }, set value(x) { v = String(x); },
    classList: { toggle(c, on) { if (on === undefined) on = !cls.has(c); on ? cls.add(c) : cls.delete(c); return on; },
      contains: c => cls.has(c), add: c => cls.add(c), remove: c => cls.delete(c) } };
};
let boxes = {};
const rootAttrs = {};
const document = { getElementById: id => boxes[id] || (boxes[id] = el()),
  documentElement: { setAttribute: (k, v) => { rootAttrs[k] = String(v); }, getAttribute: k => (k in rootAttrs ? rootAttrs[k] : null) } };

let TODAY = '2026-12-08';
const localDateStr = d => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : TODAY;

// localStorage: `failNext` makes every write throw, as a full or blocked store does.
const store = { data: {}, fail: false,
  setItem(k, v) { if (this.fail) throw new Error('QuotaExceededError'); this.data[k] = v; },
  getItem(k) { return k in this.data ? this.data[k] : null; } };
const saved = () => JSON.parse(store.data['pfmt_state_v2'] || '{}');

const log = { enq: [], flush: 0, toasts: [], confirms: [], prefs: [], badge: 0, signOut: 0, inserts: [], renders: 0, loads: [] };
let confirmAnswer = true, insertError = null, accountKey = '';
const enqueueWrite = (table, kind, rowId, payload) => { log.enq.push({ table, kind, rowId, payload }); };
const flushOutbox = () => { log.flush++; return Promise.resolve(); };
const outbox = () => state.outbox || [];
const rejectedWrites = () => state.outboxRejected || [];
const showToast = (msg, type) => { log.toasts.push({ msg, type }); };
const showConfirm = (title, msg, okLabel) => { log.confirms.push({ title, msg, okLabel }); return Promise.resolve(confirmAnswer); };
const savePrefs = keys => { log.prefs.push(keys); };
const renderSyncBadge = () => { log.badge++; };
const renderAll = () => { log.renders++; };
const noop = () => {};
const sb = {
  from: table => ({ insert: row => { log.inserts.push({ table, row }); return Promise.resolve({ error: insertError }); },
    select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { ai_api_key: accountKey } }) }) }) }),
  auth: { signOut: () => { log.signOut++; return Promise.resolve({}); } },
};
const navigator = { onLine: true };
const snLoadAll = () => { log.loads.push({ rows: state.transactions.length, user: state.userId }); return Promise.resolve(true); };

const state = { currency: 'SGD', language: 'en', transactions: [], budgets: [], bills: [], goals: [], accounts: [], notes: [], nextId: 100 };
const STUBS = { state, document, localDateStr, localStorage: store, enqueueWrite, flushOutbox, outbox, rejectedWrites, showToast,
  showConfirm, savePrefs, renderSyncBadge, renderAll, sb, navigator, snLoadAll,
  _populateSettingsUI: noop, _showSNLogin: noop, loadTelegramLink: noop, _setLoginLoading: noop, _revealAppAfterAuth: noop, legsByGroup: () => new Map(),
  console: { warn: noop, log: noop, error: noop } };
// The two tabs' device copy (QA-M1): its one-line table list is read as it is
// (extract() takes a list to a closing "];" line).
// R1-S1's flags, and its timer (no other tab here, so it never needs to run).
const src = 'let _txnVersion = 0, _localSaveFailed = false, _recurRunning = false, _deviceText = null, _opsHere = new Set();\n'
  + 'let _deviceTimer = null, _deviceRedrawDue = false, _deviceMissed = false; const takeDeviceCopySoon = () => {};\n'
  + HTML.match(/\nconst DEVICE_ROW_TABLES = \[[^\n]*\];/)[0] + '\n' + NAMES.map(extract).join('\n');
const API = new Function(...Object.keys(STUBS), src + `; return {${NAMES.join(',')}};`)(...Object.values(STUBS));

let failed = 0, passed = 0;
function ok(cond, label, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); return; }
  failed++;
  console.log(`  FAIL  ${label}${detail ? '\n        ' + detail : ''}`);
}
const group = name => console.log('\n' + name);
const reset = () => {
  Object.keys(log).forEach(k => { log[k] = Array.isArray(log[k]) ? [] : 0; });
  confirmAnswer = true; insertError = null; accountKey = ''; boxes = {}; store.fail = false; store.data = {};
};
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const EN = API.TRANSLATIONS.en, ZH = API.TRANSLATIONS.zh;
const both = key => !!(EN[key] && ZH[key]);

(async () => {
  // ── B-42 (1) ───────────────────────────────────────────────────────────────
  group('B-42 (1): taking the funding off an asset clears its pair with null, not an empty string');
  {
    const fn = extract('updateAssetFunding');
    ok(/syncRow\(assetRow,\s*\{\s*transfer_group:\s*null,\s*transfer_peer:\s*null\s*\}\)/.test(fn), 'updateAssetFunding sends transfer_group: null and transfer_peer: null');
    ok(!/transfer_group:\s*''/.test(HTML), "nothing in the page sends transfer_group: ''");
  }

  // ── B-18 ───────────────────────────────────────────────────────────────────
  group('B-18: no "Current Spent" override; the column stays');
  {
    const fn = extract('saveBudget');
    ok(!HTML.includes('id="budget-spent"') && !/budget-spent/.test(fn), 'the field is gone from the form and from saveBudget');
    ok(/state\.budgets\[idx\] = \{ \.\.\.state\.budgets\[idx\], amount: amt, alertAmount: alert, currency \}/.test(fn), 'an edit keeps the stored spent as it was (not in the change)');
    ok((fn.match(/spent: 0/g) || []).length === 2, 'a new budget is saved with spent 0, on the device and on the server');
  }

  // ── B-22 ───────────────────────────────────────────────────────────────────
  group('B-22: only a missing notes table turns notes sync off');
  {
    ok(API.notesTableMissing({ code: 'PGRST205' }) && API.notesTableMissing({ code: '42P01' }), 'PGRST205 and 42P01 mean the table is missing');
    ok(!API.notesTableMissing({ code: '500' }) && !API.notesTableMissing({ code: 'PGRST301' }) && !API.notesTableMissing(null), 'a 500, an auth error or nothing do not');
    const mine = [{ id: 'n1', text: 'Pay Ali back', amount: 20 }];
    state.notesSynced = true; state.notes = [];
    API.applyLoadedNotes({ error: { code: '500', message: 'Internal' } }, mine);
    ok(state.notesSynced === true && state.notes === mine, 'a 500 leaves notesSynced on and the notes as they were');
    API.applyLoadedNotes(null, mine);
    ok(state.notesSynced === true && state.notes === mine, 'no answer at all leaves them as they were too');
    API.applyLoadedNotes({ error: { code: 'PGRST205', message: 'no table' } }, mine);
    ok(state.notesSynced === false && state.notes === mine, 'a missing table turns notes sync off and keeps the notes on the device');
  }

  // ── B-23 ───────────────────────────────────────────────────────────────────
  group('B-23: repeats move next_run_date through the outbox');
  {
    reset();
    const tplId = uuid(1);
    const tpl = { id: tplId, type: 'expense', amount: 50, description: 'Gym', category: 'Health', account: 'DBS', currency: 'SGD',
      date: '2026-10-05', isRecurring: true, recurringFrequency: 'monthly', nextRunDate: '2026-11-05' };
    Object.assign(state, { userId: 'u1', transactions: [tpl], outbox: [], outboxRejected: [] });
    await API.runRecurring();
    const added = state.transactions.filter(r => r.recurringSource === tplId).map(r => r.date).sort();
    ok(added.join() === '2026-11-05,2026-12-05', 'the two repeats that came due are added', added.join());
    ok(tpl.nextRunDate === '2027-01-05', 'next_run_date moves past today', tpl.nextRunDate);
    const upd = log.enq.filter(o => o.table === 'transactions' && o.kind === 'update' && o.rowId === tplId);
    ok(upd.length === 1 && upd[0].payload.next_run_date === '2027-01-05' && Object.keys(upd[0].payload).length === 1, 'the new date is queued in the outbox, and only the date', JSON.stringify(upd));
    ok(log.flush >= 1 && store.data['pfmt_state_v2'], 'the outbox is sent and the date saved on the device');

    // The update fails to send: the op stays queued, so the next load keeps this
    // device's date and the Dec repeat the person deleted isn't added back.
    state.transactions = state.transactions.filter(r => r.date !== '2026-12-05' || r.recurringSource !== tplId);
    state.outbox = [{ table: 'transactions', kind: 'update', rowId: tplId, userId: 'u1', payload: { next_run_date: '2027-01-05' } }];
    const serverTpl = { ...tpl, nextRunDate: '2026-11-05' };
    const merged = API.mergeWithOutbox('transactions', [serverTpl], state.transactions);
    ok(merged.find(r => r.id === tplId).nextRunDate === '2027-01-05', "while the date hasn't landed, a load keeps this device's date, not the server's old one");
    state.transactions = merged.concat(state.transactions.filter(r => r.id !== tplId));
    log.inserts = [];
    await API.runRecurring();
    ok(!state.transactions.some(r => r.recurringSource === tplId && r.date === '2026-12-05') && !log.inserts.length, 'the deleted repeat is not added back');

    // A failed add (not 23505) leaves the date where it was.
    reset();
    const t2 = { ...tpl, id: uuid(2), nextRunDate: '2026-12-05' };
    Object.assign(state, { transactions: [t2], outbox: [] });
    insertError = { code: '500', message: 'down' };
    await API.runRecurring();
    ok(t2.nextRunDate === '2026-12-05' && !log.enq.length && state.transactions.length === 1, 'a failed add leaves next_run_date alone and queues nothing');

    // 23505: another device added it first; skip it and still move on.
    reset();
    const t3 = { ...tpl, id: uuid(3), nextRunDate: '2026-12-05' };
    Object.assign(state, { transactions: [t3], outbox: [] });
    insertError = { code: '23505', message: 'duplicate' };
    await API.runRecurring();
    ok(state.transactions.length === 1 && t3.nextRunDate === '2027-01-05' && log.enq.length === 1, 'a repeat another device already added is skipped, and the date still moves');

    // The transfer retag goes through the outbox too.
    reset();
    const leg = { id: uuid(4), type: 'expense', category: 'Food & Drink', account: 'DBS', amount: 100, transferGroup: 'tg_1', date: '2026-12-01' };
    const asset = { id: uuid(5), type: 'expense', category: 'Investments', account: 'DBS', amount: 100, transferGroup: 'ag_1', date: '2026-12-01' };
    Object.assign(state, { transactions: [leg, asset], outbox: [] });
    const n = API.migrateTransferCategories();
    ok(n === 1 && leg.category === 'Transfer' && asset.category === 'Investments', 'the retag changes the transfer leg only, never an asset purchase');
    ok(log.enq.length === 1 && log.enq[0].rowId === leg.id && log.enq[0].payload.category === 'Transfer' && log.flush === 1, 'and queues it in the outbox');
    state.userId = null;
  }

  // ── B-24 ───────────────────────────────────────────────────────────────────
  group('B-24: owed, receipts and amounts with commas');
  {
    ok(API.calcAmount('1,200').value === 1200 && API.calcAmount('1,200.50').value === 1200.5, '"1,200" reads as 1200 and "1,200.50" as 1200.5');
    ok(/const readAmt = raw => \{ const v = raw === '' \? NaN : calcAmount\(raw\)\.value; return Number\.isFinite\(v\) \? v : null; \};/.test(HTML), 'the Min and Max filters read their boxes with calcAmount');
    ok(['filter-min', 'filter-max'].every(id => new RegExp(`id="${id}"[^>]*type="text"[^>]*inputmode="decimal"|type="text"[^>]*inputmode="decimal"[^>]*id="${id}"`).test(HTML)), 'the Min and Max boxes take text, so a comma is allowed');
    ok(/roundAmount\(Math\.abs\(calcAmount\(rawAmt\)\.value\), /.test(HTML), 'the Notes amount reads with calcAmount and rounds to the currency');
    const load = extract('snLoadAll');
    ok(/select\('owed_by'\)\.limit\(1\)/.test(load) && /'42703'/.test(load) && /'PGRST204'/.test(load), 'a book with no rows yet asks the server whether the owed and receipt columns exist');
    reset();
    state.txnExtrasSynced = true; API.saveState();
    ok(saved().txnExtrasSynced === true, 'that answer is kept on the device, so a reload offline still sends owed and receipts');
    ok(['toast_receipt_signin', 'toast_receipt_no008', 'toast_receipt_offline', 'toast_receipt_failed'].every(both), 'each reason a receipt cannot be kept has English and Chinese words');
    const attach = extract('attachReceipt');
    ok(/navigator\.onLine === false/.test(attach) && /toast_receipt_offline/.test(attach), 'offline, the receipt says why it cannot be kept');
  }

  // ── B-21 ───────────────────────────────────────────────────────────────────
  group('B-21: a failed save on this device shows one lasting warning');
  {
    reset();
    store.fail = true;
    API.saveState();
    const warn = boxes['store-warn'];
    ok(warn && warn.hidden === false && warn.textContent === EN.store_warn, 'the warning shows, in words', warn && warn.textContent);
    ok(log.badge === 1, 'the sync badge is redrawn');
    API.saveState(); API.saveState();
    ok(log.badge === 1 && warn.hidden === false, 'a second and third failure do not add more warnings; the one stays');
    store.fail = false;
    API.saveState();
    ok(warn.hidden === true && log.badge === 2, 'once a save works again the warning goes');
    const badge = extract('renderSyncBadge');
    ok(badge.indexOf('_localSaveFailed') > -1 && badge.indexOf('_localSaveFailed') < badge.indexOf('state.userId'), 'the badge puts "Not saved on this device" first, signed in or not');
    ok(EN.sync_not_saved_device === 'Not saved on this device' && both('store_warn') && both('sync_not_saved_device'), 'English and Chinese words');
    ok(/id="store-warn"[^>]*role="alert"/.test(HTML), 'the warning is announced to screen readers');
  }

  // ── B-20 ───────────────────────────────────────────────────────────────────
  group('B-20: several people on one device');
  {
    const personal = API.personalDefaults();
    ok(['transactions', 'budgets', 'bills', 'goals', 'accounts', 'notes', 'savedSearches', 'geminiKey', 'telegramChatId', 'importPrefs', 'bookUser', 'prefsPending']
      .every(k => k in personal), 'everything of one person is on the list to clear');
    ok(!['theme', 'language', 'currency', 'appLockEnabled', 'appLockPinHash', 'outbox', 'heldPrefs'].some(k => k in personal), "the device's own settings, the App Lock and the outbox are not");

    const bookOf = (uid, tag) => ({
      userId: uid, bookUser: uid, prefsUser: uid, prefsPending: { theme: 'dark' },
      transactions: [{ id: uuid(10), type: 'expense', amount: 9, account: tag, date: TODAY }], bills: [{ id: uuid(11), name: tag + ' rent' }],
      notes: [{ id: 'n', text: tag }], savedSearches: [{ name: tag }], geminiKey: 'gsk_' + tag, telegramChatId: '999' + tag,
      importPrefs: { [tag]: { flip: true } }, accounts: [{ name: tag }], budgets: [], goals: [] });

    // A signs out with two changes still waiting; B's held change stays.
    reset();
    Object.assign(state, bookOf('A', 'alice'), {
      outbox: [{ userId: 'A', table: 'transactions', kind: 'update', rowId: 'x' }, { userId: 'A', table: 'bills', kind: 'insert', rowId: 'y' }, { userId: 'B', table: 'notes', kind: 'insert', rowId: 'z' }],
      outboxRejected: [], heldPrefs: { B: { language: 'zh' } }, heldDevice: { A: { costConfirmed: ['old'] }, B: { importPrefs: { b: 1 } } } });
    document.getElementById('sn-li-username').value = 'alice@example.test'; document.getElementById('gemini-key-input').value = 'gsk_alice';
    confirmAnswer = false;
    await API.snLogout();
    const both2 = API.tFill('signout_msg_many', { n: 2 }) + '\n\nIt also removes what\'s saved only on this device: your import column choices and AI key.';
    ok(log.confirms.length === 1 && log.confirms[0].msg === both2, 'with unsent changes it asks first, says how many, and names what only this device holds', log.confirms[0] && log.confirms[0].msg);
    ok(state.userId === 'A' && state.transactions.length === 1 && state.outbox.length === 3 && !log.signOut, 'Cancel changes nothing');
    confirmAnswer = true; log.confirms = [];
    await API.snLogout();
    const s = saved();
    ok(log.signOut === 1 && state.userId === null, 'Sign out signs out');
    ok(!s.bills.length && !s.transactions.length && !s.notes.length && s.geminiKey === '' && !s.savedSearches.length && s.telegramChatId === '' && !Object.keys(s.importPrefs).length,
       'afterwards the device holds no rows, bills, notes, AI key, saved searches, chat id or import settings', JSON.stringify(s).slice(0, 200));
    ok(state.outbox.length === 1 && state.outbox[0].userId === 'B' && s.heldPrefs.B && s.heldPrefs.B.language === 'zh', "A's unsent changes went with A; B's held ones stay");
    ok(!s.heldDevice.A && s.heldDevice.B && s.heldDevice.B.importPrefs.b === 1, "A's held device settings go too; B's stay");
    ok(log.toasts.some(x => x.msg === EN.toast_signed_out), 'and it says so');
    ok(boxes['sn-li-username'] && boxes['sn-li-username'].value === '' && boxes['gemini-key-input'].value === '', "the sign-in screen doesn't offer A's email, and the AI key box is empty");

    // Only a refused change (Sync problems), nothing queued: still asks.
    reset();
    Object.assign(state, bookOf('A', 'alice'), { importPrefs: {}, geminiKey: '', outbox: [], outboxRejected: [{ userId: 'A', table: 'bills', kind: 'update', rowId: 'q' }] });
    confirmAnswer = false;
    await API.snLogout();
    ok(log.confirms.length === 1 && log.confirms[0].msg === EN.signout_msg_one && state.outboxRejected.length === 1, 'a change waiting in Sync problems counts: it asks, and Cancel keeps it');

    // Nothing waiting and nothing kept only here: no question.
    reset();
    Object.assign(state, bookOf('A', 'alice'), { importPrefs: {}, geminiKey: '', outbox: [{ userId: 'B', table: 'notes', kind: 'insert', rowId: 'z' }], outboxRejected: [] });
    await API.snLogout();
    ok(!log.confirms.length && log.signOut === 1, "with nothing of A's waiting or kept only here it signs out without asking");

    // Nothing waiting, but own rates and Data check answers only on this device.
    reset();
    Object.assign(state, bookOf('A', 'alice'), { importPrefs: {}, outbox: [], outboxRejected: [], costConfirmed: ['g1'], alertKept: [],
      fx: { manualBy: { SGD: { MYR: 3.2 } } } });
    accountKey = 'gsk_alice';
    confirmAnswer = false;
    await API.snLogout();
    ok(log.confirms.length === 1 && log.confirms[0].msg === "Signing out removes what's saved only on this device: your own exchange rates and Data check answers.",
       'with only settings kept here it still asks, naming them; the AI key the account also has is not named', log.confirms[0] && log.confirms[0].msg);
    state.language = 'zh';
    ok(API.signOutMessage(0, ['so_item_rates', 'so_item_import', 'so_item_aikey']) === '退出登录会移除只保存在此设备上的内容：你自己设定的汇率、导入时选好的列和你的 AI 密钥。', 'in Chinese, "A、B和C"', API.signOutMessage(0, ['so_item_rates', 'so_item_import', 'so_item_aikey']));
    state.language = 'en';
    ok(API.listText(['a']) === 'a' && API.listText(['a', 'b']) === 'a and b' && API.listText(['a', 'b', 'c']) === 'a, b and c', '"A, B and C" in English');

    // A's session ends without Sign out; B signs in on the same device.
    reset();
    Object.assign(state, bookOf('A', 'alice'), { outbox: [{ userId: 'A', table: 'transactions', kind: 'update', rowId: 'x' }], heldPrefs: {}, heldDevice: {},
      appLockEnabled: true, appLockPinHash: 'pbkdf2$hash', appLockUser: null,
      fx: { manualBy: { SGD: { MYR: 3.2 } } }, costConfirmed: ['g1'], alertKept: ['b1'], repeatDismissed: ['r1'], aiModel: 'm1',
      accountOrder: ['acc2', 'acc1'], accountOrderSynced: false });
    API.fillAIKeyBox();
    document.getElementById('prof-pw-new').value = 'typed-by-A'; document.getElementById('plan-text').value = 'Pay Ali back'; document.getElementById('plan-amount').value = '20';
    const keyBox = document.getElementById('gemini-key-input'), keyStatus = document.getElementById('ai-key-status');
    ok(keyBox.value === 'gsk_alice' && keyStatus.style.display === 'block', "(A's key is in the Settings box while A is here)");
    await API._onSNAuthSuccess({ user: { id: 'B', email: 'b@example.test' } });
    ok(keyBox.value === '' && keyStatus.style.display === 'none' && keyStatus.textContent === '', "after B signs in the AI key box is empty and doesn't say a key is saved, so B's Save can't send A's key (QA's B-20 bug)");
    ok(document.getElementById('prof-pw-new').value === '' && document.getElementById('plan-text').value === '' && document.getElementById('plan-amount').value === '', 'a password or a note A typed but never saved is gone too');
    ok(log.loads.length === 1 && log.loads[0].rows === 0 && log.loads[0].user === 'B', "B's book loads onto an empty screen: none of A's rows show while it does");
    ok(!state.bills.length && !state.notes.length && state.geminiKey === '' && state.telegramChatId === '' && !state.savedSearches.length, "B sees nothing of A's");
    ok(!Object.keys(API.fxManualSets(state.fx, 'SGD')).length && !state.costConfirmed.length && !state.alertKept.length && !state.repeatDismissed.length && !Object.keys(state.importPrefs).length && !state.accountOrder.length,
       "nor A's own rates, Data check answers, dismissed repeats, import choices or account order");
    ok(state.outbox.length === 1 && state.outbox[0].userId === 'A', "A's unsent change stays held for A (it is never sent as B: every send is by user id)");
    ok(state.heldPrefs.A && state.heldPrefs.A.theme === 'dark' && !Object.keys(state.prefsPending).length, "A's unsent settings are held for A and not sent for B");
    const held = saved().heldDevice.A || {};
    ok(held.geminiKey === 'gsk_alice' && held.importPrefs.alice && held.costConfirmed[0] === 'g1' && held.fx.manualBy.SGD.MYR === 3.2 && held.accountOrder[0] === 'acc2' && held.aiModel === 'm1',
       "A's settings kept only on this device are held for A", JSON.stringify(held).slice(0, 200));
    ok(state.appLockUser === 'A' && !API.appLockOn('B') && API.appLockOn('A'), "B isn't asked for A's App Lock PIN; A still is");
    ok(state.bookUser === 'B' && state.userId === 'B', 'the book on the device is now B\'s');
    state.costConfirmed = ['bee'];
    // A comes back.
    await API._onSNAuthSuccess({ user: { id: 'A', email: 'a@example.test' } });
    ok(state.prefsUser === 'A' && state.prefsPending.theme === 'dark' && !state.heldPrefs.A, "when A signs back in, A's held settings are A's to send again");
    ok(state.geminiKey === 'gsk_alice' && state.costConfirmed.join() === 'g1' && state.fx.manualBy.SGD.MYR === 3.2 && state.accountOrder[0] === 'acc2' && !state.heldDevice.A,
       "and A's device-only settings come back, not B's");
    ok(state.heldDevice.B && state.heldDevice.B.costConfirmed[0] === 'bee', "B's are held for B in turn");

    // A synced account order is the server's to bring back; it isn't held.
    reset();
    Object.assign(state, bookOf('A', 'alice'), { outbox: [], heldDevice: {}, accountOrder: ['x'], accountOrderSynced: true });
    await API._onSNAuthSuccess({ user: { id: 'B', email: 'b@example.test' } });
    ok(!('accountOrder' in state.heldDevice.A), 'a synced account order is not held');

    // A book from before B-20: prefsUser is the only clue whose it is.
    reset();
    Object.assign(state, bookOf('A', 'alice'), { bookUser: null, prefsUser: 'A', outbox: [], heldDevice: {} });
    await API._onSNAuthSuccess({ user: { id: 'A', email: 'a@example.test' } });
    ok(log.loads[0].rows === 1 && state.geminiKey === 'gsk_alice' && state.bookUser === 'A', 'an old book whose last settings were the same person: nothing is cleared');
    reset();
    Object.assign(state, bookOf('X', 'xavier'), { bookUser: null, prefsUser: 'X', userId: null, outbox: [], heldDevice: {}, heldPrefs: {}, costConfirmed: ['c'] });
    await API._onSNAuthSuccess({ user: { id: 'A', email: 'a@example.test' } });
    ok(log.loads[0].rows === 0 && state.heldPrefs.X && state.heldPrefs.X.theme === 'dark', 'an old book last set by someone else: the rows leave the screen, and their unsent settings are held for them');
    ok(!state.heldDevice.X && state.costConfirmed[0] === 'c' && state.geminiKey === 'gsk_xavier', "its device-only settings aren't handed to a guessed owner: they stay as they were");

    ok(/if \(appLockOn\(state\.bookUser\)\)/.test(extract('startApp')), "on a fresh load only the PIN's owner (or a lock with no owner) must sign in in full");
    // App Lock from before B-20, with no owner, still locks everyone.
    Object.assign(state, { appLockEnabled: true, appLockPinHash: 'h', appLockUser: null });
    ok(API.appLockOn('A') && API.appLockOn('B') && API.appLockOn(null), 'a lock with no owner yet still asks everyone');
    state.appLockEnabled = false;
    ok(!API.appLockOn('A'), 'and a lock turned off asks no one');
    ok(/state\.appLockUser = state\.userId/.test(extract('saveAppLockPin')), 'setting a PIN makes it the PIN of the person signed in');
    ok(['signout_title', 'signout_msg_one', 'signout_msg_many', 'signout_ok', 'toast_signed_out', 'signout_device_only', 'signout_device_also',
      'so_item_rates', 'so_item_import', 'so_item_datacheck', 'so_item_aikey', 'list_sep', 'list_and', 'so_first'].every(both), 'English and Chinese words');
    Object.assign(state, { userId: null, appLockUser: null, outbox: [], heldPrefs: {} });
  }

  // ── B-17 ───────────────────────────────────────────────────────────────────
  group('B-17: the AI assistant switch hides every AI entry point; Budget Alerts is gone');
  {
    ok(!HTML.includes('toggle-budget-alerts') && !/setting-label[^>]*>Budget Alerts</.test(HTML), 'the Budget Alerts row is gone');
    ok(HTML.includes('html[data-ai="off"] :is(.ai-panel,.ai-entry){display:none!important;}'), 'off hides the AI panels and the top bar button in every look (one rule on the page root)');
    ok((HTML.match(/<div class="ai-panel"/g) || []).length === 5 && (HTML.match(/<button class="ai-btn"/g) || []).length === 5, 'the five AI panels (Dashboard, Budgets, Goals, Analytics, Accounts) each hold their button');
    ok(['openAI', 'getBudgetAI', 'getGoalsAI', 'getAnalyticsAI', 'getAccountsAI'].every(f => new RegExp(`<button class="ai-btn" onclick="${f}\\(\\)">`).test(HTML)), 'one panel per AI action');
    ok(/class="btn btn-ghost desktop-only ai-entry" onclick="openAI\(\)"/.test(HTML), 'the top bar AI Insights button is marked as an AI entry point');
    reset();
    state.nowAssist = undefined; API.applyAssist();
    ok(rootAttrs['data-ai'] === 'on', 'an old book with no setting shows the AI (on by default)');
    const sw = document.getElementById('toggle-now-assist');
    API.toggleSetting('nowAssist', sw);
    ok(state.nowAssist === false && rootAttrs['data-ai'] === 'off' && !sw.classList.contains('on'), 'turning it off hides them at once and the switch shows off');
    ok(log.toasts[0] && log.toasts[0].msg === EN.toast_ai_off && log.prefs[0] && log.prefs[0][0] === 'nowAssist', 'it says so, and the setting is saved to the account');
    API.toggleSetting('nowAssist', sw);
    ok(state.nowAssist === true && rootAttrs['data-ai'] === 'on' && sw.classList.contains('on') && log.toasts[1].msg === EN.toast_ai_on, 'turning it back on shows them again');
    state.nowAssist = false;
    const out = document.getElementById('ai-output'); out.innerHTML = 'before';
    await API.callAI('prompt', 'ai-output', { ok: true });
    ok(out.innerHTML === 'before', 'off, no AI call is made, however it is reached');
    state.nowAssist = true;
    ok(/nowAssist: 'now_assist'/.test(extract('PREF_COLUMNS')), 'the setting syncs (now_assist on the account)');
    ok(/renderProStatus\(\);\s*refreshSampleRow\(\);\s*applyAssist\(\);/.test(extract('renderAll')), 'every redraw applies it, so a value from another device takes effect');
    ok(EN.set_ai_sub === 'Shows AI Insights and the AI buttons on Budgets, Goals, Analytics and Accounts. Off hides them all.'
      && ZH.set_ai_sub === '显示 AI 洞察，以及预算、目标、分析和账户页上的 AI 按钮。关闭后全部隐藏。', 'the setting\'s words, in English and Chinese');
    ok(EN.toast_ai_off === 'AI assistant off. The AI buttons are hidden.' && ZH.toast_ai_off === 'AI 助手已关闭，AI 按钮已隐藏。'
      && EN.toast_ai_on === 'AI assistant on' && ZH.toast_ai_on === 'AI 助手已开启' && ZH.set_ai_label === 'AI 助手', 'the toasts, in English and Chinese');
  }

  // ── B-19 ───────────────────────────────────────────────────────────────────
  group('B-19: sample data and Clear All Data are safe');
  {
    reset();
    Object.assign(state, { userId: null, transactions: [], budgets: [], bills: [], goals: [], accounts: [], notes: [] });
    ok(API.bookEmpty() && API.samplesAllowed(), 'an empty book, signed out: samples may load');
    state.notes = [{ id: 'n' }];
    ok(!API.bookEmpty() && !API.samplesAllowed(), 'a book with anything in it (even one note) is not empty');
    state.notes = []; state.userId = 'u1';
    ok(!API.samplesAllowed(), 'signed in: never');
    API.refreshSampleRow();
    ok(boxes['samples-row'].hidden === true, 'and the Load Samples row is hidden');
    ok(/<div class="setting-row" id="samples-row" hidden>/.test(HTML), 'it starts hidden');
    await API.loadSampleData();
    ok(!log.confirms.length && !state.transactions.length, 'signed in, Load Samples does nothing, even if called');
    state.userId = null;
    API.refreshSampleRow();
    ok(boxes['samples-row'].hidden === false, 'signed out with an empty book, the row shows');
    confirmAnswer = false;
    await API.loadSampleData();
    ok(log.confirms.length === 1 && log.confirms[0].title === EN.samples_title && !state.transactions.length && !log.toasts.length, 'it asks first, and Cancel changes nothing');
    confirmAnswer = true;
    await API.loadSampleData();
    ok(state.transactions.length === 12 && state.samplesLoaded === true && saved().samplesLoaded === true, 'OK loads them, and the device remembers they are samples');
    ok(!API.samplesAllowed(), 'after that the book is not empty, so the row hides');

    const book = API.sampleBook(new Date(2027, 2, 15));
    const json = JSON.stringify(book);
    ok(!/ServiceNow/.test(json) && book.transactions.some(r => r.notes === 'Client project'), 'no "ServiceNow" note; "Client project" instead');
    const dates = book.transactions.map(r => r.date).sort();
    ok(dates[dates.length - 1] === '2027-03-15' && dates[0] === '2027-03-05', 'row dates count back from today', dates.join());
    ok(book.goals.every(g => g.date > '2027-03-15'), 'every goal date is ahead of today', book.goals.map(g => g.date).join());
    ok(book.budgets.every(b => b.currency === state.currency) && book.transactions.every(r => r.currency === state.currency) && book.goals.every(g => g.currency), 'every budget, row and goal has a currency');
    const accs = new Set(book.accounts.map(a => a.name));
    ok(book.transactions.every(r => accs.has(r.account)) && book.accounts.every(a => a.currency), 'every row names an account that exists, and each account has a currency');

    // Signing in after trying the samples: they go before the real book loads.
    reset();
    Object.assign(state, API.sampleBook(), { samplesLoaded: true, userId: null, bookUser: null, prefsUser: null, appLockEnabled: false });
    await API._onSNAuthSuccess({ user: { id: 'u9', email: 'n@example.test' } });
    ok(log.loads[0].rows === 0 && !state.samplesLoaded, 'signing in after trying the samples shows an empty book while the real one loads');
    ok(!/loadSampleData/.test(extract('startApp')), 'a fresh device never loads the samples by itself');

    // Clear All Data.
    reset();
    Object.assign(state, { transactions: [{ id: 1 }], budgets: [{ id: 2 }], bills: [{ id: 3 }], goals: [{ id: 4 }], accounts: [{ id: 5 }], notes: [{ id: 6 }], samplesLoaded: true });
    confirmAnswer = false;
    API.clearData(); await new Promise(r => setTimeout(r, 0));
    ok(state.notes.length === 1 && state.transactions.length === 1, 'Cancel keeps everything');
    confirmAnswer = true;
    API.clearData(); await new Promise(r => setTimeout(r, 0));
    ok(['transactions', 'budgets', 'bills', 'goals', 'accounts', 'notes'].every(k => !state[k].length) && !state.samplesLoaded, 'OK clears every list, My notes included');
    ok(log.confirms[0].msg === EN.confirm_clear_msg && EN.confirm_clear_msg.includes('Clears this device only. Your data on the server comes back at the next sync.'), 'the confirm says it clears this device only', EN.confirm_clear_msg);
    ok(ZH.confirm_clear_msg.includes('只清除这台设备上的数据') && ['samples_title', 'samples_msg', 'samples_ok', 'toast_samples_loaded'].every(both), 'English and Chinese words');
    ok(!/btn_snjson|toast_sn_exported/.test(HTML), 'the unused SN JSON strings are gone');
  }

  console.log(`\n${failed ? 'FAILED' : 'PASSED'}: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
