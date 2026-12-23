-- PFMT migration 012 — Link Telegram with a one-time code (M-05), and the
-- per-person counters the functions use for their daily limits (M-03).
--
-- WRITTEN, NOT RUN. It runs in the L-03 sitting, before both functions are
-- redeployed (PLAN.md, M-05 and L-03). Safe to run twice.
--
-- Why. Until now a chat was linked by typing its id into Settings, which any
-- signed-in person could set to anyone's chat: then their alerts went to that
-- chat, or the chat stopped working for its real owner. Now a chat is linked
-- only by sending the bot a code that PFMT showed to the signed-in person, and
-- only the server writes the link. The app can read and remove its own link,
-- never write one.
--
-- Additive: three new tables and two functions. No existing row is changed.
-- preferences.telegram_chat_id stays as it is; the functions stop reading it.
-- A chat id that exactly one account holds today is copied into the new
-- table, so it keeps working (M-05 (5)); one held by two or more accounts is
-- not copied, and links to none until a code is sent.

-- ═══ TELEGRAM_LINKS — which chat belongs to which account ═══
-- One row per account. chat_id is unique: a chat belongs to one account.
-- When a code moves a chat to another account, the old account's row keeps
-- chat_id null and moved_at set, so its Settings can say the chat is now
-- linked to another PFMT account (wording, batch3-m-wording.md §6a).
create table if not exists public.telegram_links (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  chat_id   text unique,
  linked_at timestamptz not null default now(),
  moved_at  timestamptz,
  -- 'code' when linked by a code; 'settings' when copied from the chat id an
  -- account had typed before M-05.
  source    text not null default 'code' check (source in ('code', 'settings')),
  check (chat_id is null or btrim(chat_id) <> '')
);
alter table public.telegram_links enable row level security;
-- The app may only read and delete: no insert or update grant at all, as
-- well as no policy for them.
revoke all on table public.telegram_links from anon, authenticated;
grant select, delete on table public.telegram_links to authenticated;
-- Read and remove your own link (Settings shows Linked; Unlink deletes it).
-- No insert or update policy: only the pfmt-telegram function, with the
-- service role, writes a link, and only after a code from that chat.
drop policy if exists telegram_links_select_own on public.telegram_links;
drop policy if exists telegram_links_delete_own on public.telegram_links;
create policy telegram_links_select_own on public.telegram_links for select to authenticated
  using ((select auth.uid()) = user_id);
create policy telegram_links_delete_own on public.telegram_links for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ═══ TELEGRAM_LINK_CODES — the code Settings is showing ═══
-- One per account: a new code replaces the old one. Only a SHA-256 of the
-- code is stored, and it works once (the function deletes the row as it
-- uses it) and until expires_at (10 minutes). No policy at all: only the
-- function reads or writes these.
create table if not exists public.telegram_link_codes (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  code_hash  text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.telegram_link_codes enable row level security;
revoke all on table public.telegram_link_codes from anon, authenticated;

-- ═══ PFMT_USAGE — counts for the functions' daily limits (M-03) ═══
-- subject is a user id, or 'chat:<id>' for code tries from a chat; bucket is
-- the Singapore date ('2026-12-08') or hour ('2026-12-08T09'). Old buckets
-- are cleared by the daily run. No policy: only the functions use it.
create table if not exists public.pfmt_usage (
  subject text not null,
  kind    text not null,
  bucket  text not null,
  n       integer not null default 0,
  primary key (subject, kind, bucket)
);
alter table public.pfmt_usage enable row level security;
revoke all on table public.pfmt_usage from anon, authenticated;

-- Adds one use and returns the new count, in one statement, so two calls at
-- the same moment can't both see the old count.
create or replace function public.pfmt_count_use(p_subject text, p_kind text, p_bucket text)
returns integer
language sql
security definer
set search_path = ''
as $$
  insert into public.pfmt_usage as u (subject, kind, bucket, n)
  values (p_subject, p_kind, p_bucket, 1)
  on conflict (subject, kind, bucket) do update set n = u.n + 1
  returning u.n;
$$;
revoke all on function public.pfmt_count_use(text, text, text) from public, anon, authenticated;
grant execute on function public.pfmt_count_use(text, text, text) to service_role;

-- ═══ Linking a chat, in one transaction ═══
-- Called by pfmt-telegram when a private chat sends a code (it has already
-- counted the try). Uses up the code only while it is fresh; then, if another
-- account held the chat, that account keeps its row with no chat and
-- moved_at set; then the code's account gets the chat (its old chat, if any,
-- is no longer linked). All or nothing: if any step fails, the code is not
-- used up and no link changes. Returns no row for a wrong, used or expired
-- code. Callable by the service role only.
create or replace function public.pfmt_link_chat(p_code_hash text, p_chat_id text)
returns table (linked_user uuid, moved boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid;
  v_holder uuid;
begin
  delete from public.telegram_link_codes c
   where c.code_hash = p_code_hash and c.expires_at > now()
  returning c.user_id into v_user;
  if v_user is null then
    return;
  end if;
  select l.user_id into v_holder from public.telegram_links l where l.chat_id = p_chat_id for update;
  if v_holder is not null and v_holder <> v_user then
    update public.telegram_links l set chat_id = null, moved_at = now() where l.user_id = v_holder;
  end if;
  insert into public.telegram_links (user_id, chat_id, linked_at, moved_at, source)
  values (v_user, p_chat_id, now(), null, 'code')
  on conflict on constraint telegram_links_pkey
  do update set chat_id = excluded.chat_id, linked_at = excluded.linked_at, moved_at = null, source = 'code';
  linked_user := v_user;
  moved := v_holder is not null and v_holder <> v_user;
  return next;
end $$;
revoke all on function public.pfmt_link_chat(text, text) from public, anon, authenticated;
grant execute on function public.pfmt_link_chat(text, text) to service_role;

-- ═══ The chats linked before M-05 (M-05 (5)) ═══
-- Copied only when exactly one account holds the chat id. Reads preferences,
-- writes only the new table; a second run adds nothing.
insert into public.telegram_links (user_id, chat_id, linked_at, source)
select p.user_id, btrim(p.telegram_chat_id), now(), 'settings'
  from public.preferences p
 where btrim(p.telegram_chat_id) <> ''
   and (select count(distinct q.user_id) from public.preferences q
         where btrim(q.telegram_chat_id) = btrim(p.telegram_chat_id)) = 1
on conflict do nothing;

-- ═══ CHECK — after running ═══
-- 1. The copy: as many rows as chats held by exactly one account (the count
--    reported before L-03), all with source 'settings':
--      select source, count(*) from public.telegram_links group by 1;
-- 2. Policies: telegram_links has only *_select_own and *_delete_own; the
--    other two tables have none:
--      select tablename, policyname, cmd from pg_policies
--       where tablename in ('telegram_links', 'telegram_link_codes', 'pfmt_usage');
-- 3. Only the service role may call the two functions (all four false):
--      select has_function_privilege('anon', 'public.pfmt_count_use(text,text,text)', 'execute'),
--             has_function_privilege('authenticated', 'public.pfmt_count_use(text,text,text)', 'execute'),
--             has_function_privilege('anon', 'public.pfmt_link_chat(text,text)', 'execute'),
--             has_function_privilege('authenticated', 'public.pfmt_link_chat(text,text)', 'execute');
-- 4. The app may only read and delete links (select, delete):
--      select privilege_type from information_schema.role_table_grants
--       where grantee = 'authenticated' and table_name = 'telegram_links';
