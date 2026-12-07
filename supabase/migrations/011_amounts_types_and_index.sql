-- PFMT migration 011 — the database refuses a negative amount or an unknown
-- transaction type, reads a user's transactions by index, and checks row
-- ownership once per query instead of once per row.
--
-- WRITTEN, NOT RUN. It waits for the owner's OK (PLAN.md, live change L-05).
-- Run STEP 1 first, on its own. Run the rest only when it returns 0 — and if
-- it doesn't, the block below refuses to add the rules anyway and says why.
--
-- Why. An amount is always positive and the type says which way the money
-- goes (README, Data model). Only the app kept to that; the database held no
-- rule at all (001 has no CHECK), so a bad write — a buggy client, a restore,
-- the Telegram function — would be stored and then misread by every money
-- rule. Update balance writes Math.abs of the difference, so no legitimate
-- row is negative.
--
-- Changes no row. The rules are added NOT VALID, then validated: validation
-- only reads. They are added only when no stored row breaks them, because a
-- NOT VALID rule still applies when an existing row is edited, and an old row
-- that broke it could then never be saved again.
--
-- Safe to run twice: every statement checks first, or replaces what it made.

-- ═══ STEP 1 — read only. Must return 0 before anything below is run. ═══
select count(*) as rows_that_break_the_rules
  from public.transactions
 where amount < 0
    or type not in ('expense', 'income', 'transfer', 'asset', 'payback');

-- ═══ STEP 2 — the two rules ═══
do $$
declare
  bad bigint;
begin
  select count(*) into bad from public.transactions
   where amount < 0 or type not in ('expense', 'income', 'transfer', 'asset', 'payback');
  if bad > 0 then
    raise exception '011: % transaction row(s) have a negative amount or an unknown type. Nothing was added; fix or report them first.', bad;
  end if;

  if not exists (select 1 from pg_constraint where conname = 'transactions_amount_not_negative'
                  and conrelid = 'public.transactions'::regclass) then
    alter table public.transactions
      add constraint transactions_amount_not_negative check (amount >= 0) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'transactions_type_known'
                  and conrelid = 'public.transactions'::regclass) then
    alter table public.transactions
      add constraint transactions_type_known
      check (type in ('expense', 'income', 'transfer', 'asset', 'payback')) not valid;
  end if;
  alter table public.transactions validate constraint transactions_amount_not_negative;
  alter table public.transactions validate constraint transactions_type_known;
end $$;
-- Currency is deliberately left unchecked: 006 removed such rules so a new
-- currency (USDT) could be added without a migration.

-- ═══ STEP 3 — the index the app's main read uses ═══
-- fetchAllTxns and pfmt-notify ask for one user's rows, newest first, with id
-- breaking ties: exactly this order.
create index if not exists transactions_user_date_idx
  on public.transactions (user_id, date desc, id);

-- ═══ STEP 4 — the same owner-only policies, with auth.uid() read once ═══
-- Written as (select auth.uid()), Postgres works the user's id out once per
-- query rather than once per row (Supabase's advisor flags the bare form).
-- The rules themselves are unchanged: names and commands as in 002, 004,
-- 005 and 008, and every policy still `to authenticated` — except the two on
-- notifications_sent, which 002 wrote with no role (so they applied to anon
-- too, where auth.uid() is null and they matched nothing). They now say
-- `to authenticated` like the rest: what anyone can see does not change.
-- Each table's policies are replaced inside this one transaction, so there
-- is no moment without them.
do $$
declare
  t text;
begin
  foreach t in array array['transactions', 'accounts', 'budgets', 'goals',
                           'preferences', 'bills', 'notes'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)',
                   t || '_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)',
                   t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
                   t || '_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)',
                   t || '_delete_own', t);
  end loop;
end $$;

-- backups: a log the owner adds to and reads, never rewrites (005).
drop policy if exists backups_select_own on public.backups;
drop policy if exists backups_insert_own on public.backups;
create policy backups_select_own on public.backups for select to authenticated using ((select auth.uid()) = user_id);
create policy backups_insert_own on public.backups for insert to authenticated with check ((select auth.uid()) = user_id);

-- notifications_sent: read and cleared by the owner; written only by the
-- Edge Function's service role, which bypasses these. 002 gave these two no
-- role; see STEP 4 above for why `to authenticated` changes nothing.
drop policy if exists notifications_select_own on public.notifications_sent;
drop policy if exists notifications_delete_own on public.notifications_sent;
create policy notifications_select_own on public.notifications_sent for select to authenticated using ((select auth.uid()) = user_id);
create policy notifications_delete_own on public.notifications_sent for delete to authenticated using ((select auth.uid()) = user_id);

-- ═══ CHECK — after running ═══
-- 1. Both rules present and validated (convalidated = true):
--      select conname, convalidated from pg_constraint
--       where conrelid = 'public.transactions'::regclass and contype = 'c';
-- 2. Every public table still has exactly its *_own policies, now with
--    "( SELECT auth.uid() AS uid)" in qual / with_check:
--      select tablename, policyname, cmd, roles, qual, with_check
--        from pg_policies where schemaname = 'public' order by 1, 2;
-- 3. The app still loads, saves and deletes a row (QA, throwaway account).
