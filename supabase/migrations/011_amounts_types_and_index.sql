-- PFMT migration 011 — the database refuses a negative amount, and checks row
-- ownership once per query instead of once per row.
--
-- WRITTEN, NOT RUN. Approved by the owner (L-05, 2026-12-09). Run STEP 1 first,
-- on its own, and run the rest only when it returns 0 — and if it doesn't, the
-- block below refuses to add the rule anyway and says why.
--
-- Read-only check on the live project, 2026-12-09: 3,052 transactions, 0 with
-- a negative amount, 0 with an unknown type. The live table already has
-- transactions_type_check (the five types, validated; made when the project
-- was set up, not in 001) and transactions_user_id_date_idx (user_id, date
-- desc), so this migration no longer adds a type rule or an index: both would
-- only duplicate what is there.
--
-- Why. An amount is always positive and the type says which way the money
-- goes (README, Data model). Only the app kept to that for the amount; a bad
-- write — a buggy client, a restore, the Telegram function — would be stored
-- and then misread by every money rule. Update balance writes Math.abs of the
-- difference, so no legitimate row is negative.
--
-- Changes no row. The rule is added NOT VALID, then validated: validation only
-- reads. It is added only when no stored row breaks it, because a NOT VALID
-- rule still applies when an existing row is edited, and an old row that broke
-- it could then never be saved again.
--
-- Safe to run twice: every statement checks first, or replaces what it made.

-- ═══ STEP 1 — read only. Must return 0 before anything below is run. ═══
select count(*) as rows_that_break_the_rule
  from public.transactions
 where amount < 0;

-- ═══ STEP 2 — the rule ═══
do $$
declare
  bad bigint;
begin
  select count(*) into bad from public.transactions where amount < 0;
  if bad > 0 then
    raise exception '011: % transaction row(s) have a negative amount. Nothing was added; fix or report them first.', bad;
  end if;

  if not exists (select 1 from pg_constraint where conname = 'transactions_amount_not_negative'
                  and conrelid = 'public.transactions'::regclass) then
    alter table public.transactions
      add constraint transactions_amount_not_negative check (amount >= 0) not valid;
  end if;
  alter table public.transactions validate constraint transactions_amount_not_negative;
end $$;
-- Currency is deliberately left unchecked: 006 removed such rules so a new
-- currency (USDT) could be added without a migration.

-- ═══ STEP 3 — the same owner-only policies, with auth.uid() read once ═══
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
-- role; see STEP 3 above for why `to authenticated` changes nothing.
drop policy if exists notifications_select_own on public.notifications_sent;
drop policy if exists notifications_delete_own on public.notifications_sent;
create policy notifications_select_own on public.notifications_sent for select to authenticated using ((select auth.uid()) = user_id);
create policy notifications_delete_own on public.notifications_sent for delete to authenticated using ((select auth.uid()) = user_id);

-- ═══ CHECK — after running ═══
-- 1. The rule present and validated (convalidated = true), next to the
--    existing transactions_type_check:
--      select conname, convalidated from pg_constraint
--       where conrelid = 'public.transactions'::regclass and contype = 'c';
-- 2. Every public table still has exactly its *_own policies, now with
--    "( SELECT auth.uid() AS uid)" in qual / with_check:
--      select tablename, policyname, cmd, roles, qual, with_check
--        from pg_policies where schemaname = 'public' order by 1, 2;
-- 3. The app still loads, saves and deletes a row (QA, throwaway account).
