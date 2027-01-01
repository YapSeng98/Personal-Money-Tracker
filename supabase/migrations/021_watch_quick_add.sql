-- PFMT migration 021 — quick add from an Apple Watch or iPhone Shortcut.
--
-- WRITTEN, NOT RUN. Design: .claude/team/review/watch-add/design.md. It runs in
-- its own owner sitting, through 02-run.sql (which holds this body byte for
-- byte), before the pfmt-watch-add function is deployed. Safe to run twice.
--
-- What it adds (nothing existing changes: no column, rule, policy, trigger or
-- function of any other table):
--   pfmt_watch_keys      one row per device key (watch or phone, with its label); only the key's sha256 is kept
--   pfmt_watch_bookings  what each key booked in the last day (repeat question, undo)
--   pfmt_sgt_date        today in Singapore, the day pfmt-telegram books to
--   pfmt_watch_key_add / pfmt_watch_key_revoke   for the signed-in app
--   pfmt_watch_begin / pfmt_watch_book / pfmt_watch_undo   for the function only
--
-- A key can do two things and nothing else: log one row in its owner's book,
-- dated today (Singapore), noted "Added from <the key's label>", and take back a
-- row it logged in the last 2 minutes.
-- It can't read balances, rows, accounts or anything else through these
-- functions; the replies carry only what the watch line shows.
--
-- UNDO: 04-undo.sql (after the pfmt-watch-add function is deleted). Rows the
-- watch booked stay, as ordinary transactions.

-- ═══ 021 body: begin ═══

-- 1. A key per device. Only the sha256 of the key is kept: the app makes the
--    key on the device and sends only its hash, so the plain key never reaches
--    the database. At most 5 live keys per account (pfmt_watch_key_add).
create table if not exists public.pfmt_watch_keys (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  key_hash     text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  label        text not null check (length(label) between 1 and 30 and label = btrim(label) and label !~ '[[:cntrl:]]'),
  device       text not null default 'watch' check (device in ('watch', 'phone')),
  lang         text not null default 'en' check (lang in ('en', 'zh')),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  uses         integer not null default 0,
  minute_start timestamptz,                -- 10 calls a minute per key
  minute_n     integer not null default 0,
  day          date,                       -- 100 calls a Singapore day per key, 200 per account
  day_n        integer not null default 0,
  revoked_at   timestamptz
);
create index if not exists pfmt_watch_keys_user_idx on public.pfmt_watch_keys (user_id);
-- a live key's label is unique in its account (any case): it is the row note "Added from <label>",
-- and the app finds the device (watch or phone) for a row's mark through it
create unique index if not exists pfmt_watch_keys_live_label on public.pfmt_watch_keys (user_id, lower(label)) where revoked_at is null;
alter table public.pfmt_watch_keys enable row level security;
revoke all on table public.pfmt_watch_keys from public, anon, authenticated, service_role;
-- Settings lists your own keys, never the hash or the counters. Making and
-- revoking go through the two functions below: no insert, update or delete.
grant select (id, label, device, lang, created_at, last_used_at, uses, revoked_at) on table public.pfmt_watch_keys to authenticated;
drop policy if exists pfmt_watch_keys_select_own on public.pfmt_watch_keys;
create policy pfmt_watch_keys_select_own on public.pfmt_watch_keys for select to authenticated
  using ((select auth.uid()) = user_id);

-- 2. What each key booked, for the 60-second "book again?" question and the
--    2-minute undo. Rows older than a day are cleared at each booking. Only the
--    functions below read or write it; no role has any right on it.
create table if not exists public.pfmt_watch_bookings (
  txn_id     uuid primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  key_id     uuid not null references public.pfmt_watch_keys (id) on delete cascade,
  created_at timestamptz not null default now(),
  undone_at  timestamptz
);
create index if not exists pfmt_watch_bookings_user_idx on public.pfmt_watch_bookings (user_id, created_at);
create index if not exists pfmt_watch_bookings_key_idx on public.pfmt_watch_bookings (key_id);
alter table public.pfmt_watch_bookings enable row level security;
revoke all on table public.pfmt_watch_bookings from public, anon, authenticated, service_role;

-- 3. Today in Singapore: the day pfmt-telegram's today() gives (UTC + 8 hours;
--    Singapore has no daylight saving). Internal: no API role may call it.
create or replace function public.pfmt_sgt_date(p_at timestamptz)
returns date
language sql
stable
set search_path = ''
as $$ select (p_at at time zone 'Asia/Singapore')::date $$;

