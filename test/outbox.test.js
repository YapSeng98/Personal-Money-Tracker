#!/usr/bin/env node
/*
 * The outbox: every write stays on the device until the server has it.
 *
 * Run:  node test/outbox.test.js
 *
 * Before it, a write that failed (offline, a weak signal, an expired login)
 * showed a toast and was then overwritten by the server's copy on the next
 * reload, and a delete made inside the undo window came back after a refresh.
 * These tests hold the rules that replaced that:
 *   1. Writes queue, fold together per row, and go out in order, once.
 *   2. A dropped connection keeps the queue and its order; a refusal the
 *      server means (a constraint, a missing column) moves aside for the user.
 *   3. A reload keeps every row with a change still on its way, and keeps
 *      deleted rows gone.
 *   4. A flush asked for while one is running is honoured, and a flush with
 *      nothing to do never blocks the next one (both were real bugs).
 *   5. A change that lands while a load is reading the server stays (B-03),
 *      and the book is read in pages by id, so a row added or deleted between
 *      two pages never makes another row appear twice or go missing.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function extract(name) {
  const m = HTML.match(new RegExp(`\\n(?:async )?function ${name}\\s*\\(`));
  if (!m) throw new Error(`could not find ${name}() in index.html`);
  const start = m.index + 1;
  let depth = 0;
  for (let i = HTML.indexOf('{', start); i < HTML.length; i++) {
    if (HTML[i] === '{') depth++;
    else if (HTML[i] === '}' && --depth === 0) return HTML.slice(start, i + 1);
  }
  throw new Error(`unbalanced ${name}()`);
}

// A scriptable server: each write takes the next planned answer ('ok' when
// the plan runs out), and every call is recorded.
const server = { calls: [], plan: [] };
function fakeClient() {
  return {
    from(table) {
      const call = { table };
      const answer = () => {
        server.calls.push(call);
        const next = server.plan.shift() || 'ok';
        if (next === 'ok') return { data: null, error: null };
        if (next === 'offline') return { data: null, error: { message: 'Failed to fetch', code: '' } };
        return { data: null, error: next };   // a refusal object
      };
      const done = () => ({ then: (res, rej) => Promise.resolve(answer()).then(res, rej) });
      return {
        upsert(row) { call.kind = 'upsert'; call.row = row; call.rows = Array.isArray(row) ? row : [row]; return done(); },
        update(patch) { call.kind = 'update'; call.patch = patch; return { eq(_, id) { call.id = id; return done(); } }; },
        delete() { call.kind = 'delete'; return { eq(_, id) { call.id = id; return done(); } }; }
      };
    }
  };
}

const NAMES = ['outbox', 'rejectedWrites', 'isPermanentDbError', 'opGroup', 'enqueueWrite', 'flushOutbox', 'mergeWithOutbox', 'pendingRowIds'];
const state = { userId: 'me', outbox: [], outboxRejected: [] };
let n = 0;
const API = new Function('state', 'sb', `
  let _flushing = null, _flushAgain = false;
  const _loadSinks = new Set();
  const saveState = () => {};
  const takeNewDeviceCopy = () => false;   // one tab here: no other tab's copy to read first (release1.test.js has those)
  const renderSyncBadge = () => {};
  const noteRefusal = () => {};
  let __n = 0;
  const newId = () => 'op-' + (++__n);
  ${NAMES.map(extract).join('\n')}
  return { ${NAMES.join(', ')}, flushing: () => _flushing, loadSinks: _loadSinks };`)(state, fakeClient());

// fetchAllTxns() against a server that pages the way PostgREST does: rows in id
// order, after the id given to gt(), at most limit() of them. between(page,
// rows) runs after each page is read, to change the table mid-load.
function pagedFetch(rows, between, opts = {}) {
  let page = 0;
  const client = { from() {
    const f = { gt: null, lim: Infinity };
    const api = {
      select() { return api; }, eq() { return api; }, order() { return api; },
      gt(c, v) { if (!opts.ignoreFilters) f.gt = v; return api; },
      limit(k) { if (!opts.ignoreFilters) f.lim = k; return api; },
      range(a, b) { f.range = [a, b]; return api; },
      then(res, rej) {
        let out = rows.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        if (f.gt !== null) out = out.filter(r => r.id > f.gt);
        if (f.range) out = out.slice(f.range[0], f.range[1] + 1);
        out = out.slice(0, f.lim).map(r => Object.assign({}, r));
        page++;
        if (between) between(page, rows);
        return Promise.resolve({ data: out, error: null }).then(res, rej);
      }
    };
    return api;
  } };
  return new Function('sb', 'TXN_PAGE_SIZE', extract('fetchAllTxns') + '; return fetchAllTxns;')(client, 1000)('me');
}

let failed = 0, passed = 0;
function ok(cond, label, detail) {
  if (cond) { passed++; return; }
  failed++;
  console.log(`  FAIL  ${label}${detail ? '\n        ' + detail : ''}`);
}
function group(name) { console.log('\n' + name); }
const reset = () => { state.outbox = []; state.outboxRejected = []; state.userId = 'me'; server.calls.length = 0; server.plan.length = 0; };
const kinds = () => state.outbox.map(o => o.kind + ':' + o.rowId).join(' ');

(async () => {
  group('Which refusals are permanent');
  ok(API.isPermanentDbError({ code: '23514' }), 'a check constraint is permanent');
  ok(API.isPermanentDbError({ code: '42703' }) && API.isPermanentDbError({ code: 'PGRST204' }), 'a missing column is permanent');
  ok(API.isPermanentDbError({ code: '42501' }), 'a row-level-security refusal is permanent');
  ok(!API.isPermanentDbError({ code: 'PGRST301' }), 'an expired login is retried');
  ok(!API.isPermanentDbError({ message: 'Failed to fetch', code: '' }), 'a dropped connection is retried');
  ok(!API.isPermanentDbError(new TypeError('Load failed')), 'a thrown network error is retried');

  group('Queueing folds writes together per row');
  reset();
  API.enqueueWrite('transactions', 'upsert', 'r1', { id: 'r1', amount: 1, description: 'Lunch' });
  API.enqueueWrite('transactions', 'update', 'r1', { amount: 2 });
  ok(state.outbox.length === 1 && state.outbox[0].kind === 'upsert' && state.outbox[0].payload.amount === 2 && state.outbox[0].payload.description === 'Lunch',
     'an edit to a row not yet sent folds into its insert', JSON.stringify(state.outbox));
  API.enqueueWrite('transactions', 'update', 'r2', { amount: 5 });
  API.enqueueWrite('transactions', 'update', 'r2', { notes: 'x' });
  ok(state.outbox.length === 2 && state.outbox[1].payload.amount === 5 && state.outbox[1].payload.notes === 'x', 'two edits to one row become one');
  API.enqueueWrite('transactions', 'delete', 'r1');
  ok(kinds() === 'update:r2 delete:r1', 'a delete replaces what was queued for its row', kinds());
  API.enqueueWrite('transactions', 'update', 'r3', { amount: 1 });
  API.enqueueWrite('transactions', 'delete', 'r3', null, Date.now() + 6000);
  ok(kinds() === 'update:r2 delete:r1 update:r3 delete:r3', 'a delete still inside its undo window leaves earlier writes alone', kinds());
  API.enqueueWrite('budgets', 'update', 'r2', { amount: 9 });
  ok(state.outbox.length === 5, 'the same id in another table is a different row');

  group('Flushing: in order, once, and only what is due');
  reset();
  API.enqueueWrite('transactions', 'upsert', 'a', { id: 'a' });
  API.enqueueWrite('transactions', 'update', 'b', { amount: 1 });
  API.enqueueWrite('transactions', 'delete', 'c', null, Date.now() + 60000);
  await API.flushOutbox();
  ok(server.calls.map(c => c.kind + ':' + (c.id || c.row.id)).join() === 'upsert:a,update:b', 'due writes go out in order', JSON.stringify(server.calls));
  ok(kinds() === 'delete:c', 'a delete inside its undo window waits', kinds());
  state.outbox[0].notBefore = 0;
  await API.flushOutbox();
  ok(server.calls.length === 3 && state.outbox.length === 0, 'and goes once the window has passed');

  group('A dropped connection keeps the queue and its order');
  reset();
  API.enqueueWrite('transactions', 'upsert', 'a', { id: 'a' });
  API.enqueueWrite('transactions', 'upsert', 'b', { id: 'b' });
  server.plan.push('offline');
  await API.flushOutbox();
  ok(server.calls.length === 1 && kinds() === 'upsert:a upsert:b' && state.outbox[0].tries === 1, 'it stops at the first failure and keeps everything', kinds());
  await API.flushOutbox();
  ok(server.calls.length === 2 && server.calls[1].rows.map(r => r.id).join() === 'a,b' && state.outbox.length === 0, 'the next attempt sends both, in order');

  group('A refusal moves aside; the rest carries on');
  reset();
  API.enqueueWrite('transactions', 'upsert', 'bad', { id: 'bad', currency: 'XYZ' });
  API.enqueueWrite('transactions', 'upsert', 'good', { id: 'good' });
  server.plan.push({ code: '23514', message: 'violates check constraint' }, { code: '23514', message: 'violates check constraint' });
  await API.flushOutbox();
  ok(state.outboxRejected.length === 1 && state.outboxRejected[0].rowId === 'bad' && /check constraint/.test(state.outboxRejected[0].lastError),
     'the refused write is kept, with the reason', JSON.stringify(state.outboxRejected));
  ok(state.outbox.length === 0 && server.calls.length === 3, 'a batch refused for one row is resent row by row, so the good row still goes', server.calls.length);

  group('Batching: runs of inserts go in one request');
  reset();
  for (let i = 0; i < 250; i++) API.enqueueWrite('transactions', 'upsert', 'imp' + i, { id: 'imp' + i });
  await API.flushOutbox();
  ok(server.calls.length === 3 && server.calls.map(c => c.rows.length).join() === '100,100,50' && state.outbox.length === 0,
     '250 new rows go in three requests of at most 100', server.calls.map(c => c.rows.length).join());
  ok(server.calls.flatMap(c => c.rows.map(r => r.id)).join() === Array.from({ length: 250 }, (_, i) => 'imp' + i).join(), 'in their original order, each once');
  reset();
  API.enqueueWrite('transactions', 'upsert', 'p', { id: 'p' });
  API.enqueueWrite('transactions', 'update', 'q', { amount: 1 });
  API.enqueueWrite('transactions', 'upsert', 'r', { id: 'r' });
  API.enqueueWrite('budgets', 'upsert', 's', { id: 's' });
  await API.flushOutbox();
  ok(server.calls.map(c => c.kind + ':' + c.table).join() === 'upsert:transactions,update:transactions,upsert:transactions,upsert:budgets',
     'a batch never jumps another write or mixes tables', server.calls.map(c => c.kind + ':' + c.table).join());

  group('A transfer\'s legs are kept or refused together (Batch M, the 013 row limit)');
  const LIMIT = { code: '23514', message: 'PFMT_LIMIT transactions 50000' };
  const leg = (id, g) => API.enqueueWrite('transactions', 'upsert', id, { id, transfer_group: g });
  reset();
  leg('x1', null); leg('L1', 'tg_1'); leg('L2', 'tg_1');
  server.plan.push(LIMIT);                 // the batch of three is refused
  server.plan.push('ok');                  // x1 alone lands
  server.plan.push(LIMIT);                 // the pair, as one request, is refused
  await API.flushOutbox();
  ok(server.calls.map(c => c.rows.map(r => r.id).join('+')).join(' | ') === 'x1+L1+L2 | x1 | L1+L2',
     'the row-by-row retry sends the two legs as one request, never one alone', server.calls.map(c => c.rows.map(r => r.id).join('+')).join(' | '));
  ok(state.outboxRejected.map(o => o.rowId).join() === 'L1,L2' && state.outboxRejected.every(o => /PFMT_LIMIT/.test(o.lastError)) && !state.outbox.length,
     'refused, both legs wait in Sync problems with the reason; neither reached the server', JSON.stringify(state.outboxRejected.map(o => o.rowId)));
  reset();
  for (let i = 0; i < 99; i++) leg('imp' + i, null);
  leg('T1', 'tg_2'); leg('T2', 'tg_2'); leg('after', null);
  await API.flushOutbox();
  ok(server.calls.map(c => c.rows.length).join() === '99,3' && server.calls[1].rows.map(r => r.id).join() === 'T1,T2,after',
     'a pair the 100-row cut would split waits and goes whole in the next request', server.calls.map(c => c.rows.length).join());
  reset();
  // An asset row linked to a new funding leg: the leg is queued first, the
  // link (an update) after. A refused leg takes the link with it.
  leg('F1', 'ag_9');
  API.enqueueWrite('transactions', 'update', 'A1', { amount: 5, transfer_group: 'ag_9' });
  API.enqueueWrite('transactions', 'update', 'other', { amount: 1 });
  server.plan.push(LIMIT, 'ok');
  await API.flushOutbox();
  ok(state.outboxRejected.map(o => o.kind + ':' + o.rowId).join() === 'upsert:F1,update:A1' && server.calls.map(c => c.kind + ':' + (c.id || c.row.id)).join() === 'upsert:F1,update:other',
     "a refused funding leg takes the asset's link to it along; other changes still go", server.calls.map(c => c.kind + ':' + (c.id || c.row.id)).join());
  reset();
  leg('ok1', 'tg_3'); leg('ok2', 'tg_3');
  await API.flushOutbox();
  ok(server.calls.length === 1 && server.calls[0].rows.length === 2 && !state.outbox.length, 'under the limit a pair still goes in one request, as before');

  group('Another account\'s writes stay put');
  reset();
  API.enqueueWrite('transactions', 'upsert', 'mine', { id: 'mine' });
  state.userId = 'someone-else';
  API.enqueueWrite('transactions', 'upsert', 'theirs', { id: 'theirs' });
  state.userId = 'me';
  await API.flushOutbox();
  ok(server.calls.length === 1 && state.outbox.length === 1 && state.outbox[0].rowId === 'theirs', 'only the signed-in account\'s writes are sent');
  state.userId = null;
  await API.flushOutbox();
  ok(server.calls.length === 1, 'nothing is sent while signed out');

  group('Concurrency');
  reset();
  API.enqueueWrite('transactions', 'upsert', 'x', { id: 'x' });
  const p1 = API.flushOutbox(), p2 = API.flushOutbox();
  await Promise.all([p1, p2]);
  ok(server.calls.length === 1, 'two flushes at once send a write once');
  reset();
  await API.flushOutbox();                       // nothing to do
  API.enqueueWrite('transactions', 'upsert', 'y', { id: 'y' });
  await API.flushOutbox();
  ok(server.calls.length === 1 && state.outbox.length === 0, 'a flush with nothing to do never blocks the next one (regression)');
  reset();
  API.enqueueWrite('transactions', 'upsert', 'z', { id: 'z' });
  server.plan.push('offline');
  const running = API.flushOutbox();             // will fail
  const again = API.flushOutbox();               // asked while it runs: back online
  await running; await again;
  ok(server.calls.length === 2 && state.outbox.length === 0, 'a flush asked for mid-run runs again once that run ends (regression)', `${server.calls.length} calls`);
  const lastAmount = id => { const c = server.calls.filter(x => (x.id || (x.row && x.row.id)) === id).pop(); return c && (c.patch || c.row).amount; };
  reset();
  API.enqueueWrite('transactions', 'upsert', 'w', { id: 'w', amount: 1 });
  const early = API.flushOutbox();
  API.enqueueWrite('transactions', 'update', 'w', { amount: 2 });   // edited before the insert went out
  await early; await API.flushOutbox();
  ok(lastAmount('w') === 2 && state.outbox.length === 0, 'an edit made before its insert goes out is folded in, not lost', JSON.stringify(server.calls));
  reset();
  API.enqueueWrite('transactions', 'upsert', 'v', { id: 'v', amount: 1 });
  const flying = API.flushOutbox();
  for (let spin = 0; spin < 1000 && !(state.outbox[0] && state.outbox[0].sending); spin++) await Promise.resolve();
  API.enqueueWrite('transactions', 'update', 'v', { amount: 3 });   // edited while the insert is in flight
  await flying; await API.flushOutbox();
  ok(server.calls.length === 2 && lastAmount('v') === 3 && state.outbox.length === 0, 'an edit made while its insert is in flight goes after it, not lost',
     JSON.stringify(server.calls));
  // Found by random use: a goal's figure written offline three times. The
  // first write was in flight and failed, so the second queued behind it; the
  // third then folded into the FIRST, and the second, older figure went out
  // last and stayed on the server.
  const lastField = (id, f) => { const c = server.calls.filter(x => x.id === id).pop(); return c && c.patch[f]; };
  reset();
  API.enqueueWrite('goals', 'update', 'g', { current: 1 });
  server.plan.push('offline');
  const doomed = API.flushOutbox();
  for (let spin = 0; spin < 1000 && !(state.outbox[0] && state.outbox[0].sending); spin++) await Promise.resolve();
  API.enqueueWrite('goals', 'update', 'g', { current: 2 });         // while the first is in flight
  await doomed;                                                      // it fails: both wait
  API.enqueueWrite('goals', 'update', 'g', { current: 3 });         // a third change, still offline
  await API.flushOutbox();
  ok(lastField('g', 'current') === 3 && state.outbox.length === 0, 'after a failed send, a later change still lands last (regression)',
     JSON.stringify(server.calls.map(c => c.patch)));
  ok(server.calls.filter(c => c.id === 'g').length <= 3, '...without sending more than the changes made');

  group('A reload keeps what hasn\'t landed');
  reset();
  const serverRows = [{ id: 's1', amount: 1 }, { id: 's2', amount: 2 }, { id: 's3', amount: 3 }];
  ok(API.mergeWithOutbox('transactions', serverRows, []) === serverRows, 'with nothing queued, the server copy is used as is');
  API.enqueueWrite('transactions', 'upsert', 'new', { id: 'new' });
  API.enqueueWrite('transactions', 'update', 's2', { amount: 20 });
  API.enqueueWrite('transactions', 'delete', 's3', null, Date.now() + 6000);
  state.outboxRejected.push({ table: 'transactions', kind: 'update', rowId: 's1', userId: 'me' });
  const local = [{ id: 'new', amount: 7 }, { id: 's1', amount: 10 }, { id: 's2', amount: 20 }, { id: 's3', amount: 3 }];
  const merged = API.mergeWithOutbox('transactions', serverRows, local);
  const byId = Object.fromEntries(merged.map(r => [r.id, r.amount]));
  ok(byId.new === 7, 'a row the server has never seen is kept');
  ok(byId.s2 === 20, 'an edit still on its way wins over the server copy');
  ok(!('s3' in byId), 'a row queued for deletion stays gone, even inside the undo window');
  ok(byId.s1 === 10, 'a refused edit stays on screen until the user decides');
  state.userId = 'someone-else';
  ok(API.mergeWithOutbox('transactions', serverRows, local) === serverRows, 'another account\'s queue changes nothing');
  state.userId = 'me';
  ok(API.pendingRowIds('transactions').has('s2') && !API.pendingRowIds('transactions').has('s1'), 'pendingRowIds lists rows still on their way');

  group('B-03: a change that lands while a load is reading the server stays');
  reset();
  const sink = [];
  API.loadSinks.add(sink);                     // what snLoadAll does while it runs
  API.enqueueWrite('transactions', 'upsert', 'mid', { id: 'mid' });
  API.enqueueWrite('transactions', 'update', 's2', { amount: 22 });
  API.enqueueWrite('transactions', 'delete', 's1');
  await API.flushOutbox();
  API.loadSinks.delete(sink);
  ok(state.outbox.length === 0 && sink.length === 3, '(set-up) the three writes reached the server during the load, and the load has a record of them',
     `${state.outbox.length} queued, ${sink.length} recorded`);
  const readEarly = [{ id: 's1', amount: 1 }, { id: 's2', amount: 2 }, { id: 's3', amount: 3 }];   // read before they landed
  const deviceNow = [{ id: 'mid', amount: 5 }, { id: 's2', amount: 22 }, { id: 's3', amount: 3 }];
  const after = Object.fromEntries(API.mergeWithOutbox('transactions', readEarly, deviceNow, sink).map(r => [r.id, r.amount]));
  ok(after.mid === 5, 'a row saved during the load is still there after it', JSON.stringify(after));
  ok(after.s2 === 22, 'an edit saved during the load keeps its new figure', JSON.stringify(after));
  ok(!('s1' in after), 'a row deleted during the load stays gone', JSON.stringify(after));
  ok(after.s3 === 3 && Object.keys(after).length === 3, 'rows nobody touched come from the server, once each', JSON.stringify(after));
  ok(!API.mergeWithOutbox('transactions', readEarly, deviceNow).some(r => r.id === 'mid'), '(without the record the saved row would vanish: the bug B-03 fixes)');
  reset();
  API.enqueueWrite('transactions', 'upsert', 'later', { id: 'later' });
  await API.flushOutbox();
  ok(sink.length === 3 && API.loadSinks.size === 0, 'a write after the load has ended is not added to its record');
  ok(API.mergeWithOutbox('notes', readEarly, deviceNow, sink) === readEarly, 'a record for one table changes nothing in another');

  group('B-03: the book is read in pages by id');
  const uid = k => `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`;
  const day = k => `2026-${String(1 + (k * 7) % 12).padStart(2, '0')}-${String(1 + (k * 13) % 28).padStart(2, '0')}`;
  const book = () => Array.from({ length: 1500 }, (_, k) => ({ id: uid(k * 2 + 2), date: day(k), amount: k }));
  const tally = data => { const seen = new Map(); data.forEach(r => seen.set(r.id, (seen.get(r.id) || 0) + 1)); return seen; };
  const same = (a, b) => a.length === b.length && a.every((r, i) => r.id === b[i].id);
  const oldOrder = rows => rows.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  let rows = book();
  const plain = await pagedFetch(rows);
  ok(!plain.error && plain.data.length === 1500 && same(plain.data, oldOrder(rows)),
     'a 1,500-row book loads whole, newest first and a day\'s rows by id: the order the server used to send', plain.data && plain.data.length);

  rows = book();
  const firstIds = new Set(rows.map(r => r.id));
  // After page 1 (ids up to the 1,000th), one row is added before the cursor and one after it.
  const ins = await pagedFetch(rows, (page, live) => { if (page === 1) live.push({ id: uid(1), date: '2026-06-15', amount: 1 }, { id: uid(2999), date: '2026-06-15', amount: 2 }); });
  const ti = tally(ins.data);
  ok([...ti.values()].every(c => c === 1) && [...firstIds].every(id => ti.get(id) === 1),
     'with a row added between pages, no id is read twice and none of the book goes missing', `${[...ti.values()].filter(c => c > 1).length} repeated, ${[...firstIds].filter(id => !ti.has(id)).length} missing`);

  rows = book();
  const del = await pagedFetch(rows, (page, live) => { if (page === 1) live.splice(live.findIndex(r => r.id === uid(20)), 1); });
  const td = tally(del.data);
  // rows is the live table: the deleted row (read in page 1, before it went) is no longer in it.
  const keep = rows.map(r => r.id);
  ok(keep.length === 1499 && keep.every(id => td.get(id) === 1) && [...td.values()].every(c => c === 1),
     'with a row deleted between pages, every other row is read exactly once (paging by position skipped one)', `${keep.filter(id => !td.has(id)).length} missing of ${keep.length}`);

  rows = book();
  const blind = await pagedFetch(rows, null, { ignoreFilters: true });
  ok(!blind.error && blind.data.length === 1500 && [...tally(blind.data).values()].every(c => c === 1),
     'a server that ignores the page filter still gives every row once, and the load ends', blind.data && blind.data.length);

  console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'} — ${passed} checks passed, ${failed} failed\n`);
  process.exit(failed === 0 ? 0 : 1);
})();
