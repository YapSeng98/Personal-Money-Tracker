# Telegram alerts — one-time setup

PFMT can message you when a budget crosses its alert threshold and when a bill is
coming due. This page covers the five steps, three of which only you can do
because they involve your Telegram account and a secret.

**Already done for you** — the `pfmt-notify` Edge Function is deployed, and the
`bills` / `notifications_sent` tables and the four `preferences` columns exist.
What's left is a bot, two secrets, your chat id, and the nightly schedule.

Total time: about ten minutes.

---

## Why Telegram and not WhatsApp

Telegram's Bot API is a single HTTPS POST, free, with no approval process — you
create a bot once and it can message you immediately.

WhatsApp's official API needs Meta business verification and pre-approved message
templates before it will send anything outside a sandbox. The unofficial route
(Twilio's WhatsApp sandbox) is free but makes you re-opt-in every 72 hours, which
is exactly the wrong property for something whose whole job is to reach you
without being asked.

If you later want WhatsApp anyway, only one function in `index.ts` changes —
`sendTelegram()`. Everything that decides *what* to say stays as it is.

---

## Step 1 — Create the bot (2 min)

1. Open Telegram and message **[@BotFather](https://t.me/BotFather)**.
2. Send `/newbot`.
3. Give it a name (shown in chats) — e.g. `PFMT`.
4. Give it a username, which must end in `bot` — e.g. `yc_pfmt_bot`.
5. BotFather replies with a token that looks like
   `1234567890:AAH...`. **That token is a password — treat it like one.**
   Anyone holding it can send messages as your bot.

Then **send your new bot any message** (just `hi`). Telegram does not let a bot
write to someone who has never written to it; skipping this is the single most
common reason the first test fails with `chat not found`.

## Step 2 — Find your chat id (1 min)

Message **[@userinfobot](https://t.me/userinfobot)** on Telegram. It replies with
your `Id` — a number like `123456789`.

This is an address, not a credential. On its own it lets nobody send you
anything; it only says where your alerts should go.

## Step 3 — Store the two secrets (3 min)

Open **[Edge Function secrets](https://supabase.com/dashboard/project/oqsqfrpblinvsizitmgl/functions/secrets)**
and add:

| Name | Value |
|---|---|
| `TELEGRAM_BOT_TOKEN` | the token from Step 1 |
| `PFMT_CRON_SECRET` | any long random string you invent — see below |

For the cron secret, generate one in a terminal:

```bash
openssl rand -hex 32
```

Keep that value; Step 5 needs it. It is what lets the nightly schedule call the
function without a signed-in user, and nothing else.

> These live only in the Edge Function's environment. The app never receives
> them, they are not in the database, and they are not in your backups.

## Step 4 — Switch alerts on in the app (1 min)

In PFMT → **Settings → Alerts on Telegram**:

1. Paste your chat id, press **Save**.
2. Turn on **Budget threshold alerts** and/or **Bill reminders**.
3. Set how many days ahead you want bill reminders (default 3).
4. Press **Send test message**.

A message should arrive within a second or two. If it doesn't, see
Troubleshooting below.

**Budget alerts work from this point on** — the app calls the function itself
each time you record an expense, so a budget crossing its threshold reaches you
straight away. Only bill reminders need Step 5, because nobody is holding the app
open on the morning a bill falls due.

## Step 5 — Schedule the daily bill check (3 min)

In the **[SQL Editor](https://supabase.com/dashboard/project/oqsqfrpblinvsizitmgl/sql)**,
replace `PASTE_YOUR_CRON_SECRET_HERE` with the value from Step 3 and run:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'pfmt-daily-bill-check',
  '0 1 * * *',                          -- 01:00 UTC = 09:00 Singapore
  $$
  select net.http_post(
    url     := 'https://oqsqfrpblinvsizitmgl.supabase.co/functions/v1/pfmt-notify',
    headers := jsonb_build_object(
      'Content-Type',       'application/json',
      'x-pfmt-cron-secret', 'PASTE_YOUR_CRON_SECRET_HERE'
    ),
    body    := '{}'::jsonb
  );
  $$
);
```

Check it registered:

```sql
select jobid, jobname, schedule, active from cron.job;
```

To change the time, re-run `cron.schedule` with the same job name — it replaces
the existing one. To stop it: `select cron.unschedule('pfmt-daily-bill-check');`

> **On storing the secret in the job:** the line above puts the cron secret in the
> `cron.job` table, readable only by the `postgres` role. That is fine for a
> personal project. If you would rather it were encrypted, put it in Supabase
> Vault (`select vault.create_secret('...', 'pfmt_cron_secret');`) and replace the
> literal with
> `(select decrypted_secret from vault.decrypted_secrets where name = 'pfmt_cron_secret')`.

---

## What actually gets sent

One message per run, with everything pending in it — not one message per item:

```
Dear CS,

PFMT - 17 Sep 2026

SGD
🟠 Food & Drink has passed S$400.00 — S$449.99 of S$450.00, S$0.01 left
🟠 Health has passed S$400.00 — S$432.00 of S$480.00, S$48.00 left

MYR
🔴 Shopping is over budget — RM524.70 of RM500.00 (RM24.70 over)
```

The greeting uses your display name, the header carries the date, and each
currency gets its own section — your main currency first — so SGD and MYR
figures are never listed together.

**Budget alerts come with every expense that hits.** Add an expense to a category
that is at or past its alert amount and a message arrives with the new total — every
time, not once a month. Only the category you spent in decides whether a message
goes out, so a Transport expense that stays under its alert sends nothing — but when
it does send, everything else already past its alert is listed underneath.

After you save an expense that hits its alert, that budget comes first, and every
other budget already past its alert is listed below it:

```
Dear CS,

PFMT - 17 Sep 2026

Just now · SGD
🔴 Food & Drink is over budget — S$462.50 of S$450.00 (S$12.50 over)

Also past their alert

SGD
🟠 Health has passed S$400.00 — S$432.00 of S$480.00, S$48.00 left

MYR
🔴 Shopping is over budget — RM524.70 of RM500.00 (RM24.70 over)
```


**Bill reminders are limited:** once as a bill approaches, once more if it actually
goes unpaid — otherwise the daily run would repeat the same bill every morning. That
limit is enforced by the `notifications_sent` table, whose primary key *is* the rule,
so two overlapping runs cannot double-send. To force a bill reminder again, delete
its row:

```sql
delete from public.notifications_sent where kind = 'bill';
```

---

## Troubleshooting

| What you see | What it means |
|---|---|
| `chat not found` | You never messaged the bot. Send it `hi` (Step 1) and retry. |
| `TELEGRAM_BOT_TOKEN is not set on this function` | Step 3 was skipped, or the secret name is misspelled. |
| `Unauthorized` / `401` | Your app session expired — sign out and back in. |
| Test works, but nothing arrives on its own | Budget alerts fire on saving an expense; bill reminders need the Step 5 schedule. Check `select * from cron.job;`. |
| Nothing at all, no error | Both toggles may be off, or nothing is actually pending. Press **Check my alerts now** in Settings — it says plainly when there's nothing to report. |

Function logs are at
**[Edge Functions → pfmt-notify → Logs](https://supabase.com/dashboard/project/oqsqfrpblinvsizitmgl/functions/pfmt-notify/logs)**.

---

## Quick add from Telegram (optional)

Message your bot and the transaction is added to your book, dated today. The
account is the one you name after the amount, or else the one you used before
for the same thing. The category is a category name you say after the amount,
or else the one you used before for the same thing, or else Other.

Telegram and the Apple Watch or iPhone Shortcut (v2.9) read a message the same
way (`supabase/functions/_shared/quick-add.js`). The bot works as described here
once `pfmt-telegram` has been deployed from this version (see "If you ever need
to redeploy the functions" below). Until then it keeps the behaviour of the
version you last deployed.

| You send | What is added |
|---|---|
| `lunch 12.50` | An expense of S$12.50 |
| `5.80` | An expense of S$5.80 named Expense, in Other, as before. Add a word next time (`coffee 5.80`) so it gets a name and a category |
| `grab 18.40 maybank` | An expense from Maybank, in Maybank's currency (an account named after the amount) |
| `grab 12.40 transport` | An expense of S$12.40 in Transport. A word after the amount that is one of your category names sets the category. Your category names are the app's list plus any you used in the last 180 days. Say the whole name (`food & drink`), or its first word when only one category starts with it (`food`). If the word matches one of your account names, even in part, it picks the account instead |
| `咖啡五块八` or `咖啡5.8元` | An expense of S$5.80. Amounts said in 中文 are read: 五块八 5.80, 三块五毛五 3.55, 十块零五 10.05, 八毛五 0.85, 一百二块 120, 五块钱咖啡 5. 新币 or 新元 mean S$, 马币 or 令吉 RM, 美元 or 美金 US$, 澳元 or 澳币 A$. Words that are no amount stay words: `一块蛋糕 5` is S$5, and 三点一刻 is a time. A 中文 amount next to another number (`咖啡五块八 5`) makes the bot ask which one, and nothing is added |
| `RM25 nasi lemak` or `lunch 25 usd` | An expense in that currency, from an account in that currency. With no account in it, nothing is added and the bot says so |
| `ramen 1000 yen` or `拉面1000日元` | Nothing. PFMT keeps only S$, RM, US$, A$ and USDT, so the bot replies "No JPY account. Nothing was added." A 中文 currency word (日元, 人民币, 港币, 欧元, 英镑, 泰铢, 台币, 韩元) is refused anywhere in the message, and so are € and £. An English code (yen, JPY, RMB, HKD, EUR, GBP, THB, TWD, KRW) is refused only when it touches the amount: right after it (`1000 yen`, `1000jpy`), joined before it (`JPY1000`), right before it at the start (`yen 1000 ramen`), or in capitals right before it (`ramen JPY 1000`). Everyday words log as before: `CNY dinner 120` (Chinese New Year) and `lunch with yen 12` are S$ expenses |
| `salary 4000`, `bonus 2000 dbs` or `dbs dividend 120` | Income. Salary, bonus, wages, allowance, commission and interest mean income when they are the whole description; dividend and payroll mean income anywhere, unless a cost word such as tax, fee or software is there too. `maid salary 750`, `pay rent 1500`, `card interest 25` and `dividend tax 30` stay expenses |
| `+4000` or `income 4000 salary` | Income of S$4,000.00. A `+` or `income` at the start always means money in |
| `got 46 from alex` | A payback, if Alex owes you at least about that much (the amount is at most 1.25 times what Alex owes). It is booked in the currency Alex owes and comes off what Alex owes in Owed to you. Otherwise it is income |
| `got 3500 salary from company` | Income. After got or received, words such as salary, pay, bonus, wages, dividend or interest always mean income |
| `got 120 reimbursement` | A claim paid back, in Claims. It lowers no spending |
| `taxi claim 18.40` | An expense of S$18.40 in Claims, to claim back later. The word claim must come first or last, or after to or for (`taxi 18.40 to claim`). In the middle, as in `insurance claim excess 500`, it is just part of the description |
| `kentrade 5000` or `top up kentrade 5000` | Nothing. Money into your own investment account is a transfer, not spending, so the bot asks you to add it in PFMT as a Transfer. If it was a fee, send the retype it suggests, such as `kentrade fee 5000` |
| `got 500 from kentrade` | Nothing. Money out of your own investment account is a transfer, not income. If it was a dividend, send the retype it suggests, such as `dividend 500 kentrade` |

The bot replies with what it added and where it went, for example:

```
✅ Logged from bob +S$46.00
Income · Other · DBS Checking · today
Nobody owes you this, so it's income. If Bob was paying you back, change it to a payback in the app.
Send undo to remove it.
```

If someone owes you in more than one currency and the message names none, your
main currency is used when the amount fits what is owed in it. The bot asks
instead, and adds nothing, when the amount fits only another currency, or when
it matches what is owed in another currency but not in yours (Alex owes S$46
and RM30: `got 30 from alex` asks). The question looks like this:

```
Alex owes you S$10.00 and RM100.00, so nothing was added. Send it again with S$ or RM before the amount.
```

If it fits neither, it is income. Open claims in two currencies work the same
way, except that a reimbursement is never income: the bot asks instead.

Send `undo` to remove the last one added from Telegram, or `help` for the
examples. Commas, a final full stop and full-width digits are fine:
`Coffee, $5.80.` and `咖啡：５.８` both read as coffee 5.80. With two numbers,
the one with decimals or a currency mark is the amount (`2 coffees 9.80` is
S$9.80). When neither stands out, as in `lunch 12 15`, the bot asks which one
instead of guessing. A word such as salary or interest
means income only on its own; with other words it is spending. To be sure money
is counted as in, start with `+` or `income`. A typed `-` always means money
out: `-4000 salary` is an expense.

Quick add uses the same bot and chat id as the alerts. It needs the
`TELEGRAM_BOT_TOKEN` secret, plus one more: `PFMT_OWNER_IDS`, your own user id,
so that only you can turn quick add on. (The check on each message is derived
from the project's service key. If that key is ever rotated, press **Turn on
quick add** again.)

1. Find your user id: **Authentication → Users** in the Supabase dashboard, and
   copy your user's UID.
2. Store it as a function secret, the same way as Step 3:
   ```bash
   supabase secrets set PFMT_OWNER_IDS=<your user UID>
   ```
   or **Edge Functions → Secrets → Add new secret**.
3. Deploy the function (once):
   ```bash
   supabase functions deploy pfmt-telegram --no-verify-jwt
   ```
   Use the CLI: it also bundles `supabase/functions/_shared/`, which
   pfmt-telegram needs.
4. In PFMT → **Settings → Alerts → Quick add from Telegram**, press **Turn on
   quick add**. That registers the function as your bot's webhook. Without
   `PFMT_OWNER_IDS`, or from any other account, the button is refused.

Only a chat whose id is saved in exactly one PFMT account can add anything, and
Telegram's own secret header is checked on every message.

## If you ever need to redeploy the functions

There are two functions, and both use the same money rules:

- `supabase/functions/pfmt-notify/index.ts`: alerts. The request handling, the
  Telegram call, the de-duplication.
- `supabase/functions/pfmt-telegram/` (`index.ts`, `parse.js`): quick add.
- `supabase/functions/_shared/shared-money-rules.js`: **generated**. The money
  maths, copied verbatim out of `index.html` by `node tools/sync-shared-rules.js`.

Never edit `shared-money-rules.js` by hand. Edit the block in `index.html`, run
the sync tool, then run `node test/run-all.js`. One of the tests compares the two
copies character for character and fails if they have drifted.

**After any change to the money rules, redeploy both functions**, from the same
version, with the Supabase CLI (it bundles `_shared/` into each):

```bash
supabase functions deploy pfmt-notify --no-verify-jwt
supabase functions deploy pfmt-telegram --no-verify-jwt
```

`--no-verify-jwt` is required: the nightly cron call carries no user token, it
authenticates with `x-pfmt-cron-secret` instead. The function still verifies the
user's JWT by hand on the path the app uses — see the `Deno.serve` block at the
bottom of `index.ts`. In the dashboard this is the **Verify JWT with legacy
secret** toggle, which must stay **off**.
