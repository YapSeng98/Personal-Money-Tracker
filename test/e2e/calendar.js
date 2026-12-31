  // ── The month calendar (Txns → List | Calendar) ──────────────────────────
  // Runs inside the page when ?view=calendar (node test/e2e/run.js --calendar).
  // calendar-spec.md CAL-01 to CAL-12 on test book CAL-1 (made-up rows), with
  // the phone clock fixed by run.js at Wed 23 Dec 2026, 10:00 Singapore (and
  // &tz=la: the same instant in Los Angeles). Every wait is for a state, never
  // a fixed time. &lang=zh runs it in 中文; &perf=1 times a 50,000-row book;
  // &real=1 only sets the book up for run.js's real taps, keys and swipes.
  { const CALVIEW = P.get('view') === 'calendar';
  if (CALVIEW) setTimeout(async () => {
    const R = [], errors = [], timings = {};
    window.addEventListener('error', e => errors.push('error: ' + e.message + ' @ ' + String(e.error && e.error.stack || '').split('\n').slice(1, 4).join(' | ')));
    window.addEventListener('unhandledrejection', e => errors.push('rejection: ' + ((e.reason && e.reason.message) || e.reason)));
    const ok = (cond, name, detail) => R.push({ ok: !!cond, name, detail: cond ? '' : String(detail === undefined ? '' : detail) });
    const $ = (sel, root = document) => root.querySelector(sel);
    const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
    const frame = () => new Promise(r => requestAnimationFrame(() => r()));
    // Until fn() gives something truthy, checked every frame, for at most ms.
    const until = async (fn, ms = 5000) => { const end = performance.now() + ms; for (;;) { let v; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (performance.now() > end) return null; await frame(); } };
    const ZH = P.get('lang') === 'zh', LA = P.get('tz') === 'la';
    const PHONE = matchMedia('(max-width: 899px)').matches, W = innerWidth;
    const txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
    const vis = el => !!(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    const finish = extra => {
      const pre = document.createElement('pre');
      pre.id = 'e2e';
      pre.textContent = JSON.stringify(Object.assign({ results: R, errors, timings }, extra || {}));
      document.body.appendChild(pre);
    };

    // Test book CAL-1 (calendar-spec.md §4).
    let n = 0;
    const row = (date, type, amount, category, x = {}) => Object.assign({ id: 'cal' + (++n), date, type, amount, category, description: x.description || category,
      account: x.account || 'DBS', currency: x.currency || 'SGD', notes: '', created: `${date} 08:${String(n).padStart(2, '0')}:00` }, x);
    const CAL1 = () => { n = 0; return [
      row('2026-11-30', 'expense', 8.00, 'Food & Drink', { description: 'Breakfast' }),
      row('2026-12-01', 'expense', 1800.00, 'Rental', { description: 'Room rent' }),
      row('2026-12-05', 'expense', 90.00, 'Food & Drink', { description: 'Dinner' }),
      row('2026-12-05', 'expense', 12.50, 'Transport', { description: 'Grab home' }),
      row('2026-12-08', 'payback', 45.00, 'Food & Drink', { description: 'Friend paid back dinner' }),
      row('2026-12-10', 'expense', 500.00, 'Transfer', { description: 'To OCBC', transferGroup: 'tg_c1', transferPeer: 'OCBC' }),
      row('2026-12-10', 'income', 500.00, 'Transfer', { description: 'From DBS', account: 'OCBC', transferGroup: 'tg_c1', transferPeer: 'DBS' }),
      row('2026-12-12', 'income', 5000.00, 'Salary', { description: 'Salary' }),
      row('2026-12-15', 'expense', 30.00, 'Claims', { description: 'Taxi to client' }),
      row('2026-12-18', 'expense', 200.00, 'Gain/Loss', { description: 'Market move', account: 'Investment' }),
      row('2026-12-20', 'expense', 1000.00, 'Gold', { description: 'Gold bar', transferGroup: 'ag_c1', transferPeer: 'Gold' }),
      row('2026-12-20', 'asset', 1000.00, 'Gold', { description: 'Gold bar', account: 'Gold', transferGroup: 'ag_c1', transferPeer: 'DBS' }),
      row('2026-12-20', 'payback', 30.00, 'Claims', { description: 'Claim repaid' }),
      row('2026-12-21', 'payback', 20.00, 'Transport', { description: 'Friend paid back Grab' }),
      row('2026-12-22', 'expense', 25.00, 'Food & Drink', { description: 'Lunch in JB', currency: 'MYR', account: 'Maybank' }),
      row('2026-12-23', 'expense', 6.80, 'Food & Drink', { description: 'Kopi and toast' }),
      row('2026-12-23', 'expense', 13.20, 'Food & Drink', { description: 'Lunch' }),
      row('2026-12-28', 'expense', 120.00, 'Entertainment', { description: 'Concert tickets' }),
    ]; };
    const ACC = [
      { id: 'a1', name: 'DBS', type: 'Checking', institution: 'DBS', balance: 6000, currency: 'SGD', icon: '🏦' },
      { id: 'a2', name: 'OCBC', type: 'Savings', institution: 'OCBC', balance: 1000, currency: 'SGD', icon: '🏦' },
      { id: 'a3', name: 'Investment', type: 'Investment', institution: 'Broker', balance: 5000, currency: 'SGD', icon: '📈' },
      { id: 'a4', name: 'Gold', type: 'Investment', institution: 'Bank', balance: 0, currency: 'SGD', icon: '🥇' },
      { id: 'a5', name: 'Maybank', type: 'Savings', institution: 'Maybank', balance: 500, currency: 'MYR', icon: '🏦' }];
    const loadBook = (txns, x = {}) => {
      if (typeof _pendingUndo !== 'undefined' && _pendingUndo) { clearTimeout(_pendingUndo.timer); _pendingUndo = null; }
      Object.assign(state, { transactions: txns, accounts: JSON.parse(JSON.stringify(ACC)), budgets: [], bills: [], goals: [], currency: 'SGD',
        filterMonth: '2026-12', reviewMonth: '2026-12', language: ZH ? 'zh' : 'en', userId: null, outbox: [] }, x);
      saveState();
    };
    const openCal = async () => {
      showView('transactions', document.querySelectorAll('.nav-item')[1]);
      const b = $('#txv-switch button[data-mode="calendar"]');
      if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
      return until(() => vis($('#txn-cal .cal-grid')));
    };
    const day = ds => $(`#txn-cal .cal-day[data-date="${ds}"]`);
    const shownAmt = b => { const s = b && $('.cd-short', b), f = b && $('.cd-full', b); return vis(f) ? txt(f) : vis(s) ? txt(s) : ''; };
    const card = () => PHONE ? $('#cal-sheet') : $('#txn-cal .cal-side');
    const money = (v, c = 'SGD') => fmtWithCur(v, c);
    const section = async (name, fn) => {
      try { await fn(); } catch (e) { ok(false, `${name}: the checks ran to the end`, e && e.stack); }
      if (typeof closeCalSheet === 'function') closeCalSheet(false);
      ['txn-modal', 'confirm-modal', 'txn-sheet', 'wall-modal'].forEach(id => { const m = document.getElementById(id); if (m && m.classList.contains('open')) { if (id === 'confirm-modal') confirmResolve(false); else if (id === 'wall-modal') closeWall(); else if (id === 'txn-modal') closeTxnModal(); else m.classList.remove('open'); } });
    };

    // ── &real=1: set up only, for run.js's real input ──────────────────────
    // ── &midnight=1 (run.js sets the clock to 23 Dec 23:59:57 Singapore): the ring moves at midnight on its own ──
    if (P.get('midnight') === '1') {
      loadBook(CAL1(), { txnView: 'calendar' });
      renderAll();
      await openCal();
      ok(day('2026-12-23').classList.contains('is-today'), 'midnight: at 23:59:57 the ring is on 23 Dec');
      const moved = await until(() => day('2026-12-24') && day('2026-12-24').classList.contains('is-today') && !day('2026-12-23').classList.contains('is-today'), 8000);
      ok(moved, "midnight: at the phone's midnight the ring moves to 24 Dec with nothing else redrawing");
      if (!PHONE) ok(!txt($('.cal-dtitle', card())).includes(ZH ? '今天' : 'Today'), "midnight: the laptop card's Today tag goes from 23 Dec", txt($('.cal-dtitle', card())));
      finish();
      return;
    }
    if (P.get('real') === '1') {
      loadBook(CAL1(), { txnView: 'list' });
      renderAll();
      await openCal();
      window.__calReady = true;
      return;
    }

    // ── &perf=1: CAL-12 on a 50,000-row made-up book ───────────────────────
    if (P.get('perf') === '1') {
      // sfc32, seeded: the same book every run.
      let a = 0x9E3779B9, b2 = 0x243F6A88, c = 0xB7E15162, d = 20261229;
      const rnd = () => { a >>>= 0; b2 >>>= 0; c >>>= 0; d >>>= 0; const t0 = (a + b2 | 0) + d | 0; d = d + 1 | 0; a = b2 ^ b2 >>> 9; b2 = c + (c << 3) | 0; c = (c << 21 | c >>> 11); c = c + t0 | 0; return (t0 >>> 0) / 4294967296; };
      for (let i = 0; i < 15; i++) rnd();
      const cats = ['Food & Drink', 'Transport', 'Groceries', 'Shopping', 'Bills', 'Rental', 'Health', 'Entertainment', 'Claims'];
      const big = [];
      for (let i = 0; i < 50000; i++) {
        const y = 2019 + Math.floor(rnd() * 8), m = 1 + Math.floor(rnd() * 12), dd = 1 + Math.floor(rnd() * 28);
        const date = `${y}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`, k = rnd();
        big.push({ id: 'p' + i, date, type: k < 0.8 ? 'expense' : k < 0.9 ? 'payback' : 'income', category: k < 0.9 ? cats[Math.floor(rnd() * cats.length)] : 'Salary',
          amount: Math.round(rnd() * 20000) / 100 + 0.01, currency: rnd() < 0.85 ? 'SGD' : 'MYR', account: 'DBS', description: 'Row ' + i, notes: '', created: `${date} 09:00:00` });
      }
      loadBook(big, { txnView: 'list', filterMonth: '2026-12' });
      showView('transactions', document.querySelectorAll('.nav-item')[1]);
      await until(() => vis($('#txn-list-panel')));
      const median = arr => arr.slice().sort((x, y) => x - y)[Math.floor(arr.length / 2)];
      const time = (fn, k = 5) => { const out = []; for (let i = 0; i < k; i++) { const t0 = performance.now(); fn(); out.push(performance.now() - t0); } return out; };
      const listRuns = time(() => renderTransactions());
      const hasCal = typeof renderCalendar === 'function';
      let openRuns = [], monthRuns = [];
      if (hasCal) {
        openRuns = time(() => { state.txnView = 'calendar'; renderTransactions(); state.txnView = 'list'; syncTxnViewSwitch(false); });
        state.txnView = 'calendar'; renderTransactions();
        let k = 0;
        monthRuns = time(() => { state.filterMonth = k++ % 2 ? '2026-12' : '2026-11'; renderTransactions(); });
        state.filterMonth = '2026-12'; renderTransactions();
        // The figures on 50,000 rows still square (one pass, whole cents).
        const m = calMonthModel('2026-12'), line = calMonthLine(m, 'SGD');
        ok(line.tookC === line.daysC - line.spentC && line.tookC >= 0, 'CAL-12: on 50,000 rows the month line still closes', JSON.stringify(line));
      }
      Object.assign(timings, { rows: state.transactions.length, listMs: listRuns, openMs: openRuns, monthMs: monthRuns,
        listMedian: median(listRuns), openMedian: hasCal ? median(openRuns) : null, monthMedian: hasCal ? median(monthRuns) : null, width: W });
      const limit = +(P.get('limit') || 100);
      ok(hasCal, 'CAL-12: the calendar is in this build');
      ok(hasCal && median(openRuns) < limit, `CAL-12: opening the Calendar on 50,000 rows takes under ${limit} ms (median of 5)`, `${hasCal ? median(openRuns).toFixed(1) : '-'} ms; runs ${openRuns.map(v => v.toFixed(1)).join(', ')}`);
      ok(hasCal && median(monthRuns) < limit, `CAL-12: changing the month takes under ${limit} ms (median of 5)`, `${hasCal ? median(monthRuns).toFixed(1) : '-'} ms; runs ${monthRuns.map(v => v.toFixed(1)).join(', ')}`);
      finish();
      return;
    }

    // ── CAL-01: where it lives, the grid, the month bar, kept on this device ──
    await section('CAL-01', async () => {
      loadBook(CAL1(), { txnView: 'list' });
      renderAll();
      showView('transactions', document.querySelectorAll('.nav-item')[1]);
      const sw = $('#txv-switch');
      ok(vis(sw) && $$('button', sw).length === 2, 'CAL-01: the Txns tab has a List | Calendar switch at its top');
      ok(sw && txt(sw).split(' ').join('') === (ZH ? '列表日历' : 'ListCalendar'), ZH ? 'CAL-10: the switch reads 列表 | 日历' : 'CAL-01: the switch reads List | Calendar', txt(sw));
      ok(vis($('#txn-list-panel')) && !vis($('#txn-cal')), 'CAL-01: a new device starts on List, as today');
      await openCal();
      ok(vis($('#txn-cal .cal-grid')) && !vis($('#txn-list-panel')), 'CAL-01: Calendar shows the month grid and hides the list, its filters, Import, Statement and Select');
      ok($('#txv-switch button[data-mode="calendar"]').getAttribute('aria-pressed') === 'true', 'CAL-01: the switch says Calendar is on (aria-pressed)');
      ok(JSON.parse(localStorage.getItem(LS_KEY)).txnView === 'calendar', 'CAL-01: the choice is saved on this device');
      state.txnView = 'list'; loadState(); renderAll();
      ok(state.txnView === 'calendar' && vis($('#txn-cal .cal-grid')), 'CAL-01: after a reload (the device copy read back) Calendar is still chosen');
      const rows = () => $$('#txn-cal .cal-grid .cal-row').length;
      const cells = $$('.cal-cell', $$('#txn-cal .cal-grid .cal-row')[0]);
      ok(rows() === 5 && cells[0].classList.contains('is-out') && !$('button', cells[0]) && $('button', cells[1]) && $('button', cells[1]).dataset.date === '2026-12-01',
         'CAL-01: December 2026 has 5 rows from Monday 30 Nov (blank, no button), 1 Dec a Tuesday', `${rows()} rows; first ${cells[0] && cells[0].className}`);
      ok(txt($('#txn-cal .cal-wk')) === (ZH ? '一二三四五六日' : 'MonTueWedThuFriSatSun'), 'CAL-01: Monday first' + (ZH ? ' (一 … 日)' : ''), txt($('#txn-cal .cal-wk')));
      const prev = $('#month-nav-bar .month-nav-btn'), next = $$('#month-nav-bar .month-nav-btn')[1];
      for (let i = 0; i < 4; i++) prev.click();
      ok(state.filterMonth === '2026-08' && rows() === 6, 'CAL-01: ‹ four times: August 2026, 6 rows', `${state.filterMonth} ${rows()}`);
      for (let i = 0; i < 6; i++) next.click();
      ok(state.filterMonth === '2027-02' && rows() === 4, 'CAL-01: › six times: February 2027, 4 rows', `${state.filterMonth} ${rows()}`);
      $('#month-today-btn').click();
      ok(state.filterMonth === '2026-12' && rows() === 5, 'CAL-01: Today goes back to December 2026', state.filterMonth);
      next.click();
      showView('dashboard', document.querySelectorAll('.nav-item')[0]);
      ok(state.filterMonth === '2027-01' && txt($('#month-label')) === 'January 2027', 'CAL-01: the Dashboard then shows the same month (one shared month bar)', txt($('#month-label')));
      $('#month-today-btn').click();
      ok(!$('#month-nav-bar').classList.contains('inactive'), 'CAL-01: the month bar is live in Calendar');
    });

    // ── CAL-02 / CAL-03: the day boxes and the month line ─────────────────
    await section('CAL-02', async () => {
      loadBook(CAL1(), { txnView: 'calendar' });
      renderAll();
      await openCal();
      const want = { '2026-12-01': ['s4', '1.8k', '1,800', 'S$1,800.00'], '2026-12-05': ['s3', '103', '103', 'S$102.50'], '2026-12-15': ['s1', '30', '30', 'S$30.00'],
                     '2026-12-23': ['s1', '20', '20', 'S$20.00'], '2026-12-28': ['s3', '120', '120', 'S$120.00'] };
      Object.keys(want).forEach(ds => {
        const b = day(ds), [st, short, full, amt] = want[ds];
        ok(b && b.classList.contains(st), `CAL-02: ${ds} is ${st.replace('s', 'step ')}`, b && b.className);
        ok(b && txt($('.cd-short', b)) === short && txt($('.cd-full', b)) === full, `CAL-02: ${ds} shows ${short} on a phone and ${full} on a laptop`, b && `${txt($('.cd-short', b))} / ${txt($('.cd-full', b))}`);
        ok(b && shownAmt(b) === (b.clientWidth >= 64 ? full : short), `CAL-02: ${ds}: the ${b && b.clientWidth >= 64 ? 'whole number' : 'short form'} shows in a ${b && b.clientWidth} px box`, shownAmt(b));
        // v2.8: a day after today (the phone's own date: 22 Dec in Los Angeles) is spoken "scheduled".
        const later = ds > (LA ? '2026-12-22' : '2026-12-23');
        ok(b && b.getAttribute('aria-label').includes(later ? (ZH ? `已排定 ${amt}` : `scheduled ${amt}`) : (ZH ? `支出 ${amt}` : `spent ${amt}`)), `CAL-02: ${ds}'s label says the exact amount (${amt})${later ? ', scheduled' : ''}`, b && b.getAttribute('aria-label'));
      });
      const withAmt = $$('#txn-cal .cal-day').filter(b => $('.cd-amt', b)).map(b => b.dataset.date);
      ok(withAmt.join() === Object.keys(want).join(), 'CAL-02: every other day has no figure', withAmt.join());
      const dots = $$('#txn-cal .cal-day').filter(b => $('.cd-in', b)).map(b => b.dataset.date.slice(8));
      ok(dots.join() === '08,12,20,21', 'CAL-02: green dot (money in) on 8, 12, 20 and 21 Dec', dots.join());
      const fx = $$('#txn-cal .cal-day').filter(b => $('.cd-fx', b)).map(b => b.dataset.date.slice(8));
      ok(fx.join() === '22', 'CAL-02: the hollow mark (another currency) on 22 Dec only', fx.join());
      const today = $$('#txn-cal .cal-day.is-today');
      ok(today.length === 1 && today[0].dataset.date === (LA ? '2026-12-22' : '2026-12-23') && today[0].getAttribute('aria-current') === 'date',
         LA ? 'CAL-07: in Los Angeles at the same instant, the ring is on 22 Dec' : 'CAL-02: 23 Dec is ringed (today)', today.map(b => b.dataset.date).join());
      const steps = $$('#txn-cal .cal-day').filter(b => /\bs\d\b/.test(b.className)).map(b => b.className.match(/\bs(\d)\b/)[1]).join('');
      ok(steps === '43113', LA ? 'CAL-07: steps 4/3/1/1/3 with 22 days so far (A = S$94.20)' : 'CAL-02: steps 4/3/1/1/3 (A = S$90.11)', steps);
      // CAL-03: the month line
      // v2.8 (Finance Manager Ruling 1): the month in progress leads with Spent so far; the Concert on 28 Dec is later this
      // month; the squaring line stays whole month, as the day boxes are, and says so.
      // In Los Angeles it is still 22 Dec, so the S$20.00 of 23 Dec is later too: S$1,875.00 so far, +S$140.00 later.
      const SOFAR = LA ? 'S$1,875.00' : 'S$1,895.00', LATER = LA ? 'S$140.00' : 'S$120.00';
      ok(txt($('#txn-cal .cal-spent')) === (ZH ? '支出 截至今天' : 'Spent so far') + SOFAR, `CAL-03 (v2.8): "Spent so far ${SOFAR}"`, txt($('#txn-cal .cal-spent')));
      ok(txt($('#txn-cal .cal-later')) === (ZH ? `本月稍后还有 +${LATER}` : `+${LATER} later this month`), `v2.8: "+${LATER} later this month"`, txt($('#txn-cal .cal-later')));
      ok(txt($('#txn-cal .cal-recon')) === (ZH ? '整月： 每日合计 S$2,072.50 · 还款抵扣 S$57.50 · = S$2,015.00' : 'Whole month: Days add up to S$2,072.50 · paybacks took off S$57.50 · = S$2,015.00'), 'CAL-03 (v2.8): the squaring line, whole month, = S$2,015.00', txt($('#txn-cal .cal-recon')));
      ok(day('2026-12-28').classList.contains('is-later') && day('2026-12-28').getAttribute('aria-label').includes(ZH ? '已排定 S$120.00' : 'scheduled S$120.00') && !day(LA ? '2026-12-22' : '2026-12-23').classList.contains('is-later'),
         'v2.8: the 28 Dec box is dashed and spoken "scheduled S$120.00"; today\'s is not', day('2026-12-28').getAttribute('aria-label'));
      showView('dashboard', document.querySelectorAll('.nav-item')[0]);
      // Two currencies: the Dashboard shows a card each (the side column is hidden), as in v2.7.
      ok(txt($('.balance-hero')).includes('−' + SOFAR) && !txt($('.balance-hero')).includes('S$2,015.00'), `CAL-03 (v2.8): the Dashboard on the same screen state reads ${SOFAR} so far`, txt($('.balance-hero')));
      if (!LA) {
        openWall();
        const tile = await until(() => $$('#wall-grid .wt').find(w => /Spent today/.test(txt(w))));
        ok(tile && txt(tile).includes('S$20.00'), 'CAL-03: 23 Dec equals the Wall display\'s "Spent today" (S$20.00)', txt(tile));
        closeWall();
      }
      await openCal();
      const legend = txt($('#txn-cal .cal-legend'));
      ok(legend.includes(ZH ? '颜色越深，当天支出越高于本月日均' : 'Darker = more than your usual day this month') && legend.includes(ZH ? '有进账' : 'Money in')
         && legend.includes(ZH ? '另有其他货币支出' : 'Also spent in another currency') && legend.includes(ZH ? '每日金额以 S$ 计，已取整' : 'Day amounts in S$, rounded'), 'CAL-02: the legend explains the shades, both marks and the rounding', legend);
      const chips = $$('#txn-cal .cal-curs button');
      ok(chips.map(txt).join(' ') === 'SGD MYR' && chips[0].getAttribute('aria-pressed') === 'true', 'CAL-06: chips read "SGD MYR", home chosen', chips.map(txt).join(' '));
    });

    // ── CAL-04: a day's list ─────────────────────────────────────────────
    await section('CAL-04', async () => {
      loadBook(CAL1(), { txnView: 'calendar' });
      renderAll();
      await openCal();
      if (!PHONE && !LA) {
        ok(txt($('.cal-dtitle', card())) === (ZH ? '12月23日 周三今天' : 'Wed 23 DecToday') && txt($('.cal-dsum', card())) === (ZH ? '支出 S$20.00' : 'Spent S$20.00'),
           'CAL-04: on a laptop today is chosen at first: Wed 23 Dec (Today), Spent S$20.00', `${txt($('.cal-dtitle', card()))} | ${txt($('.cal-dsum', card()))}`);
        ok($('#txn-cal .cal-cell[aria-selected="true"] .cal-day').dataset.date === '2026-12-23', 'CAL-04: …and marked selected in the grid');
      }
      day('2026-12-05').click();
      const c5 = await until(() => vis(card()) && txt($('.cal-dtitle', card())).startsWith(ZH ? '12月5日' : 'Sat 5 Dec') && card());
      ok(c5, `CAL-04: a tap on 5 Dec opens its list${PHONE ? ' as a sheet from the bottom' : ' beside the grid'}`, card() && txt($('.cal-dtitle', card())));
      if (c5) {
        ok(txt($('.cal-dsum', c5)) === (ZH ? '支出 S$102.50' : 'Spent S$102.50'), 'CAL-04: "Sat 5 Dec · Spent S$102.50"', txt($('.cal-dsum', c5)));
        const rows = $$('.cal-drows .txn-row', c5);
        ok(rows.length === 2 && rows.every(r => $('.icon-btn.edit', r) && $('.icon-btn.del', r)), 'CAL-04: two rows, each with Edit and Delete', rows.map(txt).join(' | '));
        ok(rows.map(r => txt($('.txn-name', r))).sort().join() === 'Dinner,Grab home', 'CAL-04: the rows are Dinner and Grab home', rows.map(r => txt($('.txn-name', r))).join());
        ok(!$('.txn-date-group', c5) && !$('.txn-date-total', c5), 'CAL-04: no list date header or net day total (it would clash with "Spent")');
        ok(vis($('.cal-add', c5)) && txt($('.cal-add', c5)) === (ZH ? '+ 添加当天交易' : '+ Add for this day'), 'CAL-04: "+ Add for this day" at the end');
        if (PHONE) {
          ok($('#cal-sheet').classList.contains('open') && !$('#cal-scrim').hidden && document.activeElement === $('#cal-sheet-title'), 'CAL-04: the sheet is open over a dimmed page, focus on its title');
          const r = $('#cal-sheet').getBoundingClientRect(), nav = $('.bottom-nav');
          ok(Math.abs(r.bottom - innerHeight) < 2 && r.left <= 0.5 && Math.abs(r.right - innerWidth) < 2, 'CAL-04: the sheet sits on the bottom edge, full width', JSON.stringify(r));
          const hit = nav && document.elementFromPoint(innerWidth / 2, nav.getBoundingClientRect().top + 10);
          ok(!nav || !vis(nav) || ($('#cal-sheet').contains(hit) || hit === $('#cal-scrim')), 'CAL-04: it covers the bottom bar', hit && hit.className);
        }
      }
      // ‹ › step days, across months.
      $$('.cal-dnav button', card())[1].click();
      ok(await until(() => txt($('.cal-dtitle', card())).startsWith(ZH ? '12月6日' : 'Sun 6 Dec')), 'CAL-04: › moves to Sun 6 Dec', txt($('.cal-dtitle', card())));
      ok(txt($('.cal-dsum', card())) === (ZH ? '无支出' : 'Nothing spent') && !vis($('.cal-drows', card())), 'CAL-04: a day with nothing reads "Nothing spent", no rows', txt($('.cal-dsum', card())));
      if (PHONE) closeCalSheet(false);
      day('2026-12-10').click();
      const c10 = await until(() => txt($('.cal-dtitle', card())).startsWith(ZH ? '12月10日' : 'Thu 10 Dec') && card());
      const r10 = c10 ? $$('.cal-drows .txn-row', c10) : [];
      ok(c10 && txt($('.cal-dsum', c10)) === (ZH ? '无支出' : 'Nothing spent') && r10.length === 1 && /TRANSFER/.test(txt(r10[0])), 'CAL-04: 10 Dec: "Nothing spent" and the transfer as one row', c10 && `${txt($('.cal-dsum', c10))} | ${r10.map(txt).join(' | ')}`);
      if (PHONE) closeCalSheet(false);
      day('2026-12-20').click();
      const c20 = await until(() => txt($('.cal-dtitle', card())).startsWith(ZH ? '12月20日' : 'Sun 20 Dec') && card());
      ok(c20 && txt($('.cal-dsum', c20)) === (ZH ? '无支出 · 还款 S$30.00' : 'Nothing spent · Paid back S$30.00') && $$('.cal-drows .txn-row', c20).length === 2,
         'CAL-04: 20 Dec: "Nothing spent · Paid back S$30.00"; the gold purchase is one row', c20 && `${txt($('.cal-dsum', c20))} | ${$$('.cal-drows .txn-row', c20).length} rows`);
      if (PHONE) closeCalSheet(false);
      day('2026-12-12').click();
      const c12 = await until(() => txt($('.cal-dtitle', card())).startsWith(ZH ? '12月12日' : 'Sat 12 Dec') && card());
      ok(c12 && txt($('.cal-dsum', c12)) === (ZH ? '无支出 · 收入 S$5,000.00' : 'Nothing spent · In S$5,000.00'), 'CAL-04: 12 Dec: "Nothing spent · In S$5,000.00"', c12 && txt($('.cal-dsum', c12)));
      if (PHONE) closeCalSheet(false);
      day('2026-12-31').click();
      await until(() => txt($('.cal-dtitle', card())).startsWith(ZH ? '12月31日' : 'Thu 31 Dec'));
      $$('.cal-dnav button', card())[1].click();
      ok(await until(() => state.filterMonth === '2027-01' && txt($('.cal-dtitle', card())).startsWith(ZH ? '1月1日' : 'Fri 1 Jan')), 'CAL-04: › on 31 Dec crosses into Fri 1 Jan 2027 and moves the month bar', `${state.filterMonth} ${txt($('.cal-dtitle', card()))}`);
      $$('.cal-dnav button', card())[0].click();
      ok(await until(() => state.filterMonth === '2026-12' && txt($('.cal-dtitle', card())).startsWith(ZH ? '12月31日' : 'Thu 31 Dec')), 'CAL-04: ‹ goes back to 31 Dec', state.filterMonth);
      if (PHONE) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        ok(await until(() => !$('#cal-sheet').classList.contains('open') && $('#cal-scrim').hidden), 'CAL-04: Esc closes the sheet');
        ok(document.activeElement === day('2026-12-31'), 'CAL-04: …and the focus goes back to the day', document.activeElement && (document.activeElement.dataset.date || document.activeElement.tagName));
        day('2026-12-05').click();
        await until(() => $('#cal-sheet').classList.contains('open'));
        $('#cal-scrim').click();
        ok(await until(() => !$('#cal-sheet').classList.contains('open')), 'CAL-04: a tap outside closes it');
        day('2026-12-05').click();
        await until(() => $('#cal-sheet').classList.contains('open'));
        $('#cal-sheet .cal-dclose').click();
        ok(await until(() => !$('#cal-sheet').classList.contains('open')), 'CAL-04: ✕ closes it');
        day('2026-12-05').click();
        await until(() => $('#cal-sheet').classList.contains('open'));
        showView('dashboard', document.querySelectorAll('.nav-item')[0]);
        ok(!$('#cal-sheet').classList.contains('open') && $('#cal-scrim').hidden, 'CAL-04: leaving Txns closes the sheet');
      } else {
        ok(!$('#cal-sheet').classList.contains('open') && !vis($('#cal-sheet')), 'CAL-04: no sheet on a laptop');
        state.filterMonth = '2027-01'; saveState(); renderAll();
        ok(await until(() => vis($('.cal-hint', card())) && txt($('.cal-hint', card())) === (ZH ? '点按日期查看当天支出' : 'Tap a day to see its spending')), 'CAL-04: another month on a laptop: nothing chosen, the hint shows', txt(card()));
        state.filterMonth = '2026-12'; saveState(); renderAll();
      }
    });

    // ── CAL-05: edit, delete and Undo through the real form and buttons ────
    await section('CAL-05', async () => {
      loadBook(CAL1(), { txnView: 'calendar' });
      renderAll();
      await openCal();
      day('2026-12-05').click();
      await until(() => txt($('.cal-dtitle', card())).startsWith(ZH ? '12月5日' : 'Sat 5 Dec'));
      const dinner = $$('.cal-drows .txn-row', card()).find(r => txt($('.txn-name', r)) === 'Dinner');
      $('.icon-btn.edit', dinner).click();
      ok(await until(() => $('#txn-modal').classList.contains('open')), 'CAL-05: Edit opens the normal form over the day list');
      const amt = $('#txn-amount');
      amt.value = '100'; amt.dispatchEvent(new Event('input', { bubbles: true }));
      $('#save-txn-btn').click();
      ok(await until(() => !$('#txn-modal').classList.contains('open')), 'CAL-05: Save closes the form');
      ok(await until(() => day('2026-12-05') && day('2026-12-05').getAttribute('aria-label').includes('S$112.50')), 'CAL-05: 5 Dec now S$112.50', day('2026-12-05').getAttribute('aria-label'));
      // v2.8: so far = the whole month − the rows after today (Singapore: the Concert S$120.00; Los Angeles, still 22 Dec:
      // the Concert and what is on 23 Dec). Whole months as the Accountant's C1-C4: 2,025.00, 2,011.80, 2,025.00, 2,015.00.
      const SF = LA ? { c1: 'S$1,885.00', c2: 'S$1,885.00', c3: 'S$1,885.00', c4: 'S$1,875.00', c1c: 188500 } : { c1: 'S$1,905.00', c2: 'S$1,891.80', c3: 'S$1,905.00', c4: 'S$1,895.00', c1c: 190500 };
      ok(txt($('#txn-cal .cal-spent-v')) === SF.c1, `CAL-05 (v2.8): the month so far ${SF.c1} (whole S$2,025.00 − the rows after today)`, txt($('#txn-cal .cal-spent-v')));
      ok(txt($('.cal-dsum', card())) === (ZH ? '支出 S$112.50' : 'Spent S$112.50') && vis(card()), 'CAL-05: the open day list shows it at once', txt($('.cal-dsum', card())));
      ok(Math.round(monthStatsSoFar('SGD', '2026-12').exp * 100) === SF.c1c && Math.round(curStats('SGD', getMonthTxns('2026-12'), '2026-12').exp * 100) === 202500,
         `CAL-05 (v2.8): the Dashboard figure is the same ${SF.c1} so far, of a whole month of S$2,025.00`);
      // In order, with no reload (spec CAL-05 as corrected; Accountant C1-C4): the S$100.00 dinner stays through the delete and Undo.
      if (PHONE) closeCalSheet(false);
      day('2026-12-23').click();
      await until(() => txt($('.cal-dtitle', card())).startsWith(ZH ? '12月23日' : 'Wed 23 Dec'));
      const lunch = $$('.cal-drows .txn-row', card()).find(r => txt($('.txn-name', r)) === 'Lunch');
      $('.icon-btn.del', lunch).click();
      ok(await until(() => $('#confirm-modal').classList.contains('open')), 'CAL-05: Delete asks first, over the day list');
      $('#confirm-ok-btn').click();
      ok(await until(() => day('2026-12-23') && day('2026-12-23').getAttribute('aria-label').includes('S$6.80')), 'CAL-05: after the delete 23 Dec is S$6.80', day('2026-12-23') && day('2026-12-23').getAttribute('aria-label'));
      ok(txt($('#txn-cal .cal-spent-v')) === SF.c2, `CAL-05 C2 (v2.8): the month so far ${SF.c2} (whole S$2,011.80 = S$2,025.00 − S$13.20; the edit kept)`, txt($('#txn-cal .cal-spent-v')));
      const undo = await until(() => $('#toast.show .toast-undo-btn'));
      ok(undo, 'CAL-05: the Undo button shows');
      if (undo) undo.click();
      ok(await until(() => day('2026-12-23') && day('2026-12-23').getAttribute('aria-label').includes('S$20.00')), 'CAL-05: after Undo 23 Dec is back to S$20.00');
      ok(txt($('#txn-cal .cal-spent-v')) === SF.c3, `CAL-05 C3 (v2.8): …and the month so far back to ${SF.c3} (whole S$2,025.00; Undo restores only the lunch)`, txt($('#txn-cal .cal-spent-v')));
      // C4: Dinner back to S$90.00 through the form again
      if (PHONE) closeCalSheet(false);
      day('2026-12-05').click();
      await until(() => txt($('.cal-dtitle', card())).startsWith(ZH ? '12月5日' : 'Sat 5 Dec'));
      const dinner2 = $$('.cal-drows .txn-row', card()).find(r => txt($('.txn-name', r)) === 'Dinner');
      $('.icon-btn.edit', dinner2).click();
      await until(() => $('#txn-modal').classList.contains('open'));
      const amt2 = $('#txn-amount'); amt2.value = '90'; amt2.dispatchEvent(new Event('input', { bubbles: true }));
      $('#save-txn-btn').click();
      ok(await until(() => !$('#txn-modal').classList.contains('open') && day('2026-12-05').getAttribute('aria-label').includes('S$102.50') && txt($('#txn-cal .cal-spent-v')) === SF.c4),
         `CAL-05 C4 (v2.8): Dinner back to S$90.00: 5 Dec S$102.50, the month so far ${SF.c4} (whole S$2,015.00)`, `${day('2026-12-05').getAttribute('aria-label')} ${txt($('#txn-cal .cal-spent-v'))}`);
      // + Add for this day: the Add form, dated that day.
      if (PHONE) closeCalSheet(false);
      day('2026-12-14').click();
      await until(() => txt($('.cal-dtitle', card())).startsWith(ZH ? '12月14日' : 'Mon 14 Dec'));
      $('.cal-add', card()).focus();   // a real tap or key focuses the button; .click() alone does not
      $('.cal-add', card()).click();
      ok(await until(() => $('#txn-modal').classList.contains('open')) && $('#txn-date').value === '2026-12-14' && $('#txn-edit-id').value === '', 'CAL-05: "+ Add for this day" opens Add dated 14 Dec', $('#txn-date').value);
      const a2 = $('#txn-amount');
      a2.value = '7.40'; a2.dispatchEvent(new Event('input', { bubbles: true }));
      $('#txn-desc').value = 'Bubble tea';
      $('#save-txn-btn').click();
      ok(await until(() => !$('#txn-modal').classList.contains('open') && day('2026-12-14') && day('2026-12-14').getAttribute('aria-label').includes('S$7.40')), 'CAL-05: saved, 14 Dec shows S$7.40', day('2026-12-14') && day('2026-12-14').getAttribute('aria-label'));
      ok(state.transactions.some(t => t.date === '2026-12-14' && t.amount === 7.4), 'CAL-05: the new row is dated 14 Dec');
      ok(await until(() => document.activeElement === $('.cal-add', card())), 'CAL-05: the focus comes back to "+ Add for this day"', document.activeElement && (document.activeElement.className || document.activeElement.tagName));
    });

    // ── CAL-06: the MYR chip ─────────────────────────────────────────────
    await section('CAL-06', async () => {
      loadBook(CAL1(), { txnView: 'calendar' });
      renderAll();
      await openCal();
      $('#txn-cal .cal-curs button[data-cur="MYR"]').click();
      ok(await until(() => txt($('#txn-cal .cal-spent-v')) === 'RM25.00'), 'CAL-06: MYR: "Spent RM25.00"', txt($('#txn-cal .cal-spent-v')));
      ok(day('2026-12-22').getAttribute('aria-label').includes('RM25.00') && shownAmt(day('2026-12-22')) === '25', 'CAL-06: 22 Dec RM25.00', day('2026-12-22').getAttribute('aria-label'));
      ok(!$('#txn-cal .cal-recon'), 'CAL-06: no "took off" line for MYR');
      ok($$('#txn-cal .cal-day').filter(b => $('.cd-fx', b)).map(b => b.dataset.date.slice(8)).join() === '01,05,15,23,28', 'CAL-06: the SGD days now carry the hollow mark');
      ok(txt($('#txn-cal .cal-legend')).includes(ZH ? '每日金额以 RM 计，已取整' : 'Day amounts in RM, rounded'), 'CAL-06: the legend names RM');
      ok(Math.round(curStats('MYR', getMonthTxns('2026-12'), '2026-12').exp * 100) === 2500, 'CAL-06: the same as the Dashboard MYR figure');
      const page = document.body.innerText;
      ok(!/S\$2,040\.00|S\$2,097\.50|RM2,015/.test(page), 'CAL-06: no mixed or converted total anywhere');
      $('#txn-cal .cal-curs button[data-cur="SGD"]').click();
      ok(await until(() => txt($('#txn-cal .cal-spent-v')) === (LA ? 'S$1,875.00' : 'S$1,895.00')), 'CAL-06 (v2.8): SGD again, so far');
    });

    // ── CAL-07: the time zone (with &tz=la the ring check above is on 22 Dec) ──
    await section('CAL-07', async () => {
      loadBook(CAL1(), { txnView: 'calendar' });
      renderAll();
      await openCal();
      ok(localDateStr() === (LA ? '2026-12-22' : '2026-12-23'), `CAL-07: today is the phone's own date (${LA ? 'Los Angeles' : 'Singapore'})`, localDateStr());
      ok(day('2026-12-05').getAttribute('aria-label').includes('S$102.50') && day('2026-12-23').getAttribute('aria-label').includes('S$20.00'), 'CAL-07: every row stays on its stored date');
      ok(!$$('#txn-cal .cal-day').some(b => b.dataset.date === '2026-11-30'), 'CAL-07: December has no 30 Nov box');
      $('#month-nav-bar .month-nav-btn').click();
      ok(await until(() => state.filterMonth === '2026-11' && day('2026-11-30') && shownAmt(day('2026-11-30')) === '8'), "CAL-07: 30 Nov's S$8.00 shows only in November", day('2026-11-30') && shownAmt(day('2026-11-30')));
      ok(txt($('#txn-cal .cal-spent-v')) === 'S$8.00' && !$('#txn-cal .cal-day.is-today'), 'CAL-07: November: Spent S$8.00, no ring');
      $('#month-today-btn').click();
    });

    // ── CAL-09: an empty month, a new account ──────────────────────────────
    await section('CAL-09', async () => {
      loadBook(CAL1(), { txnView: 'calendar', filterMonth: '2027-01' });
      renderAll();
      await openCal();
      ok(txt($('#txn-cal .cal-spent-v')) === 'S$0.00' && txt($('#txn-cal .cal-empty')) === (ZH ? '2027年1月无支出' : 'Nothing spent in January 2027'), 'CAL-09: January 2027: "Spent S$0.00" and "Nothing spent in January 2027"', txt($('#txn-cal .cal-head')));
      ok(!$('#txn-cal .cd-amt') && !$('#txn-cal .cal-lg-steps') && !$('#txn-cal .cal-curs'), 'CAL-09: no figures, no shade legend, no chips');
      loadBook([], { txnView: 'calendar', accounts: [] });
      renderAll();
      await openCal();
      ok(txt($('#txn-cal .cal-spent-v')) === 'S$0.00' && txt($('#txn-cal .cal-empty')) === (ZH ? '2026年12月无支出' : 'Nothing spent in December 2026') && vis($('#txn-cal .cal-grid')), 'CAL-09: a new account: the grid, "Spent S$0.00", "Nothing spent in December 2026"');
    });

    // ── CAL-10: keyboard, labels, fit, taps, text size, every look ─────────
    await section('CAL-10', async () => {
      loadBook(CAL1(), { txnView: 'calendar' });
      renderAll();
      await openCal();
      ok($$('#txn-cal .cal-day[tabindex="0"]').length === 1, 'CAL-10: one day is in the Tab order (roving tabindex)');
      ok($('#txn-cal .cal-grid').getAttribute('role') === 'grid' && $$('#txn-cal .cal-row[role="row"]').length === 5 && $$('#txn-cal .cal-cell[role="gridcell"]').length === 35, 'CAL-10: grid, rows and cells for screen readers');
      ok(day('2026-12-05').getAttribute('aria-label') === (ZH ? '12月5日 星期六，支出 S$102.50' : 'Saturday 5 December, spent S$102.50'), 'CAL-10: the label reads "Saturday 5 December, spent S$102.50"', day('2026-12-05').getAttribute('aria-label'));
      ok(day('2026-12-22').getAttribute('aria-label') === (ZH ? `12月22日 星期二，另有其他货币支出${LA ? '，今天' : ''}` : `Tuesday 22 December, also spent in another currency${LA ? ', today' : ''}`), 'CAL-10: 22 Dec: "…, also spent in another currency" (no "nothing spent")', day('2026-12-22').getAttribute('aria-label'));
      ok(day('2026-12-08').getAttribute('aria-label') === (ZH ? '12月8日 星期二，无支出，有进账' : 'Tuesday 8 December, nothing spent, money in'), 'CAL-10: 8 Dec: "…, nothing spent, money in"', day('2026-12-08').getAttribute('aria-label'));
      if (!LA) ok(day('2026-12-23').getAttribute('aria-label').endsWith(ZH ? '，今天' : ', today'), 'CAL-10: today\'s label ends "today"');
      const b23 = day('2026-12-23'); b23.focus();
      b23.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      ok(document.activeElement === day('2026-12-22') && day('2026-12-22').tabIndex === 0 && day('2026-12-23').tabIndex === -1, 'CAL-10: ← moves to 22 Dec (and the Tab stop with it)', document.activeElement && document.activeElement.dataset.date);
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      ok(document.activeElement === day('2026-12-15'), 'CAL-10: ↑ moves a week up, to 15 Dec', document.activeElement && document.activeElement.dataset.date);
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      ok(document.activeElement === day('2026-12-23'), 'CAL-10: ↓ then → back to 23 Dec', document.activeElement && document.activeElement.dataset.date);
      day('2026-12-01').focus();
      day('2026-12-01').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      ok(document.activeElement === day('2026-12-01'), 'CAL-10: ← on the 1st stays (the blank day is not a stop)');
      // Fit, taps, text size: in each of the 8 looks.
      const LOOKS = ['auto', 'nebula', 'aurora', 'light', 'dark', 'pro', 'pro-light', 'command'];
      const minDay = W <= 374 ? 39 : 44;
      for (const look of LOOKS) {
        state.theme = look; applyTheme(); renderAll();
        await until(() => vis($('#txn-cal .cal-grid')));
        await frame();
        const sw = document.documentElement.scrollWidth;
        ok(sw <= innerWidth, `CAL-10 [${look}]: nothing scrolls sideways at ${W} px`, `${sw} > ${innerWidth}`);
        const boxes = $$('#txn-cal .cal-day');
        const small = boxes.filter(b => { const r = b.getBoundingClientRect(); return r.width < minDay - 0.5 || r.height < 44; });
        ok(!small.length, `CAL-10 [${look}]: every day box is at least ${minDay}×44 px`, small.slice(0, 3).map(b => { const r = b.getBoundingClientRect(); return `${b.dataset.date} ${r.width.toFixed(1)}×${r.height.toFixed(1)}`; }).join(', '));
        if (PHONE) { day('2026-12-05').click(); await until(() => $('#cal-sheet').classList.contains('open')); }
        const ctl = $$('#txv-switch button, .cal-dnav button, .cal-add, .cal-dclose', document).filter(vis).filter(b => { const r = b.getBoundingClientRect(); return r.height < 43.5 || (b.matches('.cal-dnav button, .cal-dclose') && r.width < 43.5); });
        ok(!ctl.length, `CAL-10 [${look}]: the switch, ‹ › ✕ and + Add are 44 px or more`, ctl.map(b => `${b.className || b.dataset.mode} ${b.getBoundingClientRect().height}`).join(', '));
        if (PHONE) {
          const sr = $('#cal-sheet').getBoundingClientRect();
          ok(sr.top >= 0 && sr.height <= innerHeight * 0.75 + 1 && document.documentElement.scrollWidth <= innerWidth, `CAL-10 [${look}]: the sheet fits the screen`, JSON.stringify(sr));
          closeCalSheet(false);
        }
        const chips = $$('#txn-cal .cal-curs button').filter(b => { const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top - 3); return r.height < 37.5 || hit !== b; });
        ok(!chips.length, `CAL-10 [${look}]: the currency chips reach 46 px for a finger`, chips.map(b => b.dataset.cur).join());
        const cut = $$('#txn-cal .cal-day').filter(b => { const a = $('.cd-amt', b); if (!a) return false; const s = [...a.children].find(vis); if (!s) return true; const ra = s.getBoundingClientRect(), rb = b.getBoundingClientRect(), rn = $('.cd-num', b).getBoundingClientRect();
          return ra.left < rb.left - 0.5 || ra.right > rb.right + 0.5 || ra.bottom > rb.bottom + 0.5 || (ra.top < rn.bottom - 0.5 && ra.right > rn.left && ra.left < rn.right); });
        ok(!cut.length, `CAL-10 [${look}]: every amount sits inside its box, clear of the day number`, cut.map(b => b.dataset.date).join());
        // (The rows' own SGD / TRANSFER badges are 10 px in the list too: an existing gap, on the deep-test list.)
        const tiny = $$('#txn-cal *').filter(el => !el.closest('.cal-drows') && el.childNodes.length && [...el.childNodes].some(x => x.nodeType === 3 && x.textContent.trim()) && vis(el) && parseFloat(getComputedStyle(el).fontSize) < 12);
        ok(!tiny.length, `CAL-10 [${look}]: no calendar text under 12 px`, tiny.slice(0, 3).map(el => `${el.className} ${getComputedStyle(el).fontSize}`).join(', '));
        ok(!/\b(sample|demo|mock|test book)\b|示例|示意/i.test(txt($('#txn-cal'))), `CAL-11 [${look}]: no sample, mock or test words on the real page`);
      }
      state.theme = P.get('theme') || 'light'; applyTheme(); renderAll();
      // The widest amounts at this width (made-up stress book: 999,999 in each currency, USDT too).
      const stress = [];
      const vals = [999999, 99999.5, 9949, 999.49, 123.4, 0.4, 45678, 9999.99];
      for (let d = 1; d <= 31; d++) ['USDT', 'SGD', 'AUD'].forEach((c, i) => stress.push(row(`2026-12-${String(d).padStart(2, '0')}`, 'expense', vals[(d + i) % vals.length], 'Shopping', { currency: c })));
      loadBook(stress, { txnView: 'calendar' });
      renderAll();
      await openCal();
      for (const c of ['USDT', 'SGD', 'AUD']) {
        const chip = $(`#txn-cal .cal-curs button[data-cur="${c}"]`); if (chip) chip.click();
        await until(() => txt($('#txn-cal .cal-legend')).includes(c === 'USDT' ? 'USDT' : c === 'AUD' ? 'A$' : 'S$'));
        const bad = $$('#txn-cal .cal-day').filter(b => { const s = [...($('.cd-amt', b) || { children: [] }).children].find(vis); if (!s) return !!$('.cd-amt', b); const ra = s.getBoundingClientRect(), rb = b.getBoundingClientRect(); return s.scrollWidth > s.clientWidth + 0.5 || ra.left < rb.left - 0.5 || ra.right > rb.right + 0.5; });
        ok(!bad.length, `CAL-10: at ${W} px no amount up to 999,999 ${c} is cut off`, bad.slice(0, 4).map(b => `${b.dataset.date} "${shownAmt(b)}"`).join(', '));
        ok(document.documentElement.scrollWidth <= innerWidth, `CAL-10: the stress month (${c}) still fits ${W} px`);
      }
    });

    // ── CR M1: every jump into a filtered list lands on the List, with its filter ──
    await section('M1', async () => {
      const jumps = [
        ['Data check · Show', () => { const x = state.transactions.find(t => t.description === 'Lunch'); dataCheckShow(x.id); }, () => $('#filter-period').value === 'range' && $('#filter-from').value === '2026-12-23' && $('#filter-to').value === '2026-12-23'],
        ['⌘K · show all matches', () => cmdkShowAll('lunch'), () => $('#search-input').value === 'lunch' && $('#filter-period').value === 'all'],
        ['the "/" key', () => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true })); }, () => document.activeElement === $('#search-input')],
        ['a Dashboard insight', () => insightShowCategory('Food & Drink'), () => $('#filter-cat').value === 'Food & Drink'],
        ['a budget', () => showBudgetTransactions({ dataset: { cat: 'Food & Drink', cur: 'SGD' } }), () => $('#filter-cat').value === 'Food & Drink' && $('#filter-type').value === 'expense'],
        ['a Monthly Review row', () => { state.reviewMonth = '2026-12'; showReviewCategoryTransactions({ dataset: { cat: 'Rental', cur: 'SGD' } }); }, () => $('#filter-cat').value === 'Rental'],
      ];
      for (const [name, go, filtered] of jumps) {
        loadBook(CAL1(), { txnView: 'calendar' });
        renderAll();
        await openCal();
        if (typeof clearFilters === 'function') clearFilters();
        day('2026-12-05').click();
        await until(() => vis(card()));
        go();
        const shown = await until(() => vis($('#txn-list-panel')) && !vis($('#txn-cal')) && state.txnView === 'list');
        ok(shown && filtered(), `M1: in Calendar mode, ${name} opens the List with its filter set`, `list ${vis($('#txn-list-panel'))}, calendar ${vis($('#txn-cal'))}, view ${state.txnView}`);
        ok(JSON.parse(localStorage.getItem(LS_KEY)).txnView === 'list' && !$('#cal-sheet').classList.contains('open') && $('#txv-switch button[data-mode="list"]').getAttribute('aria-pressed') === 'true',
           `M1: …the choice is saved as List, no sheet is left open, and the switch says List (${name})`);
        if ($('#cmdk-modal').classList.contains('open')) closeCmdK();
        closeDataCheck();
      }
      if (typeof clearFilters === 'function') clearFilters();
    });

    // ── S1: amounts with more than 2 decimals (the Accountant's ruling) ─────
    await section('S1', async () => {
      const R = (date, amount, category, x = {}) => row(date, x.type || 'expense', amount, category, x);
      loadBook([R('2026-12-05', 4.995, 'Food & Drink'), R('2026-12-05', 4.995, 'Transport'), R('2026-12-08', 1.00, 'Food & Drink', { type: 'payback' })], { txnView: 'calendar' });
      renderAll();
      await openCal();
      ok(txt($('#txn-cal .cal-spent-v')) === 'S$9.00' && txt($('#txn-cal .cal-recon')) === (ZH ? '每日合计 S$9.99 · 还款抵扣 S$1.00 · 四舍五入 +S$0.01' : 'Days add up to S$9.99 · paybacks took off S$1.00 · rounding +S$0.01'),
         'S1 test 5: "Days add up to S$9.99 · paybacks took off S$1.00 · rounding +S$0.01" under Spent S$9.00', `${txt($('#txn-cal .cal-spent-v'))} | ${txt($('#txn-cal .cal-recon'))}`);
      ok(day('2026-12-05').getAttribute('aria-label').includes('S$9.99'), "S1: the day reads S$9.99 (its rows' sum, rounded once)", day('2026-12-05').getAttribute('aria-label'));
      loadBook([R('2026-12-05', 4.995, 'Food & Drink'), R('2026-12-06', 4.995, 'Food & Drink')], { txnView: 'calendar' });
      renderAll();
      await openCal();
      ok(txt($('#txn-cal .cal-spent-v')) === 'S$9.99' && !$('#txn-cal .cal-recon'), 'S1 test 1: no payback, no line (S$9.99)', txt($('#txn-cal .cal-head')));
    });

    // ── S2: a currency chip is read from its data-cur, never from a script string ──
    await section('S2', async () => {
      loadBook(CAL1(), { txnView: 'calendar' });
      renderAll();
      await openCal();
      ok($$('#txn-cal .cal-curs button').every(b => !b.hasAttribute('onclick')), 'S2: the currency chips carry no inline script');
      $('#txn-cal .cal-curs button[data-cur="MYR"]').click();
      ok(await until(() => txt($('#txn-cal .cal-spent-v')) === 'RM25.00'), 'S2: a tap on MYR still switches (one handler on the calendar)');
      setCalCur('x\'"><b id="s2-markup">');
      ok(txt($('#txn-cal .cal-spent-v')) === (LA ? 'S$1,875.00' : 'S$1,895.00') && !document.getElementById('s2-markup'), 'S2: an unknown currency value falls back to the home currency and makes no markup');
    });

    // ── S3: markup typed into a description, a note and a category never becomes markup in the calendar ──
    await section('S3', async () => {
      const BAD = n => `${n}"><img src=x data-xss="${n}" onerror="window.__xss=(window.__xss||[]).concat('${n}')"><b data-xss="${n}">'`;
      const book = CAL1();
      const dinner = book.find(t => t.description === 'Dinner'), grab = book.find(t => t.description === 'Grab home');
      dinner.description = BAD('desc'); dinner.notes = BAD('note'); grab.category = BAD('cat');
      window.__xss = [];
      loadBook(book, { txnView: 'calendar' });
      renderAll();
      await openCal();
      day('2026-12-05').click();
      await until(() => vis(card()) && $$('.cal-drows .txn-row', card()).length === 2);
      await frame();
      const marks = $$('[data-xss]').length, ran = (window.__xss || []).length;
      ok(!marks && !ran && txt(card()).includes('desc"><img'), `S3: markup in a description, a note and a category shows as text in the ${PHONE ? 'sheet' : 'day card'} and the grid (${marks} elements made, ${ran} ran)`, txt(card()).slice(0, 160));
      ok(!$$('#txn-cal .cal-day').some(b => /data-xss/.test(b.getAttribute('aria-label') || '') && b.querySelector('[data-xss]')), 'S3: the day labels stay text');
    });

    // ── Esc with ⌘K open over the day sheet: one Esc closes ⌘K only ─────────
    if (PHONE) await section('Esc order', async () => {
      loadBook(CAL1(), { txnView: 'calendar' });
      renderAll();
      await openCal();
      day('2026-12-05').click();
      await until(() => $('#cal-sheet').classList.contains('open'));
      openCmdK();
      await until(() => $('#cmdk-modal').classList.contains('open'));
      (document.activeElement || document).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      ok(await until(() => !$('#cmdk-modal').classList.contains('open')) && $('#cal-sheet').classList.contains('open'), 'Esc with ⌘K over the day sheet closes ⌘K and leaves the sheet', `cmdk ${$('#cmdk-modal').classList.contains('open')}, sheet ${$('#cal-sheet').classList.contains('open')}`);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      ok(await until(() => !$('#cal-sheet').classList.contains('open')), 'a second Esc closes the sheet');
    });

    // ── CAL-11: browsing changes no stored row and sends nothing ──────────
    await section('CAL-11', async () => {
      loadBook(CAL1(), { txnView: 'list' });
      renderAll();
      const before = JSON.stringify(state.transactions), outBefore = (state.outbox || []).length;
      await openCal();
      for (const ds of ['2026-12-01', '2026-12-05', '2026-12-10', '2026-12-23']) { day(ds).click(); await until(() => vis(card())); if (PHONE) closeCalSheet(false); }
      $('#txn-cal .cal-curs button[data-cur="MYR"]').click();
      $$('#month-nav-bar .month-nav-btn')[0].click(); $('#month-today-btn').click();
      $('#txv-switch button[data-mode="list"]').click();
      ok(JSON.stringify(state.transactions) === before && (state.outbox || []).length === outBefore, 'CAL-11: looking around the calendar changes no stored row and queues nothing');
      ok(vis($('#txn-list-panel')) && !vis($('#txn-cal')) && $$('#all-txns .txn-row').length > 0, 'CAL-11: List is back as before, with its rows');
      ok(!$('#cal-sheet').classList.contains('open'), 'CAL-11: switching to List leaves no sheet open');
    });

    finish({ width: W, phone: PHONE, lang: ZH ? 'zh' : 'en', tz: LA ? 'America/Los_Angeles' : 'Asia/Singapore', today: localDateStr() });
  }, 0); }
