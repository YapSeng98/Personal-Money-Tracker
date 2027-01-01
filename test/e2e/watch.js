  // ── Apple Watch & Shortcuts (Settings) and the ⌚ mark on rows (v2.9) ──────
  // Runs inside the page when ?view=watch (node test/e2e/run.js --watch).
  // Signed in against the fake server (no network): the device list read by its
  // 8 columns, Add a device key (the key shown once, only its sha256 sent),
  // Copy key, Done, the refusals worded, Revoke (停用) with its confirm, offline,
  // the table not made yet (before migration 021), signed out; the row marks by
  // label (watch, phone, the Shortcuts layers, none for Telegram); 44 px taps and
  // nothing wider than the screen. &lang=zh runs it in 中文. &shot=<state> only
  // sets a state up for run.js's screenshots (window.__waReady).
  { const WAVIEW = P.get('view') === 'watch';
  if (WAVIEW) setTimeout(async () => {
    const R = [], errors = [];
    window.addEventListener('error', e => errors.push('error: ' + e.message + ' @ ' + String(e.error && e.error.stack || '').split('\n').slice(1, 4).join(' | ')));
    window.addEventListener('unhandledrejection', e => errors.push('rejection: ' + ((e.reason && e.reason.message) || e.reason)));
    const ok = (cond, name, detail) => R.push({ ok: !!cond, name, detail: cond ? '' : String(detail === undefined ? '' : detail) });
    const $ = (sel, root = document) => root.querySelector(sel);
    const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
    const frame = () => new Promise(r => requestAnimationFrame(() => r()));
    const until = async (fn, ms = 5000) => { const end = performance.now() + ms; for (;;) { let v; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (performance.now() > end) return null; await frame(); } };
    const ZH = P.get('lang') === 'zh', SHOT = P.get('shot');
    const T = k => (TRANSLATIONS[ZH ? 'zh' : 'en'][k]);
    const txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
    const vis = el => !!(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    const finish = () => { const pre = document.createElement('pre'); pre.id = 'e2e'; pre.textContent = JSON.stringify({ results: R, errors }); document.body.appendChild(pre); };
    const today = localDateStr();
    const ago = s => new Date(Date.now() - s * 1000).toISOString();
    const K1 = '11111111-1111-4111-8111-111111111111', K2 = '22222222-2222-4222-8222-222222222222', K3 = '33333333-3333-4333-8333-333333333333';
    const KEYS = () => [
      { id: K1, label: 'Apple Watch', device: 'watch', lang: 'en', created_at: '2026-12-23T02:00:00Z', last_used_at: ago(60), uses: 4, revoked_at: null },
      { id: K2, label: 'iPhone', device: 'phone', lang: 'en', created_at: '2026-12-23T03:00:00Z', last_used_at: null, uses: 0, revoked_at: null },
      { id: K3, label: 'Old phone', device: 'phone', lang: 'en', created_at: '2026-11-01T03:00:00Z', last_used_at: '2026-11-20T03:00:00Z', uses: 9, revoked_at: '2026-12-01T00:00:00Z' }];
    const wrow = (id, description, amount, notes) => ({ id, date: today, type: 'expense', amount, category: 'Food & Drink', description, account: 'DBS Checking', currency: 'SGD', notes, created: today + ' 09:00:00' });
    const ROWS = [wrow('wa1', 'Coffee', 5.8, 'Added from Apple Watch'), wrow('wa2', 'Taxi', 12.4, 'Added from iPhone'), wrow('wa3', 'Lunch', 13.2, 'Added from Telegram'),
                  wrow('wa4', 'Kopi', 2, 'Added from Old phone'), wrow('wa5', 'Bread', 3, 'Added from Kitchen tablet'), wrow('wa6', 'Plain', 4, '')];
    const rpcs = [], rpcMode = {};
    let n = 100;
    window.__sb.onRpc = (name, args) => {
      rpcs.push({ name, args: JSON.parse(JSON.stringify(args || {})) });
      if (rpcMode[name]) return rpcMode[name](args);
      if (name === 'pfmt_watch_key_add') {
        const id = `44444444-4444-4444-8444-${String(++n).padStart(12, '0')}`;
        window.__sb.tables.pfmt_watch_keys.push({ id, label: args.p_label, device: args.p_device, lang: args.p_lang, created_at: new Date().toISOString(), last_used_at: null, uses: 0, revoked_at: null });
        return { data: id, error: null };
      }
      if (name === 'pfmt_watch_key_revoke') {
        const k = window.__sb.tables.pfmt_watch_keys.find(x => x.id === args.p_id && !x.revoked_at);
        if (k) k.revoked_at = new Date().toISOString();
        return { data: !!k, error: null };
      }
      return { data: null, error: null };
    };
    Object.assign(state, { userId: 'u-wa', userEmail: 'qa@example.invalid', language: ZH ? 'zh' : 'en', filterMonth: localYM() });
    state.transactions = ROWS.concat(state.transactions);
    window.__sb.tables.pfmt_watch_keys = KEYS();
    saveState();
    renderAll();
    const copied = [];
    try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async s => { copied.push(s); } } }); } catch (e) { /* kept */ }
    const openWatch = async () => {
      showView('settings', document.querySelector('.nav-item[onclick*="\'settings\'"]'));
      setSettingsGroup('watch');
      return until(() => _wa.status === 'ready' && vis($('#wa-panel')) && $('#wa-devs, #wa-empty'));
    };
    const toastText = () => txt($('#toast') || $('.toast'));

    if (SHOT) {
      // Screenshot states for run.js (--watch-shots); no checks.
      if (SHOT === 'empty') window.__sb.tables.pfmt_watch_keys = [];
      await openWatch();
      if (SHOT === 'form') { waOpenForm(); waPick('device', 'phone'); }
      if (SHOT === 'key') { waOpenForm(); waPick('device', 'phone'); _wa.form.label = 'iPad'; await waMakeKey(); }
      if (SHOT === 'revoke') { waRevoke(K1); await until(() => document.getElementById('confirm-modal').classList.contains('open')); }
      if (SHOT === 'rows') { showView('transactions', document.querySelectorAll('.nav-item')[1]); if (typeof setTxnView === 'function') setTxnView('list'); await until(() => $('.txn-row[data-tid="wa1"]')); }
      await document.fonts.ready;
      window.__waReady = true;
      return;
    }

    try {
      // ── the tab, signed in ──
      ok(await openWatch(), 'the Apple Watch & Shortcuts tab opens and lists the devices');
      const tab = $('#set-tab-watch');
      ok(tab && !tab.hidden && txt(tab) === T('wa_tab') && tab.getAttribute('aria-selected') === 'true', `the tab reads "${T('wa_tab')}" and is selected`, tab && txt(tab));
      ok($$('#view-settings .settings-section').filter(vis).every(s => s.dataset.group === 'watch') && vis($('#wa-setup')), 'only this tab\'s two sections show: the panel and How to set up');
      ok(txt($('#wa-intro')) === T('wa_intro'), 'the intro', txt($('#wa-intro')));
      const reads = window.__sb.calls.filter(c => c.table === 'pfmt_watch_keys' && c.op === 'select');
      ok(reads.length && reads.every(c => c.cols === 'id,label,device,lang,created_at,last_used_at,uses,revoked_at'), 'the list reads the 8 named columns, never * (the hash isn\'t granted)', reads.map(c => c.cols).join(' | '));
      const devs = $$('#wa-devs .wa-dev');
      ok(devs.length === 2 && devs.map(d => txt($('.wa-dev-n', d))).join('|') === 'Apple Watch|iPhone', 'two live devices; the revoked one is not listed', devs.map(d => txt(d)).join(' | '));
      const sub = d => txt($('.setting-sub', d));
      ok(ZH ? /^12月23日 周三添加 · (今天 \d\d:\d\d|\d+月\d+日 周.)用过$/.test(sub(devs[0])) && sub(devs[1]) === '12月23日 周三添加 · 还没用过'
            : /^Added Wed 23 Dec · last used (today \d\d:\d\d|\w{3} \d+ \w{3})$/.test(sub(devs[0])) && sub(devs[1]) === 'Added Wed 23 Dec · not used yet',
         'each device: when it was added and when last used', devs.map(sub).join(' | '));
      const rv = $$('.wa-revoke');
      ok(rv.length === 2 && rv.every(b => txt(b) === T('wa_revoke')) && rv[0].getAttribute('aria-label') === `${T('wa_revoke')} Apple Watch`, `Revoke reads "${T('wa_revoke')}" and names its device`, rv.map(b => b.getAttribute('aria-label')).join(' | '));
      ok(txt($('#wa-url')) === 'https://oqsqfrpblinvsizitmgl.supabase.co/functions/v1/pfmt-watch-add' && $$('#wa-setup-body ol.wa-steps')[0].children.length === 5 && $$('#wa-setup-body ol.wa-steps')[1].children.length === 9,
         'How to set up: 5 steps, the shortcut\'s address, and the 9 build steps', txt($('#wa-url')));
      ok(/Never share this shortcut|请勿分享此快捷指令/.test(txt($('#wa-setup-body'))), 'the never-share line');

      // ── layout: 44 px taps, nothing wider than the screen, text ≥ 12 px ──
      const layout = (where) => {
        const btns = $$('#wa-panel button, #wa-setup button, #wa-setup summary, #wa-panel input').filter(vis);
        const small = btns.filter(b => b.getBoundingClientRect().height < 43.5);
        ok(btns.length && !small.length, `${where}: every control is at least 44 px tall`, small.map(b => (b.id || txt(b)) + ' ' + b.getBoundingClientRect().height.toFixed(1)).join(' | '));
        const wide = [...$$('#wa-panel *'), ...$$('#wa-setup *')].filter(el => vis(el) && el.getBoundingClientRect().right > innerWidth + 0.5);
        ok(!wide.length && document.documentElement.scrollWidth <= innerWidth, `${where}: nothing runs past the screen`, wide.slice(0, 4).map(el => el.tagName + '.' + el.className + ' ' + el.getBoundingClientRect().right.toFixed(0)).join(' | '));
        const tiny = [...$$('#wa-panel *'), ...$$('#wa-setup *')].filter(el => vis(el) && [...el.childNodes].some(c => c.nodeType === 3 && c.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 12);
        ok(!tiny.length, `${where}: text is 12 px or larger`, tiny.slice(0, 4).map(el => txt(el).slice(0, 30) + ' ' + getComputedStyle(el).fontSize).join(' | '));
      };
      layout('the device list');

      // ── the row marks ──
      showView('transactions', document.querySelectorAll('.nav-item')[1]);
      if (typeof setTxnView === 'function') setTxnView('list');
      await until(() => $('.txn-row[data-tid="wa1"]'));
      const mark = id => $(`.txn-row[data-tid="${id}"] .txn-meta .wa-mark`);
      const kind = el => !el ? 'none' : /rx="3\.2"/.test(el.innerHTML) ? 'watch' : /rx="2\.5"/.test(el.innerHTML) ? 'phone' : /M12 3 3 8l9 5 9-5z/.test(el.innerHTML) ? 'shortcut' : '?';
      ok(['wa1', 'wa2', 'wa3', 'wa4', 'wa5', 'wa6'].map(id => kind(mark(id))).join(',') === 'watch,phone,none,phone,shortcut,none',
         'the marks: Apple Watch ⌚, iPhone a phone, Telegram none, a revoked phone still a phone, an unknown label the Shortcuts layers, no note none',
         ['wa1', 'wa2', 'wa3', 'wa4', 'wa5', 'wa6'].map(id => kind(mark(id))).join(','));
      ok(mark('wa1') && mark('wa1').getAttribute('role') === 'img' && mark('wa1').getAttribute('aria-label') === (ZH ? '来自 Apple Watch' : 'Added from Apple Watch'),
         'the mark speaks "Added from Apple Watch" (来自 Apple Watch)', mark('wa1') && mark('wa1').getAttribute('aria-label'));
      ok(/Added from Apple Watch/.test(txt($('.txn-row[data-tid="wa1"] .txn-note'))), 'the row\'s note still reads "Added from Apple Watch"');

      // ── add a device key: shown once, only its hash sent ──
      await openWatch();
      $('#wa-add').click();
      await until(() => $('#wa-name'));
      const pressed = () => $$('.wa-form .wa-seg button[aria-pressed="true"]').map(b => txt(b)).join('|');
      ok($('#wa-name').value === 'Apple Watch 2' && pressed() === `Apple Watch|${ZH ? '中文' : 'English'}`, 'the form: Apple Watch, a free name ("Apple Watch 2"), replies in the app\'s language', `${$('#wa-name').value} · ${pressed()}`);
      $$('.wa-form .wa-seg button')[1].click();
      await until(() => $('#wa-name').value === 'iPhone 2');
      ok($('#wa-name').value === 'iPhone 2' && /iPhone/.test(pressed()), 'iPhone: the name follows ("iPhone 2")', $('#wa-name').value);
      layout('the add form');
      const type = async v => { const i = $('#wa-name'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
      await type('   '); $('#wa-make').click();
      await until(() => txt($('#wa-err')));
      ok(txt($('#wa-err')) === T('wa_label_bad') && !rpcs.length, 'no name: asked for one, nothing sent', txt($('#wa-err')));
      await type('IPHONE'); $('#wa-make').click();
      await until(() => txt($('#wa-err')) === T('wa_label_used'));
      ok(txt($('#wa-err')) === T('wa_label_used') && !rpcs.length, 'a name in use (any case): "That name is in use. Pick another.", nothing sent', txt($('#wa-err')));
      await type('TELEGRAM'); $('#wa-make').click();
      await until(() => txt($('#wa-err')) === T('wa_label_tg'));
      ok(txt($('#wa-err')) === T('wa_label_tg') && !rpcs.length, 'the name "Telegram" (any case) is refused: it is the Telegram bot\'s own note; nothing sent', txt($('#wa-err')));
      await type('iPad'); $('#wa-make').click();
      await until(() => $('#wa-key-v'), 8000);
      const shown = txt($('#wa-key-v')), key = shown.replace(/\s+/g, '');
      ok(/^pfw_( [A-Za-z0-9_-]{4}){10} [A-Za-z0-9_-]{3}$/.test(shown) && key.length === 47, 'the key: pfw_ and 43 characters, shown in groups of 4', shown.length);
      const add = rpcs.find(r => r.name === 'pfmt_watch_key_add');
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))].map(b => b.toString(16).padStart(2, '0')).join('');
      ok(add && add.args.p_key_hash === hash && add.args.p_label === 'iPad' && add.args.p_device === 'phone' && add.args.p_lang === (ZH ? 'zh' : 'en') && Object.keys(add.args).length === 4,
         'pfmt_watch_key_add gets only sha256(key), the name, the language and the device', JSON.stringify(add && add.args));
      const leaks = [JSON.stringify(rpcs), JSON.stringify(window.__sb.calls), JSON.stringify(state), ...Object.keys(localStorage).map(k => localStorage.getItem(k))].filter(s => s && s.includes(key.slice(4)));
      ok(!leaks.length, 'the key is in no request, no state, and nothing on this device\'s storage', leaks.length);
      ok(txt($('.wa-key-h')) === (ZH ? 'iPad 的新密钥' : 'New key for iPad') && /Shown once|只显示一次/.test(txt($('.wa-key'))), 'the key box: "New key for iPad", "Shown once."');
      layout('the new key');
      $('.wa-key .btn-primary').click();
      await until(() => copied.length);
      ok(copied[0] === key, 'Copy key copies it with no spaces', copied[0] && copied[0].length);
      ok(await until(() => toastText().includes(T('wa_copied'))), `the toast says "${T('wa_copied')}"`, toastText());
      $$('.wa-key button').find(b => txt(b) === T('wa_hide')).click();
      await until(() => !$('#wa-key-v'));
      ok(!$('#wa-key-v') && !document.body.innerHTML.includes(key.slice(4)), 'Done, hide key: the key is gone from the page');
      await until(() => $$('#wa-devs .wa-dev').length === 3);
      ok($$('#wa-devs .wa-dev').map(d => txt($('.wa-dev-n', d))).includes('iPad'), 'the new device is in the list');

      // ── the server's refusals, worded ──
      rpcMode.pfmt_watch_key_add = () => ({ data: null, error: { code: '23514', message: 'PFMT_WATCH_MAX 5' } });
      $('#wa-add').click(); await until(() => $('#wa-name')); await type('Watch X'); $('#wa-make').click();
      ok(await until(() => txt($('#wa-err')) === T('wa_max')), 'the server\'s PFMT_WATCH_MAX: "You have 5 keys. Revoke one first."', txt($('#wa-err')));
      rpcMode.pfmt_watch_key_add = () => ({ data: null, error: { code: '23505', message: 'PFMT_WATCH_LABEL_USED' } });
      $('#wa-make').click();
      ok(await until(() => txt($('#wa-err')) === T('wa_label_used')), 'the server\'s PFMT_WATCH_LABEL_USED: "That name is in use."', txt($('#wa-err')));
      rpcMode.pfmt_watch_key_add = () => ({ data: null, error: { code: '22023', message: 'PFMT_WATCH_LABEL_RESERVED' } });
      $('#wa-make').click();
      ok(await until(() => txt($('#wa-err')) === T('wa_label_tg')), 'the server\'s PFMT_WATCH_LABEL_RESERVED (021): "That name is kept for Telegram."', txt($('#wa-err')));
      // The answer is lost after the server saved the key: the list is read again, so that key shows (and can be revoked).
      rpcMode.pfmt_watch_key_add = args => {
        window.__sb.tables.pfmt_watch_keys.push({ id: '44444444-4444-4444-8444-999999999999', label: args.p_label, device: args.p_device, lang: args.p_lang, created_at: new Date().toISOString(), last_used_at: null, uses: 0, revoked_at: null });
        return { data: null, error: { message: 'Failed to fetch' } };
      };
      const listReads = () => window.__sb.calls.filter(c => c.table === 'pfmt_watch_keys' && c.op === 'select').length, reads0 = listReads();
      await type('Lost reply'); $('#wa-make').click();
      ok(await until(() => $$('#wa-devs .wa-dev-n').some(e => txt(e) === 'Lost reply')) && listReads() > reads0,
         'the answer to "make a key" is lost after the server saved it: the list is read again and shows that device, so it can be revoked', $$('#wa-devs .wa-dev-n').map(txt).join(' | '));
      ok(txt($('#wa-err')) === tFill('wa_make_failed', { why: 'Failed to fetch' }) && !$('#wa-key-v'), 'the form still says it couldn\'t make the key, and shows no key', txt($('#wa-err')));
      delete rpcMode.pfmt_watch_key_add;
      $$('.wa-form button').find(b => txt(b) === T('wa_cancel')).click();
      await until(() => !$('.wa-form'));

      // ── revoke ──
      $$('.wa-revoke')[0].click();
      await until(() => document.getElementById('confirm-modal').classList.contains('open'));
      const cancelBtn = $('#confirm-modal .confirm-actions .btn-ghost');
      ok(txt($('#confirm-title')) === (ZH ? '停用 Apple Watch？' : 'Revoke Apple Watch?') && txt($('#confirm-msg')) === T('wa_revoke_msg') && txt($('#confirm-ok-btn')) === T('wa_revoke') && txt(cancelBtn) === T('wa_keep'),
         `the confirm: "${ZH ? '停用 Apple Watch？' : 'Revoke Apple Watch?'}", ${T('wa_revoke')} · ${T('wa_keep')}`, `${txt($('#confirm-title'))} | ${txt($('#confirm-ok-btn'))} | ${txt(cancelBtn)}`);
      $('#confirm-ok-btn').click();
      await until(() => rpcs.some(r => r.name === 'pfmt_watch_key_revoke') && !$$('#wa-devs .wa-dev-n').some(e => txt(e) === 'Apple Watch'));
      const rev = rpcs.find(r => r.name === 'pfmt_watch_key_revoke');
      ok(rev && rev.args.p_id === K1 && Object.keys(rev.args).length === 1, 'Revoke sends only the key\'s id to pfmt_watch_key_revoke', JSON.stringify(rev && rev.args));
      ok(!$$('#wa-devs .wa-dev-n').some(e => txt(e) === 'Apple Watch') && toastText().includes(ZH ? '已停用 Apple Watch' : 'Apple Watch revoked'), 'the device leaves the list; the toast says so', toastText());
      ok(txt(cancelBtn) !== T('wa_keep'), 'the confirm\'s other button reads its usual word again afterwards', txt(cancelBtn));
      const watchRow = () => kind($('.txn-row[data-tid="wa1"] .txn-meta .wa-mark'));
      showView('transactions', document.querySelectorAll('.nav-item')[1]); await until(() => $('.txn-row[data-tid="wa1"]'));
      ok(watchRow() === 'watch', 'rows the revoked watch logged keep their ⌚ (a revoked key still names its device)', watchRow());

      // ── offline ──
      await openWatch();
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      window.dispatchEvent(new Event('offline'));
      await until(() => $('#wa-offline'));
      ok(txt($('#wa-offline')) === T('wa_offline') && $('#wa-add').disabled && $$('.wa-revoke').every(b => b.disabled), 'offline: "Connect to the internet to add or revoke a key."; Add and Revoke wait', txt($('#wa-offline')));
      delete navigator.onLine;
      window.dispatchEvent(new Event('online'));
      await until(() => !$('#wa-offline'));
      ok(!$('#wa-offline') && !$('#wa-add').disabled, 'back online: they work again');

      // ── before migration 021: the table isn't there ──
      window.__sb.failSelect.pfmt_watch_keys = { code: 'PGRST205', message: "Could not find the table 'public.pfmt_watch_keys' in the schema cache" };
      resetWatch(); await loadWatchKeys();
      ok(txt($('#wa-not-ready')) === T('wa_not_ready') && !$('#wa-add'), 'no table yet: it says it isn\'t switched on yet, and offers no button that can\'t work', txt($('#wa-body')));
      delete window.__sb.failSelect.pfmt_watch_keys;
      window.__sb.failSelect.pfmt_watch_keys = { code: '500', message: 'down' };
      resetWatch(); await loadWatchKeys();
      ok(txt($('#wa-failed')).startsWith(T('wa_load_failed')), 'the list can\'t be read: it says so, with Try again', txt($('#wa-body')));
      delete window.__sb.failSelect.pfmt_watch_keys;
      $$('#wa-failed button')[0].click();
      ok(await until(() => $('#wa-devs')), 'Try again reads it');

      // ── signed out ──
      state.userId = null; renderWatchPanel();
      ok($('#set-tab-watch').hidden && $$('#view-settings .set-tab.active').map(b => b.dataset.group).join() === 'account', 'signed out: the tab is hidden and Settings goes back to Account');
    } catch (e) { ok(false, 'the checks ran to the end', e && e.stack); }
    finish();
  }, 0); }
