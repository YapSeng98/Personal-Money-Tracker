// PFMT — pfmt-watch-add
//
// Quick add from an Apple Watch or iPhone Shortcut (design:
// .claude/team/review/watch-add/design.md, direction A "Say it"). The
// Shortcut asks "What did you spend?", the owner says "coffee 5.80", and the
// Shortcut posts it here with its device key:
//   { "key": "pfw_…", "text": "coffee 5.80" }                    log it
//   { "key": "pfw_…", "text": "coffee 5.80", "confirm": true }   log it after a question
//   { "key": "pfw_…", "action": "undo", "id": "<logged id>" }    take it back (2 minutes)
// The reply is one card the Shortcut shows with Choose from List (cards.js).
//
// What a key can do is held in the database (migration 021): log one row in
// its owner's book, dated today in Singapore and noted "Added from <the key's
// label>", and undo a row that same key logged in the last 2 minutes. This
// function only reads what pfmt-telegram reads (the owner's accounts, the
// last 180 days of rows, the open owed items when they matter), all by
// user_id, and sends none of it back.
//
// The message is read and decided by ../_shared/quick-add.js, the same code
// pfmt-telegram uses, so a message logs the same row from either.
//
// Deploy:  supabase functions deploy pfmt-watch-add --no-verify-jwt
//   (the key in the body is the credential; Shortcuts sends no Supabase
//   token). It imports ../_shared/quick-add.js and shared-money-rules.js,
//   which the deploy bundles: after a change to either, redeploy this and
//   pfmt-telegram together. Needs migration 021. No secrets of its own.
//
// Rules here (design.md §2):
//   • POST only (405 otherwise, OPTIONS too: no CORS, it is not for
//     browsers); at most 2,048 bytes (413). Everything else answers 200 with
//     a card, so the Shortcut always has words to show.
//   • Shape checks before any database call: a key of the wrong shape gets
//     bad_key and no call at all. Only sha256(key) ever goes to the database.
//   • Every reply is Cache-Control: no-store. The log holds only an error
//     code: never the key, the words, a name or an amount.

import { readQuickAdd, loadQuickAddBook, decideQuickAdd, usualAmount, farAbove, titled } from '../_shared/quick-add.js';
import { loggedCard, repeatCard, unusualCard, undoCard, refusedCard, errorCard } from './cards.js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY') ?? '';
const MAX_BODY = 2048;
const KEY_SHAPE = /^pfw_[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const send = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });

type Lang = 'en' | 'zh' | 'both';
type Row = { type: string; amount: number; description: string; category: string; account: string; currency: string; settles?: string };
// A fault carries a code only, so nothing private reaches the log.
class Fault extends Error { code: string; constructor(code: string) { super(code); this.code = code; } }
const log = (code: string) => console.error('pfmt-watch-add:', code);

async function rpc(name: string, args: Record<string, unknown>) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args)
  });
  if (!res.ok) throw new Fault(`${name}_${res.status}`);
  return await res.json() as Record<string, any>;
}
async function dbGet(path: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } });
  if (!res.ok) throw new Fault(`read_${path.split('?')[0]}_${res.status}`);
  return await res.json() as Record<string, unknown>[];
}
async function sha256hex(s: string) {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(sum)].map(b => b.toString(16).padStart(2, '0')).join('');
}
// The body, or null when it is over max bytes (read no further than that).
async function readCapped(req: Request, max: number): Promise<Uint8Array | null> {
  const said = Number(req.headers.get('content-length'));
  if (Number.isFinite(said) && said > max) return null;
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { await reader.cancel(); } catch (_) { /* gone already */ } return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out;
}

