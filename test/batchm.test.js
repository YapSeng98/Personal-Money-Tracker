#!/usr/bin/env node
/*
 * Batch M's app parts: one group per item, checked against PLAN.md (M-01,
 * M-02, M-03's messages, M-05, M-07, M-08), batch-m-design.md §1–§4 and the
 * wording in batch3-m-wording.md §4–§9. Finance's transfer rule at the 013
 * limit is in outbox.test.js; its plain-words message is here.
 *
 * Run:  node test/batchm.test.js
 *
 * Loads the REAL functions out of index.html and runs them against stubs: a
 * page with only the boxes they touch, an address bar, and a Supabase client
 * that records every call and answers as told. Nothing is sent anywhere.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function extract(name) {
  for (const p of [new RegExp(`\\n(?:async )?function ${name}\\s*\\(`), new RegExp(`\\nconst ${name}\\s*=`)]) {
    const m = HTML.match(p);
    if (!m) continue;
    const start = m.index + 1;
    const line = HTML.slice(start, HTML.indexOf('\n', start));
    if (line.startsWith('const ') && /;\s*(\/\/.*)?$/.test(line)) return line;
    if (!line.startsWith('const ')) {
      // A one-line function ends on its own line; a longer one at the first "}" line.
      const opens = (line.match(/{/g) || []).length, closes = (line.match(/}/g) || []).length;
      if (opens && opens === closes) return line;
      return HTML.slice(start, HTML.indexOf('\n}', start) + 2);
    }
    const brace = HTML.indexOf('{', start);
    let depth = 0;
    for (let i = brace; i < HTML.length; i++) {
      if (HTML[i] === '{') depth++;
      else if (HTML[i] === '}' && --depth === 0) return HTML.slice(start, i + 1) + (HTML.slice(i + 1, i + 3) === ');' ? ');' : '');
    }
  }
  throw new Error(`could not find ${name} in index.html`);
}

const NAMES = [
  'TRANSLATIONS', 't', 'tFill', 'LIMIT_THINGS', 'limitText', 'noteRefusal', 'opGroup', 'rejectedUnit', 'retryRejected', 'discardRejected',
  'receiptSpace', 'attachReceipt',
  'showAuthPanel', 'captchaKey', 'loadCaptcha', 'useCaptcha', 'renderCaptcha', 'captchaToken', 'resetCaptcha', 'captchaMessage',
  'isCaptchaErr', 'isNetErr', 'secondsIn', 'authErrorText', 'pwChars', 'authRedirect', 'readAuthLink', 'renderAuthBanner', 'cleanAuthUrl', 'sayIn',
  'resendConfirm', 'openForgot', 'sendResetLink', 'showNewPassword', 'saveNewPassword', 'cancelNewPassword',
  'doSNLogin', 'doSNRegister', 'submitPinRecovery', 'changePassword',
  'tableMissing', 'readTelegramLink', 'loadTelegramLink', 'stopTgPoll', 'linkTelegram', 'checkTgLinked', 'unlinkTelegram', 'renderTelegramLink',
  '_notifyStatus', 'renderNotifySettings', 'saveNotifySettings', 'notifyErrorText', 'sendTestNotification', 'personalDefaults'];

// ── The stubs ────────────────────────────────────────────────────────────────
const el = () => {
  let v = ''; const cls = new Set();
  return { dataset: {}, hidden: false, disabled: false, textContent: '', innerHTML: '', style: {}, href: '', className: '', onclick: null, clientWidth: 320,
    get value() { return v; }, set value(x) { v = String(x); },
    classList: { toggle(c, on) { if (on === undefined) on = !cls.has(c); on ? cls.add(c) : cls.delete(c); return on; },
      contains: c => cls.has(c), add: c => cls.add(c), remove: c => cls.delete(c) } };
};
let boxes = {};
const scripts = [];
const document = { getElementById: id => boxes[id] || (boxes[id] = el()), createElement: () => ({}), head: { appendChild: s => scripts.push(s) } };
const box = id => document.getElementById(id);
const window = {};
const loc = { hostname: 'localhost', origin: 'http://localhost:8934', pathname: '/index.html', search: '', hash: '',
  get href() { return this.origin + this.pathname + this.search + this.hash; } };
const urls = [];
const history = { replaceState: (a, b, u) => { urls.push(u); } };

const log = { calls: [], toasts: [], confirms: [], auth: [], notify: [] };
let answers = {};          // per auth method: what the next call returns
let confirmAnswer = true;
const sb = {
  auth: new Proxy({}, { get: (_, method) => async (...args) => {
    log.auth.push({ method, args });
    const a = answers[method];
    if (a instanceof Error) throw a;
    return typeof a === 'function' ? a(...args) : (a || { data: {}, error: null });
  } }),
  from: table => {
    const q = { table, filters: [] };
    const api = {
      select: c => { q.op = 'select'; q.cols = c; return api; },
      delete: () => { q.op = 'delete'; return api; },
      update: p => { q.op = 'update'; q.patch = p; return api; },
      eq: (k, v) => { q.filters.push([k, v]); return api; },
      maybeSingle: () => api,
      then: (res, rej) => { log.calls.push(q); const a = answers['from:' + table + ':' + q.op]; return Promise.resolve(typeof a === 'function' ? a(q) : (a || { data: null, error: null })).then(res, rej); }
    };
    return api;
  },
  functions: { invoke: async (name, opts) => { log.calls.push({ fn: name, opts }); const a = answers['fn:' + name]; return typeof a === 'function' ? a(opts) : a; } },
  rpc: async name => { log.calls.push({ rpc: name }); return answers['rpc:' + name] || { data: null, error: null }; },
  storage: { from: () => ({ upload: async () => answers.upload || { error: null } }) }
};
const state = { currency: 'SGD', language: 'en', userId: 'u1', userEmail: 'me@example.test', transactions: [], outbox: [], outboxRejected: [] };
const STUBS = {
  state, document, window, location: loc, history, sb, navigator: { onLine: true },
  saveState: () => {}, renderAll: () => {}, renderSyncBadge: () => {}, closeSyncProblems: () => {}, syncNow: async () => {},
  openSyncProblems: () => {}, flushOutbox: async () => {}, dbUpdate: async () => {}, removeReceiptFile: () => {}, _snId: x => x.id,
  showToast: (msg, type) => { log.toasts.push({ msg, type }); },
  showConfirm: (title, msg, ok) => { log.confirms.push({ title, msg, ok }); return Promise.resolve(confirmAnswer); },
  _onSNAuthSuccess: async session => { log.auth.push({ method: '_onSNAuthSuccess', args: [session] }); },
  _setLoginLoading: () => {}, prefsRow: () => ({}), outbox: () => state.outbox, rejectedWrites: () => state.outboxRejected,
  notesTableMissing: e => !!e && (e.code === 'PGRST205' || e.code === '42P01'),
  _callNotify: async mode => { log.notify.push(mode); const a = answers.notify; if (a instanceof Error) throw a; return a || {}; },
  setInterval: () => 1, clearInterval: () => {},
  console: { warn() {}, log() {}, error() {} }
};
const prelude = `
  let _bootHash = '', _bootSearch = '', _recoveryPending = false;
  let _authBanner = null, _confirmEmail = '', _recoverySession = null, _tgCode = null, _tgPoll = null, _receiptBlob = null, _receiptRemove = false;
  const PFMT_HOST = 'yapseng98.github.io', TURNSTILE_SITE_KEY = '', TURNSTILE_TEST_KEY = '1x00000000000000000000AA';
  const _cf = { state: 'idle', widgets: {} };
`;
const src = prelude + NAMES.map(extract).join('\n') + `
  ; return { ${NAMES.join(',')},
    setBoot(h, s) { _bootHash = h; _bootSearch = s; }, setRecovery(v) { _recoveryPending = v; }, recovery: () => _recoveryPending,
    banner: () => _authBanner, setBanner(b) { _authBanner = b; }, cf: _cf, setConfirmEmail(e) { _confirmEmail = e; },
    tgCode: () => _tgCode, setTgCode(c) { _tgCode = c; }, setReceipt(b) { _receiptBlob = b; } };`;
const API = new Function(...Object.keys(STUBS), src)(...Object.values(STUBS));

let failed = 0, passed = 0;
function ok(cond, label, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); return; }
  failed++;
  console.log(`  FAIL  ${label}${detail ? '\n        ' + detail : ''}`);
}
const group = name => console.log('\n' + name);
const EN = API.TRANSLATIONS.en, ZH = API.TRANSLATIONS.zh;
const reset = () => { boxes = {}; answers = {}; confirmAnswer = true; Object.keys(log).forEach(k => { log[k] = []; }); state.language = 'en'; };
const authCall = m => log.auth.filter(c => c.method === m);
const tick = () => new Promise(r => setTimeout(r, 0));

(async () => {
  // ── M-03: the limits in plain words ────────────────────────────────────────
  group('M-03: a row over a per-person limit says so plainly');
  {
    reset();
    ok(API.limitText('PFMT_LIMIT transactions 50000') === "Not saved: you've reached the limit of 50,000 transactions. Everything already saved is safe. Ask whoever runs PFMT for a higher limit.",
       'transactions: the cap from the error, and ask for a higher limit', API.limitText('PFMT_LIMIT transactions 50000'));
    ok(API.limitText({ message: 'PFMT_LIMIT budgets 300' }) === "Not saved: you've reached the limit of 300 budgets. Everything already saved is safe. To add more, delete ones you no longer need.",
       'budgets: delete ones you no longer need');
    ok(API.limitText('PFMT_LIMIT backups 3650') === "Not saved: you've reached the limit of 3,650 rows. Everything already saved is safe.", 'any other table: "rows", no second line');
    ok(API.limitText('violates check constraint') === '' && API.limitText(null) === '', 'any other refusal: no limit words');
    state.language = 'zh';
    ok(API.limitText('PFMT_LIMIT notes 2000') === '未保存：你的备注已达 2,000 条上限。已保存的内容不受影响。 如需添加，请删除不再需要的项目。', 'in Chinese', API.limitText('PFMT_LIMIT notes 2000'));
    state.language = 'en';
    API.noteRefusal({ code: '23514', message: 'PFMT_LIMIT goals 200' }); API.noteRefusal({ code: '23514', message: 'other' });
    ok(log.toasts.length === 1 && /200 goals/.test(log.toasts[0].msg), 'a limit refusal is said at once; others only wait in Sync problems');
    ok(/esc\(limitText\(o\.lastError\) \|\| o\.lastError/.test(extract('openSyncProblems')), 'Sync problems lists the limit in words too');

    // Retry or discard a refused pair as one.
    state.userId = 'u1';
    state.outboxRejected = [
      { opId: 'a', userId: 'u1', table: 'transactions', kind: 'upsert', rowId: 'L1', payload: { transfer_group: 'tg_1' } },
      { opId: 'b', userId: 'u1', table: 'transactions', kind: 'upsert', rowId: 'L2', payload: { transfer_group: 'tg_1' } },
      { opId: 'c', userId: 'u1', table: 'transactions', kind: 'upsert', rowId: 'X', payload: {} }];
    state.outbox = [];
    API.retryRejected('a');
    ok(state.outbox.map(o => o.rowId).join() === 'L1,L2' && state.outboxRejected.map(o => o.rowId).join() === 'X', 'Try again on one leg sends both legs again, together');
    state.outboxRejected = state.outbox.splice(0); state.outboxRejected.push({ opId: 'c', userId: 'u1', table: 'transactions', kind: 'upsert', rowId: 'X', payload: {} });
    await API.discardRejected('b');
    ok(state.outboxRejected.map(o => o.rowId).join() === 'X', 'Discard on one leg gives up both');

    // The asset's link goes after its new funding leg.
    const fund = extract('updateAssetFunding');
    ok(fund.indexOf("dbInsert('transactions', { id: leg.id") < fund.indexOf("syncRow(assetRow, { transfer_group: g });"), "a new funding leg is queued before the asset's link to it");

    // Receipt space.
    reset();
    state.txnExtrasSynced = true; state.transactions = [{ id: 'r1', description: 'Lunch' }];
    API.setReceipt({ size: 10 });
    answers.upload = { error: { message: 'new row violates row-level security policy' } };
    answers['rpc:pfmt_receipt_space'] = { data: [{ used: 104857600, cap: 104857600 }], error: null };
    await API.attachReceipt('r1', Promise.resolve());
    ok(log.toasts[0] && log.toasts[0].msg === "Receipt not saved: you've used your 100 MB of receipt space. Delete old receipts to make room.", 'a receipt over the space limit says so, in MB from the server', log.toasts[0] && log.toasts[0].msg);
    reset();
    API.setReceipt({ size: 10 });
    answers.upload = { error: { message: 'Payload too large' } };
    answers['rpc:pfmt_receipt_space'] = { data: [{ used: 10, cap: 104857600 }], error: null };
    await API.attachReceipt('r1', Promise.resolve());
    ok(log.toasts[0] && /Payload too large/.test(log.toasts[0].msg), 'under the space limit, the real reason shows');
  }

  // ── M-02: the robot check ──────────────────────────────────────────────────
  group('M-02: the robot check on every password sign-in and every email, never waited on');
  {
    reset();
    loc.hostname = 'yapseng98.github.io';
    ok(API.captchaKey() === '', 'on the PFMT site with no site key yet, there is no widget');
    API.useCaptcha('auth');
    ok(!scripts.length && API.captchaToken('auth') === undefined, 'nothing loads and there is no token');
    loc.hostname = 'localhost';
    ok(API.captchaKey() === '1x00000000000000000000AA', "anywhere else, Cloudflare's always-pass test key");
    API.useCaptcha('auth');
    ok(scripts.length === 1 && /challenges\.cloudflare\.com\/turnstile\/v0\/api\.js\?render=explicit/.test(scripts[0].src), 'the widget script loads once, when a screen needs it');
    let rendered = null;
    window.turnstile = { render: (b, opts) => { rendered = opts; return 'w1'; }, reset: id => { log.calls.push({ reset: id }); } };
    window.pfmtCaptchaReady();
    ok(rendered && rendered.appearance === 'interaction-only' && rendered.sitekey === '1x00000000000000000000AA', 'it shows only when it needs a tap');
    rendered.callback('tok-1');
    ok(API.captchaToken('auth') === 'tok-1', 'its token is kept for the next call');
    ok(/const TURNSTILE_SITE_KEY = '';/.test(HTML) && /const PFMT_HOST = 'yapseng98\.github\.io';/.test(HTML), 'the site key is a constant to fill in (public), for the PFMT host only');

    // Sign in with the token, then a fresh widget.
    answers.signInWithPassword = { data: { session: { user: { id: 'u1' } } }, error: null };
    box('sn-li-username').value = 'me@example.test'; box('sn-li-password').value = 'short';
    await API.doSNLogin();
    const si = authCall('signInWithPassword')[0];
    ok(si && si.args[0].options.captchaToken === 'tok-1' && log.calls.some(c => c.reset === 'w1') && API.captchaToken('auth') === undefined,
       'Sign in sends the token, then resets the widget (a token works once)');
    ok(si.args[0].password === 'short', 'Sign in never checks length: older short passwords still work');
    // No token yet: the call still goes.
    reset();
    answers.signInWithPassword = { data: {}, error: { code: 'captcha_failed', message: 'captcha protection: request disallowed' } };
    box('sn-li-username').value = 'me@example.test'; box('sn-li-password').value = 'pw';
    await API.doSNLogin();
    ok(authCall('signInWithPassword').length === 1 && authCall('signInWithPassword')[0].args[0].options.captchaToken === undefined, 'with no token the call goes ahead anyway');
    ok(box('sn-li-err').textContent === EN.cf_not_done, 'CAPTCHA on and the check not done: "Complete the check above first."');
    ok(API.captchaMessage('auth', true) === EN.cf_expired, 'a token that was sent but refused: "The check expired"');
    API.cf.state = 'failed';
    ok(API.captchaMessage('auth', false) === EN.cf_didnt_load, "the widget didn't load: says so");
    API.cf.state = 'ready';
    ok(API.authErrorText({ code: 'over_request_rate_limit' }, 'signin') === EN.auth_too_many_tries && API.authErrorText({ code: 'over_request_rate_limit' }, 'signup') === EN.auth_too_many_accounts,
       'too many tries, or too many new accounts from one network');
    ok(API.authErrorText({ code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 42 seconds.' }, 'resend') === 'Wait 42 seconds before sending again.'
       && API.authErrorText({ code: 'over_email_send_rate_limit', message: 'x' }, 'signup') === EN.auth_too_many_emails, "the server's seconds when it gives them");

    // Forgot PIN and Change Password's check send it too.
    reset();
    rendered.callback('tok-2');
    answers.signInWithPassword = { data: {}, error: { code: 'invalid_credentials', message: 'Invalid login credentials' } };
    box('pin-recovery-username').value = 'me@example.test'; box('pin-recovery-password').value = 'x';
    await API.submitPinRecovery();
    ok(authCall('signInWithPassword')[0].args[0].options.captchaToken === 'tok-2', "App Lock's Forgot PIN sends the token");
  }

  // ── M-02 / M-08: 8 characters for new passwords ────────────────────────────
  group('M-02, M-08: new passwords need 8 characters; Change Password keeps working');
  {
    reset();
    ok(API.pwChars('👍👍👍👍👍👍👍👍') === 8 && API.pwChars('密码密码密码密码') === 8 && API.pwChars('abc') === 3, 'characters as a person sees them: an emoji or a Chinese character is one');
    Object.assign(boxes, {});
    box('sn-reg-displayname').value = 'Me'; box('sn-reg-email').value = 'new@example.test'; box('sn-reg-password').value = 'seven77'; box('sn-reg-confirm').value = 'seven77';
    await API.doSNRegister();
    ok(box('sn-reg-err').textContent === 'The password needs at least 8 characters.' && !authCall('signUp').length, 'Create account refuses 7 characters before sending');
    ok(/placeholder="Password \(8 characters or more\)"/.test(HTML) && EN.reg_pw_ph === 'Password (8 characters or more)' && ZH.reg_pw_ph === '密码（至少 8 个字符）', 'and its box says so');

    // Change Password.
    reset();
    box('prof-pw-current').value = 'old-pass'; box('prof-pw-new').value = 'seven77'; box('prof-pw-confirm').value = 'seven77';
    await API.changePassword();
    ok(log.toasts[0].msg === EN.pw_new_min8 && !authCall('signInWithPassword').length, 'Change Password: 6 is no longer enough');
    reset();
    API.cf.widgets.pw = { id: 'w2', token: 'tok-pw', failed: false };
    box('prof-pw-current').value = 'old-pass'; box('prof-pw-new').value = 'eight888'; box('prof-pw-confirm').value = 'eight888';
    answers.signInWithPassword = { data: {}, error: null };
    answers.updateUser = { data: {}, error: { code: 'reauthentication_needed', message: 'reauth' } };
    await API.changePassword();
    ok(authCall('signInWithPassword')[0].args[0].options.captchaToken === 'tok-pw', "Change Password's current-password check sends its own widget's token");
    ok(log.toasts[0].msg === 'Sign in again, then change your password.' && ZH.pw_reauth, 'if Supabase ever wants a fresh sign-in, it says so and changes nothing');
    reset();
    box('prof-pw-current').value = 'old-pass'; box('prof-pw-new').value = 'eight888'; box('prof-pw-confirm').value = 'eight888';
    answers.signInWithPassword = { data: {}, error: { code: 'captcha_failed', message: 'captcha' } };
    await API.changePassword();
    ok(log.toasts[0].msg === EN.cf_not_done && !authCall('updateUser').length, 'a refused robot check on Change Password says so and changes nothing');
  }

  // ── M-01: confirm your email ───────────────────────────────────────────────
  group('M-01: after Create account, a panel to check the inbox; signing in unconfirmed says so');
  {
    reset();
    loc.hostname = 'localhost';
    box('sn-reg-displayname').value = 'Me'; box('sn-reg-email').value = 'new@example.test'; box('sn-reg-password').value = 'eight888'; box('sn-reg-confirm').value = 'eight888';
    answers.signUp = { data: { session: null, user: { id: 'n1' } }, error: null };
    await API.doSNRegister();
    const su = authCall('signUp')[0];
    ok(su && su.args[0].options.emailRedirectTo === 'http://localhost:8934/index.html', 'on localhost the link comes back to this page, bare');
    ok(box('panel-confirm').classList.contains('active') && box('sn-cf-body').textContent === 'Open the link sent to new@example.test to confirm your email, then sign in here.',
       'a "Check your inbox" panel names the email, not a toast');
    loc.hostname = 'yapseng98.github.io'; loc.origin = 'https://yapseng98.github.io'; loc.pathname = '/Personal-Money-Tracker/';
    ok(API.authRedirect('confirm') === 'https://yapseng98.github.io/Personal-Money-Tracker/?link=confirm' && API.authRedirect('reset').endsWith('?link=reset'),
       'on the PFMT site the link says which kind it is');
    loc.hostname = 'localhost'; loc.origin = 'http://localhost:8934'; loc.pathname = '/index.html';
    answers.resend = { data: {}, error: null };
    await API.resendConfirm('confirm');
    const rs = authCall('resend')[0];
    ok(rs && rs.args[0].type === 'signup' && rs.args[0].email === 'new@example.test' && box('sn-cf-err').textContent === 'Sent again to new@example.test.', 'Send again sends it again and says where');
    box('sn-li-username').value = 'typed@example.test';
    answers.resend = { data: {}, error: null };
    await API.resendConfirm('login');
    ok(authCall('resend').pop().args[0].email === 'typed@example.test', 'on the sign-in screen, the email in the box wins over the one from Create account');
    answers.resend = { data: {}, error: { code: 'over_email_send_rate_limit', message: 'you can only request this after 37 seconds' } };
    await API.resendConfirm('confirm');
    ok(box('sn-cf-err').textContent === 'Wait 37 seconds before sending again.', 'too soon: how many seconds to wait');

    reset();
    API.setConfirmEmail('');
    answers.signInWithPassword = { data: {}, error: { code: 'email_not_confirmed', message: 'Email not confirmed' } };
    box('sn-li-username').value = 'late@example.test'; box('sn-li-password').value = 'pw';
    await API.doSNLogin();
    ok(!box('sn-li-confirm').hidden && box('sn-li-confirm-msg').textContent === 'Confirm your email first. Open the link sent to late@example.test.' && box('sn-li-err').textContent === '',
       'signing in unconfirmed: "Confirm your email first", with Send again, not a general error');
  }

  // ── M-07 §8d: what an emailed link said ────────────────────────────────────
  group('M-07 §8d: an old or used link says which kind it was');
  {
    reset();
    API.setBoot('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid', '?link=reset');
    API.readAuthLink(null);
    ok(API.banner().key === 'link_expired_reset' && API.banner().act === 'forgot', '?link=reset: "Ask for a new one", with Forgot password?');
    API.setBoot('#error_code=otp_expired', '?link=confirm'); API.readAuthLink(null);
    ok(API.banner().key === 'link_expired_confirm' && API.banner().act === 'resend', '?link=confirm: "Sign in, or tap Send again"');
    API.setBanner(null); API.setBoot('#error_code=otp_expired', ''); API.readAuthLink(null);
    ok(API.banner().key === 'link_expired_both', 'neither (localhost, or an old link): the shared banner');
    API.setBanner(null); API.setBoot('#access_token=x&type=signup', ''); API.readAuthLink(null);
    ok(API.banner().key === 'link_confirmed', 'a confirm link that left no session: "Email confirmed. Sign in to start."');
    API.renderAuthBanner(true);
    ok(!box('auth-banner').hidden && box('auth-banner-text').textContent === EN.link_confirmed && box('auth-banner-btn').hidden, 'the banner shows on the sign-in screen');
    loc.search = '?theme=dark&link=reset'; loc.hash = '#error=access_denied&error_code=otp_expired';
    API.cleanAuthUrl();
    ok(urls.pop() === '/index.html?theme=dark', 'afterwards the address keeps its other settings but loses the link and the error, so a reload is quiet');
    loc.search = ''; loc.hash = '';
    ok(/if \(_recoveryPending \|\| \/\(error\|access_token\|type=\)\/\.test\(_bootHash\)/.test(extract('startApp'))
       && extract('startApp').indexOf('showNewPassword(session)') < extract('startApp').indexOf('appLockOn(state.bookUser)'),
       'a reset link is handled before the App Lock gate');
  }

  // ── M-07: Forgot password ──────────────────────────────────────────────────
  group('M-07: Forgot password answers the same for every email');
  {
    reset();
    box('sn-li-username').value = 'me@example.test';
    API.openForgot();
    ok(box('panel-forgot').classList.contains('active') && box('sn-fp-email').value === 'me@example.test', 'the email typed on Sign in is carried over');
    box('sn-fp-email').value = '';
    await API.sendResetLink();
    ok(box('sn-fp-err').textContent === 'Enter your email', 'an empty box asks for the email');
    box('sn-fp-email').value = 'not-an-email';
    await API.sendResetLink();
    ok(box('sn-fp-err').textContent === "That doesn't look like an email address." && !authCall('resetPasswordForEmail').length, 'not an email: checked before sending');
    const neutral = 'If an account uses who@example.test, a link to set a new password goes to that address.';
    for (const [label, answer] of [['success', { data: {}, error: null }], ['a 429 (60 seconds, or the hourly cap)', { data: {}, error: { status: 429, code: 'over_email_send_rate_limit', message: 'after 40 seconds' } }],
                                   ['any other refusal', { data: {}, error: { status: 400, code: 'unexpected_failure', message: 'x' } }]]) {
      reset();
      box('sn-fp-email').value = 'who@example.test';
      answers.resetPasswordForEmail = answer;
      await API.sendResetLink();
      ok(box('panel-forgot-sent').classList.contains('active') && box('sn-fps-body').textContent === neutral, `${label}: the same reply`);
    }
    const rp = authCall('resetPasswordForEmail')[0];
    ok(rp && rp.args[0] === 'who@example.test' && rp.args[1].redirectTo === 'http://localhost:8934/index.html' && 'captchaToken' in rp.args[1], 'it sends the email, where to come back, and the robot check');
    reset();
    box('sn-fp-email').value = 'who@example.test';
    answers.resetPasswordForEmail = { data: {}, error: { code: 'captcha_failed', message: 'captcha' } };
    await API.sendResetLink();
    ok(box('sn-fp-err').textContent === EN.cf_not_done && !box('panel-forgot-sent').classList.contains('active'), 'only a failed robot check ...');
    answers.resetPasswordForEmail = new TypeError('Failed to fetch');
    await API.sendResetLink();
    ok(box('sn-fp-err').textContent === EN.fp_no_conn, '... and no connection say anything else');

    // Set a new password.
    reset();
    API.showNewPassword({ user: { email: 'who@example.test' } });
    ok(box('panel-newpw').classList.contains('active') && box('sn-np-for').textContent === 'For who@example.test', 'the link opens Set a new password, for that email');
    box('sn-np-password').value = 'seven77'; box('sn-np-confirm').value = 'seven77';
    await API.saveNewPassword();
    ok(box('sn-np-err').textContent === EN.np_min8 && !authCall('updateUser').length, 'under 8 characters is refused before sending');
    box('sn-np-password').value = 'eight888'; box('sn-np-confirm').value = 'eight889';
    await API.saveNewPassword();
    ok(box('sn-np-err').textContent === 'Passwords do not match', 'the two boxes must match');
    box('sn-np-confirm').value = 'eight888';
    for (const [code, want] of [['same_password', EN.np_same], ['weak_password', EN.np_min8]]) {
      answers.updateUser = { data: {}, error: { code, message: code } };
      await API.saveNewPassword();
      ok(box('sn-np-err').textContent === want, `${code}: its own words`);
    }
    answers.updateUser = { data: {}, error: { code: 'session_not_found', status: 403, message: 'gone' } };
    await API.saveNewPassword();
    ok(box('sn-np-err').textContent === EN.np_timed_out && !box('sn-np-forgot').hidden, 'a reset that timed out says so, with Forgot password?');
    reset();
    API.setRecovery(true);
    API.showNewPassword({ user: { email: 'who@example.test' } });
    box('sn-np-password').value = 'eight888'; box('sn-np-confirm').value = 'eight888';
    answers.updateUser = { data: {}, error: null };
    answers.getSession = { data: { session: { user: { id: 'u7', email: 'who@example.test' } } } };
    await API.saveNewPassword();
    const so = authCall('signOut')[0];
    ok(so && so.args[0].scope === 'others' && authCall('_onSNAuthSuccess').length === 1 && !API.recovery(), 'saved: everyone else is signed out, then the book loads as usual');
    ok(log.toasts.pop().msg === 'Password changed. Other devices are signed out.', 'and it says so');
    reset();
    API.setRecovery(true);
    await API.cancelNewPassword();
    ok(authCall('signOut').length === 1 && authCall('signOut')[0].args[0].scope === 'local' && box('panel-login').classList.contains('active') && !API.recovery(),
       'Cancel and sign out does that, on this device only');
  }

  // ── M-05: Link Telegram ────────────────────────────────────────────────────
  group('M-05: Link Telegram with a one-time code');
  {
    reset();
    state.telegramLinked = false; state.telegramMoved = false; API.setTgCode(null);
    API.renderTelegramLink();
    ok(box('tg-link-status').textContent === 'Not linked' && box('tg-link-btn').textContent === 'Link Telegram' && box('tg-code').hidden, 'not linked: Link Telegram');
    const exp = new Date(Date.now() + 600000).toISOString();
    answers['fn:pfmt-telegram'] = { data: { code: 'AB12CD', url: 'https://t.me/pfmt_bot?start=AB12CD', bot: 'pfmt_bot', expiresAt: exp }, error: null };
    await API.linkTelegram();
    ok(log.calls.some(c => c.fn === 'pfmt-telegram' && c.opts.body.action === 'link-code'), 'it asks pfmt-telegram for a code');
    ok(!box('tg-code').hidden && box('tg-code-val').textContent === 'AB12CD' && box('tg-open-bot').href === 'https://t.me/pfmt_bot?start=AB12CD'
       && box('tg-code-hint').textContent === 'Or send the code to @pfmt_bot yourself.' && box('tg-code-wait').textContent === EN.tg_waiting, 'the code shows, with Open the bot and the hint');
    API.setTgCode({ code: 'EV1L', url: 'javascript:alert(1)', bot: 'x', expiresAt: Date.now() + 60000, expiresIso: new Date().toISOString(), expired: false });
    API.renderTelegramLink();
    ok(box('tg-open-bot').hidden && box('tg-open-bot').href === '#', 'Open the bot opens only an https://t.me/ link');
    API.setTgCode(null);
    await API.linkTelegram();
    // An old link from before this code isn't this code's.
    answers['from:telegram_links:select'] = { data: { chat_id: '1', linked_at: new Date(Date.now() - 3600000).toISOString(), moved_at: null }, error: null };
    await API.checkTgLinked();
    ok(!state.telegramLinked, 'a link older than this code does not count (server times)');
    answers['from:telegram_links:select'] = { data: { chat_id: '1', linked_at: new Date().toISOString(), moved_at: null }, error: null };
    await API.checkTgLinked();
    ok(state.telegramLinked && box('tg-link-status').textContent === 'Linked' && box('tg-link-btn').textContent === 'Unlink' && box('tg-code').hidden, 'sent: Linked, with Unlink');
    // Expiry.
    state.telegramLinked = false;
    API.setTgCode({ code: 'ZZ', url: 'u', bot: 'b', expiresAt: Date.now() - 1, expiresIso: new Date().toISOString(), expired: false });
    await API.checkTgLinked();
    ok(box('tg-code-note').textContent === 'This code has expired.' && !box('tg-new-code').hidden && box('tg-open-bot').hidden, 'expired: says so, with Get a new code');
    API.setTgCode(null);
    // 429.
    reset();
    answers['fn:pfmt-telegram'] = { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status: 429, clone() { return this; }, json: async () => ({ error: 'limit', limit: 20 }) } } };
    await API.linkTelegram();
    ok(box('notify-status').textContent === "You've asked for 20 codes today, the daily limit. Use your last code if it hasn't expired, or try again tomorrow.", "20 codes a day: the server's number");
    // Moved.
    answers['from:telegram_links:select'] = { data: { chat_id: null, linked_at: null, moved_at: new Date().toISOString() }, error: null };
    await API.loadTelegramLink();
    ok(box('tg-link-status').textContent === EN.tg_moved, 'a chat moved to another account says so');
    answers['from:telegram_links:select'] = { data: null, error: { code: 'PGRST205', message: 'no table' } };
    state.telegramLinked = true;
    await API.loadTelegramLink();
    ok(state.telegramLinked === false, 'before migration 012 there is no link');
    // Unlink.
    reset();
    state.telegramLinked = true;
    confirmAnswer = false;
    await API.unlinkTelegram();
    ok(log.confirms[0].title === 'Unlink Telegram?' && state.telegramLinked && !log.calls.length, 'Unlink asks first; Cancel changes nothing');
    confirmAnswer = true;
    await API.unlinkTelegram();
    const del = log.calls.find(c => c.table === 'telegram_links' && c.op === 'delete');
    ok(del && del.filters[0][0] === 'user_id' && del.filters[0][1] === 'u1' && !state.telegramLinked && log.toasts[0].msg === 'Telegram unlinked', 'OK unlinks this account and says so');
    // Alerts follow the link, and the chat id is never written.
    reset();
    state.notifyBudget = true; state.telegramLinked = false;
    box('tg-lead-days').value = '3';
    await API.saveNotifySettings();
    const upd = log.calls.find(c => c.table === 'preferences' && c.op === 'update');
    ok(upd && !('telegram_chat_id' in upd.patch) && box('notify-status').textContent === EN.tg_link_first, 'saving alert settings never writes telegram_chat_id, and asks for a link');
    await API.sendTestNotification();
    ok(!log.notify.length && box('notify-status').textContent === EN.tg_link_first, 'Send test message waits for a link');
    const e429 = Object.assign(new Error('limit'), { status: 429, limit: 300 });
    ok(API.notifyErrorText(e429) === "You've reached today's limit of 300 checks. Try again tomorrow.", "Check my alerts now: the day's limit, the server's number");
    state.telegramLinked = true;
    API.notifyErrorText(Object.assign(new Error('not linked'), { status: 409 }));
    ok(state.telegramLinked === false, 'a 409 (not linked) updates Settings');
    ok(!/id="tg-chat-id"|id="tg-quick-btn"|setupTelegramQuickAdd|userinfobot/.test(HTML), 'the chat id box, its hint and Turn on quick add are gone');
    ok('telegramLinked' in API.personalDefaults() && /telegramLinked: !!state\.telegramLinked/.test(HTML), 'the link state is one person\'s, kept on the device and cleared for the next');
  }

  // ── Wording ────────────────────────────────────────────────────────────────
  group('Every new line in English and Chinese');
  {
    const keys = Object.keys(EN).filter(k => /^(auth_|cf_|fp_|np_|link_|lim_|tg_|notify_429|pw_|reg_pw_ph|toast_receipt_space)/.test(k));
    const missing = keys.filter(k => !ZH[k]);
    ok(keys.length > 70 && !missing.length, `${keys.length} keys, each with Chinese`, missing.join(', '));
    ok(ZH.fp_sent_text === '如果有账户使用 {email}，设置新密码的链接会发送到这个地址。' && ZH.cf_not_done === '请先完成上方的验证。' && ZH.tg_moved === '未关联。这个 Telegram 聊天现已关联到另一个 PFMT 账户。', 'as UI/UX wrote them');
    ok(/uname\.textContent = '';/.test(extract('_updateSNConnCard')), "QA's nit: the hidden connection row keeps no one's name");
  }

  console.log(`\n${failed ? 'FAILED' : 'PASSED'}: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
