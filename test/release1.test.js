#!/usr/bin/env node
/*
 * Release 1 (v2.6 + safety fixes), the parts that can be held without a
 * browser (fix-list-2026-12-23.md; the browser checks are in
 * test/e2e/fixes.js, --fixes=r1):
 *
 *   QA-M1  Two tabs share one device copy. A save must never write over the
 *          changes another tab still has waiting, a tab must see another tab's
 *          waiting changes when it saves, and a change one tab has sent must
 *          not come back from another, or be sent again by it.
 *   QA-M2  An edit sends only the fields the person changed since the form
 *          opened (the helpers that decide which).
 *   Planner-M4  sw.js clears only its own old caches, never another app's on
 *          the shared web address.
 *   A-N3   Confirm messages are plain text: names never go through esc().
 *
 * Run:  node test/release1.test.js
 *
 * Loads the REAL functions out of index.html and sw.js. For QA-M1, two or
 * three "tabs" each run their own copy of the page's save, load and outbox
 * code, against one shared localStorage that hands each write to the other
 * tabs as a 'storage' event (when deliver() is called, so a test can also hold
 * the events back, as a slow tab would), and one fake server.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SW = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

// A top-level function, or a const of one line or one braced block; null when
// the page doesn't have it (an older build), so its checks fail rather than crash.
function extract(name) {
  const m = HTML.match(new RegExp(`\\n(?:async )?function ${name}\\s*\\(`)) || HTML.match(new RegExp(`\\n(?:const|let) ${name}\\s*=`));
  if (!m) return null;
  const start = m.index + 1;
  const line = HTML.slice(start, HTML.indexOf('\n', start));
  if (/^(const|let) /.test(line) && /;\s*(\/\/.*)?$/.test(line) && (line.match(/[{[(]/g) || []).length === (line.match(/[}\])]/g) || []).length) return line;
  // A function's body starts after its parameters, which may hold braces ({ amt, desc }).
  let depth = 0, from = HTML.indexOf('{', start);
  if (/^(async )?function /.test(line)) {
    let pd = 0, j = HTML.indexOf('(', start);
    for (; j < HTML.length; j++) { if (HTML[j] === '(') pd++; else if (HTML[j] === ')' && --pd === 0) break; }
    from = HTML.indexOf('{', j);
  }
  for (let i = from; i < HTML.length; i++) {
    if (HTML[i] === '{') depth++;
    else if (HTML[i] === '}' && --depth === 0) return HTML.slice(start, i + 1) + (HTML.slice(i + 1, i + 2) === ';' ? ';' : '');
  }
  throw new Error(`unbalanced ${name}`);
}

let failed = 0, passed = 0;
function ok(cond, label, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); return; }
  failed++;
  console.log(`  FAIL  ${label}${detail !== undefined ? '\n        ' + detail : ''}`);
}
const group = name => console.log('\n' + name);
// One group of checks; one that throws (an older build without the code) is a failure, and the next group still runs.
async function section(name, fn) {
  group(name);
  try { await fn(); } catch (e) { ok(false, `${name}: the checks ran to the end`, e && e.message); }
}

// ── The shared device and the one server ────────────────────────────────────
const LS = 'pfmt_state_v2';
function makeDevice() {
  const dev = { data: {}, tabs: [], queue: [] };
  dev.storageFor = tab => ({
    getItem: k => (k in dev.data ? dev.data[k] : null),
    setItem: (k, v) => {
      const oldValue = k in dev.data ? dev.data[k] : null;
      dev.data[k] = String(v);
      if (tab) tab.writes = (tab.writes || 0) + 1;
      // A frozen tab (asleep in the background) is told nothing.
      dev.tabs.filter(x => x !== tab && !x.frozen).forEach(x => dev.queue.push([x, { key: k, oldValue, newValue: String(v) }]));
    },
    removeItem: k => { delete dev.data[k]; }
  });
  // Every waiting 'storage' event reaches its tab, in order (and any write a
  // tab makes while handling one is delivered too). Then each tab's timers run
  // (the page takes another tab's copy on a short timer, R1-S1), and so on
  // until nothing is left: time here is "later", never a fixed wait.
  dev.events = () => { let n = 0; while (dev.queue.length) { const [tab, e] = dev.queue.shift(); if (dev.tabs.includes(tab)) { n++; tab.listeners.forEach(f => f(e)); } } return n; };
  dev.timers = () => { let n = 0; dev.tabs.forEach(t => { const due = t.timers.splice(0); due.forEach(x => { if (!x.cleared) { n++; x.fn(); } }); }); return n; };
  dev.deliver = () => { for (let i = 0; i < 1000; i++) { if (!dev.events() + dev.timers() && !dev.queue.length) return; } throw new Error('the tabs never settle'); };
  dev.saved = () => JSON.parse(dev.data[LS] || '{}');
  return dev;
}
// `hold`: answers wait in `held` until a test lets them go (a request still
// out). `refuse`: a check that turns a request down for good, as a database
// constraint does (23514).
const server = { rows: new Map(), calls: [], hold: false, held: [], refuse: null };
function answerNow(table, op, row, id) {
  if (server.refuse && server.refuse({ table, op, row, id })) return { data: null, error: { code: '23514', message: 'refused (test)' } };
  if (table === 'transactions') {
    if (op === 'upsert') (Array.isArray(row) ? row : [row]).forEach(r => server.rows.set(String(r.id), Object.assign({}, server.rows.get(String(r.id)) || {}, r)));
    if (op === 'update' && server.rows.has(String(id))) server.rows.set(String(id), Object.assign({}, server.rows.get(String(id)), row));
    if (op === 'delete') server.rows.delete(String(id));
  }
  return { data: null, error: null };
}
const fakeSb = {
  from(table) {
    const answer = (op, row, id) => {
      server.calls.push({ table, op, row, id });
      if (server.hold) return new Promise(res => server.held.push({ go: () => res(answerNow(table, op, row, id)), op, id }));
      return Promise.resolve(answerNow(table, op, row, id));
    };
    return {
      upsert: row => answer('upsert', row),
      update: patch => ({ eq: (_, id) => answer('update', patch, id) }),
      delete: () => ({ eq: (_, id) => answer('delete', null, id) })
    };
  }
};

// ── A tab: its own copy of the page's code, its own state ───────────────────
const CODE_NAMES = ['LS_KEY', 'OPS_DONE_MAX', 'DEVICE_ROW_TABLES', 'DEVICE_EVENT_MS', '_snId', 'outbox', 'rejectedWrites', 'isPermanentDbError', 'opGroup',
  'opIdsHere', 'takeDeviceRow', 'takeDeviceOps', 'onDeviceCopyChanged', 'takeDeviceCopySoon', 'takeNewDeviceCopy', 'redrawForDevice', 'readServerForDevice', 'deviceCatchUp', 'setLocalSaveFailed', 'saveState', 'loadState',
  'enqueueWrite', 'flushOutbox', 'dbUpdate', 'dbInsert', 'dbDelete', 'rejectedUnit', 'retryRejected', 'discardRejected',
  'TXN_FIELD_COL', 'REPEAT_FIELDS', 'noteEditBase', 'editedFields', 'editedCols', 'updateTransferPair', 'updateAssetFunding'];
const found = Object.fromEntries(CODE_NAMES.map(n => [n, extract(n)]));
// The page's top-level lines that redraw a tab when it shows again, or when a
// window closes (R1-S1). Missing on an older build: those checks then fail.
const TOP_LEVEL = [
  (HTML.match(/\ndocument\.addEventListener\('visibilitychange', \(\) => \{ if \(!document\.hidden\) deviceCatchUp\(\); \}\);/) || [''])[0],
  (HTML.match(/\ndocument\.querySelectorAll\('\.modal-backdrop'\)\.forEach\(el => new MutationObserver\(\(\) => \{\n  if \(!el\.classList\.contains\('open'\)\) deviceCatchUp\(\);[\s\S]*?\}\)\);/) || [''])[0]
].join('\n');
// The page's renderAll ends with a save, except when it is asked only to draw.
const PAGE_RENDER_ALL = extract('renderAll') || '';
const RENDER_SAVES_UNLESS_ASKED = /if \(!\(opts && opts\.save === false\)\) saveState\(\);\s*\}$/.test(PAGE_RENDER_ALL);
let opSeq = 0;
function makeTab(dev, name, { userId = 'u1' } = {}) {
  const tab = { name, listeners: [], docListeners: {}, observers: [], timers: [], serverReads: [], online: true, renders: 0, writes: 0, hidden: false, modalOpen: false, frozen: false };
  tab.state = { userId, bookUser: userId, currency: 'SGD', transactions: [], accounts: [], budgets: [], bills: [], goals: [], notes: [], outbox: [], outboxRejected: [] };
  const navigator = { get onLine() { return tab.online; } };
  const window = { addEventListener: (type, f) => { if (type === 'storage') tab.listeners.push(f); } };
  const modal = { classList: { contains: c => c === 'open' && tab.modalOpen } };
  const document = {
    get hidden() { return tab.hidden; },
    getElementById: () => null,
    querySelector: sel => (sel === '.modal-backdrop.open' && tab.modalOpen ? modal : null),
    querySelectorAll: sel => (sel === '.modal-backdrop' ? [modal] : []),
    addEventListener: (type, f) => { (tab.docListeners[type] = tab.docListeners[type] || []).push(f); }
  };
  class MutationObserver { constructor(fn) { this.fn = fn; } observe() { tab.observers.push(this.fn); } }
  const STUBS = {
    state: tab.state, localStorage: dev.storageFor(tab), window, document, navigator, sb: fakeSb, MutationObserver,
    // Timers wait until dev.deliver() (or tab.runTimers()) says it is later.
    setTimeout: fn => { const x = { fn, cleared: false }; tab.timers.push(x); return x; }, clearTimeout: x => { if (x) x.cleared = true; },
    renderSyncBadge: () => {},
    // As the page's renderAll: it draws, and saves unless asked only to draw.
    renderAll: opts => { tab.renders++; if (!(opts && opts.save === false) || !RENDER_SAVES_UNLESS_ASKED) tab.api.saveState(); },
    noteRefusal: () => {}, t: k => k, showToast: () => {}, closeTxnModal: () => {}, fmtWithCur: (v, c) => `${c} ${v}`,
    openSyncProblems: () => {}, closeSyncProblems: () => {},
    // The page's quiet server read; here it only counts (forced: another tab's finished changes).
    refreshOnReturn: (now, force) => { if (tab.online) { tab.serverReads.push(force ? 'forced' : 'normal'); return Promise.resolve(true); } return null; }, syncNow: () => { tab.syncs = (tab.syncs || 0) + 1; return Promise.resolve(true); },
    newId: () => `${name}-op-${++opSeq}`, console: { warn: () => {}, log: () => {}, error: () => {} }
  };
  const have = CODE_NAMES.filter(n => found[n]);
  const src = 'let _txnVersion = 0, _localSaveFailed = false, _deviceText = null, _opsHere = new Set(), _flushing = null, _flushAgain = false, _editBase = null;\n'
    + 'let _deviceTimer = null, _deviceRedrawDue = false, _deviceMissed = false, _returnRefresh = null;\n'
    + 'const _loadSinks = new Set();\n' + have.map(n => found[n]).join('\n') + '\n' + TOP_LEVEL
    + `\n;return { ${have.join(', ')}, redrawDue: () => _deviceRedrawDue };`;
  tab.api = new Function(...Object.keys(STUBS), src)(...Object.values(STUBS));
  // The page registers its listener at the top level (checked below on the page itself).
  if (tab.api.onDeviceCopyChanged) window.addEventListener('storage', tab.api.onDeviceCopyChanged);
  tab.show = () => { tab.hidden = false; (tab.docListeners.visibilitychange || []).forEach(f => f()); };
  tab.closeModal = () => { tab.modalOpen = false; tab.observers.forEach(f => f()); };
  dev.tabs.push(tab);
  return tab;
}
// Open a tab the way the page boots: it reads the device copy.
function openTab(dev, name) { const tab = makeTab(dev, name); tab.api.loadState(); return tab; }
function closeTab(dev, tab) { dev.tabs = dev.tabs.filter(x => x !== tab); }

const row = (id, description, amount) => ({ id, type: 'expense', amount, description, category: 'Food & Drink', account: 'DBS Checking',
  date: '2026-12-23', notes: '', currency: 'SGD' });
const asDb = (r, uid) => ({ id: r.id, user_id: uid, type: r.type, amount: r.amount, description: r.description, category: r.category,
  account: r.account, date: r.date, notes: r.notes, currency: r.currency });
// What Save does for a new row: the row on this device, then queued (which saves).
function addRow(tab, id, description, amount) {
  const r = row(id, description, amount);
  tab.state.transactions.unshift(r);
  tab.api.enqueueWrite('transactions', 'upsert', id, asDb(r, tab.state.userId));
  return r;
}
// What an edit does: the row changed here, then the update queued.
function editRow(tab, id, patch, dbPatch) {
  const r = tab.state.transactions.find(x => String(x.id) === id);
  Object.assign(r, patch);
  tab.api.enqueueWrite('transactions', 'update', id, dbPatch);
}
const descs = list => (list || []).map(r => r.description).sort().join(', ');
const opDescs = list => (list || []).map(o => (o.payload && o.payload.description) || `${o.kind}:${o.rowId}`).sort().join(', ');
const serverDescs = () => [...server.rows.values()].map(r => r.description).sort().join(', ');
const resetServer = () => { server.rows.clear(); server.calls.length = 0; server.hold = false; server.held.length = 0; server.refuse = null; };
const tick = () => new Promise(r => setImmediate(r));
// Lets queued sends (not awaited by the page) run to the end.
async function settle(tab) { for (let i = 0; i < 6; i++) await tick(); await tab.api.flushOutbox(); for (let i = 0; i < 3; i++) await tick(); }

(async () => {
  await section('QA-M1: the page has the pieces', async () => {
    ok(found.takeDeviceOps && found.opIdsHere && found.onDeviceCopyChanged, 'the save takes in other tabs\' waiting changes (takeDeviceOps), and a listener hears them',
       `missing: ${['takeDeviceOps', 'opIdsHere', 'onDeviceCopyChanged'].filter(n => !found[n]).join(', ')}`);
    ok(/\nwindow\.addEventListener\('storage', onDeviceCopyChanged\);/.test(HTML), 'the page listens for another tab\'s saves (a \'storage\' listener)');
    ok(found.saveState && /takeDeviceOps\(saved\)/.test(found.saveState) && /opsDone: state\.opsDone/.test(found.saveState),
       'saveState reads the device copy first, and writes the finished list (opsDone) with the book');
  });

  await section('QA-M1: QA\'s steps (two tabs offline, the first one closed), each tab saving before it hears the other', async () => {
    resetServer();
    const dev = makeDevice();
    const A = makeTab(dev, 'A'), B = makeTab(dev, 'B');
    A.online = B.online = false;
    addRow(A, 'rA', 'Tab A offline coffee', 7);
    addRow(B, 'rB', 'Tab B offline snack', 3);          // B hasn't heard A's save yet
    let saved = dev.saved();
    ok(descs(saved.transactions) === 'Tab A offline coffee, Tab B offline snack', 'the device copy keeps both rows after B\'s save', descs(saved.transactions));
    ok(opDescs(saved.outbox) === 'Tab A offline coffee, Tab B offline snack', '...and both waiting changes', opDescs(saved.outbox));
    dev.deliver();
    closeTab(dev, A);                                    // closed while still offline
    const C = openTab(dev, 'C');
    ok(descs(C.state.transactions) === 'Tab A offline coffee, Tab B offline snack', 'a tab opened after A is closed shows A\'s unsent row', descs(C.state.transactions));
    closeTab(dev, B);
    C.online = true;
    await C.api.flushOutbox();
    ok(serverDescs() === 'Tab A offline coffee, Tab B offline snack', 'back online, the server gets both rows', serverDescs());
    ok(!C.state.outbox.length, '...and nothing is left waiting', opDescs(C.state.outbox));
  });

  await section('QA-M1: a tab sees another tab\'s waiting change at once', async () => {
    resetServer();
    const dev = makeDevice();
    const A = makeTab(dev, 'A'), B = makeTab(dev, 'B');
    A.online = B.online = false;
    addRow(A, 'rA', 'Tab A coffee', 7);
    dev.deliver();
    ok(opDescs(B.state.outbox) === 'Tab A coffee' && descs(B.state.transactions) === 'Tab A coffee', 'B holds A\'s waiting change and shows its row, before B saves anything',
       `outbox ${opDescs(B.state.outbox)}; rows ${descs(B.state.transactions)}`);
    ok(B.renders >= 1, '...and draws the page again');
  });

  await section('QA-M1: a change sent by one tab is dropped by the other, not sent again or written back', async () => {
    resetServer();
    const dev = makeDevice();
    const A = makeTab(dev, 'A'), B = makeTab(dev, 'B');
    A.online = B.online = false;
    addRow(A, 'rA', 'Tab A coffee', 7); dev.deliver();
    addRow(B, 'rB', 'Tab B snack', 3);                   // B's event to A not delivered yet
    A.online = true;
    await A.api.flushOutbox();                           // A sends its row, and B's, which its first save took in
    ok(serverDescs() === 'Tab A coffee, Tab B snack', '(set-up) A sends its own row, and B\'s that it took in from the device copy', serverDescs());
    // B saves again before it hears that A sent it (a slow tab).
    editRow(B, 'rB', { notes: 'x' }, { notes: 'x' });
    let saved = dev.saved();
    ok(!(saved.outbox || []).some(o => o.rowId === 'rA'), 'B\'s save doesn\'t put A\'s sent change back on the device', opDescs(saved.outbox));
    ok((saved.outbox || []).some(o => o.rowId === 'rB'), '...and keeps B\'s own', opDescs(saved.outbox));
    dev.deliver();
    ok(!B.state.outbox.some(o => o.rowId === 'rA'), 'B drops A\'s sent change from its own list', opDescs(B.state.outbox));
    ok(A.state.outbox.some(o => o.rowId === 'rB' && o.payload.notes === 'x'), 'A now holds B\'s new change (the edit)', JSON.stringify(A.state.outbox.map(o => o.payload)));
    server.calls.length = 0;
    B.online = true;
    await B.api.flushOutbox();
    ok(!server.calls.some(c => c.op === 'upsert' && [].concat(c.row).some(r => r.id === 'rA')), 'B never sends A\'s row a second time', JSON.stringify(server.calls.map(c => c.op + ' ' + JSON.stringify(c.row).slice(0, 60))));
    dev.deliver();
    ok(!A.state.outbox.length && !B.state.outbox.length && !(dev.saved().outbox || []).length, 'once B has sent its change, no tab and no device copy holds anything', `${opDescs(A.state.outbox)} | ${opDescs(B.state.outbox)}`);
    ok(serverDescs() === 'Tab A coffee, Tab B snack' && server.rows.get('rB').notes === 'x', 'the server has both rows, with B\'s edit', serverDescs());
  });

  await section('QA-M1: an older version\'s tab writes the device copy without this tab\'s change', async () => {
    const dev = makeDevice();
    const B = makeTab(dev, 'B');
    B.online = false;
    addRow(B, 'rB', 'Tab B snack', 3);
    // An old tab (no opsDone, no merge) saves its own copy over the device's.
    const old = { transactions: [row('rOld', 'Old tab lunch', 9)], outbox: [{ opId: 'old-op-1', table: 'transactions', kind: 'upsert', rowId: 'rOld',
      payload: asDb(row('rOld', 'Old tab lunch', 9), 'u1'), userId: 'u1', notBefore: 0, tries: 0 }], outboxRejected: [], bookUser: 'u1' };
    dev.storageFor(null).setItem(LS, JSON.stringify(old));
    dev.deliver();
    const saved = dev.saved();
    ok(opDescs(saved.outbox) === 'Old tab lunch, Tab B snack' && descs(saved.transactions) === 'Old tab lunch, Tab B snack',
       'B writes its change back at once, and keeps the old tab\'s too', `${opDescs(saved.outbox)} | ${descs(saved.transactions)}`);
    ok(opDescs(B.state.outbox) === 'Old tab lunch, Tab B snack', '...and still holds both', opDescs(B.state.outbox));
  });

  await section('QA-M1: a change folded into one another tab holds is not lost when that tab sends the old one', async () => {
    resetServer();
    const dev = makeDevice();
    const A = makeTab(dev, 'A'), B = makeTab(dev, 'B');
    A.online = B.online = false;
    addRow(A, 'rA', 'Lunch', 10); dev.deliver();
    editRow(B, 'rA', { amount: 12 }, { amount: 12 });      // folds into the waiting insert B took from A
    A.online = true;
    await A.api.flushOutbox();                            // A had not heard: it sends Lunch 10
    dev.deliver();
    B.online = true;
    await B.api.flushOutbox();
    dev.deliver();
    await A.api.flushOutbox();
    ok(server.rows.get('rA') && server.rows.get('rA').amount === 12, 'the server ends with B\'s S$12, not A\'s older S$10', JSON.stringify(server.rows.get('rA')));
    ok(!A.state.outbox.length && !B.state.outbox.length, '...and nothing is left waiting', `${opDescs(A.state.outbox)} | ${opDescs(B.state.outbox)}`);
  });

  await section('QA-M1: Delete, then Undo, in one tab: the other tab puts the row back', async () => {
    const dev = makeDevice();
    const A = makeTab(dev, 'A'), B = makeTab(dev, 'B');
    A.online = B.online = false;
    const r = addRow(A, 'rA', 'Lunch', 10); dev.deliver();
    // removeTransactionsWithUndo: off the list, a delete queued for after the undo window.
    A.state.transactions = A.state.transactions.filter(x => x !== r);
    const op = A.api.enqueueWrite('transactions', 'delete', 'rA', null, Date.now() + 6000);
    dev.deliver();
    ok(!B.state.transactions.some(x => x.id === 'rA'), '(set-up) B hides the row deleted in A');
    // Undo: the delete taken back, the row back.
    A.state.outbox = A.state.outbox.filter(o => o !== op);
    A.state.transactions.push(r);
    A.api.saveState();
    dev.deliver();
    ok(B.state.transactions.some(x => x.id === 'rA') && !B.state.outbox.some(o => o.kind === 'delete'), 'after Undo in A, B shows the row again and holds no delete',
       `${descs(B.state.transactions)} | ${opDescs(B.state.outbox)}`);
  });

  await section('QA-M1: another person\'s book in the other tab', async () => {
    const dev = makeDevice();
    const A = makeTab(dev, 'A', { userId: 'u2' }), B = makeTab(dev, 'B');
    A.online = B.online = false;
    addRow(A, 'rA', 'Their coffee', 4); dev.deliver();
    ok(B.state.outbox.some(o => o.rowId === 'rA' && o.userId === 'u2'), 'B keeps their waiting change, still marked as theirs (it is sent only when they sign in)');
    ok(!B.state.transactions.some(x => x.id === 'rA'), '...but never shows their row in this book');
  });

  await section('QA-M1: refused changes, the finished list\'s size, and a tab with nothing new', async () => {
    const dev = makeDevice();
    const A = makeTab(dev, 'A'), B = makeTab(dev, 'B');
    A.state.outboxRejected.push({ opId: 'rej-1', table: 'transactions', kind: 'upsert', rowId: 'rX', payload: { id: 'rX' }, userId: 'u1', tries: 1, lastError: 'refused' });
    A.api.saveState(); dev.deliver();
    ok(B.state.outboxRejected.some(o => o.opId === 'rej-1') && !B.state.outbox.some(o => o.opId === 'rej-1'), 'a refused change in A waits in B\'s Sync problems too, not in its queue');
    for (let i = 0; i < 1200; i++) { A.state.outbox.push({ opId: 'bulk-' + i, table: 'transactions', kind: 'upsert', rowId: 'b' + i, payload: { id: 'b' + i }, userId: 'u1' }); }
    A.api.saveState();
    A.state.outbox = [];
    A.api.saveState();
    const done = dev.saved().opsDone || [];
    ok(done.length === 1000 && done[done.length - 1] === 'bulk-1199', 'the device remembers the newest 1,000 finished changes', `${done.length}, last ${done[done.length - 1]}`);
    let parses = 0;
    const real = JSON.parse;
    JSON.parse = function (...a) { parses++; return real.apply(this, a); };
    try { A.api.saveState(); A.api.saveState(); } finally { JSON.parse = real; }
    ok(parses === 0, 'a save with nothing new from another tab doesn\'t read the copy again', `${parses} parses`);
  });

  // ── Release 1 review fixes (R1-S1, S2, S3, M1) ─────────────────────────────
  await section('R1-S1: 200 saves in one tab (an import) are taken once by the other, which draws once and writes nothing back', async () => {
    resetServer();
    const dev = makeDevice();
    const A = openTab(dev, 'A'), B = openTab(dev, 'B');
    A.online = B.online = false;
    let parses = 0, parsesDuringEvents = -1, events = 0;
    const real = JSON.parse;
    JSON.parse = function (...a) { parses++; return real.apply(this, a); };
    // Each save's event reaches B as A goes on (as in a browser); B's timer
    // only fires once A is done.
    try {
      for (let i = 0; i < 200; i++) { addRow(A, 'imp' + i, 'Import ' + i, 1); events += dev.events(); }
      parsesDuringEvents = parses; dev.deliver();
    } finally { JSON.parse = real; }
    ok(events === 200 && parsesDuringEvents === 0, 'B hears A\'s 200 saves and reads nothing while they come', `${events} events, ${parsesDuringEvents} reads`);
    ok(parses === 1, '...then reads the device copy once, the newest', `${parses} reads`);
    ok(B.state.outbox.length === 200 && B.state.transactions.length === 200, '...and holds all 200 waiting changes and rows', `${B.state.outbox.length} changes, ${B.state.transactions.length} rows`);
    ok(B.renders === 1, 'B draws once, not once per save', `${B.renders} draws`);
    ok(B.writes === 0, 'B writes nothing back (its draw doesn\'t save), so A is sent nothing to answer', `${B.writes} writes by B`);
    ok(RENDER_SAVES_UNLESS_ASKED && /renderAll\(\{ save: false \}\)/.test(found.redrawForDevice || ''), 'on the page: renderAll saves unless asked only to draw, and another tab\'s copy is drawn that way');
  });

  await section('R1-S1: a hidden tab takes another tab\'s changes, and draws them when it shows again', async () => {
    const dev = makeDevice();
    const A = openTab(dev, 'A'), B = openTab(dev, 'B');
    A.online = B.online = false; B.hidden = true;
    addRow(A, 'rA', 'Tab A coffee', 7); dev.deliver();
    ok(opDescs(B.state.outbox) === 'Tab A coffee' && B.renders === 0, 'hidden, B holds A\'s waiting change (so its saves keep it) but draws nothing', `${opDescs(B.state.outbox)}; ${B.renders} draws`);
    B.show();
    ok(B.renders === 1, '...and draws once as it shows again', `${B.renders} draws`);
    B.hidden = true; B.show();
    ok(B.renders === 1, '...once only: nothing new, no draw', `${B.renders} draws`);
  });

  await section('R1-S1: another tab\'s change taken in by a save here is drawn too', async () => {
    const dev = makeDevice();
    const A = openTab(dev, 'A'), B = openTab(dev, 'B');
    A.online = B.online = false;
    addRow(A, 'rA', 'Tab A coffee', 7);
    B.api.saveState();                             // B saves (for its own reason) before it hears A
    ok(opDescs(B.state.outbox) === 'Tab A coffee' && B.renders === 0, '(set-up) B\'s save took A\'s change in, and drew nothing yet');
    dev.deliver();
    ok(B.renders === 1, 'B then draws it, once (the event that follows has nothing new, but the draw is still owed)', `${B.renders} draws`);
  });

  await section('R1-S1: changes another tab made and sent between two looks here are read from the server, once', async () => {
    // Asleep: B hears nothing while A adds two rows and sends them; B wakes (the page sends first).
    resetServer();
    let dev = makeDevice();
    let A = openTab(dev, 'A'), B = openTab(dev, 'B');
    B.frozen = true;
    addRow(A, 'z1', 'While asleep 1', 1); addRow(A, 'z2', 'While asleep 2', 2);
    await A.api.flushOutbox();
    B.frozen = false; B.show(); await B.api.flushOutbox(); dev.deliver();
    ok(B.serverReads.join() === 'forced', 'B wakes: the device copy lists A\'s finished changes but not their rows, so B reads the server, once', JSON.stringify(B.serverReads));
    // A burst sent before B's timer fires (a fast import).
    resetServer();
    dev = makeDevice(); A = openTab(dev, 'A'); B = openTab(dev, 'B');
    for (let i = 0; i < 3; i++) addRow(A, 'q' + i, 'Quick ' + i, 1);
    dev.events();
    await A.api.flushOutbox(); dev.events();
    ok(!B.serverReads.length, '(set-up) B has heard A\'s saves but not looked yet');
    dev.deliver();
    ok(B.serverReads.join() === 'forced', 'a burst A sent before B looked: B reads the server once', JSON.stringify(B.serverReads));
    addRow(A, 'q9', 'Seen waiting', 1); dev.deliver();
    await A.api.flushOutbox(); dev.deliver();
    ok(B.serverReads.length === 1 && B.state.transactions.some(r => r.id === 'q9'), '...a change B saw waiting needs no read: B took its row then', JSON.stringify(B.serverReads));
    // Hidden: the read waits until B shows.
    B.hidden = true;
    addRow(A, 'h1', 'While hidden', 1); dev.events();
    await A.api.flushOutbox(); dev.deliver();
    ok(B.serverReads.length === 1, 'hidden, B reads nothing yet', JSON.stringify(B.serverReads));
    B.show();
    ok(B.serverReads.join() === 'forced,forced', '...and reads once as it shows', JSON.stringify(B.serverReads));
  });

  await section('R1: a window open when another tab saves: the redraw waits, and comes when it closes (Cancel)', async () => {
    const dev = makeDevice();
    const A = openTab(dev, 'A'), B = openTab(dev, 'B');
    A.online = B.online = false; B.modalOpen = true;
    addRow(A, 'rA', 'Tab A coffee', 7); dev.deliver();
    ok(opDescs(B.state.outbox) === 'Tab A coffee' && B.renders === 0, 'with a window open, B takes A\'s change but draws nothing under it', `${opDescs(B.state.outbox)}; ${B.renders} draws`);
    B.closeModal();
    ok(B.renders === 1, 'Cancel: B draws A\'s change as the window closes', `${B.renders} draws`);
    B.modalOpen = true; B.closeModal();
    ok(B.renders === 1, '...and a window closed with nothing new draws nothing', `${B.renders} draws`);
  });

  await section('R1-S2: a tab that heard nothing for a while never sends what another tab finished', async () => {
    // The reviewer's probe p1: B asleep (its events lost) while A sends, then deletes, a row.
    resetServer();
    let dev = makeDevice();
    let A = openTab(dev, 'A'), B = openTab(dev, 'B');
    A.online = B.online = false;
    addRow(A, 'rA', 'Coffee', 7); dev.deliver();
    ok(B.state.outbox.some(o => o.rowId === 'rA'), '(set-up) B holds A\'s waiting row');
    B.frozen = true;
    A.online = true; await A.api.flushOutbox();
    A.state.transactions = A.state.transactions.filter(r => r.id !== 'rA');
    A.api.enqueueWrite('transactions', 'delete', 'rA'); await A.api.flushOutbox();
    ok(!server.rows.has('rA'), '(set-up) A sent the row, then deleted it, while B slept');
    dev.deliver();
    B.frozen = false; B.online = true; server.calls.length = 0;
    await B.api.flushOutbox();                     // B wakes: a send comes before any save
    ok(!server.rows.has('rA') && !server.calls.length, 'B, awake, sends nothing: the deleted row doesn\'t come back', JSON.stringify(server.calls.map(c => c.op + ' ' + c.id)));
    ok(!B.state.outbox.length && !B.state.transactions.some(r => r.id === 'rA'), '...and B drops the change and the row', `${opDescs(B.state.outbox)} | ${descs(B.state.transactions)}`);
    // An old amount: A sends S$12, then S$15, while B sleeps holding S$12.
    resetServer();
    server.rows.set('r1', row('r1', 'Lunch', 10));
    dev = makeDevice(); A = openTab(dev, 'A'); B = openTab(dev, 'B');
    [A, B].forEach(t => t.state.transactions.push(row('r1', 'Lunch', 10)));
    A.online = B.online = false;
    editRow(A, 'r1', { amount: 12 }, { amount: 12 }); dev.deliver();
    B.frozen = true;
    A.online = true; await A.api.flushOutbox();
    editRow(A, 'r1', { amount: 15 }, { amount: 15 }); await A.api.flushOutbox();
    B.frozen = false; B.online = true;
    await B.api.flushOutbox();
    ok(server.rows.get('r1').amount === 15, 'B, awake, doesn\'t put back S$12 over A\'s later S$15', JSON.stringify(server.rows.get('r1')));
    ok(B.state.transactions.find(r => r.id === 'r1').amount === 15, '...and B shows S$15', JSON.stringify(B.state.transactions));
  });

  await section('R1-S3: a tab opened while another is sending a change never sends it again later', async () => {
    // The reviewer's probe p5.
    resetServer();
    server.rows.set('r1', row('r1', 'Lunch', 10));
    const dev = makeDevice();
    const A = openTab(dev, 'A');
    A.state.transactions.push(row('r1', 'Lunch', 10));
    server.hold = true;
    editRow(A, 'r1', { amount: 12 }, { amount: 12 });
    const f1 = A.api.flushOutbox(); await tick(); await tick();
    A.api.saveState();                             // any other save in A while the change is out
    ok((dev.saved().outbox || []).some(o => o.sending), '(set-up) the device copy has the change marked "being sent"');
    const C = openTab(dev, 'C');
    ok(C.state.outbox.length === 1 && !C.state.outbox[0].sending, 'C, opened now, holds it unmarked (C isn\'t sending it)', JSON.stringify(C.state.outbox.map(o => o.sending)));
    server.held.splice(0).forEach(h => h.go()); await f1; server.hold = false; dev.deliver();
    ok(!C.state.outbox.length, 'C drops it once A has sent it', opDescs(C.state.outbox));
    editRow(A, 'r1', { amount: 15 }, { amount: 15 }); await A.api.flushOutbox(); dev.deliver();
    await C.api.flushOutbox();
    ok(server.rows.get('r1').amount === 15, 'the server keeps A\'s later S$15: C never sends S$12 again', JSON.stringify(server.rows.get('r1')));
  });

  const pairRows = () => {
    const out = { id: 'aaaaaaaa-0000-4000-8000-000000000001', type: 'expense', amount: 1000, description: 'To Maybank', category: 'Transfer', account: 'DBS', date: '2026-12-10',
                  notes: '', currency: 'SGD', transferGroup: 'tg_1', transferPeer: 'Maybank' };
    const inc = Object.assign({}, out, { id: 'aaaaaaaa-0000-4000-8000-000000000002', type: 'income', amount: 3182.7, account: 'Maybank', currency: 'MYR', transferPeer: 'DBS' });
    return [out, inc];
  };
  const asSrv = r => ({ id: r.id, type: r.type, amount: r.amount, account: r.account, currency: r.currency, description: r.description, transfer_group: r.transferGroup });
  const legsOnServer = ids => ids.map(id => { const r = server.rows.get(id); return `${r.account} ${r.currency} ${r.amount}`; }).join(' / ');
  const EXCHANGE = { amt: 900, recvAmt: 2864.43, desc: 'To Maybank', cat: 'Transfer', from: 'DBS', to: 'Maybank', fromCur: 'SGD', toCur: 'MYR', date: '2026-12-10', notes: '' };
  async function refusedPair() {
    resetServer();
    const [out, inc] = pairRows();
    [out, inc].forEach(r => server.rows.set(r.id, asSrv(r)));
    const dev = makeDevice();
    const A = openTab(dev, 'A');
    A.state.transactions.push(Object.assign({}, out), Object.assign({}, inc));
    A.api.noteEditBase(A.state.transactions);
    server.refuse = c => c.op === 'update' && c.id === out.id;     // the leaving leg, for good (a check constraint)
    await A.api.updateTransferPair(out.id, EXCHANGE);
    await settle(A);
    return { A, out, inc };
  }

  await section('R1-M1: a transfer edit the server refuses on one leg keeps the pair together', async () => {
    const { A, out, inc } = await refusedPair();
    ok(legsOnServer([out.id, inc.id]) === 'DBS SGD 1000 / Maybank MYR 3182.7', 'the server keeps both legs as they were: S$1,000 out, RM3,182.70 in (not the new RM2,864.43 alone)', legsOnServer([out.id, inc.id]));
    const rej = A.state.outboxRejected;
    ok(rej.length === 2 && !A.state.outbox.length, 'Sync problems holds both legs\' changes, and nothing else waits', `${rej.length} refused, ${A.state.outbox.length} waiting`);
    ok(rej.every(o => o.payload.transfer_group === 'tg_1'), '...each naming its pair (transfer_group)', JSON.stringify(rej.map(o => o.payload)));
    ok(rej.length && A.api.rejectedUnit(rej[0].opId).length === 2, 'Discard and Try again act on both', rej.length ? A.api.rejectedUnit(rej[0].opId).length : 0);
    server.refuse = null;
    A.api.retryRejected(rej[0].opId);
    await settle(A);
    ok(legsOnServer([out.id, inc.id]) === 'DBS SGD 900 / Maybank MYR 2864.43' && !A.state.outboxRejected.length, 'Try again, now accepted: both legs land, S$900 out and RM2,864.43 in', legsOnServer([out.id, inc.id]));
  });

  await section('R1-M1: Discard on a refused transfer edit drops both legs\' changes and reads the server again', async () => {
    const { A, out, inc } = await refusedPair();
    const rej = A.state.outboxRejected;
    ok(rej.length === 2, '(set-up) both legs refused', rej.length);
    await A.api.discardRejected(rej[0].opId);
    ok(!A.state.outboxRejected.length && !A.state.outbox.length && A.syncs === 1, 'Discard clears both, and the server\'s copy is read back', `${A.state.outboxRejected.length} refused left, ${A.syncs || 0} reads`);
    ok(legsOnServer([out.id, inc.id]) === 'DBS SGD 1000 / Maybank MYR 3182.7', '...the server still has the pair as it was', legsOnServer([out.id, inc.id]));
  });

  await section('R1-M1: a transfer edit still sends only what changed', async () => {
    resetServer();
    const [out, inc] = pairRows();
    [out, inc].forEach(r => server.rows.set(r.id, asSrv(r)));
    const dev = makeDevice();
    const A = openTab(dev, 'A');
    A.state.transactions.push(Object.assign({}, out), Object.assign({}, inc));
    A.api.noteEditBase(A.state.transactions);
    await A.api.updateTransferPair(out.id, Object.assign({}, EXCHANGE, { amt: 1000, recvAmt: 3182.7 }));
    await settle(A);
    ok(!server.calls.length, 'nothing changed in the form: nothing is sent', JSON.stringify(server.calls));
    A.api.noteEditBase(A.state.transactions);
    await A.api.updateTransferPair(out.id, Object.assign({}, EXCHANGE, { amt: 1000 }));
    await settle(A);
    const sent = server.calls.filter(c => c.op === 'update').map(c => `${c.id.slice(-1)} ${JSON.stringify(c.row)}`);
    ok(sent.join() === '2 {"amount":2864.43,"transfer_group":"tg_1"}', 'only the amount received changed: one update, for that leg, with its pair', sent.join(' | '));
  });

  await section('R1-M1: an asset and its funding leg are kept or refused together', async () => {
    resetServer();
    const asset = { id: 'bbbbbbbb-0000-4000-8000-000000000011', type: 'asset', amount: 2000, description: 'Buy ETF', category: 'Investment', account: 'Stocks', date: '2026-11-25',
                    notes: '', currency: 'SGD', transferGroup: 'ag_1', transferPeer: 'DBS' };
    const leg = Object.assign({}, asset, { id: 'bbbbbbbb-0000-4000-8000-000000000012', type: 'expense', account: 'DBS', transferPeer: 'Stocks' });
    [asset, leg].forEach(r => server.rows.set(r.id, asSrv(r)));
    const dev = makeDevice();
    const A = openTab(dev, 'A');
    A.state.transactions.push(Object.assign({}, asset), Object.assign({}, leg));
    A.api.noteEditBase(A.state.transactions);
    server.refuse = c => c.op === 'update' && c.id === asset.id;
    await A.api.updateAssetFunding(asset.id, { amt: 2500, desc: 'Buy ETF', cat: 'Investment', to: 'Stocks', currency: 'SGD', date: '2026-11-25', notes: '', fundFrom: 'DBS' });
    await settle(A);
    ok(legsOnServer([asset.id, leg.id]) === 'Stocks SGD 2000 / DBS SGD 2000', 'the asset\'s update refused: the funding leg stays at S$2,000 too', legsOnServer([asset.id, leg.id]));
    const rej = A.state.outboxRejected;
    ok(rej.length === 2 && rej.every(o => o.payload.transfer_group === 'ag_1') && A.api.rejectedUnit(rej[0].opId).length === 2,
       'both changes wait in Sync problems as one', JSON.stringify(rej.map(o => o.payload)));
  });

  // ── QA-M2 ──────────────────────────────────────────────────────────────────
  await section('QA-M2: an edit sends only what was changed', async () => {
    const names = ['noteEditBase', 'TXN_FIELD_COL', 'REPEAT_FIELDS', 'editedFields', 'editedCols'];
    const have = names.filter(n => extract(n));
    ok(have.length === names.length, 'the page notes each row as the form opens it, and compares at Save', `missing: ${names.filter(n => !extract(n)).join(', ')}`);
    if (have.length === names.length) {
      const api = new Function(`let _editBase = null;\n${names.map(extract).join('\n')}\n;return { ${names.join(', ')} };`)();
      const base = { id: 't1', type: 'expense', amount: 10, description: 'Lunch', category: 'Food & Drink', account: 'DBS', date: '2026-12-10', notes: undefined,
                     currency: 'SGD', isRecurring: false, recurringFrequency: undefined, nextRunDate: null };
      api.noteEditBase([base]);
      base.amount = 99;   // the row changing after the form opened doesn't move the note
      const after = { type: 'expense', amount: 10, description: 'Lunch with team', category: 'Food & Drink', account: 'DBS', date: '2026-12-10', notes: '',
                      currency: 'SGD', isRecurring: false, recurringFrequency: '', nextRunDate: '' };
      const f = api.editedFields({ id: 't1' }, after, Object.keys(after));
      ok(f.join() === 'description', 'renaming only: only the description has changed ("" and nothing, false and nothing, are the same)', f.join());
      const payload = { type: 'expense', amount: 10, description: 'Lunch with team', category: 'Food & Drink', account: 'DBS', date: '2026-12-10', notes: '', currency: 'SGD',
                        owed_by: null, settles: null };
      ok(JSON.stringify(api.editedCols(payload, f)) === '{"description":"Lunch with team"}', '...and only that column is sent', JSON.stringify(api.editedCols(payload, f)));
      const rep = api.editedFields({ id: 't1' }, Object.assign({}, after, { recurringFrequency: 'monthly', isRecurring: true }), ['isRecurring', 'recurringFrequency', 'nextRunDate', 'amount']);
      ok(rep.sort().join() === 'isRecurring,nextRunDate,recurringFrequency', 'a repeat\'s three fields go together', rep.join());
      ok(api.editedFields({ id: 'other' }, after, ['amount', 'notes']).join() === 'amount,notes', 'a row the form didn\'t open sends everything, as before');
      ok(api.TXN_FIELD_COL.owedBy === 'owed_by' && api.TXN_FIELD_COL.transferPeer === 'transfer_peer' && api.TXN_FIELD_COL.nextRunDate === 'next_run_date', 'each field maps to its column');
    }
  });

  // ── Planner-M4 ─────────────────────────────────────────────────────────────
  await section('Planner-M4: the service worker clears only PFMT\'s own old caches', async () => {
    const handlers = {}, deleted = [];
    const keys = ['pfmt-shell-v1', 'pfmt-shell-v2', 'planner-shell-v4', 'love-points-v1', 'workbox-precache-v2', 'my-business'];
    const ctx = {
      self: { addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting: () => Promise.resolve(), clients: { claim: () => Promise.resolve() },
              registration: { scope: 'https://example.test/Personal-Money-Tracker/' } },
      caches: { keys: async () => keys.slice(), delete: async k => { deleted.push(k); return true; }, open: async () => ({ addAll: async () => {}, put: async () => {} }), match: async () => null },
      location: { origin: 'https://example.test' }, fetch: async () => ({ ok: true }), URL, Promise, setTimeout
    };
    vm.runInNewContext(SW, ctx);
    let done = null;
    handlers.activate({ waitUntil: p => { done = p; } });
    await done;
    ok(deleted.join() === 'pfmt-shell-v1', 'activate deletes pfmt-shell-v1 only', deleted.join());
    ok(!deleted.some(k => !k.startsWith('pfmt-')), '...never the Planner\'s or any other app\'s cache on the shared address', deleted.join());
  });

  // ── A-N3 ───────────────────────────────────────────────────────────────────
  await section('A-N3: confirm messages are plain text', async () => {
    const conf = extract('showConfirm') || '';
    ok(/getElementById\('confirm-msg'\)\.textContent\s*=\s*msg/.test(conf), '(as before) the message goes in as text (textContent)');
    const del = extract('deleteTransaction') || '', note = extract('deletePlanNote') || '', bill = extract('deleteBill') || '';
    ok(!/Transfer \$\{esc\(/.test(del), 'deleting a transfer: account names go in as they are ("A&B", not "A&amp;B")', (del.match(/Transfer \$\{[^`]*/) || [''])[0]);
    ok(!/showConfirm\('Delete this note\?', esc\(/.test(note), 'deleting a note: its words go in as they are');
    ok(!/\$\{esc\(bill\.name\)\} — /.test(bill), 'deleting a bill: its name goes in as it is');
  });

  console.log(`\n${failed ? 'FAIL' : 'PASS'} — ${passed} checks passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.log('  FAIL  the checks ran to the end\n        ' + (e && e.stack)); console.log(`\nFAIL — ${passed} checks passed, ${failed + 1} failed`); process.exit(1); });
