// PFMT — pfmt-telegram: the parts that read a message and choose an account
// and category. Plain JavaScript with no Deno or network, so the tests run it
// under Node exactly as the function runs it.

// Reading a message, choosing the account and category, top-ups, withdrawals
// and money owed moved to ../_shared/quick-add.js (v2.9), so pfmt-watch-add
// reads every message exactly as Telegram does. They are re-exported here
// unchanged, so test/pfmt-telegram.test.mjs runs against them as before.
export { parseQuickAdd, pickAccount, chooseAccount, chooseCategory, topUpInto, withdrawalFrom, CLAIMS, owedItems, findOwed }
  from '../_shared/quick-add.js';

// Compares two secrets in a time that doesn't depend on where they differ.
export function sameSecret(a, b) {
  a = String(a ?? ''); b = String(b ?? '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// The secret Telegram sends back with every update, derived from the
// project's service key (always set, never sent anywhere), so there is no new
// secret to set.
export async function webhookSecret(base) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(base), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('pfmt-telegram-webhook'));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

export const QUICK_ADD_NOTE = 'Added from Telegram';

// ── Link Telegram (M-05) ──
// The code Settings shows: 8 characters from 32 that can't be misread (no I,
// O, 0 or 1), always with a letter and a digit, so a word like "GRABTAXI" is
// never taken for one. 32^8 is about 10^12, and the function allows a chat
// only a few tries an hour, so guessing one is hopeless.
export const LINK_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LINK_CODE = /^([A-HJ-NP-Z2-9]{4})[-\s]?([A-HJ-NP-Z2-9]{4})$/;
const hasBoth = c => /[A-Z]/.test(c) && /[2-9]/.test(c);
export function newLinkCode() {
  for (;;) {
    // 256 is a multiple of 32, so each character is equally likely.
    const code = [...crypto.getRandomValues(new Uint8Array(8))].map(b => LINK_ALPHABET[b & 31]).join('');
    if (hasBoth(code)) return code;
  }
}
// A code in a message: "/start ABCD2345" (the Open the bot button), or the
// code typed alone, with or without the dash ("abcd-2345"). Returns
// { code, start } (code '' for "/start" with no code), or null.
export function readLinkCode(text) {
  const t = String(text ?? '').trim();
  const start = t.match(/^\/start(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  const body = (start ? start[1] || '' : t).trim().toUpperCase();
  const m = body.match(LINK_CODE);
  if (m && hasBoth(m[1] + m[2])) return { code: m[1] + m[2], start: !!start };
  return start ? { code: '', start: true } : null;
}
// Only this is stored, never the code itself.
export async function linkCodeHash(code) {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(code)));
  return [...new Uint8Array(sum)].map(b => b.toString(16).padStart(2, '0')).join('');
}
