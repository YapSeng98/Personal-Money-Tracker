#!/usr/bin/env node
/*
 * Browser end-to-end tests: the real index.html, in headless Chrome.
 *
 * Run:  node test/e2e/run.js            (desktop, laptop and phone sizes, phone fit, then offline)
 *       node test/e2e/run.js --no-offline (skip the offline run, which needs network)
 *       node test/e2e/run.js --no-fit    (skip the phone-fit audit)
 *       node test/e2e/run.js --no-fuzz   (skip the short random-use pass)
 *       node test/e2e/run.js --no-a11y   (skip the accessibility and typed-markup passes)
 *       node test/e2e/run.js --a11y [--all] (only the accessibility audit, at 390px and
 *                                          360px in Chinese, light and dark, with a report)
 *       node test/e2e/run.js --xss       (only the typed-markup pass: markup in every
 *                                          text field, every screen checked for it)
 *       node test/e2e/run.js --fuzz [--seeds=N --steps=M --first=K] [--backup DIR --user ID]
 *                                          random everyday use through the real app
 *                                          (fuzz.js) against a fake server that
 *                                          checks writes as Postgres would; every
 *                                          result checked after every action
 *       node test/e2e/run.js --health --backup ~/PFMT_Backups/<date> --user <id prefix>
 *                                          loads a real book the way the app does and
 *                                          checks all of it, and that loading twice
 *                                          changes nothing
 *       node test/e2e/run.js --shots DIR (also save screenshots of key screens)
 *       node test/e2e/run.js --fit       (only the phone-fit audit, at every size, with a full report)
 *       node test/e2e/run.js --fit-shots DIR [--widths=320,390] [--themes=dark,light] [--screens=dashboard,toast] [--lang=zh]
 *       node test/e2e/run.js --page-shots DIR [--themes=command,dark] [--pages=dashboard,accounts] [--sizes=1100x800,390x844] [--lang=zh] [--full] [--rich] [--open=WINDOW]
 *                                         (screenshots of every screen, scrolled top to bottom;
 *                                          --open=set-<group> opens a Settings tab, so use it
 *                                          with --pages=settings)
 *       node test/e2e/run.js --fixes[=1b|all] [--no-offline] [--rev=4161637] [--fixture=REV]
 *                                         (fixes.js: one check per fixed bug in PLAN.md, named by
 *                                          its ID, at laptop and phone size, plus B-05's offline
 *                                          run and the old-data gate: a book saved and a format-2
 *                                          backup made by the app before the change must give the
 *                                          same figures now. --rev runs the app as it was at that
 *                                          commit, where each B- check should fail)
 *       node test/e2e/run.js --make-fixtures [--rev=4161637]
 *                                         (writes fixtures/old-book-<rev>.json for the gate)
 *       Any mode takes --rev=REV to test the app as it was at a commit.
 *       Any mode takes --now=2027-01-01T00:01 to run every page as if the phone's
 *                                         clock read that Singapore time (it still ticks);
 *                                         the calendar runs keep their own fixed clock
 *       node test/e2e/run.js --watch [--rev=REV]
 *                                         (watch.js: Settings › Apple Watch & Shortcuts and the ⌚ mark on
 *                                          rows, signed in on the fake server, at 1366, 390 and 320, EN and
 *                                          中文, all 8 looks; --rev=beea813 runs them on the app before v2.9)
 *       node test/e2e/run.js --watch-shots DIR (screenshots of that tab and the marked rows, 390 and 1366)
 *       node test/e2e/run.js --pdf DIR [--backup ~/PFMT_Backups/<date> --user <id prefix>]
 *                                         (the monthly statement saved as PDF, as Print → Save as PDF
 *                                          makes it; with --backup, every month of a real book,
 *                                          read from a local backup and kept on this machine)
 *
 * Needs Node 22+ (for its built-in WebSocket) and Google Chrome or Chromium;
 * set CHROME_PATH if Chrome isn't found. No other dependencies, matching the
 * rest of the repo.
 *
 * Each run builds a copy of the page with supabase-js swapped for
 * fake-supabase.js (no network, no login), seed.js's test data loaded in place
 * of the sign-in flow, and checks.js clicking through the app. Chrome is driven
 * over the DevTools protocol: the runner waits, in real time, until the page
 * reports its results, and records any error thrown while it runs. The phone
 * size is true mobile emulation at 390px.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  return [process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].find(p => p && fs.existsSync(p));
}

function replaceOnce(text, pattern, replacement, what) {
  const hits = text.split(pattern).length - 1;
  if (hits !== 1) throw new Error(`expected one ${what} in index.html, found ${hits}`);
  return text.replace(pattern, () => replacement);
}

// The test data, or one person's book read from a local backup (--backup).
function seedSource(backup, user) {
  if (!backup) return read('seed.js');
  const dir = backup.replace(/^~/, os.homedir());
  const load = t => JSON.parse(fs.readFileSync(path.join(dir, t + '.json'), 'utf8'));
  const txns = load('transactions');
  const uid = [...new Set(txns.map(t => t.user_id))].find(u => u.startsWith(user || ''));
  if (!uid) throw new Error(`no book in ${dir} whose user id starts with "${user}"`);
  const mine = rows => rows.filter(r => r.user_id === uid);
  const pref = mine(load('preferences'))[0] || {};
  const book = {
    currency: pref.currency || 'SGD', displayName: pref.display_name || '',
    accounts: mine(load('accounts')).map(a => ({ id: a.id, name: a.name, type: a.type, institution: a.institution || '', currency: a.currency || 'SGD', balance: +a.starting_balance, icon: a.icon || '' })),
    transactions: mine(txns).map(t => ({ id: t.id, type: t.type, amount: +t.amount, description: t.description, category: t.category, account: t.account,
      date: t.date, notes: t.notes || '', currency: t.currency || 'SGD', transferGroup: t.transfer_group || '',
      created: t.created_at ? new Date(t.created_at).toISOString().slice(0, 19).replace('T', ' ') : '' })),
  };
  // The same book as the server holds it, for views that load it through
  // snLoadAll() (fuzz.js's health check and random use on a real book).
  const server = { uid, tables: {} };
  ['transactions', 'accounts', 'budgets', 'goals', 'bills', 'preferences'].forEach(t => {
    try { server.tables[t] = mine(load(t)); } catch (e) { server.tables[t] = []; }
  });
  return `  const P = new URLSearchParams(location.search);
  const M0 = localYM(), M1 = prevMonthKey(M0), M2 = prevMonthKey(M1);
  window.__serverSeed = ${JSON.stringify(server)};
  const BOOK = ${JSON.stringify(book)};
  Object.assign(state, BOOK, { theme: P.get('theme') || 'light', language: 'en', reviewMonth: M1, filterMonth: M1 });
  applyTheme(); renderAll();
  document.getElementById('login-overlay').style.display = 'none';
  window.__bookMonths = [...new Set(BOOK.transactions.map(t => t.date.slice(0, 7)))].sort();`;
}

// A file as it was at a git revision (--rev), or as it is now.
function appFile(name, rev) {
  if (!rev) return fs.readFileSync(path.join(ROOT, name), 'utf8');
  return require('child_process').execFileSync('git', ['show', `${rev}:${name}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
}

// The old-data fixtures (--make-fixtures), newest first, for the --fixes run.
const FIXTURES = path.join(__dirname, 'fixtures');
// The old-data gate reads the book made by the live app (--fixture=REV for
// another): 4ee10e7 is push 1, da19fad is 1b, 3d3d5ae is Batch 2, 7cf5f64 is Batch 3. Update it when a push goes live.
const FIXTURE_REV = '7cf5f64';
function fixtureScript() {
  const want = (process.argv.find(a => a.startsWith('--fixture=')) || '').slice(10) || FIXTURE_REV;
  const files = fs.existsSync(FIXTURES) ? fs.readdirSync(FIXTURES).filter(f => /^old-book-.*\.json$/.test(f)).sort().reverse() : [];
  // The chosen one first; the old-data gate checks every one (--fixture=REV: only that one).
  const only = process.argv.some(a => a.startsWith('--fixture='));
  const pick = files.filter(f => f === `old-book-${want}.json`).concat(only ? [] : files.filter(f => f !== `old-book-${want}.json`));
  return pick.length ? `window.__FIXTURES = [${pick.map(f => fs.readFileSync(path.join(FIXTURES, f), 'utf8')).join(',')}]; window.__FIXTURE = window.__FIXTURES[0];` : '';
}

function buildPage(dir, backup, user, { rev, fixture } = {}) {
  let page = appFile('index.html', rev);
  const cdn = page.match(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js[^"]*"[^>]*><\/script>/);
  if (!cdn) throw new Error('could not find the supabase-js <script> tag in index.html');
  page = replaceOnce(page, cdn[0], `<script>${read('fake-supabase.js')}</script>`, 'supabase-js tag');
  page = replaceOnce(page, '  startApp();\n})();', `${seedSource(backup, user)}\n${read('checks.js')}\n${read('fit.js')}\n${read('fuzz.js')}\n${fixtureScript()}\n${read('fixes.js')}\n${read('calendar.js')}\n${read('watch.js')}\n})();`, 'startApp() call in init');
  // Screenshots should show the finished state, not a modal's fade-in.
  page = page.replace('</style>', '.modal{animation:none!important}</style>');
  const file = path.join(dir, 'app.html');
  fs.writeFileSync(file, page);
  return 'file://' + file;
}

// A minimal DevTools-protocol client over Node's built-in WebSocket.
class DevTools {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.seq = 0;
    this.pending = new Map();
    this.handlers = [];
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error('could not connect to Chrome'));
      this.ws.onmessage = ev => {
        const msg = JSON.parse(ev.data);
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: ok, reject: fail } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) fail(new Error(msg.error.message)); else ok(msg.result);
        } else {
          this.handlers.forEach(h => h(msg));
        }
      };
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.seq;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  // The same, but giving up after ms: a page whose browser has frozen never
  // answers, and the whole run would wait on it for ever.
  sendWithin(ms, method, params = {}, sessionId) {
    let timer;
    return Promise.race([this.send(method, params, sessionId),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${method}: no answer in ${ms / 1000}s`)), ms); })])
      .finally(() => clearTimeout(timer));
  }
  on(handler) { this.handlers.push(handler); }
  close() { try { this.ws.close(); } catch (_) {} }
}

async function launch(chrome) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pfmt-chrome-'));
  // The three --disable-…background… flags stop Chrome slowing the timers of
  // a page that isn't the front tab, which the audit's waits depend on.
  // --mute-audio: test browsers make no sound on the team Mac (owner rule, 2026-12-31).
  const proc = spawn(chrome, ['--headless=new', '--mute-audio', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=0',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chrome did not start within 30s')), 30000);
    proc.stderr.on('data', d => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    proc.on('exit', code => reject(new Error(`Chrome exited (${code}) before it started`)));
  });
  const dt = new DevTools(url);
  await dt.open();
  return {
    dt,
    stop() {
      dt.close();
      proc.kill('SIGKILL');
      setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 500);
    }
  };
}

async function openPage(dt, url, { width, height, mobile }, before) {
  const { targetId } = await dt.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await dt.send('Target.attachToTarget', { targetId, flatten: true });
  const errors = [];
  dt.on(msg => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push('uncaught: ' + ((d.exception && d.exception.description) || d.text).split('\n')[0]);
    }
    // A native dialog (print, alert, confirm) freezes the page and every call
    // into it, so the run would hang. Say which, and dismiss it.
    if (msg.method === 'Page.javascriptDialogOpening') {
      errors.push(`a ${msg.params.type} dialog opened: "${String(msg.params.message).slice(0, 120)}"`);
      dt.send('Page.handleJavaScriptDialog', { accept: false }, sessionId).catch(() => {});
    }
  });
  await dt.sendWithin(30000, 'Runtime.enable', {}, sessionId);
  await dt.sendWithin(30000, 'Page.enable', {}, sessionId);
  await dt.sendWithin(30000, 'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }, sessionId);
  // before(sessionId): set up the page before it loads (the calendar's fixed clock and time zone).
  // Without one, --now= fixes every page's clock (Singapore time), so a gate can run as on another day.
  if (before) await before(sessionId);
  else if (FIXED_NOW !== null) await calSetup({ now: FIXED_NOW })(dt, sessionId);
  await dt.sendWithin(30000, 'Page.navigate', { url }, sessionId);
  const evaluate = async (expression, ms = 30000) =>
    (await dt.sendWithin(ms, 'Runtime.evaluate', { expression, returnByValue: true }, sessionId)).result.value;
  return { sessionId, targetId, errors, evaluate };
}

async function runChecks(dt, url, size, ms = 180000, before) {
  let page;
  try { page = await openPage(dt, url, size, before); }
  catch (e) { return { stalled: true, results: [{ ok: false, name: 'the page opened', detail: e.message }], errors: [] }; }
  const deadline = Date.now() + ms;
  let text = null, stalled = false;
  while (Date.now() < deadline) {
    try { text = await page.evaluate("(document.getElementById('e2e') || {}).textContent || null"); }
    catch (e) { if (/no answer/.test(e.message)) { stalled = true; break; } text = null; }
    if (text) break;
    await sleep(250);
  }
  await dt.sendWithin(10000, 'Target.closeTarget', { targetId: page.targetId }).catch(() => {});
  if (stalled) return { stalled: true, results: [{ ok: false, name: 'the page finished its checks', detail: 'the browser stopped answering' }], errors: page.errors };
  if (!text) return { results: [{ ok: false, name: 'the page finished its checks', detail: `no results within ${Math.round(ms / 60000)} minutes` }], errors: page.errors };
  const out = JSON.parse(text);
  out.errors = [...page.errors, ...out.errors];
  return out;
}

// Headless Chrome very occasionally freezes in its graphics process: the page
// goes quiet and never answers. Checks run in a fresh browser once more when
// that happens, and the report says so, so a frozen browser is never mistaken
// for (or hides) a failing check.
let browser = null, chromePath = null;
async function checked(url, size, ms, before) {
  const out = await runChecks(browser.dt, url, size, ms, before && (sid => before(browser.dt, sid)));
  if (!out.stalled) return out;
  browser.stop();
  browser = await launch(chromePath);
  const again = await runChecks(browser.dt, url, size, ms, before && (sid => before(browser.dt, sid)));
  again.retried = true;
  return again;
}

async function screenshot(dt, url, size, file, full) {
  const page = await openPage(dt, url, size);
  await sleep(1500);
  // PROBE='js expression': print what it returns on each page shot, to look into a layout.
  if (process.env.PROBE) console.log(path.basename(file), JSON.stringify(await page.evaluate(process.env.PROBE)));
  // SHOT_DELAY=ms: wait after PROBE, so a transition it started has finished.
  if (process.env.SHOT_DELAY) await sleep(+process.env.SHOT_DELAY);
  if (full) {
    // The page scrolls inside .main, so grow the window to the page's length.
    const tall = await page.evaluate("(() => { const m = document.querySelector('.main'); return Math.ceil(Math.max(document.documentElement.scrollHeight, m ? m.scrollHeight + m.getBoundingClientRect().top : 0)); })()");
    if (tall > size.height) {
      await dt.send('Emulation.setDeviceMetricsOverride', { width: size.width, height: Math.min(tall, 12000), deviceScaleFactor: 1, mobile: size.mobile }, page.sessionId);
      await sleep(900);
    }
  }
  const { data } = await dt.send('Page.captureScreenshot', { format: 'png' }, page.sessionId);
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  await dt.send('Target.closeTarget', { targetId: page.targetId });
}

// The offline shell: serve the real app from localhost (service workers need a
// secure origin), let sw.js cache it, stop the server, and reload. The page has
// to come back from the cache with its library. Needs network for the first,
// online load of supabase-js from the CDN.
async function runOffline(dt) {
  const http = require('http');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.json': 'application/json' };
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  server.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise(r => server.listen(0, 'localhost', r));
  const url = `http://localhost:${server.address().port}/index.html`;
  const results = [];
  const ok = (cond, name, detail) => results.push({ ok: !!cond, name, detail: cond ? '' : String(detail === undefined ? '' : detail) });
  const page = await openPage(dt, url, { width: 1280, height: 900, mobile: false });
  const until = async (expr, ms = 30000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await page.evaluate(expr).catch(() => false)) return true; await sleep(200); }
    return false;
  };
  const evalAsync = async expression =>
    (await dt.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, page.sessionId)).result.value;
  try {
    ok(await until("!!navigator.serviceWorker && !!navigator.serviceWorker.controller"), 'offline: the service worker installs and takes over the page');
    const manifest = await evalAsync("fetch('manifest.webmanifest').then(r => r.json()).then(m => m.name + '|' + m.icons.length + '|' + m.display)").catch(e => String(e));
    ok(/PFMT.*\|3\|standalone/.test(manifest), 'install: the manifest names the app, with 3 icons, standalone', manifest);
    const shortcuts = await evalAsync("fetch('manifest.webmanifest').then(r => r.json()).then(m => Promise.all(m.shortcuts.map(s => fetch(s.icons[0].src).then(r => s.url + (r.ok ? ':icon' : ':no-icon'))))).then(a => a.join(' '))").catch(e => String(e));
    ok(shortcuts === './?add=expense:icon ./?add=income:icon ./?add=transfer:icon ./?add=balance:icon', 'install: long-press shortcuts for expense, income, transfer and balance, each with its icon', shortcuts);
    const fresh = await evalAsync("checkForUpdate(true).then(v => v + '|' + document.getElementById('update-bar').hidden)").catch(e => String(e));
    ok(fresh === 'false|true', 'update: the page just served is not taken for a new version', fresh);
    const icons = await evalAsync("Promise.all(['icons/icon-192.png','icons/icon-512.png','icons/maskable-512.png','icons/apple-touch-icon.png'].map(u => fetch(u).then(r => r.ok))).then(a => a.every(Boolean))");
    ok(icons, 'install: every icon it lists exists');
    await dt.send('Page.reload', {}, page.sessionId);
    await until("document.readyState === 'complete' && typeof window.supabase === 'object'");
    await sleep(1500);
    // Whichever pfmt-shell-v* cache the worker uses (sw.js renames it when its rules change).
    const SHELL = "caches.keys().then(n => n.filter(x => /^pfmt-shell-v/.test(x)).pop() || 'pfmt-shell-none').then(n => caches.open(n))";
    const cached = await evalAsync(`${SHELL}.then(c => c.keys()).then(k => k.map(r => r.url).join(' '))`);
    ok(/index\.html/.test(cached) && /supabase-js@2\.118\.0/.test(cached), 'offline: the page and its pinned library are cached', cached);
    server.close(); sockets.forEach(s => s.destroy());
    await dt.send('Page.reload', {}, page.sessionId);
    const back = await until("document.readyState === 'complete' && !!document.getElementById('view-dashboard') && typeof window.supabase === 'object'", 20000);
    ok(back, 'offline: with the site unreachable, the app still opens, library and all');
    const apiCached = await evalAsync(`${SHELL}.then(c => c.keys()).then(k => k.map(r => new URL(r.url).hostname).filter(h => h.endsWith('supabase.co')).length)`);
    ok(apiCached === 0, 'offline: no Supabase data request is ever cached', apiCached);
  } finally {
    server.close(); sockets.forEach(s => s.destroy());
    await dt.send('Target.closeTarget', { targetId: page.targetId }).catch(() => {});
  }
  return { results, errors: page.errors.filter(e => !/Failed to fetch|ERR_|NetworkError|Load failed/.test(e)) };
}

// B-05 (PLAN.md; ARCH-01, ARCH-06): offline opens today's app, update checks
// don't pile up copies, and a stalled network doesn't hold the app up. The
// real sw.js (as it is now, or at --rev) takes over from the worker the owner's
// phone has today (sw.js at 4161637). Each version of the page carries a
// <meta name="qa-version">, so the check can tell which one opened. Needs
// network for the first load of supabase-js, as runOffline does.
async function runOfflineFixes(dt, rev) {
  const http = require('http');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.json': 'application/json' };
  const swOld = appFile('sw.js', '4161637'), swNow = appFile('sw.js', rev);
  const pageNow = appFile('index.html', rev);
  const mode = { sw: swOld, version: 'A', stall: false };
  const versioned = v => pageNow.replace(/<head>/i, `<head><meta name="qa-version" content="${v}">`);
  const sockets = new Set();
  const handler = (req, res) => {
    if (mode.stall) return;                       // a dead-but-connected signal: the request never answers
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    if (rel === 'index.html') { res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); res.end(versioned(mode.version)); return; }
    if (rel === 'sw.js') { res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }); res.end(mode.sw); return; }
    // Another page on the same site, as Pages serves the guides, test/ and backup/.
    if (rel === 'qa-other.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><title>qa-other</title><p>Not the app</p>'); return; }
    const file = path.join(ROOT, rel);
    if (!/^(manifest\.webmanifest|icons\/[\w.-]+|favicon\.ico)$/.test(rel) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  };
  let server = http.createServer(handler);
  server.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise(r => server.listen(0, 'localhost', r));
  const port = server.address().port, url = `http://localhost:${port}/`;
  const stop = srv => { srv.close(); sockets.forEach(s => s.destroy()); };
  const results = [];
  const ok = (cond, name, detail) => results.push({ ok: !!cond, name, detail: cond ? '' : String(detail === undefined ? '' : detail) });
  const page = await openPage(dt, url, { width: 390, height: 844, mobile: true });
  const ev = async expr => { try { return (await dt.sendWithin(8000, 'Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, page.sessionId)).result.value; } catch (e) { return undefined; } };
  const until = async (expr, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expr)) return true; await sleep(200); } return false; };
  // __qaOld marks the document a reload is leaving, so a navigation that hangs
  // is never mistaken for the old page still on screen.
  const ready = "!window.__qaOld && document.readyState !== 'loading' && !!document.getElementById('view-dashboard') && typeof window.supabase === 'object'";
  const version = "(document.querySelector('meta[name=qa-version]') || {}).content || '?'";
  const entries = "caches.keys().then(ns => Promise.all(ns.map(n => caches.open(n).then(c => c.keys())))).then(l => l.reduce((s, k) => s + k.length, 0))";
  const reload = async () => { await ev('window.__qaOld = true'); dt.send('Page.reload', { ignoreCache: false }, page.sessionId).catch(() => {}); await sleep(300); };
  try {
    // Today's phone: the old worker, page A, a few update checks.
    ok(await until("!!navigator.serviceWorker && !!navigator.serviceWorker.controller") && await until(ready), 'B-05 (set-up): the worker on phones today takes over page A');
    for (let i = 0; i < 3; i++) await ev('checkForUpdate(true)');
    // The phone's saved book, with a change still waiting in its outbox. The
    // new worker renames its cache; that must clear Cache Storage only.
    await ev("(() => { state.outbox = (state.outbox || []).concat({ opId: 'qa-b05-op', table: 'transactions', kind: 'upsert', rowId: 'qa-b05-row', payload: { id: 'qa-b05-row' }, userId: 'qa-b05-user', notBefore: 0, tries: 0 }); saveState(); localStorage.setItem('pfmt_qa_b05', 'kept'); return true; })()");
    // Another app on the same web address keeps its offline copy in Cache
    // Storage too (the Planner, on yapseng98.github.io): the new worker must
    // leave it alone (Planner-M4).
    await ev("caches.open('planner-shell-v1').then(c => c.put(new URL('qa-planner.html', location.href).href, new Response('planner offline copy'))).then(() => true)");
    // Publish B with the worker as it is now; open online.
    mode.sw = swNow; mode.version = 'B';
    await ev("navigator.serviceWorker.getRegistration().then(r => r && r.update())");
    await sleep(1500);
    await reload(); await until(ready); await sleep(800);
    await reload(); await until(ready);
    ok(await ev(version) === 'B', 'B-05: online, the new version B opens', await ev(version));
    const names = await ev("caches.keys()") || [];
    ok(names.includes('pfmt-shell-v2') && !names.includes('pfmt-shell-v1'), 'B-05: the cache is now pfmt-shell-v2, and v1 is deleted', JSON.stringify(names));
    const planner = await ev("caches.open('planner-shell-v1').then(c => c.match(new URL('qa-planner.html', location.href).href)).then(r => r ? r.text() : '')");
    ok(names.includes('planner-shell-v1') && planner === 'planner offline copy', 'Planner-M4: another app\'s cache on the same address (planner-shell-v1) is still there, with its copy', JSON.stringify({ names, planner }));
    const kept = await ev("localStorage.getItem('pfmt_qa_b05') === 'kept' && (JSON.parse(localStorage.getItem('pfmt_state_v2') || '{}').outbox || []).some(o => o.opId === 'qa-b05-op')");
    ok(kept === true, 'B-05: renaming the cache leaves localStorage alone: the saved book and the change waiting in its outbox are still there', kept);
    const before = await ev(entries);
    for (let i = 0; i < 10; i++) await ev('checkForUpdate(true)');
    await sleep(500);
    const after = await ev(entries);
    ok(before === after, 'B-05: after 10 update checks the cache holds the same number of entries', `${before} → ${after}`);
    // Open another page of the site while the worker is in charge, then come
    // back. The app's stored copy must still be the app, and the other page
    // is never stored.
    await ev("window.__qaOld = true; location.href = 'qa-other.html'; true");
    const otherOpened = await until("document.title === 'qa-other'", 10000);
    await sleep(500);
    const stored = await ev("caches.open('pfmt-shell-v2').then(c => c.match(new URL('index.html', location.href).href)).then(r => r ? r.text() : '').then(t => /qa-version\" content=\"B\"/.test(t) && !/Not the app/.test(t))");
    const otherKept = await ev("caches.keys().then(ns => Promise.all(ns.map(n => caches.open(n).then(c => c.keys())))).then(l => l.flat().some(r => /qa-other/.test(r.url)))");
    ok(otherOpened && stored === true && otherKept === false, 'B-05: opening another page of the site leaves the app\'s stored copy as the app, and that page isn\'t stored',
       JSON.stringify({ otherOpened, stored, otherKept }));
    await ev("location.href = './'; true");
    await until(ready);
    // No connection at all: B must open, not an older copy.
    stop(server);
    await reload();
    ok(await until(ready, 15000) && await ev(version) === 'B', 'B-05: offline, today\'s version B opens (not an older stored copy)', await ev(version));
    // A stalled network: connected, but nothing ever answers.
    mode.stall = true;
    server = http.createServer(handler);
    server.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
    await new Promise(r => server.listen(port, 'localhost', r));
    const t0 = Date.now();
    await reload();
    const opened = await until(ready, 8000);
    const ms = Date.now() - t0;
    ok(opened && ms <= 3000 && await ev(version) === 'B', 'B-05: with the network stalled, the app opens from its cache within 3 s', opened ? `${ms} ms, version ${await ev(version)}` : 'did not open in 8 s');
  } finally {
    stop(server);
    await dt.send('Target.closeTarget', { targetId: page.targetId }).catch(() => {});
  }
  return { results, errors: page.errors.filter(e => !/Failed to fetch|ERR_|NetworkError|Load failed/.test(e)) };
}

// Phone fit: fit.js's audit at the common phone sizes, a phone on its side, a
// tablet, and in Chinese. Returns each problem with the sizes it shows at.
// The everyday run covers EN and 中文 at 390, 360 and 320 (320 中文 cut the Kept
// tile's note until 1 Jan 2027), three looks at 390 and a phone on its side.
// --fit covers them all.
const FIT_QUICK = ['320', '320 zh', '360', '360 zh', '390', '390 zh', '390 command', '390 pro', '390 nebula', '844×390'];
const FIT_SIZES = [
  { name: '320', query: '', size: { width: 320, height: 568, mobile: true } },
  { name: '360', query: '', size: { width: 360, height: 740, mobile: true } },
  { name: '360 zh', query: '&lang=zh', size: { width: 360, height: 740, mobile: true } },
  { name: '375', query: '', size: { width: 375, height: 667, mobile: true } },
  // 中文 at the common phone and the smallest one (--fit, or --sizes="390 zh,320 zh"; not in the everyday run)
  { name: '390 zh', query: '&lang=zh', size: { width: 390, height: 844, mobile: true } },
  { name: '320 zh', query: '&lang=zh', size: { width: 320, height: 568, mobile: true } },
  { name: '390', query: '', size: { width: 390, height: 844, mobile: true } },
  { name: '390 command', query: '', theme: 'command', size: { width: 390, height: 844, mobile: true } },
  { name: '390 pro', query: '', theme: 'pro', size: { width: 390, height: 844, mobile: true } },
  { name: '390 pro light', query: '', theme: 'pro-light', size: { width: 390, height: 844, mobile: true } },
  { name: '390 nebula', query: '', theme: 'nebula', size: { width: 390, height: 844, mobile: true } },
  { name: '390 aurora', query: '', theme: 'aurora', size: { width: 390, height: 844, mobile: true } },
  { name: '430', query: '', size: { width: 430, height: 932, mobile: true } },
  { name: '844×390', query: '', size: { width: 844, height: 390, mobile: true } },
  { name: '768', query: '', size: { width: 768, height: 1024, mobile: true } },
  // a laptop, for the typed-markup pass only (the calendar's day card sits beside the grid there; the phone gets a sheet)
  { name: '1366', query: '', size: { width: 1366, height: 768, mobile: false } },
];
async function runFit(dt, url, quick, mode = '', sizes = null) {
  const merged = new Map(), errors = [];
  const pick = sizes || (quick ? FIT_QUICK : (process.argv.find(a => a.startsWith('--sizes=')) || '').slice(8).split(',').filter(Boolean));
  for (const fit of FIT_SIZES.filter(f => !pick.length || pick.includes(f.name))) {
    for (const theme of mode === 'a11y' ? ['light', 'dark', 'command', 'pro', 'pro-light', 'nebula', 'aurora'] : [fit.theme || 'dark']) {
    const out = await checked(url + `?view=fit&theme=${theme}` + fit.query + (mode === 'a11y' ? '&a11y=1' : mode === 'xss' ? '&poison=1' : ''), fit.size);
    if (out.retried) console.log(`  (fit ${fit.name}: the browser froze; ran again in a fresh one)`);
    errors.push(...(out.errors || []).map(e => `${fit.name}: ${e}`));
    if (!out.findings) { errors.push(`${fit.name}: the audit did not finish`); continue; }
    out.findings.forEach(f => {
      const k = [f.kind, f.screen, f.at, f.text].join('|');
      if (!merged.has(k)) merged.set(k, Object.assign({}, f, { sizes: [], details: [] }));
      const m = merged.get(k); m.sizes.push(mode === 'a11y' ? `${fit.name} ${theme}` : fit.name); m.details.push(f.detail);
    });
    }
  }
  return { findings: [...merged.values()], errors };
}

async function fitShots(dt, url, out, widths, themes) {
  const page0 = await runChecks(dt, url + '?view=fit&theme=dark', { width: 390, height: 844, mobile: true });
  const pickScreens = (process.argv.find(a => a.startsWith('--screens=')) || '').slice(10).split(',').filter(Boolean);
  const lang = process.argv.includes('--lang=zh') ? '&lang=zh' : '';
  for (const width of widths) for (const theme of themes) for (const screen of page0.screens.filter(s => !pickScreens.length || pickScreens.includes(s))) {
    const size = { width, height: width > 600 ? 390 : Math.round(width * 2.16), mobile: true };
    const page = await openPage(dt, `${url}?view=fit&screen=${screen}&theme=${theme}${lang}`, size);
    await sleep(1200);
    const [sh, ch] = await page.evaluate('(() => { const s = window.__fitScroller ? __fitScroller() : document.scrollingElement; return [s.scrollHeight, s.clientHeight]; })()') || [0, 0];
    const stops = [0];
    for (let y = Math.round(ch * 0.8); y < sh - ch * 0.2 && stops.length < 8; y += Math.round(ch * 0.8)) stops.push(Math.min(y, sh - ch));
    for (let i = 0; i < stops.length; i++) {
      if (i) { await page.evaluate(`__fitScroller().scrollTop = ${stops[i]}`); await sleep(150); }
      const { data } = await dt.send('Page.captureScreenshot', { format: 'png' }, page.sessionId);
      fs.writeFileSync(path.join(out, `${width}-${theme}${lang ? '-zh' : ''}-${screen}-${i + 1}.png`), Buffer.from(data, 'base64'));
    }
    await dt.send('Target.closeTarget', { targetId: page.targetId });
  }
}

// Random use (fuzz.js): each seed is a different run of everyday actions
// through the real app against a fake server that behaves like Postgres.
async function runFuzz(url, first, seeds, steps, verbose) {
  let failed = 0;
  const kinds = new Map();
  for (let seed = first; seed < first + seeds; seed++) {
    const { results, errors, retried } = await checked(`${url}?view=fuzz&seed=${seed}&steps=${steps}`, { width: 1280, height: 900, mobile: false }, 600000);
    if (retried) console.log(`  (seed ${seed}: the browser froze; ran again in a fresh one)`);
    const bad = results.filter(r => !r.ok);
    failed += bad.length + errors.length;
    if (verbose) console.log(`  seed ${seed}: ${bad.length ? bad.length + ' problem' + (bad.length > 1 ? 's' : '') : 'all good'}${errors.length ? ', ' + errors.length + ' page errors' : ''} — ${(results.find(r => /ran \d/.test(r.name)) || {}).name || ''}`);
    bad.forEach(r => { if (!kinds.has(r.name)) kinds.set(r.name, r.detail); });
    errors.forEach(e => { if (!kinds.has('page error')) kinds.set('page error', e); });
  }
  console.log(`${failed ? 'FAIL' : 'PASS'} random use (${seeds} runs of ${steps} actions, every result checked after each): ${kinds.size} kind${kinds.size === 1 ? '' : 's'} of problem`);
  kinds.forEach((d, name) => console.log(`  ✗ ${name}${d ? '\n      ' + d.slice(0, 900) : ''}`));
  return failed;
}

// ── The month calendar (calendar.js; --calendar) ────────────────────────────
// The phone's clock is fixed at Wed 23 Dec 2026, 10:00 Singapore (calendar-spec
// §4) before the page loads, and still ticks; the time zone is Singapore or,
// for CAL-07, Los Angeles at the same instant.
const CAL_NOW = Date.UTC(2026, 11, 23, 2, 0, 0);
// --now=YYYY-MM-DDTHH:MM (Singapore time; a trailing Z or ±hh:mm is read as given): the clock
// every other page starts from. The first of a month and the turn of the year move "so far",
// "later this month" and the year in review, so a gate can check those days on any day.
const FIXED_NOW = (() => {
  const a = (process.argv.find(x => x.startsWith('--now=')) || '').slice(6);
  if (!a) return null;
  const ms = Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(a) ? a : a + '+08:00');
  if (!Number.isFinite(ms)) { console.error(`--now=${a}: not a date and time (use 2027-01-01T00:01)`); process.exit(2); }
  return ms;
})();
const calClock = now => `(() => { const FIX = ${now}, RD = Date, T0 = RD.now();
  class D extends RD { constructor(...a) { if (a.length) super(...a); else super(FIX + (RD.now() - T0)); } static now() { return FIX + (RD.now() - T0); } }
  window.Date = D; })();`;
const calSetup = ({ tz = 'Asia/Singapore', cpu = 1, touch = false, now = CAL_NOW } = {}) => async (dt, sessionId) => {
  await dt.sendWithin(30000, 'Page.addScriptToEvaluateOnNewDocument', { source: calClock(now) }, sessionId);
  await dt.sendWithin(30000, 'Emulation.setTimezoneOverride', { timezoneId: tz }, sessionId);
  if (cpu > 1) await dt.sendWithin(30000, 'Emulation.setCPUThrottlingRate', { rate: cpu }, sessionId);
  if (touch) await dt.sendWithin(30000, 'Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
};
const LAPTOP = { width: 1366, height: 768, mobile: false }, P390 = { width: 390, height: 844, mobile: true },
  P360 = { width: 360, height: 780, mobile: true }, P320 = { width: 320, height: 640, mobile: true };
const CAL_RUNS = [
  { name: 'calendar, laptop (1366px, Nebula)', q: '&theme=nebula', size: LAPTOP },
  { name: 'calendar, phone (390px, Aurora)', q: '&theme=aurora', size: P390, touch: true },
  { name: 'calendar, phone (390px, Ledger dark, 中文)', q: '&theme=dark&lang=zh', size: P390, touch: true },
  { name: 'calendar, phone (360px, Ledger light, 中文)', q: '&theme=light&lang=zh', size: P360, touch: true },
  { name: 'calendar, small phone (320px, Command Center)', q: '&theme=command', size: P320, touch: true },
  { name: 'calendar, laptop (1366px, Pro light, 中文)', q: '&theme=pro-light&lang=zh', size: LAPTOP },
  { name: 'calendar, laptop (1366px, Ledger light, Los Angeles)', q: '&theme=light&tz=la', size: LAPTOP, tz: 'America/Los_Angeles' },
  { name: 'calendar, phone (390px, Pro dark, Los Angeles)', q: '&theme=pro&tz=la', size: P390, touch: true, tz: 'America/Los_Angeles' },
];
// Three seconds before midnight in Singapore: the ring must move on its own.
const CAL_MIDNIGHT = [
  { name: 'calendar at midnight, laptop (1366px)', q: '&midnight=1&theme=nebula', size: LAPTOP },
  { name: 'calendar at midnight, phone (390px)', q: '&midnight=1&theme=aurora', size: P390, touch: true },
];
const CAL_PERF = [
  { name: 'calendar speed, laptop (1366px), 50,000 rows', q: '&perf=1&theme=nebula', size: LAPTOP },
  { name: 'calendar speed, phone (390px, CPU 4× slower), 50,000 rows', q: '&perf=1&limit=400&theme=aurora', size: P390, cpu: 4 },
];
// Until the page's expression is true, checked every 100 ms, for at most ms.
async function pageUntil(page, expr, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (await page.evaluate(`!!(${expr})`)) return true; } catch (e) { /* the page is still loading */ } await sleep(100); }
  return false;
}
// Real input through the browser (not element.click()): touch taps and a swipe
// on a phone, a mouse click and keys on a laptop, as a person would.
async function calRealInput(dt, url) {
  const results = [], errors = [];
  const ok = (c, name, detail) => results.push({ ok: !!c, name, detail: c ? '' : String(detail === undefined ? '' : detail) });
  const open = async (q, size, opts) => {
    const page = await openPage(dt, `${url}?view=calendar&real=1${q}`, size, sid => calSetup(opts)(dt, sid));
    errors.push(...[]);
    const ready = await pageUntil(page, 'window.__calReady === true', 20000);
    ok(ready, `real input (${size.width}px): the page set up the calendar`);
    // Measure only once the web fonts are in and the page has stopped moving (the
    // month bar settles for about a second after the first paint).
    await page.evaluate('document.fonts.ready.then(() => 1)');
    let last = null, same = 0;
    for (const end = Date.now() + 5000; Date.now() < end && same < 3;) {
      const top = await page.evaluate("document.getElementById('txv-switch').getBoundingClientRect().top");
      same = last !== null && Math.abs(top - last) < 0.01 ? same + 1 : 0; last = top;
      await sleep(100);
    }
    return page;
  };
  const box = (page, sel) => page.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; })()`);
  const touch = async (page, type, pts) => dt.sendWithin(10000, 'Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y })) }, page.sessionId);
  const tapAt = async (page, x, y) => { await touch(page, 'touchStart', [[x, y]]); await touch(page, 'touchEnd', []); };
  const key = async (page, k, code, vk, text) => {
    await dt.sendWithin(10000, 'Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) }, page.sessionId);
    await dt.sendWithin(10000, 'Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk }, page.sessionId);
  };
  const close = page => { errors.push(...page.errors); return dt.sendWithin(10000, 'Target.closeTarget', { targetId: page.targetId }).catch(() => {}); };
  const sheetTitle = "(document.getElementById('cal-sheet-title') || {}).textContent || ''";

  // Phone, 390: tap, Esc, tap outside, swipe.
  let page = await open('&theme=aurora', P390, { touch: true });
  let b = await box(page, '.cal-day[data-date="2026-12-05"]');
  await tapAt(page, b.l + b.w / 2, b.t + b.h / 2);
  ok(await pageUntil(page, `document.getElementById('cal-sheet').classList.contains('open') && (${sheetTitle}).startsWith('Sat 5 Dec')`), 'real tap (390): a finger on 5 Dec opens its sheet');
  ok(await pageUntil(page, "document.activeElement && document.activeElement.id === 'cal-sheet-title'"), 'real tap (390): the focus is on the sheet\'s title');
  await key(page, 'Escape', 'Escape', 27);
  ok(await pageUntil(page, "!document.getElementById('cal-sheet').classList.contains('open') && document.activeElement && document.activeElement.dataset.date === '2026-12-05'"), 'real key (390): Esc closes the sheet and the focus goes back to 5 Dec');
  await tapAt(page, b.l + b.w / 2, b.t + b.h / 2);
  await pageUntil(page, "document.getElementById('cal-sheet').classList.contains('open')");
  await tapAt(page, 195, 30);
  ok(await pageUntil(page, "!document.getElementById('cal-sheet').classList.contains('open')"), 'real tap (390): a tap on the dimmed page closes the sheet');
  const g = await box(page, '#txn-cal .cal-grid');
  const swipe = async (x0, x1, y) => { await touch(page, 'touchStart', [[x0, y]]); for (let i = 1; i <= 6; i++) await touch(page, 'touchMove', [[x0 + (x1 - x0) * i / 6, y + i]]); await touch(page, 'touchEnd', []); };
  await swipe(g.l + g.w - 30, g.l + 40, g.t + g.h / 2);
  ok(await pageUntil(page, "state.filterMonth === '2027-01' && document.querySelector('#txn-cal .cal-day[data-date=\"2027-01-01\"]')"), 'real swipe (390): right to left on the month shows January 2027', await page.evaluate('state.filterMonth'));
  await swipe(g.l + 40, g.l + g.w - 30, g.t + g.h / 2);
  ok(await pageUntil(page, "state.filterMonth === '2026-12'"), 'real swipe (390): left to right goes back to December');
  await swipe(g.l + g.w / 2 + 20, g.l + g.w / 2 - 20, g.t + g.h / 2);
  ok(await pageUntil(page, "state.filterMonth === '2026-12'", 600) && await page.evaluate("state.filterMonth === '2026-12'"), 'real swipe (390): a short 40 px drag does not change the month');
  ok(await page.evaluate("getComputedStyle(document.querySelector('#txn-cal .cal-swipe')).display !== 'none' && /Swipe for another month/.test(document.querySelector('#txn-cal .cal-swipe').textContent)"), 'phone (390): the swipe hint shows');
  const sw = await box(page, '#txv-switch button[data-mode="list"]');
  await tapAt(page, sw.l + sw.w / 2, sw.t + sw.h / 2);
  ok(await pageUntil(page, "state.txnView === 'list' && !document.getElementById('txn-list-panel').hidden"), 'real tap (390): List brings the list back');
  await close(page);

  // Small phone, 320: a tap 3 px inside the corners of a day box.
  page = await open('&theme=command', P320, { touch: true });
  b = await box(page, '.cal-day[data-date="2026-12-05"]');
  ok(b.w >= 39 && b.h >= 44, `small phone (320): a day box is ${b.w.toFixed(1)}×${b.h.toFixed(1)} px`);
  // Closed between taps with a real tap on ✕ (far from the day), so two taps on the same box are never one double tap.
  const b0 = b;
  for (const [fx, fy, where] of [[3, 3, 'top left'], [-3, -3, 'bottom right'], [0.5, 0.5, 'centre']]) {
    b = await box(page, '.cal-day[data-date="2026-12-05"]');
    ok(Math.abs(b.t - b0.t) < 0.5 && Math.abs(b.l - b0.l) < 0.5, `small phone (320): opening and closing the sheet never moves the page (${where})`, `was ${JSON.stringify(b0)}, now ${JSON.stringify(b)}`);
    const x = fx === 0.5 ? b.l + b.w / 2 : fx > 0 ? b.l + fx : b.l + b.w + fx, y = fy === 0.5 ? b.t + b.h / 2 : fy > 0 ? b.t + fy : b.t + b.h + fy;
    await tapAt(page, x, y);
    ok(await pageUntil(page, `document.getElementById('cal-sheet').classList.contains('open') && (${sheetTitle}).startsWith('Sat 5 Dec')`), `real tap (320): 3 px inside the ${where} of 5 Dec opens it`,
       await page.evaluate(`(() => { const e = document.elementFromPoint(${x}, ${y}); return (e ? e.tagName + '.' + e.className + ' ' + (e.dataset.date || '') : 'none') + ' at ${x.toFixed(1)},${y.toFixed(1)}; box ' + JSON.stringify(${JSON.stringify(b)}); })()`));
    const x5 = await box(page, '#cal-sheet .cal-dclose');
    await tapAt(page, x5.l + x5.w / 2, x5.t + x5.h / 2);
    ok(await pageUntil(page, "!document.getElementById('cal-sheet').classList.contains('open') && document.activeElement && document.activeElement.dataset.date === '2026-12-05'"), `real tap (320): ✕ closes the sheet, the focus back on 5 Dec (${where})`);
  }
  await close(page);

  // Laptop, 1366: mouse, arrows, Enter.
  page = await open('&theme=nebula', LAPTOP, {});
  b = await box(page, '.cal-day[data-date="2026-12-05"]');
  await dt.sendWithin(10000, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: b.l + b.w / 2, y: b.t + b.h / 2 }, page.sessionId);
  await dt.sendWithin(10000, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: b.l + b.w / 2, y: b.t + b.h / 2, button: 'left', clickCount: 1 }, page.sessionId);
  await dt.sendWithin(10000, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.l + b.w / 2, y: b.t + b.h / 2, button: 'left', clickCount: 1 }, page.sessionId);
  ok(await pageUntil(page, "(document.getElementById('cal-day-title') || {}).textContent.startsWith('Sat 5 Dec')"), 'real click (1366): 5 Dec fills the card beside the grid');
  ok(await pageUntil(page, "document.activeElement && document.activeElement.dataset.date === '2026-12-05'"), 'real click (1366): the focus stays on 5 Dec');
  await key(page, 'ArrowRight', 'ArrowRight', 39);
  await key(page, 'ArrowDown', 'ArrowDown', 40);
  ok(await pageUntil(page, "document.activeElement && document.activeElement.dataset.date === '2026-12-13'"), 'real keys (1366): → then ↓ move to 13 Dec');
  await key(page, 'Enter', 'Enter', 13, '\r');
  ok(await pageUntil(page, "(document.getElementById('cal-day-title') || {}).textContent.startsWith('Sun 13 Dec')"), 'real key (1366): Enter opens 13 Dec');
  await key(page, ' ', 'Space', 32, ' ');
  ok(await pageUntil(page, "(document.getElementById('cal-day-title') || {}).textContent.startsWith('Sun 13 Dec') && document.activeElement.dataset.date === '2026-12-13'"), 'real key (1366): Space works too, and the focus stays');
  await close(page);
  return { results, errors };
}

// Screenshots of the calendar for the eye (--cal-shots DIR).
async function calShots(dt, url, out) {
  fs.mkdirSync(out, { recursive: true });
  const shots = [
    ['month-390-aurora', '&theme=aurora', P390, {}], ['month-390-dark', '&theme=dark', P390, {}], ['day-390-dark', '&theme=dark', P390, { day: '2026-12-05' }],
    ['day20-390-light', '&theme=light', P390, { day: '2026-12-20' }], ['month-360-light', '&theme=light', P360, {}], ['month-320-light', '&theme=light', { width: 320, height: 900, mobile: true }, {}],
    ['month-320x568-command', '&theme=command', { width: 320, height: 568, mobile: true }, {}], ['laptop-1366-nebula', '&theme=nebula', LAPTOP, {}], ['laptop-1366-light', '&theme=light', LAPTOP, {}],
    ['laptop-1024-dark', '&theme=dark', { width: 1024, height: 800, mobile: false }, {}], ['empty-390-dark', '&theme=dark', P390, { month: '2027-01' }],
    ['empty-1366-light', '&theme=light', LAPTOP, { month: '2027-01' }], ['myr-390-light', '&theme=light', P390, { cur: 'MYR' }], ['zh-390-light', '&theme=light&lang=zh', P390, {}],
    ['zh-day-390-dark', '&theme=dark&lang=zh', P390, { day: '2026-12-05' }], ['zh-320-light', '&theme=light&lang=zh', { width: 320, height: 900, mobile: true }, {}], ['zh-1366-pro-light', '&theme=pro-light&lang=zh', LAPTOP, {}],
    ...['auto', 'nebula', 'aurora', 'light', 'dark', 'pro', 'pro-light', 'command'].map(l => [`look-${l}-390`, `&theme=${l}`, P390, {}]),
    ['list-390-aurora', '&theme=aurora', P390, { list: true }], ['list-1366-nebula', '&theme=nebula', LAPTOP, { list: true }],
  ];
  for (const [name, q, size, o] of shots) {
    const page = await openPage(dt, `${url}?view=calendar&real=1${q}`, size, sid => calSetup({ touch: size.mobile })(dt, sid));
    await pageUntil(page, 'window.__calReady === true', 20000);
    if (o.month) await page.evaluate(`(state.filterMonth = '${o.month}', saveState(), renderAll(), 1)`);
    if (o.cur) await page.evaluate(`setCalCur('${o.cur}'), 1`);
    if (o.day) await page.evaluate(`openCalDay('${o.day}'), 1`);
    if (o.list) await page.evaluate(`setTxnView('list'), 1`);
    await page.evaluate('document.fonts.ready.then(() => 1)');
    // CAL_PROBE='js expression': print what it gives on each shot, to look into a layout.
    if (process.env.CAL_PROBE) console.log(name, JSON.stringify(await page.evaluate(process.env.CAL_PROBE)));
    if (process.env.CAL_SHOTS_ONLY && !name.includes(process.env.CAL_SHOTS_ONLY)) { await dt.send('Target.closeTarget', { targetId: page.targetId }); continue; }
    // The look fades in (the page colour has a transition): shoot once the colours and the layout stop changing.
    let last = '', same = 0;
    for (const end = Date.now() + 6000; Date.now() < end && same < 3;) {
      const now = await page.evaluate("getComputedStyle(document.documentElement).backgroundColor + '|' + document.getElementById('txv-switch').getBoundingClientRect().top + '|' + getComputedStyle(document.querySelector('.panel')).backgroundColor");
      same = now === last ? same + 1 : 0; last = now;
      await sleep(100);
    }
    const { data } = await dt.send('Page.captureScreenshot', { format: 'png' }, page.sessionId);
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(data, 'base64'));
    if (page.errors.length) console.log(`  ✗ ${name}: ${page.errors.join(' | ').slice(0, 300)}`);
    await dt.send('Target.closeTarget', { targetId: page.targetId });
  }
  console.log(`${shots.length} calendar screenshots saved to ${out}`);
}

// ── Apple Watch & Shortcuts (watch.js; --watch) ──────────────────────────────
// Real time, the Mac's own time zone; the fake server answers everything.
const WA_RUNS = [
  { name: 'watch tab, laptop (1366px, Nebula)', q: '&theme=nebula', size: LAPTOP },
  { name: 'watch tab, phone (390px, Aurora)', q: '&theme=aurora', size: P390, touch: true },
  { name: 'watch tab, phone (390px, Ledger dark, 中文)', q: '&theme=dark&lang=zh', size: P390, touch: true },
  { name: 'watch tab, small phone (320px, Command Center)', q: '&theme=command', size: P320, touch: true },
  { name: 'watch tab, laptop (1366px, Pro light, 中文)', q: '&theme=pro-light&lang=zh', size: LAPTOP },
  ...['auto', 'light', 'pro'].map(l => ({ name: `watch tab, phone (390px, ${l})`, q: `&theme=${l}`, size: P390, touch: true })),
];
const waSetup = ({ touch = false } = {}) => async (dt, sessionId) => {
  if (touch) await dt.sendWithin(30000, 'Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
};
async function waShots(dt, url, out) {
  fs.mkdirSync(out, { recursive: true });
  const shots = [];
  for (const [w, size] of [['390', { width: 390, height: 1500, mobile: true }], ['1366', { width: 1366, height: 1300, mobile: false }]])
    for (const [look, lang] of [['dark', ''], ['light', ''], ['dark', 'zh']])
      for (const st of ['empty', 'list', 'form', 'key', 'revoke', 'rows']) shots.push([`${st}-${w}-${look}${lang ? '-' + lang : ''}`, `&theme=${look}${lang ? '&lang=' + lang : ''}&shot=${st}`, size]);
  let bad = 0;
  for (const [name, q, size] of shots) {
    const page = await openPage(dt, `${url}?view=watch${q}`, size, sid => waSetup({ touch: size.mobile })(dt, sid));
    const ready = await pageUntil(page, 'window.__waReady === true', 20000);
    // The look fades in: shoot once the colours stop changing.
    let last = '', same = 0;
    for (const end = Date.now() + 6000; Date.now() < end && same < 3;) {
      const now = await page.evaluate("getComputedStyle(document.documentElement).backgroundColor + '|' + getComputedStyle(document.querySelector('.panel, .settings-section')).backgroundColor");
      same = now === last ? same + 1 : 0; last = now;
      await sleep(100);
    }
    const { data } = await dt.send('Page.captureScreenshot', { format: 'png' }, page.sessionId);
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(data, 'base64'));
    if (!ready || page.errors.length) { bad++; console.log(`  ✗ ${name}: ${ready ? '' : 'not ready; '}${page.errors.join(' | ').slice(0, 300)}`); }
    await dt.send('Target.closeTarget', { targetId: page.targetId });
  }
  console.log(`${shots.length} watch screenshots saved to ${out}; ${bad} with a page error or not ready`);
  return bad;
}

async function main() {
  if (typeof WebSocket === 'undefined') { console.error('Node 22 or newer is needed (built-in WebSocket).'); process.exit(1); }
  const chrome = findChrome();
  if (!chrome) { console.error('Chrome or Chromium not found. Set CHROME_PATH.'); process.exit(1); }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfmt-e2e-'));
  const argOf = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
  // --rev=4161637: the app as it was at that commit (to show a check fails before its fix).
  const rev = (process.argv.find(a => a.startsWith('--rev=')) || '').slice(6) || null;
  // --fixes=1b or --fixes=all: which plan items fixes.js checks (default Batch 1).
  const fixesArg = process.argv.find(a => a === '--fixes' || a.startsWith('--fixes='));
  const batch = fixesArg && fixesArg.includes('=') ? fixesArg.split('=')[1] : '1';
  const url = buildPage(dir, argOf('--backup'), argOf('--user'), { rev, fixture: !!fixesArg });
  chromePath = chrome;
  browser = await launch(chrome);
  if (FIXED_NOW !== null) console.log(`clock: every page starts at ${new Date(FIXED_NOW + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ')} Singapore time (--now)`);

  const runs = [
    { name: 'desktop (1440px, dark)', query: '?theme=dark', size: { width: 1440, height: 1200, mobile: false } },
    { name: 'laptop (1280px, light)', query: '?theme=light', size: { width: 1280, height: 900, mobile: false } },
    { name: 'phone (390px, dark)', query: '?theme=dark', size: { width: 390, height: 844, mobile: true } },
    { name: 'desktop (1440px, Command Center)', query: '?theme=command', size: { width: 1440, height: 1200, mobile: false } },
    { name: 'laptop (1280px, Pro)', query: '?theme=pro', size: { width: 1280, height: 900, mobile: false } },
    { name: 'desktop (1440px, Nebula)', query: '?theme=nebula', size: { width: 1440, height: 1200, mobile: false } },
    { name: 'phone (390px, Aurora)', query: '?theme=aurora', size: { width: 390, height: 844, mobile: true } },
  ];
  let failed = 0;
  if (process.argv.includes('--make-fixtures')) {
    // The old-data fixture: a rich book saved, and backed up, by the app at
    // --rev (default 4161637, the last commit before Batch 1), with the
    // figures that app showed. Written once; later apps must read it unchanged.
    try {
      const at = rev || '4161637';
      const old = rev ? url : buildPage(dir, null, null, { rev: at });
      const out = await checked(`${old}?view=fixture&theme=dark`, { width: 1280, height: 900, mobile: false });
      const bad = out.results.filter(r => !r.ok);
      if (bad.length || !out.fixture) { console.log('FAIL — fixture not made:', bad.map(r => r.name + ' ' + r.detail).join('\n'), out.errors.join('\n')); process.exit(1); }
      fs.mkdirSync(FIXTURES, { recursive: true });
      const file = path.join(FIXTURES, `old-book-${at}.json`);
      fs.writeFileSync(file, JSON.stringify(Object.assign({ rev: at, made: new Date().toISOString().slice(0, 10) }, out.fixture), null, 1) + '\n');
      const f = out.fixture;
      console.log(`fixture written: ${path.relative(ROOT, file)} — months ${f.months.join(', ')}; ${JSON.stringify(f.figures.counts)}; backup format ${JSON.parse(f.backup).pfmt_backup.format_version}`);
    } finally { browser.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    return;
  }
  if (fixesArg) {
    // The checks for fixed bugs (fixes.js) at laptop and phone size, the
    // old-data gate, and B-05's offline run. --rev=4161637 runs them on the
    // app before the fixes, where each B- check should fail.
    try {
      const fixRuns = [{ name: 'fixes, laptop (1366px, Nebula)', query: `?view=fixes&theme=nebula&batch=${batch}`, size: { width: 1366, height: 768, mobile: false } },
                    { name: 'fixes, phone (390px, Aurora)', query: `?view=fixes&theme=aurora&batch=${batch}`, size: { width: 390, height: 844, mobile: true } }];
      // 1b's Q10 also needs the alert box to fit on the smallest phone.
      if (batch !== '1') fixRuns.push({ name: 'fixes, small phone (320px, Command Center)', query: `?view=fixes&theme=command&batch=${batch}`, size: { width: 320, height: 640, mobile: true } });
      for (const run of fixRuns) {
        const { results, errors, retried } = await checked(url + run.query, run.size);
        if (retried) console.log(`  (${run.name}: the browser froze; ran again in a fresh one)`);
        const bad = results.filter(r => !r.ok);
        failed += bad.length + errors.length;
        console.log(`${bad.length || errors.length ? 'FAIL' : 'PASS'} ${run.name}: ${results.length - bad.length} checks passed, ${bad.length} failed, ${errors.length} page errors`);
        results.forEach(r => console.log(`  ${r.ok ? '✓' : '✗'} ${r.name}${r.ok || !r.detail ? '' : ' — ' + r.detail.slice(0, 400)}`));
        errors.forEach(e => console.log(`  ✗ page error: ${e.slice(0, 300)}`));
      }
      if (!process.argv.includes('--no-offline')) {
        const { results, errors } = await runOfflineFixes(browser.dt, rev);
        const bad = results.filter(r => !r.ok);
        failed += bad.length + errors.length;
        console.log(`${bad.length || errors.length ? 'FAIL' : 'PASS'} fixes, offline (B-05): ${results.length - bad.length} checks passed, ${bad.length} failed, ${errors.length} page errors`);
        results.forEach(r => console.log(`  ${r.ok ? '✓' : '✗'} ${r.name}${r.ok || !r.detail ? '' : ' — ' + r.detail.slice(0, 400)}`));
        errors.forEach(e => console.log(`  ✗ page error: ${e.slice(0, 300)}`));
      }
    } finally { browser.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    console.log(`\n${failed ? 'FAIL' : 'PASS'} — fixes, batch ${batch}${rev ? ` (app at ${rev})` : ''}${failed ? `: ${failed} problem${failed > 1 ? 's' : ''}` : ''}`);
    process.exit(failed ? 1 : 0);
  }
  if (process.argv.includes('--cal-shots')) {
    try { await calShots(browser.dt, url, path.resolve(argOf('--cal-shots') || 'calendar-shots')); }
    finally { browser.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    return;
  }
  if (process.argv.includes('--watch-shots')) {
    let bad = 0;
    try { bad = await waShots(browser.dt, url, path.resolve(argOf('--watch-shots') || 'watch-shots')); }
    finally { browser.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    process.exit(bad ? 1 : 0);
  }
  if (process.argv.includes('--watch')) {
    let failed = 0;
    try {
      for (const run of WA_RUNS) {
        const { results, errors, retried } = await checked(`${url}?view=watch${run.q}`, run.size, 120000, waSetup({ touch: run.touch }));
        if (retried) console.log(`  (${run.name}: the browser froze; ran again in a fresh one)`);
        const bad = results.filter(r => !r.ok);
        failed += bad.length + errors.length;
        console.log(`${bad.length || errors.length ? 'FAIL' : 'PASS'} ${run.name}: ${results.length - bad.length} checks passed, ${bad.length} failed, ${errors.length} page errors`);
        bad.forEach(r => console.log(`  ✗ ${r.name}${r.detail ? ' — ' + r.detail.slice(0, 400) : ''}`));
        errors.forEach(e => console.log(`  ✗ page error: ${e.slice(0, 300)}`));
      }
    } finally { browser.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    console.log(`\n${failed ? 'FAIL' : 'PASS'} — Apple Watch & Shortcuts${rev ? ` (app at ${rev})` : ''}${failed ? `: ${failed} problem${failed > 1 ? 's' : ''}` : ''}`);
    process.exit(failed ? 1 : 0);
  }
  if (process.argv.includes('--calendar')) {
    // The month calendar: CAL-01 to CAL-11 at 1366, 390, 360 and 320, EN and
    // 中文, Singapore and Los Angeles; CAL-12 speed on 50,000 rows (--no-perf
    // skips it); real taps, keys and a swipe (--no-real skips them).
    // --rev=303f6d1 runs them on the app before the calendar, where they fail.
    const report = (name, { results, errors, retried, timings }) => {
      if (retried) console.log(`  (${name}: the browser froze; ran again in a fresh one)`);
      const bad = results.filter(r => !r.ok);
      failed += bad.length + errors.length;
      console.log(`${bad.length || errors.length ? 'FAIL' : 'PASS'} ${name}: ${results.length - bad.length} checks passed, ${bad.length} failed, ${errors.length} page errors`);
      results.forEach(r => console.log(`  ${r.ok ? '✓' : '✗'} ${r.name}${r.ok || !r.detail ? '' : ' — ' + r.detail.slice(0, 400)}`));
      errors.forEach(e => console.log(`  ✗ page error: ${e.slice(0, 300)}`));
      if (timings && Object.keys(timings).length) console.log(`  timings: ${JSON.stringify(timings)}`);
    };
    try {
      // --only=<part of a run's name>: that run alone; --perf-only, --real-only: just those.
      const only = argOf('--only'), perfOnly = process.argv.includes('--perf-only'), realOnly = process.argv.includes('--real-only');
      if (!perfOnly && !realOnly)
        for (const run of CAL_RUNS.filter(r => !only || r.name.includes(only)))
          report(run.name, await checked(`${url}?view=calendar${run.q}`, run.size, 240000, calSetup({ tz: run.tz, touch: run.touch })));
      if (!perfOnly && !realOnly && !only)
        for (const run of CAL_MIDNIGHT) report(run.name, await checked(`${url}?view=calendar${run.q}`, run.size, 60000, calSetup({ touch: run.touch, now: Date.UTC(2026, 11, 23, 15, 59, 57) })));
      if (!process.argv.includes('--no-perf') && !only && !realOnly)
        for (const run of CAL_PERF) report(run.name, await checked(`${url}?view=calendar${run.q}`, run.size, 240000, calSetup({ cpu: run.cpu })));
      if (!process.argv.includes('--no-real') && !only && !perfOnly) report('calendar, real taps, keys and swipes (390, 320, 1366)', await calRealInput(browser.dt, url));
    } finally { browser.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    console.log(`\n${failed ? 'FAIL' : 'PASS'} — month calendar${rev ? ` (app at ${rev})` : ''}${failed ? `: ${failed} problem${failed > 1 ? 's' : ''}` : ''}`);
    process.exit(failed ? 1 : 0);
  }
  if (process.argv.includes('--pdf')) {
    try {
      const out = path.resolve(argOf('--pdf') || 'statement-pdfs');
      fs.mkdirSync(out, { recursive: true });
      // Which months: every month of a real book, or the test data's last two.
      const probe = await openPage(browser.dt, url + '?view=none', { width: 1280, height: 900, mobile: false });
      await sleep(1500);
      const months = await probe.evaluate("window.__bookMonths || [prevMonthKey(localYM()), localYM()]");
      await browser.dt.send('Target.closeTarget', { targetId: probe.targetId });
      for (const mk of months) {
        const page = await openPage(browser.dt, `${url}?view=print&month=${mk}&theme=dark`, { width: 1280, height: 900, mobile: false });
        await sleep(1200);
        const { data } = await browser.dt.send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true }, page.sessionId);
        fs.writeFileSync(path.join(out, `statement-${mk}.pdf`), Buffer.from(data, 'base64'));
        await browser.dt.send('Target.closeTarget', { targetId: page.targetId });
      }
      console.log(`${months.length} statement PDF${months.length === 1 ? '' : 's'} saved to ${out}`);
    } finally { browser.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    return;
  }
  if (process.argv.includes('--health')) {
    try {
      const { results, errors } = await checked(`${url}?view=health`, { width: 1280, height: 900, mobile: false }, 600000);
      const bad = results.filter(r => !r.ok);
      results.filter(r => r.note).forEach(r => console.log(`  · ${r.name.replace(/^health: /, '')}`));
      results.filter(r => !r.note).forEach(r => console.log(`  ${r.ok ? '✓' : '✗'} ${r.name.replace(/^health: /, '')}${r.times > 1 ? ` (${r.times} checks)` : ''}${r.ok ? '' : '\n      ' + r.detail.slice(0, 900)}`));
      errors.forEach(e => console.log(`  ✗ page error: ${e.slice(0, 300)}`));
      console.log(`${bad.length || errors.length ? 'FAIL' : 'PASS'} health of the book: ${results.filter(r => !r.note).length - bad.length} checks passed, ${bad.length} failed`);
      failed = bad.length + errors.length;
    } finally { browser.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    process.exit(failed ? 1 : 0);
  }
  if (process.argv.includes('--a11y') || process.argv.includes('--xss')) {
    try {
      const mode = process.argv.includes('--a11y') ? 'a11y' : 'xss';
      const { findings, errors } = await runFit(browser.dt, url, false, mode, mode === 'a11y' ? ['390', '360 zh'] : ['390', '1366']);
      const kinds = [...new Set(findings.map(f => f.kind))];
      kinds.forEach(kind => {
        const list = findings.filter(f => f.kind === kind);
        console.log(`\n${kind} (${list.length})`);
        list.slice(0, process.argv.includes('--all') ? 1e9 : 25).forEach(f => console.log(`  [${f.screen}] ${f.at}${f.text ? ' “' + f.text + '”' : ''} — ${f.details[0]} @ ${f.sizes.join(', ')}`));
      });
      errors.forEach(e => console.log(`  ✗ page error: ${e.slice(0, 300)}`));
      console.log(`\n${findings.length} findings, ${errors.length} errors`);
      failed = findings.length + errors.length;
    } finally { browser.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    process.exit(failed ? 1 : 0);
  }
  if (process.argv.includes('--fuzz')) {
    try {
      const seeds = +(process.argv.find(a => a.startsWith('--seeds=')) || '--seeds=5').slice(8);
      const steps = +(process.argv.find(a => a.startsWith('--steps=')) || '--steps=150').slice(8);
      const first = +(process.argv.find(a => a.startsWith('--first=')) || '--first=1').slice(8);
      failed = await runFuzz(url, first, seeds, steps, true);
    } finally { browser.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    process.exit(failed ? 1 : 0);
  }
  if (process.argv.includes('--page-shots')) {
    // Every main page in the themes asked for, desktop and phone, to look at.
    try {
      const out = path.resolve(process.argv[process.argv.indexOf('--page-shots') + 1] || 'page-shots');
      fs.mkdirSync(out, { recursive: true });
      const themes = (process.argv.find(a => a.startsWith('--themes=')) || '--themes=command').slice(9).split(',');
      const pages = (process.argv.find(a => a.startsWith('--pages=')) || '--pages=dashboard,transactions,budgets,bills,goals,analytics,accounts,settings').slice(8).split(',');
      // --sizes=1100x800,390x844 (a width under 900 is shot as a phone); --lang=zh
      const sizes = (process.argv.find(a => a.startsWith('--sizes=')) || '--sizes=1440x900,390x844').slice(8).split(',').map(x => x.split('x').map(Number));
      const lang = (process.argv.find(a => a.startsWith('--lang=')) || '').slice(7);
      const open = (process.argv.find(a => a.startsWith('--open=')) || '').slice(7);
      const rich = process.argv.includes('--rich') ? '&rich=1' : '';
      for (const theme of themes) for (const page of pages) for (const [width, height] of sizes) {
        await screenshot(browser.dt, url + `?view=page&page=${page}&theme=${theme}` + rich + (lang ? `&lang=${lang}` : '') + (open ? `&open=${open}` : ''), { width, height, mobile: width < 900 },
                         path.join(out, `${theme}-${page}${open ? '-' + open : ''}-${width}${lang ? '-' + lang : ''}.png`), process.argv.includes('--full'));
      }
      console.log(`screenshots saved to ${out}`);
    } finally { browser.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    return;
  }
  if (process.argv.includes('--fit') || process.argv.includes('--fit-shots')) {
    try {
      const at = process.argv.indexOf('--fit-shots');
      if (at > 0) {
        const out = path.resolve(process.argv[at + 1] || 'fit-shots');
        fs.mkdirSync(out, { recursive: true });
        const widths = (process.argv.find(a => a.startsWith('--widths=')) || '--widths=390').slice(9).split(',').map(Number);
        const themes = (process.argv.find(a => a.startsWith('--themes=')) || '--themes=dark').slice(9).split(',');
        await fitShots(browser.dt, url, out, widths, themes);
        console.log(`screenshots saved to ${out}`);
      } else {
        const { findings, errors } = await runFit(browser.dt, url);
        const kinds = [...new Set(findings.map(f => f.kind))];
        kinds.forEach(kind => {
          const list = findings.filter(f => f.kind === kind);
          console.log(`\n${kind} (${list.length})`);
          list.forEach(f => console.log(`  [${f.screen}] ${f.at}${f.text ? ' “' + f.text + '”' : ''} — ${f.details[0]} @ ${f.sizes.join(', ')}`));
        });
        errors.forEach(e => console.log(`  ✗ page error: ${e.slice(0, 300)}`));
        console.log(`\n${findings.length} findings, ${errors.length} errors`);
      }
    } finally { browser.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    return;
  }
  try {
    for (const run of runs) {
      const { results, errors, retried } = await checked(url + run.query, run.size);
      if (retried) console.log(`  (${run.name}: the browser froze; ran again in a fresh one)`);
      const bad = results.filter(r => !r.ok);
      failed += bad.length + errors.length;
      console.log(`${bad.length || errors.length ? 'FAIL' : 'PASS'} ${run.name}: ${results.length - bad.length} checks passed, ${bad.length} failed, ${errors.length} page errors`);
      bad.forEach(r => console.log(`  ✗ ${r.name}${r.detail ? ' — ' + r.detail.slice(0, 300) : ''}`));
      errors.forEach(e => console.log(`  ✗ page error: ${e.slice(0, 300)}`));
    }
    if (!process.argv.includes('--no-fit')) {
      const { findings, errors } = await runFit(browser.dt, url, true);
      failed += findings.length + errors.length;
      console.log(`${findings.length || errors.length ? 'FAIL' : 'PASS'} phone fit (${FIT_QUICK.join(', ')}; every page, window and menu): ${findings.length} problem${findings.length === 1 ? '' : 's'}, ${errors.length} page errors`);
      findings.forEach(f => console.log(`  ✗ ${f.kind} [${f.screen}] ${f.at}${f.text ? ' “' + f.text + '”' : ''} — ${f.details[0]} @ ${f.sizes.join(', ')}`));
      errors.forEach(e => console.log(`  ✗ page error: ${e.slice(0, 300)}`));
    }
    if (!process.argv.includes('--no-a11y')) {
      // Accessibility (every screen at 390px, light and dark) and typed text
      // never running as markup (every screen, with markup in every field).
      for (const [mode, label] of [['a11y', 'accessibility (390px light, dark, Pro, Pro light, Nebula, Aurora and Command Center; names, labels, contrast, focus, dialogs, language)'],
                                   ['xss', 'typed text never runs as code (markup in every field, every screen, 390 and 1366)']]) {
        const { findings, errors } = await runFit(browser.dt, url, false, mode, mode === 'xss' ? ['390', '1366'] : ['390']);
        failed += findings.length + errors.length;
        console.log(`${findings.length || errors.length ? 'FAIL' : 'PASS'} ${label}: ${findings.length} problem${findings.length === 1 ? '' : 's'}, ${errors.length} page errors`);
        findings.slice(0, 30).forEach(f => console.log(`  ✗ ${f.kind} [${f.screen}] ${f.at}${f.text ? ' “' + f.text + '”' : ''} — ${f.details[0]} @ ${f.sizes.join(', ')}`));
        errors.forEach(e => console.log(`  ✗ page error: ${e.slice(0, 300)}`));
      }
    }
    if (!process.argv.includes('--no-fuzz')) {
      // A short pass of random use on every run; --fuzz runs as many as asked.
      failed += await runFuzz(url, 1, 6, 200, false);
    }
    if (!process.argv.includes('--no-offline')) {
      const { results, errors } = await runOffline(browser.dt);
      const bad = results.filter(r => !r.ok);
      failed += bad.length + errors.length;
      console.log(`${bad.length || errors.length ? 'FAIL' : 'PASS'} offline shell and install: ${results.length - bad.length} checks passed, ${bad.length} failed, ${errors.length} page errors`);
      bad.forEach(r => console.log(`  ✗ ${r.name}${r.detail ? ' — ' + r.detail.slice(0, 300) : ''}`));
      errors.forEach(e => console.log(`  ✗ page error: ${e.slice(0, 300)}`));
    }
    const shotsAt = process.argv.indexOf('--shots');
    if (shotsAt > 0) {
      const out = path.resolve(process.argv[shotsAt + 1] || 'e2e-shots');
      fs.mkdirSync(out, { recursive: true });
      for (const [name, query, size] of [
        ['review-dark', '?view=review&theme=dark', { width: 1440, height: 1100, mobile: false }],
        ['review-light', '?view=review&theme=light', { width: 1280, height: 1100, mobile: false }],
        ['in-out-open', '?view=msum-open&theme=light', { width: 1280, height: 1300, mobile: false }],
        ['statement', '?view=stmt&theme=dark', { width: 1440, height: 1400, mobile: false }],
        ['phone-in-out', '?view=msum-open&theme=dark', { width: 390, height: 1200, mobile: true }],
        ['net-worth-dark', '?view=accounts&theme=dark', { width: 1440, height: 900, mobile: false }],
        ['net-worth-light', '?view=accounts&theme=light', { width: 1280, height: 900, mobile: false }],
        ['net-worth-phone', '?view=accounts&theme=dark', { width: 390, height: 1100, mobile: true }],
        ['import-desktop', '?view=import&theme=light', { width: 1440, height: 900, mobile: false }],
        ['import-phone', '?view=import&theme=dark', { width: 390, height: 900, mobile: true }]]) {
        await screenshot(browser.dt, url + query, size, path.join(out, name + '.png'));
      }
      console.log(`screenshots saved to ${out}`);
    }
  } finally {
    browser.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(`\n${failed ? 'FAIL' : 'PASS'} — browser tests${failed ? `: ${failed} problem${failed > 1 ? 's' : ''}` : ''}`);
  process.exit(failed ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
