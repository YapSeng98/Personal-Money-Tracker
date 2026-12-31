  // ── Checks for fixed bugs (PLAN.md), and the old-data gate ────────────────
  // Runs inside the page after seed.js when ?view=fixes (node test/e2e/run.js
  // --fixes). One section per plan item, each named by its ID, so a failure
  // says which fix it is about. Every check here was written to fail on the
  // code before the fix (run.js --fixes --rev=4161637 shows that) and pass
  // after it.
  //
  // The old-data gate (OLD-1, OLD-2) is the owner's first rule, "will not
  // affect current data": a book saved on this device by the app as it was
  // before the change, and a format-2 backup file it made, are read by the app
  // as it is now, and every figure must come out the same as the old app
  // showed. The files are in test/e2e/fixtures/, made by --make-fixtures.
  //
  // &batch=1 (default), 1b, 2, 3, m or all picks the plan items (run.js --fixes=3).
  // The old-data gate (OLD-1, OLD-2, and OLD-3 for B-20's sign-in on an old
  // book) runs every time, expecting the moves of the batches the app holds.
  //
  // ?view=fixture runs in the OLD app instead: it builds the rich test book,
  // saves it the way the app saves, exports a complete backup, and reports the
  // figures, for run.js to write into the fixture file.
  const FIXVIEW = P.get('view');
  if (FIXVIEW === 'fixes' || FIXVIEW === 'fixture') setTimeout(async () => {
    const R = [], errors = [];
    window.addEventListener('error', e => errors.push('error: ' + e.message));
    window.addEventListener('unhandledrejection', e => errors.push('rejection: ' + ((e.reason && e.reason.message) || e.reason)));
    const ok = (cond, name, detail) => R.push({ ok: !!cond, name, detail: cond ? '' : String(detail === undefined ? '' : detail) });
    const $ = (sel, root = document) => root.querySelector(sel);
    const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const r2 = v => Math.round(v * 100) / 100;
    const uuid = (n, tag = 0) => `00000000-0000-4${String(tag).padStart(3, '0')}-8000-${String(n).padStart(12, '0')}`;
    const UID = '00000000-0000-4999-8000-0000000000aa';   // the signed-in test user (a uuid, as Postgres requires)
    const lsBook = () => { try { return JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch (e) { return {}; } };
    const finish = extra => {
      const pre = document.createElement('pre');
      pre.id = 'e2e';
      pre.textContent = JSON.stringify(Object.assign({ results: R, errors }, extra || {}));
      document.body.appendChild(pre);
    };

    // The figures a person sees, worked out by the app's own functions, for
    // the given months. Only what the stored data decides: nothing that
    // depends on today's date, and not the alert threshold (B-07 changes it on
    // purpose for budgets with no alert amount).
    function figures(months) {
      const f = { counts: {}, balances: {}, statements: {}, budgets: {}, bills: {}, goals: [] };
      ['transactions', 'accounts', 'budgets', 'goals', 'bills'].forEach(k => { f.counts[k] = (state[k] || []).length; });
      state.accounts.forEach(a => { f.balances[a.name + ' ' + (a.currency || state.currency)] = effectiveBal(a); });
      months.forEach(mk => {
        f.statements[mk] = buildStatement(mk).sections.map(s => ({
          cur: s.cur, moneyIn: s.moneyIn, moneyOut: s.moneyOut, net: s.net, kept: s.kept, openTot: s.openTot, closeTot: s.closeTot,
          accounts: s.accounts.map(x => [x.a.name, x.opening, x.closing, x.lines.length]), unlinked: s.unlinked.length,
          income: s.income, spending: s.spending }));
        f.budgets[mk] = state.budgets.map(b => [b.category, b.currency || state.currency, r2(getBudgetSpent(b.category, b.currency, mk)), getBudgetLimit(b, mk)])
          .sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
        const m = pfmtMatchBills(state.bills || [], state.transactions, mk, state.currency) || {};
        f.bills[mk] = (state.bills || []).map(b => { const v = m[b.id]; return [b.name, v ? String(v.id || (v.txn && v.txn.id) || v) : null]; })
          .sort((a, b) => a[0].localeCompare(b[0]));
      });
      f.goals = state.goals.map(g => [g.name, +g.target, r2(+g.current), +g.monthly || 0, g.date || '', g.currency, g.linkedAccount || '']).sort((a, b) => a[0].localeCompare(b[0]));
      return f;
    }
    // The first few places two values differ, as "path: was → now".
    function diff(a, b, path = '', out = []) {
      if (out.length >= 6) return out;
      if (a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 0.005)) return out;
      if (a && b && typeof a === 'object' && typeof b === 'object') {
        new Set([...Object.keys(a), ...Object.keys(b)]).forEach(k => diff(a[k], b[k], path + '.' + k, out));
        return out;
      }
      out.push(`${path || '(value)'}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`.slice(0, 220));
      return out;
    }

    // A rich book: the seed plus every kind of row and setting a real book
    // holds (several currencies, USDT, an asset purchase, money owed and its
    // settling payback, a receipt, a repeat, notes, bills, goals, roll over,
    // alert amounts, saved searches), with server-style ids throughout.
    function richBook() {
      const M0 = localYM(), M1 = prevMonthKey(M0), M2 = prevMonthKey(M1);
      let n = 0;
      const ids = new Map();
      const idOf = old => { if (!ids.has(old)) ids.set(old, uuid(++n, 1)); return ids.get(old); };
      state.accounts.push({ id: 'acc-aud', name: 'CommBank AUD', type: 'Savings', institution: 'CommBank', balance: 300, currency: 'AUD', icon: '🏦' },
                          { id: 'acc-usdt', name: 'Binance', type: 'Crypto', institution: 'Binance', balance: 500, currency: 'USDT', icon: '🪙' },
                          { id: 'acc-moo', name: 'MooMoo', type: 'Investment', institution: 'Moomoo', balance: 1000, currency: 'SGD', icon: '📈' });
      const tx = (date, type, category, amount, currency, account, description, extra) => Object.assign({ id: 'r' + (++n * 7), date, type, category, amount, currency, account,
        description, notes: '', created: `${date} 10:${String(n % 60).padStart(2, '0')}:00` }, extra || {});
      const owed = tx(M1 + '-12', 'expense', 'Food & Drink', 90, 'SGD', 'DBS Checking', 'Dinner for three', { owedBy: 'Alex', notes: 'Alex owes #dinner' });
      state.transactions.push(
        tx(M1 + '-08', 'expense', 'Travel', 64.2, 'AUD', 'CommBank AUD', 'Sydney cafe 咖啡'),
        tx(M1 + '-20', 'income', 'Investment Gain/Loss', 12.75, 'USDT', 'Binance', 'Market gain'),
        tx(M1 + '-14', 'expense', 'Investment', 400, 'SGD', 'DBS Checking', 'Buy ETF', { transferGroup: 'ag_fix1' }),
        tx(M1 + '-14', 'asset', 'Investment', 400, 'SGD', 'MooMoo', 'Buy ETF', { transferGroup: 'ag_fix1' }),
        owed,
        tx(M1 + '-16', 'payback', 'Food & Drink', 30, 'SGD', 'DBS Checking', 'Alex paid his share', { settles: owed.id }),
        tx(M1 + '-17', 'expense', 'Health', 45, 'SGD', 'DBS Checking', 'Pharmacy', { receiptPath: 'test-user/receipt-1.jpg' }),
        tx(M2 + '-03', 'expense', 'Bills', 15.9, 'SGD', 'DBS Checking', 'Cloud storage', { isRecurring: true, recurringFrequency: 'monthly', nextRunDate: '2099-01-03' }));
      // Fixed text instead of today-relative words, so the file reads the same later.
      state.bills = [
        { id: 'b1', name: 'Phone and internet', amount: 83.74, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 15, amountVaries: false, isActive: true, notes: '' },
        { id: 'b2', name: 'Room rent', amount: 1000, currency: 'SGD', category: 'Rental', account: '', dueDay: 31, amountVaries: false, isActive: true, notes: 'due on the 31st' },
        { id: 'b3', name: 'Streaming', amount: 55, currency: 'MYR', category: 'Entertainment', account: 'Maybank', dueDay: 20, amountVaries: true, isActive: true, notes: '' },
        { id: 'b4', name: 'Gym', amount: 120, currency: 'SGD', category: 'Sport', account: '', dueDay: 1, amountVaries: false, isActive: false, notes: '' }];
      state.goals = [
        { id: 'g1', name: 'Emergency fund', icon: '🛟', target: 20000, current: 0, monthly: 500, date: '2027-12-31', remarks: 'Six months', currency: 'SGD', linkedAccount: 'OCBC Savings' },
        { id: 'g2', name: 'Japan trip 日本', icon: '✈️', target: 4000, current: 1500, monthly: 300, date: '2027-06-01', remarks: '', currency: 'SGD', linkedAccount: '' },
        { id: 'g3', name: 'New laptop', icon: '💻', target: 6000, current: 6000, monthly: 0, date: '', remarks: '', currency: 'MYR', linkedAccount: '' }];
      state.notes = [
        { id: 'n1', text: 'Collect dinner money from Alex', kind: 'income', amount: 30, currency: 'SGD', dueDate: M0 + '-05', created: M1 + '-12T10:00:00.000Z', doneAt: '', txnId: '', pinned: true, account: '' },
        { id: 'n2', text: 'Pay road tax', kind: 'expense', amount: 450, currency: 'SGD', dueDate: M0 + '-02', created: M1 + '-20T10:00:00.000Z', doneAt: '', txnId: '', pinned: false, account: 'DBS Checking' },
        { id: 'n3', text: 'Check the insurance letter', kind: '', amount: null, currency: 'SGD', dueDate: '', created: M1 + '-21T10:00:00.000Z', doneAt: M1 + '-22T10:00:00.000Z', txnId: '', pinned: false, account: '' }];
      const health = state.budgets.find(b => b.category === 'Health' && b.currency === 'SGD');
      health.rollover = true; health.alertAmount = 400;
      state.budgets.find(b => b.category === 'Food & Drink' && b.currency === 'SGD').alertAmount = 380;
      state.savedSearches = [{ id: 'ss1', name: 'Grab rides', f: { q: 'grab' } }, { id: 'ss2', name: 'Over S$200', f: { min: '200' } }];
      state.telegramChatId = '123456789'; state.notifyBudget = true; state.notifyBills = true; state.billLeadDays = 3;
      state.displayName = 'Test User'; state.monthlyIncomeTarget = 5000;
      // Server-style ids everywhere, links kept.
      state.accounts.forEach(a => { a.id = idOf('a' + a.id); });
      state.budgets.forEach(b => { b.id = idOf('b' + b.id); });
      state.goals.forEach(g => { g.id = idOf('g' + g.id); });
      state.bills.forEach(b => { b.id = idOf('l' + b.id); });
      state.notes.forEach(x => { x.id = idOf('n' + x.id); });
      state.transactions.forEach(t => { t.id = idOf('t' + t.id); });
      state.transactions.forEach(t => { if (t.settles) t.settles = idOf('t' + t.settles); });
      if (typeof fillTransferPeers === 'function') fillTransferPeers();
      state.reviewMonth = M1; state.filterMonth = M1;
      renderAll();
    }
    // Rows only Update balance writes, made by the old app's own balanceUpdateRow,
    // so the 1b old-data gate has old corrections and market moves (B-36), plus
    // a possible top-up (B-37) and a budget with the bug's S$80 alert (B-41):
    // opening the book must change none of them.
    function updateBalanceRows() {
      if (typeof balanceUpdateRow !== 'function') return;
      const M1 = prevMonthKey(localYM()), M2 = prevMonthKey(M1);
      let k = 900;   // ids of their own, clear of richBook's (1–99) and of the top-up's (950)
      const add = (name, delta, date) => { const acc = state.accounts.find(a => a.name === name); if (!acc) return;
        const row = balanceUpdateRow(acc, Math.round((balanceOn(acc, date) + delta) * 100) / 100, date);
        if (row) state.transactions.push(Object.assign({ id: uuid(++k, 1), created: date + ' 18:00:00' }, row)); };
      add('DBS Checking', -300, M1 + '-25');
      add('OCBC Savings', 42.1, M2 + '-27');
      add('MooMoo', 55.5, M1 + '-28');
      add('Binance', -20, M1 + '-28');
      state.transactions.push({ id: uuid(950, 1), date: M1 + '-05', type: 'expense', category: 'Investment', amount: 200, currency: 'SGD', account: 'DBS Checking',
        description: 'Top up MooMoo', notes: '', created: M1 + '-05 09:00:00' });
      const b = state.budgets.find(x => (x.currency || 'SGD') === 'SGD' && +x.amount !== 100 && !['Health', 'Food & Drink', 'Other'].includes(x.category));
      if (b) b.alertAmount = 80;
      // Draw once, as the app does after Update balance, so a goal linked to a
      // corrected account is in step before the book is saved.
      renderAll();
    }
    // A format-2 file's rows as the database holds them, by the documented
    // mapping (architect.md PM-03: sys_id is id, created is created_at,
    // monthly_contribution is monthly). Format 2 holds no notes.
    // Format 2 holds no date for a budget or bill. Since B-10/B-11 that date
    // moves past months, so a restore writes the oldest transaction's date,
    // never the restore day (PM rule, BACKUP_STEPS step 5).
    const oldestDate = rows => (rows || []).map(t => t.date).filter(Boolean).sort()[0] || null;
    const restoredAt = rows => { const d = oldestDate(rows); return d ? d + 'T00:00:00+00:00' : null; };
    function v2ToServer(f, uid) {
      const ts = s => s ? new Date(String(s).replace(' ', 'T')).toISOString() : new Date().toISOString();
      const nul = v => (v === '' || v === undefined ? null : v);
      return {
        accounts: f.accounts.map(a => ({ id: a.sys_id, user_id: uid, name: a.name, type: a.type, institution: a.institution, currency: a.currency,
          starting_balance: a.starting_balance, is_active: a.is_active, icon: a.icon, sort_order: a.sort_order, created_at: ts() })),
        transactions: f.transactions.map(t => ({ id: t.sys_id, user_id: uid, type: t.type, amount: t.amount, description: t.description, category: t.category,
          account: t.account, date: t.date, notes: t.notes, currency: t.currency, transfer_group: nul(t.transfer_group), transfer_peer: nul(t.transfer_peer),
          is_recurring: t.is_recurring, recurring_frequency: nul(t.recurring_frequency), next_run_date: nul(t.next_run_date), recurring_source: nul(t.recurring_source),
          created_at: ts(t.created) })),
        budgets: f.budgets.map(b => ({ id: b.sys_id, user_id: uid, category: b.category, amount: b.amount, spent: 0, alert_amount: b.alert_amount,
          currency: b.currency, rollover: b.rollover, period_start: nul(b.period_start), period_end: nul(b.period_end), created_at: restoredAt(f.transactions) })),
        goals: f.goals.map(g => ({ id: g.sys_id, user_id: uid, name: g.name, icon: g.icon, target: g.target, current: g.current, monthly: g.monthly_contribution,
          target_date: nul(g.target_date), remarks: g.remarks, currency: g.currency, linked_account: nul(g.linked_account), created_at: ts() })),
        bills: f.bills.map(b => ({ id: b.sys_id, user_id: uid, name: b.name, amount: b.amount, currency: b.currency, category: b.category, account: nul(b.account),
          due_day: b.due_day, amount_varies: b.amount_varies, is_active: b.is_active, notes: b.notes, created_at: restoredAt(f.transactions) })),
        preferences: [Object.assign({ user_id: uid, display_name: f.user_profile.display_name, avatar_color: f.user_profile.avatar_color || null,
          monthly_income_target: f.user_profile.monthly_income_target }, f.preferences)],
        notes: [], backups: []
      };
    }
    // A format-3 file is already database rows; only user_id is added, and a
    // budget or bill without created_at gets the oldest transaction's date.
    function v3ToServer(f, uid) {
      const out = { backups: [] };
      ['accounts', 'transactions', 'budgets', 'goals', 'bills', 'notes'].forEach(k => { out[k] = (f[k] || []).map(r => Object.assign({}, r, { user_id: uid },
        (k === 'budgets' || k === 'bills') && !r.created_at ? { created_at: restoredAt(f.transactions) } : {})); });
      out.preferences = [Object.assign({}, f.preferences || {}, { user_id: uid })];
      return out;
    }
    // B-10 with that restore rule: a restored budget dated at the file's
    // oldest transaction loses the roll over into that first month (from a
    // month before the book); every later month stays. The file's own rows
    // say which budgets had no date. Returns how many limits moved.
    const prevYM = ym => { let [y, m] = ym.split('-').map(Number); if (--m === 0) { m = 12; y--; } return y + '-' + String(m).padStart(2, '0'); };
    function restoreMoves(want, budgets, rows, fallback) {
      const from = (oldestDate(rows) || '').slice(0, 7); let n = 0;
      if (!holds('2') || !from) return n;
      Object.keys(want.budgets).forEach(mk => { if (prevYM(mk) >= from) return;
        want.budgets[mk].forEach(e => { const b = (budgets || []).find(x => x.rollover && !x.created_at && x.category === e[0] && (x.currency || fallback) === e[1]);
          if (b && Math.abs(e[3] - +b.amount) > 0.005) { e[3] = +b.amount; n++; } }); });
      return n;
    }
    // A fresh device signed in to an account whose server holds `tables`.
    async function loadFromServer(tables) {
      Object.assign(state, { transactions: [], accounts: [], budgets: [], goals: [], bills: [], notes: [], outbox: [], outboxRejected: [], userId: UID,
                             accountOrderSynced: false, notesSynced: false });
      window.__sb.tables = tables; window.__sb.apply = true;
      await snLoadAll({ quiet: true });
      renderAll();
    }
    const PAGES = ['dashboard', 'transactions', 'notes', 'budgets', 'bills', 'goals', 'analytics', 'accounts', 'settings'];
    const captureDownload = async fn => {
      let got = null; const real = downloadBlob;
      downloadBlob = (blob, name) => { got = { blob, name }; };
      try { await fn(); } finally { downloadBlob = real; }
      return got ? { name: got.name, text: await got.blob.text() } : null;
    };

    // ── ?view=fixture: run in the old app, to make the fixture file ─────────
    if (FIXVIEW === 'fixture') {
      try {
        richBook();
        updateBalanceRows();
        const months = [...new Set(state.transactions.map(t => t.date.slice(0, 7)))].sort();
        state.userId = UID; state.userEmail = 'qa-test@example.invalid'; state.outbox = []; state.outboxRejected = [];
        saveState();
        const book = localStorage.getItem(LS_KEY);
        // What this app itself writes back after opening that book: the
        // baseline for "saving it again changes nothing" (view settings such
        // as the open budget tab are filled in on first draw).
        loadState(); renderAll(); PAGES.forEach(v => showView(v)); saveState();
        const bookResaved = localStorage.getItem(LS_KEY);
        const backup = await captureDownload(() => exportFullBackup());
        finish({ fixture: { madeBy: 'test/e2e/run.js --make-fixtures', months, book, bookResaved, backup: backup && backup.text, figures: figures(months) } });
      } catch (e) { R.push({ ok: false, name: 'fixture built', detail: e.stack }); finish(); }
      return;
    }

    // ── ?view=fixes ─────────────────────────────────────────────────────────
    const SEED = JSON.parse(JSON.stringify({ transactions: state.transactions, accounts: state.accounts, budgets: state.budgets, goals: state.goals,
      bills: state.bills || [], notes: state.notes || [], currency: state.currency, language: state.language, reviewMonth: state.reviewMonth, filterMonth: state.filterMonth, fx: state.fx }));
    const M0 = localYM(), M1 = prevMonthKey(M0);
    function reset() {
      document.querySelectorAll('.modal.open, .modal-backdrop.open').forEach(m => m.classList.remove('open'));
      state.language = SEED.language || 'en'; if (typeof applyLanguage === 'function') applyLanguage();
      if (typeof _pendingUndo !== 'undefined' && _pendingUndo) { try { clearTimeout(_pendingUndo.timer); } catch (e) {} _pendingUndo = null; }
      // A fresh device each section: Data check answers kept on this device (B-37, B-41) too.
      Object.assign(state, JSON.parse(JSON.stringify(SEED)), { userId: null, userEmail: '', outbox: [], outboxRejected: [], costConfirmed: [], alertKept: [] });
      // The rates too: B-15 sets its own, and a book without any must not inherit them.
      state.fx = SEED.fx ? JSON.parse(JSON.stringify(SEED.fx)) : undefined;
      Object.assign(window.__sb, { failWrites: false, failWith: null, tables: {}, apply: false, without: {}, noTables: [], readDelay: 0, writeDelay: 0, onSelect: null, pg: false,
                                   failSelect: {}, failIf: null, rls: false, users: {}, session: null, files: {} });
      window.__sb.calls.length = 0;
      // Batch 3: whose book and PIN this device holds, and what it keeps for whom (B-20).
      Object.assign(state, { bookUser: null, appLockUser: null, heldPrefs: {}, heldDevice: {}, appLockEnabled: false, appLockPinHash: '', prefsUser: null, prefsPending: {},
                             samplesLoaded: false, geminiKey: '', savedSearches: [], telegramChatId: '', importPrefs: {}, nowAssist: true, notesSynced: false,
                             telegramLinked: false, telegramMoved: false });
      // Batch M: no Link Telegram code or check left running from a section.
      try { stopTgPoll(); _tgCode = null; } catch (e) {}
      try { clearTimeout(_idleTimer); } catch (e) {}
      try { if (typeof applyAssist === 'function') applyAssist(); } catch (e) {}
      const ol = document.getElementById('login-overlay'); if (ol) ol.style.display = 'none';
      try { showAuthPanel('login'); } catch (e) {}
      renderAll();
    }
    const asServerTxn = t => ({ id: String(t.id), user_id: UID, type: t.type, amount: t.amount, description: t.description, category: t.category,
      account: t.account, date: t.date, notes: t.notes || '', currency: t.currency, transfer_group: t.transferGroup || null, transfer_peer: t.transferPeer || null,
      is_recurring: false, created_at: (t.created ? t.created.replace(' ', 'T') + 'Z' : '2026-01-01T00:00:00Z') });
    const asServerAcc = a => ({ id: String(a.id), user_id: UID, name: a.name, type: a.type, institution: a.institution || '', currency: a.currency,
      starting_balance: a.balance, is_active: true, icon: a.icon || '', created_at: '2026-01-01T00:00:00Z' });
    // Every row of the book with a server id, the way a signed-in book is.
    function serverIds() {
      const map = new Map();
      state.transactions.forEach((t, i) => { const id = uuid(i + 1, 2); map.set(t.id, id); t.id = id; });
      state.accounts.forEach((a, i) => { a.id = uuid(i + 1, 3); });
      state.budgets.forEach((b, i) => { b.id = uuid(i + 1, 4); });
      fillTransferPeers();
      return map;
    }
    const BATCH = P.get('batch') || '1';
    const runs = b => b === 'old' || BATCH === 'all' || BATCH.split(',').includes(b);
    // The app under test holds every batch up to the newest one asked for, so
    // the old-data gate expects that batch's moves and every earlier one's
    // (--fixes=2 on the Batch 2 app still expects B-36's).
    const ORDER = ['1', '1b', '2', '3', 'm', 'w1', 'r1'];
    const holds = b => BATCH === 'all' || BATCH.split(',').some(x => ORDER.indexOf(x) >= ORDER.indexOf(b));
    const section = async (id, fn, batch = '1') => {
      if (!runs(batch)) return;
      try { await fn(); } catch (e) { R.push({ ok: false, name: `${id}: the checks ran to the end`, detail: e.stack }); }
      reset();
    };

    // ── B-01 · Roll over is saved to the server ──────────────────────────────
    await section('B-01', async () => {
      serverIds();
      state.userId = UID;
      window.__sb.apply = true;
      window.__sb.tables = { transactions: state.transactions.map(asServerTxn), accounts: state.accounts.map(asServerAcc),
        budgets: state.budgets.map(b => ({ id: b.id, user_id: UID, category: b.category, amount: b.amount, spent: 0, alert_amount: b.alertAmount || 0,
          currency: b.currency, rollover: !!b.rollover, created_at: '2026-01-01T00:00:00Z' })), goals: [], bills: [], preferences: [], backups: [], notes: [] };
      const b = state.budgets.find(x => x.category === 'Health' && x.currency === 'SGD');
      // Health S$480; last month (M1) spent S$432, so S$48 unused rolls into this month.
      state.reviewMonth = state.filterMonth = M0;
      showView('budgets'); renderBudgets(); await wait(30);
      window.__sb.calls.length = 0;
      const box = $$('#budget-list .rollover-toggle input').find(i => (i.getAttribute('onchange') || '').includes(b.id));
      ok(box, 'B-01: the Health card has a Roll over switch');
      box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(300); await flushOutbox(); await wait(50);
      const sent = window.__sb.calls.filter(c => c.table === 'budgets' && ((c.op === 'update' && c.patch && c.patch.rollover === true) || (c.op === 'upsert' && c.row && c.row.rollover === true)));
      ok(sent.length === 1, 'B-01: ticking Roll over sends one update with rollover: true', `${sent.length} sent; budget writes: ${JSON.stringify(window.__sb.calls.filter(c => c.table === 'budgets').map(c => c.op + ' ' + JSON.stringify(c.patch || c.row)))}`);
      ok(getBudgetLimit(b) === 528 && /528\.00/.test(($$('#budget-list .budget-item').find(c => c.dataset.cat === 'Health' && c.dataset.cur === 'SGD') || {}).textContent || ''),
         'B-01: the card shows S$528 (S$480 + S$48 unused last month)', getBudgetLimit(b));
      const srv = window.__sb.tables.budgets.find(x => x.id === b.id);
      ok(srv && srv.rollover === true, 'B-01: the server copy now has rollover on, so a second device and the alert run see it', JSON.stringify(srv));
      const accs = state.accounts;
      await snLoadAll({ quiet: true }); renderAll();
      if (!state.accounts.length) state.accounts = accs;
      const after = state.budgets.find(x => x.id === b.id);
      ok(after && after.rollover === true && getBudgetLimit(after) === 528, 'B-01: after a reload it is still on, at S$528', after ? `${after.rollover} ${getBudgetLimit(after)}` : 'budget gone');
      // A second device: nothing on it but what the server sends.
      const other = JSON.parse(JSON.stringify(window.__sb.tables));
      await loadFromServer(other);
      const there = state.budgets.find(x => x.id === b.id);
      ok(there && there.rollover === true && getBudgetLimit(there) === 528, 'B-01: on a second device it is on too, at S$528', there ? `${there.rollover} ${getBudgetLimit(there)}` : 'budget gone');
      // The alert run's own rules, on the server copy: the limit it judges against.
      const srvBudget = { category: srv.category, currency: srv.currency, amount: +srv.amount, alertAmount: +srv.alert_amount, rollover: !!srv.rollover };
      ok(pfmtBudgetLimit(srvBudget, state.transactions, M0, 'SGD') === 528, 'B-01: a Telegram alert would use S$528, the same as the card', pfmtBudgetLimit(srvBudget, state.transactions, M0, 'SGD'));
      ok(!/Local to this device/i.test(TRANSLATIONS.en.rollover_hint || '') && !/仅保存在此设备/.test((TRANSLATIONS.zh || {}).rollover_hint || ''),
         'B-01: the hint no longer says it is kept on this device only (EN and ZH)', `${TRANSLATIONS.en.rollover_hint} | ${(TRANSLATIONS.zh || {}).rollover_hint}`);
    });

    // ── B-02 · A transfer or funded purchase saves once ──────────────────────
    await section('B-02', async () => {
      state.userId = UID;
      state.accounts.push({ id: 'acc-moo', name: 'MooMoo', type: 'Investment', institution: 'Moomoo', balance: 1000, currency: 'SGD', icon: '📈' });
      renderAll();
      window.__sb.writeDelay = 2000;
      const tapTwice = async (fill, desc) => {
        openTxnModal(); fill(); $('#txn-desc').value = desc; $('#txn-date').value = M1 + '-15';
        $('#save-txn-btn').click(); $('#save-txn-btn').click();
        await wait(150);
        const closed = !$('#txn-modal').classList.contains('open');
        await wait(2600);
        const rows = state.transactions.filter(t => t.description === desc);
        return { closed, rows: rows.length, groups: new Set(rows.map(t => t.transferGroup)).size };
      };
      const tr = await tapTwice(() => {
        setType('transfer', $('#tab-transfer'));
        setSelectVal('txn-account', 'DBS Checking'); syncCurrencyToAccount();
        populateToAccounts('Maybank'); setSelectVal('txn-to-account', 'Maybank'); updateTransferUI();
        $('#txn-amount').value = '500'; $('#txn-amount-recv').value = '1586.65';
      }, 'Double tap transfer');
      ok(tr.rows === 2 && tr.groups === 1, 'B-02: two quick taps on Save for S$500 DBS → Maybank give exactly one pair (2 rows, one group)', JSON.stringify(tr));
      ok(tr.closed, 'B-02: the transfer form closes at once, not after the server answers', JSON.stringify(tr));
      const as = await tapTwice(() => {
        setType('asset', $('#tab-asset'));
        setSelectVal('txn-account', 'MooMoo'); syncCurrencyToAccount();
        populateFundAccounts('DBS Checking'); setSelectVal('txn-fund-account', 'DBS Checking'); updateAssetUI();
        $('#txn-amount').value = '300';
      }, 'Double tap purchase');
      ok(as.rows === 2 && as.groups === 1, 'B-02: two quick taps on Save for a S$300 purchase funded from DBS give one pair', JSON.stringify(as));
      ok(as.closed, 'B-02: the purchase form closes at once', JSON.stringify(as));
      window.__sb.writeDelay = 0; await flushOutbox();
    });

    // ── B-03 · A change saved during a background reload stays ───────────────
    await section('B-03', async () => {
      serverIds();
      state.userId = UID;
      const tables = () => ({ transactions: state.transactions.map(asServerTxn), accounts: state.accounts.map(asServerAcc), budgets: [], goals: [], bills: [], preferences: [], backups: [], notes: [] });
      window.__sb.tables = tables(); window.__sb.apply = true;
      window.__sb.readDelay = 1500; window.__sb.writeDelay = 50;
      const accs = state.accounts.slice();
      const movie = state.transactions.find(t => t.description === 'Movie');
      const dental = state.transactions.find(t => t.description === 'Dental');
      const load = snLoadAll({ quiet: true });
      await wait(150);
      // Save a new row through the form while the load is reading.
      openTxnModal(); setType('expense', $('#tab-expense'));
      setSelectVal('txn-account', 'DBS Checking'); syncCurrencyToAccount(); setSelectVal('txn-cat', 'Food & Drink');
      $('#txn-amount').value = '9.40'; $('#txn-desc').value = 'Race lunch'; $('#txn-date').value = M1 + '-23';
      await saveTransaction();
      // Edit one and delete one, both sent and confirmed before the load ends.
      openTxnModal(dental.id); $('#txn-amount').value = '444'; await saveTransaction();
      deleteTransaction(movie.id); await wait(20); $('#confirm-ok-btn').click(); await wait(20);
      if (typeof _pendingUndo !== 'undefined' && _pendingUndo) { clearTimeout(_pendingUndo.timer); _pendingUndo.commit(); _pendingUndo = null; }
      (state.outbox || []).forEach(o => { o.notBefore = 0; });
      await flushOutbox(); await wait(120);
      const midway = { outbox: (state.outbox || []).length, onServer: window.__sb.tables.transactions.some(r => r.description === 'Race lunch'),
        refused: (state.outboxRejected || []).map(r => r.lastError || (r.error && r.error.message)).slice(0, 3),
        writes: window.__sb.calls.filter(c => c.op !== 'select').map(c => c.table + ' ' + c.op).slice(0, 8) };
      await load; renderAll();
      if (!state.accounts.length) state.accounts = accs;
      const ls = lsBook().transactions || [];
      ok(midway.outbox === 0 && midway.onServer, 'B-03: (set-up) the writes reached the server while the load was still reading', JSON.stringify(midway));
      ok(state.transactions.some(t => t.description === 'Race lunch'), 'B-03: a row saved during a background load is still on screen after it');
      ok(ls.some(t => t.description === 'Race lunch'), 'B-03: ...and in the device copy');
      const d = state.transactions.find(t => t.id === dental.id);
      ok(d && d.amount === 444 && (ls.find(t => t.id === dental.id) || {}).amount === 444, 'B-03: an edit saved during the load keeps its new amount', d && d.amount);
      ok(!state.transactions.some(t => t.id === movie.id) && !ls.some(t => t.id === movie.id), 'B-03: a row deleted during the load stays gone');

      // Paging: 1,500 rows, the server changing between the two pages of one load.
      window.__sb.readDelay = 0; window.__sb.writeDelay = 0; window.__sb.pg = true;
      const big = [];
      for (let i = 0; i < 1500; i++) {
        const day = new Date(Date.UTC(2025, 0, 1) + Math.floor(i / 3) * 864e5).toISOString().slice(0, 10);
        big.push({ id: uuid(i + 1, 7), user_id: UID, type: 'expense', amount: 1 + (i % 50), description: 'Row ' + i, category: 'Food & Drink',
          account: 'DBS Checking', date: day, notes: '', currency: 'SGD', is_recurring: false, created_at: day + 'T09:00:00Z' });
      }
      const pagedLoad = async change => {
        let pages = 0;
        window.__sb.tables = { transactions: big.map(r => Object.assign({}, r)), accounts: accs.map(asServerAcc), budgets: [], goals: [], bills: [], preferences: [], backups: [], notes: [] };
        window.__sb.onSelect = q => { if (q.table === 'transactions' && ++pages === 2) change(window.__sb.tables.transactions); };
        Object.assign(state, { transactions: [], outbox: [], outboxRejected: [] });
        await snLoadAll({ quiet: true });
        window.__sb.onSelect = null;
        const seen = state.transactions.map(t => String(t.id));
        const dup = seen.length - new Set(seen).size;
        return { pages, rows: seen.length, dup, seen: new Set(seen) };
      };
      const ins = await pagedLoad(rows => rows.push({ id: uuid(9001, 7), user_id: UID, type: 'expense', amount: 5, description: 'Added between pages',
        category: 'Food & Drink', account: 'DBS Checking', date: '2099-01-01', notes: '', currency: 'SGD', is_recurring: false, created_at: '2026-01-01T00:00:00Z' }));
      const missIns = big.filter(r => !ins.seen.has(r.id)).length;
      ok(ins.dup === 0 && missIns === 0, 'B-03: a 1,500-row book with a row added between pages loads with no repeated or missing id', `${ins.dup} repeated, ${missIns} missing of 1,500 (${ins.pages} page reads)`);
      const gone = big[big.length - 5].id;   // one of the newest, so on the first page
      const del = await pagedLoad(rows => { const i = rows.findIndex(r => r.id === gone); if (i >= 0) rows.splice(i, 1); });
      const missDel = big.filter(r => r.id !== gone && !del.seen.has(r.id)).length;
      ok(del.dup === 0 && missDel === 0, 'B-03: ...and with a row deleted between pages, no other row goes missing', `${del.dup} repeated, ${missDel} missing (${del.pages} page reads)`);
    });

    // ── B-04 · Complete backup is complete (format 3) ────────────────────────
    await section('B-04', async () => {
      richBook();
      state.userId = UID; state.userEmail = 'qa-test@example.invalid'; state.geminiKey = 'gsk_SECRET_TEST_KEY'; state.appLockPinHash = 'PINHASH_SECRET';
      const months = [...new Set(state.transactions.map(t => t.date.slice(0, 7)))].sort();
      const before = figures(months);
      const notesBefore = JSON.parse(JSON.stringify(state.notes));
      document.getElementById('toast').textContent = '';
      const file = await captureDownload(() => exportFullBackup());
      const toast = document.getElementById('toast').textContent;
      let f = null; try { f = JSON.parse(file.text); } catch (e) {}
      ok(f, 'B-04: the backup is a JSON file');
      if (!f) return;
      const meta = f.pfmt_backup || {};
      ok(meta.format_version === 3, 'B-04: format_version is 3', meta.format_version);
      const want = {
        accounts: ['id', 'name', 'type', 'institution', 'currency', 'starting_balance', 'is_active', 'icon', 'sort_order', 'created_at'],
        transactions: ['id', 'type', 'amount', 'description', 'category', 'account', 'date', 'notes', 'currency', 'transfer_group', 'transfer_peer', 'is_recurring',
          'recurring_frequency', 'next_run_date', 'recurring_source', 'owed_by', 'settles', 'receipt_path', 'created_at'],
        budgets: ['id', 'category', 'currency', 'amount', 'alert_amount', 'rollover', 'spent', 'period_start', 'period_end', 'created_at'],
        bills: ['id', 'name', 'amount', 'currency', 'category', 'account', 'due_day', 'amount_varies', 'is_active', 'notes', 'created_at'],
        goals: ['id', 'name', 'icon', 'target', 'current', 'monthly', 'target_date', 'remarks', 'currency', 'linked_account', 'created_at'],
        notes: ['id', 'body', 'amount', 'currency', 'due_date', 'kind', 'account', 'pinned', 'done_at', 'txn_id', 'created_at'] };
      Object.entries(want).forEach(([table, cols]) => {
        const rows = f[table];
        const missing = Array.isArray(rows) && rows.length ? cols.filter(c => !rows.every(r => Object.prototype.hasOwnProperty.call(r, c))) : ['(no rows)'];
        ok(missing.length === 0, `B-04: every ${table} row has ${cols.length} fields (architect.md PM-03)`, 'missing: ' + missing.join(', '));
      });
      const prefCols = ['currency', 'language', 'theme', 'budget_alerts', 'now_assist', 'balances_masked', 'trend_months', 'trend_metric', 'display_name', 'avatar_color',
        'monthly_income_target', 'telegram_chat_id', 'notify_budget', 'notify_bills', 'bill_lead_days', 'saved_searches'];
      const prefMissing = prefCols.filter(c => !(f.preferences && Object.prototype.hasOwnProperty.call(f.preferences, c)));
      ok(!prefMissing.length, 'B-04: the preferences hold every setting, saved searches included', 'missing: ' + prefMissing.join(', '));
      const t = id => (f.transactions || []).find(r => r.id === id) || {};
      const owed = state.transactions.find(x => x.owedBy), back = state.transactions.find(x => x.settles), rc = state.transactions.find(x => x.receiptPath);
      ok(t(owed.id).owed_by === 'Alex' && t(back.id).settles === owed.id && t(rc.id).receipt_path === rc.receiptPath,
         'B-04: money owed, the payback that settles it and the receipt path are in the file, with their ids', JSON.stringify([t(owed.id).owed_by, t(back.id).settles, t(rc.id).receipt_path]));
      ok((f.notes || []).length === 3 && (f.notes || []).some(x => x.body === 'Pay road tax' && x.amount === 450 && x.kind === 'expense'),
         'B-04: all 3 notes are in the file, with their amounts', JSON.stringify((f.notes || []).map(x => x.body)));
      const c = meta.counts || {};
      ok(c.notes === 3 && c.receipts === 1 && c.transactions === state.transactions.length, 'B-04: the counts include notes (3) and receipts (1)', JSON.stringify(c));
      ok(meta.receipt_files_included === false && meta.secrets_included === false && meta.complete === true, 'B-04: the file says receipt_files_included: false, secrets_included: false, complete: true',
         JSON.stringify({ r: meta.receipt_files_included, s: meta.secrets_included, c: meta.complete }));
      ok(['exported_at', 'app_version', 'base_currency', 'pending_sync'].every(k => k in meta), 'B-04: the file says when, which app version, the base currency and what was still unsent', Object.keys(meta).join(','));
      ok(!/gsk_SECRET_TEST_KEY|PINHASH_SECRET|ai_api_key/.test(file.text), 'B-04: no AI key, PIN hash or ai_api_key in the file');
      // Unlinked rows carry null, as the database and the Mac backup do: a ''
      // restored by SQL hides the row from Telegram's transfer_group=is.null.
      const txRows = f.transactions || [], linked = txRows.filter(r => r.transfer_group), single = txRows.filter(r => !r.transfer_group);
      ok(linked.length > 0 && single.length > 0 && single.every(r => r.transfer_group === null && r.transfer_peer === null) && linked.every(r => typeof r.transfer_group === 'string'),
         'B-04: a row that is not part of a transfer has transfer_group and transfer_peer null, not ""',
         JSON.stringify(single.filter(r => r.transfer_group !== null || r.transfer_peer !== null).slice(0, 3).map(r => [r.id, r.transfer_group, r.transfer_peer])));
      ok(/\b3 notes?\b/i.test(toast), 'B-04: the success message names the notes count', toast);
      // Round trip: the file's rows as a fresh account's server, loaded by the app.
      await loadFromServer(v3ToServer(f, UID));
      const restored = JSON.parse(JSON.stringify(before)); restoreMoves(restored, f.budgets, f.transactions, state.currency);
      const d = diff(restored, figures(months));
      ok(d.length === 0, 'B-04: restored from the file, every balance, statement month, budget, bill and goal is the same', d.join(' | '));
      const notesAfter = (state.notes || []).map(n => [n.text, n.amount, n.kind, n.dueDate, !!n.doneAt, !!n.pinned]).sort().join('|');
      ok(notesAfter === notesBefore.map(n => [n.text, n.amount, n.kind, n.dueDate, !!n.doneAt, !!n.pinned]).sort().join('|'), 'B-04: ...and the notes come back too', notesAfter);
    });

    // ── B-06 · Change Password checks the current password ───────────────────
    await section('B-06', async () => {
      state.userId = UID; state.userEmail = 'qa-test@example.invalid';
      const updates = [], signIns = [];
      const realUpdate = sb.auth.updateUser, realSignIn = sb.auth.signInWithPassword;
      sb.auth.updateUser = async a => { updates.push(a); return { data: {}, error: null }; };
      // Errors shaped as Supabase Auth sends them: both refusals are status 400.
      sb.auth.signInWithPassword = async a => {
        signIns.push(a);
        if (a.password === 'right-pass-1') return { data: { session: {} }, error: null };
        if (a.password === 'unconfirmed-pass') return { data: {}, error: { message: 'Email not confirmed', status: 400, code: 'email_not_confirmed' } };
        return { data: {}, error: { message: 'Invalid login credentials', status: 400, code: 'invalid_credentials' } };
      };
      try {
        const attempt = async (current, next) => {
          updates.length = 0; document.getElementById('toast').textContent = '';
          $('#prof-pw-current').value = current; $('#prof-pw-new').value = next; $('#prof-pw-confirm').value = next;
          await changePassword(); await wait(20);
          return { updates: updates.length, toast: document.getElementById('toast').textContent };
        };
        const blank = await attempt('', 'newpass-123');
        ok(blank.updates === 0 && /current password/i.test(blank.toast), 'B-06: a blank current password: "Current password is wrong", and no password change', JSON.stringify(blank));
        const wrong = await attempt('wrong-pass', 'newpass-123');
        ok(wrong.updates === 0 && /current password is wrong/i.test(wrong.toast), 'B-06: a wrong current password: "Current password is wrong", and no password change', JSON.stringify(wrong));
        ok(signIns.some(s => s.email === 'qa-test@example.invalid' && s.password === 'wrong-pass'), 'B-06: the current password is checked against the signed-in email', JSON.stringify(signIns.map(s => s.email)));
        const unconfirmed = await attempt('unconfirmed-pass', 'newpass-123');
        ok(unconfirmed.updates === 0 && !/current password is wrong/i.test(unconfirmed.toast) && /email not confirmed/i.test(unconfirmed.toast),
           'B-06: another refusal ("Email not confirmed", also a 400) shows its own message, not "Current password is wrong", and changes nothing', JSON.stringify(unconfirmed));
        // M-02 (Batch M): new passwords need 8 characters, so 7 is refused too.
        const short = await attempt('right-pass-1', 'abc12');
        const seven = await attempt('right-pass-1', 'abc1234');
        ok(short.updates === 0 && seven.updates === 0 && /at least 8 characters/.test(short.toast) && /at least 8 characters/.test(seven.toast),
           'B-06, M-02: a new password under 8 characters is refused in the app', JSON.stringify({ short, seven }));
        const right = await attempt('right-pass-1', 'newpass-123');
        ok(right.updates === 1 && updates[0] && updates[0].password === 'newpass-123', 'B-06: the right current password changes it', JSON.stringify(right));
      } finally { sb.auth.updateUser = realUpdate; sb.auth.signInWithPassword = realSignIn; }
    });

    // ── B-07 · A new budget's alert is 80% of its limit ──────────────────────
    await section('B-07', async () => {
      openBudgetModal(); setSelectVal('budget-cat', 'Bills'); $('#budget-currency').value = 'SGD';
      $('#budget-amount').value = '1000'; $('#budget-amount').dispatchEvent(new Event('input', { bubbles: true }));
      await saveBudget(); await wait(20);
      const nb = state.budgets.find(b => b.category === 'Bills' && b.currency === 'SGD');
      // Batch 1 stored 800; 1b (Q10) stores 0, meaning 80% of the limit. Either way it warns at S$800.
      const lv = amount => { const a = nb && pfmtBudgetAlerts([nb], [{ id: 'b07-x', date: M0 + '-01', type: 'expense', category: 'Bills', amount, currency: 'SGD', account: 'DBS Checking', description: 'Phone' }], M0, 'SGD')[0]; return a ? a.level : 'none'; };
      ok(nb && lv(799.99) === 'none' && lv(800) === 'near', 'B-07: Add Budget with a S$1,000 limit and Alert left alone warns at S$800, not S$80', nb && `stored ${nb.alertAmount}: ${lv(80)} at S$80, ${lv(799.99)} at S$799.99, ${lv(800)} at S$800`);
      // No alert amount, S$400 with S$300 rolled over: "near" from S$560 (80% of S$700).
      state.budgets.push({ id: 'b07', category: 'Travel', currency: 'SGD', amount: 400, alertAmount: 0, rollover: true });
      state.transactions.push({ id: 'b07-last', date: M1 + '-10', type: 'expense', category: 'Travel', amount: 100, currency: 'SGD', account: 'DBS Checking', description: 'Bus pass', created: M1 + '-10 09:00:00' });
      const spend = { id: 'b07-now', date: M0 + '-01', type: 'expense', category: 'Travel', amount: 559.99, currency: 'SGD', account: 'DBS Checking', description: 'Train tickets', created: M0 + '-01 09:00:00' };
      state.transactions.push(spend);
      state.reviewMonth = state.filterMonth = M0;
      const level = () => { const a = pfmtBudgetAlerts(state.budgets.filter(b => b.id === 'b07'), state.transactions, M0, 'SGD')[0]; return a ? a.level : 'none'; };
      const cardNear = () => { renderBudgets(); const c = $$('#budget-list .budget-item').find(x => x.dataset.cat === 'Travel'); return !!c && new RegExp('\\b' + t('badge_near') + '\\b').test(c.textContent); };
      ok(getBudgetLimit(state.budgets.find(b => b.id === 'b07'), M0) === 700, '(set-up) the Travel limit is S$700 with roll over', getBudgetLimit(state.budgets.find(b => b.id === 'b07'), M0));
      const at559 = { level: level(), card: cardNear() };
      spend.amount = 560;
      const at560 = { level: level(), card: cardNear() };
      ok(at559.level === 'none' && !at559.card && at560.level === 'near' && at560.card, 'B-07: a budget with no alert amount and S$400 + S$300 rolled over shows "near" from S$560 (card and alert alike)',
         JSON.stringify({ at559, at560 }));
    });

    // ── B-38 · The home currency first ───────────────────────────────────────
    await section('B-38', async () => {
      state.currency = 'SGD';
      state.accounts.push({ id: 'acc-aud', name: 'CommBank AUD', type: 'Savings', institution: 'CommBank', balance: 300, currency: 'AUD', icon: '🏦' },
                          { id: 'acc-usdt', name: 'Binance', type: 'Crypto', institution: 'Binance', balance: 500, currency: 'USDT', icon: '🪙' });
      state.budgets.push({ id: 'b38', category: 'Travel', currency: 'AUD', amount: 300, alertAmount: 240 });
      renderAll();
      openTxnModal(); setType('expense', $('#tab-expense')); await wait(20);
      const acc = state.accounts.find(a => a.name === $('#txn-account').value);
      const prefix = ($('#txn-amount').closest('.amount-input-wrap') || $('#txn-modal')).querySelector('.amount-prefix');
      ok(acc && acc.currency === 'SGD' && $('#txn-currency').value === 'SGD', 'B-38: a new expense opens on an SGD account, not Maybank or CommBank AUD', `${$('#txn-account').value} / ${$('#txn-currency').value}`);
      ok(prefix && prefix.textContent.trim() === 'S$', 'B-38: the amount box shows S$', prefix && prefix.textContent);
      const groups = $$('#txn-account optgroup').map(g => g.label);
      ok(groups.length && /SGD/.test(groups[0]), 'B-38: the account list puts SGD first', groups.join(' | '));
      $('#txn-modal').classList.remove('open');
      // The dashboard and budgets: whichever currency is shown first is SGD.
      state.reviewMonth = state.filterMonth = M1;
      showView('dashboard'); renderDashboard(); await wait(20);
      const firstCur = (el, codes) => { const s = el ? el.textContent : ''; const at = codes.map(c => [c, s.indexOf(c)]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1]); return at.length ? at[0][0] : '(none)'; };
      const heroBox = $('#hero-balance') && ($('#hero-balance').closest('.balance-hero') || $('#hero-balance').parentElement);
      ok(firstCur(heroBox, ['SGD', 'MYR', 'USD', 'AUD']) === 'SGD', 'B-38: Dashboard Net Balance shows SGD first', firstCur(heroBox, ['SGD', 'MYR', 'USD', 'AUD']));
      const symFirst = el => { const s = el ? el.textContent : ''; const at = [['SGD', s.indexOf('S$')], ['MYR', s.indexOf('RM')], ['AUD', s.indexOf('A$')], ['USD', s.search(/(^|[^SA])\$/)]].filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1]); return at.length ? at[0][0] : '(none)'; };
      ok(symFirst($('#kpi-avg-daily')) === 'SGD', 'B-38: Avg Daily Spend shows SGD first', $('#kpi-avg-daily') && $('#kpi-avg-daily').textContent.trim().slice(0, 80));
      ok(firstCur($('#kpi-savings-rate') && $('#kpi-savings-rate').closest('.kpi'), ['SGD', 'MYR', 'USD', 'AUD']) === 'SGD' || symFirst($('#kpi-savings-rate')) === 'SGD',
         'B-38: Savings Rate shows SGD first', $('#kpi-savings-rate') && $('#kpi-savings-rate').closest('.kpi').textContent.replace(/\s+/g, ' ').trim().slice(0, 80));
      state.budgetCur = ''; showView('budgets'); renderBudgets(); await wait(20);
      const tabs = $$('.bcur-tab').map(b => b.textContent.replace(/\s+/g, ' ').trim());
      ok(tabs.length > 1 && /SGD/.test(tabs[0]), 'B-38: the Budgets tabs put SGD first', tabs.join(' | '));
    });

    // ══ Batch 1b · --fixes=1b ═══════════════════════════════════════════════
    // PLAN.md B-36, B-37, B-41, B-14, Q10 and nit 5, with the exact wording of
    // review/batch1b-wording.md. Each check fails on 4ee10e7
    // (run.js --fixes=1b --rev=4ee10e7) and passes once 1b is in.
    const txt = el => (el ? el.textContent : '').replace(/\s+/g, ' ').trim();
    const shown = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const button = (root, re) => $$('button, a, [role="button"]', root || document).find(b => re.test(txt(b)) && shown(b));
    // The smallest block inside root whose text matches re and that holds a button.
    const itemWith = (root, re) => $$('div, li, section', root).filter(e => re.test(txt(e)) && e.querySelector('button, a')).sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length)[0] || null;
    let qn = 0;
    const addAcc = (name, type, currency, balance) => { const a = { id: 'qa-acc-' + (++qn), name, type, institution: name, balance, currency, icon: '' }; state.accounts.push(a); return a; };
    const addTxn = o => { const t = Object.assign({ id: 'qa-t-' + (++qn), notes: '', created: o.date + ' 09:00:00' }, o); state.transactions.push(t); return t; };
    // Update balance as the owner does it: the window, the figure, Record.
    async function updateBalance(acc, actual, date) {
      const before = new Set(state.transactions.map(t => t.id));
      openBalanceModal(acc.id); $('#bal-date').value = date; $('#bal-actual').value = String(actual); renderBalanceDiff();
      const said = txt($('#balance-modal'));
      await saveBalanceUpdate(); await wait(10);
      return { row: state.transactions.find(t => !before.has(t.id)) || null, said };
    }
    const heroText = () => { showView('dashboard'); renderDashboard(); const h = $('#hero-balance'); return txt(h && (h.closest('.balance-hero') || h.parentElement)); };
    const openText = () => $$('.modal-backdrop.open').map(txt).join(' | ');
    const sumAmt = list => r2((list || []).reduce((s, x) => s + (+x.amt || 0), 0));
    const near = (a, b) => Math.abs(a - b) < 0.005;
    const backupDevice = async () => { const b = await captureDownload(() => exportFullBackup()); try { const f = JSON.parse(b.text); return f.device || (f.pfmt_backup || {}).device || {}; } catch (e) { return {}; } };

    // ── B-36 · Market moves and balance corrections: in Net, not income or spending ──
    await section('B-36', async () => {
      state.currency = 'SGD';
      const D = M1 + '-28', Y = +M1.slice(0, 4);
      state.reviewMonth = state.filterMonth = M1;
      const ken = addAcc('KenTrade', 'Investment', 'MYR', 5000);
      renderAll();
      const st = cur => curStats(cur, state.transactions, M1);
      const rate = () => txt($('#kpi-savings-rate') && $('#kpi-savings-rate').closest('.kpi'));
      const yrInc = cur => ((yearReview(state.transactions, state.accounts, Y, localDateStr(), state.currency).byCur[cur]) || {}).income || 0;
      const trend = (cur, metric) => ((trendTotals([M1], metric)[cur]) || {})[M1] || 0;
      const sec = cur => buildStatement(M1).sections.find(s => s.cur === cur) || {};

      // KenTrade RM5,000 → RM5,226.70.
      heroText();
      const rate0 = rate(), my0 = st('MYR'), yr0 = yrInc('MYR'), tr0 = trend('MYR', 'income'), s0 = sec('MYR');
      const g = await updateBalance(ken, 5226.70, D);
      ok(/will be recorded as a market gain on/.test(g.said) && /It changes the balance and Net, not income or spending\./.test(g.said) && !/\(Gain\/Loss\)/.test(g.said),
         'B-36: the Update balance window says "…recorded as a market gain on … It changes the balance and Net, not income or spending."', g.said.slice(0, 300));
      ok(g.row && g.row.category === 'Gain/Loss' && g.row.type === 'income' && near(g.row.amount, 226.7), '(set-up) the gain is a Gain/Loss row of RM226.70', g.row && JSON.stringify(g.row));
      ok(near(effectiveBal(ken), 5226.70), 'B-36: KenTrade reads RM5,226.70', effectiveBal(ken));
      const my1 = st('MYR');
      ok(near(my1.inc, my0.inc), 'B-36: MYR income does not move (RM0.00 here): a market gain is not income', `${my0.inc} → ${my1.inc}`);
      ok(near(my1.exp, my0.exp) && near(my1.net - my0.net, 226.7), 'B-36: ...MYR spending does not move, and Net rises by exactly RM226.70', `exp ${my0.exp} → ${my1.exp}, net ${my0.net} → ${my1.net}`);
      const hero1 = heroText();
      ok(/\+RM226\.70 market gain/.test(hero1) && !/\+RM226\.70 income/.test(hero1), 'B-36: Net shows "+RM226.70 market gain", not "+RM226.70 income"', hero1.slice(0, 400));
      ok(rate() === rate0, 'B-36: the savings rate does not move', `${rate0} → ${rate()}`);
      const ret = investmentReturns(localDateStr()).find(x => x.acc.name === 'KenTrade');
      ok(ret && ret.m3 !== null && (ret.m3 * 100).toFixed(1) === '4.5', 'B-36: Investment returns still shows 4.5% for KenTrade', ret && ret.m3);
      ok(near(trend('MYR', 'income'), tr0), 'B-36: Analytics income (MYR) leaves the gain out', `${tr0} → ${trend('MYR', 'income')}`);
      ok(near(yrInc('MYR'), yr0), 'B-36: Year in review income (MYR) leaves the gain out', `${yr0} → ${yrInc('MYR')}`);
      const s1 = sec('MYR');
      ok(near(sumAmt(s1.income), sumAmt(s0.income)), 'B-36: the statement\'s MYR income leaves the gain out', `${sumAmt(s0.income)} → ${sumAmt(s1.income)}`);
      ok(near((s1.moneyIn || 0) - (s0.moneyIn || 0), 226.7) && near((s1.net || 0) - (s0.net || 0), 226.7), 'B-36: ...but the gain is still in Money in and Net, so the statement reconciles',
         `in ${s0.moneyIn} → ${s1.moneyIn}, net ${s0.net} → ${s1.net}`);
      const day1 = dayTotalHTML(state.transactions.filter(t => t.date === D));
      ok(/Market gain, not income or spending/.test(day1), 'B-36: the day total shows the gain as its own figure ("Market gain, not income or spending")', day1.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200));

      // DBS −S$300: a balance correction.
      const dbs = state.accounts.find(a => a.name === 'DBS Checking');
      const sg0 = st('SGD'), other0 = getBudgetSpent('Other', 'SGD', M1), te0 = trend('SGD', 'expense'), ss0 = sec('SGD');
      const c = await updateBalance(dbs, r2(balanceOn(dbs, D) - 300), D);
      ok(/will be recorded as a balance correction on/.test(c.said) && /If a transaction is missing, add it instead/.test(c.said), 'B-36: the window says "…recorded as a balance correction on…", and keeps the tip', c.said.slice(0, 300));
      ok(c.row && c.row.category === 'Balance correction' && c.row.type === 'expense' && near(c.row.amount, 300), 'B-36: a new correction is stored under "Balance correction", not Other', c.row && JSON.stringify(c.row));
      const sg1 = st('SGD');
      ok(near(sg1.exp, sg0.exp) && near(getBudgetSpent('Other', 'SGD', M1), other0), 'B-36: −S$300 is not spending, and not in the Other budget', `exp ${sg0.exp} → ${sg1.exp}, Other ${other0} → ${getBudgetSpent('Other', 'SGD', M1)}`);
      ok(near(sg0.net - sg1.net, 300), 'B-36: ...and SGD Net falls by exactly S$300', `${sg0.net} → ${sg1.net}`);
      const hero2 = heroText();
      ok(/[−-]S\$300\.00 balance correction/.test(hero2), 'B-36: Net shows "−S$300.00 balance correction"', hero2.slice(0, 400));
      ok(near(trend('SGD', 'expense'), te0), 'B-36: Analytics spending (SGD) leaves it out', `${te0} → ${trend('SGD', 'expense')}`);
      const ss1 = sec('SGD');
      ok(near(sumAmt(ss1.spending), sumAmt(ss0.spending)) && near((ss1.moneyOut || 0) - (ss0.moneyOut || 0), 300), 'B-36: the statement leaves it out of spending but keeps it in Money out',
         `spending ${sumAmt(ss0.spending)} → ${sumAmt(ss1.spending)}, out ${ss0.moneyOut} → ${ss1.moneyOut}`);
      ok(/Balance correction, not income or spending/.test(dayTotalHTML(state.transactions.filter(t => t.date === D))), 'B-36: the day total shows the correction as its own figure');
      openStatement(M1); await wait(20);
      const stw = openText();
      ok(/Market gains/.test(stw) && /Balance corrections/.test(stw) && /Market gains and losses, and balance corrections, are in Net but not in income or spending\./.test(stw),
         'B-36: the statement window lists "Market gains" and "Balance corrections", with the note under the summary', stw.slice(0, 300));
      document.querySelectorAll('.modal-backdrop.open').forEach(m => m.classList.remove('open'));

      // Old corrections: recognised read-only, by all three marks.
      const ocbc = state.accounts.find(a => a.name === 'OCBC Savings') || dbs;
      const sg2 = st('SGD'), oth2 = getBudgetSpent('Other', 'SGD', M1);
      const old = addTxn({ date: M1 + '-11', type: 'expense', category: 'Other', amount: 120, currency: 'SGD', account: ocbc.name, description: ' Balance correction ', notes: 'Balance updated to S$1,234.00' });
      addTxn({ date: M1 + '-12', type: 'income', category: 'Other', amount: 45, currency: 'SGD', account: ocbc.name, description: 'Balance correction', notes: 'Balance updated to S$1,279.00' });
      const sg3 = st('SGD');
      ok(near(sg3.exp, sg2.exp) && near(sg3.inc, sg2.inc) && near(getBudgetSpent('Other', 'SGD', M1), oth2),
         'B-36: an old correction (Other, "Balance correction", notes "Balance updated to …") is neither spending nor income, nor in the Other budget',
         `exp ${sg2.exp} → ${sg3.exp}, inc ${sg2.inc} → ${sg3.inc}, Other ${oth2} → ${getBudgetSpent('Other', 'SGD', M1)}`);
      ok(near(sg3.net - sg2.net, 45 - 120), 'B-36: ...Net still moves by it (−S$75)', `${sg2.net} → ${sg3.net}`);
      ok(old.category === 'Other' && old.description === ' Balance correction ', 'B-36: ...and the old row is not rewritten');
      [['Other', 'Balance correction', 'fixed by hand', 7], ['Food & Drink', 'Balance correction', 'Balance updated to S$9.00', 11],
       ['Other', 'Balance correction for cafe', 'Balance updated to S$9.00', 13], ['Other', 'Balance correction', 'balance updated to S$9.00', 17]]
        .forEach(([category, description, notes, amount]) => addTxn({ date: M1 + '-13', type: 'expense', category, amount, currency: 'SGD', account: ocbc.name, description, notes }));
      ok(near(st('SGD').exp - sg3.exp, 48), 'B-36: rows that only look like old corrections still count as spending (S$48)', `${sg3.exp} → ${st('SGD').exp}`);

      // Running high never flags Gain/Loss.
      const bin = addAcc('QA Coins', 'Crypto', 'USDT', 1000);
      let m = M1;
      for (let i = 0; i < 3; i++) { m = prevMonthKey(m); addTxn({ date: m + '-15', type: 'expense', category: 'Gain/Loss', amount: 10, currency: 'USDT', account: bin.name, description: 'Market loss', notes: 'Balance updated to USDT 990.00' }); }
      addTxn({ date: M1 + '-05', type: 'expense', category: 'Gain/Loss', amount: 400, currency: 'USDT', account: bin.name, description: 'Market loss', notes: 'Balance updated to USDT 590.00' });
      const highs = pfmtSpendTrends(state.transactions, M1, pfmtDaysInMonth(M1), state.currency).map(x => x.category + ' ' + x.currency);
      ok(!highs.some(x => /^Gain\/Loss /.test(x)), 'B-36: running high never flags Gain/Loss', highs.join(', ') || 'none');

      // Monthly In & Out: Market and Corrections columns, only when present.
      showView('analytics'); if (typeof renderAnalytics === 'function') renderAnalytics(); await wait(20);
      const mio = $$('.panel').find(p => /Monthly In & Out/.test(txt(p.querySelector('.panel-title'))));
      const heads = mio ? $$('th, [role="columnheader"], .mio-h, .mio-head', mio).map(txt).join(' | ') : '';
      ok(/\bMarket\b/.test(heads) && /\bCorrections\b/.test(heads), 'B-36: Monthly In & Out has "Market" and "Corrections" columns when there are any', heads.slice(0, 300) || (mio ? txt(mio).slice(0, 200) : 'no panel'));
    }, '1b');

    // A market loss on its own.
    await section('B-36 loss', async () => {
      state.currency = 'SGD'; state.reviewMonth = state.filterMonth = M1;
      const ken = addAcc('KenTrade', 'Investment', 'MYR', 5000);
      renderAll();
      const my0 = curStats('MYR', state.transactions, M1);
      const l = await updateBalance(ken, 4900, M1 + '-28');
      const my1 = curStats('MYR', state.transactions, M1);
      ok(l.row && l.row.category === 'Gain/Loss' && l.row.type === 'expense' && near(l.row.amount, 100), '(set-up) the loss is a Gain/Loss row of RM100', l.row && JSON.stringify(l.row));
      ok(near(my1.exp, my0.exp) && near(my0.net - my1.net, 100), 'B-36: a RM100 market loss leaves MYR spending unchanged and lowers Net by RM100', `exp ${my0.exp} → ${my1.exp}, net ${my0.net} → ${my1.net}`);
      const h = heroText();
      ok(/[−-]RM100\.00 market loss/.test(h), 'B-36: Net shows "−RM100.00 market loss"', h.slice(0, 400));
    }, '1b');

    // ── B-14 · Year in review "Kept" follows the savings rate rule ───────────
    await section('B-14', async () => {
      state.currency = 'SGD';
      const Y = +M1.slice(0, 4), d = M1 + '-10';
      state.transactions = []; state.budgets = []; state.goals = []; state.bills = [];
      state.accounts = [{ id: 'qa-dbs', name: 'DBS Checking', type: 'Savings', institution: 'DBS', balance: 5000, currency: 'SGD', icon: '' },
                        { id: 'qa-may', name: 'Maybank', type: 'Savings', institution: 'Maybank', balance: 5000, currency: 'MYR', icon: '' },
                        { id: 'qa-bin', name: 'Binance', type: 'Crypto', institution: 'Binance', balance: 1000, currency: 'USDT', icon: '' }];
      addTxn({ date: d, type: 'income', category: 'Salary', amount: 1000, currency: 'SGD', account: 'DBS Checking', description: 'Pay' });
      addTxn({ date: d, type: 'expense', category: 'Food & Drink', amount: 300, currency: 'SGD', account: 'DBS Checking', description: 'Food' });
      addTxn({ date: d, type: 'income', category: 'Salary', amount: 522, currency: 'MYR', account: 'Maybank', description: 'Part-time pay' });
      addTxn({ date: d, type: 'expense', category: 'Rental', amount: 3026, currency: 'MYR', account: 'Maybank', description: 'Rent' });
      addTxn({ date: d, type: 'income', category: 'Investment', amount: 17, currency: 'USDT', account: 'Binance', description: 'Staking reward' });
      addTxn({ date: d, type: 'income', category: 'Gain/Loss', amount: 805, currency: 'USDT', account: 'Binance', description: 'Market gain', notes: 'Balance updated to USDT 1,805.00' });
      addTxn({ date: d, type: 'expense', category: 'Other', amount: 337.86, currency: 'USDT', account: 'Binance', description: 'Card spend' });
      renderAll(); openYearReview(Y); await wait(20);
      const tile = (cur, label) => { const s = $$('#year-body .yr-cur').find(x => txt(x.querySelector('.yr-cur-h')) === cur);
        const t = s && $$('.yr-tile', s).find(x => txt(x.querySelector('.yr-tile-l')) === label); return t ? txt(t.querySelector('.yr-tile-v')) : '(none)'; };
      ok(tile('SGD', 'Kept') === '70.0%', '(control) SGD S$1,000 in, S$300 spent: Kept 70.0%', tile('SGD', 'Kept'));
      ok(tile('MYR', 'Kept') === 'N/A', 'B-14: MYR RM522 in, RM3,026 spent: Kept is N/A, not −479.7%', tile('MYR', 'Kept'));
      ok(tile('USDT', 'Kept') === 'N/A', 'B-14: USDT 17 income (805 market gain left out), 337.86 spent: Kept is N/A, not −1,887.4%', tile('USDT', 'Kept'));
      ok(/(^|[^\d,])17\.00\b/.test(tile('USDT', 'Income')), 'B-14/B-36: Year in review USDT income is 17.00, without the market gain', tile('USDT', 'Income'));
    }, '1b');

    // ── B-37 · "Investment costs": the label ─────────────────────────────────
    await section('B-37 label', async () => {
      state.currency = 'SGD'; state.reviewMonth = state.filterMonth = M1;
      addAcc('KenTrade', 'Investment', 'MYR', 10000); addAcc('MooMoo', 'Investment', 'SGD', 1000);
      const D = M1 + '-06';
      const fee = addTxn({ date: D, type: 'expense', category: 'Investment', amount: 12, currency: 'MYR', account: 'Maybank', description: 'Platform fee' });
      const div = addTxn({ date: D, type: 'income', category: 'Investment', amount: 40, currency: 'MYR', account: 'Maybank', description: 'Dividend' });
      addTxn({ date: D, type: 'expense', category: 'Investment', amount: 400, currency: 'SGD', account: 'DBS Checking', description: 'Buy ETF', transferGroup: 'ag_qa37' });
      addTxn({ date: D, type: 'asset', category: 'Investment', amount: 400, currency: 'SGD', account: 'MooMoo', description: 'Buy ETF', transferGroup: 'ag_qa37' });
      fillTransferPeers(); renderAll();
      showView('transactions'); renderTransactions(); await wait(10);
      const tagged = $$('#view-transactions .txn-row').filter(r => /Investment costs/.test(txt(r))).map(r => r.dataset.tid);
      ok(tagged.length === 1 && tagged[0] === String(fee.id), 'B-37: in Transactions only the Expense + Investment row reads "Investment costs" (not the dividend, not the purchase)', tagged.join(', ') || 'none');
      const divRow = txt($(`#view-transactions .txn-row[data-tid="${div.id}"]`));
      ok(/Investment/.test(divRow) && !/Investment costs/.test(divRow), 'B-37: the dividend still reads "Investment"', divRow.slice(0, 150));
      ok(state.transactions.filter(t => t.category === 'Investment').length === 4, 'B-37: stored categories stay "Investment" (label only)');
      openTxnModal(); setType('expense', $('#tab-expense')); await wait(5);
      const optE = $$('#txn-cat option').find(o => o.value === 'Investment');
      ok(optE && /Investment costs/.test(txt(optE)), 'B-37: the Expense category list shows "Investment costs" (the value stays Investment)', optE && txt(optE));
      setType('income', $('#tab-income')); await wait(5);
      const optI = $$('#txn-cat option').find(o => o.value === 'Investment');
      ok(!optI || !/Investment costs/.test(txt(optI)), 'B-37: the Income list keeps "Investment"', optI && txt(optI));
      closeTxnModal();
      const fo = $$('#filter-cat option').filter(o => /Invest/.test(o.value + txt(o)));
      ok(fo.length === 1 && fo[0].value === 'Investment' && /Investment · Investment costs/.test(txt(fo[0])), 'B-37: the category filter has one entry, "Investment · Investment costs", with the stored value',
         fo.map(o => `${o.value}=${txt(o)}`).join(' | '));
      state.budgets.push({ id: 'qa-b37', category: 'Investment', currency: 'MYR', amount: 100, alertAmount: 0 });
      state.budgetCur = 'MYR'; showView('budgets'); renderBudgets(); await wait(5);
      const card = $$('#budget-list .budget-item').find(x => x.dataset.cat === 'Investment');
      ok(card && /Investment costs/.test(txt(card)), 'B-37: the budget card reads "Investment costs"', card ? txt(card).slice(0, 120) : 'no card');
      ok(near(getBudgetSpent('Investment', 'MYR', M1), 12), 'B-37: ...and still counts the RM12 fee', getBudgetSpent('Investment', 'MYR', M1));
    }, '1b');

    // ── B-37 · The form question ─────────────────────────────────────────────
    await section('B-37 form', async () => {
      state.currency = 'SGD';
      addAcc('MooMoo', 'Investment', 'SGD', 1000); addAcc('KenTrade', 'Investment', 'MYR', 10000);
      renderAll();
      const Q = /Is this money going into your own investment account\?/;
      const asked = () => $$('#txn-modal *').some(e => !e.children.length && Q.test(e.textContent) && shown(e));
      const pickCat = v => { setSelectVal('txn-cat', v); $('#txn-cat').dispatchEvent(new Event('change', { bubbles: true })); };
      const D = M1 + '-05';
      openTxnModal(); setType('expense', $('#tab-expense'));
      $('#txn-account').value = 'DBS Checking'; onTxnAccountChange();
      $('#txn-amount').value = '1000'; $('#txn-date').value = D; $('#txn-notes').value = 'monthly top-up'; $('#txn-desc').value = 'Top up';
      pickCat('Food & Drink'); await wait(5);
      ok(!asked(), '(control) no question for other categories');
      pickCat('Investment'); await wait(5);
      ok(asked(), 'B-37: Expense + Investment costs asks "Is this money going into your own investment account?"');
      const yes = button($('#txn-modal'), /^Yes, make it a transfer$/);
      ok(!!yes, 'B-37: ...with a "Yes, make it a transfer" button');
      if (yes) { yes.click(); await wait(10); }
      ok(state.currentType === 'transfer', 'B-37: Yes switches the form to Transfer', state.currentType);
      ok($('#txn-amount').value === '1000' && $('#txn-date').value === D && $('#txn-account').value === 'DBS Checking' && $('#txn-notes').value === 'monthly top-up',
         'B-37: ...keeping the amount, date, From and note', `${$('#txn-amount').value} ${$('#txn-date').value} ${$('#txn-account').value} "${$('#txn-notes').value}"`);
      ok($('#txn-to-account').value === 'MooMoo', 'B-37: ...with MooMoo in To (an investment account in From\'s currency first)', $('#txn-to-account').value);
      closeTxnModal();
      openTxnModal(); setType('expense', $('#tab-expense')); pickCat('Investment'); await wait(5);
      const no = button($('#txn-modal'), /^No, it[’']s a cost$/);
      ok(!!no, 'B-37: ...and a "No, it\'s a cost" button');
      if (no) { no.click(); await wait(5); }
      ok(no && state.currentType === 'expense' && !asked(), 'B-37: No keeps it an expense and hides the question', state.currentType);
      closeTxnModal();
      openTxnModal(); setType('expense', $('#tab-expense')); $('#txn-account').value = 'Maybank'; onTxnAccountChange(); pickCat('Investment');
      $('#txn-amount').value = '12'; $('#txn-desc').value = 'Platform fee QA'; $('#txn-date').value = D;
      await saveTransaction(); await wait(10);
      const saved = state.transactions.find(t => t.description === 'Platform fee QA');
      ok(saved && saved.type === 'expense' && saved.category === 'Investment', '(control) never forced: Save works without an answer', saved && JSON.stringify(saved).slice(0, 160));
      openTxnModal(); setType('income', $('#tab-income')); pickCat('Investment'); await wait(5);
      ok(!asked(), '(control) no question on Income (dividends)');
      closeTxnModal();
      state.accounts = state.accounts.filter(a => a.type !== 'Investment' && a.type !== 'Crypto'); renderAll();
      openTxnModal(); setType('expense', $('#tab-expense')); pickCat('Investment'); await wait(5);
      ok(!asked(), '(control) with no investment or crypto account, no question');
      closeTxnModal();
    }, '1b');

    // ── B-37 · Data check: expenses that may be top-ups ──────────────────────
    // One fresh book per case: the seed's own accounts plus what the case needs.
    async function dataCheckText(build) {
      reset(); state.currency = 'SGD'; state.reviewMonth = state.filterMonth = M1;
      await build();
      renderAll(); openDataCheck(); await wait(10);
      const s = txt($('#datacheck-modal'));
      closeDataCheck();
      return s;
    }
    await section('B-37 data check', async () => {
      const d1 = M1 + '-02';
      const ken = bal => addAcc('KenTrade', 'Investment', 'MYR', bal);
      const spend = (description, amount, currency, account, category, date = d1) => addTxn({ date, type: 'expense', category, amount, currency, account, description });
      let s = await dataCheckText(() => { ken(10000); spend('Top up KenTrade', 1000, 'SGD', 'DBS Checking', 'Investment', M1 + '-03'); });
      ok(/Top up KenTrade/.test(s) && /Mentions your account KenTrade\./.test(s), 'B-37 (a): "Top up KenTrade" S$1,000 from DBS is listed: "Mentions your account KenTrade."', s.slice(0, 300));
      s = await dataCheckText(() => { ken(10000); spend('Moomoo deposit', 2000, 'MYR', 'Maybank', 'Investment'); });
      ok(/Moomoo deposit/.test(s) && /Says [“"]deposit[”"] in an Investment expense\./.test(s), 'B-37 (b): "Moomoo deposit" RM2,000 is listed: Says “deposit” in an Investment expense.', s.slice(0, 300));
      s = await dataCheckText(async () => { const k = ken(10000); spend('Fund', 5000, 'MYR', 'Maybank', 'Investment'); await updateBalance(k, 14950, addDaysStr(d1, 28)); });
      ok(/Your next update on KenTrade, 28 days later, gained RM4,950\.00, which matches this RM5,000\.00 with a [−-]0\.33% market move\./.test(s),
         'B-37 (c): "Fund" RM5,000, then a RM4,950 gain 28 days later on KenTrade (RM10,000): listed at −0.33%', s.slice(0, 400));
      s = await dataCheckText(async () => { const k = ken(50000); spend('Deposit', 5000, 'MYR', 'Maybank', 'Other'); await updateBalance(k, 55550, addDaysStr(d1, 10)); });
      ok(/gained RM5,550\.00, which matches this RM5,000\.00 with a \+1\.00% market move/.test(s), 'B-37 (c): KenTrade RM50,000, "Deposit" RM5,000 (Other), a RM5,550 gain: listed at +1.00%', s.slice(0, 400));
      s = await dataCheckText(async () => { const k = ken(0); spend('Fund', 5000, 'MYR', 'Maybank', 'Investment'); await updateBalance(k, 4800, addDaysStr(d1, 7)); });
      ok(/gained RM4,800\.00, which matches this RM5,000\.00 with a [−-]4\.00% market move/.test(s), 'B-37 (c): a new KenTrade, "Fund" RM5,000, a RM4,800 gain: listed at −4.00%', s.slice(0, 400));
      s = await dataCheckText(async () => { const k = ken(10000); spend('Fund', 5000, 'MYR', 'Maybank', 'Investment'); await updateBalance(k, 14950, d1); });
      ok(/Your next update on KenTrade, the same day, gained RM4,950\.00/.test(s), 'B-37 (c): an update the same day reads "the same day"', s.slice(0, 400));
      s = await dataCheckText(async () => { const k = ken(0); spend('Fund A', 5000, 'MYR', 'Maybank', 'Investment'); spend('Fund B', 4990, 'MYR', 'Maybank', 'Investment', addDaysStr(d1, 1)); await updateBalance(k, 4950, addDaysStr(d1, 10)); });
      ok(/Fund B/.test(s) && !/Fund A/.test(s), 'B-37 (c): one gain explains one expense, the closest fit (RM4,990, not RM5,000, for a RM4,950 gain)', s.slice(0, 400));
      const none = async (label, build, desc) => { const t = await dataCheckText(build); ok(!t.includes(desc), `B-37: not listed: ${label}`, t.slice(0, 300)); };
      await none('"EZ-Link Top-Up" S$20 (Transport)', () => { ken(10000); spend('EZ-Link Top-Up', 20, 'SGD', 'DBS Checking', 'Transport'); }, 'EZ-Link Top-Up');
      await none('"KenTrade platform fee" RM12, booked on KenTrade', () => { ken(10000); spend('KenTrade platform fee', 12, 'MYR', 'KenTrade', 'Investment'); }, 'KenTrade platform fee');
      await none('"Crypto course" RM300 (Education), with an account named "Crypto"', () => { addAcc('Crypto', 'Crypto', 'MYR', 500); spend('Crypto course', 300, 'MYR', 'Maybank', 'Education'); }, 'Crypto course');
      await none('"Fund" RM5,000 with a RM2,000 gain (−60%)', async () => { const k = ken(0); spend('Fund', 5000, 'MYR', 'Maybank', 'Investment'); await updateBalance(k, 2000, addDaysStr(d1, 10)); }, 'Fund');
      await none('"Groceries" RM200 before a RM900 KenTrade gain', async () => { const k = ken(10000); spend('Groceries', 200, 'MYR', 'Maybank', 'Food & Drink'); await updateBalance(k, 10900, addDaysStr(d1, 5)); }, 'Groceries');
      await none('an SGD expense explained only by an MYR gain', async () => { const k = ken(0); spend('Fund SGD', 5000, 'SGD', 'DBS Checking', 'Investment'); await updateBalance(k, 4950, addDaysStr(d1, 10)); }, 'Fund SGD');
      await none('a gain 36 days later', async () => { const k = ken(0); spend('Fund late', 5000, 'MYR', 'Maybank', 'Investment'); await updateBalance(k, 4950, addDaysStr(d1, 36)); }, 'Fund late');
      await none('when the first update after it does not explain it', async () => { const k = ken(0); spend('Fund first', 5000, 'MYR', 'Maybank', 'Investment');
        await updateBalance(k, 10, addDaysStr(d1, 3)); await updateBalance(k, 4960, addDaysStr(d1, 20)); }, 'Fund first');
    }, '1b');

    // ── B-37 · "It's a cost", Show, the banner and the Settings row ─────────
    await section('B-37 cost', async () => {
      state.currency = 'SGD'; state.reviewMonth = state.filterMonth = M1;
      addAcc('KenTrade', 'Investment', 'MYR', 10000);
      const r = addTxn({ date: M1 + '-03', type: 'expense', category: 'Investment', amount: 1000, currency: 'SGD', account: 'DBS Checking', description: 'Top up KenTrade' });
      const r2x = addTxn({ date: M1 + '-04', type: 'expense', category: 'Investment', amount: 2000, currency: 'MYR', account: 'Maybank', description: 'Moomoo deposit' });
      state.userId = UID;
      renderAll(); showView('transactions'); await wait(10);
      const seen = document.body.innerText.replace(/\s+/g, ' ');   // what is drawn (textContent would also read this script)
      ok(/2 expenses may be top-ups\./.test(seen), 'B-37: the banner says "2 expenses may be top-ups."', (seen.match(/[^.]{0,60}top-up[^.]{0,60}/) || ['none'])[0]);
      const calls0 = window.__sb.calls.length;
      openDataCheck(); await wait(10);
      const item = itemWith($('#datacheck-modal'), /Top up KenTrade/);
      const cost = item && button(item, /^It[’']s a cost, don[’']t ask again$/);
      ok(!!cost, 'B-37: a listed row offers "It\'s a cost, don\'t ask again"', item ? txt(item).slice(0, 200) : 'not listed');
      if (cost) { cost.click(); await wait(10); }
      await flushOutbox();
      ok(cost && !txt($('#datacheck-modal')).includes('Top up KenTrade'), 'B-37: ...which takes it off the list');
      ok(r.type === 'expense' && r.category === 'Investment' && r.amount === 1000, 'B-37: ...changes nothing in the row');
      const writes = window.__sb.calls.slice(calls0).filter(c => c.op !== 'select' && c.table === 'transactions');
      ok(!writes.length && !(state.outbox || []).some(o => o.table === 'transactions'), 'B-37: ...and sends nothing (it stays on this device until L-09)', JSON.stringify(writes).slice(0, 200));
      closeDataCheck(); saveState(); loadState(); renderAll();
      openDataCheck(); await wait(10);
      ok(cost && !txt($('#datacheck-modal')).includes('Top up KenTrade'), 'B-37: after a reload it is still not listed');
      const show = (() => { const it = itemWith($('#datacheck-modal'), /Moomoo deposit/); return it && button(it, /^Show$/); })();
      ok(!!show, 'B-37: a listed row has a "Show" link');
      if (show) { show.click(); await wait(50); }
      const found = $(`#view-transactions .txn-row[data-tid="${r2x.id}"]`);
      ok(show && !$('#datacheck-modal').classList.contains('open') && shown(found), 'B-37: Show closes Data check and finds the row in Transactions');
      closeDataCheck();
      const dev = await backupDevice();
      ok((dev.cost_confirmed || []).map(String).includes(String(r.id)), 'B-37: the backup\'s device block holds cost_confirmed with that row', JSON.stringify(dev).slice(0, 200));
      showView('settings'); setSettingsGroup('data'); await wait(10);
      const row = $$('#view-settings .setting-row').find(x => /^Data check/.test(txt(x.querySelector('.setting-label'))));
      ok(row && /Transfers that don.t pair up, expenses that may be top-ups, and budget alerts that look wrong/.test(txt(row)), 'B-37 (Q5): Settings › Data & backup has a "Data check" row', row ? txt(row).slice(0, 200) : 'none');
      const now = row && button(row, /^Check now$/);
      if (now) { now.click(); await wait(10); }
      ok(now && $('#datacheck-modal').classList.contains('open'), 'B-37 (Q5): its "Check now" opens Data check');
      closeDataCheck();
    }, '1b');

    // ── Data check words with nothing to look at ─────────────────────────────
    await section('Data check', async () => {
      state.transactions = state.transactions.filter(t => t.transferGroup || t.type !== 'expense' || t.category !== 'Investment');
      state.budgets.forEach(b => { if (Number(b.alertAmount) === 80) b.alertAmount = 0; });
      renderAll(); openDataCheck(); await wait(10);
      const s = txt($('#datacheck-modal'));
      ok(/Rows that may need a second look\. Nothing changes until you choose\./.test(s), 'B-37: the Data check intro reads "Rows that may need a second look. Nothing changes until you choose."', s.slice(0, 200));
      ok(/Nothing to check\. Transfers pair up, no expense looks like a top-up, and every budget alert looks right\./.test(s), 'B-37/B-41: with nothing to look at, it says so for all three', s.slice(0, 300));
    }, '1b');

    // ── B-41 · Old budgets carrying the bug's S$80 ───────────────────────────
    const b41 = (n, category, amount, alertAmount) => ({ id: uuid(n, 41), category, currency: 'SGD', amount, alertAmount, rollover: false });
    const B41_CATS = ['Entertainment', 'Transport', 'Shopping', 'Travel'];
    await section('B-41', async () => {
      state.currency = 'SGD'; state.reviewMonth = state.filterMonth = M0;
      const A = b41(1, 'Entertainment', 480, 80);
      state.budgets = state.budgets.filter(b => !B41_CATS.includes(b.category)).concat([A, b41(2, 'Transport', 100, 80), b41(3, 'Shopping', 480, 384), b41(4, 'Travel', 500, 400)]);
      state.userId = UID; renderAll();
      const calls0 = window.__sb.calls.length;
      openDataCheck(); await wait(10);
      const s = txt($('#datacheck-modal'));
      ok(/Entertainment: alert set to S\$80\.00 on a S\$480\.00 budget, probably from an old bug\./.test(s), 'B-41: S$80 on a S$480 budget is listed: "Entertainment: alert set to S$80.00 on a S$480.00 budget, probably from an old bug."', s.slice(0, 400));
      ok(!/Transport: alert set to/.test(s) && !/Shopping: alert set to/.test(s) && !/Travel: alert set to/.test(s), 'B-41: not listed: S$80 on S$100, S$384 on S$480, S$400 on S$500');
      const item = itemWith($('#datacheck-modal'), /Entertainment: alert set to/);
      const auto = item && button(item, /^Set to automatic \(S\$384\.00\)$/), keep = item && button(item, /^Keep S\$80\.00$/);
      ok(auto && keep, 'B-41: it offers "Set to automatic (S$384.00)" and "Keep S$80.00"', item ? txt(item).slice(0, 200) : 'not listed');
      await flushOutbox();
      ok(!window.__sb.calls.slice(calls0).some(c => c.op !== 'select') && !(state.outbox || []).length, '(control) opening Data check changes nothing');
      if (keep) { keep.click(); await wait(10); }
      await flushOutbox();
      ok(keep && !/Entertainment: alert set to/.test(txt($('#datacheck-modal'))), 'B-41: after "Keep S$80.00" it is off the list');
      ok(Number(state.budgets.find(b => b.id === A.id).alertAmount) === 80 && !window.__sb.calls.slice(calls0).some(c => c.table === 'budgets' && c.op !== 'select'), 'B-41: ...the alert stays S$80 and nothing is sent');
      closeDataCheck(); saveState(); loadState(); renderAll();
      openDataCheck(); await wait(10);
      ok(keep && !/Entertainment: alert set to/.test(txt($('#datacheck-modal'))), 'B-41: ...and it does not come back after a reload');
      closeDataCheck();
      const dev = await backupDevice();
      ok((dev.alert_kept || []).map(String).includes(String(A.id)), 'B-41: the backup\'s device block holds alert_kept with that budget', JSON.stringify(dev).slice(0, 200));
    }, '1b');
    await section('B-41 automatic', async () => {
      state.currency = 'SGD'; state.reviewMonth = state.filterMonth = M0;
      const A = b41(1, 'Entertainment', 480, 80);
      state.budgets = state.budgets.filter(b => !B41_CATS.includes(b.category)).concat([A]);
      state.transactions = state.transactions.filter(t => t.category !== 'Entertainment');
      state.userId = UID; renderAll();
      openDataCheck(); await wait(10);
      const item = itemWith($('#datacheck-modal'), /Entertainment: alert set to/);
      const auto = item && button(item, /^Set to automatic \(S\$384\.00\)$/);
      const calls0 = window.__sb.calls.length;
      if (auto) { auto.click(); await wait(10); }
      await flushOutbox();
      const ups = window.__sb.calls.slice(calls0).filter(c => c.op !== 'select');
      ok(auto && ups.length === 1 && ups[0].table === 'budgets' && ups[0].op === 'update' && ups[0].patch && ups[0].patch.alert_amount === 0
         && Object.keys(ups[0].patch).every(k => k === 'alert_amount' || k === 'updated_at') && JSON.stringify(ups[0].filters).includes(A.id),
         'B-41: "Set to automatic" sends exactly one update, alert_amount 0, for that budget', JSON.stringify(ups.map(c => [c.table, c.op, c.patch, c.filters])).slice(0, 300));
      const a = state.budgets.find(b => b.id === A.id);
      ok(a && Number(a.alertAmount) === 0, 'B-41: ...and stores 0 (automatic)', a && a.alertAmount);
      const lvl = amount => { const x = pfmtBudgetAlerts([a], [{ id: 'b41-x', date: M0 + '-01', type: 'expense', category: 'Entertainment', amount, currency: 'SGD', account: 'DBS Checking', description: 'Concert' }], M0, 'SGD')[0]; return x ? x.level : 'none'; };
      ok(lvl(383.99) === 'none' && lvl(384) === 'near', 'B-41: ...after which it warns at 80% of the limit (S$384), not at S$80', `${lvl(80)} / ${lvl(383.99)} / ${lvl(384)}`);
      closeDataCheck();
    }, '1b');

    // ── Q10 · A blank alert is automatic ─────────────────────────────────────
    await section('Q10', async () => {
      state.currency = 'SGD'; state.reviewMonth = state.filterMonth = M0;
      // The placeholder shows in full: its text is no wider than the box.
      const fit = el => { const cs = getComputedStyle(el), c = document.createElement('canvas').getContext('2d');
        c.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        // The text space is the box less its borders and padding. (In Chromium an
        // input's clientWidth already leaves the padding out, so it can't be used
        // here; QA's screenshot at 320px confirmed this measure.)
        const px = k => parseFloat(cs[k]) || 0;
        const w = c.measureText(el.placeholder).width, box = el.offsetWidth - px('borderLeftWidth') - px('borderRightWidth') - px('paddingLeft') - px('paddingRight');
        return { ok: el.offsetWidth > 0 && w <= box + 0.5, text: el.placeholder, w: Math.ceil(w), box: Math.floor(box) }; };
      const amt = v => { $('#budget-amount').value = v; $('#budget-amount').dispatchEvent(new Event('input', { bubbles: true })); };
      const hint = () => txt($('#budget-alert-hint'));
      const box = () => $('#budget-alert');
      // At 390px and on a laptop the figure is in the box (PLAN Q10). Below
      // that the box may fall back to "Auto (80%)" when the figure would not
      // fit, as long as the hint names it; nothing is ever cut off.
      const small = innerWidth < 360;
      const inBox = (want, short, figure) => { const f = fit(box());
        return { ok: f.ok && (box().placeholder === want || (small && box().placeholder === short && hint().includes(figure))), f, hint: hint() }; };
      openBudgetModal(); setSelectVal('budget-cat', 'Bills'); $('#budget-currency').value = 'SGD'; $('#budget-currency').dispatchEvent(new Event('change', { bubbles: true }));
      amt(''); await wait(5);
      ok(box().placeholder === 'Auto (80%)', 'Q10: with no limit typed, the alert box says "Auto (80%)"', box().placeholder);
      ok(hint() === 'Leave blank for automatic: 80% of the limit. Or type an amount.', 'Q10: ...and the hint "Leave blank for automatic: 80% of the limit. Or type an amount."', hint());
      amt('1000'); await wait(5);
      const f1 = inBox('Auto · 800.00 (80%)', 'Auto (80%)', 'S$800.00');
      ok(f1.ok, `Q10: with S$1,000 typed the box shows "Auto · 800.00 (80%)" in full at ${innerWidth}px${small ? ' (or "Auto (80%)" with the figure in the hint)' : ''}`, JSON.stringify(f1));
      ok(hint() === 'Leave blank for automatic: 80% of the limit, S$800.00 this month. Or type an amount.', 'Q10: ...and the hint names S$800.00 this month', hint());
      amt('15432'); await wait(5);
      const want2 = box().placeholder.includes(',') ? 'Auto · 12,345.60 (80%)' : 'Auto · 12345.60 (80%)';
      const f2 = inBox(want2, 'Auto (80%)', '12,345.60');
      ok(f2.ok, `Q10: "Auto · 12,345.60 (80%)" shows in full at ${innerWidth}px${small ? ' (or the short form)' : ''}`, JSON.stringify(f2));
      amt('1000');
      await saveBudget(); await wait(20);
      const nb = state.budgets.find(b => b.category === 'Bills' && b.currency === 'SGD');
      ok(nb && Number(nb.alertAmount) === 0, 'Q10: a new budget with the alert left blank stores 0 (automatic), not 800', nb && nb.alertAmount);
      state.budgets.push({ id: 'q10-e', category: 'Gifts', currency: 'SGD', amount: 500, alertAmount: 300, rollover: false });
      openBudgetModal('q10-e'); await wait(5);
      ok(box().value === '300', '(control) editing a budget shows its stored alert (300)', box().value);
      box().value = ''; await saveBudget(); await wait(20);
      ok(Number(state.budgets.find(b => b.id === 'q10-e').alertAmount) === 0, 'Q10: clearing the box and saving stores 0', state.budgets.find(b => b.id === 'q10-e').alertAmount);
      state.budgets.push({ id: 'q10-r', category: 'Travel', currency: 'SGD', amount: 400, alertAmount: 0, rollover: true });
      state.transactions = state.transactions.filter(t => !(t.category === 'Travel' && (t.currency || 'SGD') === 'SGD' && (t.date.startsWith(M1) || t.date.startsWith(M0))));
      addTxn({ date: M1 + '-10', type: 'expense', category: 'Travel', amount: 100, currency: 'SGD', account: 'DBS Checking', description: 'Bus pass' });
      ok(getBudgetLimit(state.budgets.find(b => b.id === 'q10-r'), M0) === 700, '(set-up) S$400 with S$300 rolled over makes a S$700 limit', getBudgetLimit(state.budgets.find(b => b.id === 'q10-r'), M0));
      openBudgetModal('q10-r'); await wait(5);
      const f4 = inBox('Auto · 560.00 (80%)', 'Auto (80%)', 'S$560.00');
      ok(f4.ok, 'Q10: S$400 + S$300 rolled over shows "Auto · 560.00 (80%)" (nit 4: roll over included)', JSON.stringify(f4));
      ok(hint() === 'Leave blank for automatic: 80% of the limit, S$560.00 this month with roll over. Or type an amount.', 'Q10: ...and the hint says "with roll over"', hint());
      closeBudgetModal();
      state.language = 'zh'; applyLanguage();
      openBudgetModal(); setSelectVal('budget-cat', 'Bills'); amt('1000'); await wait(5);
      const f3 = inBox('自动 · 800.00（80%）', '自动（80%）', 'S$800.00');
      ok(f3.ok, `Q10: in Chinese the box shows "自动 · 800.00（80%）" in full at ${innerWidth}px${small ? ' (or "自动（80%）")' : ''}`, JSON.stringify(f3));
      ok(hint() === '留空即为自动：限额的 80%，本月为 S$800.00。也可以输入金额。', 'Q10: ...and the Chinese hint', hint());
      closeBudgetModal();
      state.language = 'en'; applyLanguage();
    }, '1b');

    // ── Nit 5 · Complete backup names your notes ─────────────────────────────
    await section('Nit 5', async () => {
      const row = () => $$('#view-settings .setting-row').find(r => r.querySelector('[onclick*="exportFullBackup"]'));
      showView('settings'); setSettingsGroup('data'); await wait(5);
      // Worded as wave 1 has it (D-27, wave1-specs.md §3b): still naming your notes.
      ok(row() && txt(row()).includes('Saves everything to this device in one file: accounts, transactions, budgets, bills, goals, categories, your notes and your profile.'),
         'Nit 5: Complete backup reads "Saves everything to this device in one file: … your notes and your profile."', row() && txt(row()).slice(0, 200));
      state.language = 'zh'; applyLanguage(); renderAll(); showView('settings'); setSettingsGroup('data'); await wait(5);
      ok(row() && txt(row()).includes('把所有内容保存到此设备上的一个文件里：账户、交易、预算、账单、目标、类别、你的备注和个人资料。'), 'Nit 5: ...and in Chinese', row() && txt(row()).slice(0, 200));
      state.language = 'en'; applyLanguage();
    }, '1b');

    // ══ Batch 2 · --fixes=2 ═════════════════════════════════════════════════
    // PLAN.md Batch 2: B-08 to B-13, B-15, B-16, B-39 and B-40, with the PM's
    // rulings of 2026-12-08 (B-10: the raise case waits for L-10; B-11: a
    // matching payment wins; B-13: only a changed amount is rounded). Each B-
    // check fails on da19fad (run.js --fixes=2 --rev=da19fad) and passes once
    // Batch 2 is in; "(as today)" and "(control)" checks pass on both.
    const T = localDateStr(), dayN = n => addDaysStr(T, n);
    const monthsBack = n => { let m = M0; for (let i = 0; i < n; i++) m = prevMonthKey(m); return m; };
    const fresh = () => {
      Object.assign(state, { currency: 'SGD', transactions: [], budgets: [], goals: [], bills: [], notes: [], balancesMasked: false, filterMonth: M0, reviewMonth: M0 });
      state.accounts = [{ id: uuid(1, 7), name: 'DBS Checking', type: 'Savings', institution: 'DBS', balance: 5000, currency: 'SGD', icon: '' }];
    };
    // The smallest shown element whose text matches re.
    const textShown = (root, re) => $$('*', root || document.body).some(e => re.test(e.textContent) && shown(e) && ![...e.children].some(c => re.test(c.textContent)));
    // A signed-in device loading these budgets and bills from the server, so
    // created_at goes through the app's own load (B-10, B-11).
    async function loadWith({ budgets = [], bills = [] }) {
      await loadFromServer({
        transactions: state.transactions.map((t, i) => Object.assign(asServerTxn(t), { id: uuid(i + 1, 8) })),
        accounts: state.accounts.map(asServerAcc),
        budgets: budgets.map((b, i) => Object.assign({ id: uuid(i + 1, 9), user_id: UID, spent: 0, alert_amount: 0, currency: 'SGD', rollover: false, period_start: null, period_end: null }, b)),
        bills: bills.map((b, i) => Object.assign({ id: uuid(i + 1, 10), user_id: UID, currency: 'SGD', category: 'Bills', account: null, amount_varies: false, is_active: true, notes: '' }, b)),
        goals: [], notes: [], backups: [], preferences: [] });
    }

    // ── B-08 · Next 14 days: each repeat date, and a bill-and-repeat pair once ──
    await section('B-08', async () => {
      fresh();
      // Netflix 8–13 days ahead, on a day every month has.
      const nf = [8, 9, 10, 11, 12, 13].map(dayN).find(d => +d.slice(8, 10) <= 28);
      addTxn({ date: T, type: 'expense', category: 'Food & Drink', amount: 50, currency: 'SGD', account: 'DBS Checking', description: 'Grocery delivery',
               isRecurring: true, recurringFrequency: 'weekly', nextRunDate: dayN(7) });
      addTxn({ date: prevMonthKey(nf.slice(0, 7)) + nf.slice(7), type: 'expense', category: 'Entertainment', amount: 19.98, currency: 'SGD', account: 'DBS Checking',
               description: 'Netflix', isRecurring: true, recurringFrequency: 'monthly', nextRunDate: nf });
      state.bills = [{ id: 'qa-bill-nf', name: 'Netflix', amount: 19.98, currency: 'SGD', category: 'Entertainment', account: 'DBS Checking', dueDay: +nf.slice(8, 10),
                       amountVaries: false, isActive: true, notes: '' }];
      renderAll();
      const items = upcomingItems(state.bills, state.transactions, state.notes, T, 'SGD', 14);
      const groc = items.filter(i => i.name === 'Grocery delivery').map(i => i.date);
      ok(JSON.stringify(groc) === JSON.stringify([dayN(7), dayN(14)]), `B-08: a weekly S$50 repeat shows on each of its dates in the 14 days (${dayN(7)} and ${dayN(14)})`, JSON.stringify(groc));
      const nfl = items.filter(i => /Netflix/.test(i.name));
      ok(nfl.length === 1 && nfl[0].date === nf, 'B-08: Netflix, set up as both a bill and a monthly repeat, shows once', JSON.stringify(nfl.map(i => [i.kind, i.date])));
      ok(near(upcomingDue(items).SGD || 0, 119.98), 'B-08: Next 14 days will take out S$119.98 (S$50 + S$50 + S$19.98)', JSON.stringify(upcomingDue(items)));
      const ins = dashboardInsights().map(i => String(i.html || '').replace(/<[^>]+>/g, '')).join(' | ');
      ok(/S\$119\.98 due in the next 14 days/.test(ins), 'B-08: the Dashboard insight says "S$119.98 due in the next 14 days"', ins.slice(0, 300));
      // Finance's pairing rule (handoff, Batch 2 figures gate): a bill and a
      // repeat are one payment only when the bill has no account or the
      // repeat's, and, for a bill whose amount varies, the names match. Hiding
      // a real bill is worse than counting one twice. Each case on its own,
      // "today" being the 3rd of this month.
      const D3 = M0 + '-03', on = d => M0 + '-' + String(d).padStart(2, '0'), last = d => prevMonthKey(M0) + '-' + String(d).padStart(2, '0');
      // Set up this month (v2.8, Ruling 3): on the 3rd a bill also set up last month would be late from last month,
      // which these pairing cases are not about (test/v28.test.js covers it).
      const bill = (name, amount, category, account, day, varies) => ({ id: 'qa-bill-' + (++qn), name, amount, currency: 'SGD', category, account, dueDay: day, amountVaries: !!varies, isActive: true, notes: '', createdAt: M0 + '-01' });
      const repeat = (description, amount, category, account, day) => ({ id: 'qa-t-' + (++qn), date: last(day), type: 'expense', category, amount, currency: 'SGD', account,
        description, notes: '', isRecurring: true, recurringFrequency: 'monthly', nextRunDate: on(day) });
      const up = (bills, txns) => { const it = upcomingItems(bills, txns, [], D3, 'SGD', 14); return { it, names: it.map(i => `${i.kind} ${i.name} ${i.date}`), due: upcomingDue(it).SGD || 0 }; };
      const e = up([bill('Electricity', 120, 'Bills', 'DBS Checking', 15, true)], [repeat('Internet', 100, 'Bills', 'Citi', 13)]);
      ok(e.it.length === 2 && near(e.due, 220), 'B-08: a varying Electricity bill (S$120, DBS) is not hidden behind an Internet repeat (S$100, Citi): both, S$220', `${e.names.join('; ')} = ${e.due}`);
      const f = up([bill('Electricity', 120, 'Utilities', 'DBS Checking', 15, true)], [repeat('SP Electricity', 118, 'Utilities', 'DBS Checking', 12)]);
      ok(f.it.length === 1, 'B-08: a varying bill pairs with its own repeat (same account, "SP Electricity" contains "Electricity"): shown once', f.names.join('; '));
      const g = up([bill('Netflix', 19.98, 'Entertainment', 'DBS Checking', 16)], [repeat('Netflix', 19.98, 'Entertainment', 'Citi', 16)]);
      ok(g.it.length === 2, 'B-08: a bill on DBS and a repeat on Citi are two payments, even with the same name and amount', g.names.join('; '));
      const h = up([bill('Gym', 30, 'Health', 'DBS Checking', 5)], [repeat('Gym', 30, 'Health', 'DBS Checking', 20)]);
      ok(h.it.length === 1 && h.it[0].kind === 'bill' && near(h.due, 30), 'B-08: a bill stays when its repeat\'s run that month is after the 14 days (Gym due the 5th, repeat on the 20th)', `${h.names.join('; ')} = ${h.due}`);
    }, '2');

    // ── B-09 · Analytics all-time totals equal the months added up ───────────
    await section('B-09', async () => {
      fresh();
      // Two months of one year ("September" and "October"): last month and this one, or Nov and Dec in January.
      const [A, B] = M0.slice(5) === '01' ? [prevMonthKey(M1), M1] : [M1, M0], Y = +B.slice(0, 4);
      addTxn({ date: A + '-01', type: 'income', category: 'Salary', amount: 1000, currency: 'SGD', account: 'DBS Checking', description: 'Pay' });
      addTxn({ date: A + '-03', type: 'expense', category: 'Food & Drink', amount: 100, currency: 'SGD', account: 'DBS Checking', description: 'Dinner' });
      addTxn({ date: B + '-01', type: 'expense', category: 'Food & Drink', amount: 20, currency: 'SGD', account: 'DBS Checking', description: 'Lunch' });
      addTxn({ date: B + '-01', type: 'payback', category: 'Food & Drink', amount: 60, currency: 'SGD', account: 'DBS Checking', description: 'Alex paid back' });
      renderAll(); showView('analytics'); renderAnalytics(); await wait(20);
      const mio = monthlyInOut([A, B]).byCur.SGD || {}, months = r2(((mio[A] || {}).exp || 0) + ((mio[B] || {}).exp || 0));
      const yr = yearReview(state.transactions, state.accounts, Y, T, 'SGD').byCur.SGD || {};
      const tile = txt($('#an-expense'));
      // With B-39 the second month's Food stops at S$0 (S$20 spent, S$60 back:
      // S$40 is a refund in Net), so the months add up to S$100. PLAN's S$120
      // was worked out under the old payback rule (QA question to PM, Finance).
      ok(near(months, 100) && near(yr.spent, 100), '(set-up) Monthly In & Out adds up to S$100, and Year in review says S$100', `months ${months}, year ${yr.spent}`);
      ok(/S\$100\.00/.test(tile), 'B-09: Total Expenses (all time) is S$100.00, the months added up (today S$60.00)', tile);
      const rate = txt($('#an-savings')), kept = yr.kept === null || yr.kept === undefined ? 'N/A' : yr.kept.toFixed(1) + '%';
      ok(rate.indexOf(kept) === 0 && kept === '90.0%', 'B-09: the all-time savings rate equals Year in review\'s Kept (90.0%)', `${rate} vs ${kept}`);
    }, '2');

    // ── B-10 · No roll over for a month before the budget existed ────────────
    await section('B-10', async () => {
      fresh();
      await loadWith({ budgets: [
        { category: 'Food & Drink', amount: 400, rollover: true, created_at: M0 + '-01T01:00:00+00:00' },        // "Groceries, made on 1 Dec"
        { category: 'Transport', amount: 300, rollover: true, created_at: monthsBack(13) + '-01T01:00:00+00:00' },
        { category: 'Shopping', amount: 250, rollover: false, created_at: monthsBack(13) + '-01T01:00:00+00:00' } ] });
      const g = state.budgets.find(b => b.category === 'Food & Drink'), tr = state.budgets.find(b => b.category === 'Transport'), sh = state.budgets.find(b => b.category === 'Shopping');
      ok(!!(g && tr && sh), '(set-up) the three budgets load from the server', JSON.stringify(state.budgets.map(b => [b.category, b.createdAt])));
      if (!g || !tr || !sh) return;
      ok(near(getBudgetLimit(g, M0), 400), 'B-10: S$400 made on the 1st of this month, roll over on, nothing spent last month: the limit is S$400 (today S$800)', getBudgetLimit(g, M0));
      ok(near(getBudgetLimit(tr, M0), 600), '(control) S$300 made a year ago, nothing spent last month: S$300 still rolls over (S$600)', getBudgetLimit(tr, M0));
      showView('budgets'); renderBudgets(); await wait(20);
      const card = cat => txt($$('#budget-list .budget-item').find(e => txt(e).includes(cat)));
      ok(!/rolled over/.test(card('Food & Drink')), 'B-10: the new budget\'s card shows nothing rolled over', card('Food & Drink').slice(0, 200));
      ok(/\+S\$300\.00 rolled over/.test(card('Transport')), '(control) the year-old one shows "+S$300.00 rolled over"', card('Transport').slice(0, 200));
      // Alerts use the same limit: S$330 of S$400 is near (automatic 80% = S$320).
      addTxn({ date: M0 + '-01', type: 'expense', category: 'Food & Drink', amount: 330, currency: 'SGD', account: 'DBS Checking', description: 'Groceries' });
      const al = pfmtBudgetAlerts([g], state.transactions, M0, 'SGD')[0];
      ok(al && al.level === 'near' && near(al.limit, 400), 'B-10: the alert works from the same S$400: S$330 spent is near', al ? `${al.level} of ${al.limit}` : 'no alert');
      // A budget with no created_at (made on this device, not yet loaded back) rolls over as today.
      const local = { id: 'qa-b-local', category: 'Health', currency: 'SGD', amount: 200, rollover: true, alertAmount: 0, spent: 0 };
      state.budgets.push(local);
      ok(near(getBudgetLimit(local, M0), 400), 'B-10: a budget with no created_at rolls over exactly as today (S$200 → S$400)', getBudgetLimit(local, M0));
      // Edit Budget: the hint when Roll over is on and the amount changes.
      const HINT = /Roll over works out last month[’']s unused amount with the new limit\./;
      const setAmt = v => { const a = $('#budget-amount'); a.value = v; a.dispatchEvent(new Event('input', { bubbles: true })); };
      openBudgetModal(tr.id); await wait(5);
      ok(!textShown($('#budget-modal'), HINT), '(control) Edit Budget with the amount unchanged: no roll over hint');
      setAmt('500'); await wait(5);
      ok(textShown($('#budget-modal'), HINT), 'B-10: Edit Budget, Roll over on, amount changed: "Roll over works out last month\'s unused amount with the new limit."', txt($('#budget-modal')).slice(0, 300));
      document.querySelectorAll('.modal.open, .modal-backdrop.open').forEach(m => m.classList.remove('open'));
      openBudgetModal(sh.id); await wait(5); setAmt('300'); await wait(5);
      ok(!textShown($('#budget-modal'), HINT), '(control) ...but not for a budget with Roll over off');
    }, '2');

    // ── B-11 · Bills aren't MISSED for months before they existed ────────────
    await section('B-11', async () => {
      fresh();
      const J = monthsBack(6), madeNow = M0 + '-02T01:00:00+00:00', longAgo = monthsBack(18) + '-01T01:00:00+00:00';
      addTxn({ date: J + '-12', type: 'expense', category: 'Health', amount: 30, currency: 'SGD', account: 'DBS Checking', description: 'Gym' });
      await loadWith({ bills: [
        { name: 'Phone', amount: 45, category: 'Bills', account: 'DBS Checking', due_day: 10, created_at: madeNow },
        { name: 'Gym', amount: 30, category: 'Health', account: 'DBS Checking', due_day: 12, created_at: madeNow },
        { name: 'Rent', amount: 1000, category: 'Rental', account: 'DBS Checking', due_day: 1, created_at: longAgo } ] });
      ok(state.bills.length === 3, '(set-up) the three bills load from the server', state.bills.map(b => b.name).join(', '));
      state.bills.push({ id: 'qa-bill-water', name: 'Water', amount: 20, currency: 'SGD', category: 'Utilities', account: 'DBS Checking', dueDay: 15, amountVaries: false, isActive: true, notes: '' });
      state.filterMonth = J; showView('bills'); renderBills(); await wait(20);
      const row = n => txt($$('#bills-list .bill-row').find(r => txt(r.querySelector('.bill-name') || r).includes(n)));
      ok(/Not set up yet/i.test(row('Phone')) && !/Missed/i.test(row('Phone')), `B-11: a bill added this month reads "Not set up yet" in ${J}, not Missed`, row('Phone').slice(0, 160));
      ok(/Paid/i.test(row('Gym')) && !/Not set up yet/i.test(row('Gym')), 'B-11: a matching payment wins: the Gym bill, added this month, reads Paid in the month it was paid', row('Gym').slice(0, 160));
      ok(/Missed/i.test(row('Rent')), '(as today) a bill set up 18 months ago and not paid reads Missed', row('Rent').slice(0, 160));
      ok(/Missed/i.test(row('Water')), 'B-11: a bill with no created_at reads Missed exactly as today', row('Water').slice(0, 160));
      const ov = txt($('#bills-overview'));
      ok(/Still to pay\s*S\$1,020\.00/.test(ov), 'B-11: Still to pay is S$1,020.00 (Rent and Water): the S$45 phone bill is not in it (today S$1,065.00)', ov.slice(0, 300));
    }, '2');

    // ── B-12 · Budgets overview "Remaining" is the sum of each budget's room ──
    await section('B-12', async () => {
      fresh();
      state.budgets = [{ id: 'qa-b-food', category: 'Food & Drink', currency: 'SGD', amount: 500, rollover: false, alertAmount: 0, spent: 0 },
                       { id: 'qa-b-tr', category: 'Transport', currency: 'SGD', amount: 300, rollover: false, alertAmount: 0, spent: 0 }];
      addTxn({ date: M0 + '-01', type: 'expense', category: 'Food & Drink', amount: 700, currency: 'SGD', account: 'DBS Checking', description: 'Food' });
      addTxn({ date: M0 + '-01', type: 'expense', category: 'Transport', amount: 100, currency: 'SGD', account: 'DBS Checking', description: 'Bus' });
      showView('budgets'); renderBudgets(); await wait(20);
      const ov = txt($('#budget-overview'));
      ok(/Remaining\s*S\$200\.00/.test(ov), 'B-12: Food S$700 of S$500, Transport S$100 of S$300: Remaining is S$200.00 (today S$0.00)', ov.slice(0, 300));
      ok(/S\$200(\.00)? over/i.test(ov), 'B-12: ...and "S$200 over" is shown separately', ov.slice(0, 300));
    }, '2');

    // ── B-13 · Cents: no −S$0.00, no −0.0%, amounts rounded on save ──────────
    await section('B-13', async () => {
      fresh();
      addTxn({ date: M0 + '-01', type: 'income', category: 'Salary', amount: 10.10, currency: 'SGD', account: 'DBS Checking', description: 'Pay 1' });
      addTxn({ date: M0 + '-01', type: 'income', category: 'Salary', amount: 20.20, currency: 'SGD', account: 'DBS Checking', description: 'Pay 2' });
      addTxn({ date: M0 + '-01', type: 'expense', category: 'Food & Drink', amount: 30.30, currency: 'SGD', account: 'DBS Checking', description: 'Food' });
      renderAll(); showView('dashboard'); renderDashboard(); await wait(10);
      const hero = $('#hero-balance'), heroT = txt(hero);
      ok(/S\$0\.00/.test(heroT) && !/[−-]\s*S\$0\.00/.test(heroT) && !(hero && hero.querySelector('.is-neg')), 'B-13: income S$10.10 + S$20.20, spending S$30.30: the hero shows "S$0.00", not "−S$0.00" in red', heroT.slice(0, 160));
      const rate = txt($('#kpi-savings-rate'));
      ok(/^0\.0%/.test(rate), 'B-13: the savings rate shows "0.0%", never "−0.0%"', rate);
      // Rounded on save, through the form.
      state.accounts.push({ id: uuid(2, 7), name: 'Binance', type: 'Crypto', institution: 'Binance', balance: 1000, currency: 'USDT', icon: '' },
                          { id: uuid(3, 7), name: 'QA Wallet', type: 'Cash', institution: 'Cash', balance: 0, currency: 'SGD', icon: '' });
      renderAll();
      let k = 0;
      const pickCat = v => { setSelectVal('txn-cat', v); $('#txn-cat').dispatchEvent(new Event('change', { bubbles: true })); };
      async function saveNew(amount, acc) {
        const before = new Set(state.transactions.map(t => t.id));
        openTxnModal(); setType('expense', $('#tab-expense'));
        $('#txn-account').value = acc; onTxnAccountChange();
        $('#txn-amount').value = amount; $('#txn-date').value = T; $('#txn-desc').value = 'Rounding ' + (++k);
        pickCat('Food & Drink'); await wait(5);
        await saveTransaction(); await wait(10);
        return state.transactions.find(t => !before.has(t.id)) || null;
      }
      const a = await saveNew('12.345', 'DBS Checking');
      ok(a && a.amount === 12.35, 'B-13: "12.345" saves as 12.35', a && a.amount);
      const u = await saveNew('250.4567', 'Binance');
      ok(u && u.amount === 250.46, 'B-13: USDT "250.4567" saves as 250.46 (2 decimals)', u && u.amount);
      // An old row with more decimals: editing only its category keeps the amount.
      const bin = state.accounts.find(x => x.name === 'Binance');
      const old = addTxn({ date: M1 + '-15', type: 'expense', category: 'Other', amount: 250.4567, currency: 'USDT', account: 'Binance', description: 'Card spend' });
      saveState(); loadState(); renderAll();
      const oldNow = () => state.transactions.find(t => t.id === old.id) || {};
      ok(oldNow().amount === 250.4567, '(as today) a stored 250.4567 row is never rounded in place (saved and opened again)', oldNow().amount);
      const bal0 = effectiveBal(bin);
      openTxnModal(old.id); await wait(5); pickCat('Shopping'); await wait(5);
      await saveTransaction(); await wait(10);
      ok(oldNow().category === 'Shopping' && oldNow().amount === 250.4567 && near(effectiveBal(bin), bal0),
         'B-13: changing only the category of an old 250.4567 row keeps 250.4567, and no balance moves', `${oldNow().category} ${oldNow().amount}, balance ${bal0} → ${effectiveBal(bin)}`);
      openTxnModal(old.id); await wait(5); $('#txn-amount').value = '99.999';
      await saveTransaction(); await wait(10);
      ok(oldNow().amount === 100, 'B-13: an edit that changes the amount rounds it ("99.999" saves as 100.00)', oldNow().amount);
      // 0.005 three times and 12.345: the balance equals the rows as shown, added up.
      const wal = state.accounts.find(x => x.name === 'QA Wallet');
      for (const v of ['0.005', '0.005', '0.005', '12.345']) await saveNew(v, 'QA Wallet');
      const rows = state.transactions.filter(t => t.account === 'QA Wallet');
      const shownSum = r2(rows.reduce((s, t) => s + +fmtWithCur(t.amount, 'SGD').replace(/[^\d.]/g, ''), 0));
      ok(rows.length === 4 && near(-effectiveBal(wal), shownSum), 'B-13: rows of 0.005 ×3 and 12.345 make a balance equal to the shown rows added up',
         `${rows.map(t => t.amount).join(' + ')}: balance ${effectiveBal(wal)}, shown ${shownSum}`);
    }, '2');

    // ── B-15 · Rates you set keep the home currency they were set against ────
    await section('B-15', async () => {
      const realFx = refreshFxRates;
      refreshFxRates = () => Promise.resolve();   // no day's rates from the network here; the check sets them
      try {
        fresh();
        state.accounts.push({ id: uuid(2, 7), name: 'Maybank', type: 'Savings', institution: 'Maybank', balance: 1000, currency: 'MYR', icon: '' });
        const dayRates = (base, rates) => { state.fx = Object.assign({}, state.fx || {}, { base, date: T, rates }); };
        const setHome = c => { const s = $('#currency-select'); s.value = c; s.dispatchEvent(new Event('change', { bubbles: true })); };
        dayRates('SGD', { MYR: 3.45, USD: 0.74 }); renderAll();
        openFxModal(); $('#fx-MYR').value = '3.20'; saveFxRates();
        ok(near(fxRate('MYR'), 3.2), '(set-up) home SGD, your rate 1 SGD = 3.20 MYR', fxRate('MYR'));
        setHome('USD'); dayRates('USD', { MYR: 4.4, SGD: 1.35 }); renderAll();
        ok(state.currency === 'USD' && near(fxRate('MYR'), 4.4), 'B-15: switch home to USD, and MYR uses the day\'s rate (4.4), not the SGD rate 3.20', `${state.currency} ${fxRate('MYR')}`);
        openFxModal();
        ok(($('#fx-MYR') || {}).value === '', 'B-15: ...and the Rates window shows MYR empty until you set a new one', ($('#fx-MYR') || {}).value);
        closeFxModal();
        ok(/3\.2\b/.test(JSON.stringify(state.fx)), 'B-15: the SGD rate is ignored, not deleted', JSON.stringify(state.fx));
        saveState(); loadState();
        setHome('SGD'); dayRates('SGD', { MYR: 3.45, USD: 0.74 }); renderAll();
        ok(state.currency === 'SGD' && near(fxRate('MYR'), 3.2), 'B-15: switching back to SGD (after a reload too) brings MYR 3.20 back', `${state.currency} ${fxRate('MYR')}`);
        // A rate the old app saved carries no home currency: it reads as today.
        state.fx = { base: 'SGD', date: T, rates: { MYR: 3.45 }, manual: { MYR: 3.1 } }; saveState(); loadState(); renderAll();
        ok(state.currency === 'SGD' && near(fxRate('MYR'), 3.1), 'B-15: a rate saved before Batch 2 still reads 1 SGD = 3.10 MYR', `${state.currency} ${fxRate('MYR')}`);
      } finally { refreshFxRates = realFx; }
    }, '2');

    // ── B-16 · Goals refuse negative amounts ─────────────────────────────────
    await section('B-16', async () => {
      fresh(); renderAll();
      openGoalModal(); await wait(5);
      ok($('#goal-current').min === '0' && $('#goal-monthly').min === '0', 'B-16: the Saved so far and Monthly boxes have min=0', `${$('#goal-current').min} ${$('#goal-monthly').min}`);
      async function tryGoal(current, monthly) {
        const n0 = state.goals.length;
        document.querySelectorAll('.modal.open, .modal-backdrop.open').forEach(m => m.classList.remove('open'));
        openGoalModal(); await wait(5);
        $('#goal-name').value = 'QA trip'; $('#goal-target').value = '3000'; $('#goal-current').value = current; $('#goal-monthly').value = monthly;
        $('#toast').textContent = ''; $('#toast').classList.remove('show');
        await saveGoal(); await wait(10);
        return { added: state.goals.length - n0, said: textShown(document.body, /Must be 0 or more/) };
      }
      const a = await tryGoal('-500', '100');
      ok(a.added === 0 && a.said, 'B-16: Saved so far −500 is refused with "Must be 0 or more"', JSON.stringify(a));
      const b = await tryGoal('0', '-50');
      ok(b.added === 0 && b.said, 'B-16: Monthly −50 is refused with "Must be 0 or more"', JSON.stringify(b));
      const c = await tryGoal('0', '0');
      ok(c.added === 1, '(control) Saved so far 0 and Monthly 0 are accepted', JSON.stringify(c));
      // A goal tracking an account takes the account's balance, which can be
      // below zero (a card, an overdraft): the rule is for typed amounts, and
      // the locked box can't be changed. Found by random use, gate 2026-12-08.
      state.accounts.push({ id: uuid(4, 7), name: 'QA Card', type: 'Credit Card', institution: 'QA', balance: -200, currency: 'SGD', icon: '' });
      renderAll();
      const n1 = state.goals.length;
      document.querySelectorAll('.modal.open, .modal-backdrop.open').forEach(m => m.classList.remove('open'));
      openGoalModal(); await wait(5);
      $('#goal-name').value = 'Pay off card'; $('#goal-target').value = '500'; $('#goal-currency').value = 'SGD';
      populateGoalAccountOptions(''); $('#goal-account').value = 'QA Card'; onGoalAccountChange();
      $('#toast').textContent = ''; $('#toast').classList.remove('show');
      await saveGoal(); await wait(10);
      ok(state.goals.length === n1 + 1 && !textShown(document.body, /Must be 0 or more/), 'B-16: a goal tracking an account below zero (QA Card, −S$200) is still accepted',
         `added ${state.goals.length - n1}; box ${$('#goal-current').value}; toast "${txt($('#toast'))}"`);
    }, '2');

    // ── B-39 · A payback stops at zero; the extra is a refund in Net ─────────
    await section('B-39', async () => {
      const Y1 = +M1.slice(0, 4);
      const book = back => {
        fresh();
        state.budgets = [{ id: 'qa-b-food', category: 'Food & Drink', currency: 'SGD', amount: 50, rollover: false, alertAmount: 40, spent: 0 }];
        addTxn({ date: M1 + '-05', type: 'expense', category: 'Food & Drink', amount: 90, currency: 'SGD', account: 'DBS Checking', description: 'Team dinner' });
        if (back) addTxn({ date: M1 + '-20', type: 'payback', category: 'Food & Drink', amount: back, currency: 'SGD', account: 'DBS Checking', description: 'Paid back' });
        renderAll();
        const st = curStats('SGD', state.transactions, M1);
        return { budget: getBudgetSpent('Food & Drink', 'SGD', M1), exp: st.exp, net: r2(st.net) };
      };
      [[80, 10, -10, '(as today)'], [90, 0, 0, '(as today)'], [91, 0, 1, 'B-39:'], [100, 0, 10, 'B-39:']].forEach(([back, spent, net, tag]) => {
        const r = book(back);
        ok(near(r.budget, spent) && near(r.exp, spent) && near(r.net, net),
           `${tag} Food S$90 spent, S$${back} back: spent S$${spent}, net ${net < 0 ? '−' : '+'}S$${Math.abs(net)}${back > 90 ? ', never S$90' : ''}`, JSON.stringify(r));
      });
      // Every place agrees, S$100 back.
      book(100);
      const sec = buildStatement(M1).sections.find(s => s.cur === 'SGD') || {};
      const mio = ((monthlyInOut([M1]).byCur.SGD || {})[M1] || {}).exp;
      const tr = ((trendTotals([M1], 'expense').SGD) || {})[M1] || 0;
      const yr = (yearReview(state.transactions, state.accounts, Y1, T, 'SGD').byCur.SGD || {}).spent || 0;
      const al = pfmtBudgetAlerts(state.budgets, state.transactions, M1, 'SGD');
      ok(near(sumAmt(sec.spending), 0) && near(sec.net, 10), 'B-39: the statement shows Food S$0 and Net +S$10', `spending ${sumAmt(sec.spending)}, net ${sec.net}`);
      ok(near(mio, 0) && near(tr, 0) && near(yr, 0), 'B-39: Monthly In & Out, the trend and Year in review all say S$0', `in&out ${mio}, trend ${tr}, year ${yr}`);
      ok(al.length === 0, 'B-39: no budget alert (S$0 of S$50)', JSON.stringify(al.map(x => [x.level, x.spent])));
      // The Dashboard chart equals the Expenses tile.
      fresh();
      addTxn({ date: M0 + '-01', type: 'expense', category: 'Food & Drink', amount: 40, currency: 'SGD', account: 'DBS Checking', description: 'Lunch' });
      addTxn({ date: M0 + '-01', type: 'payback', category: 'Food & Drink', amount: 100, currency: 'SGD', account: 'DBS Checking', description: 'Paid back' });
      addTxn({ date: M0 + '-01', type: 'expense', category: 'Transport', amount: 60, currency: 'SGD', account: 'DBS Checking', description: 'Taxi' });
      renderAll(); showView('dashboard'); renderDashboard(); await wait(10);
      const tile = txt($('#hero-expense')), bars = $$('#category-chart .chart-bar-val').map(e => +txt(e).replace(/[^\d.]/g, ''));
      ok(/S\$60\.00/.test(tile) && near(bars.reduce((s, v) => s + v, 0), 60), 'B-39: Food S$40 spent and S$100 back, plus Transport S$60: the Expenses tile and the category chart both say S$60', `tile ${tile}; chart ${bars.join(' + ')}`);
    }, '2');

    // ── B-40 · Accounts show the balance today; later rows are scheduled ─────
    await section('B-40', async () => {
      fresh();
      const nm = nextMonthKey(M0), D = nm + '-01';
      const lbl = new Date(+nm.slice(0, 4), +nm.slice(5, 7) - 1, 1).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' });   // "1 Jan"
      state.goals = [{ id: 'qa-g-dbs', name: 'Emergency fund', icon: '🎯', target: 10000, current: 0, monthly: 0, date: '', remarks: '', currency: 'SGD', linkedAccount: 'DBS Checking' }];
      const rent = addTxn({ date: D, type: 'expense', category: 'Rental', amount: 1800, currency: 'SGD', account: 'DBS Checking', description: 'Rent' });
      renderAll(); showView('accounts'); renderAccounts(); await wait(20);
      const acc = () => txt($$('#accounts-list .account-row').find(r => txt(r.querySelector('.account-name') || r).includes('DBS Checking')));
      const a0 = acc();
      ok(/S\$5,000\.00/.test(a0) && !/S\$3,200\.00/.test(a0), `B-40: Accounts shows DBS at S$5,000.00 until the rent's date (S$1,800 dated ${D})`, a0.slice(0, 200));
      ok(new RegExp(`S\\$1,800(\\.00)? scheduled · ${lbl}`).test(a0), `B-40: ...with "S$1,800 scheduled · ${lbl}" under it`, a0.slice(0, 200));
      ok(near(netWorthInHome().net, 5000), 'B-40: the ≈ total uses S$5,000', netWorthInHome().net);
      ok(near(state.goals[0].current, 5000), 'B-40: the goal linked to DBS uses S$5,000', state.goals[0].current);
      // On the day itself the row counts everywhere.
      rent.date = T; renderAll(); renderAccounts(); await wait(20);
      const a1 = acc();
      ok(/S\$3,200\.00/.test(a1) && !/scheduled/.test(a1) && near(netWorthInHome().net, 3200) && near(state.goals[0].current, 3200),
         'B-40: once its date comes, the rent counts: S$3,200.00 on Accounts, the ≈ total and the goal, and nothing scheduled', `${a1.slice(0, 160)}; total ${netWorthInHome().net}; goal ${state.goals[0].current}`);
    }, '2');

    // ══ Batch 3 · --fixes=3 ═════════════════════════════════════════════════
    // PLAN.md Batch 3: B-17 to B-24 and B-42 (1), with the PM's B-20 rulings of
    // 2026-12-08 (several people on one device; settings kept only on this
    // device are held for their owner when someone else signs in, and a
    // deliberate Sign out names them). Each B- check fails on 3d3d5ae
    // (run.js --fixes=3 --rev=3d3d5ae) and passes once Batch 3 is in;
    // "(control)" and "(set-up)" checks pass on both.
    // B-20 signs two test people in and out through the app's own sign-in form,
    // against the fake server with row-level security on (__sb.rls), so each
    // sees only their own rows, as on the live database. No live account.
    const UA = '00000000-0000-4999-8000-0000000000a1', UB = '00000000-0000-4999-8000-0000000000b2';
    const EA = 'qa-person-a@example.invalid', EB = 'qa-person-b@example.invalid', PWA = 'test-pass-A1', PWB = 'test-pass-B2', PIN_A = '2468';
    const DROPPED = { message: 'Failed to fetch', code: '' };
    // Anything of A's, by the words only A's book holds.
    const A_RE = /A-only|A-unsent|Alpha Bank|gsk_A_only_key|111111|qaBankA|qa-A-cost/;
    const confirmOpen = () => !!$('#confirm-modal') && $('#confirm-modal').classList.contains('open');
    const confirmText = () => (confirmOpen() ? txt($('#confirm-title')) + ' ' + txt($('#confirm-msg')) : '');
    const answer = async yes => { if (confirmOpen()) (yes ? $('#confirm-ok-btn') : $('#confirm-modal .confirm-actions .btn-ghost')).click(); await wait(20); };
    const pinAsked = () => { const ol = $('#login-overlay'); return !!ol && ol.style.display !== 'none' && shown(ol) && !!$('#panel-pinlock') && $('#panel-pinlock').classList.contains('active'); };
    // A call this function waits on may open a question first: wait until it
    // asks or ends, answer, and return what it asked ('' for nothing).
    async function asking(run, yes) {
      let done = false; const p = Promise.resolve(run()).then(() => { done = true; });
      for (let i = 0; i < 100 && !done && !confirmOpen(); i++) await wait(10);
      const asked = confirmText();
      await answer(yes); await p; await wait(20);
      return asked;
    }
    async function signInAs(email, password) {
      const ol = $('#login-overlay'); if (ol) ol.style.display = 'flex';
      showAuthPanel('login');
      $('#sn-li-username').value = email; $('#sn-li-password').value = password;
      if ($('#sn-li-btn')) $('#sn-li-btn').disabled = false;
      await doSNLogin(); await wait(30);
    }
    async function addViaForm(desc, amount, account) {
      openTxnModal(); setType('expense', $('#tab-expense'));
      setSelectVal('txn-account', account); syncCurrencyToAccount(); setSelectVal('txn-cat', 'Food & Drink');
      $('#txn-amount').value = String(amount); $('#txn-desc').value = desc; $('#txn-date').value = T;
      await saveTransaction(); await wait(10);
    }
    const sendNow = async () => { (state.outbox || []).forEach(o => { o.notBefore = 0; }); await flushOutbox(); if (typeof flushPrefs === 'function') await flushPrefs(); await wait(20); };
    // Two people with an account each on one server; A's book holds a bill, a
    // note, an AI key, a Telegram chat and a saved search.
    function twoPeople() {
      fresh(); Object.assign(state, { accounts: [], userId: null, userEmail: '' });
      const at = '2026-01-01T00:00:00Z';
      const acc = (n, uid, name) => ({ id: uuid(n, 20), user_id: uid, name, type: 'Savings', institution: name, currency: 'SGD', starting_balance: 1000, is_active: true, icon: '', created_at: at });
      const tx = (n, uid, description, amount, account) => ({ id: uuid(n, 21), user_id: uid, type: 'expense', amount, description, category: 'Food & Drink', account,
        date: T, notes: '', currency: 'SGD', is_recurring: false, created_at: at });
      const pref = (uid, extra) => Object.assign({ user_id: uid, currency: 'SGD', language: 'en', theme: state.theme || 'auto', now_assist: true, updated_at: at }, extra);
      Object.assign(window.__sb, { apply: true, rls: true, session: null,
        users: { [EA]: { id: UA, password: PWA }, [EB]: { id: UB, password: PWB } },
        tables: {
          accounts: [acc(1, UA, 'Alpha Bank'), acc(2, UB, 'Beta Bank')],
          transactions: [tx(1, UA, 'A-only rent', 1800, 'Alpha Bank'), tx(2, UB, 'B-only coffee', 6.5, 'Beta Bank')],
          budgets: [], goals: [], backups: [],
          bills: [{ id: uuid(1, 22), user_id: UA, name: 'A-only phone bill', amount: 40, currency: 'SGD', category: 'Bills', account: null, due_day: 15,
                    amount_varies: false, is_active: true, notes: '', created_at: at }],
          notes: [{ id: uuid(1, 23), user_id: UA, body: 'A-only note', amount: null, currency: null, due_date: null, kind: null, account: null, pinned: false,
                    done_at: null, txn_id: null, created_at: at }],
          preferences: [pref(UA, { ai_api_key: 'gsk_A_only_key', telegram_chat_id: '111111', display_name: 'A-only Name', saved_searches: [{ id: 'ssA', name: 'A-only search', f: { q: 'rent' } }] }), pref(UB, {})]
        } });
    }
    // Where A's words are in the page's text, shown or not (not the code, not the last toast).
    // onScreen: only what is shown now.
    const aTextIn = (root, onScreen) => $$('*', root).filter(e => !['SCRIPT', 'STYLE', 'TEMPLATE'].includes(e.tagName) && !e.closest('#toast') && !e.closest('#txn-modal')
        && A_RE.test([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue).join('')) && (!onScreen || shown(e)))
      .slice(0, 6).map(e => `${e.id ? '#' + e.id : (e.closest('[id]') ? '#' + e.closest('[id]').id + ' ' : '') + e.tagName.toLowerCase()} "${txt(e).slice(0, 40)}"`);
    // What of A's this device still shows or holds for whoever is signed in.
    const seenOfA = () => {
      const held = { transactions: state.transactions, bills: state.bills, notes: state.notes, accounts: state.accounts, goals: state.goals, budgets: state.budgets,
        savedSearches: state.savedSearches, telegramChatId: state.telegramChatId, geminiKey: state.geminiKey, importPrefs: state.importPrefs,
        costConfirmed: state.costConfirmed, fx: state.fx && state.fx.manualBy };
      const out = Object.keys(held).filter(k => A_RE.test(JSON.stringify(held[k] === undefined ? null : held[k])));
      if (A_RE.test(txt($('.main')))) out.push('on screen');
      // The boxes B can open: every Settings box as it stands, and the Add
      // Transaction form once opened (a closed form is refilled when it opens).
      const boxes = root => $$('input, textarea, select', root).filter(i => A_RE.test(i.value) || (i.tagName === 'SELECT' && [...i.options].some(o => A_RE.test(o.value + ' ' + o.textContent))))
        .map(i => `${i.id || i.name || i.tagName} ("${String(i.value).slice(0, 30)}")`);
      boxes($('#view-settings')).forEach(b => out.push('Settings box ' + b));
      // Anywhere else on the page: every box (the search, filters, profile,
      // sign-in), and any text, shown or not, except the last toast.
      // (The Notes form's unsaved draft has its own check: the Code Checker's nit.)
      $$('input, textarea').filter(i => A_RE.test(i.value) && !i.closest('#view-settings') && !i.closest('#txn-modal') && i.id !== 'plan-text')
        .forEach(i => out.push(`box #${i.id || i.name || i.tagName} ("${String(i.value).slice(0, 30)}")`));
      aTextIn(document.body).forEach(w => out.push('text in ' + w));
      openTxnModal(); boxes($('#txn-modal')).forEach(b => out.push('Add Transaction box ' + b));
      document.querySelectorAll('.modal-backdrop.open').forEach(m => m.classList.remove('open'));
      return out;
    };
    const ownRate = () => ((state.fx || {}).manualBy || {}).SGD || {};

    // ── B-17 · The AI assistant switch works; Budget Alerts is gone ──────────
    await section('B-17', async () => {
      const th0 = state.theme;
      // The six ways in (PLAN B-17), found by what they open, not by the app's own classes.
      const ENTRY = '#ai-panel, [onclick="openAI()"], [onclick="getBudgetAI()"], [onclick="getGoalsAI()"], [onclick="getAnalyticsAI()"], [onclick="getAccountsAI()"]';
      const AI_PAGES = ['dashboard', 'budgets', 'goals', 'analytics', 'accounts'];
      const shownEntries = async () => { const out = []; for (const v of AI_PAGES) { showView(v); await wait(5); $$(ENTRY).filter(shown).forEach(e => out.push(v + ': ' + (txt(e).slice(0, 24) || e.id))); } return out; };
      try {
        serverIds(); state.userId = UID; renderAll();
        const on = await shownEntries();
        ok(AI_PAGES.every(v => on.some(x => x.indexOf(v + ':') === 0)), '(control) with the AI assistant on, it shows on Dashboard, Budgets, Goals, Analytics and Accounts', on.join('; '));
        showView('settings'); await wait(5);
        $('#toggle-now-assist').click(); await wait(30);
        if (typeof flushPrefs === 'function') await flushPrefs();
        ok(state.nowAssist === false && /AI assistant off/.test(txt($('#toast'))), 'B-17: the switch turns the AI assistant off ("AI assistant off…")', `${state.nowAssist} "${txt($('#toast'))}"`);
        const synced = window.__sb.calls.some(c => c.table === 'preferences' && c.op !== 'select' && /"now_assist":false/.test(JSON.stringify(c.row || c.patch || {})));
        ok(synced, '(as before) the AI switch is sent to the account (now_assist false)', window.__sb.calls.filter(c => c.table === 'preferences').map(c => c.op + ' ' + JSON.stringify(c.row || c.patch || {}).slice(0, 80)).join(' | '));
        const left = [];
        for (const th of ['auto', 'light', 'dark', 'nebula', 'aurora', 'pro', 'pro-light', 'command']) {
          state.theme = th; applyTheme(); renderAll();
          (await shownEntries()).forEach(x => left.push(th + ' ' + x));
        }
        ok(left.length === 0, 'B-17: with it off, none of the six AI entry points shows on any page, in all eight looks', left.slice(0, 8).join('; '));
        // Turned off on another device: this one follows at its next load.
        state.nowAssist = true; if (typeof applyAssist === 'function') applyAssist(); state.theme = th0; applyTheme();
        await loadFromServer({ transactions: state.transactions.map(asServerTxn), accounts: state.accounts.map(asServerAcc), budgets: [], goals: [], bills: [], notes: [], backups: [],
          preferences: [{ user_id: UID, currency: 'SGD', language: 'en', theme: th0 || 'auto', now_assist: false, updated_at: '2026-01-01T00:00:00Z' }] });
        const after = await shownEntries();
        ok(state.nowAssist === false && after.length === 0, 'B-17: turned off on another device, the AI entry points are hidden here after the next load', after.join('; '));
        // Budget Alerts did nothing; its row is gone, in English and Chinese.
        // The row itself: its switch, or a setting named Budget Alerts (the Data check row's sub mentions budget alerts, and stays).
        const alertsRow = () => !!$('#toggle-budget-alerts') || !!$('[onclick*="budgetAlerts"]') || $$('#view-settings .setting-label').some(l => /^(Budget Alerts|预算提醒)$/.test(txt(l)));
        showView('settings'); await wait(5);
        const en = alertsRow();
        state.language = 'zh'; applyLanguage(); renderAll(); showView('settings'); await wait(5);
        const zh = alertsRow();
        state.language = 'en'; applyLanguage();
        ok(!en && !zh, 'B-17: the Budget Alerts row is gone (English and Chinese)', `EN ${en}, ZH ${zh}`);
      } finally { state.theme = th0; applyTheme(); }
    }, '3');

    // ── B-18 · No "Current Spent — optional override" on the budget form ─────
    await section('B-18', async () => {
      fresh();
      state.budgets = [{ id: 'qa-b18', category: 'Food & Drink', amount: 400, spent: 123, alertAmount: 0, currency: 'SGD' }];
      renderAll(); showView('budgets');
      openBudgetModal('qa-b18'); await wait(5);
      const form = txt($('#budget-modal'));
      ok(!$('#budget-spent') && !/Current Spent/i.test(form), 'B-18: the budget form has no "Current Spent — optional override" field', form.slice(0, 200));
      $('#budget-amount').value = '450'; await saveBudget(); await wait(5);
      const b = state.budgets.find(x => x.id === 'qa-b18');
      ok(b && b.amount === 450 && +b.spent === 123, 'B-18: an edit leaves the stored spent as it was (S$123), not 0', JSON.stringify(b));
      const file = await captureDownload(() => exportFullBackup());
      let f = {}; try { f = JSON.parse(file.text); } catch (e) {}
      const row = (f.budgets || []).find(x => String(x.id) === 'qa-b18' || x.category === 'Food & Drink');
      ok(row && 'spent' in row, '(control) a backup still holds the spent column, so old backups restore', JSON.stringify(row || null).slice(0, 200));
    }, '3');

    // ── B-19 · Sample data and Clear All Data are safe ───────────────────────
    const emptyBook = () => Object.assign(state, { transactions: [], budgets: [], bills: [], goals: [], accounts: [], notes: [], samplesLoaded: false });
    const SAMPLE_RE = /NTUC FairPrice|Starbucks Punggol|Zalora Shopping|Japan Trip/;
    await section('B-19 samples', async () => {
      const row = () => $$('#view-settings .setting-row').find(r => r.querySelector('[onclick*="loadSampleData"]'));
      const rowShown = async () => { renderAll(); showView('settings'); setSettingsGroup('data'); await wait(5); return shown(row()); };
      ok(!(await rowShown()), 'B-19: Load Samples is hidden when the book isn\'t empty');
      emptyBook(); state.userId = UID;
      ok(!(await rowShown()), 'B-19: ...and when signed in, even with an empty book');
      state.userId = null;
      ok(await rowShown(), '(control) signed out with an empty book, Load Samples shows');
      const asked = await asking(() => loadSampleData(), false);
      ok(/Load sample data\?/.test(asked), 'B-19: Load Samples asks first ("Load sample data?")', asked || 'no question');
      ok(!['transactions', 'budgets', 'bills', 'goals', 'accounts', 'notes'].some(k => (state[k] || []).length), 'B-19: ...and Cancel changes nothing', `${state.transactions.length} rows`);
      await asking(() => loadSampleData(), true);
      ok(state.transactions.length > 0, '(set-up) with OK, the samples load', state.transactions.length);
      const all = JSON.stringify([state.transactions, state.goals, state.budgets]);
      ok(!/ServiceNow/.test(all) && state.transactions.some(t => t.notes === 'Client project'), 'B-19: the samples have no "ServiceNow" note ("Client project" instead)', (state.transactions.find(t => t.description === 'Freelance Project') || {}).notes);
      const noCur = state.budgets.filter(b => !b.currency);
      ok(state.budgets.length && !noCur.length, 'B-19: every sample budget has a currency', noCur.map(b => b.category).join(', '));
      const missing = [...new Set(state.transactions.map(t => t.account).filter(a => !state.accounts.some(x => x.name === a)))];
      ok(!missing.length, 'B-19: every sample row is on an account that exists', missing.join(', '));
      const monthEnd = localDateStr(new Date(+M0.slice(0, 4), +M0.slice(5, 7), 0));
      const dated = state.goals.filter(g => g.date).map(g => `${g.name} ${g.date}`), stale = state.goals.filter(g => !g.date || g.date <= monthEnd);
      ok(state.goals.length && !stale.length, `B-19: every sample goal date counts from today (after ${monthEnd})`, dated.join('; '));
      // Samples tried before signing in leave before the real book loads.
      Object.assign(window.__sb, { apply: true, users: { [EA]: { id: UID, password: PWA } }, readDelay: 20,
        tables: { transactions: [Object.assign(asServerTxn({ id: uuid(1, 24), type: 'income', amount: 4000, description: 'QA real salary', category: 'Salary', account: 'DBS Checking', date: T, currency: 'SGD' }))],
                  accounts: [asServerAcc({ id: uuid(1, 25), name: 'DBS Checking', type: 'Savings', balance: 100, currency: 'SGD' })], budgets: [], goals: [], bills: [], notes: [], backups: [], preferences: [] } });
      let mid = null;
      window.__sb.onSelect = () => { if (!mid) mid = { rows: SAMPLE_RE.test(JSON.stringify([state.transactions, state.goals])), screen: SAMPLE_RE.test(txt($('.main'))) }; };
      await signInAs(EA, PWA);
      window.__sb.onSelect = null;
      ok(mid && !mid.rows && !mid.screen, 'B-19: samples tried before signing in are gone before the real book loads', JSON.stringify(mid));
      ok(state.transactions.length === 1 && state.transactions[0].description === 'QA real salary', '(control) ...and the real book is what loads', state.transactions.map(t => t.description).join(', '));
    }, '3');

    await section('B-19 fresh device', async () => {
      // A device with nothing saved, opened with a session: an empty book while
      // it loads, never the samples.
      emptyBook(); state.userId = null;
      try { _hadSavedStateAtBoot = false; } catch (e) {}
      Object.assign(window.__sb, { apply: true, readDelay: 20, session: { access_token: 'test-token', user: { id: UID, email: EA } },
        tables: { transactions: [], accounts: [asServerAcc({ id: uuid(1, 26), name: 'DBS Checking', type: 'Savings', balance: 100, currency: 'SGD' })], budgets: [], goals: [], bills: [], notes: [], backups: [], preferences: [] } });
      let mid = null;
      window.__sb.onSelect = () => { if (!mid) mid = { rows: SAMPLE_RE.test(JSON.stringify([state.transactions, state.goals])), screen: SAMPLE_RE.test(txt($('.main'))) }; };
      await startApp(); await wait(30);
      window.__sb.onSelect = null;
      ok(mid && !mid.rows && !mid.screen && !SAMPLE_RE.test(JSON.stringify(state.transactions)), 'B-19: a fresh signed-in device shows an empty book while it loads, not the samples', JSON.stringify(mid));
    }, '3');

    await section('B-19 clear', async () => {
      const tr = (typeof TRANSLATIONS !== 'undefined' && TRANSLATIONS) || {};
      const gone = ['btn_snjson', 'toast_sn_exported'].filter(k => Object.keys(tr).some(l => tr[l] && tr[l][k] !== undefined));
      ok(!gone.length, 'B-19: the unused btn_snjson and toast_sn_exported strings are gone', gone.join(', '));
      state.notes = [{ id: 'qa-n19', text: 'QA note to clear', kind: '', amount: null, currency: 'SGD', dueDate: '', created: T + 'T09:00:00.000Z', doneAt: '', txnId: '', pinned: false, account: '' }];
      renderAll();
      const asked = await asking(() => clearData(), true);
      ok(/Clears this device only\. Your data on the server comes back at the next sync\./.test(asked), 'B-19: Clear All Data\'s question says "Clears this device only. Your data on the server comes back at the next sync."', asked);
      ok(!(state.notes || []).length && !state.transactions.length, 'B-19: Clear All Data also clears My notes', `${(state.notes || []).length} notes, ${state.transactions.length} rows`);
    }, '3');

    // ── B-20 · Signing out, and several people on one device ─────────────────
    await section('B-20 sign out', async () => {
      twoPeople();
      await signInAs(EA, PWA);
      ok(state.userId === UA && state.transactions.some(t => t.description === 'A-only rent') && state.bills.length === 1 && state.geminiKey === 'gsk_A_only_key',
         '(control) A signs in through the form and A\'s book, bills and AI key load', `${state.userId} [${state.transactions.map(t => t.description)}] bills ${state.bills.length} key ${state.geminiKey}`);
      $('#applock-pin').value = PIN_A; $('#applock-pin-confirm').value = PIN_A; await saveAppLockPin();
      state.importPrefs = { qaBankA: { date: 0, amount: 2 } }; saveState();
      window.__sb.failWrites = true;
      for (const [d, a] of [['A-unsent lunch', 12], ['A-unsent taxi', 20], ['A-unsent books', 35]]) await addViaForm(d, a, 'Alpha Bank');
      const mine = () => (state.outbox || []).filter(o => o.userId === UA).length;
      ok(mine() === 3, '(set-up) three of A\'s changes are waiting to be sent', mine());
      const asked = await asking(() => snLogout(), false);
      ok(/\b3 changes haven.t reached the server/.test(asked), 'B-20: signing out with 3 changes waiting asks first ("3 changes haven\'t reached the server…")', asked || 'no question');
      ok(state.userId === UA && mine() === 3 && state.transactions.some(t => t.description === 'A-unsent lunch') && !!window.__sb.session && !window.__sb.calls.some(c => c.op === 'signOut'),
         'B-20: ...and Cancel keeps A signed in, with the book and the 3 changes', `${state.userId}, ${mine()} waiting, session ${!!window.__sb.session}`);
      // A change in Sync problems counts too (Code Checker should-fix 2).
      const queued = state.outbox; state.outbox = []; state.outboxRejected = [Object.assign({}, queued[0], { error: { code: '23514', message: 'test refusal' } })];
      const asked1 = await asking(() => snLogout(), false);
      ok(/\b1 change hasn.t reached the server/.test(asked1), 'B-20: one change in Sync problems and nothing queued: signing out still asks ("1 change hasn\'t reached the server…")', asked1 || 'no question');
      // Settings this device alone holds are named, even with nothing waiting (PM, 2026-12-08).
      state.outboxRejected = []; state.costConfirmed = ['qa-A-cost']; state.fx = Object.assign({}, state.fx, { manualBy: { SGD: { MYR: 3.2 } }, manual: { MYR: 3.2 } }); saveState();
      const asked2 = await asking(() => snLogout(), false);
      ok(/exchange rate/i.test(asked2) && /Data check/i.test(asked2), 'B-20: with nothing waiting, signing out still asks when this device holds A\'s own exchange rates and Data check answers, and names them', asked2 || 'no question');
      state.outbox = queued; saveState();
      // What A leaves typed on the page: a Transactions search, and a note not yet saved.
      showView('transactions'); $('#search-input').value = 'A-only rent'; renderTransactions();
      showView('notes'); if (typeof setNotesTab === 'function') setNotesTab('plan'); $('#plan-text').value = 'A-only draft note';
      await asking(() => snLogout(), true);
      window.__sb.failWrites = false;   // the line is back for B
      ok(!$('#sn-li-username').value, 'B-20: after Sign out, the sign-in box doesn\'t offer A\'s email', $('#sn-li-username').value);
      const ls = localStorage.getItem(LS_KEY) || '', b = lsBook();
      const leftLS = ['A-only', 'A-unsent', 'Alpha Bank', 'gsk_A_only_key', '111111', 'qaBankA', 'qa-A-cost'].filter(s => ls.includes(s));
      ok(!state.userId && !leftLS.length, 'B-20: after Sign out, the device holds none of A\'s rows, bills, notes, AI key, saved searches, Telegram chat or import settings', leftLS.join(', '));
      ok(!(b.bills || []).length && !b.geminiKey && !(b.savedSearches || []).length && !b.telegramChatId && !Object.keys(b.importPrefs || {}).length && !(b.outbox || []).length,
         'B-20: ...each one checked: bills, Groq key, saved searches, chat id, import settings and A\'s unsent changes', JSON.stringify({ bills: (b.bills || []).length, key: b.geminiKey, ss: (b.savedSearches || []).length, chat: b.telegramChatId, imp: b.importPrefs, out: (b.outbox || []).length }));
      // B signs in on the same device.
      await signInAs(EB, PWB);
      ok(state.userId === UB && state.transactions.some(t => t.description === 'B-only coffee'), '(control) B signs in and B\'s book loads', `${state.userId} [${state.transactions.map(t => t.description)}]`);
      ok(!pinAsked(), 'B-20: B is not asked for A\'s PIN');
      const seen = seenOfA();
      ok(!seen.length, 'B-20: B sees none of A\'s rows, bills, notes, saved searches, Telegram chat, AI key, import settings, name or search', seen.join(', '));
      ok(!A_RE.test($('#plan-text').value), 'B-20 (Code Checker nit): a note A typed but didn\'t save isn\'t left in the Notes form for B', $('#plan-text').value);
      const toB = window.__sb.calls.filter(c => c.as === UB && c.op !== 'select' && A_RE.test(JSON.stringify([c.row, c.patch])));
      const bRows = (window.__sb.tables.transactions || []).filter(r => r.user_id === UB && A_RE.test(r.description));
      ok(!toB.length && !bRows.length, '(as before) none of A\'s changes reach B\'s account', toB.map(c => c.table + ' ' + c.op).concat(bRows.map(r => r.description)).join(', '));
      // What B may do next: open Settings and tap Save beside the AI key box.
      showView('settings'); await wait(5); saveAIKey(); await sendNow();
      const bKey = (window.__sb.tables.preferences.find(p => p.user_id === UB) || {}).ai_api_key;
      ok(state.geminiKey !== 'gsk_A_only_key' && bKey !== 'gsk_A_only_key', 'B-20: ...and B tapping Save beside the AI key box doesn\'t make A\'s Groq key B\'s, here or on B\'s account',
         `B's key here: ${state.geminiKey || '(none)'}; on B's account: ${bKey || '(none)'}; sent as B: ${window.__sb.calls.filter(c => c.table === 'preferences' && c.op !== 'select' && c.as === UB).map(c => c.op + ' ' + Object.keys(c.row || c.patch || {}).join('/')).join(', ') || 'nothing'}`);
    }, '3');

    await section('B-20 session ends', async () => {
      twoPeople();
      await signInAs(EA, PWA);
      $('#applock-pin').value = PIN_A; $('#applock-pin-confirm').value = PIN_A; await saveAppLockPin();
      // Settings only this device keeps, and A's changes while the line is down.
      state.importPrefs = { qaBankA: { date: 0, amount: 2 } }; state.costConfirmed = ['qa-A-cost'];
      state.fx = Object.assign({}, state.fx, { manualBy: { SGD: { MYR: 3.2 } }, manual: { MYR: 3.2 } }); saveState();
      window.__sb.failWrites = true;
      await addViaForm('A-unsent lunch', 12, 'Alpha Bank'); await addViaForm('A-unsent taxi', 20, 'Alpha Bank');
      toggleSetting('nowAssist', $('#toggle-now-assist')); await wait(30);
      ok((state.outbox || []).filter(o => o.userId === UA).length === 2 && state.nowAssist === false, '(set-up) A has 2 changes and the AI switch (off) not yet sent', `${(state.outbox || []).length} waiting`);
      // A's session ends without Sign out (it ran out, or the tab was closed),
      // and the app is opened again on this device.
      Object.assign(window.__sb, { session: null, failWrites: false });
      saveState(); loadState(); state.userId = null;
      await startApp(); await wait(30);
      let mid = null;
      Object.assign(window.__sb, { readDelay: 20, onSelect: () => { if (!mid) mid = { held: A_RE.test(JSON.stringify([state.transactions, state.bills, state.notes, state.accounts])), screen: aTextIn(document.body, true) }; } });
      await signInAs(EB, PWB);
      Object.assign(window.__sb, { readDelay: 0, onSelect: null });
      ok(mid && !mid.held && !mid.screen.length,'B-20: A\'s session ended without Sign out; when B signs in, A\'s book leaves the screen before B\'s loads', JSON.stringify(mid));
      ok(state.userId === UB && state.transactions.some(t => t.description === 'B-only coffee'), '(control) B\'s book loads', `${state.userId} [${state.transactions.map(t => t.description)}]`);
      ok(!pinAsked(), 'B-20: ...B is not asked for A\'s PIN');
      const seen = seenOfA();
      ok(!seen.length, 'B-20: ...B sees none of A\'s rows, bills, notes, saved searches, Telegram chat, AI key, import settings, Data check answers or own rates', seen.join(', '));
      ok(state.nowAssist !== false, '(as before) A\'s AI switch isn\'t applied to B', state.nowAssist);
      await sendNow();
      const toB = window.__sb.calls.filter(c => c.as === UB && c.op !== 'select' && (A_RE.test(JSON.stringify([c.row, c.patch])) || /"now_assist":false/.test(JSON.stringify([c.row, c.patch]))));
      ok(!toB.length && (window.__sb.tables.preferences.find(p => p.user_id === UB) || {}).now_assist !== false, '(as before) none of A\'s changes or settings reach B\'s account', toB.map(c => c.table + ' ' + c.op).join(', '));
      ok((state.outbox || []).filter(o => o.userId === UA).length === 2, '(as before) A\'s 2 unsent changes stay held on this device for A', (state.outbox || []).map(o => o.userId === UA ? 'A' : o.userId === UB ? 'B' : '?').join(''));
      // B signs out; A comes back.
      await asking(() => snLogout(), true);
      await signInAs(EA, PWA);
      ok(pinAsked(), '(control) A, whose PIN it is, is asked for it');
      if (pinAsked()) { $('#pin-lock-input').value = PIN_A; await submitPinUnlock(); await wait(30); }
      await sendNow();
      const aRows = (window.__sb.tables.transactions || []).filter(r => r.user_id === UA).map(r => r.description);
      ok(aRows.includes('A-unsent lunch') && aRows.includes('A-unsent taxi'), '(as before) when A signs in again, A\'s held changes reach A\'s account', aRows.join(', '));
      ok((window.__sb.tables.preferences.find(p => p.user_id === UA) || {}).now_assist === false && state.nowAssist === false, 'B-20: ...and A\'s AI switch (off) reaches A\'s account', JSON.stringify(window.__sb.tables.preferences.find(p => p.user_id === UA) || {}).slice(0, 160));
      ok(state.importPrefs && state.importPrefs.qaBankA && (state.costConfirmed || []).includes('qa-A-cost') && ownRate().MYR === 3.2,
         '(as before, 3d3d5ae never cleared them) A gets back the settings only this device kept (import settings, Data check answers, own MYR rate)', JSON.stringify({ imp: state.importPrefs, cost: state.costConfirmed, rate: ownRate() }));
    }, '3');

    // ── B-21 · A failed save on this device is never silent ──────────────────
    await section('B-21', async () => {
      const real = Storage.prototype.setItem;
      const WARN = /(couldn.t|could not|not) (be )?saved on this device/i;
      const warnings = () => $$('body *').filter(e => WARN.test(e.textContent) && shown(e) && !e.closest('#toast') && !e.closest('#sync-badge') && ![...e.children].some(c => WARN.test(c.textContent)));
      const badge = () => { const el = $('#sync-badge'); return shown(el) ? txt(el) + ' ' + (el.getAttribute('aria-label') || '') : ''; };
      try {
        Storage.prototype.setItem = function (k, v) { if (k === LS_KEY) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); return real.call(this, k, v); };
        state.userId = null;
        addTxn({ date: T, type: 'expense', category: 'Food & Drink', amount: 9, currency: 'SGD', account: 'DBS Checking', description: 'QA lunch' });
        saveState(); saveState(); renderAll(); await wait(20);
        const w = warnings();
        ok(w.length === 1, 'B-21: a failed save on this device shows one lasting warning (not a toast that goes away)', `${w.length} shown: ${w.map(e => txt(e).slice(0, 80)).join(' | ')}`);
        ok(/Not saved on this device/.test(badge()), 'B-21: the sync badge says "Not saved on this device", signed out', badge() || 'badge hidden');
        state.userId = UID; renderSyncBadge(); await wait(5);
        ok(/Not saved on this device/.test(badge()), 'B-21: ...and signed in', badge() || 'badge hidden');
      } finally { Storage.prototype.setItem = real; }
      saveState(); renderAll(); await wait(10);
      ok(!warnings().length && !/Not saved on this device/.test(badge()), '(control) once a save works again, the warning and the badge clear', `${warnings().length} warnings, badge "${badge()}"`);
    }, '3');

    // ── B-22 · One failed notes request leaves notes sync as it was ──────────
    await section('B-22', async () => {
      fresh(); state.userId = UID; state.notesSynced = true;
      state.notes = [1, 2].map(n => ({ id: uuid(n, 13), text: 'QA note ' + n, kind: '', amount: null, currency: 'SGD', dueDate: '', created: T + 'T09:00:00.000Z', doneAt: '', txnId: '', pinned: false, account: '' }));
      Object.assign(window.__sb, { apply: true, tables: { transactions: [], accounts: state.accounts.map(asServerAcc), budgets: [], goals: [], bills: [], backups: [], preferences: [],
        notes: state.notes.map(n => ({ id: n.id, user_id: UID, body: n.text, amount: null, currency: 'SGD', due_date: null, kind: null, account: null, pinned: false, done_at: null, txn_id: null, created_at: n.created })) } });
      window.__sb.failSelect = { notes: { code: '', message: 'Internal Server Error', status: 500 } };
      await snLoadAll({ quiet: true }); await wait(10);
      ok(state.notesSynced === true && (state.notes || []).length === 2, 'B-22: a 500 on the notes request leaves notes sync on and both notes as they were', `notesSynced ${state.notesSynced}, ${(state.notes || []).length} notes`);
      window.__sb.failSelect = { notes: { code: 'PGRST205', message: "Could not find the table 'public.notes' in the schema cache" } };
      await snLoadAll({ quiet: true }); await wait(10);
      ok(state.notesSynced === false && (state.notes || []).length === 2, '(control) a missing notes table (PGRST205) turns notes sync off and keeps the notes on this device', `notesSynced ${state.notesSynced}, ${(state.notes || []).length} notes`);
    }, '3');

    // ── B-23 · Repeats and the transfer retag write through the outbox ───────
    const weekly = id => ({ id, type: 'expense', amount: 50, description: 'QA weekly groceries', category: 'Groceries', account: 'DBS Checking', date: dayN(-7), currency: 'SGD',
      notes: '', created: dayN(-7) + ' 09:00:00', isRecurring: true, recurringFrequency: 'weekly', nextRunDate: T });
    const serverOf = rows => ({ transactions: rows.map(t => Object.assign(asServerTxn(t), t.isRecurring ? { is_recurring: true, recurring_frequency: t.recurringFrequency, next_run_date: t.nextRunDate } : {})),
      accounts: state.accounts.map(asServerAcc), budgets: [], goals: [], bills: [], notes: [], backups: [], preferences: [] });
    const reloadBook = async () => { Object.assign(state, { transactions: [], budgets: [], goals: [], bills: [], notes: [] }); await snLoadAll({ quiet: true }); await runRecurring(); await wait(20); };
    await section('B-23 repeats', async () => {
      fresh(); state.userId = UID;
      const tplId = uuid(1, 11), tpl = weekly(tplId);
      state.transactions = [tpl];
      Object.assign(window.__sb, { apply: true, tables: serverOf([tpl]) });
      // The occurrence goes in; the line drops before next_run_date is saved.
      window.__sb.failIf = q => (q.op === 'update' && q.patch && 'next_run_date' in q.patch ? DROPPED : null);
      await runRecurring(); await wait(30);
      const occ = () => (window.__sb.tables.transactions || []).filter(r => r.recurring_source === tplId && r.date === T);
      ok(occ().length === 1 && tpl.nextRunDate === dayN(7), '(set-up) the weekly repeat adds today\'s S$50 and moves on to next week', `${occ().length} on the server, next ${tpl.nextRunDate}`);
      const q = (state.outbox || []).find(o => o.table === 'transactions' && o.rowId === tplId && o.payload && o.payload.next_run_date === dayN(7));
      ok(!!q, `B-23: when saving next_run_date (${dayN(7)}) fails, it waits in the outbox to be sent again`, JSON.stringify((state.outbox || []).map(o => [o.table, o.kind, o.rowId === tplId ? 'template' : o.rowId, o.payload && o.payload.next_run_date])));
      // You delete today's occurrence; then the line comes back.
      const mine = state.transactions.find(t => t.recurringSource === tplId && t.date === T);
      if (mine) {
        deleteTransaction(mine.id); await wait(20); $('#confirm-ok-btn').click(); await wait(20);
        if (typeof _pendingUndo !== 'undefined' && _pendingUndo) { clearTimeout(_pendingUndo.timer); _pendingUndo.commit(); _pendingUndo = null; }
      }
      window.__sb.failIf = null;
      await sendNow();
      const srvTpl = (window.__sb.tables.transactions || []).find(r => r.id === tplId) || {};
      ok(srvTpl.next_run_date === dayN(7) && !occ().length, `B-23: back online, the server's next_run_date is ${dayN(7)} and the deleted occurrence is gone`, `next ${srvTpl.next_run_date}, ${occ().length} occurrence(s)`);
      await reloadBook();
      ok(!occ().length && !state.transactions.some(t => t.recurringSource === tplId && t.date === T), 'B-23: the repeat you deleted isn\'t added back at the next load',
         `${occ().length} on the server, ${state.transactions.filter(t => t.recurringSource === tplId).length} here`);
    }, '3');

    await section('B-23 duplicate', async () => {
      // Another device added today's occurrence first: the insert hits 23505.
      fresh(); state.userId = UID;
      const tplId = uuid(2, 11), tpl = weekly(tplId);
      state.transactions = [tpl];
      const tables = serverOf([tpl]), occId = await recurId(tplId, T);
      tables.transactions.push(Object.assign(asServerTxn({ id: occId, type: 'expense', amount: 50, description: 'QA weekly groceries', category: 'Groceries', account: 'DBS Checking', date: T, currency: 'SGD' }), { recurring_source: tplId }));
      Object.assign(window.__sb, { apply: true, tables });
      await runRecurring(); await sendNow();
      const occ = (window.__sb.tables.transactions || []).filter(r => r.recurring_source === tplId && r.date === T);
      const srvTpl = (window.__sb.tables.transactions || []).find(r => r.id === tplId) || {};
      ok(occ.length === 1 && tpl.nextRunDate === dayN(7) && srvTpl.next_run_date === dayN(7), '(control) an occurrence another device already added (23505) is skipped, and the repeat still moves on to next week',
         `${occ.length} on the server, next ${tpl.nextRunDate} here, ${srvTpl.next_run_date} there`);
    }, '3');

    await section('B-23 retag', async () => {
      fresh(); state.userId = UID;
      addAcc('OCBC Savings', 'Savings', 'SGD', 0);
      const g = 'tg_qa23';
      const out = addTxn({ id: uuid(1, 16), date: T, type: 'expense', category: 'Food & Drink', amount: 300, currency: 'SGD', account: 'DBS Checking', description: 'To savings', transferGroup: g, transferPeer: 'OCBC Savings' });
      const inn = addTxn({ id: uuid(2, 16), date: T, type: 'income', category: 'Food & Drink', amount: 300, currency: 'SGD', account: 'OCBC Savings', description: 'To savings', transferGroup: g, transferPeer: 'DBS Checking' });
      Object.assign(window.__sb, { apply: true, tables: serverOf([out, inn]) });
      window.__sb.failIf = q => (q.op === 'update' && q.patch && q.patch.category === 'Transfer' ? DROPPED : null);
      migrateTransferCategories(); await wait(30);
      const queued = (state.outbox || []).filter(o => o.table === 'transactions' && o.payload && o.payload.category === 'Transfer').map(o => o.rowId).sort();
      ok(out.category === 'Transfer' && JSON.stringify(queued) === JSON.stringify([out.id, inn.id].sort()), 'B-23: when the transfer retag can\'t reach the server, both rows wait in the outbox to be sent again', JSON.stringify(queued));
      window.__sb.failIf = null;
      await sendNow();
      const cats = (window.__sb.tables.transactions || []).filter(r => r.transfer_group === g).map(r => r.category);
      ok(cats.length === 2 && cats.every(c => c === 'Transfer'), 'B-23: ...and back online, both reach the server as Transfer', cats.join(', '));
    }, '3');

    // ── B-24 · New accounts keep owed, settles and receipts; "1,200" is 1200 ──
    const emptyServer = () => ({ transactions: [], accounts: state.accounts.map(asServerAcc), budgets: [], goals: [], bills: [], notes: [], backups: [], preferences: [] });
    await section('B-24 new account', async () => {
      fresh(); state.txnExtrasSynced = false;
      await loadFromServer(emptyServer());
      ok(state.txnExtrasSynced === true, 'B-24: on an account with no rows yet, the app finds the owed, settles and receipt columns', state.txnExtrasSynced);
      openTxnModal(); setType('expense', $('#tab-expense'));
      setSelectVal('txn-account', 'DBS Checking'); syncCurrencyToAccount(); setSelectVal('txn-cat', 'Food & Drink');
      $('#txn-amount').value = '90'; $('#txn-desc').value = 'QA dinner for three'; $('#txn-date').value = T;
      $('#txn-owed').checked = true; renderOwedField(); $('#txn-owed-by').hidden = false; $('#txn-owed-by').value = 'Alex';
      await saveTransaction(); await sendNow();
      const row = () => (window.__sb.tables.transactions || []).find(r => r.description === 'QA dinner for three');
      ok(row() && row().owed_by === 'Alex', 'B-24: ..."Someone will pay me back" (Alex) reaches the server from the first row', JSON.stringify(row() ? { owed_by: row().owed_by } : null));
      const local = state.transactions.find(t => t.description === 'QA dinner for three');
      _receiptBlob = new Blob(['qa'], { type: 'image/jpeg' }); _receiptRemove = false;
      if (local) await attachReceipt(local.id, Promise.resolve());
      await sendNow();
      const file = Object.keys(window.__sb.files || {}).find(k => k.indexOf('receipts/' + UID + '/') === 0);
      ok(!!file && row() && !!row().receipt_path, 'B-24: ...and so does a receipt photo', `file ${file || 'none'}, receipt_path ${row() && row().receipt_path}`);
      saveState();
      ok(lsBook().txnExtrasSynced === true, 'B-24: ...and the device remembers it, so a reload offline still sends them', lsBook().txnExtrasSynced);
      // Where update 008 hasn't run, the probe says so.
      state.txnExtrasSynced = false;
      window.__sb.failSelect = { transactions: q => (q.cols === 'owed_by' ? { code: '42703', message: 'column transactions.owed_by does not exist' } : null) };
      await loadFromServer(emptyServer());
      ok(state.txnExtrasSynced === false, '(control) where update 008 hasn\'t run (42703), they stay on this device', state.txnExtrasSynced);
    }, '3');

    await section('B-24 offline receipt', async () => {
      fresh(); state.userId = UID; state.txnExtrasSynced = true;
      const t = addTxn({ id: uuid(1, 15), date: T, type: 'expense', category: 'Health', amount: 45, currency: 'SGD', account: 'DBS Checking', description: 'QA pharmacy' });
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      try {
        $('#toast').textContent = '';
        _receiptBlob = new Blob(['qa'], { type: 'image/jpeg' }); _receiptRemove = false;
        await attachReceipt(t.id, Promise.resolve()); await wait(20);
        const said = txt($('#toast'));
        ok(/offline/i.test(said) && !Object.keys(window.__sb.files || {}).length, 'B-24: a receipt attached offline says why it can\'t be kept ("…you\'re offline…")', said || 'nothing said');
      } finally { delete navigator.onLine; }
    }, '3');

    await section('B-24 amounts', async () => {
      fresh(); renderAll(); showView('notes'); if (typeof setNotesTab === 'function') setNotesTab('plan'); await wait(5);
      $('#plan-text').value = 'QA road tax'; $('#plan-amount').value = '1,200'; $('#plan-kind').value = 'expense';
      if ($('#plan-currency')) setSelectVal('plan-currency', 'SGD');
      savePlanNote(); await wait(5);
      const n = (state.notes || []).find(x => x.text === 'QA road tax');
      ok(n && n.amount === 1200, 'B-24: "1,200" in the Notes amount box is saved as 1200', JSON.stringify(n ? n.amount : 'not saved'));
      addTxn({ date: T, type: 'expense', category: 'Shopping', amount: 1500, currency: 'SGD', account: 'DBS Checking', description: 'QA big TV' });
      addTxn({ date: T, type: 'expense', category: 'Food & Drink', amount: 50, currency: 'SGD', account: 'DBS Checking', description: 'QA small lunch' });
      // Filters an earlier section left set would hide both rows: start from none.
      renderAll(); showView('transactions'); clearFilters(); await wait(5);
      const list = () => txt($('#view-transactions'));
      const showing = () => ['QA big TV', 'QA small lunch'].filter(d => list().includes(d)).join(' + ') || 'neither row';
      try {
        ok(/QA big TV/.test(list()) && /QA small lunch/.test(list()), '(set-up) with no filter, both rows show', showing());
        $('#filter-min').value = '1,200'; renderTransactions(); await wait(5);
        ok(/QA big TV/.test(list()) && !/QA small lunch/.test(list()), 'B-24: Min "1,200" keeps the S$1,500 row and hides the S$50 one', `min box "${$('#filter-min').value}": ${showing()}`);
        $('#filter-min').value = ''; $('#filter-max').value = '1,200'; renderTransactions(); await wait(5);
        ok(!/QA big TV/.test(list()) && /QA small lunch/.test(list()), 'B-24: Max "1,200" keeps the S$50 row and hides the S$1,500 one', `max box "${$('#filter-max').value}": ${showing()}`);
      } finally { $('#filter-min').value = ''; $('#filter-max').value = ''; renderTransactions(); }
    }, '3');

    // ── B-42 (1) · Removing an asset purchase's funding sends null, not '' ───
    await section('B-42', async () => {
      fresh(); state.userId = UID;
      addAcc('MooMoo', 'Investment', 'SGD', 0);
      const g = 'ag_qa42';
      const asset = addTxn({ id: uuid(1, 14), date: T, type: 'asset', category: 'Investment', amount: 400, currency: 'SGD', account: 'MooMoo', description: 'Buy ETF', transferGroup: g, transferPeer: 'DBS Checking' });
      const leg = addTxn({ id: uuid(2, 14), date: T, type: 'expense', category: 'Investment', amount: 400, currency: 'SGD', account: 'DBS Checking', description: 'Buy ETF', transferGroup: g, transferPeer: 'MooMoo' });
      renderAll();
      await updateAssetFunding(asset.id, { amt: 400, desc: 'Buy ETF', cat: 'Investment', to: 'MooMoo', currency: 'SGD', date: T, notes: '', fundFrom: '' });
      await wait(20); await sendNow();
      const sent = [...(state.outbox || []).filter(o => o.rowId === asset.id).map(o => o.payload),
        ...window.__sb.calls.filter(c => c.op === 'update' && c.filters.some(f => f[0] === 'eq' && String(f[1][1]) === asset.id)).map(c => c.patch)].filter(p => p && 'transfer_group' in p);
      ok(sent.length > 0 && sent.every(p => p.transfer_group === null), 'B-42: removing the funding from an asset purchase sends transfer_group null, not \'\'', JSON.stringify(sent.map(p => p.transfer_group)));
      ok(!state.transactions.some(t => t.id === leg.id) && !asset.transferGroup, '(control) the funding row is gone and the purchase stands alone', `${state.transactions.length} rows, group "${asset.transferGroup || ''}"`);
    }, '3');

    // ══ Batch M · --fixes=m ═════════════════════════════════════════════════
    // The app parts of Batch M (Developer's entry of 2026-12-09), on the fake
    // server only: no live account and no live write.
    //   M-02: no site key yet on the PFMT host, so no robot check is loaded or
    //         drawn and every auth call goes without a token, as before; new
    //         passwords need 8 characters while an older, shorter one still
    //         signs in (Sign in, Forgot PIN, Change Password's check).
    //   M-01, M-07: Send again and Forgot password, start to end.
    //   M-05: Link Telegram before migration 012 (no telegram_links table).
    //   M-03: a transfer at 013's transaction limit (23514 "PFMT_LIMIT …") is
    //         saved whole or not at all, and the person is told in words.
    // The site key: every check here runs as on yapseng98.github.io, where
    // captchaKey() is TURNSTILE_SITE_KEY. Under file:// the app would use
    // Cloudflare's test key instead, so captchaKey is set to that for the run.
    const authLog = [];
    const spyAuth = (name, impl) => {
      const real = sb.auth[name];
      sb.auth[name] = async (...a) => { authLog.push({ name, a }); return impl ? impl(...a) : real(...a); };
      return () => { sb.auth[name] = real; };
    };
    const authCalls = name => authLog.filter(c => c.name === name);
    // The robot check's answer a call carried (resetPasswordForEmail: in its second argument).
    const tokenOf = c => { const o = c.name === 'resetPasswordForEmail' ? c.a[1] : (c.a[0] || {}).options; return o ? o.captchaToken : undefined; };
    const loginShown = on => { const ol = $('#login-overlay'); if (ol) ol.style.display = on ? 'flex' : 'none'; };
    const activePanel = () => ($$('#login-overlay .sn-login-panel.active')[0] || {}).id || '';
    const cfScripts = () => $$('script').filter(s => /challenges\.cloudflare\.com/.test(s.src || '')).length;
    // Runs fn as on the PFMT site today (no site key), then puts things back.
    async function onPfmtSite(fn) {
      const realKey = captchaKey, keep = { state: _cf.state, widgets: _cf.widgets }, hadTs = 'turnstile' in window, realTs = window.turnstile;
      // Under file:// earlier sections ran with Cloudflare's test key, and its
      // script may have drawn a widget in either box by now: put them aside,
      // so the boxes start empty as on a fresh page of the PFMT site.
      const drawn = ['#cf-auth', '#cf-pw'].map(id => [$(id), [...$(id).childNodes]]);
      drawn.forEach(([box]) => box.replaceChildren());
      // ...and a test-key script still on its way can't mark the widget ready meanwhile.
      const readyCb = window.pfmtCaptchaReady; window.pfmtCaptchaReady = () => {};
      const undo = [];
      try {
        captchaKey = () => TURNSTILE_SITE_KEY;   // what captchaKey() gives on yapseng98.github.io
        _cf.state = 'idle'; _cf.widgets = {};
        await fn(undo);
      } finally {
        undo.reverse().forEach(u => u());
        drawn.forEach(([box, nodes]) => box.replaceChildren(...nodes));
        if (readyCb) window.pfmtCaptchaReady = readyCb; else delete window.pfmtCaptchaReady;
        captchaKey = realKey; _cf.state = keep.state; _cf.widgets = keep.widgets;
        if (hadTs) window.turnstile = realTs; else delete window.turnstile;
        authLog.length = 0;
      }
    }

    // ── M-02 · No site key yet: no widget, and sign-in as before ─────────────
    await section('M-02 no site key', async () => {
      const realKey = captchaKey;
      ok(TURNSTILE_SITE_KEY === '' && /location\.hostname === PFMT_HOST \? TURNSTILE_SITE_KEY/.test(String(realKey)) && PFMT_HOST === 'yapseng98.github.io',
         'M-02: on the PFMT site the key is TURNSTILE_SITE_KEY, and it is still empty', `"${TURNSTILE_SITE_KEY}" · ${String(realKey)}`);
      const rendered = [];
      const spyTs = { render: (box, o) => { rendered.push(o.sitekey); return 'qa-w' + rendered.length; }, reset: () => {}, remove: () => {} };
      // (control) With a key, the spy sees the widget being drawn.
      const keep = { state: _cf.state, widgets: _cf.widgets }, hadTs = 'turnstile' in window, realTs = window.turnstile;
      window.turnstile = spyTs; _cf.state = 'ready'; _cf.widgets = {};
      loginShown(true); showAuthPanel('login');
      ok(rendered.length === 1 && rendered[0] === TURNSTILE_TEST_KEY, '(control) with a key, the sign-in screen draws the robot check (the spy sees it)', JSON.stringify(rendered));
      _cf.state = keep.state; _cf.widgets = keep.widgets; if (hadTs) window.turnstile = realTs; else delete window.turnstile;
      await onPfmtSite(async undo => {
        rendered.length = 0; window.turnstile = spyTs;
        const scripts0 = cfScripts();
        loginShown(true);
        for (const p of ['login', 'register', 'confirm', 'forgot', 'forgot-sent', 'newpw', 'login']) showAuthPanel(p);
        loginShown(false); showView('settings'); setSettingsGroup('account'); await wait(20);
        ok(!rendered.length && cfScripts() === scripts0 && _cf.state === 'idle' && !Object.keys(_cf.widgets).length && !$('#cf-auth').children.length && !$('#cf-pw').children.length,
           'M-02: with no site key, no screen loads or draws the robot check (sign in, create account, inbox, forgot password, new password, Change Password)',
           JSON.stringify({ rendered, scripts: cfScripts() - scripts0, state: _cf.state, widgets: Object.keys(_cf.widgets), auth: $('#cf-auth').children.length, pw: $('#cf-pw').children.length }));

        // An account made before the 8-character rule, with 6.
        twoPeople(); window.__sb.users[EA].password = 'abc123';
        undo.push(spyAuth('signInWithPassword'), spyAuth('updateUser'));
        await signInAs(EA, 'abc123');
        const si = authCalls('signInWithPassword');
        ok(state.userId === UA && state.transactions.some(t => t.description === 'A-only rent'), 'M-02: an older 6-character password still signs in through the form, and the book loads',
           `${state.userId} "${txt($('#sn-li-err'))}"`);
        ok(si.length === 1 && tokenOf(si[0]) === undefined && JSON.stringify(si[0].a[0]) === JSON.stringify({ email: EA, password: 'abc123', options: {} }),
           'M-02: ...and the sign-in carries no robot-check token (what goes out is email and password, as before)', JSON.stringify(si.map(c => c.a)));

        // Change Password: the check of the current password, then the new one.
        showView('settings'); setSettingsGroup('account'); await wait(10);
        const cp = async nw => { $('#prof-pw-current').value = 'abc123'; $('#prof-pw-new').value = nw; $('#prof-pw-confirm').value = nw; authLog.length = 0; await changePassword(); await wait(20); return txt($('#toast')); };
        const t7 = await cp('abc1234');
        ok(t7 === 'The new password needs at least 8 characters.' && !authLog.length, 'M-02: Change Password refuses a 7-character new password before asking the server', `"${t7}" ${JSON.stringify(authLog.map(c => c.name))}`);
        const t8 = await cp('abc12345');
        const chk = authCalls('signInWithPassword');
        ok(t8 === 'Password updated' && chk.length === 1 && chk[0].a[0].password === 'abc123' && tokenOf(chk[0]) === undefined && authCalls('updateUser').length === 1
           && window.__sb.users[EA].password === 'abc12345',
           'M-02: 8 characters are enough: the current password (6 characters) is checked with no token, and the password changes', `"${t8}" ${JSON.stringify(authLog.map(c => [c.name, tokenOf(c)]))}`);

        // Forgot PIN with the account password, no token.
        $('#applock-pin').value = PIN_A; $('#applock-pin-confirm').value = PIN_A; await saveAppLockPin();
        await asking(() => snLogout(), true);
        await signInAs(EA, 'abc12345');
        ok(pinAsked(), '(set-up) A has a PIN, and signing in again asks for it');
        showPinRecovery(); $('#pin-recovery-username').value = EA; $('#pin-recovery-password').value = 'abc12345';
        authLog.length = 0;
        await submitPinRecovery(); await wait(20);
        const pr = authCalls('signInWithPassword');
        ok(pr.length === 1 && tokenOf(pr[0]) === undefined && state.appLockEnabled === false && /PIN removed/.test(txt($('#toast'))),
           'M-02: Forgot PIN checks the account password with no token and removes the PIN', `${JSON.stringify(pr.map(c => tokenOf(c)))} lock ${state.appLockEnabled} "${txt($('#toast'))}"`);

        // A wrong password: the server's words, as before.
        await asking(() => snLogout(), true);
        await signInAs(EA, 'not-the-password');
        ok(!state.userId && txt($('#sn-li-err')) === 'Invalid login credentials', '(as before) a wrong password shows the server\'s words', `"${txt($('#sn-li-err'))}"`);
        ok(!rendered.length && cfScripts() === scripts0, 'M-02: ...and nothing on the way drew or loaded the robot check', JSON.stringify({ rendered, scripts: cfScripts() - scripts0 }));
      });
    }, 'm');

    // ── M-01 · Create account, "Check your inbox" and Send again ─────────────
    await section('M-01 confirm email', async () => {
      await onPfmtSite(async undo => {
        const NEW = 'qa-new@example.invalid', LATE = 'qa-late@example.invalid';
        undo.push(spyAuth('signUp', async ({ email }) => ({ data: { user: { id: 'qa-new', email }, session: null }, error: null })), spyAuth('resend'));
        const reg = async pw => {
          loginShown(true); showAuthPanel('register');
          $('#sn-reg-displayname').value = 'QA New'; $('#sn-reg-email').value = NEW; $('#sn-reg-password').value = pw; $('#sn-reg-confirm').value = pw;
          $('#sn-reg-btn').disabled = false; await doSNRegister(); await wait(20);
        };
        await reg('abc1234');
        ok(txt($('#sn-reg-err')) === 'The password needs at least 8 characters.' && !authCalls('signUp').length, 'M-02: Create account refuses a 7-character password before sending', `"${txt($('#sn-reg-err'))}"`);
        await reg('密码密码密码密');
        ok(txt($('#sn-reg-err')) === 'The password needs at least 8 characters.' && !authCalls('signUp').length, 'M-02: ...counted as a person sees them: 7 Chinese characters are 7, not 21 bytes', `"${txt($('#sn-reg-err'))}"`);
        ok($('#sn-reg-password').placeholder === 'Password (8 characters or more)', 'M-02: the password box says 8 characters or more', $('#sn-reg-password').placeholder);
        await reg('abcd1234');
        const su = authCalls('signUp');
        ok(su.length === 1 && su[0].a[0].password === 'abcd1234' && tokenOf(su[0]) === undefined && su[0].a[0].options.emailRedirectTo === authRedirect('confirm'),
           'M-02: 8 characters: Create account goes to the server, with no token', JSON.stringify(su.map(c => c.a)));
        ok(activePanel() === 'panel-confirm' && txt($('#sn-cf-body')) === `Open the link sent to ${NEW} to confirm your email, then sign in here.`,
           'M-01: "Check your inbox" names the email', `${activePanel()} "${txt($('#sn-cf-body'))}"`);
        $('#sn-cf-btn').click(); await wait(30);
        const rs = authCalls('resend');
        ok(rs.length === 1 && rs[0].a[0].type === 'signup' && rs[0].a[0].email === NEW && tokenOf(rs[0]) === undefined
           && txt($('#sn-cf-err')) === `Sent again to ${NEW}.` && $('#sn-cf-err').classList.contains('ok'),
           'M-01: Send again sends the email again, with no token, and says where', `${JSON.stringify(rs.map(c => c.a))} "${txt($('#sn-cf-err'))}"`);
        // Signing in before the link is opened.
        undo.push(spyAuth('signInWithPassword', async () => ({ data: {}, error: { code: 'email_not_confirmed', message: 'Email not confirmed', status: 400 } })));
        await signInAs(LATE, 'abcd1234');
        ok(!state.userId && !$('#sn-li-confirm').hidden && txt($('#sn-li-confirm-msg')) === `Confirm your email first. Open the link sent to ${LATE}.` && txt($('#sn-li-err')) === '',
           'M-01: signing in before confirming says so, with Send again', `"${txt($('#sn-li-confirm-msg'))}" err "${txt($('#sn-li-err'))}"`);
        authLog.length = 0;
        $('#sn-li-resend').click(); await wait(30);
        const rs2 = authCalls('resend');
        ok(rs2.length === 1 && rs2[0].a[0].email === LATE && tokenOf(rs2[0]) === undefined && txt($('#sn-li-err')) === `Sent again to ${LATE}.`,
           'M-01: ...and Send again there sends it to the email typed', `${JSON.stringify(rs2.map(c => c.a))} "${txt($('#sn-li-err'))}"`);
        undo.push(spyAuth('resend', async () => ({ data: {}, error: { status: 429, code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 37 seconds.' } })));
        $('#sn-li-resend').click(); await wait(30);
        ok(txt($('#sn-li-err')) === 'Wait 37 seconds before sending again.', 'M-01: too soon: it says how many seconds to wait', `"${txt($('#sn-li-err'))}"`);
      });
    }, 'm');

    // ── M-07 · Forgot password, and Set a new password from the link ─────────
    await section('M-07 forgot password', async () => {
      await onPfmtSite(async undo => {
        const WHO = 'qa-forgot@example.invalid';
        const SAME = `If an account uses ${WHO}, a link to set a new password goes to that address.`;
        let answer = async () => ({ data: {}, error: null });
        undo.push(spyAuth('resetPasswordForEmail', (...a) => answer(...a)));
        const ask = async () => {
          loginShown(true); showAuthPanel('login'); $('#sn-li-username').value = WHO;
          $$('#panel-login .sn-login-toggle').find(b => /Forgot password/.test(b.textContent)).click(); await wait(10);
          const carried = activePanel() === 'panel-forgot' && $('#sn-fp-email').value === WHO;
          authLog.length = 0; $('#sn-fp-btn').click(); await wait(30);
          return carried;
        };
        const carried = await ask();
        const rp = authCalls('resetPasswordForEmail');
        ok(carried, 'M-07: "Forgot password?" opens its panel with the email from Sign in', `${activePanel()} "${$('#sn-fp-email').value}"`);
        ok(rp.length === 1 && rp[0].a[0] === WHO && rp[0].a[1].redirectTo === authRedirect('reset') && tokenOf(rp[0]) === undefined
           && activePanel() === 'panel-forgot-sent' && txt($('#sn-fps-body')) === SAME,
           'M-07: Send link asks the server with no token, then says the link goes there if an account uses that email', `${JSON.stringify(rp.map(c => c.a))} ${activePanel()} "${txt($('#sn-fps-body'))}"`);
        for (const [label, err] of [['too many emails (429)', { status: 429, code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' }],
                                    ['any other refusal', { status: 400, code: 'validation_failed', message: 'Unable to validate email address: invalid format' }]]) {
          answer = async () => ({ data: {}, error: err });
          await ask();
          ok(activePanel() === 'panel-forgot-sent' && txt($('#sn-fps-body')) === SAME, `M-07: ${label}: the same reply, so it never tells whether an account exists`, `${activePanel()} "${txt($('#sn-fps-body'))}" "${txt($('#sn-fp-err'))}"`);
        }
        answer = async () => { throw new TypeError('Failed to fetch'); };
        await ask();
        ok(activePanel() === 'panel-forgot' && txt($('#sn-fp-err')) === TRANSLATIONS.en.fp_no_conn && !$('#sn-fp-btn').disabled,
           'M-07: no connection says so and stays on the panel', `${activePanel()} "${txt($('#sn-fp-err'))}"`);

        // The emailed link opens PFMT signed in for the reset (PASSWORD_RECOVERY).
        twoPeople();
        undo.push(spyAuth('updateUser'));
        window.__sb.session = { access_token: 'test-token-' + UA, user: { id: UA, email: EA } };
        showNewPassword(window.__sb.session);
        ok(activePanel() === 'panel-newpw' && txt($('#sn-np-for')) === `For ${EA}`, 'M-07: the reset link opens Set a new password, for that email', `${activePanel()} "${txt($('#sn-np-for'))}"`);
        const np = async (a, b) => { $('#sn-np-password').value = a; $('#sn-np-confirm').value = b; authLog.length = 0; await saveNewPassword(); await wait(30); };
        await np('abc1234', 'abc1234');
        ok(txt($('#sn-np-err')) === 'The new password needs at least 8 characters.' && !authCalls('updateUser').length, 'M-02: Set a new password refuses 7 characters before sending', `"${txt($('#sn-np-err'))}"`);
        await np('reset-pass-8', 'reset-pass-9');
        ok(txt($('#sn-np-err')) === 'Passwords do not match' && !authCalls('updateUser').length, 'M-07: the two boxes must match', `"${txt($('#sn-np-err'))}"`);
        window.__sb.calls.length = 0;
        await np('reset-pass-8', 'reset-pass-8');
        const so = window.__sb.calls.filter(c => c.op === 'signOut');
        ok(authCalls('updateUser').length === 1 && so.length === 1 && so[0].scope === 'others' && !!window.__sb.session && state.userId === UA
           && state.transactions.some(t => t.description === 'A-only rent') && txt($('#toast')) === 'Password changed. Other devices are signed out.' && $('#login-overlay').style.display === 'none',
           'M-07: 8 characters save; other devices are signed out, this one stays in and A\'s book opens', `${JSON.stringify(so)} session ${!!window.__sb.session} ${state.userId} "${txt($('#toast'))}"`);
        await asking(() => snLogout(), true);
        await signInAs(EA, 'reset-pass-8');
        ok(state.userId === UA, '(control) the new password signs in', `${state.userId} "${txt($('#sn-li-err'))}"`);
        // Cancel and sign out: this device only.
        await asking(() => snLogout(), true);
        window.__sb.session = { access_token: 'test-token-' + UA, user: { id: UA, email: EA } };
        showNewPassword(window.__sb.session); window.__sb.calls.length = 0;
        $$('#panel-newpw .sn-login-toggle').find(b => /Cancel and sign out/.test(b.textContent)).click(); await wait(30);
        const so2 = window.__sb.calls.filter(c => c.op === 'signOut');
        ok(so2.length === 1 && so2[0].scope === 'local' && !window.__sb.session && activePanel() === 'panel-login' && !state.userId,
           'M-07: "Cancel and sign out" signs out this device only and goes back to Sign in', `${JSON.stringify(so2)} ${activePanel()}`);
      });
    }, 'm');

    // ── M-05 · Link Telegram before migration 012 ────────────────────────────
    await section('M-05 before 012', async () => {
      const realInvoke = sb.functions.invoke, realFetch = window.fetch, notifyCalls = [], e0 = errors.length;
      try {
        // The owner's alerts as set up before Batch M: a chat id saved in Settings, alerts on.
        state.userId = UID; state.userEmail = 'qa-test@example.invalid';
        Object.assign(state, { telegramChatId: '111111', notifyBudget: true, notifyBills: true, telegramLinked: false, telegramMoved: false });
        Object.assign(window.__sb, { noTables: ['telegram_links'], tables: { preferences: [{ user_id: UID, telegram_chat_id: '111111', notify_budget: true, notify_bills: true }] } });
        window.fetch = async (url, opts) => { if (String(url) === String(NOTIFY_FN_URL)) { notifyCalls.push(String(url)); return new Response('{}', { status: 200 }); } return realFetch(url, opts); };
        window.__sb.calls.length = 0;
        showView('settings'); setSettingsGroup('alerts'); await wait(30);
        const tl = window.__sb.calls.filter(c => c.table === 'telegram_links');
        ok(tl.length >= 1 && tl.every(c => c.op === 'select'), '(set-up) Settings asks the server for the link; there is no telegram_links table yet (PGRST205)', JSON.stringify(tl.map(c => c.op)));
        ok(txt($('#tg-link-status')) === 'Not linked' && txt($('#tg-link-btn')) === 'Link Telegram' && shown($('#tg-link-btn')) && $('#tg-code').hidden && state.telegramLinked === false,
           'M-05: before migration 012, Settings reads "Not linked", with Link Telegram', `"${txt($('#tg-link-status'))}" "${txt($('#tg-link-btn'))}" code hidden ${$('#tg-code').hidden}`);
        ok(!/PGRST|schema cache|telegram_links/i.test(txt($('#view-settings')) + ' ' + txt($('#toast'))) && errors.length === e0,
           'M-05: ...with no server error on screen and no page error', errors.slice(e0).join(' | '));
        // Link Telegram while pfmt-telegram is still the live one: an action it
        // doesn't know has no Telegram secret, so it answers 403 {error:'forbidden'}.
        let asked = null;
        sb.functions.invoke = async (name, opts) => {
          asked = [name, opts && opts.body];
          const e = new Error('Edge Function returned a non-2xx status code'); e.name = 'FunctionsHttpError';
          e.context = new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
          return { data: null, error: e };
        };
        $('#tg-link-btn').click(); await wait(60);
        ok(asked && asked[0] === 'pfmt-telegram' && asked[1] && asked[1].action === 'link-code', '(set-up) Link Telegram asks pfmt-telegram for a code', JSON.stringify(asked));
        ok(txt($('#notify-status')) === 'Couldn\'t get a code: forbidden' && shown($('#notify-status')) && txt($('#tg-link-status')) === 'Not linked' && $('#tg-code').hidden
           && !$('#tg-link-btn').disabled && !$('#tg-link-btn').hidden && _tgPoll === null && state.telegramLinked === false && errors.length === e0,
           'M-05: ...the function as it is live today refuses; the app says it couldn\'t get a code, stays Not linked, and Link Telegram can be tapped again',
           `"${txt($('#notify-status'))}" status "${txt($('#tg-link-status'))}" poll ${_tgPoll} ${errors.slice(e0).join(' | ')}`);
        sb.functions.invoke = async () => { const e = new Error('Failed to send a request to the Edge Function'); e.name = 'FunctionsFetchError'; return { data: null, error: e }; };
        $('#tg-link-btn').click(); await wait(60);
        ok(/^Couldn't get a code: Failed to send a request/.test(txt($('#notify-status'))) && $('#tg-code').hidden && !$('#tg-link-btn').disabled && errors.length === e0,
           'M-05: ...and with no connection to the function, the same, with the reason', `"${txt($('#notify-status'))}"`);
        // A check for the link that runs anyway finds no table and changes nothing.
        _tgCode = { code: 'QA1234', url: 'https://t.me/qa_bot?start=QA1234', bot: 'qa_bot', expiresIso: new Date(Date.now() + 600000).toISOString(), expiresAt: Date.now() + 600000, expired: false };
        await checkTgLinked(); await wait(10);
        ok(state.telegramLinked === false && errors.length === e0, 'M-05: looking for the link with no table changes nothing', `${state.telegramLinked} ${errors.slice(e0).join(' | ')}`);
        stopTgPoll(); _tgCode = null; renderTelegramLink();
        // Send test and Check now ask for a link and call nothing.
        await sendTestNotification(); const st1 = txt($('#notify-status'));
        await runNotifyCheck(true); const st2 = txt($('#notify-status'));
        ok(st1 === 'Link Telegram first (Alerts on Telegram, above)' && st2 === st1 && !notifyCalls.length,
           'M-05: Send test message and Check my alerts now ask for a link first, and call nothing', `"${st1}" "${st2}" calls ${notifyCalls.length}`);
        // Saving the alert settings leaves the old chat id alone.
        window.__sb.calls.length = 0;
        await saveNotifySettings(true); await wait(20);
        const pw = window.__sb.calls.filter(c => c.table === 'preferences' && c.op !== 'select');
        ok(pw.length >= 1 && pw.every(c => !('telegram_chat_id' in (c.patch || c.row || {}))), 'M-05: saving alert settings never writes telegram_chat_id', JSON.stringify(pw.map(c => c.patch || c.row)));
        // Signing in before 012: the book loads as before.
        twoPeople(); window.__sb.noTables = ['telegram_links'];
        await signInAs(EA, PWA); await wait(20);
        ok(state.userId === UA && state.transactions.some(t => t.description === 'A-only rent') && state.telegramLinked === false && errors.length === e0,
           'M-05: signing in before migration 012 loads the book as before, and the link reads Not linked', `${state.userId} linked ${state.telegramLinked} ${errors.slice(e0).join(' | ')}`);
      } finally { sb.functions.invoke = realInvoke; window.fetch = realFetch; }
    }, 'm');

    // ── M-03 · A transfer at 013's transaction limit: whole or not at all ────
    // The fake server refuses an insert that would take this person past CAP
    // rows the way 013's statement trigger does: the whole statement, 23514,
    // "PFMT_LIMIT transactions 50000". Nothing of a refused request is kept.
    const LIMIT_SAID = 'Not saved: you\'ve reached the limit of 50,000 transactions. Everything already saved is safe. Ask whoever runs PFMT for a higher limit.';
    let CAP = 0;
    function atLimit() {
      serverIds(); state.userId = UID;
      Object.assign(window.__sb, { apply: true, tables: { transactions: state.transactions.map(asServerTxn), accounts: state.accounts.map(asServerAcc),
        budgets: [], goals: [], bills: [], preferences: [], backups: [], notes: [] } });
      window.__sb.failIf = q => {
        if (q.table !== 'transactions' || (q.op !== 'insert' && q.op !== 'upsert')) return null;
        const rows = window.__sb.tables.transactions, list = Array.isArray(q.row) ? q.row : [q.row];
        const added = list.filter(r => !rows.some(x => String(x.id) === String(r.id))).length;
        return rows.length + added > CAP ? { code: '23514', message: 'PFMT_LIMIT transactions 50000', details: null, hint: 'One person can keep up to 50000 rows in transactions. Nothing was added.' } : null;
      };
      return window.__sb.tables.transactions.length;
    }
    const onServer = desc => window.__sb.tables.transactions.filter(r => r.description === desc);
    const onDevice = desc => state.transactions.filter(t => t.description === desc);
    // Every request that named one leg of the pair: did it carry both?
    const legRequests = desc => window.__sb.calls.filter(c => c.table === 'transactions' && (c.op === 'upsert' || c.op === 'insert'))
      .map(c => (Array.isArray(c.row) ? c.row : [c.row]).filter(r => r.description === desc).length).filter(n => n > 0);
    async function transferViaForm(desc, amount) {
      openTxnModal(); setType('transfer', $('#tab-transfer'));
      setSelectVal('txn-account', 'DBS Checking'); syncCurrencyToAccount();
      populateToAccounts('OCBC Savings'); setSelectVal('txn-to-account', 'OCBC Savings'); updateTransferUI();
      $('#txn-amount').value = String(amount); $('#txn-desc').value = desc; $('#txn-date').value = T;
      await saveTransaction(); await wait(20); await sendNow();
    }
    const badgeText = () => { const el = $('#sync-badge'); return el && !el.hidden ? txt(el) : ''; };

    await section('M-03 transfer at the limit', async () => {
      const n0 = atLimit();
      const dbs = state.accounts.find(a => a.name === 'DBS Checking'), ocbc = state.accounts.find(a => a.name === 'OCBC Savings');
      const before = [balanceOn(dbs, T), balanceOn(ocbc, T)];
      // Room for one more row: the pair is refused whole.
      CAP = n0 + 1;
      await transferViaForm('QA limit transfer', 300);
      const refused = rejectedWrites().filter(o => o.payload && o.payload.description === 'QA limit transfer');
      ok(onServer('QA limit transfer').length === 0, 'M-03: with room for one row, neither leg of a S$300 transfer reaches the server', `${onServer('QA limit transfer').length} on the server`);
      ok(legRequests('QA limit transfer').every(n => n === 2), 'M-03: ...every request carried both legs (never one alone)', JSON.stringify(legRequests('QA limit transfer')));
      ok(refused.length === 2 && new Set(refused.map(o => o.payload.transfer_group)).size === 1 && !(state.outbox || []).some(o => o.payload && o.payload.description === 'QA limit transfer'),
         'M-03: ...both legs wait together in Sync problems, nothing half queued', `${refused.length} refused`);
      ok(txt($('#toast')) === LIMIT_SAID, 'M-03: the person is told at once, in words', `"${txt($('#toast'))}"`);
      ok(/^\s*2\b/.test(badgeText()) && $('#sync-badge svg.line-ico') && /changes not saved/.test(badgeText()), 'M-03: the sync badge shows 2 changes not saved, with its warning icon (D-20)', `"${badgeText()}"`);
      ok(onDevice('QA limit transfer').length === 2 && balanceOn(dbs, T) === r2(before[0] - 300) && balanceOn(ocbc, T) === r2(before[1] + 300),
         '(as before) this device keeps both legs: DBS −S$300 and OCBC +S$300, together', `${onDevice('QA limit transfer').length} legs; DBS ${before[0]}→${balanceOn(dbs, T)}, OCBC ${before[1]}→${balanceOn(ocbc, T)}`);
      openSyncProblems(); await wait(10);
      const listed = txt($('#syncprob-list'));
      ok(listed.split(LIMIT_SAID).length - 1 === 2 && /New transaction: QA limit transfer/.test(listed), 'M-03: Sync problems lists both legs with the limit in words', listed.slice(0, 300));
      // The limit is raised: Try again on one leg sends both, together.
      CAP = n0 + 50; window.__sb.calls.length = 0;
      $('#syncprob-list .dc-actions .btn-ghost').click(); await wait(60); await sendNow();
      ok(onServer('QA limit transfer').length === 2 && legRequests('QA limit transfer').every(n => n === 2) && !rejectedWrites().length,
         'M-03: Try again on one leg sends both legs, in one request', `${onServer('QA limit transfer').length} on the server; requests ${JSON.stringify(legRequests('QA limit transfer'))}; ${rejectedWrites().length} still refused`);
      closeSyncProblems();
      // Room for two: saved whole.
      CAP = window.__sb.tables.transactions.length + 2;
      await transferViaForm('QA room for two', 120);
      ok(onServer('QA room for two').length === 2 && !rejectedWrites().length, '(control) with room for two rows the transfer is saved whole', `${onServer('QA room for two').length} on the server`);
    }, 'm');

    await section('M-03 the 100-row cut', async () => {
      const n0 = atLimit();
      // 99 rows waiting (an import while offline), then a transfer: the first
      // request would hold 99 rows and the transfer's first leg. Room for 100.
      CAP = n0 + 100;
      window.__sb.failWrites = true;
      for (let i = 1; i <= 99; i++) {
        const t = { id: newId(), type: 'expense', amount: 1, description: 'QA queued ' + i, category: 'Food & Drink', account: 'DBS Checking', date: T, notes: '', currency: 'SGD', created: nowStamp() };
        state.transactions.unshift(t);
        await dbInsert('transactions', { id: t.id, user_id: UID, type: 'expense', amount: 1, description: t.description, category: t.category, account: t.account, date: T, notes: '', currency: 'SGD' });
      }
      await transferViaForm('QA cut transfer', 200);
      ok((state.outbox || []).length === 101, '(set-up) 99 rows and the transfer\'s 2 legs are waiting', (state.outbox || []).length);
      window.__sb.failWrites = false; window.__sb.calls.length = 0;
      await sendNow(); await sendNow();
      const queuedIn = window.__sb.tables.transactions.filter(r => /^QA queued /.test(r.description)).length;
      ok(queuedIn === 99, '(control) the 99 rows reach the server', queuedIn);
      ok(onServer('QA cut transfer').length === 0 && legRequests('QA cut transfer').every(n => n === 2),
         'M-03: the 100-row cut never splits the transfer: it went whole in its own request and was refused whole (room for 1 left)',
         `${onServer('QA cut transfer').length} legs on the server; requests ${JSON.stringify(legRequests('QA cut transfer'))}`);
      ok(rejectedWrites().length === 2 && txt($('#toast')) === LIMIT_SAID, 'M-03: ...both legs wait in Sync problems, and the person is told', `${rejectedWrites().length} refused; "${txt($('#toast'))}"`);
    }, 'm');

    await section('M-03 funded purchase and Discard', async () => {
      const n0 = atLimit();
      state.accounts.push({ id: uuid(9, 3), name: 'MooMoo', type: 'Investment', institution: 'Moomoo', balance: 0, currency: 'SGD', icon: '' });
      window.__sb.tables.accounts.push(asServerAcc(state.accounts[state.accounts.length - 1]));
      renderAll();
      const dbs = state.accounts.find(a => a.name === 'DBS Checking'), was = balanceOn(dbs, T);
      CAP = n0;   // no room
      openTxnModal(); setType('asset', $('#tab-asset'));
      setSelectVal('txn-account', 'MooMoo'); syncCurrencyToAccount();
      populateFundAccounts('DBS Checking'); setSelectVal('txn-fund-account', 'DBS Checking'); updateAssetUI();
      $('#txn-amount').value = '400'; $('#txn-desc').value = 'QA limit purchase'; $('#txn-date').value = T;
      await saveTransaction(); await wait(20); await sendNow();
      ok(onDevice('QA limit purchase').length === 2 && onServer('QA limit purchase').length === 0 && legRequests('QA limit purchase').every(n => n === 2)
         && rejectedWrites().length === 2 && txt($('#toast')) === LIMIT_SAID,
         'M-03: at the limit, a S$400 purchase funded from DBS: neither the purchase nor its funding reaches the server, and the person is told',
         `${onDevice('QA limit purchase').length} here, ${onServer('QA limit purchase').length} there; requests ${JSON.stringify(legRequests('QA limit purchase'))}; "${txt($('#toast'))}"`);
      // Discard my change on one leg: both go, and the device matches the server again.
      openSyncProblems(); await wait(10);
      $('#syncprob-list .dc-actions .btn-coral').click(); await wait(150);
      ok(!onDevice('QA limit purchase').length && !rejectedWrites().length && balanceOn(dbs, T) === was && state.transactions.length === window.__sb.tables.transactions.length,
         'M-03: Discard on one leg gives up both; DBS is back where it was, and this device matches the server',
         `${onDevice('QA limit purchase').length} legs left, ${rejectedWrites().length} refused, DBS ${was}→${balanceOn(dbs, T)}, ${state.transactions.length} here vs ${window.__sb.tables.transactions.length} there`);
    }, 'm');

    // ══ Wave 1 · --fixes=w1 ═════════════════════════════════════════════════
    // The page's clock at noon on `ymd` while fn runs (synchronously), then the real one again.
    const RealDate = Date, NEXT = nextMonthKey(M0), on = d => `${M0}-${String(d).padStart(2, '0')}`;
    const onDay = (ymd, fn) => {
      const [y, m, d] = ymd.split('-').map(Number), at = new RealDate(y, m - 1, d, 12).getTime();
      function FakeDate(...a) { return new.target ? (a.length ? new RealDate(...a) : new RealDate(at)) : RealDate(); }
      Object.assign(FakeDate, { now: RealDate.now, parse: RealDate.parse, UTC: RealDate.UTC });
      FakeDate.prototype = RealDate.prototype;
      window.Date = FakeDate;
      try { return fn(); } finally { window.Date = RealDate; }
    };

    // ── D-30 · Pay on Home dates the payment from its own row, never the month bar ──
    // The Code Reviewer's must-fix and the CEO's call (until Finance's M-4): Pay
    // only on bills due in today's month. Each case sets the page's clock to a
    // fixed day of this month while Home is drawn and Pay is tapped, so it holds
    // on any day; this run covers 1366, 390 and 320px.
    await section('D-30 Pay dates', async () => {
      fresh();
      const home = (ymd, inView, tap, lang = 'en') => onDay(ymd, () => {
        state.filterMonth = inView; state.language = lang; renderAll(); showView('dashboard'); renderProOverview();
        const els = $$('#pro-overview .pro-next-list .pro-row');
        const rows = els.map(r => { const p = $('.pr-pay', r), s = $('.pr-name', r); return { name: s ? s.firstChild.textContent.trim() : '', text: txt(r), pay: p && { el: p, text: txt(p), shown: shown(p) } }; });
        const out = { rows, fit: document.documentElement.scrollWidth <= innerWidth + 1 && els.every(r => shown(r) && r.getBoundingClientRect().right <= innerWidth + 1) };
        const row = tap && rows.find(r => r.name === tap);
        if (row && row.pay) { row.pay.el.click(); out.date = $('#txn-date').value; closeTxnModal(); }
        if (lang !== 'en') { state.language = 'en'; renderAll(); }
        return out;
      });
      const payOf = (h, name) => { const r = h.rows.find(x => x.name === name); return r && r.pay; };
      const listed = (h, name) => h.rows.some(r => r.name === name);
      const rowsOf = h => h.rows.map(r => r.text).join(' | ');
      // Case A, on the 9th: Phone plan due the 14th, Electricity (amount varies) late since the 3rd.
      state.bills = [
        { id: 'qa-w1-elec', name: 'Electricity', amount: 120, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 3, amountVaries: true, isActive: true, notes: '' },
        { id: 'qa-w1-phone', name: 'Phone plan', amount: 40, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 14, amountVaries: false, isActive: true, notes: '' }];
      const a = home(on(9), M1, 'Phone plan'), late = home(on(9), M1, 'Electricity'), ctl = home(on(9), M0, 'Phone plan');
      ok(a.date === on(9), `D-30: on the 9th with last month in view, Pay on Phone plan (due the 14th) dates it ${on(9)}, in this month (it was ${M1}-14)`, a.date);
      ok(late.date === on(3), `D-30: …and Pay on Electricity (late since the 3rd) dates it ${on(3)} (it was ${M1}-03)`, late.date);
      ok(payOf(a, 'Phone plan') && payOf(a, 'Phone plan').shown && payOf(a, 'Electricity') && payOf(a, 'Electricity').shown && a.fit, 'D-30: both rows show Pay and fit the screen', rowsOf(a));
      ok(ctl.date === on(9), `D-30: (control) this month in view: ${on(9)}`, ctl.date);
      // Case B, on the 28th: Phone plan (due the 3rd) paid on the 3rd, so next month's is listed; Gym is late since the 20th.
      state.bills = [
        { id: 'qa-w1-phone', name: 'Phone plan', amount: 40, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 3, amountVaries: false, isActive: true, notes: '' },
        { id: 'qa-w1-gym', name: 'Gym', amount: 30, currency: 'SGD', category: 'Sport', account: 'DBS Checking', dueDay: 20, amountVaries: false, isActive: true, notes: '' }];
      addTxn({ date: on(3), type: 'expense', category: 'Bills', amount: 40, currency: 'SGD', account: 'DBS Checking', description: 'Phone plan' });
      ['en', 'zh'].forEach(lang => {
        const b = home(on(28), M0, 'Phone plan', lang), gymPay = payOf(b, 'Gym');
        ok(listed(b, 'Phone plan') && !payOf(b, 'Phone plan') && b.date === undefined && gymPay && gymPay.shown && gymPay.text === (lang === 'zh' ? '付款' : 'Pay') && b.fit,
           `D-30: on the 28th, in ${lang === 'zh' ? '中文' : 'English'}: next month's Phone plan (due ${NEXT}-03) is listed without Pay; this month's late Gym has it`, rowsOf(b));
      });
    }, 'w1');

    // ── D-30 · Bills: no Mark paid on a later month's bills (until M-4) ──────
    // The Code Reviewer's should-fix and the CEO's call, as for Pay on Home: on
    // the 28th with next month in view, Mark paid dated Phone plan (due the 3rd)
    // today, in this month, and next month's bill stayed unpaid.
    await section('D-30 Mark paid later month', async () => {
      fresh();
      state.bills = [
        { id: 'qa-w1-phone', name: 'Phone plan', amount: 40, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 3, amountVaries: false, isActive: true, notes: '' },
        { id: 'qa-w1-gym', name: 'Gym', amount: 30, currency: 'SGD', category: 'Sport', account: 'DBS Checking', dueDay: 20, amountVaries: false, isActive: true, notes: '' }];
      const bills = (inView, lang) => onDay(on(28), () => {
        state.filterMonth = inView; state.language = lang; renderAll(); showView('bills');
        const rows = $$('#bills-list .bill-row');
        const out = { logs: rows.map(r => { const b = $('.bill-log', r); return b && shown(b) ? txt(b) : ''; }), unpaid: rows.filter(r => !r.matches('.is-paid, .is-paused, .is-notyet')).length,
                      fit: document.documentElement.scrollWidth <= innerWidth + 1 && rows.every(r => shown(r) && r.getBoundingClientRect().right <= innerWidth + 1) };
        if (lang !== 'en') { state.language = 'en'; renderAll(); }
        return out;
      });
      [['en', 'Mark paid', 'English'], ['zh', '标记已付', '中文']].forEach(([lang, word, name]) => {
        const later = bills(NEXT, lang), now = bills(M0, lang), before = bills(M1, lang);
        ok(later.unpaid === 2 && later.logs.every(l => !l) && later.fit, `D-30: on the 28th with next month in view (${name}), Bills shows no ${word} on its 2 unpaid bills`, JSON.stringify(later));
        ok([now, before].every(b => b.unpaid === 2 && b.logs.join() === `${word},${word}` && b.fit), `D-30: (as before) this month and last month keep ${word} on both unpaid bills (${name})`, JSON.stringify([now, before]));
      });
    }, 'w1');

    // ══ Release 1 · --fixes=r1 ══════════════════════════════════════════════
    // The safety fixes that ship with v2.6 (fix-list-2026-12-23.md). Each
    // check below fails on the v2.6 build before them (ce8d085c3720).
    // Waits here are for a state, with a deadline, never a fixed time.
    const until = async (cond, ms = 5000) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await new Promise(r => setTimeout(r, 15)); return !!cond(); };
    const r1Tables = () => ({ transactions: state.transactions.map(asServerTxn), accounts: state.accounts.map(asServerAcc), budgets: [], goals: [], bills: [],
      preferences: [], backups: [], notes: [] });
    const r1Add = async (desc, amount, date, extra) => {
      openTxnModal(); setType('expense', $('#tab-expense'));
      $('#txn-amount').value = String(amount); $('#txn-desc').value = desc; $('#txn-date').value = date;
      setSelectVal('txn-account', 'DBS Checking'); $('#txn-currency').value = 'SGD'; setSelectVal('txn-cat', 'Food & Drink');
      if (extra) extra();
      await saveTransaction();
      return state.transactions.find(t => t.description === desc);
    };

    // ── QA-M1 · Two tabs offline: one tab's unsent change survives the other's save ──
    // QA's steps: tabs A and B open, offline; A adds a row; B adds a row; A is
    // closed. B's save wrote its whole copy over A's waiting change. Here this
    // page is one tab, and the other tab's saves are written to the device
    // copy as that tab writes them (and announced as a 'storage' event).
    await section('QA-M1 two tabs', async () => {
      fresh(); serverIds();
      Object.assign(state, { userId: UID, bookUser: UID });
      window.__sb.apply = true; window.__sb.tables = r1Tables();
      window.__sb.failWrites = true;                 // offline: every change waits
      saveState();
      // Each run's own opIds, as real ones are: the laptop and phone runs share one browser's storage.
      const runTag = Math.random().toString(36).slice(2, 10);
      const otherTab = (desc, amount, n) => {
        const copy = lsBook();
        const row = { id: uuid(n, 31), type: 'expense', amount, description: desc, category: 'Food & Drink', account: 'DBS Checking', date: T, notes: '', currency: 'SGD', created: T + ' 10:00:00' };
        copy.transactions = [row].concat(copy.transactions || []);
        copy.outbox = (copy.outbox || []).concat({ opId: `qa-r1-other-op-${runTag}-${n}`, table: 'transactions', kind: 'upsert', rowId: row.id, userId: UID, notBefore: 0, tries: 0,
          payload: { id: row.id, user_id: UID, type: 'expense', amount, description: desc, category: 'Food & Drink', account: 'DBS Checking', date: T, notes: '', currency: 'SGD' } });
        return JSON.stringify(copy);
      };
      // The other tab saves its row; this tab hasn't heard yet, and adds its own through the form.
      localStorage.setItem(LS_KEY, otherTab('Tab B offline snack', 3, 1));
      await r1Add('Tab A offline coffee', 7, T);
      const dev = lsBook(), devRows = (dev.transactions || []).map(t => t.description), devOps = (dev.outbox || []).map(o => o.payload && o.payload.description);
      ok(devRows.includes('Tab A offline coffee') && devRows.includes('Tab B offline snack') && devOps.includes('Tab A offline coffee') && devOps.includes('Tab B offline snack'),
         'QA-M1: a save keeps the other tab\'s unsent row on the device: both rows and both waiting changes', JSON.stringify({ devRows: devRows.slice(0, 4), devOps }));
      ok(state.transactions.some(t => t.description === 'Tab B offline snack'), 'QA-M1: ...and this tab shows the other tab\'s row');
      // The other tab saves again; the page is told, as a browser tells it.
      const third = otherTab('Tab C offline lunch', 5, 2);
      localStorage.setItem(LS_KEY, third);
      showView('transactions');
      window.dispatchEvent(new StorageEvent('storage', { key: LS_KEY, newValue: third, oldValue: null, storageArea: localStorage }));
      // Taken within ~0.1 s (R1-S1: at most one copy per 100 ms), and drawn without a save.
      const heard = await until(() => /Tab C offline lunch/.test($$('#all-txns .txn-row').map(txt).join(' | ')), 2000);
      const listed = $$('#all-txns .txn-row').map(txt).join(' | ');
      ok(heard && state.transactions.some(t => t.description === 'Tab C offline lunch') && /Tab C offline lunch/.test(listed) && /3 not synced/.test(txt($('#sync-badge'))),
         'QA-M1: another tab\'s save shows here at once: its row is listed and the badge counts 3 not synced', `badge "${txt($('#sync-badge'))}"`);
      // This tab saves again; a tab opened now has every row; back online, each goes once.
      saveState();
      const kept = lsBook();
      ok(['Tab A offline coffee', 'Tab B offline snack', 'Tab C offline lunch'].every(d => (kept.outbox || []).some(o => o.payload && o.payload.description === d)),
         'QA-M1: after this tab saves again, the device copy a new tab would open holds all three waiting changes', JSON.stringify((kept.outbox || []).map(o => o.payload && o.payload.description)));
      window.__sb.failWrites = false; window.__sb.calls.length = 0;
      await flushOutbox();
      const sent = window.__sb.calls.filter(c => c.op === 'upsert').flatMap(c => [].concat(c.row)).map(r => r.description);
      const there = window.__sb.tables.transactions.map(r => r.description);
      ok(['Tab A offline coffee', 'Tab B offline snack', 'Tab C offline lunch'].every(d => there.includes(d) && sent.filter(x => x === d).length === 1) && !outbox().length,
         'QA-M1: back online, all three reach the server, once each', JSON.stringify(sent));
    }, 'r1');

    // ── QA-M2 · A stale tab or device doesn't put back an old amount ─────────
    // Both show Lunch S$10. Another device changes it to S$12. This one (not
    // refreshed) only renames it. The server must keep S$12.
    await section('QA-M2 stale edit', async () => {
      fresh();
      addTxn({ date: T, type: 'expense', category: 'Food & Drink', amount: 10, currency: 'SGD', account: 'DBS Checking', description: 'Lunch' });
      const tg = 'tg_qa_r1';
      addTxn({ date: T, type: 'expense', category: 'Transfer', amount: 100, currency: 'SGD', account: 'DBS Checking', description: 'To savings', transferGroup: tg });
      state.accounts.push({ id: uuid(2, 7), name: 'OCBC Savings', type: 'Savings', institution: 'OCBC', balance: 0, currency: 'SGD', icon: '' });
      addTxn({ date: T, type: 'income', category: 'Transfer', amount: 100, currency: 'SGD', account: 'OCBC Savings', description: 'To savings', transferGroup: tg });
      serverIds();
      Object.assign(state, { userId: UID, bookUser: UID });
      window.__sb.apply = true; window.__sb.tables = r1Tables();
      const lunch = state.transactions.find(t => t.description === 'Lunch');
      const srv = id => window.__sb.tables.transactions.find(r => r.id === String(id));
      // The other device's edit reaches the server; this page still shows S$10.
      srv(lunch.id).amount = 12;
      openTxnModal(lunch.id);
      ok($('#txn-amount').value.replace(/[^\d.]/g, '') === '10.00' || $('#txn-amount').value === '10', '(set-up) this page still shows S$10', $('#txn-amount').value);
      $('#txn-desc').value = 'Lunch with team';
      window.__sb.calls.length = 0;
      await saveTransaction(); await flushOutbox();
      const upd = window.__sb.calls.filter(c => c.op === 'update' && c.table === 'transactions');
      ok(+srv(lunch.id).amount === 12 && srv(lunch.id).description === 'Lunch with team', 'QA-M2: renaming on an out-of-date page keeps the S$12 another device saved, with the new name',
         JSON.stringify({ amount: srv(lunch.id).amount, description: srv(lunch.id).description }));
      ok(upd.length === 1 && JSON.stringify(Object.keys(upd[0].patch)) === '["description"]', 'QA-M2: ...only the description is sent', JSON.stringify(upd.map(c => c.patch)));
      // A transfer: the other device moved S$150; this page only renames it.
      const legs = state.transactions.filter(t => t.transferGroup === tg);
      legs.forEach(l => { srv(l.id).amount = 150; });
      openTxnModal(legs[0].id);
      $('#txn-desc').value = 'Savings for the trip';
      window.__sb.calls.length = 0;
      await saveTransaction(); await flushOutbox();
      const both = legs.map(l => srv(l.id));
      ok(both.every(r => +r.amount === 150 && r.description === 'Savings for the trip' && r.transfer_group === tg),
         'QA-M2: a transfer renamed on an out-of-date page keeps both legs at the S$150 another device saved, both renamed, still one pair', JSON.stringify(both.map(r => [r.amount, r.description, r.transfer_group])));
      // (as before) a real change of amount on this page still goes.
      openTxnModal(lunch.id); $('#txn-amount').value = '13';
      await saveTransaction(); await flushOutbox();
      ok(+srv(lunch.id).amount === 13 && state.transactions.find(t => t.id === lunch.id).amount === 13, '(as before) changing the amount here sends it: S$13 on the server and here', srv(lunch.id).amount);
    }, 'r1');

    // ── QA-S1 · A repeat with a past start is caught up right after saving ───
    await section('QA-S1 repeat catch-up', async () => {
      fresh(); serverIds();
      Object.assign(state, { userId: UID, bookUser: UID });
      window.__sb.apply = true; window.__sb.tables = r1Tables();
      const start = monthsBack(2) + '-01', want = [monthsBack(1) + '-01', M0 + '-01'];
      const tpl = await r1Add('QA Netflix', 19.98, start, () => { $('#txn-repeat').value = 'monthly'; updateRepeatHint(); });
      ok(tpl && /Added automatically from/.test($('#txn-repeat-hint').textContent), '(set-up) the row is saved, with the "Added automatically from …" hint');
      const made = () => state.transactions.filter(t => tpl && t.recurringSource === tpl.id).map(t => t.date).sort();
      await until(() => made().length >= want.length);
      ok(JSON.stringify(made()) === JSON.stringify(want), `QA-S1: right after saving, the repeats due since ${start} are added (${want.join(', ')}), without a reload`, JSON.stringify(made()));
      const onServer = (window.__sb.tables.transactions || []).filter(r => tpl && r.recurring_source === tpl.id).map(r => r.date).sort();
      ok(JSON.stringify(onServer) === JSON.stringify(want), 'QA-S1: ...and they are on the server, so another device shows the same total', JSON.stringify(onServer));
      await runRecurring();
      ok(made().length === want.length, 'QA-S1: (as before) a later load adds nothing twice', JSON.stringify(made()));
    }, 'r1');

    // ── QA-S2 · Bills on a phone: the amount in full, and Mark paid in words ─
    await section('QA-S2 bills phone', async () => {
      fresh();
      state.bills = [
        { id: 'qa-r1-elec', name: 'Electricity', amount: 120, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 1, amountVaries: false, isActive: true, notes: '' },
        { id: 'qa-r1-stream', name: 'Streaming', amount: 1234.5, currency: 'MYR', category: 'Entertainment', account: '', dueDay: 28, amountVaries: false, isActive: true, notes: '' }];
      ['en', 'zh'].forEach(lang => {
        state.language = lang; applyLanguage(); renderAll(); showView('bills');
        const rows = $$('#bills-list .bill-row').map(r => {
          const a = $('.bill-amt', r), b = $('.bill-log', r), ra = a.getBoundingClientRect(), rb = b ? b.getBoundingClientRect() : null, words = b && $('span', b);
          return { amt: txt(a), whole: a.scrollWidth <= a.clientWidth + 1, clear: !rb || !(ra.right > rb.left + 0.5 && ra.left < rb.right && ra.top < rb.bottom && ra.bottom > rb.top),
                   words: words && shown(words) ? txt(words) : '', inside: r.getBoundingClientRect().right <= innerWidth + 1 };
        });
        const word = lang === 'zh' ? '标记已付' : 'Mark paid';
        ok(rows.length === 2 && rows.every(r => r.whole && r.clear && r.inside), `QA-S2: at ${innerWidth}px (${lang}) each bill's amount shows in full, clear of Mark paid (S$120.00, RM1,234.50)`, JSON.stringify(rows));
        ok(rows.every(r => r.words === word), `QA-S2: ...and Mark paid shows its words ("${word}"), never a bare "+"`, JSON.stringify(rows.map(r => r.words)));
      });
      state.language = 'en'; applyLanguage();
    }, 'r1');

    // ── QA-S3 · First run: "Add an account first"; an empty book's words ─────
    await section('QA-S3 first run', async () => {
      fresh(); state.accounts = []; renderAll();
      openTxnModal();
      const box = $('#txn-noacct');
      ok(box && shown(box) && /Add an account first/.test(txt(box)) && shown($('#txn-noacct-btn')) && txt($('#txn-noacct-btn')) === 'Add an account',
         'QA-S3: + with no account says "Add an account first", with an "Add an account" button', box ? txt(box) : 'no box');
      ok(document.activeElement === $('#txn-noacct-btn'), 'QA-S3: ...and the focus is on that button (no keyboard over it on a phone)', document.activeElement && (document.activeElement.id || document.activeElement.tagName));
      $('#txn-amount').value = '5'; $('#txn-desc').value = 'Coffee';
      const n = state.transactions.length;
      await saveTransaction();
      ok(state.transactions.length === n && txt($('#toast')).includes('Add an account first'), 'QA-S3: Save with no account adds nothing and says "Add an account first"', `${state.transactions.length - n} added; toast "${txt($('#toast'))}"`);
      $('#txn-noacct-btn').click();
      ok(!$('#txn-modal').classList.contains('open') && $('#view-accounts').classList.contains('active') && $('#account-modal').classList.contains('open'),
         'QA-S3: the button goes to Accounts with Add Account open');
      $('#account-modal').classList.remove('open');
      state.accounts = [{ id: uuid(1, 7), name: 'DBS Checking', type: 'Savings', institution: 'DBS', balance: 5000, currency: 'SGD', icon: '' }];
      openTxnModal();
      ok(!shown($('#txn-noacct')), '(as before) with an account, the form has no such note'); closeTxnModal();
    }, 'r1');
    // The Transactions page: an empty book, an empty month, a filter.
    await section('QA-S3 empty words', async () => {
      fresh();
      const words = () => { showView('transactions'); renderTransactions(); return txt($('#all-txns')); };
      ['filter-period', 'filter-type', 'filter-cat', 'filter-cur', 'filter-acc', 'search-input', 'filter-min', 'filter-max'].forEach(id => { const el = $('#' + id); if (el) el.value = ''; });
      state.transactions = [];
      const empty = words();
      ok(/No transactions yet/.test(empty) && !/match your filters/.test(empty), 'QA-S3: an empty book says "No transactions yet", not "match your filters"', empty);
      addTxn({ date: M1 + '-05', type: 'expense', category: 'Food & Drink', amount: 4, currency: 'SGD', account: 'DBS Checking', description: 'Last month' });
      state.filterMonth = M0;
      const month = words();
      ok(month.includes(`No transactions in ${getMonthLabel(M0)}.`) && !/match your filters/.test(month), 'QA-S3: a month with none says "No transactions in <month>."', month);
      state.language = 'zh'; applyLanguage();
      const zh = words();
      ok(/没有交易/.test(zh) && !/没有符合筛选条件/.test(zh), 'QA-S3: ...and in Chinese', zh);
      state.language = 'en'; applyLanguage();
      $('#search-input').value = 'zzz';
      ok(/No transactions match your filters/.test(words()), '(as before) with a filter set, it says "No transactions match your filters."', words());
      $('#search-input').value = '';
    }, 'r1');

    // ── A-N3 · Confirm messages show names as typed ("A&B", not "A&amp;B") ──
    await section('A-N3 confirm text', async () => {
      fresh();
      state.accounts.push({ id: uuid(3, 7), name: 'A&B Savings', type: 'Savings', institution: '', balance: 0, currency: 'SGD', icon: '' });
      addTxn({ date: T, type: 'expense', category: 'Transfer', amount: 20, currency: 'SGD', account: 'DBS Checking', description: 'To A&B', transferGroup: 'tg_qa_amp', transferPeer: 'A&B Savings' });
      const leg = addTxn({ date: T, type: 'income', category: 'Transfer', amount: 20, currency: 'SGD', account: 'A&B Savings', description: 'To A&B', transferGroup: 'tg_qa_amp', transferPeer: 'DBS Checking' });
      state.bills = [{ id: 'qa-r1-amp', name: 'Water & gas', amount: 30, currency: 'SGD', category: 'Bills', account: '', dueDay: 2, amountVaries: false, isActive: true, notes: '' }];
      state.notes = [{ id: 'qa-r1-note', text: 'Rent & food <b>', kind: '', amount: null, currency: 'SGD', dueDate: '', created: T + 'T10:00:00.000Z', doneAt: '', txnId: '', pinned: false, account: '' }];
      renderAll();
      const asked = async fn => { const p = fn(); await until(() => $('#confirm-modal').classList.contains('open')); const m = $('#confirm-msg').textContent; confirmResolve(false); await p; return m; };
      const tm = await asked(() => deleteTransaction(leg.id));
      ok(tm.includes('A&B Savings') && !/&amp;/.test(tm), 'A-N3: deleting a transfer names "A&B Savings" as typed', tm);
      const bm = await asked(() => deleteBill('qa-r1-amp'));
      ok(bm.includes('Water & gas') && !/&amp;/.test(bm), 'A-N3: deleting a bill names "Water & gas" as typed', bm);
      const nm = await asked(() => deletePlanNote('qa-r1-note'));
      ok(nm.includes('Rent & food <b>') && !/&amp;|&lt;/.test(nm) && !$('#confirm-msg b'), 'A-N3: deleting a note shows its words as typed, and as text, not markup', nm);
      ok(state.transactions.some(t => t.id === leg.id) && state.bills.length === 1 && state.notes.length === 1, '(as before) Cancel deletes nothing');
    }, 'r1');

    // ── v2.6 date · What's new says when it shipped ──────────────────────────
    await section('R1 date', async () => {
      // By version, not position: a later release adds its entry on top (v2.7, the month calendar).
      const v26 = WHATS_NEW.find(e => e.v === '2.6'), v25 = WHATS_NEW.find(e => e.v === '2.5');
      ok(v26 && v26.date === '2026-12-23', 'Release 1: v2.6 is dated 23 Dec 2026, the day it ships', v26 ? `${v26.v} ${v26.date}` : 'no v2.6 entry');
      ok(v25 && v25.en.some(l => l.includes('If Telegram is already set up, it keeps working.')), '(as before) v2.5 keeps "If Telegram is already set up, it keeps working."');
    }, 'r1');

    // ══ Release 1 · the Code Reviewer's fixes (R1-M1, S1 and nits) ═════════
    // Another tab's save, written to the device copy and announced as a browser does.
    const otherTabRow = (copy, desc, n, runTag) => {
      const row = { id: uuid(n, 32), type: 'expense', amount: 1, description: desc, category: 'Shopping', account: 'DBS Checking', date: T, notes: '', currency: 'SGD', created: T + ' 10:00:00' };
      copy.transactions = [row].concat(copy.transactions || []);
      copy.outbox = (copy.outbox || []).concat({ opId: `qa-r1r-op-${runTag}-${n}`, table: 'transactions', kind: 'upsert', rowId: row.id, userId: UID, notBefore: 0, tries: 0,
        payload: { id: row.id, user_id: UID, type: 'expense', amount: 1, description: desc, category: 'Shopping', account: 'DBS Checking', date: T, notes: '', currency: 'SGD' } });
      return row;
    };
    const announce = (text, set) => { set(text); window.dispatchEvent(new StorageEvent('storage', { key: LS_KEY, newValue: text, oldValue: null, storageArea: localStorage })); };

    // ── R1-S1 · Another tab's burst of saves (an import): taken once, drawn once, no save back ──
    await section('R1-S1 burst', async () => {
      fresh(); serverIds();
      Object.assign(state, { userId: UID, bookUser: UID });
      window.__sb.apply = true; window.__sb.tables = r1Tables();
      window.__sb.failWrites = true;
      saveState(); showView('transactions');
      const runTag = Math.random().toString(36).slice(2, 10);
      const realRender = window.renderAll, realSet = Storage.prototype.setItem;
      const set = text => realSet.call(localStorage, LS_KEY, text);
      let renders = 0, saves = 0;
      window.renderAll = function () { renders++; return realRender.apply(this, arguments); };
      // A rate fetch an earlier section started saves its rates when it ends: not this tab answering.
      if (typeof _fxFetching !== 'undefined' && _fxFetching) await _fxFetching.catch(() => {});
      Storage.prototype.setItem = function (k) { if (k === LS_KEY) saves++; return realSet.apply(this, arguments); };
      try {
        const copy = lsBook();
        for (let n = 1; n <= 60; n++) { otherTabRow(copy, `Burst row ${n}`, n, runTag); announce(JSON.stringify(copy), set); }
        const all = await until(() => outbox().length === 60 && /Burst row 60/.test($$('#all-txns .txn-row').map(txt).join(' | ')), 3000);
        ok(all && state.transactions.filter(t => /^Burst row /.test(t.description)).length === 60 && /60 not synced/.test(txt($('#sync-badge'))),
           'R1-S1: 60 saves from another tab in a burst: all 60 rows are here and listed, and the badge counts 60 not synced', `${outbox().length} waiting; badge "${txt($('#sync-badge'))}"`);
        ok(renders === 1, 'R1-S1: ...the page is drawn once, not once per save', `${renders} draws`);
        ok(saves === 0, 'R1-S1: ...and this tab writes nothing back to the device (no event for the other tab to answer)', `${saves} writes`);
      } finally { window.renderAll = realRender; Storage.prototype.setItem = realSet; }
    }, 'r1');

    // ── R1 · A window open when another tab saves: drawn as it closes (Cancel) ──
    await section('R1 redraw after Cancel', async () => {
      fresh(); serverIds();
      Object.assign(state, { userId: UID, bookUser: UID });
      window.__sb.apply = true; window.__sb.tables = r1Tables();
      window.__sb.failWrites = true;
      saveState(); showView('transactions'); renderAll();
      const runTag = Math.random().toString(36).slice(2, 10);
      openTxnModal();
      const copy = lsBook(), row = otherTabRow(copy, 'Other tab tea', 1, runTag);
      announce(JSON.stringify(copy), text => localStorage.setItem(LS_KEY, text));
      const listed = () => $$('#all-txns .txn-row').map(txt).join(' | ').includes('Other tab tea');
      const taken = await until(() => outbox().some(o => o.rowId === row.id), 2000);
      ok(taken && !listed() && $('#txn-modal').classList.contains('open'), 'R1: with the form open, another tab\'s row is taken in, and nothing is redrawn under the form');
      closeTxnModal();                               // Cancel
      ok(await until(listed, 2000), 'R1: Cancel: the row is listed as the form closes');
    }, 'r1');

    // ── R1-M1 · A transfer edit the server refuses on one leg keeps the pair ──
    await section('R1-M1 pair refused', async () => {
      fresh();
      state.accounts.push({ id: uuid(2, 7), name: 'OCBC Savings', type: 'Savings', institution: 'OCBC', balance: 0, currency: 'SGD', icon: '' });
      const tg = 'tg_qa_r1m1';
      addTxn({ date: T, type: 'expense', category: 'Transfer', amount: 1000, currency: 'SGD', account: 'DBS Checking', description: 'To savings', transferGroup: tg });
      addTxn({ date: T, type: 'income', category: 'Transfer', amount: 1000, currency: 'SGD', account: 'OCBC Savings', description: 'To savings', transferGroup: tg });
      serverIds();
      Object.assign(state, { userId: UID, bookUser: UID });
      window.__sb.apply = true; window.__sb.tables = r1Tables();
      const out = state.transactions.find(t => t.transferGroup === tg && t.type === 'expense');
      const onServer = () => window.__sb.tables.transactions.filter(r => r.transfer_group === tg).map(r => `${r.account} ${+r.amount}`).sort().join(' / ');
      // The leaving leg's update is refused for good (a database check), the other would pass.
      window.__sb.failIf = q => (q.op === 'update' && JSON.stringify(q.filters || []).includes(String(out.id))) ? { code: '23514', message: 'refused (test)' } : null;
      openTxnModal(out.id); $('#txn-amount').value = '1250';
      await saveTransaction(); await flushOutbox();
      ok(onServer() === 'DBS Checking 1000 / OCBC Savings 1000', 'R1-M1: S$1,000 → S$1,250 refused on one leg: the server keeps both legs at S$1,000, never one at S$1,250', onServer());
      const rej = rejectedWrites();
      ok(rej.length === 2 && rejectedUnit(rej[0].opId).length === 2 && !outbox().length, 'R1-M1: ...Sync problems holds both legs\' changes, and Discard or Try again acts on both', `${rej.length} refused`);
      window.__sb.failIf = null;
      retryRejected(rej[0].opId);
      ok(await until(() => !rejectedWrites().length && !outbox().length && onServer() === 'DBS Checking 1250 / OCBC Savings 1250', 3000),
         'R1-M1: Try again, now accepted: both legs land at S$1,250', onServer());
    }, 'r1');

    // ── R1 · An edit with no account left still saves ────────────────────────
    await section('R1 edit without accounts', async () => {
      fresh();
      const row = addTxn({ date: T, type: 'expense', category: 'Food & Drink', amount: 8, currency: 'SGD', account: 'DBS Checking', description: 'Old lunch' });
      state.accounts = []; renderAll();
      openTxnModal(row.id);
      ok(!shown($('#txn-noacct')), 'R1: editing a row when no account is left: no "Add an account first" note');
      $('#txn-amount').value = '9'; $('#toast').textContent = '';
      await saveTransaction();
      const now = state.transactions.find(t => t.id === row.id);
      ok(now && now.amount === 9 && !$('#txn-modal').classList.contains('open') && !txt($('#toast')).includes('Add an account first'),
         'R1: ...and Save keeps the edit (S$8 → S$9), as before v2.6', `${now && now.amount}; toast "${txt($('#toast'))}"`);
      openTxnModal();
      ok(shown($('#txn-noacct')), '(as QA-S3) a new row still says "Add an account first"'); closeTxnModal();
    }, 'r1');

    // ── R1 · Bills: Tab goes through a bill's buttons in the order they show ──
    await section('R1 bills tab order', async () => {
      fresh();
      state.bills = [{ id: 'qa-r1-tab', name: 'Electricity', amount: 120, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 1, amountVaries: false, isActive: true, notes: '' }];
      renderAll(); showView('bills');
      const r = $('#bills-list .bill-row');
      const name = b => (b.classList.contains('bill-log') ? 'Mark paid' : b.classList.contains('edit') ? 'Edit' : b.classList.contains('del') ? 'Delete' : '?');
      const btns = r ? $$('button', r).filter(shown) : [];
      const box = b => b.getBoundingClientRect(), mid = b => (box(b).top + box(b).bottom) / 2;
      const sameLine = (a, b) => Math.abs(mid(a) - mid(b)) < Math.min(box(a).height, box(b).height) / 2;
      const seen = btns.slice().sort((a, b) => (sameLine(a, b) ? box(a).left - box(b).left : mid(a) - mid(b))).map(name);
      const tab = btns.map(name);
      ok(tab.length === 3 && tab.join() === seen.join(), `R1: at ${innerWidth}px Tab goes through a bill's buttons in the order they show (${seen.join(', ')})`, `Tab: ${tab.join(', ')} · screen: ${seen.join(', ')}`);
      ok(innerWidth > 600 ? seen[0] === 'Mark paid' : seen[2] === 'Mark paid', `(as QA-S2) Mark paid shows ${innerWidth > 600 ? 'first on a laptop' : 'under Edit and Delete on a phone'}`, seen.join(', '));
    }, 'r1');

    // ── OLD-1 · A book saved by the old app opens unchanged ──────────────────
    const FX = window.__FIXTURE;
    // B-36 takes market moves and balance corrections out of income and
    // spending on purpose; Net, balances, Money in and out and the rest stay.
    // The rule, written here independently of the app's:
    const adjustKind = t => t.transferGroup ? null : t.category === 'Gain/Loss' ? 'market' : t.category === 'Balance correction' ? 'correction'
      : (t.category === 'Other' && String(t.description || '').trim() === 'Balance correction' && String(t.notes || '').indexOf('Balance updated to ') === 0) ? 'correction' : null;
    const ADJ_CATS = ['Gain/Loss', 'Balance correction', 'Other'];
    const catKey = c => (c === 'Investment costs' ? 'Investment' : c);
    // Income and spending as totals, and per category except the ones B-36 moves.
    function canon(figs) {
      const f = JSON.parse(JSON.stringify(figs));
      Object.values(f.statements).forEach(list => list.forEach(s => {
        s.incomeTotal = r2((s.income || []).reduce((x, i) => x + i.amt, 0));
        s.spendingTotal = r2((s.spending || []).reduce((x, i) => x + i.amt, 0));
        s.income = (s.income || []).filter(i => !ADJ_CATS.includes(catKey(i.cat))).map(i => [catKey(i.cat), i.amt]);
        // By category name: a line B-39 takes to S$0 changes its place in the list, not its figures.
        s.spending = (s.spending || []).filter(i => !ADJ_CATS.includes(catKey(i.cat))).map(i => [catKey(i.cat), i.amt, i.spent, i.back])
          .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
      }));
      return f;
    }
    // The old app's figures, moved as B-36 says they move (only with 1b, and
    // only for a book made before 1b went live: da19fad already shows them).
    const BEFORE_1B = ['4161637', '4ee10e7'];
    // B-39 (Batch 2), written independently of the app: where a category was
    // paid back more than was spent in a month, the old app counted all the
    // spending, and all the payback as a refund. Now the spending stops at 0:
    // the payback offsets exactly what was spent (out of Money in and Money
    // out alike) and only the extra stays a refund, so Net never moves. Claims
    // paybacks are neutral and never offset. Every book made before Batch 2.
    const BEFORE_2 = ['4161637', '4ee10e7', 'da19fad'];
    const nextYM = ym => { let [y, m] = ym.split('-').map(Number); if (++m === 13) { m = 1; y++; } return y + '-' + String(m).padStart(2, '0'); };
    function paybackMoves(txns, fallback) {
      const by = {};
      txns.forEach(t => {
        if (t.transferGroup || adjustKind(t) || (t.type !== 'expense' && t.type !== 'payback') || (t.type === 'payback' && t.category === 'Claims')) return;
        const k = [t.date.slice(0, 7), t.currency || fallback, t.category].join('|'), a = by[k] = by[k] || { spent: 0, back: 0 };
        a[t.type === 'expense' ? 'spent' : 'back'] += +t.amount;
      });
      return Object.entries(by).filter(([, a]) => a.spent > 0 && a.back > a.spent + 0.005)
        .map(([k, a]) => { const [mk, cur, cat] = k.split('|'); return { mk, cur, cat, s: r2(a.spent) }; });
    }
    function expected(figs, txns, fallback, rev, budgets) {
      const want = canon(figs);
      if (holds('1b') && BEFORE_1B.includes(rev)) b36Moves(want, txns, fallback);
      if (holds('2') && BEFORE_2.includes(rev)) paybackMoves(txns, fallback).forEach(m => {
        (want.statements[m.mk] || []).filter(s => s.cur === m.cur).forEach(s => {
          s.moneyIn = r2(s.moneyIn - m.s); s.moneyOut = r2(s.moneyOut - m.s); s.kept = r2(s.kept + m.s); s.spendingTotal = r2(s.spendingTotal - m.s);
          s.spending.filter(e => e[0] === catKey(m.cat)).forEach(e => { e[1] = r2(e[1] - m.s); e[3] = r2(e[3] + m.s); });
        });
        (want.budgets[m.mk] || []).filter(b => b[0] === m.cat && b[1] === m.cur).forEach(b => {
          const was = b[2]; b[2] = r2(was - m.s);
          // The month after, a roll over budget has that much more left to roll.
          const bud = (budgets || []).find(x => x.rollover && x.category === m.cat && (x.currency || fallback) === m.cur);
          if (!bud) return;
          const roll = sp => Math.min(+bud.amount, Math.max(0, r2(+bud.amount - sp)));
          (want.budgets[nextYM(m.mk)] || []).filter(n => n[0] === m.cat && n[1] === m.cur).forEach(n => { n[3] = r2(n[3] + roll(b[2]) - roll(was)); });
        });
      });
      return want;
    }
    function b36Moves(want, txns, fallback) {
      const adj = {};
      txns.filter(adjustKind).forEach(t => { const k = t.date.slice(0, 7) + '|' + (t.currency || fallback); const a = adj[k] = adj[k] || { in: 0, out: 0, other: 0 };
        if (t.type === 'income') a.in += +t.amount; else if (t.type === 'expense') { a.out += +t.amount; if (t.category === 'Other') a.other += +t.amount; } });
      Object.keys(want.statements).forEach(mk => want.statements[mk].forEach(s => { const a = adj[mk + '|' + s.cur]; if (!a) return;
        s.kept = r2(s.kept - a.in + a.out); s.incomeTotal = r2(s.incomeTotal - a.in); s.spendingTotal = r2(s.spendingTotal - a.out); }));
      Object.keys(want.budgets).forEach(mk => want.budgets[mk].forEach(b => { const a = adj[mk + '|' + b[1]]; if (a && b[0] === 'Other') b[2] = r2(b[2] - a.other); }));
    }
    // Every fixture: the book and backup each live app made (4161637 wrote
    // format 2, 4ee10e7 format 3). The owner may hold either.
    const FIXES = window.__FIXTURES || (FX ? [FX] : []);
    ok(FIXES.length > 0, 'OLD: the old-book fixtures are loaded (test/e2e/fixtures/)', 'none found');
    for (const FX of FIXES) {
      const oldTxns = () => { try { return JSON.parse(FX.book).transactions || []; } catch (e) { return []; } };
      const oldBudgets = () => { try { return JSON.parse(FX.book).budgets || []; } catch (e) { return []; } };
      const moved = () => (holds('1b') && BEFORE_1B.includes(FX.rev) ? ` (B-36's moves expected: ${oldTxns().filter(adjustKind).length} rows)` : '')
        + (holds('2') && BEFORE_2.includes(FX.rev) ? ` (B-39's moves expected: ${paybackMoves(oldTxns(), 'SGD').map(m => `${m.mk} ${m.cur} ${m.cat} ${m.s}`).join(', ') || 'none'})` : '');
      await section(`OLD-1 ${FX.rev}`, async () => {
        localStorage.setItem(LS_KEY, FX.book);
        ok(loadState(), `OLD-1: the app reads the book the old app (${FX.rev}) saved`);
        renderAll(); await wait(30);
        const d = diff(expected(FX.figures, oldTxns(), 'SGD', FX.rev, oldBudgets()), canon(figures(FX.months)));
        ok(d.length === 0, `OLD-1: every balance, statement month, budget, bill and goal is what the old app (${FX.rev}) showed${moved()}`, d.join(' | '));
        // Opening every page and saving again changes nothing that was there.
        PAGES.forEach(v => showView(v)); await wait(30);
        saveState();
        const was = JSON.parse(FX.bookResaved || FX.book), now = lsBook();
        const changed = Object.keys(was).filter(k => JSON.stringify(was[k]) !== JSON.stringify(now[k]));
        ok(changed.length === 0, `OLD-1: saving it again leaves every stored field as the old app (${FX.rev}) left it`, changed.map(k => k + ': ' + diff(was[k], now[k]).slice(0, 2).join(' ; ')).join(' | '));
        ok(!/NaN|undefined/.test(document.querySelector('.main').textContent), `OLD-1: no page shows NaN or undefined with the ${FX.rev} book`);
      }, 'old');

      await section(`OLD-2 ${FX.rev}`, async () => {
        const old = JSON.parse(FX.backup), fmt = old.pfmt_backup && old.pfmt_backup.format_version;
        ok(fmt === 2 || fmt === 3, `OLD-2: the ${FX.rev} backup is format 2 or 3`, fmt);
        await loadFromServer(fmt === 2 ? v2ToServer(old, UID) : v3ToServer(old, UID));
        const want = expected(FX.figures, oldTxns(), 'SGD', FX.rev, oldBudgets()), rm = restoreMoves(want, old.budgets, old.transactions, 'SGD');
        const d = diff(want, canon(figures(FX.months)));
        ok(d.length === 0, `OLD-2: restored from the format-${fmt} file (${FX.rev}), every balance, statement month, budget, bill and goal is the same${moved()}${holds('2') ? ` (B-10's restore move expected: ${rm} limit${rm === 1 ? '' : 's'})` : ''}`, d.join(' | '));
        // What the app writes now still holds every value the old file held.
        localStorage.setItem(LS_KEY, FX.book); loadState(); renderAll();
        const now = await captureDownload(() => exportFullBackup());
        let f = null; try { f = JSON.parse(now.text); } catch (e) {}
        const lost = [];
        if (f && f.pfmt_backup.format_version === 3) {
          const byId = (rows, id) => (rows || []).find(r => r.id === id);
          const same = (x, y) => x === y || ((x === '' || x === null || x === undefined) && (y === '' || y === null || y === undefined)) || (typeof x === 'number' && Math.abs(x - y) < 0.005)
            || JSON.stringify(x) === JSON.stringify(y);
          const check = (table, rows, map, key) => (rows || []).forEach(r => { const n = byId(f[table], r[key]); if (!n) { lost.push(`${table} ${r[key]} missing`); return; }
            Object.entries(map).forEach(([oldK, newK]) => { if (!same(r[oldK], n[newK])) lost.push(`${table}.${oldK}: ${JSON.stringify(r[oldK])} → ${JSON.stringify(n[newK])}`); }); });
          const same1 = ks => Object.fromEntries(ks.map(k => [k, k]));
          if (fmt === 2) {
            check('transactions', old.transactions, same1(['date', 'type', 'amount', 'description', 'category', 'account', 'currency', 'notes', 'transfer_group', 'transfer_peer', 'is_recurring', 'recurring_frequency', 'next_run_date', 'recurring_source']), 'sys_id');
            check('accounts', old.accounts, same1(['name', 'type', 'institution', 'currency', 'starting_balance', 'is_active', 'icon', 'sort_order']), 'sys_id');
            check('budgets', old.budgets, same1(['category', 'amount', 'currency', 'alert_amount', 'rollover']), 'sys_id');
            check('goals', old.goals, Object.assign(same1(['name', 'icon', 'target', 'current', 'target_date', 'remarks', 'currency', 'linked_account']), { monthly_contribution: 'monthly' }), 'sys_id');
            check('bills', old.bills, same1(['name', 'amount', 'currency', 'category', 'account', 'due_day', 'amount_varies', 'is_active', 'notes']), 'sys_id');
          } else {
            // Format 3 is database rows: every column of every row, by id.
            ['accounts', 'transactions', 'budgets', 'goals', 'bills', 'notes'].forEach(t => check(t, old[t], same1([...new Set((old[t] || []).flatMap(Object.keys))]), 'id'));
            Object.keys(old.device || {}).forEach(k => { if (!same(old.device[k], (f.device || {})[k])) lost.push(`device.${k}`); });
          }
          Object.keys(old.preferences || {}).forEach(k => { if (!same(old.preferences[k], (f.preferences || {})[k])) lost.push(`preferences.${k}`); });
        } else lost.push('the app does not write format 3 (B-04)');
        ok(lost.length === 0, `OLD-2: a backup made now holds every value the format-${fmt} file (${FX.rev}) held`, lost.slice(0, 8).join(' | '));
      }, 'old');

      // B-20 on a book from before B-20: the device says whose book it is only
      // through prefsUser. The owner signing in to their own book clears
      // nothing, whether prefsUser is their id or was never set (Code Checker,
      // Batch 3 nit). Their unsent setting is sent as them.
      for (const pu of [UID, null]) await section(`OLD-3 ${FX.rev} prefsUser ${pu ? 'same' : 'unset'}`, async () => {
        const book = JSON.parse(FX.book);
        book.prefsUser = pu; book.prefsPending = pu ? { trend_months: 12 } : {};   // pending settings are kept by column
        localStorage.setItem(LS_KEY, JSON.stringify(book));
        ok(loadState(), `OLD-3: the app reads the ${FX.rev} book`);
        state.userId = null;
        const old = JSON.parse(FX.backup), fmt = old.pfmt_backup && old.pfmt_backup.format_version;
        Object.assign(window.__sb, { apply: true, tables: fmt === 2 ? v2ToServer(old, UID) : v3ToServer(old, UID) });
        let mid = null;
        window.__sb.onSelect = () => { if (!mid) mid = { txns: state.transactions.length, bills: (state.bills || []).length, notes: (state.notes || []).length, searches: (state.savedSearches || []).length }; };
        await _onSNAuthSuccess({ access_token: 'test-token', user: { id: UID, email: 'qa-test@example.invalid' } });
        window.__sb.onSelect = null;
        const was = { txns: (book.transactions || []).length, bills: (book.bills || []).length, notes: (book.notes || []).length, searches: (book.savedSearches || []).length };
        ok(mid && JSON.stringify(mid) === JSON.stringify(was), `OLD-3: the owner signing in to their own ${FX.rev} book (prefsUser ${pu ? 'their id' : 'never set'}) clears nothing on the device`, `${JSON.stringify(mid)} vs ${JSON.stringify(was)}`);
        ok(!Object.keys(state.heldPrefs || {}).length && !Object.keys(state.heldDevice || {}).length, `OLD-3: ...and holds nothing aside for anyone else`, JSON.stringify({ heldPrefs: state.heldPrefs, heldDevice: Object.keys(state.heldDevice || {}) }));
        if (pu) {
          if (typeof flushPrefs === 'function') await flushPrefs(); await wait(20);
          const sent = window.__sb.calls.some(c => c.table === 'preferences' && c.op !== 'select' && /"trend_months":12/.test(JSON.stringify(c.row || c.patch || {})));
          ok(sent && state.trendMonths === 12, `OLD-3: ...and the owner's unsent setting (trend months 12) is kept and sent`, `${state.trendMonths}, sent ${sent}`);
        }
        const want = expected(FX.figures, oldTxns(), 'SGD', FX.rev, oldBudgets()); restoreMoves(want, old.budgets, old.transactions, 'SGD');
        const d = diff(want, canon(figures(FX.months)));
        ok(d.length === 0, `OLD-3: ...and every balance, statement month, budget, bill and goal is the same as OLD-2 (${FX.rev})`, d.join(' | '));
      }, 'old');
    }

    finish();
  }, 120);