-- 4. Make a key (Settings → Apple Watch & Shortcuts). Signed-in callers only.
--    Messages carry no values; the app words them (PFMT_WATCH_MAX → "5 keys at most",
--    PFMT_WATCH_LABEL_USED → "That name is in use", PFMT_WATCH_LABEL_RESERVED → "That name is
--    kept for Telegram").
create or replace function public.pfmt_watch_key_add(p_key_hash text, p_label text, p_lang text default 'en', p_device text default 'watch')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_label text := btrim(coalesce(p_label, ''));
  v_id    uuid;
  v_con   text;
begin
  if v_uid is null then
    raise exception 'PFMT_WATCH not signed in' using errcode = '42501';
  end if;
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'PFMT_WATCH bad key' using errcode = '22023';
  end if;
  if length(v_label) < 1 or length(v_label) > 30 or v_label ~ '[[:cntrl:]]' then
    raise exception 'PFMT_WATCH bad label' using errcode = '22023';
  end if;
  -- "Added from Telegram" is pfmt-telegram's own note (parse.js QUICK_ADD_NOTE), and Telegram's undo
  -- deletes the newest row with that note: a key named Telegram, in any case, would let it take a
  -- watch row, and the row would show no mark (Code Reviewer, watch cr-1 NIT 1)
  if lower(v_label) = 'telegram' then
    raise exception 'PFMT_WATCH_LABEL_RESERVED' using errcode = '22023';
  end if;
  if p_lang is null or p_lang not in ('en', 'zh') then
    raise exception 'PFMT_WATCH bad lang' using errcode = '22023';
  end if;
  if p_device is null or p_device not in ('watch', 'phone') then
    raise exception 'PFMT_WATCH bad device' using errcode = '22023';
  end if;
  -- one key at a time per account, so two quick taps can't make a sixth
  perform pg_advisory_xact_lock(hashtextextended('pfmt_watch_keys:' || v_uid::text, 0));
  if (select count(*) from public.pfmt_watch_keys k where k.user_id = v_uid and k.revoked_at is null) >= 5 then
    raise exception 'PFMT_WATCH_MAX 5' using errcode = '23514';
  end if;
  if exists (select 1 from public.pfmt_watch_keys k
              where k.user_id = v_uid and k.revoked_at is null and lower(k.label) = lower(v_label)) then
    raise exception 'PFMT_WATCH_LABEL_USED' using errcode = '23505';
  end if;
  begin
    insert into public.pfmt_watch_keys (user_id, key_hash, label, device, lang)
    values (v_uid, p_key_hash, v_label, p_device, p_lang)
    returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'pfmt_watch_keys_live_label' then
      raise exception 'PFMT_WATCH_LABEL_USED' using errcode = '23505';
    end if;
    raise exception 'PFMT_WATCH bad key' using errcode = '22023';
  end;
  return v_id;
end $$;

-- 5. Revoke one of your keys. Signed-in callers only. True when a live key was
--    revoked; false for a key that is not yours, unknown or already revoked.
create or replace function public.pfmt_watch_key_revoke(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'PFMT_WATCH not signed in' using errcode = '42501';
  end if;
  update public.pfmt_watch_keys k set revoked_at = now()
   where k.id = p_id and k.user_id = v_uid and k.revoked_at is null;
  return found;
end $$;

-- 6. Every call of the pfmt-watch-add function starts here (service role only):
--    the key must be live, and the call is counted. Returns whose book it is
--    (for the function's own reads, never sent back), the reply language, the
--    home currency (as pfmt-telegram reads it) and today in Singapore.
create or replace function public.pfmt_watch_begin(p_key_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k       public.pfmt_watch_keys;
  v_today date := public.pfmt_sgt_date(now());
  v_other integer;
  v_home  text;
begin
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_key');
  end if;
  select * into k from public.pfmt_watch_keys w
   where w.key_hash = p_key_hash and w.revoked_at is null
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'bad_key');
  end if;
  if k.minute_start is null or k.minute_start <= now() - interval '1 minute' then
    k.minute_start := now();
    k.minute_n := 0;
  end if;
  if k.day is distinct from v_today then
    k.day := v_today;
    k.day_n := 0;
  end if;
  select coalesce(sum(w.day_n), 0) into v_other from public.pfmt_watch_keys w
   where w.user_id = k.user_id and w.id <> k.id and w.day = v_today;
  if k.minute_n >= 10 then
    return jsonb_build_object('ok', false, 'error', 'slow_down', 'lang', k.lang);
  end if;
  if k.day_n >= 100 or k.day_n + v_other >= 200 then
    return jsonb_build_object('ok', false, 'error', 'day_limit', 'lang', k.lang);
  end if;
  update public.pfmt_watch_keys w
     set minute_start = k.minute_start, minute_n = k.minute_n + 1, day = k.day, day_n = k.day_n + 1,
         uses = w.uses + 1, last_used_at = now()
   where w.id = k.id;
  select p.currency into v_home from public.preferences p where p.user_id = k.user_id;
  return jsonb_build_object('ok', true, 'key_id', k.id, 'user_id', k.user_id, 'lang', k.lang,
                            'home', coalesce(nullif(v_home, ''), 'SGD'), 'today', v_today);
end $$;

-- 7. Log one row (service role only). p_row is what the shared quick-add rule
--    decided: type, amount, description, category, account, currency and, for a
--    payback that settles one expense, settles. The database still checks each
--    field against the key owner's own book, and sets the owner, the date (today
--    in Singapore) and the note ("Added from <label>") itself. The same row (type,
--    amount, currency, description) logged through any key of the account in the
--    last 60 seconds gets a question instead (status confirm, with prev_at and
--    ago_s), unless p_confirm.
create or replace function public.pfmt_watch_book(p_key_hash text, p_row jsonb, p_confirm boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k         public.pfmt_watch_keys;
  v_home    text;
  v_type    text;
  v_amount  numeric;
  v_desc    text;
  v_cat     text;
  v_acct    text;
  v_cur     text;
  v_settles uuid;
  v_prev    timestamptz;
  v_id      uuid := gen_random_uuid();
  v_now     timestamptz := now();
  v_cap     text;
begin
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_key');
  end if;
  select * into k from public.pfmt_watch_keys w where w.key_hash = p_key_hash and w.revoked_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'bad_key');
  end if;
  if p_row is null or jsonb_typeof(p_row) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'bad_row', 'field', 'row', 'lang', k.lang);
  end if;
  v_type := p_row ->> 'type';
  v_desc := btrim(coalesce(p_row ->> 'description', ''));
  v_cat  := btrim(coalesce(p_row ->> 'category', ''));
  v_acct := coalesce(p_row ->> 'account', '');
  v_cur  := coalesce(p_row ->> 'currency', '');
  if v_type is null or v_type not in ('expense', 'income', 'payback') then
    return jsonb_build_object('ok', false, 'error', 'bad_row', 'field', 'type', 'lang', k.lang);
  end if;
  if jsonb_typeof(p_row -> 'amount') = 'number' then
    v_amount := (p_row ->> 'amount')::numeric;
  end if;
  if v_amount is null or v_amount <= 0 or v_amount > 10000000 or v_amount <> round(v_amount, 2) then
    return jsonb_build_object('ok', false, 'error', 'bad_row', 'field', 'amount', 'lang', k.lang);
  end if;
  if length(v_desc) < 1 or length(v_desc) > 100 then
    return jsonb_build_object('ok', false, 'error', 'bad_row', 'field', 'description', 'lang', k.lang);
  end if;
  if length(v_cat) < 1 or length(v_cat) > 200 then
    return jsonb_build_object('ok', false, 'error', 'bad_row', 'field', 'category', 'lang', k.lang);
  end if;
  -- the account: one of the owner's open accounts, and the currency is that
  -- account's (or the home currency when the account has none), as pfmt-telegram
  select p.currency into v_home from public.preferences p where p.user_id = k.user_id;
  if not exists (select 1 from public.accounts a
                  where a.user_id = k.user_id and a.name = v_acct and a.is_active is not false
                    and coalesce(nullif(a.currency, ''), nullif(v_home, ''), 'SGD') = v_cur) then
    return jsonb_build_object('ok', false, 'error', 'bad_row', 'field', 'account', 'lang', k.lang);
  end if;
  -- settles: only on a payback, and only one of the owner's own expenses
  if p_row ? 'settles' and jsonb_typeof(p_row -> 'settles') <> 'null' then
    if v_type <> 'payback' or jsonb_typeof(p_row -> 'settles') <> 'string'
       or (p_row ->> 'settles') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      return jsonb_build_object('ok', false, 'error', 'bad_row', 'field', 'settles', 'lang', k.lang);
    end if;
    v_settles := (p_row ->> 'settles')::uuid;
    if not exists (select 1 from public.transactions t
                    where t.id = v_settles and t.user_id = k.user_id and t.type = 'expense') then
      return jsonb_build_object('ok', false, 'error', 'bad_row', 'field', 'settles', 'lang', k.lang);
    end if;
  end if;
  -- one booking at a time per account, so a double tap can't skip the question
  perform pg_advisory_xact_lock(hashtextextended('pfmt_watch_book:' || k.user_id::text, 0));
  if not coalesce(p_confirm, false) then
    select b.created_at into v_prev
      from public.pfmt_watch_bookings b
      join public.transactions t on t.id = b.txn_id and t.user_id = b.user_id
     where b.user_id = k.user_id and b.undone_at is null and b.created_at > v_now - interval '60 seconds'
       and t.type = v_type and t.amount = v_amount and t.currency = v_cur
       and lower(btrim(t.description)) = lower(v_desc)
     order by b.created_at desc
     limit 1;
    if found then
      return jsonb_build_object('ok', true, 'status', 'confirm', 'lang', k.lang, 'prev_at', v_prev,
                                'ago_s', greatest(0, floor(extract(epoch from (v_now - v_prev)))::int));
    end if;
  end if;
  begin
    insert into public.transactions (id, user_id, type, amount, description, category, account, currency, date, notes, settles)
    values (v_id, k.user_id, v_type, v_amount, v_desc, v_cat, v_acct, v_cur, public.pfmt_sgt_date(v_now),
            'Added from ' || k.label, v_settles);
  exception when check_violation then
    -- migration 013's per-person cap says "PFMT_LIMIT transactions <n>"
    v_cap := substring(sqlerrm from '^PFMT_LIMIT transactions ([0-9]+)');
    return jsonb_build_object('ok', false, 'error', case when v_cap is null then 'not_saved' else 'row_limit' end,
                              'cap', v_cap::bigint, 'lang', k.lang);
  end;
  insert into public.pfmt_watch_bookings (txn_id, user_id, key_id, created_at)
  values (v_id, k.user_id, k.id, v_now);
  delete from public.pfmt_watch_bookings b where b.user_id = k.user_id and b.created_at < v_now - interval '1 day';
  return jsonb_build_object('ok', true, 'status', 'booked', 'id', v_id, 'date', public.pfmt_sgt_date(v_now),
                            'undo_until', v_now + interval '120 seconds', 'lang', k.lang);
end $$;

-- 8. Take back a row this key logged, within 2 minutes (service role only).
--    Deletes that one row and nothing else. Statuses: undone, too_late (with
--    undo_until, the deadline it missed), nothing (not this key's, unknown, or
--    already undone), gone (already deleted, e.g. in the app). An undone
--    payback comes back without its description: that text is the stored
--    expense's ("Alex Tan paid back: Dinner at …"), which a key never shows.
create or replace function public.pfmt_watch_undo(p_key_hash text, p_txn uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k        public.pfmt_watch_keys;
  b        public.pfmt_watch_bookings;
  v_type   text;
  v_amount numeric;
  v_cur    text;
  v_desc   text;
begin
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_key');
  end if;
  select * into k from public.pfmt_watch_keys w where w.key_hash = p_key_hash and w.revoked_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'bad_key');
  end if;
  select * into b from public.pfmt_watch_bookings x
   where x.txn_id = p_txn and x.key_id = k.id
   for update;
  if not found or b.undone_at is not null then
    return jsonb_build_object('ok', true, 'status', 'nothing', 'lang', k.lang);
  end if;
  if now() > b.created_at + interval '120 seconds' then
    return jsonb_build_object('ok', true, 'status', 'too_late', 'lang', k.lang,
                              'undo_until', b.created_at + interval '120 seconds');
  end if;
  delete from public.transactions t
   where t.id = b.txn_id and t.user_id = b.user_id
  returning t.type, t.amount, t.currency, t.description into v_type, v_amount, v_cur, v_desc;
  update public.pfmt_watch_bookings x set undone_at = now() where x.txn_id = b.txn_id;
  if v_type is null then
    return jsonb_build_object('ok', true, 'status', 'gone', 'lang', k.lang);
  end if;
  return jsonb_build_object('ok', true, 'status', 'undone', 'lang', k.lang,
                            'type', v_type, 'amount', v_amount, 'currency', v_cur)
         || case when v_type = 'payback' then '{}'::jsonb else jsonb_build_object('description', v_desc) end;
end $$;

-- 9. Who may call what. Supabase's default privileges give every new function
--    to anon, authenticated and service_role, so each is revoked from all of
--    them (service_role too) and given back only where it is used.
revoke all on function public.pfmt_sgt_date(timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.pfmt_watch_key_add(text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.pfmt_watch_key_revoke(uuid) from public, anon, authenticated, service_role;
revoke all on function public.pfmt_watch_begin(text) from public, anon, authenticated, service_role;
revoke all on function public.pfmt_watch_book(text, jsonb, boolean) from public, anon, authenticated, service_role;
revoke all on function public.pfmt_watch_undo(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.pfmt_watch_key_add(text, text, text, text) to authenticated;
grant execute on function public.pfmt_watch_key_revoke(uuid) to authenticated;
grant execute on function public.pfmt_watch_begin(text) to service_role;
grant execute on function public.pfmt_watch_book(text, jsonb, boolean) to service_role;
grant execute on function public.pfmt_watch_undo(text, uuid) to service_role;

-- ═══ 021 body: end ═══

-- CHECK: 03-postcheck.sql (every box as written there).
