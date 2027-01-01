  // ── Checks ───────────────────────────────────────────────────────────────
  // Runs inside the page after seed.js. ?view= instead opens one screen and
  // stops, for screenshots. Results go into a pre#e2e element as JSON.
  const VIEW = P.get('view') || 'checks';
  setTimeout(async () => {
    if (VIEW === 'fit' || VIEW === 'fuzz' || VIEW === 'health' || VIEW === 'none' || VIEW === 'fixes' || VIEW === 'fixture' || VIEW === 'calendar' || VIEW === 'watch') return;
    if (VIEW === 'review') { document.getElementById('analytics-chart').closest('.panel').scrollIntoView({ block: 'start' }); return; }
    if (VIEW === 'msum') { document.getElementById('monthly-summary').closest('.panel').scrollIntoView({ block: 'start' }); return; }
    if (VIEW === 'msum-open') { toggleMonthDetail('SGD|' + M1); document.getElementById('monthly-summary').closest('.panel').scrollIntoView({ block: 'start' }); return; }
    if (VIEW === 'accounts') { state.balancesMasked = false; showView('accounts'); return; }
    if (VIEW === 'page') {
      if (P.get('rich')) {
        // &rich=1: bills, goals, notes and a repeating row too, so every page
        // has something to show in a screenshot, not only its empty state.
        const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return localDateStr(d); };
        state.bills = [
          { id: 'rb1', name: 'Phone and internet', amount: 83.74, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 15, amountVaries: false, isActive: true, notes: '' },
          { id: 'rb2', name: 'Room rent', amount: 1000, currency: 'SGD', category: 'Rental', account: 'DBS Checking', dueDay: 2, amountVaries: false, isActive: true, notes: '' },
          { id: 'rb3', name: 'Electricity', amount: 120, currency: 'SGD', category: 'Bills', account: '', dueDay: +day(5).slice(8), amountVaries: true, isActive: true, notes: '' },
          { id: 'rb4', name: 'Streaming', amount: 55, currency: 'MYR', category: 'Entertainment', account: 'Maybank', dueDay: 20, amountVaries: false, isActive: true, notes: '' }];
        state.goals = [
          { id: 'rg1', name: 'Emergency fund', icon: '🛟', target: 20000, current: 12000, monthly: 500, date: (new Date().getFullYear() + 1) + '-12-31', remarks: 'Six months of costs', currency: 'SGD', linkedAccount: 'OCBC Savings' },
          { id: 'rg2', name: 'Japan trip', icon: '✈️', target: 4000, current: 1500, monthly: 300, date: (new Date().getFullYear() + 1) + '-06-01', remarks: '', currency: 'SGD', linkedAccount: '' },
          { id: 'rg3', name: 'New laptop', icon: '💻', target: 6000, current: 6000, monthly: 0, date: '', remarks: '', currency: 'MYR', linkedAccount: '' }];
        const note = (text, kind, amount, currency, dueDate, extra) => Object.assign({ id: 'rn' + Math.random().toString(36).slice(2, 8), created: new Date().toISOString(), doneAt: '', txnId: '', pinned: false, account: '', text, kind, amount, currency, dueDate }, extra || {});
        state.notes = [note('Collect dinner money from Alex', 'income', 40, 'SGD', day(3)), note('Pay road tax', 'expense', 450, 'SGD', day(-2)),
          note('Move savings to OCBC', 'transfer', 500, 'SGD', day(0)), note('Check the insurance renewal letter', '', null, 'SGD', ''),
          note('Paid the plumber', 'expense', 80, 'SGD', day(-6), { doneAt: new Date().toISOString() })];
        state.transactions.push({ id: 'rr1', date: day(-20), type: 'expense', category: 'Bills', amount: 15.9, currency: 'SGD', account: 'DBS Checking', description: 'Cloud storage', created: day(-20) + ' 09:00:00', isRecurring: true, recurringFrequency: 'monthly', nextRunDate: day(10) });
        renderAll();
      }
      // &lang=zh (--page-shots --lang=zh): the page in Chinese, as Settings → Language would show it.
      if (P.get('lang') === 'zh') { state.language = 'zh'; applyLanguage(); renderAll(); }
      state.balancesMasked = false; showView(P.get('page') || 'dashboard');
      // &open=wall|year|budget|txn|cmdk|keys|stmt|import|datacheck|sheet|goal|bill|account|set-<group>:
      // a window (or a Settings tab) on top of the page, for screenshots
      const open = P.get('open');
      if (open === 'wall') openWall(); else if (open === 'year') openYearReview(); else if (open === 'budget') { openBudgetModal(); setSelectVal('budget-cat', 'Food & Drink'); renderBudgetSuggestions(); }
      else if (open === 'pin' || open === 'login') { document.getElementById('login-overlay').style.display = 'flex'; showAuthPanel(open === 'pin' ? 'pinlock' : 'login'); }
      else if (open === 'scrolled' || open === 'scrollup') {
        // The phone bar mid-page: away after scrolling down, back after scrolling up.
        const main = document.querySelector('.main');
        setTimeout(() => { main.scrollTop = 640; }, 60);
        if (open === 'scrollup') setTimeout(() => { main.scrollTop = 520; }, 500);
      }
      else if (open === 'txn') openTxnModal();
      else if (open && open.startsWith('set-')) setSettingsGroup(open.slice(4));
      else if (open === 'stmt') openStatement(M1);
      else if (open === 'datacheck') openDataCheck();
      else if (open === 'import') openImport();
      else if (open === 'sheet') openTxnSheet(state.transactions.find(t => t.date.slice(0, 7) === M1 && !t.transferGroup).id);
      else if (open === 'goal') openGoalModal();
      else if (open === 'bill') openBillModal();
      else if (open === 'account') openAccountModal();
      else if (open === 'cmdk') { openCmdK(); const box = document.getElementById('cmdk-input'); box.value = 'grab'; renderCmdK(); }
      else if (open === 'keys') openShortcuts();
      else if (open === 'returns') {
        // Investment returns with accounts in several currencies, scrolled to.
        const d = localDateStr();
        [['USD', 'BingX', 'Investment', 709.35, 289.36], ['SGD', 'MooMoo', 'Investment', 1500, 0], ['USDT', 'OKX Crypto', 'Crypto', 106.25, 59.51],
         ['MYR', 'KenTrade', 'Investment', 33601.5, 0], ['USD', 'EC Account', 'Investment', 43.83, 5.18], ['USDT', 'BingX Crypto', 'Crypto', 58.53, -13.47]]
          .forEach(([currency, name, type, balance, gain], i) => {
            state.accounts.push({ id: 'shot-ret-' + i, name, type, currency, balance, icon: '📈' });
            if (gain) state.transactions.push({ id: 'shot-gain-' + i, type: gain > 0 ? 'income' : 'expense', amount: Math.abs(gain), description: gain > 0 ? 'Market gain' : 'Market loss',
              category: GAIN_LOSS_CATEGORY, account: name, date: d, currency, notes: '', created: d + 'T09:00:00Z' });
          });
        renderAccounts();
        setTimeout(() => document.getElementById('returns-panel').scrollIntoView({ block: 'start' }), 50);
      }
      return;
    }
    if (VIEW === 'import') {
      const mo = new Date(+M1.slice(0, 4), +M1.slice(5, 7) - 1, 1).toLocaleDateString('en-GB', { month: 'short' }), y = M1.slice(0, 4);
      showView('transactions'); openImport();
      await loadImportFile({ name: 'DBS statement.csv', text: async () => `Transaction Date,Reference,Debit Amount,Credit Amount,Transaction Ref1,Transaction Ref2\n07 ${mo} ${y},POS,432.00,,DENTAL,CLINIC\n24 ${mo} ${y},POS,23.45,,NETS,FAIRPRICE XTRA\n25 ${mo} ${y},UMC,18.20,,GRAB* A-9X2,SINGAPORE\n26 ${mo} ${y},ICT,,1200.00,SALARY,ACME PTE LTD\n27 ${mo} ${y},POS,9.80,,KOPITIAM,TOA PAYOH` });
      return;
    }
    if (VIEW === 'stmt') { openStatement(M1); return; }
    if (VIEW === 'print') { openStatement(P.get('month') || M1); stmtPrintMode(true); return; }

    const R = [], errors = [];
    window.addEventListener('error', e => errors.push('error: ' + e.message));
    window.addEventListener('unhandledrejection', e => errors.push('rejection: ' + ((e.reason && e.reason.message) || e.reason)));
    const origErr = console.error;
    console.error = (...a) => { errors.push('console.error: ' + a.map(String).join(' ')); origErr.apply(console, a); };
    const ok = (cond, name, detail) => R.push({ ok: !!cond, name, detail: cond ? '' : String(detail === undefined ? '' : detail) });
    const $ = (sel, root = document) => root.querySelector(sel);
    const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const near = (a, b) => Math.abs(a - b) < 0.006;
    const r2 = v => Math.round(v * 100) / 100;
    const parseNum = s => {
      s = String(s).trim();
      if (s === '–' || s === '—' || s === '') return 0;
      const neg = /^\(|^−|^-/.test(s);
      const v = parseFloat(s.replace(/[^0-9.]/g, ''));
      return neg ? -v : v;
    };
    const nav = name => showView(name, document.querySelector(`.nav-item[onclick*="'${name}'"]`));
    const modal = $('#stmt-modal');

    try {
      ok(!/maximum-scale/.test($('meta[name="viewport"]').content), 'layout: pinch-zoom is allowed');
      ok(getComputedStyle($('#sync-badge')).display === 'none', 'layout: no empty sync badge in the top bar when nothing is waiting');
      ok($$('[hidden]').every(el => getComputedStyle(el).display === 'none'), 'layout: everything marked hidden is actually hidden',
         $$('[hidden]').filter(el => getComputedStyle(el).display !== 'none').map(el => el.id || el.className).join());

      // ── Monthly Review: a donut and every category ──────────────────────
      nav('analytics'); await wait(20);
      const mk = state.reviewMonth;
      const box = $('#analytics-chart');
      const secs = $$('.review-cur', box);
      const monthTxns = state.transactions.filter(t => t.date.startsWith(mk));
      const spentCurs = [...new Set(monthTxns.filter(t => t.type === 'expense' && isFlow(t)).map(t => t.currency || state.currency))];
      ok(secs.length === spentCurs.length, 'review: one donut per currency with spending', `${secs.length} vs ${spentCurs.length}`);
      ok(secs[0] && secs[0].dataset.cur === state.currency, 'review: home currency comes first', secs[0] && secs[0].dataset.cur);
      secs.forEach(sec => {
        const cur = sec.dataset.cur;
        const cats = new Set(monthTxns.filter(t => t.type === 'expense' && isFlow(t) && (t.currency || state.currency) === cur).map(t => t.category));
        const rows = $$('.review-row[role="button"]', sec);
        ok(rows.length === cats.size, `review ${cur}: every category spent this month has a row`, `${rows.length} rows vs ${cats.size} categories`);
        ok(rows.every(r => cats.has(r.dataset.cat)), `review ${cur}: the rows are exactly those categories`);
        const tile = curStats(cur, monthTxns, mk).exp;
        ok($('.review-centre b', sec).textContent === fmtWithCur(tile, cur), `review ${cur}: donut total equals the Expenses tile`,
           `${$('.review-centre b', sec).textContent} vs ${fmtWithCur(tile, cur)}`);
        // v2.8 (Finance Manager point 5): shares in tenths of a percent, by largest remainder, add up to 100.0.
        const shareSum = rows.reduce((t, r) => t + (Math.round(parseFloat($('.review-sh', r).textContent) * 10) || 0), 0);
        ok(shareSum === 1000 && rows.every(r => /^(<0\.1|\d{1,3}\.\d)%$/.test($('.review-sh', r).textContent)), `review ${cur}: shares in tenths add up to 100.0%`, shareSum);
        const amts = rows.map(r => parseNum($('.review-amt', r).textContent));
        ok(amts.every((v, i) => i === 0 || v <= amts[i - 1] + 0.001), `review ${cur}: rows run largest first`);
        ok(near(amts.reduce((t, v) => t + v, 0), tile), `review ${cur}: the rows add up to the total`);
        ok($$('.review-seg', sec).length === amts.filter(v => v > 0).length, `review ${cur}: one slice per category with money in it`);
      });
      // v2.8 (cr-1 NIT): a month in progress counts "so far". With today set to the
      // 15th of the month under review, its rows from the 16th on are dated later,
      // and one more is added for the 27th: the donut and its total leave them out.
      {
        const realD = window.localDateStr, realM = window.localYM, mid = mk + '-15';
        const later = { id: 'later-27', date: mk + '-27', type: 'expense', category: 'Food & Drink', amount: 9.99, currency: 'SGD', account: 'DBS Checking',
                        description: 'Dinner booked ahead', created: mk + '-15 09:00:00' };
        state.transactions.push(later);
        try {
          window.localDateStr = d => d ? realD(d) : mid;
          window.localYM = d => d ? realM(d) : mk;
          renderMonthlyReview();
          const s2 = $$('.review-cur', $('#analytics-chart')).find(s => s.dataset.cur === 'SGD');
          const inMonth = state.transactions.filter(t => t.date.startsWith(mk));
          const soFar = curStats('SGD', inMonth.filter(t => t.date <= mid), mk).exp, whole = curStats('SGD', inMonth, mk).exp;
          ok(s2 && soFar < whole && $('.review-centre b', s2).textContent === fmtWithCur(soFar, 'SGD'),
             'review: a month in progress counts so far (rows dated after today, like a dinner booked for the 27th, are left out of the donut)',
             `${s2 && $('.review-centre b', s2).textContent} vs so far ${fmtWithCur(soFar, 'SGD')} (whole ${fmtWithCur(whole, 'SGD')})`);
        } finally {
          window.localDateStr = realD; window.localYM = realM;
          state.transactions = state.transactions.filter(t => t !== later);
          renderMonthlyReview();
        }
      }
      const sgd = $$('.review-cur', $('#analytics-chart')).find(s => s.dataset.cur === 'SGD');
      // B-39: a category paid back in full, or beyond its spend, is S$0 and
      // listed as paid back; the extra is a refund in net. Shopping is paid back
      // exactly; Entertainment spent S$20 and got S$50 back (was: S$20 shown).
      const zeroRows = $$('.review-row.zero', sgd), zero = zeroRows.map(r => r.dataset.cat).sort();
      ok(JSON.stringify(zero) === '["Entertainment","Shopping"]' && zeroRows.every(r => /paid back/.test(r.textContent)), 'review: a fully paid-back category stays listed as paid back', JSON.stringify(zero));
      ok(!$$('.review-seg', sgd).some(s => s.dataset.cat === 'Shopping' || s.dataset.cat === 'Entertainment'), 'review: ...and draws no slice');
      const ent = $$('.review-row', sgd).find(r => r.dataset.cat === 'Entertainment');
      ok(ent && $('.review-amt', ent).textContent === fmtWithCur(0, 'SGD'), 'review: a payback bigger than the spend leaves the category at S$0 (B-39; was what was spent)', ent && $('.review-amt', ent).textContent);
      ok($$('.review-row', sgd).some(r => r.dataset.cat === 'Groceries'), 'review: spending booked to no account (Cash) is still included');
      const sport = $$('.review-row', sgd).find(r => r.dataset.cat === 'Sport');
      ok(sport && /^(<0\.1|0\.[1-9])%$/.test($('.review-sh', sport).textContent), 'review: a tiny share reads its tenth (or <0.1%), never 0.0%', sport && $('.review-sh', sport).textContent);
      const edu = $$('.review-row', sgd).find(r => r.dataset.cat === 'Education');
      ok(edu && $('.review-mini i.over', edu) && /111%/.test(edu.textContent), 'review: an over-budget category shows a red bar at 111%');
      const rental = $$('.review-row', sgd).find(r => r.dataset.cat === 'Rental');
      ok(rental && /No budget/.test(rental.textContent), 'review: a category without a budget says so');

      const healthRow = $$('.review-row', sgd).find(r => r.dataset.cat === 'Health');
      healthRow.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      ok(sgd.classList.contains('is-hl'), 'hover: the other slices dim');
      ok($$('.review-seg.hl', sgd).length === 1 && $('.review-seg.hl', sgd).dataset.cat === 'Health', 'hover: the matching slice lights up');
      // Worked by hand from the seed: Health S$432.00 of S$2,582.01 is 16.731%; by largest remainder the
      // four spare tenths go to Education (.979), Food (.727), Groceries (.467) and Bills (.432), so Health is 16.7%.
      ok(/Health/.test($('.review-centre', sgd).textContent) && /16\.7%/.test($('.review-centre', sgd).textContent) && $('.review-sh', healthRow).textContent === '16.7%',
         'hover: the centre names the category and its share, 16.7% (worked by hand)', `${$('.review-centre', sgd).textContent} · row ${$('.review-sh', healthRow).textContent}`);
      box.dispatchEvent(new PointerEvent('pointerleave'));
      ok(!sgd.classList.contains('is-hl') && $('.review-centre b', sgd).textContent === fmtWithCur(curStats('SGD', monthTxns, mk).exp, 'SGD'), 'hover: leaving puts the total back');
      $$('.review-seg', sgd).find(s => s.dataset.cat === 'Rental').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      ok($$('.review-row.hl', sgd).length === 1 && $('.review-row.hl', sgd).dataset.cat === 'Rental', 'hover: pointing at a slice lights its row');
      box.dispatchEvent(new PointerEvent('pointerleave'));

      healthRow.click(); await wait(20);
      ok($('#view-transactions').classList.contains('active') && $('#filter-cat').value === 'Health' && state.filterMonth === mk,
         'click: a row opens that category\'s transactions for the month', `${$('#filter-cat').value} ${state.filterMonth}`);
      nav('analytics'); await wait(20);
      $$('#analytics-chart .review-seg').find(s => s.dataset.cat === 'Food & Drink' && s.dataset.cur === 'MYR')
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await wait(20);
      ok($('#view-transactions').classList.contains('active') && $('#filter-cat').value === 'Food & Drink', 'click: a slice opens its transactions too');
      nav('analytics'); await wait(20);
      const row2 = $$('#analytics-chart .review-row').find(r => r.dataset.cat === 'Rental' && r.dataset.cur === 'SGD');
      row2.focus();
      row2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(20);
      ok($('#filter-cat').value === 'Rental', 'keyboard: Enter on a row opens its transactions');
      nav('analytics'); await wait(20);
      reviewMonthShift(-1); await wait(10);
      ok($('#review-month-label').textContent === getMonthLabel(M2) && $$('#analytics-chart .review-cur').length === 2, 'review: the previous month redraws');
      reviewMonthShift(1); await wait(10);

      // ── Statement ───────────────────────────────────────────────────────
      const btn = $$('#view-analytics .review-month-nav button').find(b => /Statement/.test(b.textContent));
      ok(btn, 'statement: Monthly Review has a Statement button');
      btn.click(); await wait(20);
      ok(modal.classList.contains('open'), 'statement: opens from Monthly Review');
      ok($('#stmt-month-label').textContent === getMonthLabel(mk), 'statement: shows the review month', $('#stmt-month-label').textContent);
      const pw = $('.stmt-modal', modal).getBoundingClientRect().width;
      ok(innerWidth > 1100 ? pw > 900 : pw >= innerWidth * 0.9, 'statement: full-width paper, not squeezed to 520px', `${pw} at ${innerWidth}`);
      ok(document.documentElement.scrollWidth <= innerWidth + 1, 'layout: the page never scrolls sideways', `${document.documentElement.scrollWidth} > ${innerWidth}`);
      const paperText = $('#stmt-paper').textContent;
      ok(!/NaN|undefined|Infinity/.test(paperText), 'statement: no NaN, undefined or Infinity anywhere');
      ['Opening balance', 'Closing balance', 'Not linked to an account', 'Wet market', 'Figures in brackets are negative', 'Prepared for', 'Test User']
        .forEach(s => ok(paperText.includes(s), `statement: shows "${s}"`));
      const { byCur } = monthlyInOut([mk]);
      $$('#stmt-paper .stmt-table')[0].querySelectorAll('tbody tr').forEach(tr => {
        const c = [...tr.children].map(td => td.textContent.trim());
        const f = byCur[c[0]] && byCur[c[0]][mk];
        if (!f) return;
        ok(near(parseNum(c[1]), f.inc + f.back + f.xIn), `statement ${c[0]}: money in matches Monthly In & Out`, c[1]);
        ok(near(parseNum(c[2]), f.exp + f.xOut), `statement ${c[0]}: money out matches Monthly In & Out`, c[2]);
        ok(near(parseNum(c[3]), f.inc + f.back + f.xIn - f.exp - f.xOut), `statement ${c[0]}: net matches Monthly In & Out`, c[3]);
      });
      const st = buildStatement(mk);
      st.sections.forEach(s => s.accounts.forEach(x => {
        const later = state.transactions.filter(t => t.account === x.a.name && (t.currency || state.currency) === s.cur && t.date > stmtMonthEnd(mk))
          .reduce((a, t) => a + txnBalanceEffect(t), 0);
        ok(near(x.closing, effectiveBal(x.a) - later), `statement ${x.a.name}: closing = today's balance less later rows`, `${x.closing} vs ${effectiveBal(x.a) - later}`);
        ok(near(x.opening + x.moneyIn - x.moneyOut, x.closing), `statement ${x.a.name}: opening + in − out = closing`);
      }));
      ok(st.sections.map(s => s.cur).join() === 'SGD,MYR,USD', 'statement: home currency first', st.sections.map(s => s.cur).join());

      const navBtns = $$('#stmt-modal .stmt-toolbar .month-nav-btn');
      navBtns[1].click(); await wait(10);
      ok($('#stmt-month-label').textContent === getMonthLabel(M0) && /isn't over yet/.test($('#stmt-paper').textContent), 'statement: next month is this month, flagged as in progress');
      navBtns[0].click(); navBtns[0].click(); await wait(10);
      ok($('#stmt-month-label').textContent === getMonthLabel(M2), 'statement: previous twice goes back two months');
      ok(!/NaN|undefined/.test($('#stmt-paper').textContent), 'statement: that month renders cleanly');
      $('#stmt-paper').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      ok(modal.classList.contains('open'), 'statement: clicking on the paper keeps it open');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      ok(!modal.classList.contains('open'), 'statement: Escape closes it');
      openStatement(mk);
      modal.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      ok(!modal.classList.contains('open'), 'statement: clicking outside closes it');
      openStatement(mk);
      $('#stmt-modal .modal-close').click();
      ok(!modal.classList.contains('open'), 'statement: the ✕ button closes it');

      openStatement(mk);
      let printed = null;
      const realPrint = window.print, beforeTitle = document.title;
      window.print = () => { printed = { cls: document.body.classList.contains('stmt-printing'), title: document.title }; };
      $$('#stmt-modal .stmt-toolbar button').find(b => /PDF/.test(b.textContent)).click();
      ok(printed && printed.cls && printed.title === 'PFMT Statement ' + mk, 'pdf: prints the statement alone, titled for the file name', JSON.stringify(printed));
      window.dispatchEvent(new Event('afterprint'));
      ok(!document.body.classList.contains('stmt-printing') && document.title === beforeTitle, 'pdf: the app goes back to normal after printing');
      window.print = realPrint;

      // ── Downloads ───────────────────────────────────────────────────────
      const capture = fn => { let got = null; const real = downloadBlob; downloadBlob = (blob, name) => { got = { blob, name }; }; try { fn(); } finally { downloadBlob = real; } return got; };
      const parseLine = l => { const out = []; let cur = '', q = false;
        for (let i = 0; i < l.length; i++) { const c = l[i];
          if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
          else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; }
        out.push(cur); return out; };
      const csvRows = async got => {
        const bytes = new Uint8Array(await got.blob.arrayBuffer());
        return { bom: bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF, rows: new TextDecoder().decode(bytes).split('\r\n').map(parseLine) };
      };
      // Walks every account ledger: each row's balance, every brought-forward
      // balance, every month total and every closing line must agree.
      const ledgerCheck = rows => {
        let open = false, bal = 0, sIn = 0, sOut = 0, mIn = 0, mOut = 0, closings = 0, good = true, forwards = 0, totals = 0;
        rows.forEach(c => {
          const label = c[1];
          if (label === 'Opening balance') { open = true; bal = +c[6]; sIn = sOut = mIn = mOut = 0; return; }
          if (!open) return;
          if (label === 'Balance brought forward') { forwards++; if (!near(bal, +c[6])) good = false; mIn = mOut = 0; return; }
          if (label && label.startsWith('Total for ')) { totals++; if (!near(mIn, +c[4] || 0) || !near(mOut, +c[5] || 0)) good = false; return; }
          if (label === 'Closing balance') { closings++; if (!near(bal, +c[6]) || !near(sIn, +c[4] || 0) || !near(sOut, +c[5] || 0)) good = false; open = false; return; }
          if (/^\d{4}-\d{2}-\d{2}$/.test(c[0])) {
            const i = +c[4] || 0, o = +c[5] || 0;
            bal = Math.round((bal + i - o) * 100) / 100; sIn += i; sOut += o; mIn += i; mOut += o;
            if (!near(bal, +c[6])) good = false;
          }
        });
        return { good, closings, forwards, totals };
      };
      const isZip = async blob => { const u = new Uint8Array(await blob.arrayBuffer()); return u[0] === 0x50 && u[1] === 0x4B && u[2] === 3 && u[3] === 4; };

      const sCsv = capture(() => $$('#stmt-modal .stmt-toolbar button').find(b => /CSV/.test(b.textContent)).click());
      ok(sCsv && sCsv.name === `pfmt_statement_${mk}.csv`, 'statement csv: file named for the month', sCsv && sCsv.name);
      const sc = await csvRows(sCsv);
      ok(sc.bom, 'statement csv: starts with the UTF-8 marker Excel needs');
      ok(sc.rows[1][0] === 'Monthly statement' && sc.rows.some(r => r[0] === 'Period' && r[1].startsWith(fmtDate(mk + '-01'))), 'statement csv: titled, with the period');
      const sl = ledgerCheck(sc.rows);
      ok(sl.closings === 4 && sl.good, 'statement csv: every account runs from opening to closing balance', JSON.stringify(sl));
      ok(sc.rows.some(r => r[0] === mk + '-28' && r[1] === 'Wet market' && r[3] === 'Cash'), 'statement csv: the unbooked Cash row is included');
      const sumRow = sc.rows.find(r => r[0] === 'SGD' && r.length >= 4);
      ok(sumRow && near(+sumRow[3], st.sections[0].net), 'statement csv: summary net matches the statement', sumRow && sumRow[3]);
      ok(sc.rows.some(r => r[0] === 'Spending: Rental' && near(+r[5], 1000)), 'statement csv: spending is broken down by category');
      const sX = capture(() => $$('#stmt-modal .stmt-toolbar button').find(b => /Excel/.test(b.textContent)).click());
      ok(sX && sX.name === `pfmt_statement_${mk}.xlsx` && await isZip(sX.blob), 'statement excel: an .xlsx named for the month');

      // Every CSV download: the UTF-8 marker, and text that looks like a formula stays text.
      state.transactions.unshift({ id: 'csv-f', date: M1 + '-15', type: 'expense', amount: 1, category: 'Other', account: 'DBS Checking', currency: 'SGD', description: '-S$12 refund', notes: '=1+1', created: M1 + '-15 09:00:00' });
      const bytesOf = async got => got ? new Uint8Array(await got.blob.arrayBuffer()) : new Uint8Array();
      const hasBom = b => b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF;
      const tBytes = await bytesOf(capture(() => exportCSV()));
      const tText = new TextDecoder().decode(tBytes);
      ok(hasBom(tBytes), 'transactions csv: starts with the UTF-8 marker Excel needs');
      ok(tText.includes(`"'-S$12 refund"`) && tText.includes(`"'=1+1"`) && !/,"[=+@-]/.test(tText.replace(/^\uFEFF/, '')),
         'transactions csv: text that looks like a formula is kept as text', tText.split('\n').find(l => /S\$12/.test(l)));
      ok(hasBom(await bytesOf(capture(() => exportAccountsCSV()))), 'accounts csv: starts with the UTF-8 marker');
      state.transactions = state.transactions.filter(t => t.id !== 'csv-f');

      // Printing: each ledger names its account on every page; page numbers at the foot.
      openStatement(mk);
      const ledgerTables = $$('#stmt-paper .stmt-ledger');
      ok(ledgerTables.length && ledgerTables.every(tb => $('thead .stmt-cap', tb) && getComputedStyle($('thead .stmt-cap', tb)).display === 'none'),
         'pdf: every ledger carries its account name in its table head, hidden on screen');
      ok($$('#stmt-paper .stmt-ledger .stmt-cap th').map(th => th.textContent).some(x => /^DBS Checking.*SGD$/.test(x)), 'pdf: the repeated name says the account and currency',
         $$('#stmt-paper .stmt-cap th').map(th => th.textContent).join(' | '));
      stmtPrintMode(true);
      ok(/counter\(pages\)/.test($('#stmt-page-style').textContent) && $('#stmt-page-style').textContent.includes(getMonthLabel(mk)), 'pdf: page numbers and the statement name at the foot of each page');
      stmtPrintMode(false);
      ok($('#stmt-page-style').textContent === '' && !document.body.classList.contains('stmt-printing'), 'pdf: leaving print mode clears the page footer');

      // The note under Account balances names its causes and adds up.
      const sgdSec = buildStatement(mk).sections.find(x => x.cur === 'SGD');
      ok(sgdSec.gap && /1 transaction not booked to any SGD account/.test($('#stmt-paper').textContent) && $('#stmt-paper').textContent.includes(stmtNum(sgdSec.gap)),
         'statement: the note says exactly why SGD balances and cash flow differ', $$('#stmt-paper .stmt-note').map(p => p.textContent).find(t => /changed by/.test(t)));
      closeStatement();
      closeStatement();

      nav('transactions'); await wait(20);
      state.filterMonth = M2;
      $$('#view-transactions .panel-header button').find(b => /Statement/.test(b.textContent)).click(); await wait(10);
      ok(modal.classList.contains('open') && $('#stmt-month-label').textContent === getMonthLabel(M2), 'statement: opens from Transactions for the month shown there');
      closeStatement();
      state.filterMonth = M1;

      // ── Monthly In & Out ────────────────────────────────────────────────
      nav('analytics'); await wait(20);
      const io = monthlyInOut();
      const blocks = $$('#monthly-summary .msum-block');
      ok(blocks.length === Object.keys(io.byCur).length, 'in & out: one block per currency', blocks.length);
      ok(blocks.map(b => $('.msum-code', b).textContent).join() === 'SGD,MYR,USD', 'in & out: home currency first', blocks.map(b => $('.msum-code', b).textContent).join());
      const heads = blocks.map(b => $$('thead th', b));
      ok(heads.every(h => h.length === heads[0].length), 'in & out: every currency has the same columns', heads.map(h => h.length).join());
      const lefts = heads.map(h => h.map(th => Math.round(th.getBoundingClientRect().left)).join());
      ok(lefts.every(l => l === lefts[0]), 'in & out: columns line up across currencies', JSON.stringify(lefts));
      blocks.forEach(b => {
        const cur = $('.msum-code', b).textContent;
        const k = $$('.msum-kpi b', b).map(x => parseNum(x.textContent));
        const tot = $$('tr.msum-total td', b).map(x => x.textContent.trim());
        ok(near(k[0], parseNum(tot[2])), `in & out ${cur}: headline income equals the total row`, `${k[0]} vs ${tot[2]}`);
        ok(near(k[1], parseNum(tot[3])), `in & out ${cur}: headline spending equals the total row`, `${k[1]} vs ${tot[3]}`);
        ok(near(k[2], parseNum(tot[4])), `in & out ${cur}: headline kept equals the total row`, `${k[2]} vs ${tot[4]}`);
        ok(near(k[3], parseNum(tot[tot.length - 1])), `in & out ${cur}: headline net equals the total row`, `${k[3]} vs ${tot[tot.length - 1]}`);
        const netSum = Object.values(io.byCur[cur]).reduce((t, r) => t + r.inc - r.exp + r.xIn - r.xOut + r.back, 0);
        ok(near(k[3], netSum), `in & out ${cur}: net equals the sum of its months`);
        const widths = $$('.msum-bars i', b).map(i => parseFloat(i.style.width));
        ok(widths.length > 0 && widths.every(w => w > 0 && w <= 100.001), `in & out ${cur}: bars stay inside their column`, widths.join());
        ok($$('tr.msum-row', b).every(tr => $$('.msum-bars > div', tr).every(d => $$('i', d).reduce((t, i) => t + parseFloat(i.style.width), 0) <= 100.01)),
           `in & out ${cur}: a month's in and out bars never overflow`);
        ok(!/NaN|undefined|Infinity/.test(b.textContent), `in & out ${cur}: no NaN, undefined or Infinity`);
      });
      const sgdRow = () => $$('#monthly-summary tr.msum-row').find(r => r.getAttribute('onclick').includes('SGD|' + M1));
      sgdRow().click(); await wait(10);
      const detail = $('#monthly-summary tr.msum-open');
      ok(detail && /Income/.test(detail.textContent) && /Spending/.test(detail.textContent), 'in & out: clicking a month opens its breakdown');
      const sBtn = detail && $$('button', detail).find(b => /Statement for/.test(b.textContent));
      ok(sBtn && sBtn.textContent.includes(getMonthLabel(M1)), 'in & out: the breakdown links to that month\'s statement');
      sBtn.click(); await wait(10);
      ok(modal.classList.contains('open') && $('#stmt-month-label').textContent === getMonthLabel(M1), 'in & out: the link opens that statement');
      closeStatement();
      sgdRow().click(); await wait(10);
      ok(!$('#monthly-summary tr.msum-open'), 'in & out: clicking the month again closes it');
      if (innerWidth <= 600) {
        sgdRow().click(); await wait(10);
        const wrap = $('#monthly-summary .msum-wrap'), tbl = $('table', wrap);
        ok(tbl.scrollWidth <= wrap.clientWidth + 1, 'phone: Monthly In & Out fits without sideways scrolling', `${tbl.scrollWidth} vs ${wrap.clientWidth}`);
        // A phone shows each month as a card: month and net, then income and spending.
        const right = wrap.getBoundingClientRect().right + 1;
        const nets = $$('tr.msum-row > td:last-child, tr.msum-total > td:last-child', wrap);
        ok(nets.length && nets.every(td => td.getBoundingClientRect().right <= right), 'phone: with a month open, every Net sits inside the card',
           nets.map(td => Math.round(td.getBoundingClientRect().right)).join() + ' vs ' + Math.round(right));
        const figures = $$('tr.msum-row > td, tr.msum-total > td', wrap).filter(td => td.offsetParent);
        ok(figures.every(td => td.scrollWidth <= td.clientWidth + 1 && td.getBoundingClientRect().right <= right), 'phone: no month, income, spending or net is cut short',
           figures.filter(td => td.scrollWidth > td.clientWidth + 1).map(td => td.textContent.trim()).join(' | '));
        ok(/Income/.test(getComputedStyle($('tr.msum-row > td:nth-child(3)', wrap), '::before').content), 'phone: each card labels its figures');
        ok($$('tr.msum-row td', wrap).filter(td => getComputedStyle(td).visibility !== 'hidden').every(td => td.scrollWidth <= td.clientWidth + 1),
           'phone: no figure is cut off');
        sgdRow().click(); await wait(10);
      }
      const help = $('.msum-help');
      $('summary', help).click();
      ok(help.open && /Exchanged in \/ out/.test(help.textContent), 'in & out: "How each column is counted" opens');
      $('summary', help).click();
      ok(!help.open, 'in & out: ...and closes again');
      const range = state.trendMonths;
      ok($('#msum-range-note').textContent.includes(`Last ${range} months`), 'in & out: the note names the range');
      setTrendRange(3); await wait(10);
      ok(/Last 3 months/.test($('#msum-range-note').textContent), 'in & out: changing the range updates the note');
      setTrendRange(range); await wait(10);

      const ioPanel = $$('#view-analytics .panel').find(pn => /Monthly In/.test(($('.panel-title', pn) || {}).textContent || ''));
      const ioBtn = re => $$('.panel-header button', ioPanel).find(b => re.test(b.textContent));
      ok(ioBtn(/Excel/) && ioBtn(/CSV/), 'in & out: offers Excel and CSV downloads');
      const keys = summaryMonthKeys(), from = keys[keys.length - 1], to = keys[0];
      const iCsv = capture(() => ioBtn(/CSV/).click());
      ok(iCsv && iCsv.name === `pfmt_money_in_out_${from}_to_${to}.csv`, 'in & out csv: file named for the range', iCsv && iCsv.name);
      const ic = await csvRows(iCsv);
      ok(ic.bom && ic.rows[1][0] === 'Money in and out', 'in & out csv: titled "Money in and out"');
      const il = ledgerCheck(ic.rows);
      ok(il.good && il.closings === 4 && il.forwards >= 2 && il.totals >= 6, 'in & out csv: ledgers carry balances month to month like a bank statement', JSON.stringify(il));
      const hdr = ic.rows.findIndex(r => r[0] === 'SGD by month');
      const sgdMonths = Object.keys(io.byCur.SGD).sort();
      const monthRows = ic.rows.slice(hdr + 2, hdr + 2 + sgdMonths.length);
      ok(hdr > 0 && monthRows.every((r, i) => { const m = io.byCur.SGD[sgdMonths[i]];
        return near(+r[1], m.inc) && near(+r[2], m.exp) && near(+r[7], m.inc - m.exp + m.xIn - m.xOut + m.back); }),
        'in & out csv: every month matches the table on screen');
      const totalRow = ic.rows[hdr + 2 + sgdMonths.length];
      ok(totalRow && totalRow[0] === 'Total' && near(+totalRow[7], sgdMonths.reduce((t, k2) => { const m = io.byCur.SGD[k2]; return t + m.inc - m.exp + m.xIn - m.xOut + m.back; }, 0)),
        'in & out csv: the total row adds the months up');
      ok(ic.rows.some(r => r[0] === M0 + '-01' && r[1] === 'Kopi and toast'), 'in & out csv: this month\'s transactions are in it');
      ok(ic.rows.some(r => r[0] === M2 + '-14' && r[2] === 'Rental'), 'in & out csv: so are earlier months\'');
      const iX = capture(() => ioBtn(/Excel/).click());
      ok(iX && iX.name === `pfmt_money_in_out_${from}_to_${to}.xlsx` && await isZip(iX.blob), 'in & out excel: an .xlsx named for the range');

      // ── Broken pairs: shown, flagged and fixable ────────────────────────
      // The bug report: a pair with no outgoing leg vanished from the month
      // list while search still found it. Three broken shapes go in at once.
      const leg = o => Object.assign({ category: 'Transfer', currency: 'SGD', created: M0 + '-03 10:00:00' }, o);
      state.transactions.push(
        leg({ id: 'ghost-1', date: M0 + '-03', type: 'income', amount: 3000.16, currency: 'MYR', account: 'Maybank', description: 'Monthly Investment MY', transferGroup: 'tg_ghost', transferPeer: 'Maybank' }),
        leg({ id: 'ghost-2', date: M0 + '-03', type: 'asset', amount: 3000.16, currency: 'MYR', account: 'Maybank', description: 'Monthly Investment MY', transferGroup: 'tg_ghost' }),
        leg({ id: 'lone-1', date: M0 + '-04', type: 'income', amount: 80, account: 'OCBC Savings', description: 'Half a transfer', transferGroup: 'tg_lone' }),
        leg({ id: 'same-1', date: M0 + '-05', type: 'expense', amount: 40, account: 'DBS Checking', description: 'Self move', transferGroup: 'tg_same' }),
        leg({ id: 'same-2', date: M0 + '-05', type: 'income', amount: 40, account: 'DBS Checking', description: 'Self move', transferGroup: 'tg_same' }));
      nav('transactions'); await wait(20);
      state.filterMonth = M0;
      ['filter-period', 'filter-cat', 'filter-cur', 'filter-acc', 'search-input'].forEach(id => { const el = $('#' + id); if (el) el.value = ''; });
      $('#filter-type').value = 'transfer';
      renderTransactions();
      const monthList = $('#all-txns').textContent;
      ok(['Monthly Investment MY', 'Half a transfer', 'Self move'].every(d => monthList.includes(d)), 'data check: broken pairs show in the month list instead of vanishing');
      ok($$('#all-txns .pair-warn').length === 5, 'data check: every row of a broken pair is flagged', $$('#all-txns .pair-warn').length);
      ok(/3 transfers need attention/.test($('#data-banner').textContent), 'data check: the banner counts them', $('#data-banner').textContent.trim());
      $('#search-input').value = 'Monthly Investment'; renderTransactions();
      ok($$('#all-txns .txn-row').filter(r => /Monthly Investment MY/.test(r.textContent)).length === 2, 'data check: search shows the same two rows as the list');
      $('#search-input').value = ''; $('#filter-type').value = ''; renderTransactions();
      openStatement(M0);
      ok(/don't form a proper pair/.test($('#stmt-paper').textContent), 'data check: the statement warns while a pair is broken');
      openStatement(M2);
      ok(!/don't form a proper pair/.test($('#stmt-paper').textContent), 'data check: an earlier month\'s statement, which the broken pair can\'t touch, doesn\'t warn');
      closeStatement();
      $('#data-banner button').click(); await wait(10);
      ok($('#datacheck-modal').classList.contains('open') && $$('#datacheck-list .dc-item').length === 3, 'data check: Review lists all three');
      const dcItem = re => $$('#datacheck-list .dc-item').find(i => re.test(i.textContent));
      ok(dcItem(/Self move/) && !/Make separate/.test(dcItem(/Self move/).textContent) && /Edit/.test(dcItem(/Self move/).textContent),
         'data check: a same-account pair offers Edit, not Make separate');
      $$('button', dcItem(/Half a transfer/)).find(b => /Make separate/.test(b.textContent)).click(); await wait(10);
      const loneRow = state.transactions.find(t => t.id === 'lone-1');
      ok(loneRow && !loneRow.transferGroup && pairProblems().length === 2, 'data check: Make separate unlinks the row');
      $$('button', dcItem(/Monthly Investment MY/)).find(b => /Delete/.test(b.textContent)).click(); await wait(10);
      ok(!state.transactions.some(t => t.transferGroup === 'tg_ghost') && pairProblems().length === 1, 'data check: Delete removes both rows of the ghost');
      $$('button', dcItem(/Self move/)).find(b => /Delete/.test(b.textContent)).click(); await wait(10);
      ok(/Nothing to check\. Transfers pair up/.test($('#datacheck-list').textContent), 'data check: an empty review says there is nothing to check (transfers pair up)', $('#datacheck-list').textContent);
      closeDataCheck();
      state.transactions = state.transactions.filter(t => t.id !== 'lone-1');
      state.filterMonth = M1; renderAll();
      ok(!$('#data-banner').textContent.trim(), 'data check: the banner goes once everything is fixed');

      // Edit repairs each shape it is offered for: open it, say where the
      // money went, save, and it is a proper pair.
      const fixes = [
        ['both leaving', 'tg_fix1', [['expense', 'DBS Checking'], ['expense', 'OCBC Savings']], () => {}],
        ['both arriving', 'tg_fix2', [['income', 'DBS Checking'], ['income', 'OCBC Savings']], () => {}],
        ['same account', 'tg_fix3', [['expense', 'DBS Checking'], ['income', 'DBS Checking']], () => { populateToAccounts('OCBC Savings'); updateTransferUI(); }],
        ['a purchase with its funding marked arriving', 'ag_fix4', [['income', 'OCBC Savings'], ['asset', 'DBS Checking']], () => {}],
      ];
      for (const [shape, g, legsOf, adjust] of fixes) {
        legsOf.forEach(([type, account], i) => state.transactions.push(leg({ id: `${g}-${i}`, date: M1 + '-09', type, amount: 75, account, description: 'Fix me ' + shape,
          category: type === 'asset' ? 'Investment' : 'Transfer', transferGroup: g })));
        const before = { dbs: effectiveBal(state.accounts.find(a => a.name === 'DBS Checking')), ocbc: effectiveBal(state.accounts.find(a => a.name === 'OCBC Savings')) };
        ok(pairProblems().some(p => p.group === g), `data check edit (${shape}): starts broken`);
        dataCheckEdit(g); adjust();
        await saveTransaction(); await wait(10);
        const legs = state.transactions.filter(t => t.transferGroup === g);
        const types = legs.map(l => `${l.type} ${l.account}`).sort().join(', ');
        ok(!pairProblems().some(p => p.group === g) && legs.length === 2, `data check edit (${shape}): saving makes it a proper pair`, types);
        const want = g === 'ag_fix4' ? 'asset DBS Checking, expense OCBC Savings' : 'expense DBS Checking, income OCBC Savings';
        ok(types === want, `data check edit (${shape}): the money goes the way the form said`, types);
        const after = { dbs: effectiveBal(state.accounts.find(a => a.name === 'DBS Checking')), ocbc: effectiveBal(state.accounts.find(a => a.name === 'OCBC Savings')) };
        const moved = [after.dbs - before.dbs, after.ocbc - before.ocbc];
        const expectMoved = { tg_fix1: [0, 150], tg_fix2: [-150, 0], tg_fix3: [-75, 75], ag_fix4: [0, -150] }[g];
        ok(near(moved[0], expectMoved[0]) && near(moved[1], expectMoved[1]), `data check edit (${shape}): balances move by exactly the repair`, moved.join(', '));
        state.transactions = state.transactions.filter(t => t.transferGroup !== g);
      }
      renderAll();

      // The search count is the number of lines it shows: a transfer is one.
      nav('transactions'); state.filterMonth = M1;
      ['filter-period', 'filter-type', 'filter-cat', 'filter-cur', 'filter-acc'].forEach(id => { const el = $('#' + id); if (el) el.value = ''; });
      for (const q of ['SGD to', 'To OCBC', 'a', 'Movie']) {
        $('#search-input').value = q; renderTransactions();
        const said = +(($('.search-summary strong') || {}).textContent || '').replace(/\D/g, '');
        ok(said === $$('#all-txns .txn-row').length && said > 0, `search "${q}": the count is the number of lines shown`, `${said} said, ${$$('#all-txns .txn-row').length} shown`);
      }
      $('#search-input').value = ''; renderTransactions();

      // ── A pair can only be edited as that pair ──────────────────────────
      const tOut = state.transactions.find(t => t.transferGroup === 'tg_1' && t.type === 'expense');
      openTxnModal(tOut.id);
      ok(!$('#tab-transfer').disabled && ['expense', 'income', 'asset', 'payback'].every(k => $('#tab-' + k).disabled),
         'edit: a transfer can only be edited as a transfer');
      setType('expense', $('#tab-expense'));   // as if the lock were bypassed
      await saveTransaction();
      ok(state.transactions.filter(t => t.transferGroup === 'tg_1').length === 2 && tOut.type === 'expense',
         'edit: saving one side of a pair as another type is refused');
      closeTxnModal();
      state.transactions.push(leg({ id: 'ap-1', date: M1 + '-06', type: 'expense', amount: 500, account: 'DBS Checking', description: 'Buy shares', transferGroup: 'ag_lock', transferPeer: 'OCBC Savings' }),
                              leg({ id: 'ap-2', date: M1 + '-06', type: 'asset', amount: 500, account: 'OCBC Savings', description: 'Buy shares', transferGroup: 'ag_lock', transferPeer: 'DBS Checking' }));
      openTxnModal('ap-1');
      ok(!$('#tab-asset').disabled && ['expense', 'income', 'transfer', 'payback'].every(k => $('#tab-' + k).disabled), 'edit: an asset purchase can only be edited as one');
      closeTxnModal();
      const plain = state.transactions.find(t => !t.transferGroup && t.type === 'expense');
      openTxnModal(plain.id);
      ok(['expense', 'income', 'transfer', 'asset', 'payback'].every(k => !$('#tab-' + k).disabled), 'edit: an ordinary row can switch type freely');
      closeTxnModal();
      state.transactions = state.transactions.filter(t => t.transferGroup !== 'ag_lock');

      // ── Descriptions used before ────────────────────────────────────────
      {
        const d = $('#txn-desc'), list = $('#txn-desc-list');
        const enter = () => { d.focus(); d.dispatchEvent(new Event('focus')); };
        const type = s => { d.value = s; d.dispatchEvent(new Event('input', { bubbles: true })); };
        const key = k => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); d.dispatchEvent(e); return e; };
        const open = () => !list.hidden && getComputedStyle(list).display !== 'none';
        const rows = () => $$('.desc-opt', list);
        const names = () => rows().map(r => $('.desc-t', r).textContent);
        const tap = text => { const r = rows().find(x => $('.desc-t', x).textContent === text); const md = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
                              r.dispatchEvent(md); r.click(); return md.defaultPrevented; };
        state.transactions.push(leg({ id: 'ds-x', date: M1 + '-03', type: 'expense', amount: 7, category: 'Other', description: '<img src=x onerror="window.__dsx=1">Kaya & co' }));

        openTxnModal(); setType('expense', $('#tab-expense'));
        setSelectVal('txn-account', 'OCBC Savings'); onTxnAccountChange(); setSelectVal('txn-cat', 'Health');
        enter();
        ok(open() && rows().length === 5 && d.getAttribute('aria-expanded') === 'true', 'suggest: entering an empty Description offers five used before', names().join(' | '));
        ok(!names().some(n => /salary|Interest|To OCBC|SGD to/.test(n)), 'suggest: ...only spending, no income or transfers', names().join(' | '));
        type('gr');
        ok(names().join() === 'Groceries and meals,MRT and Grab', 'suggest: "gr" offers what starts with it, then what has a word starting with it', names().join(' | '));
        ok(rows()[0].querySelector('.desc-t').innerHTML === '<b>Gr</b>oceries and meals' && rows()[1].querySelector('.desc-t').innerHTML === 'MRT and <b>Gr</b>ab', 'suggest: what was typed is in bold', rows().map(r => r.querySelector('.desc-t').innerHTML).join(' | '));
        ok($('.desc-m', rows()[1]).textContent === 'Transport · S$168.53', 'suggest: each shows its category and the last amount (plain text, D-20)', $('.desc-m', rows()[1]).textContent);
        ok(tap('MRT and Grab'), 'suggest: pressing on one keeps the focus in the box, so the list stays until the tap lands');
        ok(d.value === 'MRT and Grab' && $('#txn-cat').value === 'Transport', 'suggest: tapping one fills the description and its category', `${d.value} / ${$('#txn-cat').value}`);
        ok($('#txn-account').value === 'OCBC Savings' && $('#txn-currency').value === 'SGD', 'suggest: ...and leaves the account you chose alone', $('#txn-account').value);
        ok(!open() && d.getAttribute('aria-expanded') === 'false', 'suggest: the list closes after a pick');
        enter();
        ok(!open(), 'suggest: going back into a box that holds a description used before shows nothing until you type');
        type('kopo');
        ok(names().join() === 'Kopi and toast', 'suggest: one typo still finds it', names().join(' | '));
        type('mo');
        ok(key('ArrowDown').defaultPrevented && rows()[0].classList.contains('active') && d.getAttribute('aria-activedescendant') === rows()[0].id && rows()[0].getAttribute('aria-selected') === 'true',
           'suggest: the down arrow highlights the first, for screen readers too');
        key('ArrowUp'); key('ArrowDown');
        ok(rows()[0].classList.contains('active'), 'suggest: up from the first wraps to the last, down comes back');
        ok(key('Enter').defaultPrevented && d.value === 'Movie' && $('#txn-cat').value === 'Entertainment' && document.activeElement === d, 'suggest: Enter picks the highlighted one and stays in the box', `${d.value} / ${$('#txn-cat').value}`);
        type('kaya');
        ok(names().join() === '<img src=x onerror="window.__dsx=1">Kaya & co' && !$('img', list) && !window.__dsx, 'suggest: a description is shown as text, never run as markup', list.innerHTML);
        type('k');
        key('Escape');
        ok(!open() && $('#txn-modal').classList.contains('open'), 'suggest: Escape closes the list but not the form');
        key('Escape');
        ok(!$('#txn-modal').classList.contains('open'), 'suggest: a second Escape closes the form as before');
        openTxnModal(); type('k');
        d.dispatchEvent(new Event('blur'));
        ok(!open(), 'suggest: leaving the box closes the list');
        type('k'); closeTxnModal(); openTxnModal();
        ok(!open(), 'suggest: closing the form closes the list, and it does not come back on reopening');
        closeTxnModal();

        // Spelled unlike the suggestion it belongs to, so only the editing rule keeps the list shut.
        state.transactions.push(leg({ id: 'ds-y', date: M2 + '-02', type: 'expense', amount: 900, category: 'Rental', account: 'DBS Checking', description: 'room  rent' }));
        openTxnModal('ds-y'); enter();
        ok(!open(), 'suggest: opening a row to edit it offers nothing on entering the box');
        type('ro');
        ok(names()[0] === 'Room rent', 'suggest: ...but typing still does', names().join(' | '));
        closeTxnModal();

        openTxnModal(); setType('income', $('#tab-income')); type('s');
        ok(names().slice(0, 2).join() === 'September salary,August salary' && !names().some(n => /Room|Movie/.test(n)), 'suggest: income offers income, the latest first', names().join(' | '));
        closeTxnModal();

        openTxnModal(); setType('transfer', $('#tab-transfer'));
        setSelectVal('txn-account', 'OCBC Savings'); onTxnAccountChange();
        type('sgd');
        ok(names().join() === 'SGD to MYR,SGD to USD', 'suggest: a transfer offers transfers', names().join(' | '));
        ok($('.desc-m', rows()[1]).textContent === 'DBS Checking → Wise USD · S$135.00', 'suggest: ...showing where from and to', $('.desc-m', rows()[1]).textContent);
        tap('SGD to USD');
        ok($('#txn-account').value === 'DBS Checking' && $('#txn-to-account').value === 'Wise USD', 'suggest: picking a transfer fills both accounts', `${$('#txn-account').value} → ${$('#txn-to-account').value}`);
        ok($('#txn-currency').value === 'SGD' && $('#txn-recv-group').style.display === 'block', 'suggest: ...and the form follows: SGD sent, the USD received box shows');
        const preIn = id => $('#' + id).closest('.amount-input-wrap').querySelector('.amount-prefix').textContent;
        ok(preIn('txn-amount') === 'S$' && preIn('txn-amount-recv') === '$', 'suggest: ...with S$ on what was sent and $ on what arrived', `${preIn('txn-amount')} / ${preIn('txn-amount-recv')}`);
        closeTxnModal();
        state.transactions = state.transactions.filter(t => t.id !== 'ds-x' && t.id !== 'ds-y');
      }

      // ── What a pair sends to the server ─────────────────────────────────
      state.userId = 'test-user'; window.__sb.calls.length = 0;
      await saveTransferPair({ amt: 50, recvAmt: 50, desc: 'Peer test', cat: 'Transfer', from: 'DBS Checking', to: 'OCBC Savings',
                               fromCur: 'SGD', toCur: 'SGD', date: M0 + '-05', notes: '' });
      // A pair is queued at once and sent in the background, as a single row
      // always was (B-02: the form no longer waits for the network).
      await flushOutbox();
      const sent =window.__sb.calls.filter(c => c.op === 'upsert').flatMap(c => Array.isArray(c.row) ? c.row : [c.row]).filter(r => r && r.description === 'Peer test');
      ok(sent.length === 2 && sent.find(r => r.type === 'expense').transfer_peer === 'OCBC Savings'
         && sent.find(r => r.type === 'income').transfer_peer === 'DBS Checking', 'sync: a new transfer sends each side\'s other account');
      const u1 = crypto.randomUUID(), u2 = crypto.randomUUID();
      state.transactions.push(leg({ id: u1, date: M1 + '-07', type: 'expense', amount: 9, account: 'DBS Checking', description: 'Old pair', transferGroup: 'tg_old', transferPeer: '' }),
                              leg({ id: u2, date: M1 + '-07', type: 'income', amount: 9, account: 'OCBC Savings', description: 'Old pair', transferGroup: 'tg_old', transferPeer: '' }));
      window.__sb.calls.length = 0;
      ok(fillTransferPeers() >= 2, 'sync: pairs saved without their other account are repaired');
      await flushOutbox();
      const peerFix = window.__sb.calls.filter(c => c.op === 'update' && c.patch && 'transfer_peer' in c.patch);
      ok(peerFix.length >= 2 && peerFix.some(c => c.patch.transfer_peer === 'OCBC Savings'), 'sync: ...and the server is told', JSON.stringify(peerFix.map(c => c.patch)));
      state.userId = null;
      state.transactions = state.transactions.filter(t => t.description !== 'Peer test' && t.transferGroup !== 'tg_old');
      renderAll();

      // ── Never lose a change: the outbox ─────────────────────────────────
      // A reload here is the real load path (snLoadAll) against a fake server
      // holding window.__sb.tables, so "refresh the page" is tested as it runs.
      const keep = { transactions: state.transactions.slice(), accounts: state.accounts.slice(), budgets: state.budgets.slice(),
                     goals: state.goals.slice(), bills: (state.bills || []).slice(), reviewMonth: state.reviewMonth, filterMonth: state.filterMonth };
      fillTransferPeers();   // signed out, so local only: the fake server then holds complete pairs
      const asServer = t => ({ id: String(t.id), user_id: 'test-user', type: t.type, amount: t.amount, description: t.description,
        category: t.category, account: t.account, date: t.date, notes: t.notes || '', currency: t.currency,
        transfer_group: t.transferGroup || null, transfer_peer: t.transferPeer || null, created_at: '2026-01-01T00:00:00Z' });
      const server = window.__sb.tables = { transactions: state.transactions.map(asServer), accounts: [], budgets: [], goals: [], bills: [], preferences: [], backups: [] };
      const reload = async () => { await snLoadAll(); renderAll(); };
      const addViaForm = async (desc, amount) => {
        openTxnModal(); setType('expense', $('#tab-expense'));
        $('#txn-amount').value = String(amount); $('#txn-desc').value = desc; $('#txn-date').value = M1 + '-20';
        setSelectVal('txn-account', 'DBS Checking'); $('#txn-currency').value = 'SGD'; setSelectVal('txn-cat', 'Food & Drink');
        await saveTransaction(); await wait(20);
        return state.transactions.find(t => t.description === desc);
      };
      state.userId = 'test-user'; state.outbox = []; state.outboxRejected = [];
      state.accounts = keep.accounts;

      window.__sb.failWrites = true;
      const offline = await addViaForm('Offline lunch', 12.34);
      ok(offline && outbox().length === 1 && outbox()[0].kind === 'upsert', 'outbox: a change made offline is kept and queued', JSON.stringify(outbox().map(o => o.kind)));
      ok(!$('#sync-badge').hidden && getComputedStyle($('#sync-badge')).display !== 'none' && /1 not synced/.test($('#sync-badge').textContent), 'outbox: the badge shows, saying one change is waiting', $('#sync-badge').textContent);
      nav('transactions'); state.filterMonth = M1;
      ['filter-period', 'filter-type', 'filter-cat', 'filter-cur', 'filter-acc', 'search-input'].forEach(id => { const el = $('#' + id); if (el) el.value = ''; });
      renderTransactions();
      ok($$('#all-txns .txn-row').some(r => /Offline lunch/.test(r.textContent) && /Not synced/.test(r.textContent)), 'outbox: the row itself is marked not synced');
      state.accounts = []; await reload(); state.accounts = keep.accounts;
      ok(state.transactions.some(t => t.id === offline.id), 'outbox: it survives a reload that replaces everything with the server copy');
      ok(state.transactions.length === server.transactions.length + 1, 'outbox: ...and every other row comes from the server', `${state.transactions.length} vs ${server.transactions.length + 1}`);
      window.__sb.failWrites = false; window.__sb.calls.length = 0;
      await flushOutbox();
      const ups = window.__sb.calls.filter(c => c.op === 'upsert' && c.row && c.row.id === offline.id);
      ok(ups.length === 1 && outbox().length === 0, 'outbox: back online, it is sent exactly once', ups.length);
      ok($('#sync-badge').hidden && getComputedStyle($('#sync-badge')).display === 'none', 'outbox: the badge clears, and is really gone from the screen');
      server.transactions.push(asServer(offline));

      window.__sb.failWrites = true;
      openTxnModal(offline.id); $('#txn-amount').value = '15'; await saveTransaction(); await wait(20);
      ok(outbox().length === 1 && outbox()[0].kind === 'update', 'outbox: an edit made offline is queued');
      window.__sb.failWrites = false; window.__sb.calls.length = 0;
      window.dispatchEvent(new Event('online')); await wait(50); await flushOutbox();
      ok(window.__sb.calls.some(c => c.op === 'update' && c.patch && c.patch.amount === 15) && outbox().length === 0, 'outbox: coming back online sends what was waiting');

      deleteTransaction(offline.id); await wait(10); $('#confirm-ok-btn').click(); await wait(20);
      ok(!state.transactions.some(t => t.id === offline.id) && outbox().some(o => o.kind === 'delete' && o.rowId === offline.id && o.notBefore > Date.now()),
         'delete: queued at once, to be sent when the undo window ends');
      state.accounts = []; await reload(); state.accounts = keep.accounts;
      ok(!state.transactions.some(t => t.id === offline.id), 'delete: refreshing inside the undo window doesn\'t bring the row back');
      outbox().forEach(o => { o.notBefore = 0; }); window.__sb.calls.length = 0;
      await flushOutbox();
      ok(window.__sb.calls.filter(c => c.op === 'delete').length === 1 && outbox().length === 0, 'delete: then it reaches the server, once');
      server.transactions = server.transactions.filter(t => t.id !== offline.id); window.__sb.tables = server;

      const undoMe = await addViaForm('Undo me', 7);
      server.transactions.push(asServer(undoMe));
      deleteTransaction(undoMe.id); await wait(10); $('#confirm-ok-btn').click(); await wait(20);
      _runPendingUndo(); window.__sb.calls.length = 0; await flushOutbox();
      ok(state.transactions.some(t => t.id === undoMe.id) && !outbox().some(o => o.kind === 'delete') && !window.__sb.calls.some(c => c.op === 'delete'),
         'undo: brings the row back and cancels the queued delete');

      window.__sb.failWith = { code: '23514', message: 'new row violates check constraint "transactions_currency_check"' };
      await addViaForm('Refused row', 9); await flushOutbox();
      ok(rejectedWrites().length === 1 && $('#sync-badge').classList.contains('bad') && /not saved/.test($('#sync-badge').textContent),
         'refused: a change the server refuses is kept and flagged', $('#sync-badge').textContent);
      $('#sync-badge').click(); await wait(10);
      ok($('#syncprob-modal').classList.contains('open') && /currency_check/.test($('#syncprob-list').textContent), 'refused: the dialog gives the server\'s reason');
      window.__sb.failWith = null;
      $$('#syncprob-list button').find(b => /Try again/.test(b.textContent)).click(); await wait(30); await flushOutbox();
      ok(rejectedWrites().length === 0 && outbox().length === 0, 'refused: Try again sends it once the problem is fixed');
      closeSyncProblems();
      window.__sb.failWith = { code: '23514', message: 'refused again' };
      await addViaForm('Discard me', 3); await flushOutbox();
      $('#sync-badge').click(); await wait(10);
      $$('#syncprob-list button').find(b => /Discard/.test(b.textContent)).click(); await wait(50);
      ok(!state.transactions.some(t => t.description === 'Discard me') && rejectedWrites().length === 0 && $('#sync-badge').hidden,
         'refused: Discard goes back to the server copy');

      window.__sb.failWith = null; window.__sb.failWrites = false; window.__sb.tables = {};
      state.userId = null; state.outbox = []; state.outboxRejected = [];
      Object.assign(state, keep);
      renderAll();

      // ── USDT and crypto accounts ────────────────────────────────────────
      ok(['txn-currency', 'budget-currency', 'bill-currency', 'goal-currency', 'acc-currency', 'sp-currency', 'currency-select']
           .every(id => $('#' + id) && [...$('#' + id).options].some(o => (o.value || o.textContent) === 'USDT')), 'usdt: every currency picker offers USDT');
      ok(fmtWithCur(1234.5, 'USDT') === 'USDT 1,234.50' && fmtSigned(-3, 'USDT') === '-USDT 3.00', 'usdt: amounts read "USDT 1,234.50"', fmtWithCur(1234.5, 'USDT'));
      ok(fmtWithCur(5, 'XYZ') === 'XYZ 5.00', 'usdt: any other code gets a space before the amount too');
      openAccountModal();
      $('#acc-name').value = 'OKX Wallet'; $('#acc-balance').value = '0'; $('#acc-currency').value = 'USDT';
      await saveAccount();
      const okx = state.accounts.find(a => a.name === 'OKX Wallet');
      ok(okx && okx.currency === 'USDT', 'usdt: a USDT account can be created');
      // A Crypto account type: a new one defaults to USDT and gets a coin icon.
      openAccountModal();
      ok([...$('#acc-type').options].some(o => o.textContent === 'Crypto'), 'crypto: the account type picker offers Crypto');
      $('#acc-type').value = 'Crypto'; $('#acc-type').dispatchEvent(new Event('change'));
      ok($('#acc-currency').value === 'USDT' && /Binance/.test($('#acc-institution').placeholder), 'crypto: picking Crypto for a new account sets USDT', $('#acc-currency').value);
      $('#acc-name').value = 'Binance Spot'; $('#acc-balance').value = '250'; $('#acc-institution').value = 'Binance';
      await saveAccount();
      const bnb = state.accounts.find(a => a.name === 'Binance Spot');
      ok(bnb && bnb.type === 'Crypto' && bnb.currency === 'USDT' && bnb.icon === '🪙', 'crypto: saved as a USDT Crypto account with a coin icon', bnb && [bnb.type, bnb.currency, bnb.icon].join());
      openTxnModal();
      ok([...$('#txn-account').options].some(o => o.textContent.trim() === 'Binance Spot'), 'crypto: it shows in the account picker, by name (an option can\'t hold an icon, D-20)');
      closeTxnModal();
      openAccountModal(state.accounts.find(a => a.name === 'DBS Checking').id);
      $('#acc-type').value = 'Crypto'; $('#acc-type').dispatchEvent(new Event('change'));
      ok($('#acc-currency').value === 'SGD', 'crypto: switching an existing account to Crypto leaves its currency alone', $('#acc-currency').value);
      $('#account-modal').classList.remove('open');
      state.accounts = state.accounts.filter(a => a.name !== 'Binance Spot');
      if (bnb) state.outbox = (state.outbox || []).filter(o => o.rowId !== String(bnb.id));
      openTxnModal(); setType('transfer', $('#tab-transfer'));
      setSelectVal('txn-account', 'DBS Checking'); $('#txn-currency').value = 'SGD';
      // Dated today: Monthly In & Out counts the month in progress up to today (v2.8, ruling 1),
      // so a buy dated the 6th had no USDT row yet on the 1st to the 5th of a month.
      $('#txn-amount').value = '135'; $('#txn-desc').value = 'Buy USDT'; $('#txn-date').value = localDateStr();
      populateToAccounts('OKX Wallet'); updateTransferUI(); $('#txn-amount-recv').value = '100';
      await saveTransaction(); await wait(20);
      const buy = state.transactions.filter(t => t.description === 'Buy USDT');
      const bOut = buy.find(t => t.type === 'expense'), bIn = buy.find(t => t.type === 'income');
      ok(buy.length === 2 && bOut.currency === 'SGD' && bOut.amount === 135 && bIn.currency === 'USDT' && bIn.amount === 100,
         'usdt: buying USDT with SGD is saved as a cross-currency transfer', JSON.stringify(buy.map(t => [t.type, t.amount, t.currency])));
      ok(near(effectiveBal(okx), 100), 'usdt: the wallet holds 100 USDT', effectiveBal(okx));
      openStatement(M0);
      ok(/Tether \(USDT\)/.test($('#stmt-paper').textContent) && /OKX Wallet/.test($('#stmt-paper').textContent), 'usdt: the statement has a USDT section with the wallet');
      closeStatement();
      nav('analytics'); await wait(10);
      ok($$('#monthly-summary .msum-code').some(c => c.textContent === 'USDT'), 'usdt: Monthly In & Out shows USDT on its own');

      // Switching an existing account (say BingX, kept in USD) to USDT.
      const accId = crypto.randomUUID(), uA = crypto.randomUUID(), uB = crypto.randomUUID();
      state.accounts.push({ id: accId, name: 'BingX Old', type: 'Savings', institution: 'BingX', balance: 0, currency: 'USD', icon: '💳' });
      state.transactions.push(leg({ id: uA, date: M1 + '-10', type: 'income', amount: 300, currency: 'USD', account: 'BingX Old', description: 'Deposit', category: 'Investment' }),
                              leg({ id: uB, date: M1 + '-12', type: 'expense', amount: 95.92, currency: 'USD', account: 'BingX Old', description: 'Fee', category: 'Other' }));
      const bxBefore = effectiveBal(state.accounts.find(a => a.id === accId));
      state.userId = 'test-user'; state.outbox = []; window.__sb.calls.length = 0;
      openAccountModal(accId); $('#acc-currency').value = 'USDT';
      let saving = saveAccount(); await wait(10);
      ok($('#confirm-modal').classList.contains('open') && /2 transactions/.test($('#confirm-msg').textContent), 'account: switching to USDT asks to relabel its transactions');
      confirmResolve(false); await saving;
      ok(state.accounts.find(a => a.id === accId).currency === 'USD', 'account: saying no leaves the account as it was');
      openAccountModal(accId); $('#acc-currency').value = 'USDT';
      saving = saveAccount(); await wait(10);
      $('#confirm-ok-btn').click(); await saving; await flushOutbox();
      const bx = state.accounts.find(a => a.id === accId);
      ok(bx.currency === 'USDT' && state.transactions.filter(t => t.account === 'BingX Old').every(t => t.currency === 'USDT'), 'account: its transactions move to USDT with it');
      ok(near(effectiveBal(bx), bxBefore), 'account: the balance carries over unchanged', `${effectiveBal(bx)} vs ${bxBefore}`);
      ok(window.__sb.calls.filter(c => c.op === 'update' && c.patch && c.patch.currency === 'USDT').length >= 2, 'account: ...and the server is told about every row');
      openAccountModal(accId); $('#acc-name').value = 'BingX Main'; window.__sb.calls.length = 0;
      await saveAccount(); await flushOutbox();
      ok(state.transactions.filter(t => t.account === 'BingX Main').length === 2 && near(effectiveBal(state.accounts.find(a => a.id === accId)), bxBefore),
         'account: renaming keeps its history and balance');
      ok(window.__sb.calls.filter(c => c.op === 'update' && c.patch && c.patch.account === 'BingX Main').length === 2,
         'account: ...on the server too (a rename used to change this device only)');
      state.userId = null; state.outbox = [];
      state.accounts = state.accounts.filter(a => a.id !== accId && a.name !== 'OKX Wallet');
      state.transactions = state.transactions.filter(t => t.account !== 'BingX Main' && t.description !== 'Buy USDT');
      renderAll();

      // ── Net worth over time (Accounts) ──────────────────────────────────
      state.balancesMasked = true; nav('accounts'); await wait(20);
      const nwCurs = $$('#networth-body .nw-cur .review-code').map(c => c.textContent);
      ok(nwCurs.join() === 'SGD,MYR,USD', 'net worth: one chart per currency, home currency first', nwCurs.join());
      ok($$('#networth-body .nw-total').every(b => b.textContent === '••••••') && !$$('#networth-body .nw-axis').some(t => /\d{3}/.test(t.textContent) && /\$|RM/.test(t.textContent)),
         'net worth: hidden balances stay hidden — no totals and no axis amounts');
      state.balancesMasked = false; renderAll(); await wait(20);
      const later = (a, cur) => state.transactions.filter(t => t.account === a.name && (t.currency || state.currency) === cur && t.date > stmtMonthEnd(M0)).reduce((s2, t) => s2 + txnBalanceEffect(t), 0);
      ['SGD', 'MYR', 'USD'].forEach(cur => {
        const want = state.accounts.filter(a => a.currency === cur).reduce((s2, a) => s2 + effectiveBal(a) - later(a, cur), 0);
        const sec = $$('#networth-body .nw-cur').find(x => $('.review-code', x).textContent === cur);
        ok(sec && $('.nw-total', sec).textContent === fmtSigned(Math.round(want * 100) / 100, cur), `net worth ${cur}: the headline is today's balances added up`, sec && $('.nw-total', sec).textContent + ' vs ' + fmtSigned(want, cur));
      });
      const sgdChart = $('#networth-body .nw-chart[data-cur="SGD"]');
      const monthLabels = $$('text.nw-axis[text-anchor="middle"]', sgdChart).map(t => t.textContent);
      const thisMonth = new Date(+M0.slice(0, 4), +M0.slice(5, 7) - 1, 1).toLocaleDateString('en-SG', { month: 'short' });
      ok(sgdChart && $('.nw-line', sgdChart).getAttribute('d').split('L').length === 12 && monthLabels.length >= 6 && monthLabels[monthLabels.length - 1] === thisMonth,
         'net worth: twelve month ends on the line, months labelled (every other one when narrow), this month always', monthLabels.join());
      const labelBoxes = $$('text.nw-axis[text-anchor="middle"]', sgdChart).map(t => t.getBoundingClientRect());
      ok(labelBoxes.every((r, i) => i === 0 || r.left >= labelBoxes[i - 1].right), 'net worth: month labels never overlap');
      const svgBox = $('svg', sgdChart).getBoundingClientRect();
      $('svg', sgdChart).dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: svgBox.right - 14, clientY: svgBox.top + 40 }));
      const tipText = $('.nw-tip', sgdChart).textContent;
      ok(!$('.nw-tip', sgdChart).hidden && tipText.includes(getMonthLabel(M0)) && /DBS Checking/.test(tipText), 'net worth: pointing at the chart shows that month with each account', tipText.slice(0, 120));
      sgdChart.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      ok($('.nw-tip', sgdChart).textContent.includes(getMonthLabel(M1)), 'net worth: the arrow keys step through the months');
      $('svg', sgdChart).dispatchEvent(new PointerEvent('pointerleave'));
      ok($('.nw-tip', sgdChart).hidden, 'net worth: the tooltip goes when the pointer leaves');
      ok($$('#networth-body .nw-cur')[0].querySelectorAll('.nw-table tbody tr').length === 12, 'net worth: the same numbers are there as a table');
      ok(sgdChart.getBoundingClientRect().right <= innerWidth + 1 && $('.nw-tip', sgdChart).offsetLeft >= 0, 'net worth: the chart and its tooltip stay on screen');

      // ── My Accounts summary: one aligned table across currencies ────────
      state.balancesMasked = false;
      state.accounts.push({ id: 'cc-myr', name: 'Maybank Card', type: 'Credit Card', institution: 'Maybank', balance: -350, currency: 'MYR', icon: '💳' });
      renderAccounts(); await wait(10);
      const sumRows = $$('#accounts-list .acc-sum-row:not(.acc-sum-hd)');
      const curs = sumRows.map(r => $('.acc-sum-cur', r).textContent);
      ok(curs[0] === state.currency && curs.slice(1).join() === curs.slice(1).sort().join(), 'accounts summary: home currency first, then the rest A to Z', curs.join());
      ok($$('#accounts-list .acc-sum-hd').length === 1, 'accounts summary: the column names appear once, not on every currency');
      const usdRow = sumRows.find(r => /USD/.test($('.acc-sum-cur', r).textContent));
      ok(usdRow && $('.acc-sum-cell:nth-child(3) .acc-sum-v', usdRow).classList.contains('zero'), 'accounts summary: nothing owed reads muted, not red');
      const myrRow = sumRows.find(r => $('.acc-sum-cur', r).textContent === 'MYR');
      ok(myrRow && myrRow.classList.contains('has-debt') && /350\.00/.test($('.acc-sum-cell:nth-child(3)', myrRow).textContent), 'accounts summary: a card balance counts as debt', myrRow && myrRow.textContent.replace(/\s+/g, ' '));
      // Wide enough for the table (the header shows all three columns), or the compact lines.
      const tableLayout = getComputedStyle($('#accounts-list .acc-sum-hd').children[1]).display !== 'none';
      if (tableLayout) {
        const rightOf = (r, n) => Math.round($(`.acc-sum-cell:nth-child(${n})`, r).getBoundingClientRect().right);
        ok([2, 3, 4].every(n => new Set(sumRows.map(r => rightOf(r, n))).size === 1), 'accounts summary: every amount lines up with the one above it',
           [2, 3, 4].map(n => sumRows.map(r => rightOf(r, n)).join('/')).join(' · '));
      } else {
        const shown = r => $$('.acc-sum-cell[data-l]', r).filter(c => getComputedStyle(c).display !== 'none').length;
        ok(shown(myrRow) === 2 && sumRows.filter(r => !r.classList.contains('has-debt')).every(r => shown(r) === 0),
           'accounts summary, compact: a currency shows assets and debt only when something is owed', sumRows.map(shown).join());
        ok(sumRows.every(r => r.scrollWidth <= r.clientWidth + 1), 'accounts summary, compact: every line fits');
        const hd = $('#accounts-list .acc-sum-hd');
        ok(hd && [...hd.children].filter(c => getComputedStyle(c).display !== 'none').map(c => c.textContent).join('|') === '|' + t('acc_net_worth'),
           'accounts summary, compact: it says its figure is net worth', hd && hd.textContent);
      }
      ok(innerWidth > 600 || !tableLayout, 'phone: the accounts summary uses the compact lines');
      state.accounts = state.accounts.filter(a => a.id !== 'cc-myr');
      renderAccounts();
      state.balancesMasked = true;

      // ── Import a bank statement (CSV) ───────────────────────────────────
      const mon = mk => new Date(+mk.slice(0, 4), +mk.slice(5, 7) - 1, 1).toLocaleDateString('en-GB', { month: 'short' });
      const yr = M1.slice(0, 4);
      const csv = `Account Details For:,DBS Checking 123-45678-9\nStatement as at:,28 ${mon(M1)} ${yr}\n\n`
        + `Transaction Date,Reference,Debit Amount,Credit Amount,Transaction Ref1,Transaction Ref2,Transaction Ref3\n`
        + `07 ${mon(M1)} ${yr},POS,432.00,,DENTAL,CLINIC,\n`
        + `24 ${mon(M1)} ${yr},POS,23.45,,NETS,FAIRPRICE XTRA,\n`
        + `25 ${mon(M1)} ${yr},UMC,18.20,,GRAB* A-9X2,SINGAPORE,\n`
        + `26 ${mon(M1)} ${yr},ICT,,1200.00,SALARY,ACME PTE LTD,BONUS\n`;
      const fileOf = (text, name) => ({ name, text: async () => text });
      nav('transactions'); await wait(10);
      $$('#view-transactions .panel-header button').find(b => /Import/.test(b.textContent)).click(); await wait(10);
      ok($('#import-modal').classList.contains('open') && /CSV/.test($('#imp-body').textContent), 'import: the button opens the importer');
      await loadImportFile(fileOf('just,some\nwords,here\n', 'notes.csv'));
      ok(/No table of dated rows/.test($('#imp-body').textContent), 'import: a file with no dated rows says so plainly');
      state.userId = 'test-user'; state.outbox = []; window.__sb.calls.length = 0;
      await loadImportFile(fileOf(csv, 'DBS statement Oct.csv'));
      ok($('#imp-account').value === 'DBS Checking', 'import: the account is guessed from the file name', $('#imp-account').value);
      ok(/4 rows/.test($('.imp-summary').textContent) && /3 to add/.test($('.imp-summary').textContent) && /1 already in your book/.test($('.imp-summary').textContent),
         'import: four rows read, the one already recorded is left out', $('.imp-summary').textContent);
      const impRows = $$('.imp-table tbody tr');
      const rowOf = re => impRows.find(r => re.test(r.textContent));
      ok(rowOf(/DENTAL/) && !$('input[type=checkbox]', rowOf(/DENTAL/)).checked && /Already in your book/.test(rowOf(/DENTAL/).textContent), 'import: the duplicate is unticked and says what it matches');
      ok($('.imp-cat', rowOf(/GRAB/)).value === 'Transport' && $('.imp-cat', rowOf(/SALARY/)).value === 'Salary' && $('.imp-cat', rowOf(/FAIRPRICE/)).value === 'Groceries',
         'import: categories come from the book and from keywords', [$('.imp-cat', rowOf(/GRAB/)).value, $('.imp-cat', rowOf(/SALARY/)).value, $('.imp-cat', rowOf(/FAIRPRICE/)).value].join());
      ok(/1,200\.00/.test(rowOf(/SALARY/).textContent) && rowOf(/SALARY/).children[4].textContent.trim() !== '', 'import: a credit lands in money in');
      const groc = $('.imp-cat', rowOf(/FAIRPRICE/)); groc.value = 'Food & Drink'; groc.dispatchEvent(new Event('change'));
      ok($('.imp-cat', $$('.imp-table tbody tr').find(r => /FAIRPRICE/.test(r.textContent))).value === 'Food & Drink', 'import: a category you change is kept');
      ok(document.documentElement.scrollWidth <= innerWidth + 1, 'import: the dialog fits the screen');
      ok(!$('.imp-cols').open && /Transaction Date/.test($('.imp-cols summary').textContent) && /Debit Amount \/ Credit Amount/.test($('.imp-cols summary').textContent),
         'import: when every column is found, the column choices fold into one line that names them', $('.imp-cols summary').textContent);
      ok($('.imp-table-wrap').scrollWidth <= $('.imp-table-wrap').clientWidth + 1, 'import: the rows fit without scrolling sideways',
         $('.imp-table-wrap').scrollWidth + ' > ' + $('.imp-table-wrap').clientWidth);
      ok(parseFloat(getComputedStyle($('.imp-cat')).paddingRight) >= 24, 'import: the category name has room beside its arrow');
      ok(getComputedStyle($('.imp-table th.n')).fontFamily === getComputedStyle($$('.imp-table th')[1]).fontFamily, 'import: every column heading uses the same font');
      $('#imp-go').click(); await wait(20); await flushOutbox();
      const added = state.transactions.filter(t => /^Imported from DBS statement/.test(t.notes || ''));
      ok(added.length === 3 && added.every(t => t.account === 'DBS Checking' && t.currency === 'SGD') && added.find(t => /FAIRPRICE/.test(t.description)).category === 'Food & Drink',
         'import: three transactions added to the account, with the chosen categories', added.length);
      const batches = window.__sb.calls.filter(c => c.op === 'upsert' && Array.isArray(c.row));
      ok(batches.length === 1 && batches[0].row.length === 3, 'import: they reach the server in one request', JSON.stringify(window.__sb.calls.map(c => c.op)));
      ok(Object.values(state.importPrefs || {}).some(p => p.account === 'DBS Checking'), 'import: the column choices are remembered for this bank');
      window.__sb.calls.length = 0;
      _runPendingUndo(); await flushOutbox();
      ok(!state.transactions.some(t => /^Imported from DBS statement/.test(t.notes || '')) && window.__sb.calls.filter(c => c.op === 'delete').length === 3,
         'import: Undo removes all three, on the server too');
      openImport(); await loadImportFile(fileOf(csv, 'DBS statement Oct.csv'));
      $('#imp-go').click(); await wait(20); await flushOutbox();
      openImport(); await loadImportFile(fileOf(csv, 'DBS statement Oct.csv'));
      ok(/0 to add/.test($('.imp-summary').textContent) && /4 already in your book/.test($('.imp-summary').textContent) && $('#imp-go').disabled,
         'import: importing the same file again adds nothing', $('.imp-summary').textContent);
      await loadImportFile(fileOf(`Date,Details\n07 ${mon(M1)} ${yr},COFFEE\n24 ${mon(M1)} ${yr},TEA\n`, 'no amounts.csv'));
      ok($('.imp-cols') && $('.imp-cols').open && /weren’t found/.test($('.imp-cols summary').textContent) && $('#imp-go').disabled,
         'import: when a column is missing, the column choices open and nothing can be added', $('#imp-body').textContent.slice(0, 120));
      closeImport();
      state.transactions = state.transactions.filter(t => !/^Imported from/.test(t.notes || ''));
      state.userId = null; state.outbox = []; state.importPrefs = {};
      renderAll();

      // ── Only the open page draws; the others catch up when opened ───────
      nav('dashboard'); await wait(10);
      const realRT = renderTransactions;
      let drawnTxns = 0;
      renderTransactions = (...a) => { drawnTxns++; return realRT(...a); };
      renderAll();
      ok(drawnTxns === 0, 'speed: a change redraws only the page on screen');
      state.transactions.unshift({ id: 'fresh-1', date: M1 + '-15', type: 'expense', category: 'Other', amount: 1.23, currency: 'SGD',
                                   account: 'DBS Checking', description: 'Drawn on open', created: M1 + '-15 23:59:59' });
      renderAll();
      state.filterMonth = M1;
      ['filter-period', 'filter-type', 'filter-cat', 'filter-cur', 'filter-acc', 'search-input'].forEach(id => { const el = $('#' + id); if (el) el.value = ''; });
      nav('transactions'); await wait(10);
      ok(drawnTxns === 1 && $('#all-txns').textContent.includes('Drawn on open'), 'speed: a hidden page is up to date the moment it is opened', drawnTxns);
      renderTransactions = realRT;
      state.transactions = state.transactions.filter(t => t.id !== 'fresh-1');
      const pairLegs = state.transactions.filter(t => t.transferGroup === 'tg_1');
      ok(!isCrossCurrencyLeg(pairLegs[0]), 'speed: the transfer index answers from its cache');
      pairLegs[1].currency = 'MYR'; renderAll();
      ok(isCrossCurrencyLeg(pairLegs[0]), 'speed: ...and never with a stale answer after an edit');
      pairLegs[1].currency = 'SGD'; renderAll();

      // ── App Lock ────────────────────────────────────────────────────────
      $('#applock-pin').value = '4321'; $('#applock-pin-confirm').value = '4321';
      await saveAppLockPin();
      ok(state.appLockEnabled && state.appLockPinHash.indexOf('pbkdf2$') === 0, 'app lock: a new PIN is stored salted, not as a bare hash');
      const unlock = async pin => { $('#pin-lock-input').value = pin; await submitPinUnlock(); return $('#pin-lock-err').textContent; };
      ok(/Incorrect/.test(await unlock('0000')), 'app lock: a wrong PIN is refused');
      ok((await unlock('4321')) === '', 'app lock: the right PIN unlocks');
      for (let i = 0; i < 5; i++) await unlock('1111');
      ok(/Wait/.test(await unlock('4321')), 'app lock: after five wrong tries even the right PIN has to wait');
      _pinWaitUntil = 0; _pinFails = 0;
      state.appLockPinHash = await sha256Hex('2468');
      ok((await unlock('2468')) === '' && state.appLockPinHash.indexOf('pbkdf2$') === 0, 'app lock: a PIN stored the old way unlocks, and is re-stored salted');
      turnOffAppLock();

      // ── Every page still renders, in both languages ─────────────────────
      ['dashboard', 'transactions', 'budgets', 'bills', 'goals', 'analytics', 'accounts', 'settings'].forEach(v => {
        try { nav(v); ok($('#view-' + v).classList.contains('active'), `page: ${v} opens`); }
        catch (e) { ok(false, `page: ${v} opens`, e.message); }
      });
      nav('analytics');
      state.language = 'zh'; applyLanguage(); renderAll(); nav('analytics'); await wait(10);
      ok(/类别/.test($('#analytics-chart').textContent) && /预算/.test($('#analytics-chart').textContent), 'zh: breakdown headers are translated');
      ok(!/undefined|NaN/.test($('#analytics-chart').textContent + $('#monthly-summary').textContent), 'zh: no undefined or NaN');
      openStatement(mk); ok(!/undefined|NaN/.test($('#stmt-paper').textContent), 'zh: the statement renders'); closeStatement();
      state.language = 'en'; applyLanguage(); renderAll(); nav('analytics');

      // ── Themes, Command Center included ─────────────────────────────────
      {
        const keepTheme = state.theme;
        const html = document.documentElement, meta = () => (document.querySelector('meta[name="theme-color"]') || {}).content;
        nav('settings');
        const opt = $('.theme-opt[data-theme="command"]');
        ok(opt && /Command Center/.test(opt.textContent), 'theme: Settings offers Command Center beside Auto, Light and Dark');
        opt.click(); await wait(10);
        ok(state.theme === 'command' && html.getAttribute('data-theme') === 'dark' && html.getAttribute('data-skin') === 'command' && opt.classList.contains('active'),
           'theme: choosing it sets the dark theme with the Command Center skin, and marks the option', `${state.theme} / ${html.getAttribute('data-theme')} / ${html.getAttribute('data-skin')}`);
        ok(getComputedStyle(html).getPropertyValue('--bg').trim().toUpperCase() === '#020916' && meta() === '#020916', 'theme: its own colours and browser bar colour apply', getComputedStyle(html).getPropertyValue('--bg') + ' ' + meta());
        ok(JSON.parse(localStorage.getItem(LS_KEY) || '{}').theme === 'command', 'theme: the choice is saved');
        setTheme('light'); await wait(10);
        const btn = $('#theme-toggle-btn');
        ok(html.getAttribute('data-theme') === 'light' && !html.hasAttribute('data-skin') && btn.getAttribute('aria-label') === 'Switch to dark', 'theme: light has no skin, and the top-bar button says where it goes next');
        toggleTheme(); await wait(10);
        ok(state.theme === 'dark' && !html.hasAttribute('data-skin') && btn.getAttribute('aria-label') === 'Switch to Pro', 'theme: the top-bar button goes light → dark');
        toggleTheme(); await wait(10);
        ok(state.theme === 'pro' && html.getAttribute('data-theme') === 'dark' && html.getAttribute('data-skin') === 'pro' && btn.getAttribute('aria-label') === 'Switch to Command Center',
           'theme: dark → Pro, the graphite dark skin', `${state.theme} / ${html.getAttribute('data-skin')} / ${btn.getAttribute('aria-label')}`);
        ok(getComputedStyle(html).getPropertyValue('--bg').trim().toUpperCase() === '#0A0B0D' && meta() === '#0A0B0D', 'theme: Pro has its own colours and browser bar colour');
        toggleTheme(); await wait(10);
        ok(state.theme === 'command' && html.getAttribute('data-skin') === 'command' && btn.getAttribute('aria-label') === 'Switch to Nebula', 'theme: Pro → Command Center');
        toggleTheme(); await wait(10);
        ok(state.theme === 'nebula' && html.getAttribute('data-theme') === 'dark' && html.getAttribute('data-skin') === 'ai' && btn.getAttribute('aria-label') === 'Switch to Aurora'
           && getComputedStyle(html).getPropertyValue('--bg').trim().toUpperCase() === '#05060B' && meta() === '#05060B', 'theme: Command Center → Nebula, the AI look in dark');
        toggleTheme(); await wait(10);
        ok(state.theme === 'aurora' && html.getAttribute('data-theme') === 'light' && html.getAttribute('data-skin') === 'ai' && btn.getAttribute('aria-label') === 'Switch to light'
           && getComputedStyle(html).getPropertyValue('--bg').trim().toUpperCase() === '#F6F7FB' && meta() === '#F6F7FB', 'theme: Nebula → Aurora, the AI look in light');
        toggleTheme(); await wait(10);
        ok(state.theme === 'light' && !html.hasAttribute('data-skin'), 'theme: Aurora → light');
        setTheme('auto'); await wait(10);
        ok(html.getAttribute('data-skin') === 'ai' && $('.theme-opt[data-theme="auto"]').classList.contains('active'), 'theme: Auto, the default, is the AI look in the device\'s light or dark');
        setTheme('light'); await wait(10);
        // Pro light: the light variant of the same skin, chosen in Settings.
        const proLight = $('.theme-opt[data-theme="pro-light"]');
        proLight.click(); await wait(10);
        ok(state.theme === 'pro-light' && html.getAttribute('data-theme') === 'light' && html.getAttribute('data-skin') === 'pro' && proLight.classList.contains('active')
           && getComputedStyle(html).getPropertyValue('--bg').trim().toUpperCase() === '#F7F8FA', 'theme: Pro light is the light variant of the Pro skin');
        ok(['auto', 'nebula', 'aurora', 'light', 'dark', 'pro', 'pro-light', 'command'].every(t => $(`.theme-opt[data-theme="${t}"]`)), 'theme: Settings offers AI (auto, Nebula, Aurora), Ledger (light, dark), Pro (dark, light) and Command Center');
        setTheme('light'); await wait(10);
        // Line icons: the menus, logo and theme button swap their emoji for
        // line icons in Command Center only, and a language switch keeps them.
        const shown = el => !!el && getComputedStyle(el).display !== 'none';
        const navIco = () => document.querySelector('.nav-item .icon'), bnIco = () => document.querySelector('.bnav-ico');
        const navN = document.querySelectorAll('.nav-item').length;
        ok(document.querySelectorAll('.nav-item .icon .line-ico').length === document.querySelectorAll('.nav-item .icon').length && document.querySelectorAll('.bnav-ico .line-ico').length === 4
           && !shown(navIco().querySelector('.emo')) && shown(navIco().querySelector('.line-ico')) && shown(document.querySelector('.logo-mark .line-ico')), 'design: menus, logo and actions use line icons in every theme')
        setTheme('command'); await wait(10);
        ok(!shown(navIco().querySelector('.emo')) && shown(navIco().querySelector('.line-ico')) && !shown(bnIco().querySelector('.emo'))
           && shown(document.querySelector('.logo-mark .line-ico')) && shown($('#theme-toggle-btn .line-ico')), 'design: Command Center shows line icons in the menus, logo and theme button');
        state.language = 'zh'; applyLanguage(); await wait(10);
        const navTxt = document.querySelector('.nav-item').textContent;
        const navAll = [...document.querySelectorAll('.nav-item')].map(b => b.textContent.trim());
        ok(document.querySelectorAll('.nav-item .icon .line-ico').length === navN && navTxt.includes('仪表盘') && shown(navIco().querySelector('.line-ico'))
           && navAll.some(x => x.includes('备注')) && navAll.some(x => x.includes('账户')) && navAll.some(x => x.includes('分析')),
           'design: a language switch keeps the line icons', navTxt);
        state.language = 'en'; applyLanguage(); await wait(10);
        // The live strip: on wide screens in Command Center only; its words follow the sync state.
        const strip = $('#cc-status'), wide = innerWidth >= 1280;
        renderCommandStatus();
        ok(shown(strip) === wide && strip.getAttribute('aria-hidden') === 'true' && (!wide || /^\d\d:\d\d:\d\d$/.test(strip.querySelector('.cc-clock').textContent)),
           'design: the status strip shows on wide screens with a running clock (and does no work when hidden)', `${shown(strip)} ${strip.querySelector('.cc-clock').textContent}`);
        if (wide) {
          const keepU = state.userId, keepO = state.outbox, keepF = state.syncFailed;
          state.userId = null; renderCommandStatus();
          const st = () => [strip.dataset.mode, strip.querySelector('.cc-state').textContent].join(' ');
          const s1 = st();
          state.userId = 'test-user'; state.syncFailed = false; state.outbox = []; renderCommandStatus(); const s2 = st();
          state.outbox = [{ table: 'transactions', rowId: 'x', kind: 'update', userId: 'test-user', row: {} }, { table: 'goals', rowId: 'y', kind: 'update', userId: 'test-user', row: {} }];
          renderCommandStatus(); const s3 = st();
          state.syncFailed = true; renderCommandStatus(); const s4 = st();
          ok(s1 === 'local LOCAL' && s2 === 'ok ONLINE' && s3 === 'wait 2 QUEUED' && s4 === 'down OFFLINE · 2 QUEUED', 'design: the strip reads LOCAL, ONLINE, queued and OFFLINE', [s1, s2, s3, s4].join(' | '));
          state.userId = keepU; state.outbox = keepO; state.syncFailed = keepF;
        }
        setTheme('dark'); await wait(10);
        ok(!shown(strip), 'design: the status strip is Command Center only');
        setTheme('light'); await wait(10);
        // The salary planner's header says whether it's open.
        const planHead = document.querySelector('#salary-planner-panel .panel-header');
        const wasOpen = planHead.getAttribute('aria-expanded');
        toggleSalaryPlanner(); const nowOpen = planHead.getAttribute('aria-expanded'); toggleSalaryPlanner();
        ok(wasOpen === 'false' && nowOpen === 'true' && planHead.getAttribute('aria-expanded') === 'false', 'design: the salary planner header says when it is open');
        // A choice reaches the server, and a load (which takes the server's
        // copy) can't undo it, even one made offline.
        state.userId = 'test-user'; state.prefsPending = {}; window.__sb.calls.length = 0;
        setTheme('command'); await wait(20);
        const prefWrite = window.__sb.calls.find(c => c.table === 'preferences' && c.op === 'upsert');
        ok(prefWrite && prefWrite.row.theme === 'command' && prefWrite.row.user_id === 'test-user' && !Object.keys(state.prefsPending).length, 'theme: choosing it saves it to the server', JSON.stringify(prefWrite && prefWrite.row));
        window.__sb.failWrites = true;
        setTheme('light'); toggleSetting('nowAssist', $('#toggle-now-assist')); await wait(20);
        const stored = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
        ok(state.prefsPending.theme === 'light' && state.prefsPending.now_assist === state.nowAssist && stored.prefsPending && stored.prefsPending.theme === 'light' && stored.prefsUser === 'test-user',
           'theme: offline, the choice waits to be sent, kept on the device', JSON.stringify(state.prefsPending));
        const assist = state.nowAssist;
        const keepT2 = state.transactions.slice(), keepA2 = state.accounts.slice();
        window.__sb.tables = { transactions: [], budgets: [], goals: [], bills: [], backups: [], accounts: [],
          preferences: [{ user_id: 'test-user', currency: 'SGD', language: 'en', theme: 'dark', budget_alerts: true, now_assist: !assist, trend_months: 12, trend_metric: 'expense' }] };
        await snLoadAll(); await wait(10);
        ok(state.theme === 'light' && state.nowAssist === assist && document.documentElement.getAttribute('data-theme') === 'light', 'theme: a load keeps the choice made offline, not the server\'s old copy', `${state.theme} / ${state.nowAssist}`);
        window.__sb.failWrites = false; window.__sb.calls.length = 0;
        await flushPrefs();
        ok(window.__sb.calls.some(c => c.table === 'preferences' && c.row && c.row.theme === 'light') && !Object.keys(state.prefsPending).length, 'theme: back online, it is sent and nothing is left waiting');
        // A brand-new account's first row starts with this device's settings.
        window.__sb.tables.preferences = []; window.__sb.calls.length = 0;
        await snLoadAll(); await wait(10);
        const seed = window.__sb.calls.find(c => c.table === 'preferences' && c.op === 'insert');
        ok(seed && seed.row.theme === 'light' && seed.row.now_assist === assist && seed.row.trend_months === state.trendMonths, 'theme: a new account\'s settings row starts with this device\'s choices', JSON.stringify(seed && seed.row));
        if (!state.nowAssist) { state.nowAssist = true; applyAssist(); }
        // Another account signing in on this device never gets them.
        window.__sb.failWrites = true;
        setTheme('dark'); await wait(20);
        const waiting = state.prefsPending.theme === 'dark' && state.prefsUser === 'test-user';
        window.__sb.failWrites = false; window.__sb.calls.length = 0;
        state.userId = 'other-user';
        window.__sb.tables.preferences = [{ user_id: 'other-user', currency: 'SGD', language: 'en', theme: 'command', budget_alerts: true, now_assist: true, trend_months: 6, trend_metric: 'expense' }];
        await snLoadAll(); await wait(20);
        ok(waiting && state.theme === 'command' && !window.__sb.calls.some(c => c.table === 'preferences' && c.op !== 'select') && !Object.keys(state.prefsPending).length,
           'theme: settings waiting for one account are not given to another', `${state.theme} ${JSON.stringify(window.__sb.calls.filter(c => c.table === 'preferences').map(c => c.op))}`);
        state.transactions = keepT2; state.accounts = keepA2; state.userId = null; state.outbox = [];
        setTheme(keepTheme); await wait(10);
      }

      // ── Arrange accounts ────────────────────────────────────────────────
      {
        const U1 = '11111111-1111-4111-8111-111111111111', U2 = '22222222-2222-4222-8222-222222222222';
        state.accounts.push({ id: U1, name: 'Arrange One', type: 'Savings', institution: '', balance: 10, currency: 'SGD', icon: '🏦' },
                            { id: U2, name: 'Arrange Two', type: 'Savings', institution: '', balance: 20, currency: 'SGD', icon: '🏦' });
        state.balancesMasked = false; nav('accounts'); renderAccounts();
        const sgd = () => state.accounts.filter(a => a.currency === 'SGD').map(a => a.name);
        const listedSgd = () => $$('#accounts-list .account-name').map(e => e.textContent).filter(n => sgd().includes(n));
        const mv = (name, dir) => { const a = state.accounts.find(x => x.name === name); return $(`#accounts-list [data-move="${a.id}:${dir}"]`); };
        ok($('#acc-arrange-btn') && /Arrange/.test($('#acc-arrange-btn').textContent) && !$('#accounts-list .acc-move'), 'arrange: My Accounts has an Arrange button, and no move buttons until it is pressed');
        $('#acc-arrange-btn').click();
        ok($('#acc-arrange-btn').getAttribute('aria-pressed') === 'true' && $('#acc-arrange-btn').textContent === 'Done' && /▲ and ▼/.test(($('.acc-arrange-hint') || {}).textContent || ''),
           'arrange: it shows ▲ ▼ with a line saying how, and the button becomes Done');
        ok(!$$('#accounts-list .account-row button').some(b => /Edit|Delete|Update balance/.test(b.title)), 'arrange: edit, delete and update balance step aside while arranging');
        const first = sgd()[0], last = sgd()[sgd().length - 1];
        ok(mv(first, 'up').disabled && !mv(first, 'down').disabled && mv(last, 'down').disabled && !mv(last, 'up').disabled,
           'arrange: ▲ is off for the first account in a currency, ▼ for the last');
        ok(mv(first, 'down').getAttribute('aria-label') === `Move ${first} down`, 'arrange: each button names its account for screen readers', mv(first, 'down').getAttribute('aria-label'));
        const before = sgd();
        state.userId = 'test-user'; state.accountOrderSynced = false; window.__sb.calls.length = 0;
        mv('Arrange Two', 'up').click(); await wait(10);
        const want = before.slice(); const i = want.indexOf('Arrange Two'); [want[i - 1], want[i]] = [want[i], want[i - 1]];
        ok(sgd().join() === want.join() && listedSgd().join() === want.join(), 'arrange: ▲ swaps it with the account above, on screen too', listedSgd().join(' | '));
        ok(document.activeElement === mv('Arrange Two', 'up'), 'arrange: the focus stays on the button just pressed, so it can be pressed again');
        ok(!window.__sb.calls.some(c => c.op === 'update' && c.patch && 'sort_order' in c.patch), 'arrange: before migration 007 the order stays on the device and nothing is sent',
           JSON.stringify(window.__sb.calls.filter(c => c.op === 'update').map(c => c.patch)));
        ok(JSON.stringify(state.accountOrder) === JSON.stringify(state.accounts.map(a => String(a.id))), 'arrange: ...where it is remembered');
        state.accountOrderSynced = true; window.__sb.calls.length = 0;
        const before2 = sgd();
        mv('Arrange Two', 'up').click(); await wait(10);
        const want2 = before2.slice(); const i2 = want2.indexOf('Arrange Two'); [want2[i2 - 1], want2[i2]] = [want2[i2], want2[i2 - 1]];
        ok(sgd().join() === want2.join(), 'arrange: it moves past the next account in its own currency, never one in another', `${before2.join(' | ')} → ${sgd().join(' | ')}`);
        const sent = window.__sb.calls.filter(c => c.op === 'update' && c.patch && 'sort_order' in c.patch);
        ok(sent.length >= 1 && sent.every(c => c.patch.sort_order === state.accounts.findIndex(a => String(a.id) === c.filters[0][1][1])),
           'arrange: with migration 007 the new positions are sent', JSON.stringify(sent.map(c => [c.filters[0][1][1], c.patch.sort_order])));
        ok(state.accounts.every((a, k) => a.sortOrder === k), 'arrange: ...and every account is numbered by its place, so numbers never tie');
        openTxnModal();
        const picked = [...$('#txn-account').options].map(o => o.value).filter(n => sgd().includes(n));
        closeTxnModal();
        ok(picked.join() === sgd().join(), 'arrange: the transaction form lists the accounts in the new order', picked.join(' | '));
        // A reload puts them back in that order: from sort_order once the
        // database has it, from this device's record of it before then.
        const asRow = (a, k, withCol) => Object.assign({ id: a.id, user_id: 'test-user', name: a.name, type: a.type, institution: a.institution, currency: a.currency,
          starting_balance: a.balance, is_active: true, icon: a.icon }, withCol ? { sort_order: a.sortOrder ?? null } : {});
        const keepT = state.transactions.slice(), keepA = state.accounts.slice(), keepOrder = sgd().join();
        const keepLocal = state.accountOrder.slice();
        for (const withCol of [true, false]) {
          window.__sb.tables = { transactions: [], budgets: [], goals: [], bills: [], preferences: [], backups: [], accounts: keepA.slice().reverse().map((a, k) => asRow(a, k, withCol)) };
          // With the column: a device that has never seen the order (only the database knows it).
          state.accountOrder = withCol ? [] : keepLocal;
          state.outbox = []; await snLoadAll();
          ok(sgd().join() === keepOrder && state.accountOrderSynced === withCol, `arrange: a reload keeps the order ${withCol ? 'from the database' : 'kept on the device'}`, sgd().join(' | '));
        }
        // Once migration 007 runs: the first device to load shares the order it
        // was arranged in; a device loading after that adopts it.
        const tablesWith = rows => ({ transactions: [], budgets: [], goals: [], bills: [], preferences: [], backups: [], accounts: rows });
        const arranged = keepA.slice().reverse();          // this device's own arrangement
        window.__sb.tables = tablesWith(keepA.map(a => Object.assign(asRow(a, 0, true), { sort_order: null })));
        state.accountOrderSynced = false; state.accountOrder = arranged.map(a => String(a.id)); state.outbox = []; window.__sb.calls.length = 0;
        await snLoadAll(); await wait(10);
        const shared = window.__sb.calls.filter(c => c.op === 'update' && c.patch && 'sort_order' in c.patch);
        ok(state.accounts.map(a => a.name).join() === arranged.map(a => a.name).join() && state.accountOrderSynced,
           'sync: the first load after migration 007 keeps this device\'s arrangement', state.accounts.map(a => a.name).join(' | '));
        ok(shared.length === 2 && shared.every(c => c.patch.sort_order === state.accounts.findIndex(a => String(a.id) === c.filters[0][1][1])),
           'sync: ...and shares it, so the other devices get it without arranging again', JSON.stringify(shared.map(c => c.patch)));
        window.__sb.calls.length = 0;
        await snLoadAll();
        ok(!window.__sb.calls.some(c => c.op === 'update'), 'sync: loading again shares nothing more');
        const theirs = keepA.slice();                       // another device already stored this order
        window.__sb.tables = tablesWith(theirs.map((a, k) => Object.assign(asRow(a, 0, true), { sort_order: k })));
        state.accountOrderSynced = false; state.accountOrder = arranged.map(a => String(a.id)); window.__sb.calls.length = 0;
        await snLoadAll();
        ok(state.accounts.map(a => a.name).join() === theirs.map(a => a.name).join() && !window.__sb.calls.some(c => c.op === 'update'),
           'sync: a device loading after that adopts the stored order instead of overwriting it', state.accounts.map(a => a.name).join(' | '));
        // Coming back to the app picks up another device's new order without a reload.
        const moved = theirs.slice(1).concat(theirs[0]);
        window.__sb.tables = tablesWith(moved.map((a, k) => Object.assign(asRow(a, 0, true), { sort_order: k })));
        state.lastSync = new Date(Date.now() - 5000).toISOString();
        document.dispatchEvent(new Event('visibilitychange')); await wait(30);
        ok(state.accounts.map(a => a.name).join() === theirs.map(a => a.name).join(), 'sync: within a minute of the last load, coming back does not reload');
        state.lastSync = new Date(Date.now() - 5 * 60000).toISOString();
        openTxnModal();
        document.dispatchEvent(new Event('visibilitychange')); await wait(30);
        ok(state.accounts.map(a => a.name).join() === theirs.map(a => a.name).join(), 'sync: nothing reloads under an open window');
        closeTxnModal();
        document.dispatchEvent(new Event('visibilitychange')); await wait(50);
        ok(state.accounts.map(a => a.name).join() === moved.map(a => a.name).join(), 'sync: coming back to the app later picks up the order set on another device', state.accounts.map(a => a.name).join(' | '));
        // In Arrange, a device-only order says so.
        nav('accounts'); state.accountOrderSynced = false; _arrangingAccounts = true; renderAccounts();
        ok(/this device only/.test($('.acc-arrange-hint').textContent), 'sync: before migration 007, Arrange says the order is kept on this device only');
        state.accountOrderSynced = true; renderAccounts();
        ok(!/this device only/.test($('.acc-arrange-hint').textContent), 'sync: ...and stops saying it once the database keeps the order');
        state.transactions = keepT; state.accounts = keepA; state.accountOrderSynced = false; state.outbox = []; state.userId = null;
        $('#acc-arrange-btn').click();
        ok(!$('#accounts-list .acc-move') && $$('#accounts-list .account-row button').some(b => b.title === 'Edit'), 'arrange: Done brings the usual buttons back');
        state.accounts = state.accounts.filter(a => a.id !== U1 && a.id !== U2);
        renderAll();
      }

      // ── Update balance ──────────────────────────────────────────────────
      {
        state.userId = null;
        state.accounts.push({ id: 'acc-bx', name: 'Binance Test', type: 'Crypto', institution: 'Binance', balance: 1000, currency: 'USDT', icon: '🪙' });
        nav('accounts'); state.balancesMasked = false; renderAccounts();
        const rowOf = name => $$('#accounts-list .account-row').find(r => $('.account-name', r).textContent === name);
        const dbs = state.accounts.find(a => a.name === 'DBS Checking'), bx = state.accounts.find(a => a.name === 'Binance Test');
        const btn = rowOf('DBS Checking') && $$('button', rowOf('DBS Checking')).find(b => b.getAttribute('aria-label') === 'Update balance: DBS Checking');
        ok(!!btn, 'update balance: every account row has the button, named for its account');
        // D-27: Investment and Crypto rows say it in words, with the icon.
        const bxBtn = rowOf('Binance Test') && $('.acc-bal-btn', rowOf('Binance Test'));
        ok(bxBtn && bxBtn.textContent.trim() === 'Update balance' && $('svg.line-ico', bxBtn) && bxBtn.getAttribute('aria-label') === 'Update balance: Binance Test',
           'D-27: a Crypto row says "Update balance", with its icon', bxBtn && bxBtn.outerHTML.slice(0, 160));
        ok(!$('.acc-bal-btn', rowOf('DBS Checking')), 'D-27: other rows keep the icon button');
        if (innerWidth <= 600) ok(bxBtn && bxBtn.getBoundingClientRect().height >= 39.5 && $$('.icon-btn', rowOf('Binance Test')).every(b => b.getBoundingClientRect().height >= 39.5),
           'D-27, D-16: on the phone, Update balance, Edit and Delete are at least 40px tall', bxBtn && bxBtn.getBoundingClientRect().height);
        ok(document.documentElement.scrollWidth <= innerWidth + 1 && rowOf('Binance Test').getBoundingClientRect().right <= innerWidth + 1, 'D-27: the labelled button doesn\'t push the row off the screen',
           `${document.documentElement.scrollWidth} / ${Math.round(rowOf('Binance Test').getBoundingClientRect().right)} at ${innerWidth}`);
        btn.click();
        ok($('#balance-modal').classList.contains('open') && /DBS Checking/.test($('#bal-title').textContent) && $('#bal-date').value === localDateStr(), 'update balance: it opens on today for that account');
        const had = balanceOn(dbs, localDateStr());
        ok(new RegExp(fmtWithCur(had, 'SGD').replace(/[$.]/g, '\\$&')).test($('#bal-now').textContent), 'update balance: it says what the app has', $('#bal-now').textContent);
        ok($('#bal-save').disabled, 'update balance: nothing to record until a balance is typed');
        const typeIn = v => { $('#bal-actual').value = String(v); $('#bal-actual').dispatchEvent(new Event('input')); };
        typeIn(had);
        ok($('#bal-save').disabled && /matches already/.test($('#bal-diff').textContent), 'update balance: the same balance records nothing');
        typeIn(r2(had + 123.45));
        ok(/\+S\$123\.45/.test($('#bal-diff').textContent) && /correction/.test($('#bal-diff').textContent) && /count twice/.test($('#bal-diff').textContent) && !$('#bal-save').disabled,
           'update balance: a bank account\'s difference is a correction, with the warning about missing rows', $('#bal-diff').textContent);
        const n0 = state.transactions.length;
        await saveBalanceUpdate(); await wait(10);
        const corr = state.transactions[0];
        ok(state.transactions.length === n0 + 1 && corr.type === 'income' && corr.amount === 123.45 && corr.account === 'DBS Checking' && corr.category === 'Balance correction' && corr.description === 'Balance correction',
           'update balance: one row brings the account to the balance typed', JSON.stringify(corr));
        ok(near(effectiveBal(dbs), r2(had + 123.45)) && !$('#balance-modal').classList.contains('open'), 'update balance: the account now shows exactly that balance');
        ok($('.account-bal', rowOf('DBS Checking')).textContent === fmtWithCur(r2(had + 123.45), 'SGD'), 'update balance: the Accounts page shows the new balance', $('.account-bal', rowOf('DBS Checking')).textContent);
        // A crypto account, a loss, on an earlier day.
        openBalanceModal(bx.id);
        const day = addDaysStr(localDateStr(), -3);
        state.transactions.push({ id: 'bx-later', type: 'income', amount: 50, description: 'Deposit', category: 'Investment', account: 'Binance Test', date: addDaysStr(localDateStr(), -1), currency: 'USDT', created: '' });
        $('#bal-date').value = day; $('#bal-date').dispatchEvent(new Event('change'));
        typeIn(900);
        ok(/−USDT 100\.00/.test($('#bal-diff').textContent) && /recorded as a market loss on/.test($('#bal-diff').textContent) && !/Gain\/Loss/.test($('#bal-diff').textContent), 'update balance: an exchange account\'s difference is a market gain or loss', $('#bal-diff').textContent);
        await saveBalanceUpdate(); await wait(10);
        const loss = state.transactions[0];
        ok(loss.type === 'expense' && loss.amount === 100 && loss.category === 'Gain/Loss' && loss.description === 'Market loss' && loss.date === day && loss.currency === 'USDT',
           'update balance: recorded as a Market loss under Gain/Loss on the day chosen', JSON.stringify(loss));
        ok(balanceOn(bx, day) === 900 && effectiveBal(bx) === 950, 'update balance: that day ends at the balance typed, and a later deposit still counts after it', `${balanceOn(bx, day)} / ${effectiveBal(bx)}`);
        ok(/Gain\/Loss/.test(loss.category) && catIcon('Gain/Loss') === '📊', 'update balance: Gain/Loss has its own icon');
        openTxnModal(loss.id);
        ok($('#txn-cat').value === 'Gain/Loss', 'update balance: opening the row keeps its Gain/Loss category', $('#txn-cat').value);
        closeTxnModal();
        state.transactions = state.transactions.filter(t => t !== corr && t !== loss && t.id !== 'bx-later');
      }

      // ── Net worth in one currency ───────────────────────────────────────
      {
        state.fx = undefined; window.__fxCalls.length = 0; window.__fxFail = false;
        nav('accounts'); renderAccounts(); await wait(30);
        ok(window.__fxCalls.length === 1 && /^https:\/\/api\.frankfurter\.dev\/v1\/latest\?base=SGD&symbols=[A-Z,]+$/.test(window.__fxCalls[0]),
           'fx: today\'s rates are asked for once, sending nothing but currency codes', window.__fxCalls.join(' '));
        ok(/symbols=MYR,USD$/.test(window.__fxCalls[0]), 'fx: only the currencies in use (USDT asks for the US dollar)', window.__fxCalls[0]);
        const total = $('#accounts-list .acc-sum-total');
        ok(!!total && /≈ SGD/.test(total.textContent), 'fx: the Accounts summary ends with a ≈ SGD total');
        const per = {};
        state.accounts.forEach(a => { const b = effectiveBal(a); per[a.currency] = (per[a.currency] || 0) + b; });
        const rate = { SGD: 1, MYR: 3.1733, USD: 0.77634, USDT: 0.77634 };
        const want = r2(Object.entries(per).reduce((s, [c, v]) => s + v / rate[c], 0));
        ok(total && parseNum($('.acc-sum-net', total).textContent) === want, 'fx: the total is every currency\'s net worth at the day\'s rate', `${total && $('.acc-sum-net', total).textContent} vs ${want}`);
        ok(/rates of 13 Nov 2026/.test($('.acc-fx-note').textContent) && /USDT at the US dollar rate/.test($('.acc-fx-note').textContent), 'fx: the note says whose rates and that USDT counts as dollars', $('.acc-fx-note').textContent);
        renderAccounts(); await wait(10);
        ok(window.__fxCalls.length === 1, 'fx: not asked again the same day');
        // Your own rate for one currency.
        openFxModal();
        ok($$('#fx-rows input').map(i => i.dataset.cur).join() === 'MYR,USD,USDT' && $('#fx-MYR').placeholder === '3.1733', 'fx: the rates window lists each currency with the day\'s rate', $$('#fx-rows input').map(i => i.dataset.cur + ':' + i.placeholder).join());
        $('#fx-MYR').value = '3'; saveFxRates();
        const want2 = r2(Object.entries(per).reduce((s, [c, v]) => s + v / (c === 'MYR' ? 3 : rate[c]), 0));
        ok(parseNum($('.acc-sum-total .acc-sum-net').textContent) === want2 && /MYR set by you/.test($('.acc-fx-note').textContent), 'fx: a rate you set is used, and the note says so', $('.acc-fx-note').textContent);
        useTodaysRates(); await wait(30);
        ok(parseNum($('.acc-sum-total .acc-sum-net').textContent) === want && !/set by you/.test($('.acc-fx-note').textContent), 'fx: "Use today\'s rates" goes back to them');
        // Offline with no rates yet: the total says what it leaves out.
        state.fx = undefined; window.__fxFail = true; renderAccounts(); await wait(30);
        ok(/Leaves out MYR, USD, USDT/.test($('.acc-fx-note').textContent) && parseNum($('.acc-sum-total .acc-sum-net').textContent) === r2(per.SGD), 'fx: offline with no rates, the total is the home currency and says what it leaves out', $('.acc-fx-note').textContent);
        window.__fxFail = false;
        state.balancesMasked = true; renderAccounts(); await wait(30);
        ok(/••••••/.test($('.acc-sum-total').textContent), 'fx: hidden balances hide the total too');
        state.balancesMasked = false;
        state.accounts = state.accounts.filter(a => a.id !== 'acc-bx'); renderAccounts();
      }

      // ── Again today ─────────────────────────────────────────────────────
      {
        nav('transactions'); state.filterMonth = M1;
        ['filter-period', 'filter-type', 'filter-cat', 'filter-cur', 'filter-acc', 'search-input'].forEach(id => { const el = $('#' + id); if (el) el.value = ''; });
        renderTransactions();
        const movie = state.transactions.find(t => t.description === 'Movie');
        const n0 = state.transactions.length;
        const againBtn = id => $$('#all-txns .icon-btn.again').find(b => b.getAttribute('onclick') === `repeatToday('${id}')`);
        ok(!!againBtn(movie.id) && againBtn(movie.id).getAttribute('aria-label') === 'Again today', 'again: every row has an Again today button');
        againBtn(movie.id).click();
        ok($('#txn-modal').classList.contains('open') && $('#txn-edit-id').value === '' && $('#txn-edit-badge').style.display === 'none' && $('#txn-modal-title').textContent === 'Add Transaction',
           'again: it opens a new transaction, not an edit');
        ok($('#txn-date').value === localDateStr() && $('#txn-amount').value === '20' && $('#txn-desc').value === 'Movie' && $('#txn-cat').value === 'Entertainment' && $('#txn-account').value === 'DBS Checking',
           'again: dated today, with the same amount, description, category and account', [$('#txn-date').value, $('#txn-amount').value, $('#txn-desc').value, $('#txn-cat').value, $('#txn-account').value].join(' | '));
        ok($('#txn-repeat').value === '' && $('#save-txn-btn').className.includes('btn-coral'), 'again: not set to repeat, and the button reads as a new expense');
        $('#txn-amount').value = '22.5';
        await saveTransaction(); await wait(10);
        const copy = state.transactions.find(t => t.description === 'Movie' && t.date === localDateStr());
        ok(state.transactions.length === n0 + 1 && copy && copy.amount === 22.5 && copy.id !== movie.id && movie.amount === 20 && movie.date === M1 + '-21',
           'again: saving adds a new row and leaves the original alone', JSON.stringify(copy));
        const out = state.transactions.find(t => t.transferGroup === 'tg_3' && t.type === 'expense');
        repeatToday(out.id);
        ok(state.currentType === 'transfer' && $('#txn-account').value === 'DBS Checking' && $('#txn-to-account').value === 'Wise USD' && $('#txn-amount-recv').value === '100' && ['expense', 'income', 'asset', 'payback'].every(k => !$('#tab-' + k).disabled),
           'again: a currency exchange comes back with both accounts and both amounts, as a new one');
        await saveTransaction(); await wait(10);
        const pair = state.transactions.filter(t => t.transferGroup && t.transferGroup !== 'tg_3' && t.description === 'SGD to USD' && t.date === localDateStr());
        ok(pair.length === 2 && !pairProblems().some(p => pair.some(l => l.transferGroup === p.group)) && state.transactions.filter(t => t.transferGroup === 'tg_3').length === 2,
           'again: saving it makes a new proper pair, and the original pair is untouched', pair.map(l => `${l.type} ${l.account} ${l.amount}`).join(', '));
        state.transactions = state.transactions.filter(t => t !== copy && !pair.includes(t));
        // A transfer to an account since deleted, in another currency: the copy
        // still arrives in that currency, with the amount that arrived.
        state.transactions.push({ id: 'gone-out', type: 'expense', amount: 50, description: 'To my old MYR account', category: 'Transfer', account: 'DBS Checking', date: M1 + '-08', currency: 'SGD', transferGroup: 'tg_gone', transferPeer: 'Old MYR', created: '' },
                                { id: 'gone-in', type: 'income', amount: 160, description: 'To my old MYR account', category: 'Transfer', account: 'Old MYR', date: M1 + '-08', currency: 'MYR', transferGroup: 'tg_gone', transferPeer: 'DBS Checking', created: '' });
        repeatToday('gone-out');
        ok($('#txn-to-account').value === 'Old MYR' && /no longer an account/.test($('#txn-to-account').selectedOptions[0].textContent) && $('#txn-recv-group').style.display === 'block' && $('#txn-amount-recv').value === '160',
           'again: a transfer to a deleted account in another currency keeps that account and the amount that arrived');
        await saveTransaction(); await wait(10);
        const gonePair = state.transactions.filter(t => t.description === 'To my old MYR account' && t.date === localDateStr());
        const goneIn = gonePair.find(t => t.type === 'income');
        ok(gonePair.length === 2 && goneIn && goneIn.currency === 'MYR' && goneIn.amount === 160, 'again: ...and the copy arrives in MYR, not in the sending currency', JSON.stringify(goneIn));
        state.transactions = state.transactions.filter(t => t.transferGroup !== 'tg_gone' && !gonePair.includes(t));
        renderAll();
      }

      // ── Insights: running high, budgets from history, year in review ──
      {
        const keepT = state.transactions.slice(), keepReview = state.reviewMonth;
        const ago = n => { let m = M0; for (let i = 0; i < n; i++) m = prevMonthKey(m); return m; };
        let seq = 0;
        const add = (mk, day, amount, category, type = 'expense') => state.transactions.push({ id: 'ins-' + (++seq), type, amount, description: 'Insight ' + category,
          category, account: 'DBS Checking', date: `${mk}-${String(day).padStart(2, '0')}`, currency: 'SGD', notes: '', created: '2026-01-01T00:00:00Z' });
        // Hobbies: 100 a month for three months, then 180 (80% up). Trips: only once before, so no usual.
        // Snacks: 10 a month, then 15 (50% up but only 5 more).
        [4, 3, 2].forEach(n => { add(ago(n), 5, 100, 'Hobbies'); add(ago(n), 6, 10, 'Snacks'); });
        add(M1, 5, 180, 'Hobbies'); add(M1, 6, 15, 'Snacks');
        add(ago(3), 7, 50, 'Trips'); add(M1, 7, 500, 'Trips');
        state.reviewMonth = M1; nav('analytics'); await wait(10);
        const tr = $('#review-trends').textContent;
        ok(/Running high/.test(tr) && /Hobbies/.test(tr) && /▲ 80% above usual/.test(tr) && /S\$180\.00 · usual S\$100\.00/.test(tr) && /\+S\$80\.00/.test(tr),
           'insights: a category well above its usual is flagged in Monthly Review, with both figures', tr);
        ok(!/Trips/.test(tr) && !/Snacks/.test(tr), 'insights: no usual (one month only), or a small rise in money, is not flagged', tr);
        // The Spending Trend keeps its own size: Running high once shared its class name and squeezed the chart into 44px.
        const tb = $('#trend-chart .trend-bars');
        ok(tb && tb.getBoundingClientRect().height >= 100 && tb.getBoundingClientRect().width > 200 && !$('#review-trends .trend-bars'),
           'insights: the Spending Trend chart is not squeezed by Running high', tb && JSON.stringify(tb.getBoundingClientRect()));
        const rowBtn = [...document.querySelectorAll('#review-trends .rh-row')].find(b => b.dataset.cat === 'Hobbies');
        ok(rowBtn && rowBtn.tagName === 'BUTTON' && rowBtn.querySelectorAll('.rh-mo span').length === 4, 'insights: a running-high row is a button with its four months named');
        rowBtn.click(); await wait(10);
        ok(activeViewName() === 'transactions' && $('#filter-cat').value === 'Hobbies' && $$('#all-txns .txn-row').length >= 1, 'insights: a running-high row opens its transactions');
        nav('analytics'); await wait(10);
        // Monthly Review figures: a table, a row per currency, every column
        // filled, and each row's net is what its own figures add up to.
        {
          const heads = $$('#review-summary .rv-table thead th').map(th => th.textContent);
          const rows = $$('#review-summary .rv-table tbody tr');
          const num = s => s.trim() === '–' ? 0 : parseNum(s);
          ok(rows.length >= 1 && rows.every(tr => tr.querySelectorAll('td').length === heads.length - 1),
             'clarity: Monthly Review is one table, a row per currency, every column filled', heads.join(' | '));
          const sums = rows.map(tr => {
            const cells = [...tr.querySelectorAll('td')].map(td => num(td.textContent));
            const col = name => heads.indexOf(name) - 1;
            const inc = cells[col('Income')], spent = cells[col('Spent')], net = cells[col('Net')];
            const x = heads.includes('Exchanged') ? cells[col('Exchanged')] : 0, b = heads.includes('Refunds & claims') ? cells[col('Refunds & claims')] : 0;
            return Math.abs(inc + x + b - spent - net) < 0.011;
          });
          ok(sums.length && sums.every(Boolean), 'clarity: each currency\'s net is its income, exchange and refunds less what was spent', sums.join(','));
          const lx = $$('#an-largest .lx-row');
          ok(lx.length === 0 || lx.every(r => r.querySelector('.lx-cur') && r.querySelector('.lx-desc').textContent.trim()),
             'clarity: Largest expense shows each currency with its own description beside it');
          ok(savingsRateDisplay({ inc: 100, exp: 826, savingsRate: -726 }).text === 'N/A' && /spent 8× income/.test(savingsRateDisplay({ inc: 100, exp: 826, savingsRate: -726 }).note)
             && savingsRateDisplay({ inc: 100, exp: 150, savingsRate: -50 }).text === '-50.0%',
             'clarity: a savings rate past twice the income says how many times income was spent, instead of −726%');
        }
        // Budgets from history (the sums themselves are proven in insights.test.js):
        // the chips show what budgetSuggestions() works out for the picked category.
        openBudgetModal();
        const opts = $$('#budget-cat option').map(o => o.value);
        const spentCat = opts.find(c => budgetSuggestions(state.transactions, c, 'SGD', localYM(), 'SGD'));
        const unspent = opts.find(c => !budgetSuggestions(state.transactions, c, 'SGD', localYM(), 'SGD'));
        $('#budget-cat').value = spentCat; $('#budget-currency').value = 'SGD'; renderBudgetSuggestions();
        const want = budgetSuggestions(state.transactions, spentCat, 'SGD', localYM(), 'SGD');
        const chips = $$('#budget-suggest .bsug-chip');
        ok(chips.length === 3 && chips[0].textContent.includes(fmtWithCur(want.avg3, 'SGD')) && chips[1].textContent.includes(fmtWithCur(want.avg6, 'SGD')) && chips[2].textContent.includes(fmtWithCur(want.last, 'SGD')),
           'insights: budget suggestions show the 3-month and 6-month averages and last month', `${spentCat}: ` + chips.map(c => c.textContent).join(' | '));
        chips[0].click();
        ok(Number($('#budget-amount').value) === want.avg3 && chips[0].classList.contains('on'), 'insights: tapping a suggestion fills in the amount');
        if (unspent) { $('#budget-cat').value = unspent; renderBudgetSuggestions(); }
        ok(!unspent || !$('#budget-suggest').textContent.trim(), 'insights: a category never spent on offers nothing', unspent);
        closeBudgetModal();
        // Year in review: the same income and spending as Monthly In & Out for those months.
        // It reviews the year of M1, last month: in January that is last year, a whole year,
        // since the year in progress has only the 1st so far.
        const thisYear = Number(M0.slice(0, 4)), year = Number(M1.slice(0, 4));
        openYearReview(year); await wait(10);
        const months = []; for (let i = 1; i <= (year === thisYear ? Number(M0.slice(5, 7)) : 12); i++) months.push(`${year}-${String(i).padStart(2, '0')}`);
        const io = monthlyInOut(months).byCur.SGD || {};
        const inc = r2(Object.values(io).reduce((s, m) => s + m.inc, 0)), exp = r2(Object.values(io).reduce((s, m) => s + m.exp, 0));
        const yr = yearReview(state.transactions, state.accounts, year, localDateStr(), state.currency).byCur.SGD;
        ok(yr && near(yr.income, inc) && near(yr.spent, exp), 'insights: year in review agrees with Monthly In & Out for the year', `${yr && yr.income}/${yr && yr.spent} vs ${inc}/${exp}`);
        const body = $('#year-body').textContent;
        // "Where it went" lists the year's six biggest categories. Hobbies is only among them once the year holds
        // its four months of Hobbies rows (from April), so the check names what yearReview() puts first.
        const top = yr.cats.slice(0, 6).map(k => spendCatName(k.category));
        ok($('#year-modal').classList.contains('open') && body.includes(fmtWithCur(yr.income, 'SGD')) && body.includes(fmtWithCur(yr.spent, 'SGD')) && /Where it went/.test(body) && top.length >= 2 && top.every(n => body.includes(n)),
           'insights: the year window shows income, spending and where it went', top.join(', ') + ' · ' + body.slice(0, 200));
        // The banner opens the year in progress, the latest one offered; on 1 January that is the new year, and last year is one tap back.
        closeYearReview(); openYearReview(); await wait(10);
        ok($('#year-next').disabled && (year === thisYear || !$('#year-prev').disabled) && $('#year-title').textContent === `${thisYear} in review`, 'insights: the year in progress is the latest one offered',
           `${$('#year-title').textContent} · next ${$('#year-next').disabled ? 'off' : 'on'} · back ${$('#year-prev').disabled ? 'off' : 'on'}`);
        closeYearReview();
        state.transactions = keepT; state.reviewMonth = keepReview; renderAll();
      }

      // ── The month's count is "so far", as Monthly Review counts (Finance Manager's count ruling, 1 Jan 2027) ──
      {
        const keepT = state.transactions.slice(), keepMonth = state.filterMonth, keepReview = state.reviewMonth;
        const today = localDateStr(), last = `${M0}-${String(pfmtDaysInMonth(M0)).padStart(2, '0')}`;
        // A row booked on the month's last day is later on every other day.
        if (last > today) state.transactions.push({ id: 'cnt-later', type: 'expense', amount: 7, description: 'Booked ahead', category: 'Food & Drink', account: 'DBS Checking', date: last, currency: 'SGD', notes: '', created: today + ' 09:00:00' });
        const soFar = countEvents(soFarRows(getMonthTxns(M0), M0)), later = countEvents(getMonthTxns(M0)) - soFar;
        state.filterMonth = M0; state.reviewMonth = M0; nav('dashboard'); await wait(10);
        ok($('#kpi-txn-count').textContent === String(soFar) && ($('#kpi-txn-sub') || {}).textContent === (later ? `so far · +${later} later` : 'so far'),
           'count: Home counts this month so far, and names the rows dated later', `${$('#kpi-txn-count').textContent} · ${($('#kpi-txn-sub') || {}).textContent} (want ${soFar}, +${later})`);
        nav('analytics'); await wait(10);
        ok(new RegExp(`^${soFar} transactions? this month`).test(($('#analytics-chart .rv-count') || $('.rv-count') || {}).textContent || ''), 'count: … the same number Monthly Review shows', (($('.rv-count') || {}).textContent || '').slice(0, 60));
        state.transactions = keepT; state.filterMonth = keepMonth; state.reviewMonth = keepReview; renderAll();
      }

      // ── Notes on transactions ──
      {
        const keepT = state.transactions.slice(), keepUser = state.userId;
        state.userId = 'test-user';
        const u = crypto.randomUUID(), g1 = crypto.randomUUID(), g2 = crypto.randomUUID();
        // Dated today: the recent list stops at today, and on the 1st any later day is in the future.
        const td = localDateStr();
        state.transactions.push({ id: u, type: 'expense', amount: 42.5, description: 'Note test dinner', category: 'Food & Drink', account: 'DBS Checking', date: td, currency: 'SGD', notes: '', created: td + ' 09:00:00' },
          { id: g1, type: 'expense', amount: 300, description: 'Note test move', category: 'Transfer', account: 'DBS Checking', date: td, currency: 'SGD', notes: '', transferGroup: 'tg_note', transferPeer: 'OCBC Savings', created: td + ' 09:01:00' },
          { id: g2, type: 'income', amount: 300, description: 'Note test move', category: 'Transfer', account: 'OCBC Savings', date: td, currency: 'SGD', notes: '', transferGroup: 'tg_note', transferPeer: 'DBS Checking', created: td + ' 09:01:00' });
        renderAll(); nav('notes'); await wait(10);
        ok($('#view-notes').classList.contains('active') && $('#topbar-title').textContent === 'Notes', 'notes: the Notes page opens from the menu');
        const addBtn = [...document.querySelectorAll('#notes-recent .notes-add')].find(b => (b.getAttribute('onclick') || '').includes(u));
        ok(!!addBtn, 'notes: a recent transaction without a note offers Add note');
        addBtn.click(); await wait(150);
        ok($('#note-modal').classList.contains('open') && $('#note-title').textContent === 'Add a note' && $('#note-ctx').textContent.includes('Note test dinner') && document.activeElement === $('#note-text'),
           'notes: the window names the transaction and puts the cursor in the note');
        window.__sb.calls.length = 0;
        $('#note-text').value = 'Mei owes S$20'; addNoteTag('#split');
        ok(/Mei owes S\$20 #split/.test($('#note-text').value), 'notes: a tag is added with one tap', $('#note-text').value);
        saveNote(); await flushOutbox(); await wait(10);
        const row = state.transactions.find(x => x.id === u);
        const ups = window.__sb.calls.filter(c => c.op === 'update' && c.patch && 'notes' in c.patch);
        ok(row.notes === 'Mei owes S$20 #split' && row.amount === 42.5 && row.category === 'Food & Drink' && !$('#note-modal').classList.contains('open'), 'notes: saving keeps the note and changes nothing else');
        ok(ups.length === 1 && Object.keys(ups[0].patch).length === 1 && ups[0].patch.notes === 'Mei owes S$20 #split', 'notes: only the note is sent to the server', JSON.stringify(ups.map(c => c.patch)));
        const item = [...document.querySelectorAll('#notes-list .note-item')].find(el => el.textContent.includes('Note test dinner'));
        ok(item && item.querySelector('.nt-tag') && item.querySelector('.nt-tag').textContent === '#split', 'notes: the Notes page lists it, with its tag set apart');
        ok(!![...document.querySelectorAll('#notes-tags button')].find(b => b.textContent.startsWith('#split')), 'notes: its tag is offered as a filter');
        // a transfer is one item: both rows get the note, and it is listed once
        openNoteModal(g2); await wait(20); $('#note-text').value = 'Rent float'; window.__sb.calls.length = 0; saveNote(); await flushOutbox(); await wait(10);
        ok(state.transactions.filter(x => x.transferGroup === 'tg_note').every(x => x.notes === 'Rent float') && window.__sb.calls.filter(c => c.op === 'update' && c.patch && c.patch.notes === 'Rent float').length === 2,
           'notes: a transfer\'s two rows keep the same note');
        ok([...document.querySelectorAll('#notes-list .note-item')].filter(el => el.textContent.includes('Note test move')).length === 1, 'notes: a transfer is listed once');
        setNotesTag('#split'); await wait(10);
        ok($$('#notes-list .note-item').length >= 1 && [...document.querySelectorAll('#notes-list .note-item')].every(el => el.querySelector('.nt-tag')) && !$('#notes-list').textContent.includes('Rent float'),
           'notes: picking a tag shows only the notes with it');
        setNotesTag('#split'); $('#notes-search').value = 'rent float'; renderNotes();
        ok($$('#notes-list .note-item').length === 1 && $('#notes-count').textContent.startsWith('1 of'), 'notes: search finds a note by its words', $('#notes-count').textContent);
        $('#notes-search').value = ''; renderNotes();
        // on the transaction list the note shows under the row and opens its window
        state.filterMonth = M0; nav('transactions'); clearFilters(); await wait(10);
        const btn = [...document.querySelectorAll('#all-txns button.txn-note')].find(b => b.textContent.includes('Mei owes'));
        ok(!!btn, 'notes: the note shows on its transaction row');
        if (btn) btn.click(); await wait(20);
        ok($('#note-modal').classList.contains('open') && $('#note-text').value === 'Mei owes S$20 #split' && !$('#note-remove').hidden, 'notes: tapping it opens the note to change');
        removeNote(); await wait(10);
        ok(state.transactions.find(x => x.id === u).notes === '' && ![...document.querySelectorAll('#all-txns .txn-note')].some(b => b.textContent.includes('Mei owes')), 'notes: Remove note clears it');
        // typed markup stays text
        openNoteModal(u); $('#note-text').value = '<img src=x onerror="window.__noteXss=1"> #<b>x</b>'; saveNote(); nav('notes'); await wait(20);
        ok(!window.__noteXss && !document.querySelector('#notes-list img') && !document.querySelector('#notes-list .note-item-text b'), 'notes: a note is shown as text, never as markup');
        state.transactions = keepT; state.userId = keepUser; renderAll(); nav('dashboard');
      }

      // ── New version bar and home-screen shortcuts ──
      {
        const bar = $('#update-bar');
        const page = () => { const d = document.documentElement.cloneNode(true); const extra = d.querySelector('#stmt-page-style'); if (extra) extra.parentNode.removeChild(extra); return d.outerHTML; };
        ok(bar.hidden && !isNewVersionText(page()), 'update: this page, fetched again, is not a new version');
        ok(isNewVersionText(page().replace('</style>', '.new-rule{}</style>')), 'update: a page whose styles or script changed is a new version');
        ok(!isNewVersionText('<html><body>Offline</body></html>'), 'update: an error page is not mistaken for a new version');
        _updateReady = true; bar.hidden = false;
        ok(getComputedStyle(bar).display !== 'none' && /New version available/.test(bar.textContent) && $('#update-reload'), 'update: the bar says so, with Reload');
        dismissUpdate();
        ok(bar.hidden, 'update: Later hides it');
        _updateReady = false; _updateDismissed = false;
        const keepUrl = location.pathname + location.search;
        history.replaceState(null, '', location.pathname + location.search + '&add=transfer');
        _launchHandled = false; handleLaunchAction();
        ok($('#txn-modal').classList.contains('open') && $('#tab-transfer').classList.contains('active') && !/add=/.test(location.search),
           'shortcuts: ?add=transfer opens the transfer form, and the address forgets it', location.search);
        closeTxnModal();
        history.replaceState(null, '', keepUrl);
      }

      // ── Amount fields: the figure never runs under its prefix, however long ──
      {
        openTxnModal(); await wait(30);
        const wrap = $('#txn-modal .amount-input-wrap'), pre = wrap.querySelector('.amount-prefix'), box = wrap.querySelector('input');
        const clear = () => { const r = pre.getBoundingClientRect(), b = box.getBoundingClientRect(); return r.right + 2 <= b.left + parseFloat(getComputedStyle(box).paddingLeft); };
        for (const sym of ['$', 'S$', 'RM', 'USDT']) {
          pre.textContent = sym; await wait(20);
          ok(clear(), `amount field: the figure starts after "${sym}"`, `${Math.round(pre.getBoundingClientRect().right)} vs ${Math.round(box.getBoundingClientRect().left + parseFloat(getComputedStyle(box).paddingLeft))}`);
        }
        ok(box.type === 'text' && getComputedStyle($('#budget-amount')).appearance === 'textfield', 'amount field: no spinner arrows');
        updateCurrencyRow(); closeTxnModal(); await wait(20);
      }

      // ── Phone bar: away while scrolling down, back on scrolling up ──
      if (window.innerWidth <= 900) {
        nav('dashboard'); await wait(30);
        const main = $('.main'), bar = $('#bottom-nav');
        const to = async y => { main.scrollTop = y; main.dispatchEvent(new Event('scroll')); await wait(420); };
        await to(0);
        ok(!bar.classList.contains('bnav-hidden'), 'phone bar: shown at the top of the page');
        await to(500);
        ok(main.scrollTop > 100 && bar.classList.contains('bnav-hidden') && bar.getBoundingClientRect().top >= window.innerHeight, 'phone bar: steps out of the way when scrolling down', `${main.scrollTop} ${bar.className} ${Math.round(bar.getBoundingClientRect().top)}`);
        await to(504);
        ok(bar.classList.contains('bnav-hidden'), 'phone bar: a small jiggle leaves it as it is');
        await to(380);
        ok(!bar.classList.contains('bnav-hidden') && bar.getBoundingClientRect().bottom <= window.innerHeight, 'phone bar: comes back on scrolling up');
        await to(700);
        nav('transactions'); await wait(40);
        ok(!bar.classList.contains('bnav-hidden'), 'phone bar: back on moving to another page');
        await to(0); nav('dashboard'); await wait(20);
      }

      // ── Sign-in, create-account and PIN screens: centred, no scrollbar, fit the screen ──
      {
        const ol = $('#login-overlay'), wrap = $('#login-overlay .l-wrap');
        for (const panel of ['login', 'register', 'pinlock']) {
          ol.style.display = 'flex'; showAuthPanel(panel); await wait(20);
          const r = wrap.getBoundingClientRect(), mid = (r.left + r.right) / 2;
          ok(ol.scrollHeight <= ol.clientHeight + 1 && ol.scrollWidth <= ol.clientWidth + 1, `sign-in (${panel}): fits the screen with nothing to scroll`, `${ol.scrollHeight} > ${ol.clientHeight}`);
          ok(Math.abs(mid - window.innerWidth / 2) < 2 && r.top >= 0 && r.bottom <= window.innerHeight + 1, `sign-in (${panel}): centred on the screen`, `${Math.round(mid)} vs ${window.innerWidth / 2}, ${Math.round(r.top)}–${Math.round(r.bottom)}`);
        }
        ok(getComputedStyle(ol).scrollbarWidth === 'none', 'sign-in: never draws a scrollbar');
        showAuthPanel('login'); ol.style.display = 'none';
      }

      // ── Calculation audit: each currency's month worked out here from the raw
      // rows — income, spending per category (less paybacks, Claims apart, a
      // payback bigger than the spending stopping at it), refunds, exchange,
      // net — and found on every screen that shows it.
      {
        const keepMonth = state.filterMonth, keepReview = state.reviewMonth, keepBudCur = state.budgetCur;
        state.filterMonth = M1; state.reviewMonth = M1; renderAll(); await wait(30);
        const r2 = v => Math.round(v * 100) / 100, cur = t => t.currency || state.currency;
        const rows = state.transactions.filter(t => t.date.slice(0, 7) === M1);
        const groups = {};
        state.transactions.forEach(t => { if (t.transferGroup) (groups[t.transferGroup] = groups[t.transferGroup] || []).push(t); });
        const crossLeg = t => t.transferGroup && (groups[t.transferGroup] || []).some(o => o !== t && cur(o) !== cur(t));
        const want = {};
        [...new Set(rows.map(cur))].forEach(c => {
          const mine = rows.filter(t => cur(t) === c), spentBy = {}, backBy = {};
          let inc = 0, xIn = 0, xOut = 0, back = 0;
          mine.forEach(t => {
            if (t.type === 'payback') { if (t.category !== 'Claims') backBy[t.category] = (backBy[t.category] || 0) + t.amount; else back += t.amount; return; }
            if (t.type === 'income' && !t.transferGroup) inc += t.amount;
            else if (t.type === 'expense' && !t.transferGroup) spentBy[t.category] = (spentBy[t.category] || 0) + t.amount;
            else if (crossLeg(t)) { if (t.type === 'expense') xOut += t.amount; else xIn += t.amount; }
          });
          const cats = {};
          // B-39: a category's paybacks come off its spending down to zero, and
          // only what is beyond its spending is a refund in net.
          Object.keys(spentBy).forEach(k => { cats[k] = r2(Math.max(0, spentBy[k] - (backBy[k] || 0))); });
          Object.keys(backBy).forEach(k => { back += Math.max(0, backBy[k] - (spentBy[k] || 0)); });
          const exp = r2(Object.values(cats).reduce((a, v) => a + v, 0));
          want[c] = { inc: r2(inc), exp, xIn: r2(xIn), xOut: r2(xOut), back: r2(back), cats, net: r2(inc - exp + xIn - xOut + back) };
        });
        const curs = Object.keys(want);
        ok(curs.length >= 2, 'audit: the test book has more than one currency this month', curs.join());
        // Dashboard: each currency's net on the balance board.
        nav('dashboard'); await wait(30);
        const heroNet = c => { const card = $$('.hero-cur-card').find(k => k.querySelector('.hero-cur-code').textContent.trim() === c); return card ? card.querySelector('.hero-cur-net').textContent.trim() : ($('.hero-single-net') || {}).textContent; };
        curs.forEach(c => ok(heroNet(c) === fmtSigned(want[c].net, c), `audit ${c}: dashboard net = income − spent ± exchange + refunds`, `${heroNet(c)} vs ${fmtSigned(want[c].net, c)}`));
        // Dashboard: average a day = spent ÷ the days of the month.
        const days = pfmtDaysInMonth(M1), avgText = $('#kpi-avg-daily').textContent;
        curs.forEach(c => ok(!want[c].exp || avgText.includes(fmtWithCur(want[c].exp / days, c)), `audit ${c}: average spent a day = spent ÷ ${days} days`, avgText));
        // Dashboard: savings rate = (income − spent) ÷ income.
        const srText = $('#kpi-savings-rate').textContent;
        curs.forEach(c => { const w = want[c]; if (w.inc > 0 && w.exp <= w.inc * 2) ok(srText.includes(((w.inc - w.exp) / w.inc * 100).toFixed(1) + '%'), `audit ${c}: savings rate = (income − spent) ÷ income`, srText); });
        // Dashboard: the insight's month of spending is the same spent.
        const home = curs.includes(state.currency) ? state.currency : curs[0];
        ok(!want[home].exp || $('#insight-strip').textContent.includes(fmtWithCur(want[home].exp, home)), `audit ${home}: the insight's spending is the month's spent`, $('#insight-strip').textContent.slice(0, 160));
        // Pro cash flow: the month's income and spending.
        const fl = ($('.pro-flow svg') || { getAttribute: () => '' }).getAttribute('aria-label') || '', pc = proCur();
        ok(!want[pc] || !(want[pc].inc || want[pc].exp) || (fl.includes(`income ${fmtWithCur(want[pc].inc, pc)}`) && fl.includes(`spending ${fmtWithCur(want[pc].exp, pc)}`)), `audit ${pc}: cash flow shows the month's income and spending`, fl);
        // Analytics: the Monthly Review row and every category row.
        nav('analytics'); await wait(40);
        curs.forEach(c => {
          const tr = $$('#review-summary .rv-table tbody tr').find(r => r.querySelector('th').textContent.trim() === c);
          const cell = l => tr && (tr.querySelector(`td[data-l="${l}"]`) || {}).textContent;
          const w = want[c];
          ok(tr && cell('Spent') === (w.exp ? fmtWithCur(w.exp, c) : '–') && cell('Net') === fmtSigned(w.net, c) && cell(t('lbl_income')) === (w.inc ? fmtWithCur(w.inc, c) : '–'),
             `audit ${c}: Monthly Review income, spent and net`, tr && tr.textContent.replace(/\s+/g, ' '));
          const shown = {};
          $$(`#analytics-chart .review-row[data-cur="${c}"]`).forEach(r => { shown[r.dataset.cat] = r.querySelector('.review-amt').textContent.trim(); });
          const bad = Object.keys(w.cats).filter(k => shown[k] !== fmtWithCur(w.cats[k], c));
          ok(!bad.length && Object.keys(shown).length === Object.keys(w.cats).length, `audit ${c}: every category on Analytics is its spending less its paybacks`, bad.map(k => `${k}: ${shown[k]} vs ${fmtWithCur(w.cats[k], c)}`).join('; '));
        });
        // Budgets: each budget's "spent of" is its category's spending.
        nav('budgets'); await wait(20);
        for (const c of curs) {
          state.budgetCur = c; renderBudgets(); await wait(10);
          state.budgets.filter(b => (b.currency || state.currency) === c).forEach(b => {
            const card = $$('#budget-list .budget-item').find(el => el.textContent.includes(b.category));
            const spent = want[c].cats[b.category] || 0;
            ok(card && card.textContent.includes(`${fmtSigned(spent, c)} ${t('budget_spent_of')}`), `audit ${c}: the ${b.category} budget has spent ${fmtWithCur(spent, c)}`, card && card.textContent.replace(/\s+/g, ' ').slice(0, 120));
          });
        }
        state.filterMonth = keepMonth; state.reviewMonth = keepReview; state.budgetCur = keepBudCur; renderAll(); nav('dashboard'); await wait(20);
      }

      // ── Pro: the overview panels and status bar; the palette and shortcuts ──
      {
        const keepTheme = state.theme, keepMask = state.balancesMasked, keepNotes = (state.notes || []).slice(), keepRange = state.proRange, keepMonth = state.filterMonth;
        const shownEl = el => !!el && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0;
        setTheme('light'); nav('dashboard'); await wait(20);
        ok(shownEl($('#pro-overview')) && $$('#pro-overview .pro-panel').length === 5 && (window.innerWidth <= 900 || shownEl($('#pro-status'))) && $('#insight-strip .insight-strip'),
           'every theme: Ledger shows the same overview panels, insights and status bar');
        // Only the look changes: the dashboard says exactly the same in every theme.
        const dashText = () => $('#view-dashboard').textContent.replace(/\s+/g, ' ').trim();
        const base = dashText(), differ = [];
        for (const th of ['dark', 'nebula', 'aurora', 'pro', 'pro-light', 'command', 'auto']) {
          setTheme(th); await wait(30); nav('dashboard'); await wait(30);
          if (dashText() !== base) differ.push(th);
        }
        ok(!differ.length && base.length > 500, 'every theme: the dashboard\'s figures, charts and insights are identical in all eight themes', differ.join(', '));
        setTheme('light'); await wait(20); nav('dashboard'); await wait(20);
        state.balancesMasked = false;
        setTheme('pro'); await wait(30); nav('dashboard'); await wait(30);
        ok(shownEl($('#pro-overview')) && $$('#pro-overview .pro-panel').length === 5, 'pro: the overview has its five panels', $$('#pro-overview .pro-panel').length);
        const cur = proCur(), month = state.filterMonth, today = localDateStr();
        // Net worth: each account's balance at the month end, added up here.
        const endMonth = month < today.slice(0, 7) ? month : today.slice(0, 7);
        const nwHere = Math.round(state.accounts.filter(a => (a.currency || state.currency) === cur).reduce((sum, a) => sum + balanceOn(a, monthEndDate(endMonth)), 0) * 100) / 100;
        ok($('#pro-nw-now').textContent === fmtSigned(nwHere, cur), 'pro: net worth is every account in the currency at the month end', `${$('#pro-nw-now').textContent} vs ${fmtSigned(nwHere, cur)}`);
        // Budget pace: the budgets against what the Budgets page says each has spent.
        const mineB = state.budgets.filter(b => (b.currency || state.currency) === cur);
        if (mineB.length && month < today.slice(0, 7)) {
          const total = mineB.reduce((sum, b) => sum + pfmtBudgetLimit(b, state.transactions, month, state.currency), 0);
          const spent = [...new Set(mineB.map(b => b.category))].reduce((sum, cat) => sum + getBudgetSpent(cat, cur, month), 0);
          const diff = Math.round((total - spent) * 100) / 100;
          ok($('#pro-pace-chip').textContent === `${fmtWithCur(Math.abs(diff), cur)} ${diff >= 0 ? 'under' : 'over'} pace`, 'pro: budget pace for a past month is the budgets less what they spent', $('#pro-pace-chip').textContent);
        }
        // Cash flow: the month in view says the Monthly Review's income and spending.
        const st = curStats(cur, getMonthTxns(month), month), flowLabel = ($('.pro-flow svg') || { getAttribute: () => '' }).getAttribute('aria-label') || '';
        ok(!(st.inc || st.exp) || (flowLabel.includes(`income ${fmtWithCur(st.inc, cur)}`) && flowLabel.includes(`spending ${fmtWithCur(st.exp, cur)}`)), 'pro: cash flow agrees with the Monthly Review', flowLabel);
        // Range: 3 months is three month ends.
        $$('.pro-seg button').find(b => b.textContent === '3M').click(); await wait(20);
        ok(state.proRange === '3M' && $$('.pro-nw .pc-hit').length === 3 && $$('.pro-seg button').find(b => b.textContent === '3M').getAttribute('aria-pressed') === 'true', 'pro: a range button redraws net worth over that many months');
        // Hidden balances stay hidden here too.
        state.balancesMasked = true; renderProOverview();
        ok($('#pro-nw-now').textContent === '••••' && !$('.pro-nw .pc-tick'), 'pro: hidden balances hide net worth and its axis');
        state.balancesMasked = false;
        // Next 14 days: a note due tomorrow, with what it will take out.
        const tomorrow = localDateStr(new Date(Date.now() + 86400000));
        state.notes = keepNotes.concat([{ id: 'pro-note', text: 'Pay the plumber', amount: 42, currency: cur, dueDate: tomorrow, kind: 'expense' }]);
        renderProOverview();
        const nextText = $('.pro-next').textContent, dueNow = upcomingDue(upcomingItems(state.bills || [], state.transactions, state.notes, today, state.currency, 14));
        ok(/Pay the plumber/.test(nextText) && /Note/.test(nextText) && Object.entries(dueNow).every(([cc, v]) => $('#pro-next-due').textContent.includes(fmtWithCur(v, cc))) && dueNow[cur] >= 42,
           'pro: next 14 days lists a dated note and adds it to what is due', $('#pro-next-due').textContent);
        state.notes = keepNotes; renderProOverview();
        // The status bar
        renderProStatus();
        ok((window.innerWidth > 900 ? shownEl($('#pro-status')) : !shownEl($('#pro-status'))) && /transactions? in /.test($('#pro-status').textContent) && /backup/i.test($('#pro-status').textContent),
           'pro: the status bar shows saving, backup and this month (on a computer; a phone has no room for it)', $('#pro-status').textContent);

        // Command palette: Ctrl K opens it from anywhere.
        const key = (k, o = {}, target = document.body) => target.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));
        const typeIn = async q => { const box = $('#cmdk-input'); box.value = q; box.dispatchEvent(new Event('input', { bubbles: true })); await wait(10); };
        key('k', { ctrlKey: true }); await wait(30);
        ok($('#cmdk-modal').classList.contains('open') && document.activeElement === $('#cmdk-input') && $$('#cmdk-list [role="option"]').length > 5,
           'palette: Ctrl K opens it with the field focused, listing actions and pages');
        const wet = state.transactions.find(t => !t.transferGroup && /Wet market/.test(t.description || ''));
        await typeIn('wet market');
        const first = $('#cmdk-list [role="option"]');
        ok(first && /Wet market/.test(first.textContent) && first.getAttribute('aria-selected') === 'true' && $('#cmdk-input').getAttribute('aria-activedescendant') === first.id,
           'palette: typing finds transactions by the Transactions page search, first one chosen', first && first.textContent);
        key('Enter', {}, $('#cmdk-input')); await wait(40);
        ok(!$('#cmdk-modal').classList.contains('open') && $('#txn-modal').classList.contains('open') && (!wet || $('#txn-desc').value === wet.description), 'palette: Enter opens the transaction');
        closeTxnModal(); await wait(20);
        key('k', { ctrlKey: true }); await wait(20);
        await typeIn('go to budg');
        ok($$('#cmdk-list [role="option"]').length === 1 && /Go to Budgets/.test($('#cmdk-list').textContent), 'palette: actions and pages match by name');
        key('Enter', {}, $('#cmdk-input')); await wait(30);
        ok(activeViewName() === 'budgets', 'palette: Enter on a page goes there');
        key('k', { ctrlKey: true }); await wait(20);
        await typeIn('add');
        key('ArrowDown', {}, $('#cmdk-input')); await wait(10);
        const sel = $('#cmdk-list .cmdk-item.sel');
        ok(sel && /Add income/.test(sel.textContent) && sel.getAttribute('aria-selected') === 'true', 'palette: the arrow keys move the choice', sel && sel.textContent);
        key('Escape'); await wait(20);
        ok(!$('#cmdk-modal').classList.contains('open'), 'palette: Esc closes it');
        key('k', { ctrlKey: true }); await wait(20);
        await typeIn('grab');
        key('Enter', { shiftKey: true }, $('#cmdk-input')); await wait(40);
        ok(activeViewName() === 'transactions' && $('#search-input').value === 'grab' && $('#filter-period').value === 'all', 'palette: Shift Enter shows every matching transaction');
        $('#search-input').value = ''; $('#filter-period').value = ''; renderTransactions();

        // Keyboard shortcuts
        document.activeElement && document.activeElement.blur && document.activeElement.blur();
        for (const [k, type] of [['e', 'expense'], ['i', 'income'], ['t', 'transfer']]) {
          key(k); await wait(30);
          ok($('#txn-modal').classList.contains('open') && state.currentType === type, `shortcuts: ${k.toUpperCase()} opens the form for ${type}`, state.currentType);
          closeTxnModal(); await wait(20);
        }
        $('#search-input').focus(); key('e', {}, $('#search-input')); await wait(20);
        ok(!$('#txn-modal').classList.contains('open'), 'shortcuts: never while typing in a field');
        $('#search-input').blur();
        const m0 = state.filterMonth;
        key('['); await wait(20);
        ok(state.filterMonth === prevMonthKey(m0), 'shortcuts: [ goes to the month before');
        key(']'); await wait(20);
        ok(state.filterMonth === m0, 'shortcuts: ] comes back');
        key('g'); key('a'); await wait(30);
        ok(activeViewName() === 'analytics', 'shortcuts: G then A goes to Analytics');
        const masked0 = !!state.balancesMasked;
        key('h'); await wait(20);
        ok(!!state.balancesMasked === !masked0, 'shortcuts: H hides or shows balances');
        state.balancesMasked = masked0; saveState();
        key('?'); await wait(30);
        ok($('#keys-modal').classList.contains('open') && /Keyboard shortcuts/.test($('#keys-modal').textContent), 'shortcuts: ? lists them');
        key('e'); await wait(20);
        ok(!$('#txn-modal').classList.contains('open'), 'shortcuts: never over an open window');
        key('Escape'); await wait(20);
        ok(!$('#keys-modal').classList.contains('open'), 'shortcuts: Esc closes the list');

        state.proRange = keepRange; state.filterMonth = keepMonth; state.balancesMasked = keepMask;
        setTheme(keepTheme); await wait(20); nav('dashboard'); await wait(10);
      }

      // ── Investment returns, repeat suggestions, better search, wall ──
      {
        const keepT = state.transactions.slice(), keepMask = state.balancesMasked;
        const today = localDateStr(), m0 = today.slice(0, 7);
        // Returns: a gain recorded this month on a market account shows on the Accounts page.
        const keepA = state.accounts.slice();
        let market = state.accounts.find(isMarketAccount);
        if (!market) { market = { id: 'ret-acc', name: 'Test Broker', type: 'Investment', currency: 'SGD', balance: 1000, icon: '📈' }; state.accounts.push(market); }
        state.balancesMasked = false;
        state.transactions.push({ id: 'ret-gain', type: 'income', amount: 42, description: 'Market gain', category: GAIN_LOSS_CATEGORY, account: market.name,
          date: today, currency: market.currency || state.currency, notes: '', created: today + 'T09:00:00Z' });
        nav('accounts'); await wait(10);
        const rows = investmentReturns(today), mine = rows.find(r => r.acc === market);
        const tr = [...document.querySelectorAll('#returns-body tbody tr')].find(el => el.textContent.includes(market.name));
        ok(!$('#returns-panel').hidden && $$('#returns-body tbody tr:not(.ret-group)').length === state.accounts.filter(isMarketAccount).length,
           'returns: the panel lists every investment and crypto account');
        ok(mine && mine.month !== null && tr && tr.textContent.includes((mine.month > 0 ? '+' : '−') + Math.abs(mine.month * 100).toFixed(1) + '%') && tr.textContent.includes(fmtSigned(mine.value, mine.cur)),
           'returns: this month\'s return and the value show on the account\'s row', tr && tr.textContent);
        // Grouped by currency: home first, then A–Z; arranged order within each;
        // a heading per currency with what its accounts hold together.
        const keepA2 = state.accounts.slice();
        state.accounts.push({ id: 'ret-u1', name: 'Zeta Broker', type: 'Investment', currency: 'USD', balance: 100, icon: '📈' },
                            { id: 'ret-m1', name: 'Alpha Trade', type: 'Investment', currency: 'MYR', balance: 2500, icon: '📈' },
                            { id: 'ret-u2', name: 'Able Coins', type: 'Crypto', currency: 'USD', balance: 50.25, icon: '🪙' });
        renderAccounts(); await wait(10);
        const gr = investmentReturns(today), curOrder = [...new Set(gr.map(r => r.cur))];
        const wantCurs = curOrder.slice().sort((x, y) => (y === state.currency) - (x === state.currency) || x.localeCompare(y));
        const contiguous = gr.every((r, i) => i === 0 || r.cur === gr[i - 1].cur || !gr.slice(0, i).some(q => q.cur === r.cur));
        const arranged = orderAccounts(state.accounts.filter(isMarketAccount));
        const withinKept = curOrder.every(cur => gr.filter(r => r.cur === cur).map(r => r.acc.id).join() === arranged.filter(a => (a.currency || state.currency) === cur).map(a => a.id).join());
        ok(curOrder.join() === wantCurs.join() && curOrder[0] === state.currency && contiguous && withinKept,
           'returns: sorted by currency, home currency first, arranged order within each', curOrder.join());
        const heads = $$('#returns-body tr.ret-group');
        const headCur = h => h.querySelector('th').childNodes[0].textContent;
        const domRows = $$('#returns-body tbody tr:not(.ret-group)').map(el => el.querySelector('td').childNodes[0].textContent);
        ok(heads.length === curOrder.length && heads.every((h, i) => headCur(h) === curOrder[i]) && domRows.join('|') === gr.map(r => r.acc.name).join('|'),
           'returns: one heading per currency, rows on screen in the same order');
        const usdTotal = Math.round(gr.filter(r => r.cur === 'USD').reduce((sum, r) => sum + r.value, 0) * 100) / 100;
        const usdHead = heads.find(h => headCur(h) === 'USD');
        ok(usdHead && usdHead.querySelector('.ret-group-total').textContent === fmtSigned(usdTotal, 'USD') && usdHead.querySelector('th small').textContent === `${gr.filter(r => r.cur === 'USD').length} accounts`,
           'returns: each heading shows what that currency\'s accounts hold together', usdHead && usdHead.textContent);
        state.balancesMasked = true; renderAccounts();
        const maskedText = document.querySelector('#returns-body').textContent;
        ok(!maskedText.includes(fmtSigned(mine.value, mine.cur)) && !maskedText.includes(fmtSigned(usdTotal, 'USD')) && /••••/.test(maskedText),
           'returns: hidden balances stay hidden here too, totals included');
        state.balancesMasked = false;
        state.accounts = keepA2;
        // Repeat suggestions: three months of the same gym fee, typed by hand.
        const ago = n => { let m = m0; for (let i = 0; i < n; i++) m = prevMonthKey(m); return m; };
        const rep = (id, mk, desc, amount) => state.transactions.push({ id, type: 'expense', amount, description: desc, category: 'Sport', account: 'DBS Checking',
          date: `${mk}-02`, currency: 'SGD', notes: '', created: `${mk}-02T08:00:00Z` });
        [2, 1, 0].forEach(n => { rep('rep-gym-' + n, ago(n), 'Gym membership', 88); rep('rep-ph-' + n, ago(n), 'Phone plan', 30); });
        nav('transactions'); await wait(10);
        const card = $('#repeat-suggest');
        ok(/You enter these every month/.test(card.textContent) && /Gym membership/.test(card.textContent) && /Repeat on the 2nd/.test(card.textContent),
           'repeat: three months of the same entry is offered to repeat', card.textContent.slice(0, 200));
        const items = $$('#repeat-suggest .rs-item'), gymIdx = items.findIndex(el => el.textContent.includes('Gym membership'));
        items[gymIdx].querySelector('.btn-jade').click(); await wait(20);
        const gym = state.transactions.find(t => t.id === 'rep-gym-0');
        ok(gym.isRecurring && gym.recurringFrequency === 'monthly' && gym.nextRunDate === recurNextAfter(gym.date, 'monthly', today),
           'repeat: accepting makes the latest one repeat monthly, from the next one after today', JSON.stringify({ r: gym.isRecurring, f: gym.recurringFrequency, n: gym.nextRunDate }));
        ok(!/Gym membership/.test($('#repeat-suggest').textContent), 'repeat: once repeating, it is no longer offered');
        const ph = $$('#repeat-suggest .rs-item').find(el => el.textContent.includes('Phone plan'));
        ph.querySelector('.btn-ghost').click(); await wait(10);
        ok(!/Phone plan/.test($('#repeat-suggest').textContent) && (state.repeatDismissed || []).some(k => k.includes('phone plan'))
           && JSON.parse(localStorage.getItem(LS_KEY) || '{}').repeatDismissed.some(k => k.includes('phone plan')), 'repeat: Not now hides it, and is remembered on this device');
        state.repeatDismissed = [];
        // Better search: a year, the last 3 months, a date range, amounts.
        clearFilters();
        const countShown = () => { const s = $('#all-txns .search-summary'); return s ? parseInt(s.textContent, 10) : -1; };
        const byDayCount = list => { const by = {}; list.forEach(t => (by[t.date] = by[t.date] || []).push(t)); return Object.values(by).reduce((n, d) => n + collapseTransfers(d).length, 0); };
        $('#filter-period').value = 'year'; renderTransactions();
        ok($('#month-nav-bar').classList.contains('inactive') && !$('#month-nav-off').hidden && /pick This Month/.test($('#month-nav-off').textContent),
           'search: with another period, the month bar says it is off rather than looking live');
        ok(countShown() === byDayCount(state.transactions.filter(t => t.date.startsWith(today.slice(0, 4)))) && $('#all-txns .search-summary').textContent.includes('in ' + today.slice(0, 4)),
           'search: This Year shows every entry this year, and says so', $('#all-txns .search-summary') && $('#all-txns .search-summary').textContent);
        $('#filter-period').value = '3m'; renderTransactions();
        const since = prevMonthKey(prevMonthKey(m0)) + '-01';
        ok(countShown() === byDayCount(state.transactions.filter(t => t.date >= since && t.date <= today)), 'search: Last 3 Months is this month and the two before');
        $('#filter-period').value = 'range'; renderTransactions();
        ok(!$('#filter-range').hidden, 'search: Date Range shows the two dates');
        const someDay = state.transactions.find(t => !t.transferGroup).date;
        $('#filter-from').value = someDay; $('#filter-to').value = someDay; renderTransactions();
        ok(countShown() === byDayCount(state.transactions.filter(t => t.date === someDay)), 'search: a date range of one day shows that day only');
        $('#filter-period').value = 'all'; $('#filter-min').value = '100'; $('#filter-max').value = '500'; renderTransactions();
        ok(countShown() === byDayCount(state.transactions.filter(t => t.amount >= 100 && t.amount <= 500)), 'search: Min and Max amount narrow it to amounts in between');
        // Saved searches
        ok(getComputedStyle($('#save-search-btn')).display !== 'none', 'search: Save this search appears once a filter is set');
        startSaveSearch(); $('#save-search-name').value = 'Mid-size spends'; saveSearch();
        ok($$('#saved-searches .ss-chip').length === 1 && /Mid-size spends/.test($('#saved-searches').textContent), 'search: a search can be saved with a name');
        clearFilters();
        ok($('#filter-min').value === '' && $('#filter-period').value === '', 'search: Clear empties the new filters too');
        $('#saved-searches .ss-chip button').click();
        ok($('#filter-min').value === '100' && $('#filter-max').value === '500' && $('#filter-period').value === 'all', 'search: tapping a saved search puts every filter back');
        $('#saved-searches .ss-del').click();
        ok(!$$('#saved-searches .ss-chip').length && !(state.savedSearches || []).length, 'search: ✕ deletes a saved search');
        clearFilters();
        // Wall display
        openWall(); await wait(20);
        const worth = {}; state.accounts.forEach(a => { const c = a.currency || state.currency; worth[c] = r2((worth[c] || 0) + balanceOn(a, today)); });
        ok($('#wall-modal').classList.contains('open') && $$('#wall-grid .wt').length === 8 && /^\d\d:\d\d:\d\d$/.test($('#wall-clock').textContent),
           'wall: opens full screen with its eight tiles and a running clock', $$('#wall-grid .wt').length);
        ok($('#wall-grid .wt').textContent.includes(fmtSigned(worth[state.currency], state.currency)), 'wall: net worth in the home currency is every account added up');
        toggleWallMask();
        ok(/••••/.test($('#wall-grid').textContent) && !$('#wall-grid .wt').textContent.includes(fmtSigned(worth[state.currency], state.currency)) && $('#wall-mask').getAttribute('aria-pressed') === 'true',
           'wall: Hide amounts hides every figure');
        toggleWallMask();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await wait(10);
        ok(!$('#wall-modal').classList.contains('open') && _wallTick === null, 'wall: Escape closes it and stops its clock');
        state.transactions = keepT; state.accounts = keepA; state.balancesMasked = keepMask; renderAll();
      }

      // ── Design tweaks: a lighter list, a shorter form, settings in groups ──
      {
        const shown = el => !!el && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0;
        const phone = innerWidth <= 600;
        nav('transactions'); await wait(10);
        const row = $('#all-txns .txn-row[data-tid]');
        const acts = [...row.querySelectorAll('.txn-actions .icon-btn')];
        ok(acts.every(b => b.querySelector('.line-ico')) && !/[↻✏🗑]/.test(row.querySelector('.txn-actions').textContent),
           'design: row actions are line icons, not emoji');
        ok(phone ? acts.filter(shown).length === 1 && shown(row.querySelector('.icon-btn.more')) : acts.filter(shown).length === 3 && !shown(row.querySelector('.icon-btn.more')),
           phone ? 'design: on a phone a row shows one ⋯ button' : 'design: on a wide screen a row shows its three actions');
        openTxnSheet(row.dataset.tid);
        const sheet = $('#txn-sheet');
        ok(sheet.classList.contains('open') && $$('#sheet-acts .sheet-btn').length >= 4 && /Edit/.test(sheet.textContent) && /Delete/.test(sheet.textContent),
           'design: ⋯ opens the row\'s actions: again today, edit, note, delete');
        $$('#sheet-acts .sheet-btn').find(b => /^Edit$/.test(b.textContent.trim())).click(); await wait(10);
        ok(!sheet.classList.contains('open') && $('#txn-modal').classList.contains('open') && $('#txn-edit-id').value === row.dataset.tid, 'design: an action from the list closes it and does the job');
        closeTxnModal();
        if (phone) {
          row.querySelector('.txn-name').click(); await wait(10);
          ok(sheet.classList.contains('open'), 'design: on a phone, tapping the row itself opens its actions');
          closeTxnSheet();
        }
        // The add form: currency follows the account; the rest under More options.
        openTxnModal(); setType('expense', $('#tab-expense'));
        const acc = state.accounts.find(a => (a.currency || state.currency) === 'MYR') || state.accounts[0];
        setSelectVal('txn-account', acc.name); $('#txn-account').dispatchEvent(new Event('change'));
        ok(!shown($('#txn-currency-group')) && $('#txn-currency').value === (acc.currency || state.currency) && $('#txn-modal .amount-prefix').textContent === (CUR_SYM[acc.currency || state.currency] || acc.currency).trim(),
           'design: the currency follows the account and shows in the amount box, no picker', $('#txn-modal .amount-prefix').textContent);
        ok(!$('#txn-more').open && /note, repeat/.test($('#txn-more-sub').textContent), 'design: notes, repeat, owed and receipt wait under More options');
        closeTxnModal();
        const noted = state.transactions.find(t => t.notes && !t.transferGroup);
        if (noted) { openTxnModal(noted.id); ok($('#txn-more').open && /note/.test($('#txn-more-sub').textContent), 'design: editing a row with a note opens More options'); closeTxnModal(); }
        // Settings in groups
        nav('settings'); await wait(10);
        const visible = () => $$('#view-settings .settings-section').filter(shown).map(s => (s.querySelector('h3') || {}).textContent);
        // v2.9: six tabs; Apple Watch & Shortcuts shows only when signed in (the seed is signed out).
        ok($$('#view-settings .set-tab').length === 6 && $$('#view-settings .set-tab').filter(shown).length === 5 && $('#set-tab-watch').hidden &&
           $('#view-settings .set-tab.active').dataset.group === 'account' && visible().length >= 2 && !visible().includes('App Lock'),
           'design: Settings opens on Account, one group at a time (signed out: no Apple Watch tab)', visible().join(', '));
        setSettingsGroup('security');
        ok(visible().includes('App Lock') && visible().includes('Change Password') && !visible().includes('Appearance') && $('#view-settings .set-tab[data-group="security"]').getAttribute('aria-selected') === 'true',
           'design: Security holds the PIN lock and password', visible().join(', '));
        setSettingsGroup('prefs');
        ok(visible().includes('Appearance'), 'design: Preferences holds the theme');
        const all = $$('#view-settings .settings-section').length, seen = new Set();
        ['account', 'prefs', 'alerts', 'watch', 'data', 'security'].forEach(g => { setSettingsGroup(g); $$('#view-settings .settings-section').filter(shown).forEach(s => seen.add(s)); });
        ok(seen.size === all, 'design: every settings section is under one of the tabs', `${seen.size} of ${all}`);
        setSettingsGroup('account');
        // The balance card: no "— · —" for a currency with nothing in or out.
        nav('dashboard'); await wait(10);
        ok(!/—\s*·\s*—/.test($('.balance-hero').textContent), 'design: the balance card leaves out empty money-in and money-out');
      }

      // ── My notes: things to pay, collect or record later ──
      {
        const keepT = state.transactions.slice(), keepN = (state.notes || []).slice(), keepUser = state.userId, keepSync = state.notesSynced;
        state.notes = []; state.userId = 'test-user'; state.notesSynced = true; state.outbox = []; window.__sb.calls.length = 0;
        const today = localDateStr();
        nav('notes'); await wait(10);
        ok(!$('#notes-plan-pane').hidden && $('#notes-txn-pane').hidden && $('#notes-tab-plan').getAttribute('aria-selected') === 'true', 'my notes: the Notes page opens on My notes');
        ok(/No notes yet/.test($('#plan-list').textContent), 'my notes: an empty notepad says what it is for');
        // Write one with an amount and a date, one plain.
        $('#plan-text').value = 'Pay rental 500 and 600 for Oct'; $('#plan-kind').value = 'expense'; $('#plan-amount').value = '1100'; $('#plan-currency').value = 'SGD'; $('#plan-date').value = addDaysStr(today, 2);
        savePlanNote(); await wait(20);
        $('#plan-text').value = 'Ask Mei about the dinner split'; savePlanNote(); await wait(20);
        $('#plan-text').value = 'Renew road tax'; $('#plan-kind').value = 'expense'; $('#plan-amount').value = '230'; $('#plan-date').value = addDaysStr(today, -1); savePlanNote(); await wait(20);
        const rent = state.notes.find(n => /rental/.test(n.text));
        ok(state.notes.length === 3 && rent.amount === 1100 && rent.kind === 'expense' && rent.dueDate === addDaysStr(today, 2) && !rent.doneAt,
           'my notes: a note keeps its words, what it is, the amount and the date', JSON.stringify(rent));
        const ups = window.__sb.calls.filter(c => c.table === 'notes' && c.op === 'upsert');
        ok(ups.length >= 3 && [].concat(...ups.map(c => [].concat(c.row))).some(r => r.body === 'Pay rental 500 and 600 for Oct' && r.amount === 1100 && r.due_date === addDaysStr(today, 2) && r.kind === 'expense'),
           'my notes: each note is sent to your account', JSON.stringify(ups.map(c => c.row)).slice(0, 300));
        const groups = $$('#plan-list .plan-group').map(g => g.textContent);
        ok(groups.join('|') === 'Overdue|Coming up|Any time' && /Renew road tax/.test($('#plan-list').textContent), 'my notes: grouped as overdue, coming up and any time', groups.join('|'));
        ok(/In 2 days/.test($('#plan-list').textContent) && /Yesterday/.test($('#plan-list').textContent) && $('#plan-list').textContent.includes('S$1,100.00'),
           'my notes: each shows when, and how much');
        ok(/1 overdue/.test($('#plan-count').textContent), 'my notes: the count says what is overdue', $('#plan-count').textContent);
        // The dashboard shows what is due within three days.
        nav('dashboard'); await wait(10);
        ok(/Notes coming up/.test($('#plan-due').textContent) && /Renew road tax/.test($('#plan-due').textContent) && /rental/.test($('#plan-due').textContent) && !/Ask Mei/.test($('#plan-due').textContent),
           'my notes: the dashboard lists notes due within three days, and overdue ones');
        // Record it: the add form filled in; saving marks the note done.
        nav('notes'); await wait(10);
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        recordPlanNote(rent.id);
        ok($('#txn-modal').classList.contains('open') && $('#tab-expense').classList.contains('active') && Number($('#txn-amount').value) === 1100 && $('#txn-desc').value === 'Pay rental 500 and 600 for Oct',
           'my notes: Record it opens the add form filled in from the note');
        await wait(200);                       // after the dialogs' focus fallback (150 ms), as a real tap would see it
        ok(document.activeElement !== $('#txn-amount'), 'D-26: with the note\'s amount filled in, Record it keeps the keyboard down (still, 200 ms later)', document.activeElement && document.activeElement.id);
        await saveTransaction(); await wait(30);
        const made = state.transactions.find(t => t.description === 'Pay rental 500 and 600 for Oct');
        ok(made && rent.doneAt && rent.txnId === made.id, 'my notes: saving it records the transaction and marks the note done', JSON.stringify({ done: rent.doneAt, txn: rent.txnId }));
        ok(/Done/.test($('#plan-list').textContent) && $('#plan-list .plan-item.done'), 'my notes: a done note moves to Done');
        // Cancelling Record it leaves the note open.
        const tax = state.notes.find(n => /road tax/.test(n.text));
        recordPlanNote(tax.id); closeTxnModal(); openTxnModal(); closeTxnModal();
        ok(!tax.doneAt && _recordingNote === null, 'my notes: closing the form without saving leaves the note to do');
        // Edit, done by hand, delete.
        editPlanNote(tax.id);
        ok($('#plan-text').value === 'Renew road tax' && $('#plan-save').textContent === 'Save changes' && !$('#plan-cancel').hidden, 'my notes: Edit puts the note back in the box');
        $('#plan-amount').value = '245'; savePlanNote(); await wait(10);
        ok(tax.amount === 245 && state.notes.length === 3 && $('#plan-save').textContent === 'Add note', 'my notes: saving an edit changes that note, not a new one');
        togglePlanDone(tax.id);
        ok(!!tax.doneAt, 'my notes: Done marks it done by hand');
        togglePlanDone(tax.id);
        ok(!tax.doneAt, 'my notes: Not done reopens it');
        const keepConfirm = window.showConfirm; window.showConfirm = async () => true;
        window.__sb.calls.length = 0;
        await deletePlanNote(tax.id); await wait(20);
        window.showConfirm = keepConfirm;
        ok(!state.notes.includes(tax) && window.__sb.calls.some(c => c.table === 'notes' && c.op === 'delete'), 'my notes: Delete removes it here and on your account');
        // Before migration 008: kept on this device, nothing sent, and shared once the table appears.
        state.notesSynced = false; window.__sb.calls.length = 0;
        $('#plan-text').value = 'Written before the update'; savePlanNote(); await wait(10);
        ok(!window.__sb.calls.some(c => c.table === 'notes') && /kept on this device/.test($('#plan-sync-hint').textContent) && JSON.parse(localStorage.getItem(LS_KEY)).notes.some(n => n.text === 'Written before the update'),
           'my notes: before update 008 they are kept on this device, and say so');
        const localOnly = state.notes.slice();
        window.__sb.calls.length = 0;
        applyLoadedNotes({ data: [], error: null }, localOnly);
        await flushOutbox(); await wait(10);
        ok(state.notesSynced && state.notes.some(n => n.text === 'Written before the update') && window.__sb.calls.some(c => c.table === 'notes' && [].concat(c.row || []).some(r => r.body === 'Written before the update')),
           'my notes: once the notes table exists, notes written before it are sent, once');
        // B-22: only a missing table (PGRST205 or 42P01) turns notes sync off;
        // a 500 is one bad request and leaves sync and the notes as they were.
        applyLoadedNotes({ data: null, error: { code: '500', message: 'Internal server error' } }, state.notes);
        ok(state.notesSynced && state.notes.length === localOnly.length, 'my notes: a server error leaves notes sync on and the notes as they were');
        applyLoadedNotes({ data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.notes' in the schema cache" } }, state.notes);
        ok(!state.notesSynced && state.notes.length === localOnly.length, 'my notes: a missing notes table keeps the notes on this device rather than failing the load');
        // The other tab is still there.
        setNotesTab('txn');
        ok($('#notes-plan-pane').hidden && !$('#notes-txn-pane').hidden, 'my notes: On transactions shows the notes written on transactions');
        setNotesTab('plan');
        state.transactions = keepT; state.notes = keepN; state.userId = keepUser; state.notesSynced = keepSync; state.outbox = [];
        renderAll();
      }

      // ── Money owed, receipt photos, saved searches on every device (008) ──
      {
        const keepT = state.transactions.slice(), keepUser = state.userId, keepSync = state.txnExtrasSynced, keepPrefSync = state.prefExtrasSynced;
        state.userId = 'test-user'; state.txnExtrasSynced = true; state.outbox = []; window.__sb.calls.length = 0;
        const today = localDateStr();
        // Someone will pay me back
        nav('dashboard'); openTxnModal(); setType('expense', $('#tab-expense'));
        ok(getComputedStyle($('#txn-owed-group')).display !== 'none' && $('#txn-owed-by').hidden, 'owed: an expense offers "Someone will pay me back", the name box waits');
        $('#txn-amount').value = '46'; $('#txn-desc').value = 'Dinner split with Alex'; setSelectVal('txn-account', 'DBS Checking'); $('#txn-account').dispatchEvent(new Event('change'));
        $('#txn-owed').checked = true; renderOwedField();
        ok(!$('#txn-owed-by').hidden, 'owed: ticking it asks who');
        $('#txn-owed-by').value = 'Alex';
        const toastLog = []; const keepToast = window.showToast; window.showToast = (m, k) => { toastLog.push(k + ':' + m); };
        await saveTransaction(); await wait(30);
        window.showToast = keepToast;
        const dinner = state.transactions.find(t => t.description === 'Dinner split with Alex');
        const sentRow = (pred) => { for (const c of window.__sb.calls) { if (c.table !== 'transactions' || !['insert', 'upsert'].includes(c.op)) continue; const r = [].concat(c.row || []).find(pred); if (r) return r; } return null; };
        const ins = { row: sentRow(r => r.description === 'Dinner split with Alex') };
        ok(dinner && dinner.owedBy === 'Alex' && ins.row && ins.row.owed_by === 'Alex', 'owed: saved with who owes it, and sent to the server', JSON.stringify(ins && ins.row) + ' toasts=' + toastLog.join(' | ') + ' open=' + $('#txn-modal').classList.contains('open') + ' dinner=' + JSON.stringify(dinner));
        nav('dashboard'); await wait(10);
        const panel = $('#owed-panel');
        ok(/Owed to you/.test(panel.textContent) && /Alex/.test(panel.textContent) && panel.textContent.includes('S$46.00'), 'owed: the dashboard lists it under Owed to you', panel.textContent.slice(0, 160));
        ok(/Owed by Alex/.test($('#recent-txns').textContent), 'owed: its row says who owes it');
        // Mark paid, partly, then the rest
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        markOwedPaid(dinner.id);
        ok($('#txn-modal').classList.contains('open') && $('#tab-payback').classList.contains('active') && Number($('#txn-amount').value) === 46 && $('#txn-settles').value === String(dinner.id) && !$('#txn-settle-note').hidden,
           'owed: Mark paid opens a payback for what is left, linked to the expense');
        await wait(200);                       // after the dialogs' focus fallback (150 ms)
        ok(document.activeElement !== $('#txn-amount'), 'D-26: what is left is filled in, so Mark paid keeps the keyboard down (still, 200 ms later)', document.activeElement && document.activeElement.id);
        $('#txn-amount').value = '20'; await saveTransaction(); await wait(30);
        const pb = state.transactions.find(t => t.type === 'payback' && t.settles === dinner.id);
        ok(pb && pb.amount === 20 && !!sentRow(r => r.settles === dinner.id), 'owed: the payback is saved and sent with what it settles');
        nav('dashboard'); await wait(10);
        ok($('#owed-panel').textContent.includes('S$26.00') && /S\$20\.00 of S\$46\.00 paid back/.test($('#owed-panel').textContent), 'owed: part paid shows what is left and what came back');
        markOwedPaid(dinner.id); await saveTransaction(); await wait(30); nav('dashboard'); await wait(10);
        ok(!/Alex/.test($('#owed-panel').textContent), 'owed: paid in full, it leaves the list');
        // Before migration 008: kept on the device, never sent.
        state.txnExtrasSynced = false; window.__sb.calls.length = 0;
        openTxnModal(); setType('expense', $('#tab-expense'));
        $('#txn-amount').value = '12'; $('#txn-desc').value = 'Coffee for Sam'; setSelectVal('txn-account', 'DBS Checking'); $('#txn-account').dispatchEvent(new Event('change'));
        $('#txn-owed').checked = true; renderOwedField(); $('#txn-owed-by').value = 'Sam';
        ok(/database update 008/.test($('#txn-owed-hint').textContent), 'owed: before update 008 the form says it stays on this device');
        await saveTransaction(); await wait(30);
        const ins2 = { row: sentRow(r => r.description === 'Coffee for Sam') };
        ok(state.transactions.find(t => t.description === 'Coffee for Sam').owedBy === 'Sam' && ins2.row && !('owed_by' in ins2.row) && !('settles' in ins2.row),
           'owed: before update 008 nothing sent names the new columns', JSON.stringify(ins2 && ins2.row));
        state.txnExtrasSynced = true;
        // Receipt photos
        const c = document.createElement('canvas'); c.width = 40; c.height = 30;
        const blob = await new Promise(r => c.toBlob(r, 'image/png'));
        const file = new File([blob], 'receipt.png', { type: 'image/png' });
        openTxnModal(dinner.id);
        ok(getComputedStyle($('#txn-receipt-group')).display !== 'none' && getComputedStyle($('#txn-receipt-group .receipt-pick')).display !== 'none', 'receipts: the form offers a photo once signed in and updated');
        await chooseReceipt({ files: [file], value: '' });
        ok($('#txn-receipt-preview img') && /Attached when you save/.test($('#txn-receipt-preview').textContent), 'receipts: a chosen photo shows before saving');
        window.__sb.calls.length = 0;
        await saveTransaction(); await wait(80);
        const path = `test-user/${dinner.id}.jpg`;
        const now = state.transactions.find(t => t.id === dinner.id);
        ok(window.__sb.files['receipts/' + path] && window.__sb.files['receipts/' + path].type === 'image/jpeg' && now.receiptPath === path
           && window.__sb.calls.some(c => c.op === 'update' && c.patch && c.patch.receipt_path === path), 'receipts: saving uploads it as a JPEG to your own folder and records where', JSON.stringify(window.__sb.calls.map(c => c.op + ':' + (c.path || ''))));
        nav('transactions'); await wait(10);
        const chip = [...document.querySelectorAll('#all-txns .rc-chip')][0];
        ok(!!chip, 'receipts: the row shows 📎 Receipt');
        await viewReceipt(dinner.id);
        ok($('#receipt-modal').classList.contains('open') && /^data:image/.test($('#receipt-view-img').src) && window.__sb.calls.some(c => c.op === 'sign' && c.secs === 3600),
           'receipts: tapping it opens the photo through a link that lasts an hour');
        closeReceipt();
        openTxnModal(dinner.id);
        ok(/Receipt attached/.test($('#txn-receipt-preview').textContent), 'receipts: editing shows the photo is attached');
        dropReceipt(); window.__sb.calls.length = 0;
        await saveTransaction(); await wait(80);
        ok(!state.transactions.find(t => t.id === dinner.id).receiptPath && window.__sb.calls.some(c => c.op === 'update' && c.patch && c.patch.receipt_path === null)
           && window.__sb.calls.some(c => c.op === 'remove' && c.paths[0] === path) && !window.__sb.files['receipts/' + path], 'receipts: Remove takes the photo off and deletes the file');
        // Offline: the transaction saves, the photo waits to be attached again.
        openTxnModal(dinner.id); await chooseReceipt({ files: [file], value: '' });
        window.__sb.failWrites = true; await saveTransaction(); await wait(80); window.__sb.failWrites = false;
        ok(!state.transactions.find(t => t.id === dinner.id).receiptPath, 'receipts: offline, the photo is not recorded as attached');
        // Saved searches follow you once the server has the column.
        state.prefExtrasSynced = true; state.prefsPending = {}; window.__sb.calls.length = 0;
        nav('transactions'); $('#filter-min').value = '50'; renderTransactions(); startSaveSearch(); $('#save-search-name').value = 'Fifty plus'; saveSearch(); await wait(20);
        const up = window.__sb.calls.find(c => c.table === 'preferences' && c.op === 'upsert');
        ok(up && Array.isArray(up.row.saved_searches) && up.row.saved_searches.some(s => s.name === 'Fifty plus'), 'saved searches: saved to your account once update 008 is in', JSON.stringify(up && up.row));
        state.prefExtrasSynced = false; state.prefsPending = {}; window.__sb.calls.length = 0;
        deleteSavedSearch(state.savedSearches[0].id); setTheme(state.theme); await wait(20);
        ok(!window.__sb.calls.some(c => c.table === 'preferences' && c.row && 'saved_searches' in c.row), 'saved searches: before update 008 they stay on this device and never block other settings');
        clearFilters();
        state.transactions = keepT; state.userId = keepUser; state.txnExtrasSynced = keepSync; state.prefExtrasSynced = keepPrefSync; state.outbox = []; state.savedSearches = [];
        renderAll();
      }

      // ── Link Telegram with a one-time code (M-05) ──
      {
        const keepUser = state.userId, keepInvoke = sb.functions.invoke, keepTables = window.__sb.tables.telegram_links;
        state.userId = 'test-user'; state.telegramLinked = false; state.telegramMoved = false;
        nav('settings'); setSettingsGroup('alerts'); await wait(10);
        ok(!$('#tg-chat-id') && !$('#tg-quick-btn') && /Works once Telegram is linked above/.test($('#view-settings').textContent),
           'telegram: no chat id box and no Turn on quick add; quick add says it works once linked');
        ok($('#tg-link-status').textContent === 'Not linked' && $('#tg-link-btn').textContent === 'Link Telegram' && $('#tg-code').hidden, 'telegram: not linked shows Link Telegram');
        const exp = new Date(Date.now() + 10 * 60000).toISOString();
        let called = null;
        sb.functions.invoke = async (name, opts) => { called = [name, opts]; return { data: { code: 'K7Q2M9', url: 'https://t.me/pfmt_test_bot?start=K7Q2M9', bot: 'pfmt_test_bot', expiresAt: exp }, error: null }; };
        await linkTelegram();
        ok(called && called[0] === 'pfmt-telegram' && called[1].body.action === 'link-code', 'telegram: Link Telegram asks the function for a code', JSON.stringify(called));
        ok(!$('#tg-code').hidden && $('#tg-code-val').textContent === 'K7Q2M9' && $('#tg-open-bot').href === 'https://t.me/pfmt_test_bot?start=K7Q2M9'
           && /@pfmt_test_bot/.test($('#tg-code-hint').textContent) && $('#tg-link-btn').hidden, 'telegram: the code shows with Open the bot and the bot\'s name');
        window.__sb.tables.telegram_links = [{ user_id: 'test-user', chat_id: '555', linked_at: new Date().toISOString(), moved_at: null }];
        await checkTgLinked(); await wait(10);
        ok(state.telegramLinked && $('#tg-link-status').textContent === 'Linked' && $('#tg-code').hidden && $('#tg-link-btn').textContent === 'Unlink', 'telegram: once the bot has the code, Settings says Linked with Unlink');
        window.__sb.tables.telegram_links = [{ user_id: 'test-user', chat_id: null, linked_at: null, moved_at: new Date().toISOString() }];
        await loadTelegramLink(); await wait(10);
        ok(!state.telegramLinked && /now linked to another PFMT account/.test($('#tg-link-status').textContent), 'telegram: a chat moved to another account says so');
        stopTgPoll(); _tgCode = null;
        sb.functions.invoke = keepInvoke; window.__sb.tables.telegram_links = keepTables; state.userId = keepUser; state.telegramLinked = false; state.telegramMoved = false;
        renderTelegramLink(); setSettingsGroup('account');
      }

      // ── Labels, controls and the goal pace (2026-12-01 review) ──────────
      {
        const dark = resolvedTheme() === 'dark', phone = innerWidth <= 600;
        ok(getComputedStyle(document.documentElement).colorScheme === (dark ? 'dark' : 'light'), 'controls: checkboxes, dates and lists are drawn for this look', getComputedStyle(document.documentElement).colorScheme);
        const shown = el => { const c = el.cloneNode(true); c.querySelectorAll('script, style, .emo').forEach(x => x.remove()); return c.textContent; };
        const leftover = shown(document.body).match(/Now Assist|Platform Analytics|\bPDI\b/);
        ok(!leftover, 'labels: no product names left over from the ServiceNow days', leftover && leftover[0]);
        const emojiBtns = [...document.querySelectorAll('button, input')].filter(el => /[🔍📉📊💰🙈👁]/u.test(shown(el) + (el.placeholder || ''))).map(el => el.id || el.className || el.outerHTML.slice(0, 60));
        ok(!emojiBtns.length, 'labels: buttons and search boxes use line icons, not emoji', emojiBtns.join(' | '));
        const ham = $('.hamburger-btn');
        ok(getComputedStyle(ham).color !== 'rgb(0, 0, 0)' || !dark, 'menu: the phone menu button is drawn in the ink colour, so it shows on every look', getComputedStyle(ham).color);
        const keepFM = state.filterMonth;
        state.filterMonth = M1; clearFilters(); nav('transactions'); await wait(10);
        const more = $('#all-txns .icon-btn.more');
        ok(more && getComputedStyle(more).backgroundColor === 'rgba(0, 0, 0, 0)', 'rows: the ⋯ button has no box of its own', more && getComputedStyle(more).backgroundColor);
        ok(!$$('#all-txns .txn-row .txn-meta').some(m => /\b\d{1,2} [A-Z][a-z]{2} \d{4}\b/.test(m.textContent)), 'rows: under a day heading a row does not repeat the date');
        if (phone) {
          const row = $$('#all-txns .txn-row').find(r => !r.classList.contains('is-wide') && r.querySelector('.txn-amt'));
          const nameTop = row.querySelector('.txn-name').getBoundingClientRect().top, amtTop = row.querySelector('.txn-amt').getBoundingClientRect().top;
          ok(Math.abs(nameTop - amtTop) < 6, 'phone rows: the amount sits beside the name', `${nameTop} vs ${amtTop}`);
          const wide = $('#all-txns .txn-row.is-wide');
          ok(wide && /→/.test(wide.querySelector('.txn-amt').textContent) && wide.querySelector('.txn-amt').getBoundingClientRect().top > wide.querySelector('.txn-name').getBoundingClientRect().bottom,
             'phone rows: an exchange between currencies keeps its own line');
        }
        state.filterMonth = keepFM; renderAll();
        // Every amount box shows its own currency: both sides of a transfer, either way round.
        const preOf = id => $('#' + id).closest('.amount-input-wrap').querySelector('.amount-prefix').textContent;
        openTxnModal(); setType('transfer', $('#tab-transfer'));
        setSelectVal('txn-account', 'DBS Checking'); onTxnAccountChange(); setSelectVal('txn-to-account', 'Maybank'); updateTransferUI();
        ok(preOf('txn-amount') === 'S$' && preOf('txn-amount-recv') === 'RM' && /Sent \(SGD\)/.test($('#txn-amount-label').textContent) && /Received \(MYR\)/.test($('#txn-recv-label').textContent),
           'transfer: SGD to MYR shows S$ on what is sent and RM on what arrives', `${preOf('txn-amount')} / ${preOf('txn-amount-recv')}`);
        setSelectVal('txn-account', 'Maybank'); onTxnAccountChange(); setSelectVal('txn-to-account', 'DBS Checking'); updateTransferUI();
        ok(preOf('txn-amount') === 'RM' && preOf('txn-amount-recv') === 'S$' && /Sent \(MYR\)/.test($('#txn-amount-label').textContent),
           'transfer: MYR back to SGD swaps them: RM sent, S$ arrives', `${preOf('txn-amount')} / ${preOf('txn-amount-recv')}`);
        setSelectVal('txn-to-account', 'Wise USD'); $('#txn-to-account').dispatchEvent(new Event('change', { bubbles: true }));
        ok(preOf('txn-amount-recv') === '$', 'transfer: changing where it goes changes the received symbol', preOf('txn-amount-recv'));
        const wrapPad = parseFloat(getComputedStyle($('#txn-amount')).paddingLeft), preW = $('#txn-amount').closest('.amount-input-wrap').querySelector('.amount-prefix').getBoundingClientRect().right - $('#txn-amount').getBoundingClientRect().left;
        ok(wrapPad > preW, 'transfer: the figure starts after its symbol', `${wrapPad} vs ${preW}`);
        closeTxnModal();
        const pickCur = (id, cur) => { $('#' + id).value = cur; $('#' + id).dispatchEvent(new Event('change', { bubbles: true })); };
        openGoalModal(); pickCur('goal-currency', 'MYR');
        ok(['goal-target', 'goal-current', 'goal-monthly'].every(id => preOf(id) === 'RM'), 'goals: a ringgit goal shows RM in every amount box', ['goal-target', 'goal-current', 'goal-monthly'].map(preOf).join());
        closeGoalModal();
        openBillModal(); pickCur('bill-currency', 'MYR');
        ok(preOf('bill-amount') === 'RM', 'bills: a ringgit bill shows RM', preOf('bill-amount'));
        closeBillModal();
        openBudgetModal(); pickCur('budget-currency', 'USD');
        ok(['budget-amount', 'budget-alert'].every(id => preOf(id) === '$'), 'budgets: a US dollar budget shows $', ['budget-amount', 'budget-alert'].map(preOf).join());
        closeBudgetModal();
        openAccountModal(); pickCur('acc-currency', 'SGD');
        ok(preOf('acc-balance') === 'S$', 'accounts: an SGD account shows S$ on its balance', preOf('acc-balance'));
        document.getElementById('account-modal').classList.remove('open');

        // Settings and the Goals page count goals the same way, whatever a stored status says.
        const keepG = state.goals;
        state.goals = [{ id: 'gp1', name: 'Emergency fund', icon: '🛟', target: 20000, current: 13001.61, monthly: 500, date: addDaysStr(localDateStr(), 395).slice(0, 7) + '-28', remarks: '', currency: 'SGD', linkedAccount: '' },
                       { id: 'gp2', name: 'Laptop', icon: '💻', target: 3000, current: 3000, monthly: 0, date: '', remarks: '', currency: 'SGD', linkedAccount: '', status: 'in_progress' },
                       { id: 'gp3', name: 'Bike', icon: '🚲', target: 1200, current: 200, monthly: 250, date: '', remarks: '', currency: 'SGD', linkedAccount: '' }];
        renderAll(); nav('settings'); await wait(10);
        ok($('#prof-stat-goals').textContent === '2', 'settings: active goals leave out one reached by hand, as the Goals page does', $('#prof-stat-goals').textContent);
        ok($('#prof-stat-txn').textContent === String(countEvents(state.transactions)), 'settings: a transfer is one transaction, as everywhere else');
        nav('goals'); await wait(10);
        const cards = $$('#goals-list .goal-card'), cardOf = n => cards.find(c => c.textContent.includes(n));
        const p1 = goalPace(state.goals[0], localDateStr()), pace1 = cardOf('Emergency fund').querySelector('.goal-pace');
        ok(pace1 && pace1.textContent.includes(fmtWithCur(p1.needed, 'SGD') + '/mo needed') && /Behind/i.test(pace1.querySelector('.goal-pace-chip').textContent),
           'goals: a dated goal says what it needs each month, and that S$500 is behind', pace1 && pace1.textContent);
        ok(!cardOf('Laptop').querySelector('.goal-pace'), 'goals: a reached goal has no pace line');
        ok(/At S\$250\.00\/mo, reached by/.test(cardOf('Bike').querySelector('.goal-pace').textContent), 'goals: without a date, the plan says when it is reached', cardOf('Bike').querySelector('.goal-pace').textContent);
        state.goals = keepG; renderAll();
        // Bills: one labelled Mark paid button (D-27), and "bill" for one.
        const keepB = state.bills, keepMonth = state.filterMonth;
        state.bills = [{ id: 'bp1', name: 'Streaming', amount: 55, currency: 'MYR', category: 'Entertainment', account: 'Maybank', dueDay: 20, amountVaries: false, isActive: true, notes: '' }];
        renderAll(); nav('bills'); await wait(10);
        const log = $('#view-bills .bill-log');
        ok(log && /Mark paid/.test(log.textContent) && /Streaming/.test(log.getAttribute('aria-label')), 'bills: Mark paid is a labelled button that names the bill');
        ok(/0 of 1 bill paid/.test($('#view-bills').textContent), 'bills: one bill is "bill", not "bills"', String($('#view-bills').textContent.match(/\d+ of \d+ bills? paid/)));
        state.bills = keepB; state.filterMonth = keepMonth; renderAll();
      }

      // ── Sums, exchange rates and "After this" in the form ───────────────
      {
        const keepT = state.transactions.slice(), keepFx = state.fx, keepMask = state.balancesMasked, keepUser = state.userId;
        const put = (id, v) => { const el = $('#' + id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
        const out = () => $('#txn-calc-out').textContent, after = () => $('#txn-after').hidden ? '' : $('#txn-after').textContent.replace(/\s+/g, ' ');
        const keepB = state.budgets;
        state.budgets = [{ id: 'sum-b', category: 'Food & Drink', currency: 'SGD', amount: 450 }];
        state.userId = null; state.balancesMasked = false; window.__fxFail = false;
        openTxnModal(); await wait(130);
        ok(/type a sum/i.test(out()) && $('#txn-amount').inputMode === 'decimal' && $('#txn-after').hidden, 'sums: an empty form says sums can be typed, and promises nothing yet', out());
        put('txn-account', 'DBS Checking'); put('txn-cat', 'Food & Drink'); put('txn-desc', 'Sum test dinner'); put('txn-date', localDateStr());
        put('txn-amount', '50+10%+9%');
        ok(out() === '= S$59.95', 'sums: 50+10%+9% shows its answer as it is typed', out());
        const acc = state.accounts.find(a => a.name === 'DBS Checking'), b0 = effectiveBal(acc), b1 = r2(b0 - 59.95);
        const spent0 = getBudgetSpent('Food & Drink', 'SGD', localYM());
        ok(after().includes(`${fmtSigned(b0, 'SGD')} → ${fmtSigned(b1, 'SGD')}`) && after().includes(`${fmtWithCur(450 - spent0 - 59.95, 'SGD')} left of S$450.00`), 'after: the balance and the budget as they will be', after());
        put('txn-amount', '12.50'); $('#txn-amount').focus(); $('#txn-amount').setSelectionRange(5, 5);
        $$('.calc-key').find(k => k.dataset.op === '×').click();
        ok($('#txn-amount').value === '12.50×' && document.activeElement === $('#txn-amount'), 'sums: an operator key types into the box and keeps the cursor there', $('#txn-amount').value);
        put('txn-amount', $('#txn-amount').value + '3');
        $('#txn-amount').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        ok($('#txn-amount').value === '37.50', 'sums: Enter turns the sum into its answer', $('#txn-amount').value);
        put('txn-amount', 'S$1,234.50');
        ok($('#txn-amount').value === '1,234.50', 'sums: a pasted figure drops its currency sign', $('#txn-amount').value);
        settleAmount($('#txn-amount'));
        ok($('#txn-amount').value === '1234.50', 'sums: ...and is read as 1234.50', $('#txn-amount').value);
        put('txn-amount', '20+(5'); $('#txn-amount').blur(); refreshTxnCalc();
        const n0 = state.transactions.length;
        await saveTransaction();
        ok(/Check this sum/.test(out()) && state.transactions.length === n0 && $('#txn-modal').classList.contains('open'), 'sums: one that can\'t be read is pointed out and never saved', out());
        put('txn-amount', '50+10%+9%'); await saveTransaction(); await wait(10);
        const saved = state.transactions.find(x => x.description === 'Sum test dinner');
        ok(saved && saved.amount === 59.95 && effectiveBal(acc) === b1 && getBudgetSpent('Food & Drink', 'SGD', localYM()) === r2(spent0 + 59.95), 'sums: saved straight from the sum, and "After this" came true', JSON.stringify(saved));
        // Editing counts the change, not the whole amount again.
        openTxnModal(saved.id); await wait(10); put('txn-amount', '69.95');
        ok(after().includes(`${fmtSigned(b1, 'SGD')} → ${fmtSigned(r2(b1 - 10), 'SGD')}`), 'after: an edit counts only the difference', after());
        put('txn-amount', '900');
        ok(/over S\$450\.00/.test(after()) && $('#txn-after .ta-v.over'), 'after: going over the budget is said before saving', after());
        state.balancesMasked = true; refreshTxnCalc();
        ok(!/DBS Checking|→/.test(after()) && /Food & Drink budget/.test(after()), 'after: hidden balances stay hidden; the budget still shows', after());
        state.balancesMasked = false; closeTxnModal();

        // Between currencies.
        state.fx = undefined; window.__fxCalls.length = 0;
        openTxnModal(); setType('transfer', $('#tab-transfer')); put('txn-account', 'DBS Checking'); put('txn-to-account', 'Maybank'); put('txn-date', localDateStr()); put('txn-amount', '500'); await wait(40);
        ok(window.__fxCalls.length === 1 && /base=SGD/.test(window.__fxCalls[0]), 'rate: today\'s rate is asked for once, sending only currency codes', window.__fxCalls.join(' '));
        const use = $('#txn-xr-use');
        ok(use && /RM1,586\.65/.test(use.textContent) && $('#txn-amount-recv').value === '', 'rate: the market estimate is offered, not filled in', $('#txn-xr').textContent);
        if (use) use.click();
        ok($('#txn-amount-recv').value === '1586.65' && /Estimated at 1 SGD = 3\.1733 MYR/.test($('#txn-xr').textContent), 'rate: one tap fills it, marked as an estimate', $('#txn-xr').textContent);
        put('txn-amount', '600');
        ok($('#txn-amount-recv').value === '1903.98', 'rate: an estimate follows the amount sent', $('#txn-amount-recv').value);
        put('txn-amount-recv', '1909.60'); put('txn-amount', '500+100');
        ok($('#txn-amount-recv').value === '1909.60' && /You got 1 SGD = 3\.1827 MYR/.test($('#txn-xr').textContent) && /RM5\.62 more than the market rate/.test($('#txn-xr').textContent), 'rate: your own figure is kept, and shows the rate it got', `${$('#txn-amount-recv').value} ${$('#txn-xr').textContent}`);
        const may = state.accounts.find(a => a.name === 'Maybank'), d0 = effectiveBal(acc), m0 = effectiveBal(may);
        ok(after().includes(fmtSigned(r2(d0 - 600), 'SGD')) && after().includes(fmtSigned(r2(m0 + 1909.6), 'MYR')), 'after: a transfer shows both accounts, each in its own currency', after());
        put('txn-amount-recv', '190.96');
        ok(/long way off/.test($('#txn-xr').textContent), 'rate: a slipped decimal point is caught', $('#txn-xr').textContent);
        put('txn-amount-recv', '1909.60'); put('txn-date', addDaysStr(localDateStr(), -60));
        ok(/You got/.test($('#txn-xr').textContent) && !/market/.test($('#txn-xr').textContent), 'rate: an old transfer is not measured against this week\'s rate', $('#txn-xr').textContent);
        put('txn-date', localDateStr()); put('txn-desc', 'Sum test move'); await saveTransaction(); await wait(10);
        ok(effectiveBal(acc) === r2(d0 - 600) && effectiveBal(may) === r2(m0 + 1909.6), 'rate: both sides save exactly what the form said');
        // With no rate to be had, the form works as before.
        state.fx = undefined; window.__fxFail = true;
        openTxnModal(); setType('transfer', $('#tab-transfer')); put('txn-account', 'Maybank'); put('txn-to-account', 'DBS Checking'); put('txn-amount', '1591.35'); await wait(30);
        ok(!$('#txn-xr-use') && /Enter the amount that actually arrived/.test($('#txn-xr').textContent), 'rate: offline, it simply asks what arrived', $('#txn-xr').textContent);
        put('txn-amount-recv', '500');
        ok(/You got 1 SGD = 3\.1827 MYR\./.test($('#txn-xr').textContent), 'rate: ...and still says the rate you got, the usual way round', $('#txn-xr').textContent);
        closeTxnModal();
        window.__fxFail = false; state.fx = keepFx; state.transactions = keepT; state.balancesMasked = keepMask; state.userId = keepUser; state.budgets = keepB; saveState(); renderAll();
      }

      // ── Easy to use, wave 1 (wave1-specs.md §8) and D-34 (§9i) ──────────
      {
        const keepT = state.transactions.slice(), keepA = state.accounts.slice(), keepBills = state.bills, keepNotes = state.notes;
        const keepMask = state.balancesMasked, keepUser = state.userId, keepMonth = state.filterMonth;
        const put = (id, v) => { const el = $('#' + id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
        const phone = innerWidth <= 600;
        state.userId = null; state.balancesMasked = false; window.__fxFail = false;
        const blur = () => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); };

        // D-26: + puts the cursor in Amount in the same tap; an edit waits 100ms.
        blur(); openTxnModal();
        ok(document.activeElement === $('#txn-amount'), 'D-26: + puts the cursor in Amount straight away, so iPhone opens the number pad', document.activeElement && document.activeElement.id);
        closeTxnModal(); blur();
        const anyRow = state.transactions.find(t => !t.transferGroup);
        openTxnModal(anyRow.id);
        ok(document.activeElement !== $('#txn-amount'), 'D-26: editing a row doesn\'t move the cursor at once…');
        await wait(140);
        ok(document.activeElement === $('#txn-amount'), 'D-26: …but to Amount after 100ms, as before');
        closeTxnModal(); blur();
        // The reviewer's should-fix to QA finding 1: + by keyboard. Focus it, Enter (on a focused
        // button that is its click), Escape: the focus must come back to +, not be lost on the page.
        {
          const plus = $$('button[onclick="openTxnModal()"], .bnav-fab').find(b => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden');
          plus.focus();
          const onPlus = document.activeElement === plus;
          plus.click();
          await wait(0);
          const inAmount = $('#txn-modal').classList.contains('open') && document.activeElement === $('#txn-amount');
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await wait(0);
          const back = document.activeElement;
          ok(onPlus && inAmount && !$('#txn-modal').classList.contains('open') && back === plus,
             'D-26: + by keyboard (focus, Enter, Escape): the form opens in Amount, and on close the focus is back on +',
             `on + first: ${onPlus}, in Amount: ${inAmount}, focus after: ${back === document.body ? 'the page' : back && (back.id || back.className)}`);
          blur();
        }

        // D-25: Save is on screen in every form window, the bar flush with the window's bottom.
        const bar = name => {
          const m = $('.modal-backdrop.open .modal'), b = m && m.querySelector(':scope > .form-actions');
          if (!b) { ok(false, `D-25: ${name} has its Save bar`); return; }
          const mb = m.getBoundingClientRect(), bb = b.getBoundingClientRect(), save = b.lastElementChild.getBoundingClientRect();
          ok(save.top >= 0 && save.bottom <= innerHeight + 1 && Math.abs(bb.bottom - mb.bottom) <= 2, `D-25: ${name}: Save shows without scrolling, on a bar at the window's bottom`,
             `Save ${Math.round(save.top)}–${Math.round(save.bottom)} of ${innerHeight}; bar bottom ${Math.round(bb.bottom)}, window ${Math.round(mb.bottom)}`);
          return { m, b };
        };
        openTxnModal(); bar('Add Transaction (Expense)');
        setType('transfer', $('#tab-transfer')); put('txn-account', 'DBS Checking'); put('txn-to-account', 'OCBC Savings'); await wait(20); bar('Add Transaction (Transfer)');
        put('txn-to-account', 'Maybank'); await wait(40);
        const xfer = bar('Add Transaction (two-currency Transfer)');
        if (xfer) {
          // A field reached with Tab scrolls clear of the bar.
          const fields = $$('input:not([type="hidden"]):not([type="file"]),select,textarea', xfer.m).filter(f => f.getClientRects().length && !f.closest('details:not([open])') && !xfer.b.contains(f));
          const last = fields[fields.length - 1];
          last.focus(); await wait(60);
          ok(document.activeElement === last && last.getBoundingClientRect().bottom <= xfer.b.getBoundingClientRect().top + 1, 'D-25: the last field, focused, isn\'t hidden behind the bar',
             `${last.id}: ${Math.round(last.getBoundingClientRect().bottom)} vs bar top ${Math.round(xfer.b.getBoundingClientRect().top)} (scrolled ${xfer.m.scrollTop} of ${xfer.m.scrollHeight - xfer.m.clientHeight})`);
        }
        closeTxnModal(); blur();
        openBudgetModal(); bar('Budget'); closeBudgetModal();
        openBillModal(); bar('Bill'); closeBillModal();
        openGoalModal(); bar('Goal'); closeGoalModal();
        openAccountModal(); bar('Account'); $('#account-modal').classList.remove('open');
        openNoteModal(anyRow.id); bar('Note'); closeNoteModal();
        openBalanceModal(state.accounts[0].id); bar('Update balance'); closeBalanceModal();
        openFxModal(); bar('Exchange rates'); closeFxModal();
        blur();

        // D-27: the type tabs are 40px tall on the phone.
        if (phone) {
          openTxnModal();
          const tabs = $$('#txn-modal .type-tab');
          ok(tabs.length === 5 && tabs.every(b => b.getBoundingClientRect().height >= 39.5), 'D-27: the five type tabs are 40px tall on the phone', tabs.map(b => Math.round(b.getBoundingClientRect().height)).join());
          closeTxnModal(); blur();
        }

        // D-28: a blank transfer description fills itself.
        const before = new Set(state.transactions.map(t => t.id));
        const added = () => state.transactions.filter(t => !before.has(t.id));
        const xferSave = async (from, to, amt, desc, recv) => {
          openTxnModal(); setType('transfer', $('#tab-transfer')); put('txn-account', from); put('txn-to-account', to); put('txn-date', localDateStr());
          put('txn-amount', amt); if (recv) put('txn-amount-recv', recv); put('txn-desc', desc); await wait(20);
          await saveTransaction(); await wait(20);
        };
        await xferSave('DBS Checking', 'OCBC Savings', '25', '');
        let got = added();
        ok(got.length === 2 && got.find(t => t.account === 'DBS Checking' && t.type === 'expense')?.description === 'To OCBC Savings', 'D-28: DBS → OCBC with no description saves as "To OCBC Savings"', got.map(t => t.description).join(' | '));
        got.forEach(t => before.add(t.id));
        await xferSave('DBS Checking', 'Maybank', '100', '', '317.33');
        got = added();
        ok(got.length === 2 && got.every(t => t.description === 'SGD to MYR'), 'D-28: SGD → MYR saves as "SGD to MYR"', got.map(t => t.description).join(' | '));
        got.forEach(t => before.add(t.id));
        await xferSave('DBS Checking', 'OCBC Savings', '30', 'Rainy day pot');
        got = added();
        ok(got.length === 2 && got.every(t => t.description === 'Rainy day pot'), 'D-28: typed text is kept', got.map(t => t.description).join(' | '));
        got.forEach(t => before.add(t.id));
        openTxnModal(); put('txn-amount', '7'); put('txn-desc', ''); await saveTransaction(); await wait(20);
        ok(!added().length && /Enter a description/.test($('#toast').textContent) && $('#txn-modal').classList.contains('open'), 'D-28: an expense with no description still says "Enter a description"', $('#toast').textContent);
        closeTxnModal(); blur();
        state.transactions = keepT.slice(); saveState(); renderAll();

        // D-29: Back up now in the menu: the same file as Settings, and the phone menu closes.
        const realBackup = window.exportFullBackup;
        let backups = 0;
        window.exportFullBackup = () => { backups++; };
        const nb = $('#nav-backup');
        if (phone) toggleSidebar();
        nb.click();
        ok(backups === 1 && !$('.sidebar').classList.contains('open'), 'D-29: Menu › Back up now makes the backup, with the menu closed', `${backups} backup(s), menu ${$('.sidebar').className}`);
        $('[data-lkey="set_backup_btn"]').click();
        ok(backups === 2, 'D-27: Settings › Back up now makes the same backup');
        window.exportFullBackup = realBackup;
        ok(/Back up now/.test(nb.textContent) && $('svg.line-ico', nb) && !$('.nav-item.active#nav-backup'), 'D-29: it reads "Back up now", with its line icon, and never turns active');
        ok($('[data-lkey="set_backup_btn"]').textContent === 'Back up now' && !/⬇/.test($('[data-lkey="set_backup_btn"]').textContent), 'D-27: Settings says "Back up now", with no ⬇');

        // D-30 and D-27: Pay from Home, Mark paid on Bills. Pay dates the payment
        // from its row's own due date, never the month bar, and shows only on
        // bills due in today's month (the CEO's call until Finance's M-4). Each
        // case sets the page's clock to a fixed day of this month while Home is
        // drawn and Pay is tapped, so the checks hold on any day they run.
        const RealDate = Date;
        const onDay = (ymd, fn) => {
          const [y, m, d] = ymd.split('-').map(Number), at = new RealDate(y, m - 1, d, 12).getTime();
          function FakeDate(...a) { return new.target ? (a.length ? new RealDate(...a) : new RealDate(at)) : RealDate(); }
          Object.assign(FakeDate, { now: RealDate.now, parse: RealDate.parse, UTC: RealDate.UTC });
          FakeDate.prototype = RealDate.prototype;
          window.Date = FakeDate;
          try { return fn(); } finally { window.Date = RealDate; }
        };
        const NEXT = nextMonthKey(M0), on = d => `${M0}-${String(d).padStart(2, '0')}`;
        // Home on day `ymd` with `inView` on the month bar: the Next 14 days rows,
        // and with `tap`, Pay tapped on that bill and what the form then holds.
        const home = (ymd, inView, tap, { lang = 'en', keep = false } = {}) => onDay(ymd, () => {
          blur(); state.filterMonth = inView; state.language = lang; renderAll(); nav('dashboard'); renderProOverview();
          const els = $$('#pro-overview .pro-next-list .pro-row');
          const rows = els.map(r => {
            const p = $('.pr-pay', r), s = $('.pr-name', r);
            return { name: s ? s.firstChild.textContent.trim() : '', text: r.textContent.replace(/\s+/g, ' ').trim(),
                     pay: p && { el: p, text: p.textContent.trim(), aria: p.getAttribute('aria-label') } };
          });
          const out = { today: localDateStr(), inView: state.filterMonth, rows,
                        fit: document.documentElement.scrollWidth <= innerWidth + 1 && els.every(r => r.getBoundingClientRect().right <= innerWidth + 1) };
          const row = tap && rows.find(r => r.name === tap);
          if (row && row.pay) {
            const n0 = state.transactions.length;
            row.pay.el.click();
            out.form = { open: $('#txn-modal').classList.contains('open'), date: $('#txn-date').value, desc: $('#txn-desc').value, amount: $('#txn-amount').value,
                         cursor: document.activeElement === $('#txn-amount'), added: state.transactions.length - n0 };
            if (!keep) { closeTxnModal(); blur(); }
          }
          if (lang !== 'en') { state.language = 'en'; renderAll(); }
          return out;
        });
        const payOf = (h, name) => { const r = h.rows.find(x => x.name === name); return r && r.pay; };
        const listed = (h, name) => h.rows.some(r => r.name === name);
        const rowsOf = h => h.rows.map(r => r.text).join(' | ');

        // On the 9th: Electricity (amount varies) late since the 3rd, Phone plan due the 14th, a note due the 11th.
        state.transactions = keepT.slice();
        state.bills = [
          { id: 'w1-elec', name: 'Electricity', amount: 120, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 3, amountVaries: true, isActive: true, notes: '' },
          { id: 'w1-phone', name: 'Phone plan', amount: 40, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 14, amountVaries: false, isActive: true, notes: '' }];
        state.notes = [{ id: 'w1-note', created: new Date().toISOString(), doneAt: '', txnId: '', pinned: false, account: '', text: 'Pay road tax', kind: 'expense', amount: 450, currency: 'SGD', dueDate: on(11) }];
        const ctl = home(on(9), M0, 'Phone plan');
        ok(ctl.today === on(9) && payOf(ctl, 'Electricity') && payOf(ctl, 'Phone plan') && payOf(ctl, 'Electricity').text === 'Pay' && payOf(ctl, 'Phone plan').aria === 'Pay Phone plan',
           'D-30: each bill due this month in Next 14 days has Pay, late or not', `${ctl.today}: ${rowsOf(ctl)}`);
        ok(listed(ctl, 'Pay road tax') && !payOf(ctl, 'Pay road tax'), 'D-30: a note in Next 14 days has no Pay', rowsOf(ctl));
        ok(ctl.fit, 'D-30: the rows with Pay fit the screen');
        ok(ctl.form && ctl.form.open && ctl.form.desc === 'Phone plan' && +ctl.form.amount === 40 && !ctl.form.cursor && ctl.form.added === 0,
           'D-30, D-26: Pay on a fixed bill opens the filled-in form, keeps the keyboard down, and adds nothing until Save', JSON.stringify(ctl.form));
        ok(ctl.form && ctl.form.date === on(9), `D-30: (control) this month in view, Phone plan due the 14th: Pay dates it today, ${on(9)}`, ctl.form && ctl.form.date);
        // ...and 200 ms later, after the dialogs' focus fallback (150 ms), as a real tap would see it.
        home(on(9), M0, 'Phone plan', { keep: true });
        await wait(200);
        ok($('#txn-modal').classList.contains('open') && document.activeElement !== $('#txn-amount') && $('#txn-modal').contains(document.activeElement),
           'D-26: 200 ms after Pay on a fixed bill, the keyboard is still down and the focus is in the dialog', document.activeElement && (document.activeElement.id || document.activeElement.className));
        closeTxnModal(); blur();
        const vary = home(on(9), M0, 'Electricity');
        ok(vary.form && vary.form.cursor && vary.form.amount === '' && vary.form.added === 0, 'D-26: Pay on a bill whose amount varies puts the cursor in Amount', JSON.stringify(vary.form));
        ok(vary.form && vary.form.date === on(3), `D-30: Pay on a bill late since the 3rd dates it the 3rd, ${on(3)}`, vary.form && vary.form.date);
        // The reviewer's case A: another month on the month bar changes nothing.
        [[M1, 'last month'], [prevMonthKey(M1), 'two months back'], [NEXT, 'next month']].forEach(([inView, word]) => {
          const a = home(on(9), inView, 'Phone plan'), late = home(on(9), inView, 'Electricity');
          ok(a.inView === inView && a.form && a.form.date === on(9) && late.form && late.form.date === on(3),
             `D-30: ${word} in view (${inView}): Pay still dates Phone plan ${on(9)} and the late Electricity ${on(3)}, both in this month`,
             `${a.inView}: ${a.form && a.form.date}, ${late.form && late.form.date}`);
        });
        // …and Save books it in this month: this month's Phone plan is paid, last month's is as it was.
        // (Phone plan alone: Electricity, varying, same category and account, would claim this payment too.)
        state.bills = state.bills.filter(b => b.id === 'w1-phone');
        const paidIn = mk => (pfmtMatchBills(state.bills, state.transactions, mk, 'SGD')['w1-phone'] || {}).date;
        const lastBefore = paidIn(M1);
        home(on(9), M1, 'Phone plan', { keep: true });
        await saveTransaction(); await wait(20);
        const saved = state.transactions.filter(t => t.description === 'Phone plan' && +t.amount === 40).map(t => t.date);
        ok(saved.join() === on(9) && paidIn(M0) === on(9) && paidIn(M1) === lastBefore, `D-30: with last month in view, Pay then Save pays this month's Phone plan (${on(9)}), not last month's`,
           `saved ${saved.join() || 'nothing'}; this month ${paidIn(M0)}, last month ${paidIn(M1)} (was ${lastBefore})`);

        // The reviewer's case B: on the 28th, Phone plan (due the 3rd) was paid on
        // the 3rd, so next month's, due the 3rd, is listed. It has no Pay, so a
        // second payment can't land in this month; this month's late Gym keeps Pay.
        state.bills = [
          { id: 'w1-phone', name: 'Phone plan', amount: 40, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 3, amountVaries: false, isActive: true, notes: '' },
          { id: 'w1-gym', name: 'Gym', amount: 30, currency: 'SGD', category: 'Sport', account: 'DBS Checking', dueDay: 20, amountVaries: false, isActive: true, notes: '' }];
        state.notes = [];
        state.transactions = keepT.concat([{ id: 'w1-paid', date: on(3), type: 'expense', category: 'Bills', amount: 40, currency: 'SGD', account: 'DBS Checking',
                                             description: 'Phone plan', notes: '', created: on(3) + ' 09:00:00' }]);
        const soon = upcomingItems(state.bills, state.transactions, [], on(28), 'SGD', 14).filter(i => i.kind === 'bill').map(i => `${i.name} ${i.date}`).join(', ');
        ok(soon === `Gym ${on(20)}, Phone plan ${NEXT}-03`, `(set-up) on the 28th, Next 14 days lists Gym (late since the 20th) and next month's Phone plan (${NEXT}-03)`, soon);
        [[M0, 'this month'], [M1, 'last month']].forEach(([inView, word]) => {
          const b = home(on(28), inView, 'Phone plan');
          ok(listed(b, 'Phone plan') && !payOf(b, 'Phone plan') && !b.form && payOf(b, 'Gym') && b.fit,
             `D-30: on the 28th, ${word} in view: next month's Phone plan is listed without Pay; this month's late Gym has it`, rowsOf(b));
        });
        const gym = home(on(28), M0, 'Gym');
        ok(gym.form && gym.form.date === on(20), `D-30: Pay on Gym, late since the 20th, dates it ${on(20)}`, gym.form && gym.form.date);
        const zhB = home(on(28), M0, null, { lang: 'zh' });
        ok(listed(zhB, 'Phone plan') && !payOf(zhB, 'Phone plan') && payOf(zhB, 'Gym') && payOf(zhB, 'Gym').text === '付款' && payOf(zhB, 'Gym').aria === '支付Gym' && zhB.fit,
           'D-30: in 中文 too, next month\'s Phone plan has no 付款, and this month\'s Gym has it', rowsOf(zhB));

        // Bills: Mark paid (D-27), dated from its own row's month, as before.
        state.transactions = keepT.slice();
        state.bills = [
          { id: 'w1-elec', name: 'Electricity', amount: 120, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 3, amountVaries: true, isActive: true, notes: '' },
          { id: 'w1-phone', name: 'Phone plan', amount: 40, currency: 'SGD', category: 'Bills', account: 'DBS Checking', dueDay: 14, amountVaries: false, isActive: true, notes: '' }];
        state.filterMonth = M0; renderAll(); nav('bills'); await wait(10);
        const logs = $$('#view-bills .bill-log');
        ok(logs.length === 2 && logs.every(b => b.textContent.trim() === 'Mark paid' && b.title === t('bills_log_hint') && /^Mark paid: /.test(b.getAttribute('aria-label'))), 'D-27: Bills says "Mark paid", with its hint', logs.map(b => b.textContent.trim() + ' / ' + b.title).join(' | '));
        state.filterMonth = M1; renderAll(); nav('bills'); await wait(10);
        const lastLog = $$('#view-bills .bill-log').find(b => /Phone plan/.test(b.getAttribute('aria-label')));
        blur(); if (lastLog) lastLog.click();
        ok(lastLog && $('#txn-date').value === `${M1}-14`, `D-30: (as before) Mark paid on Bills with last month in view dates its Phone plan the due day, ${M1}-14`, $('#txn-date').value);
        closeTxnModal(); blur();
        // …but no Mark paid on a later month's rows, as for Pay on Home (the CEO's call
        // until M-4): on the 28th it would date next month's bill today, in this month.
        const billsOn = (ymd, inView, lang = 'en') => onDay(ymd, () => {
          state.filterMonth = inView; state.language = lang; renderAll(); nav('bills');
          const rows = $$('#bills-list .bill-row');
          const out = { logs: rows.map(r => { const b = $('.bill-log', r); return b ? b.textContent.trim() : ''; }),
                        unpaid: rows.filter(r => !r.matches('.is-paid, .is-paused, .is-notyet')).length,
                        fit: document.documentElement.scrollWidth <= innerWidth + 1 && rows.every(r => r.getBoundingClientRect().right <= innerWidth + 1) };
          if (lang !== 'en') { state.language = 'en'; renderAll(); }
          return out;
        });
        const marks = (b, word) => b.logs.filter(l => l === word).length;
        [['en', 'Mark paid', 'English'], ['zh', '标记已付', '中文']].forEach(([lang, word, name]) => {
          const later = billsOn(on(28), NEXT, lang), now = billsOn(on(28), M0, lang), before = billsOn(on(28), M1, lang);
          ok(later.unpaid === 2 && later.logs.every(l => !l) && later.fit, `D-30: on the 28th with next month in view (${name}), its 2 unpaid bills show no ${word}`, JSON.stringify(later));
          ok(now.unpaid === 2 && marks(now, word) === 2 && before.unpaid >= 1 && marks(before, word) === before.unpaid,
             `D-30: (as before) this month and last month keep ${word} on every unpaid bill (${name})`, JSON.stringify([now, before]));
        });

        // D-34: the version, the About line and What's new.
        const label = versionLabel();
        ok(label === `PFMT v${APP_VERSION.v} · ${fmtVersionDate(APP_VERSION.date)}` && $('#l-version').textContent === label, 'D-34: the sign-in screen shows the newest version and its date', $('#l-version').textContent);
        nav('settings');
        const aboutShown = ['account', 'prefs', 'alerts', 'data', 'security'].map(g => { setSettingsGroup(g); const r = $('#set-about').getBoundingClientRect(); return r.height >= 43.5 && $('#set-about-ver').textContent === label; });
        ok(aboutShown.every(Boolean), 'D-34: the About line shows the version under every Settings tab, 44px tall', aboutShown.join());
        ok($('#set-about').getAttribute('aria-label') === `What's new in PFMT v${APP_VERSION.v}`, 'D-34: the About line says what it opens', $('#set-about').getAttribute('aria-label'));
        $('#set-about').click();
        const wnm = $('#whatsnew-modal');
        ok(wnm.classList.contains('open') && $$('#wn-body .wn-ver').length === WHATS_NEW.length && $('#wn-body .wn-ver-h').textContent.startsWith(`v${APP_VERSION.v} `), 'D-34: What\'s new lists every version, newest first', $('#wn-body').textContent.slice(0, 80));
        ok($('.modal', wnm).getBoundingClientRect().right <= innerWidth + 1 && !$('.form-actions', wnm), 'D-34: the window fits the screen, with no Save bar');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        ok(!wnm.classList.contains('open'), 'D-34: Escape closes What\'s new');
        openWhatsNew(); wnm.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        ok(!wnm.classList.contains('open'), 'D-34: a click on the backdrop closes it');
        openWhatsNew(); $('.modal-close', wnm).click();
        ok(!wnm.classList.contains('open'), 'D-34: ✕ closes it');

        // D-34: "Updated to v…", once.
        const card = $('#wn-card'), seenKey = 'pfmt_seen_version';
        ok(card.parentElement === $('.content') && card === $('.content').firstElementChild && card.hidden, 'D-34: the Updated card sits first in the page, hidden until an update');
        nav('dashboard');
        localStorage.setItem(seenKey, WHATS_NEW[2].v); maybeShowUpdated();
        const cr = card.getBoundingClientRect();
        ok(!card.hidden && cr.height > 0 && $('#wn-card-title').textContent === `Updated to v${APP_VERSION.v}` && !$('#wn-card-more').hidden
           && $('#wn-card-more').textContent === "Plus 1 earlier update you haven't seen." && $$('#wn-card-list li').length === APP_VERSION.en.length,
           'D-34: after skipping one version, the card shows the newest lines and "Plus 1 earlier update"', card.textContent.replace(/\s+/g, ' ').slice(0, 160));
        ok(localStorage.getItem(seenKey) === APP_VERSION.v, 'D-34: it is marked seen as it shows');
        ok(cr.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1, 'D-34: the card fits the screen');
        if (phone) ok($$('.wn-card-acts .btn', card).every(b => b.getBoundingClientRect().height >= 39.5), 'D-34: Got it and See all changes are 40px tall on the phone');
        state.language = 'zh'; applyLanguage();
        ok($('#wn-card-title').textContent === `已更新到 v${APP_VERSION.v}` && $('#l-version').textContent === `PFMT v${APP_VERSION.v} · ${APP_VERSION.date.slice(0, 4)}年${+APP_VERSION.date.slice(5, 7)}月${+APP_VERSION.date.slice(8)}日`
           && $('#nav-backup').textContent.includes('立即备份') && $('[data-lkey="set_backup_btn"]').textContent === '立即备份' && $('[data-lkey="wn_got_it"]').textContent === '知道了',
           'D-34, D-29: in 中文 the card, the version, Back up now and Got it change language', `${$('#wn-card-title').textContent} · ${$('#l-version').textContent}`);
        state.language = 'en'; applyLanguage();
        $('[data-lkey="wn_got_it"]').click();
        ok(card.hidden, 'D-34: Got it closes the card');
        maybeShowUpdated();
        ok(card.hidden, 'D-34: and it doesn\'t come back');
        localStorage.setItem(seenKey, WHATS_NEW[1].v); maybeShowUpdated();
        ok(!card.hidden && $('#wn-card-more').hidden, 'D-34: one version behind: no "Plus" line');
        $('[data-lkey="wn_see_all"]').click();
        ok(card.hidden && wnm.classList.contains('open'), 'D-34: See all changes closes the card and opens What\'s new');
        closeWhatsNew();
        // Never over the sign-in screen or the PIN lock.
        localStorage.setItem(seenKey, WHATS_NEW[1].v);
        const ol = $('#login-overlay'); ol.style.display = 'flex'; showAuthPanel('pinlock');
        maybeShowUpdated();
        ok(card.hidden && localStorage.getItem(seenKey) === WHATS_NEW[1].v, 'D-34: with the PIN lock on screen, nothing shows and nothing is marked seen');
        ol.style.display = 'none'; showAuthPanel('login');
        localStorage.setItem(seenKey, APP_VERSION.v);

        state.transactions = keepT; state.accounts = keepA; state.bills = keepBills; state.notes = keepNotes;
        state.balancesMasked = keepMask; state.userId = keepUser; state.filterMonth = keepMonth; saveState(); renderAll();
      }

      // ── Empty states ────────────────────────────────────────────────────
      const savedT = state.transactions, savedA = state.accounts;
      state.transactions = []; renderAll(); nav('analytics'); await wait(10);
      ok(/Add transactions to see breakdown/.test($('#analytics-chart').textContent), 'empty: the breakdown shows its empty state');
      ok(/No income or spending/.test($('#monthly-summary').textContent), 'empty: Monthly In & Out shows its empty state');
      openStatement(mk);
      ok(/Wise USD/.test($('#stmt-paper').textContent) && !/NaN|undefined/.test($('#stmt-paper').textContent), 'empty: a month with no transactions still shows account balances');
      state.accounts = []; renderStatement();
      ok(/Nothing recorded/.test($('#stmt-paper').textContent), 'empty: no accounts and no transactions says nothing was recorded');
      closeStatement();
      state.transactions = savedT; state.accounts = savedA; renderAll(); nav('analytics');
    } catch (e) {
      R.push({ ok: false, name: 'the checks ran to the end', detail: e.stack });
    }
    const pre = document.createElement('pre');
    pre.id = 'e2e';
    pre.textContent = JSON.stringify({ results: R, errors });
    document.body.appendChild(pre);
  }, 80);
