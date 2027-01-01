// test/telegram-old-vs-new.test.mjs: v2.8's pfmt-telegram (the two files next to this
// folder, byte for byte as at 2fd4b82) imports ../_shared/shared-money-rules.js. 2.9 doesn't
// change that module, so the old bot reads today's (the test checks it is still v2.8's).
export * from '../../../../supabase/functions/_shared/shared-money-rules.js';
