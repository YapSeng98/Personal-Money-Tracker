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
    // A format-2 file's rows as the database holds them, by the documented
    // mapping (architect.md PM-03: sys_id is id, created is created_at,
    // monthly_contribution is monthly). Format 2 holds no notes.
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
          currency: b.currency, rollover: b.rollover, period_start: nul(b.period_start), period_end: nul(b.period_end), created_at: ts() })),
        goals: f.goals.map(g => ({ id: g.sys_id, user_id: uid, name: g.name, icon: g.icon, target: g.target, current: g.current, monthly: g.monthly_contribution,
          target_date: nul(g.target_date), remarks: g.remarks, currency: g.currency, linked_account: nul(g.linked_account), created_at: ts() })),
        bills: f.bills.map(b => ({ id: b.sys_id, user_id: uid, name: b.name, amount: b.amount, currency: b.currency, category: b.category, account: nul(b.account),
          due_day: b.due_day, amount_varies: b.amount_varies, is_active: b.is_active, notes: b.notes, created_at: ts() })),
        preferences: [Object.assign({ user_id: uid, display_name: f.user_profile.display_name, avatar_color: f.user_profile.avatar_color || null,
          monthly_income_target: f.user_profile.monthly_income_target }, f.preferences)],
        notes: [], backups: []
      };
    }
    // A format-3 file is already database rows; only user_id is added.
    function v3ToServer(f, uid) {
      const out = { backups: [] };
      ['accounts', 'transactions', 'budgets', 'goals', 'bills', 'notes'].forEach(k => { out[k] = (f[k] || []).map(r => Object.assign({}, r, { user_id: uid })); });
      out.preferences = [Object.assign({}, f.preferences || {}, { user_id: uid })];
      return out;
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
      bills: state.bills || [], notes: state.notes || [], currency: state.currency, language: state.language, reviewMonth: state.reviewMonth, filterMonth: state.filterMonth }));
    const M0 = localYM(), M1 = prevMonthKey(M0);
    function reset() {
      document.querySelectorAll('.modal.open').forEach(m => m.classList.remove('open'));
      if (typeof _pendingUndo !== 'undefined' && _pendingUndo) { try { clearTimeout(_pendingUndo.timer); } catch (e) {} _pendingUndo = null; }
      Object.assign(state, JSON.parse(JSON.stringify(SEED)), { userId: null, userEmail: '', outbox: [], outboxRejected: [] });
      Object.assign(window.__sb, { failWrites: false, failWith: null, tables: {}, apply: false, without: {}, noTables: [], readDelay: 0, writeDelay: 0, onSelect: null, pg: false });
      window.__sb.calls.length = 0;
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
    const section = async (id, fn) => {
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
      const d = diff(before, figures(months));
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
        const short = await attempt('right-pass-1', 'abc12');
        ok(short.updates === 0 && /6/.test(short.toast), 'B-06: a new password under 6 characters is refused in the app', JSON.stringify(short));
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
      ok(nb && Number(nb.alertAmount) === 800, 'B-07: Add Budget with a S$1,000 limit and Alert left alone saves an alert of S$800, not S$80', nb && nb.alertAmount);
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

    // ── OLD-1 · A book saved by the old app opens unchanged ──────────────────
    const FX = window.__FIXTURE;
    await section('OLD-1', async () => {
      ok(FX && FX.book, 'OLD-1: the old-book fixture is loaded (test/e2e/fixtures/)');
      if (!FX) return;
      localStorage.setItem(LS_KEY, FX.book);
      ok(loadState(), 'OLD-1: the app reads the old saved book');
      renderAll(); await wait(30);
      const d = diff(FX.figures, figures(FX.months));
      ok(d.length === 0, `OLD-1: every balance, statement month, budget, bill and goal is what the old app (${FX.rev}) showed`, d.join(' | '));
      // Opening every page and saving again changes nothing that was there.
      PAGES.forEach(v => showView(v)); await wait(30);
      saveState();
      const was = JSON.parse(FX.bookResaved || FX.book), now = lsBook();
      const changed = Object.keys(was).filter(k => JSON.stringify(was[k]) !== JSON.stringify(now[k]));
      ok(changed.length === 0, `OLD-1: saving it again leaves every stored field as the old app (${FX.rev}) left it`, changed.map(k => k + ': ' + diff(was[k], now[k]).slice(0, 2).join(' ; ')).join(' | '));
      ok(!/NaN|undefined/.test(document.querySelector('.main').textContent), 'OLD-1: no page shows NaN or undefined with the old book');
    });

    // ── OLD-2 · A format-2 backup restores unchanged ─────────────────────────
    await section('OLD-2', async () => {
      ok(FX && FX.backup, 'OLD-2: the format-2 backup fixture is loaded');
      if (!FX) return;
      const v2 = JSON.parse(FX.backup);
      ok(v2.pfmt_backup && v2.pfmt_backup.format_version === 2, 'OLD-2: the fixture is a format-2 file', v2.pfmt_backup && v2.pfmt_backup.format_version);
      await loadFromServer(v2ToServer(v2, UID));
      const d = diff(FX.figures, figures(FX.months));
      ok(d.length === 0, 'OLD-2: restored from the format-2 file, every balance, statement month, budget, bill and goal is the same', d.join(' | '));
      // What the app writes now still holds every value the old file held.
      localStorage.setItem(LS_KEY, FX.book); loadState(); renderAll();
      const now = await captureDownload(() => exportFullBackup());
      let f = null; try { f = JSON.parse(now.text); } catch (e) {}
      const lost = [];
      if (f && f.pfmt_backup.format_version === 3) {
        const byId = (rows, id) => (rows || []).find(r => r.id === id);
        const same = (x, y) => x === y || ((x === '' || x === null || x === undefined) && (y === '' || y === null || y === undefined)) || (typeof x === 'number' && Math.abs(x - y) < 0.005);
        const check = (table, rows, map) => rows.forEach(r => { const n = byId(f[table], r.sys_id); if (!n) { lost.push(`${table} ${r.sys_id} missing`); return; }
          Object.entries(map).forEach(([oldK, newK]) => { if (!same(r[oldK], n[newK])) lost.push(`${table}.${oldK}: ${JSON.stringify(r[oldK])} → ${JSON.stringify(n[newK])}`); }); });
        const same1 = ks => Object.fromEntries(ks.map(k => [k, k]));
        check('transactions', v2.transactions, same1(['date', 'type', 'amount', 'description', 'category', 'account', 'currency', 'notes', 'transfer_group', 'transfer_peer', 'is_recurring', 'recurring_frequency', 'next_run_date', 'recurring_source']));
        check('accounts', v2.accounts, same1(['name', 'type', 'institution', 'currency', 'starting_balance', 'is_active', 'icon', 'sort_order']));
        check('budgets', v2.budgets, same1(['category', 'amount', 'currency', 'alert_amount', 'rollover']));
        check('goals', v2.goals, Object.assign(same1(['name', 'icon', 'target', 'current', 'target_date', 'remarks', 'currency', 'linked_account']), { monthly_contribution: 'monthly' }));
        check('bills', v2.bills, same1(['name', 'amount', 'currency', 'category', 'account', 'due_day', 'amount_varies', 'is_active', 'notes']));
        Object.keys(v2.preferences).forEach(k => { if (!same(v2.preferences[k], (f.preferences || {})[k])) lost.push(`preferences.${k}`); });
      } else lost.push('the app does not write format 3 yet (B-04)');
      ok(lost.length === 0, 'OLD-2: a backup made now holds every value the format-2 file held', lost.slice(0, 8).join(' | '));
    });

    finish();
  }, 120);