async function handle(body: Record<string, unknown>, key: string, action: string) {
  let lang: Lang = 'both';
  try {
    const hash = await sha256hex(key);
    // The key must be live, and the call is counted (021 pfmt_watch_begin).
    const b = await rpc('pfmt_watch_begin', { p_key_hash: hash });
    if (b.ok !== true) {
      const code = ['bad_key', 'slow_down', 'day_limit'].includes(b.error) ? b.error : 'not_saved';
      if (code === 'not_saved') log('begin_' + String(b.error ?? 'answer'));
      return send(errorCard(code, b.lang === 'zh' ? 'zh' : b.lang === 'en' ? 'en' : 'both'));
    }
    lang = b.lang === 'zh' ? 'zh' : 'en';
    if (action === 'undo') {
      const u = await rpc('pfmt_watch_undo', { p_key_hash: hash, p_txn: body.id });
      if (u.ok !== true) { if (u.error !== 'bad_key') log('undo_' + String(u.error ?? 'answer')); return send(errorCard(u.error === 'bad_key' ? 'bad_key' : 'not_saved', lang)); }
      return send(undoCard(u, lang));
    }
    // Read the words. No amount, two amounts or too long: nothing more is read.
    const read = readQuickAdd(body.text) as { text: string; parsed?: Record<string, unknown>; refuse?: string; fill?: Record<string, unknown> };
    if (read.refuse) return send(refusedCard(read.refuse, read.fill, lang, read.text));
    if (!UUID.test(String(b.user_id)) || !DAY.test(String(b.today)) || typeof b.home !== 'string') throw new Fault('begin_shape');
    // A name as said ("got 46 from alex" → "Alex"): the cards show it, never the stored full name or
    // the item a payback settles (design §2.4 rev. 2, §10.1; cr-1 SHOULD-1).
    const said = { person: titled(String(read.parsed?.person ?? '')) };
    const home = b.home;
    const book = await loadQuickAddBook(dbGet, { uid: b.user_id, home, today: b.today, parsed: read.parsed, text: read.text }) as
      { accounts: unknown[]; recent: Record<string, unknown>[]; owed: unknown[] | null };
    const d = decideQuickAdd({ text: read.text, parsed: read.parsed, accounts: book.accounts, recent: book.recent, owed: book.owed, home }) as
      { row?: Row; note?: { code: string; fill: Record<string, unknown> } | null; refuse?: string; fill?: Record<string, unknown> };
    if (d.refuse) return send(refusedCard(d.refuse, d.fill, lang, read.text, said));
    const row = d.row!;
    const confirm = body.confirm === true;
    // "coffee five eighty" heard as "coffee 580": ask first (§6.2). The usual
    // amount itself is never sent back.
    if (!confirm) {
      const usual = usualAmount(row, book.recent, home) as { usual: number; basis: string } | null;
      if (usual && farAbove(row.amount, usual.usual)) return send(unusualCard({ row, basis: usual.basis, lang, said }));
    }
    // The database checks the row again and sets the owner, the date and the
    // note; the same thing within 60 seconds gets a question (§6.1).
    // If its answer is lost (a 5xx, a timeout, a broken reply), the row may be
    // saved already, so the card never says "Not logged" then (cr-1 NIT 5): it
    // says it may not have saved, and to check PFMT. A 4xx means the database
    // refused the call, so nothing was written.
    let r: Record<string, any>;
    try { r = await rpc('pfmt_watch_book', { p_key_hash: hash, p_row: row, p_confirm: confirm }); }
    catch (e) {
      const code = e instanceof Fault ? e.code : 'book_fault';
      log(code);
      return send(errorCard(/^pfmt_watch_book_4\d\d$/.test(code) ? 'not_saved' : 'maybe_saved', lang));
    }
    if (r.ok === true && r.status === 'booked') return send(loggedCard({ row, note: d.note, id: r.id, undoUntil: r.undo_until, lang, said }));
    if (r.ok === true && r.status === 'confirm') return send(repeatCard({ row, prevAt: r.prev_at, lang, said }));
    if (r.error === 'bad_key') return send(errorCard('bad_key', lang));
    if (r.error === 'row_limit' && r.cap) return send(errorCard('row_limit', lang, { cap: r.cap }));
    log('book_' + String(r.error ?? 'answer') + (r.field ? '_' + r.field : ''));
    // ok with a status this function doesn't know: it may have saved.
    return send(errorCard(r.ok === true ? 'maybe_saved' : 'not_saved', lang));
  } catch (e) {
    log(e instanceof Fault ? e.code : 'fault');
    return send(errorCard('not_saved', lang));
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return send({ ok: false, error: 'POST only' }, 405);
  const raw = await readCapped(req, MAX_BODY).catch(() => new Uint8Array(0));
  if (raw === null) return send({ ok: false, error: 'at most 2048 bytes' }, 413);
  if (!SUPABASE_URL || !SERVICE_KEY) { log('no_secret'); return send(errorCard('not_saved', 'both')); }
  let body: unknown;
  try { body = JSON.parse(new TextDecoder().decode(raw)); } catch (_) { return send(errorCard('bad_request', 'both')); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return send(errorCard('bad_request', 'both'));
  const b = body as Record<string, unknown>;
  const action = b.action === undefined ? 'add' : b.action;
  if ((action !== 'add' && action !== 'undo') || typeof b.key !== 'string') return send(errorCard('bad_request', 'both'));
  // Spaces are taken out first, in case the key was pasted in groups of 4.
  const key = b.key.replace(/\s+/g, '');
  if (!KEY_SHAPE.test(key)) return send(errorCard('bad_key', 'both'));
  if (action === 'add' && typeof b.text !== 'string') return send(errorCard('bad_request', 'both'));
  if (action === 'undo' && (typeof b.id !== 'string' || !UUID.test(b.id))) return send(errorCard('bad_request', 'both'));
  return await handle(b, key, action);
});
