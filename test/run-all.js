#!/usr/bin/env node
/*
 * Runs every PFMT test suite.
 *
 *   node test/run-all.js
 *
 * Each suite loads the real functions out of index.html rather than copies, so
 * a suite failing means the shipped page is wrong — not that a test is stale.
 */
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');

const SUITES = [
  'budget-invariants.test.js',   // the money maths every page depends on
  'bills-and-alerts.test.js',    // the bills checklist and the alert rules
  'data-integrity.test.js',      // transfer pairs: never broken, never hidden
  'outbox.test.js',              // writes queue until the server has them
  'app-lock.test.js',            // the PIN is stored salted, old PINs upgrade
  'import.test.js',              // bank statement CSVs: columns, dates, amounts, duplicates, categories
  'statement.test.js',           // the monthly statement against independent figures, random and real books
  'descriptions.test.js',        // what the Description box offers, in what order, and what a pick fills in
  'balance-and-fx.test.js',      // Update balance lands on the figure typed; the one-currency total converts once
  'insights.test.js',            // running high, budgets from history, year in review
  'returns-and-repeats.test.js', // investment returns (Modified Dietz), monthly repeat suggestions
  'pro.test.js',                 // Pro overview: budget pace, movers, next 14 days
  'form-sums.test.js',           // sums, exchange rates and "After this" in the form
  'data-check.test.js',          // Data check: possible top-ups, S$80 alerts; Year in review's N/A
  'batch2.test.js',              // Batch 2: next 14 days, all-time totals, roll over, bills, cents, rates, goals, paybacks, balances today
  'batch3.test.js',              // Batch 3: AI switch, samples, sign out with several people, storage failure, notes sync, repeats, receipts
  'batchm.test.js',              // Batch M: limits in words, robot check, 8 characters, confirm email, Forgot password, Link Telegram
  'wave1.test.js',               // Easy to use wave 1 and D-34: the version, What's new, the Updated card, and the bump check
  'release1.test.js',            // Release 1: two tabs share one device copy, edits send only what changed, own caches only, plain-text confirms
  'calendar.test.js',            // the month calendar: day Spent, the month line, steps, box text, dates, time zone, storage
  'v28.test.js',                 // v2.8 honest figures: so far + scheduled, Net so far, fixed and everyday, pace, G5, chip, Kept, shares, S6
  'pfmt-notify.test.mjs',        // the alerts Edge Function, under a stubbed Deno
  'pfmt-telegram.test.mjs',      // quick add from Telegram: reading a message, the webhook, undo, setup
  'quick-add.test.mjs',          // the quick add shared by Telegram and the watch: 中文 amounts, clean-up, 1,000 messages that must agree
  'telegram-old-vs-new.test.mjs', // Telegram v2.8 against today on the same messages: every difference an intended one
  'pfmt-watch-add.test.mjs',     // quick add from an Apple Watch or iPhone Shortcut: every card, the questions, undo, limits (stand-in + migration 021 in PGlite)
  'deno-check.test.mjs'          // every Edge Function type-checks as Supabase deploys it (deno check; a skip with a note without deno)
];

let bad = 0;
for (const s of SUITES) {
  console.log(`\n${'═'.repeat(66)}\n  ${s}\n${'═'.repeat(66)}`);
  const r = spawnSync(process.execPath, [path.join(__dirname, s)], { stdio: 'inherit' });
  if (r.status !== 0) bad++;
}
console.log(`\n${'═'.repeat(66)}`);
console.log(bad === 0 ? `ALL SUITES PASS (${SUITES.length})` : `${bad} of ${SUITES.length} SUITES FAILED`);
process.exit(bad === 0 ? 0 : 1);
