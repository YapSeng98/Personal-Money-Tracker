# PFMT — User Guide

**PFMT**, a personal money tracker · Track spending, budgets, bills, savings goals and accounts — synced to your own Supabase account, working offline, in your browser.

---

## Table of Contents

1. [Getting Started](#1-getting-started)
2. [Interface Overview](#2-interface-overview)
3. [Dashboard](#3-dashboard)
4. [Transactions](#4-transactions)
5. [Budgets](#5-budgets)
6. [Monthly Bills](#6-monthly-bills)
7. [Alerts on Telegram](#7-alerts-on-telegram)
8. [Savings Goals](#8-savings-goals)
9. [Analytics](#9-analytics)
10. [Accounts](#10-accounts)
11. [Multi-Currency](#11-multi-currency)
12. [AI Insights](#12-ai-insights)
13. [Settings & Profile](#13-settings--profile)
14. [Data, Sync & Export](#14-data-sync--export)
15. [Troubleshooting](#15-troubleshooting)

---

## 1. Getting Started

### Opening the app

Open the app URL in any modern browser (Chrome, Safari, Edge, Firefox) on desktop or mobile. No installation needed.

### Creating an account

1. On the login screen, tap **Create one**
2. Fill in your display name, **email** and a **password** (at least 8 characters), twice
3. Tap **Create Account**
4. The app shows **Check your inbox**. Open the email and tap its link: PFMT opens, ready to sign in.
   Nothing came? Check spam, then tap **Send again**.

If you try to sign in before confirming, the app says "Confirm your email first"
and offers **Send again**.

> Until PFMT sends its emails through Gmail (the owner's step, SIGNUP_SETUP.md),
> Supabase's built-in sender allows only a few emails an hour for everyone. If a
> confirmation or reset email doesn't arrive, wait a while rather than asking
> again and again.

### Logging in

1. Enter your **email** and **password**
2. Press **Enter** or tap **Sign In**

**Forgot your password?** Tap **Forgot password?** under Sign In, enter your
email and tap **Send link**. The app always gives the same answer, whether or not
that email has an account. The emailed link opens **Set a new password** (8
characters or more); saving it signs you in and signs your other devices out. An
old or used link says so, with a way to ask again. A password you already have
keeps working even if it is shorter than 8 characters.

Your session is remembered, so your next visit **skips the login screen**. The
session lives in this browser only — signing in on your phone is a separate sign-in,
and both then see the same data. Sign out on any device you don't control.

### App Lock (PIN)

For a layer of privacy on top of auto-connect — a PIN prompt on every reopen, so a glance at an unlocked phone doesn't show your login already sitting there:

1. **Settings → Security → App Lock** → enter a 4–6 digit PIN twice → **Enable App Lock**
2. From then on, **signing in always ends at the PIN screen**:

   `username + password  →  🔒 PIN  →  Dashboard`

   With App Lock on, **reopening or refreshing the app always asks for your password again** — the "auto-connect on your next visit" shortcut is deliberately switched off, because a saved session that opens straight into your finances would defeat the lock.

   The 1-minute idle re-lock is different: your session stays signed in, so **coming back after stepping away only costs the PIN**, not the password.

   | | What you enter |
   |---|---|
   | Reopen / refresh the app | Password **+** PIN |
   | Back after the 1-min idle lock | PIN only |
   | 🔒 Lock Now | PIN only |
   - It also **re-locks after 1 minute of inactivity**, so walking away from an open tab doesn't leave your finances on screen. Any click, tap, keypress, or scroll resets the timer
   - **🔒 Lock Now** in Settings locks it immediately if you'd rather not wait
3. **Forgot it?** Tap **Forgot PIN?** on the lock screen and sign in with your account password (**Verify & Reset PIN**). That clears the PIN so you can set a new one. Forgotten the password too? Reset it first with **Forgot password?**

The PIN is stored only on this device (like the balance mask) — it never reaches Supabase, and doesn't sync to your other devices. Each device you use it on needs its own PIN set separately. On a shared device the PIN belongs to the person who set it: someone else signing in isn't asked for it.

### Looks: AI, Ledger, Pro and Command Center

**Settings → Appearance**, or the button in the top bar to step through them. Only the look changes; every look shows the same figures, charts and panels.

- **AI** is the default. **Auto** follows your device: **Nebula** (dark, with drifting colour light behind glass panels) when it's dark, **Aurora** (light, with soft pastel light) when it's light. You can also pin either one.
- **Ledger** is the calm, plain look, in light or dark.
- **Pro** (dark or light) is the densest, with more on screen at once.
- **Command Center** is the operations-room dark look.

Every look's dashboard has **PFMT Intelligence** (a few plain-language notes on the month: what you've spent so far, plus a comparison with your usual by this day only when day-to-day spending is at least 20% and S$50 off it; the category running highest; budgets that are over; and what's due in the next 14 days) and the five overview panels: net worth over time, budget pace, six months of cash flow, categories above or below usual, and the next 14 days. "Your usual" is the average of the 3 months before, each counted to the same day; in a month still in progress, bills, repeats and one-off big payments are left out of both sides, so rent paid on the 1st never reads as a jump. Budget pace spreads only the room left in your budgets after bills and repeats, and lists each fixed budget as **Paid**, **Scheduled** or **Not paid yet**. A bar along the bottom of a computer screen shows whether everything is saved and when you last backed up.

The choice is saved per device, so your phone can run Ledger while your laptop runs Pro.

### Search and keyboard shortcuts

Press **Ctrl K** (**⌘ K** on a Mac), or the search button in the top bar, to find any transaction by words or amount (`grab`, `27.90`, `>100`) or to jump to a page or action. **Enter** opens what's chosen; **Shift Enter** shows every matching transaction.

When you're not typing in a field: **E**, **I**, **T** add an expense, income or transfer · **/** searches transactions · **[** and **]** change month · **H** hides balances · **G** then a letter goes to a page (D dashboard, T transactions, N notes, B budgets, L bills, G goals, A analytics, C accounts, S settings) · **?** shows the list.

### Working offline

If Supabase is unreachable, the app still works: everything is saved to your browser's local storage first and pushed when the connection returns. A write that fails raises a warning rather than losing your edit.

---

## 2. Interface Overview

### Desktop (wide screens)

- **Left sidebar** — navigate between Dashboard, Transactions, Budgets, Bills, Goals, Analytics, Accounts, and Settings. The **Bills** item carries a badge counting what you still owe this month, in red once anything is late
- **Top bar** — page title plus quick actions:
  - **⬇ CSV** — export transactions to a CSV file
  - **✨ AI Insights** — open the AI analysis panel
  - **+ Add Transaction** — the fastest way to record spending
- **Month bar** (Dashboard, Transactions, Budgets, Bills) — step between months with **‹ ›**, or tap **Today** to jump back to the current month

### Mobile (phones & tablets)

- **Bottom navigation bar** — the four most-used pages, plus a center **+** button:

  | Tab | Page |
  |---|---|
  | 🏠 Home | Dashboard |
  | 💳 Txns | Transactions |
  | **+** (center) | Opens Add Transaction |
  | 🎯 Goals | Savings Goals |
  | 📈 Stats | Analytics |

- **☰ hamburger** (top-left) — opens the full sidebar drawer for Budgets, Accounts, and Settings

---

## 3. Dashboard

Your monthly money at a glance:

- **This month counts up to today.** In the month in progress, Net, Income and Expenses count only entries dated today or earlier, marked **so far**. Anything you've entered for a later date this month (a bill booked ahead, a repeat still to run) shows on its own line under the figure, for example *+S$120.00 later this month*. Past months count the whole month; a future month calls its entries *scheduled*
- **Net this month** (the big figure) — how much your money went up or down this month so far: income, minus spending, plus refunds, exchanges, market moves and balance corrections, so it matches the change in your accounts' balances (one exception: an Asset you already owned, added with no Funded From, raises the account but not Net). It is often below zero before payday; that is the month so far, not debt. With multiple currencies each one gets its **own labelled card** (`SGD`, `MYR`) carrying its own net, income and spending — never mixed together, and never lined up in a way you'd have to match by currency symbol
  - A **cross-currency transfer** is neither earning nor spending, but it *is* real movement: send `S$1,000` and receive `RM3,173.30` and the SGD card notes `🔄 −S$1,000.00 exchanged out` while the MYR card notes `🔄 +RM3,173.30 exchanged in`. Each currency's net includes its own side, so the figure agrees with your accounts
  - Income and spending stay clean — the exchange is never counted as either, so Kept isn't distorted by moving money between your own accounts
  - A same-currency transfer, and the funding side of an asset purchase, move nothing in or out of that currency, so they don't appear at all
- **KPI cards** — transaction count, Everyday per day, Kept, and budgets over limit
  - **Transactions** — how many rows this month are dated up to today (the same number Monthly Review gives; a row added today but dated later isn't counted yet). Rows dated later this month are named under it, for example *so far · +1 later*; a future month reads 0 with *+3 scheduled*
  - **Everyday per day** (was *Avg Daily Spend*) — your day-to-day spending so far, divided by the days so far. Bills and repeats are left out (a row counts as a bill when it ticks one off on the Bills page), and the line under it says how much was taken out, for example *Spent so far less S$1,830.00 of bills and repeats*
  - **Kept** (was *Savings Rate*) — the share of income received that you didn't spend. In the month in progress the big figure is this month so far, once some income has arrived; the line under it gives your last full month and the last 3 months together, for example *Nov: kept 18.4% (S$920.00) · last 3 months 15.2% of income received*. Before any income arrives this month, the big figure is last month's. A past month shows its own figure. If spending is more than twice the income, it reads **N/A** with *spent 3× income* instead of a meaningless percentage
- **Recent Transactions** — the latest entries up to today (a row dated later this month isn't listed yet); tap **View all →** for the full list
- **Spending by Category** — bar chart of where the money went so far, grouped per currency

Use the month bar to review any past month.

---

## 4. Transactions

### Adding a transaction

1. Tap **+ Add Transaction** (top bar) or the **+** FAB (mobile bottom bar)
2. Choose the type: **Expense**, **Income**, **Transfer**, or **Asset**
3. Enter the **amount** and pick the **currency** (SGD / USD / AUD / MYR)
4. Enter a **description** (required), pick a **category**, an **account** (optional), and the **date**
   - Picking an account sets the currency to that account's. Saving a row whose currency differs from its account is refused — such a row would sit in the list without changing any balance.
5. Add **notes** if you like, then tap **Save**

**What the form works out for you**

- **Sums.** Type a sum in the amount box and its answer shows beside it: `12.50+8`, `90/3` for your share of three, `(20+35)*2`. On a phone, use the **+ − × ÷ %** keys under the box. A percentage is of the total so far, so `50+10%+9%` is a S$50 bill with 10% service and 9% GST: S$59.95. Press Enter or move on and the sum becomes its answer; Save works straight from the sum too
- **After this.** Above More options, the account's balance now and after saving, and what will be left of that category's budget. If you keep balances hidden (the eye button on Accounts), only the budget line shows
- **Exchange rate**, on a transfer between currencies. See [Transfer](#transfer) below

### The four types

| Type | What it does to the account | Counted as income/spending? |
|---|---|---|
| **Expense** | Decreases it | Yes — spending, and uses up a budget |
| **Income** | Increases it | Yes — earnings |
| **Asset** | Increases it | **No** — value you hold, not money you earned |
| **Transfer** | Moves it between two accounts | **No** — your own money changing pockets |

### Asset

Use **Asset** to record value going into a holding — a brokerage top-up, gold, property, a vehicle. It raises the account's balance and feeds any goal linked to that account, but is deliberately kept out of your income figure and Kept, because it isn't earnings.

Categories: Investment 📈, Property 🏘️, Gold 🥇, Vehicle 🚗, Other 💰.

**Where did the money come from?** Pick a **Funded From** account and the amount is deducted there and added to the holding — the money moves rather than appearing from nowhere. Your net worth is unchanged by the purchase itself, which is correct: you swapped cash for an asset.

Leave **Funded From** blank only when you're recording something you *already owned* (an existing holding you're adding to the app for the first time). In that case the holding goes up with nothing deducted anywhere.

Only same-currency accounts are offered as a funding source, and the holding can't fund itself. Deleting a funded asset removes both sides and restores both balances.

### Transfer

Pick a **From Account** and a **To Account**. The money leaves one and arrives in the other, and the list shows it as a single `🔄 DBS Saving → KenTrade` row.

The **currency follows the From Account** — pick UOB (SGD) and you're sending SGD; pick Maybank (MYR) and you're sending MYR. It's locked to the account on purpose, because a transaction whose currency doesn't match its account moves no money at all.

**Different currencies?** If the destination uses another currency, a second field appears: **Amount Received**. Enter what actually landed — e.g. send `S$100`, receive `RM340`. Both figures are yours, so they stay true to your bank statement.

Under it, the app shows **the rate you got** and how it compares with the market rate, for example *You got 1 SGD = 3.1827 MYR. RM4.70 more than the market rate*. Don't know the amount yet? Tap **Use the market rate** to fill in an estimate, then change it to the real figure when it arrives. If the two amounts are far off the market rate, it asks you to check them: usually a slipped decimal point, or the boxes swapped. The market rate is the European Central Bank's, or one you set under Accounts → Rates, and is only used for transfers within a week of today.

To send the other way, just swap the accounts: put Maybank in **From** and DBS in **To**, and the labels flip to *Amount Sent (MYR)* / *Amount Received (SGD)*.

Transfers don't count as income or spending, and don't consume a budget.

The **category is set to Transfer automatically** — there's nothing to pick. Older transfers made before this existed kept whatever category was chosen at the time (usually *Other*), which made them look like ordinary spending in the category breakdown. **Settings → Data → Retag Transfers** fixes those in one go; it also runs by itself the next time your data syncs. Asset purchases keep their real category, since *Investment* or *Gold* is meaningful there.

### Payback — money someone returns to you

You pay for the group on Friday; two of them settle up on Monday. That money is **not income** — it's part of your own spending coming back.

Pick the **Payback** type, enter the amount, and choose the category it relates to (Sport, for the badminton court). Then:

- Your account goes **up** — the money really did arrive
- **Income is untouched** — counting it would inflate both your earnings and Kept
- That category's spending goes **down** — pay S$20 and get S$8.40 back and Sport reads S$11.60, which is what the evening actually cost you
- A category repaid in full drops out of the breakdown entirely rather than sitting at zero

Paybacks have their own row style (↩️ with a PAYBACK badge) and their own filter, so they're never mistaken for income at a glance.

One thing to know: a payback counts in the month it **arrives**. Pay in one month and get repaid in the next, and the first month shows the full cost while the next shows the credit. Within one month — the usual case — it nets out exactly.

Transactions are listed in one run, newest first, whatever the currency — an MYR row on the 17th sits between the SGD rows of the 17th rather than in a separate block further down. Each row states its own currency, and a day's total shows one figure per currency, never added together. Use the currency filter to see just one.

Budgets with more than one currency get **tabs** instead of stacked sections, so the second currency is one tap away rather than a screen of scrolling.

### Seeing what makes up a budget

Click any budget card (or focus it and press Enter) to open the transaction list filtered to that category — the real list, with its usual edit and delete, so the rows always agree with the figure on the card. Budgets track spending, so income and transfers are left out. A category-and-currency pair drills in exactly: an MYR *Food & Drink* budget shows only the MYR rows, never the SGD ones.

If nothing has been spent yet, you get an empty list rather than the whole month.

### Editing & deleting

Each row has **✏️ edit** and **🗑️ delete** buttons. Deleting asks for confirmation first.

Transfers can be edited like anything else — including swapping the direction if you picked From and To the wrong way round. Deleting one removes **both** sides together, so an account is never left with a half-transfer.

### Finding transactions

- **Search box** — filters by description as you type
- **Type filter** — Expenses, Income, Assets, or Transfers
- **Period** — *This Month* (the default, following the month bar) or *All Time*. Pick All Time to see every transaction you've ever recorded in one list; the month bar dims, since it no longer applies
- **Currency filter** — only appears when you actually hold more than one currency
- **Category filter** — show one category
- **Month bar** — step to any month
- **Clear** — reset all filters at once

Each date header shows that **day's net total** on the right — green when you took in more than you spent, red when you spent more. Transfers are left out, since moving your own money between accounts is neither a gain nor a loss.

When you use more than one currency, the list groups under **SGD / MYR / …** section headers, with a small currency badge on every row. Account dropdowns are grouped the same way, so you're picking from a labelled SGD or MYR block rather than one long mixed list. Single-currency users see no grouping at all. Day totals stay inside their own currency section, so amounts in different currencies are never added together.

### Calendar

Switch **List | Calendar** at the top of Transactions to see the month as a calendar: each day shows what you spent, and a darker day is more than your usual day this month. Tap a day to see its spending; edit, delete, or use **+ Add for this day**, as on the list. On a phone, swipe for another month. With two currencies, pick one at a time; they are never added together.

The figure at the top matches Home. In the month in progress it reads **Spent so far** and counts up to today, with what's booked for later on its own line (*+S$120.00 later this month*). Days after today that already have entries are drawn dashed and read as *scheduled*. When paybacks lowered the month, a line shows how: *Days add up to S$2,072.50 · paybacks took off S$57.50*, and when later entries are included it starts with *Whole month:* and ends *= S$2,015.00*.

---

## 5. Budgets

Set a monthly spending limit per category — the app tracks progress automatically from your expense transactions.

### Creating a budget

1. Go to **Budgets** → **+ Add Budget**
2. Pick a **category**, set the **monthly limit**, choose the **currency**, and, if you like, an **alert amount** (an amount of money, not a percentage). Left blank, the alert is automatic: 80% of this month's limit, roll over included, and the box shows the figure
3. Tap **Save**

You can hold the **same category in different currencies** (e.g. Food & Drink at S$500 *and* RM400) — each budget only counts transactions in **its own currency**. Creating a second budget for the same category + currency is blocked.

### Reading the budget card

- Progress bar: **green** (healthy) → **amber** with a *NEAR* badge (past your alert threshold) → **red** with an *OVER* badge (limit exceeded)
- Shows spent vs. limit and how much is left, in the budget's currency
- Budgets count the **whole month**, including entries dated later this month, because money already booked uses up the room. The overview says so, and how much of it is booked ahead: *whole month, incl. S$120.00 scheduled*

Budgets follow the month bar — check last month's performance any time.

### Plan from Salary

At the top of Budgets, tap **💼 Plan from Salary** to set your whole month's budgets by percentage instead of one category at a time:

1. Pick a **currency** — salary auto-fills from that currency's income this month (edit it if it's not your actual take-home pay)
2. Type a **%** next to each category — the donut and dollar amount update live as you type
3. If you already have budgets in that currency, they're pre-filled as their current % of salary, so opening it the first time shows where your money already goes, not a blank form
   - Percentages only pre-fill when your existing budgets actually fit the salary shown. Open the planner early in the month and the auto-filled salary is only the income received *so far* — measuring a full month's budgets against that would produce nonsense figures, so it starts blank and tells you why. Set the salary to your real monthly take-home and enter the percentages yourself
4. **Apply to Budgets** writes the amounts in — updating any category you already had a budget for, creating one for any you didn't

Percentages don't need to add up to 100 — anything left over is shown as unallocated, and going over 100% is allowed (flagged in red) in case that's genuinely what you mean to do. Currency is never mixed: switching to MYR shows MYR income and MYR budgets only, completely separate from SGD.

---

## 6. Monthly Bills

The things you pay every month — rent, phone, insurance, subscriptions — kept as
a checklist that **ticks itself off from your transactions**.

You add each bill once. From then on the app looks through your real spending for
a payment that matches, and marks the bill paid when it finds one. Nothing is
stored as paid, not even by **Mark paid**, which only fills in a real payment for
you: the tick is worked out again every time the page opens, so it can never
disagree with your ledger. Page back to an earlier month and you see what that
month really did.

### Adding a bill

**Bills → + Add Bill**

| Field | What to put |
|---|---|
| Bill name | What you call it — "Singtel mobile", "Rent" |
| Typical amount | What it usually is. For a fixed bill this is what gets matched |
| Due day of month | 1–31. A bill due on the 31st falls on the 30th in September, and the 28th in February — the app handles that |
| Category | Must be the category you actually file the payment under |
| Currency | Must match the account it's paid from |
| Paid from | Optional. Leave as **Any account** unless you always pay it from one place |
| Amount changes each month | Tick for utilities, phone bills — anything never the same twice |
| Active | Untick to pause a bill without deleting its history |

### How a bill gets ticked off

A transaction counts as paying a bill when it is an expense, in the month shown,
in the same currency, the same category, from the same account if you named one,
**and** the amount is within about 2% of the bill.

Tick **amount changes each month** and the amount stops mattering — the bill then
matches on category and account alone, and shows you the real figure that was
paid rather than your estimate.

**One payment can only ever tick off one bill, and it goes to the bill it names
first.** When more than one bill could take the same payment, the app pairs them
in three steps:

1. a bill whose name is exactly the payment's description;
2. a bill whose name contains the description, or the other way round
   ("Dec electricity" for Electricity);
3. any bill the payment fits.

Capitals and extra spaces don't count. Within each step, a bill with fewer
possible payments picks first, and a fixed bill before one whose amount changes.
Each bill takes the payment closest to its own amount.

*Example:* Phone plan (S$40) and Electricity (amount changes each month) are both
in the Bills category, paid from DBS. A S$40 payment called "Phone plan" ticks
Phone plan, and Electricity stays unpaid until its own payment comes in.

Telegram bill reminders use this order only after the next Telegram update.

### Reading the page

| Chip | Meaning |
|---|---|
| **PAID** | Found a matching payment. The line underneath names it, so you can check |
| **DUE** | Not paid yet, due date still to come |
| **OVERDUE** | Not paid, due date has passed. Last month's unpaid bill stays OVERDUE for the first 7 days of the new month |
| **MISSED** | A month that has already ended and never got paid (last month's turns MISSED on the 8th) |
| **Not set up yet** | A month before you added the bill. It never counts as outstanding |
| **PAUSED** | Switched off — ignored entirely |

The right-hand panel totals what you've paid and what's still outstanding, per
currency. The **Bills** badge in the sidebar counts what's still unpaid *this*
month, whichever month you're looking at, and turns red once anything is late.

### Mark paid

**Mark paid** on an unpaid bill opens the normal Add Transaction form with the
name, amount, category and account already filled in (for a bill whose amount
changes, Amount is left for you to type). It is dated to the due day if that day
has come, so a late payment still counts in the bill's own month, and otherwise
today. Save it and the bill ticks itself off — because the payment is now a real
transaction like any other, counting towards your budgets and your month's
spending exactly as it should. Nothing is added until you press Save.

On Home, **Pay** beside a bill in **Next 14 days** does the same.

For now, Mark paid shows only on bills for this month or an earlier month, and
Pay only on bills due this month (late ones included). A bill due next month has
neither yet, because today's date would put its payment in this month. Pay it
when its month comes, or add the transaction yourself.

**A bill missed at month end.** For the first 7 days of the new month, a bill
still unpaid from last month shows as late in **Next 14 days**, named with its
month (*Electricity · December*), and is not counted in this month's bills. It
has no **Pay** button yet: page Bills back to last month and use **Mark paid**,
which dates the payment to the bill's own due day.

Already added the payment yourself? If it matches the bill (for a bill whose
amount changes, give it the bill's name), the late item clears on its own, so
don't also use Mark paid, or it counts twice. Until the next update, that payment may
also make this month's bill read paid, so check it near its due day.

> **If the wrong transaction ticks a bill:** it is usually one marked "amount
> changes each month". That bill matches on category and account alone, so it
> can take a payment that names no bill, or a second copy of one. For example,
> log the S$40 "Phone plan" payment twice and the second copy ticks Electricity:
> delete the extra copy. The row always names what it matched, so you can see
> it. Giving the payment the bill's name, or tying one of the two bills to a
> specific account, keeps them apart.

---

## 7. Alerts on Telegram

PFMT can message you when a budget crosses its alert threshold and when a bill is
coming due — so you hear about it without opening the app.

**Link your chat once, in a minute:** **Settings → Alerts → Link Telegram**. The
app shows a one-time code (it works once, for 10 minutes). Tap **Open the bot**,
then **Start**, and the bot replies "Linked to PFMT." Settings then shows
**Linked**, with **Unlink**. Each Telegram chat belongs to one PFMT account.
Details and the server side: [TELEGRAM_SETUP.md](TELEGRAM_SETUP.md).

> **As of 9 Dec 2026** the server half of Link Telegram isn't live yet. Until it
> is, Settings shows **Not linked**, Link Telegram can't get a code, and no
> alerts are sent. Quick add from a chat set up before keeps working.

**Settings → Alerts → Alerts on Telegram** controls it:

| Setting | What it does |
|---|---|
| Telegram | **Not linked** or **Linked**, with **Link Telegram** or **Unlink** |
| Budget threshold alerts | Tells you when a category crosses its alert %, and again if it goes over |
| Bill reminders | Reminders for bills coming due or already late (each morning once the morning run is on; see below) |
| Remind me this many days ahead | How much warning you want on a bill. Default 3 |
| Send test message | Proves the whole path works |
| Check my alerts now | Sends whatever is actually pending, right now |

### What you'll get

One message with everything in it, not one per item:

```
Dear Sam,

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

**Budget alerts come with every expense that hits.** Once a category has reached
its alert amount, each new expense you add to it sends a message with the updated
total — so you always see where you actually stand. Only the category you spent in
decides whether a message goes out: a Transport expense that stays under its alert
sends nothing. When one does go out, every other budget already past its alert is
listed underneath, so you see the whole picture in one message.

After you save an expense that hits its alert, that budget comes first, and every
other budget already past its alert is listed below it:

```
Dear Sam,

PFMT - 17 Sep 2026

Just now · SGD
🔴 Food & Drink is over budget — S$462.50 of S$450.00 (S$12.50 over)

Also past their alert

SGD
🟠 Health has passed S$400.00 — S$432.00 of S$480.00, S$48.00 left

MYR
🔴 Shopping is over budget — RM524.70 of RM500.00 (RM24.70 over)
```


**Bill reminders are limited** to once as a bill approaches and once more if it
goes unpaid, so a check doesn't repeat the same bill every morning.

Budget alerts arrive as soon as you record the expense that crossed the line.
Bill reminders are coming: they will arrive each morning at 9am Singapore time
once the morning run is switched on. Until then, tap **Check my alerts now** to
get them.

After the next Telegram update, two more changes: a bill left unpaid at month
end gets one late reminder in the first 7 days of the next month, and a budget
line says how much of its total is booked for later this month, for example
*(S$120.00 of it scheduled)*.

The figures in an alert are the same ones on the budget card, rollover included —
an alert can never tell you something the app itself disagrees with.

### Quick add from Apple Watch or iPhone

Say what you spent on your wrist and PFMT logs it, the same way as a Telegram message. It works through an Apple Shortcut you build once on your iPhone; it then runs on the watch too.

**Set up (once, about 15 minutes):**
1. In PFMT, open **Settings → Apple Watch & Shortcuts → Add a device key**. Pick **Apple Watch** (or **iPhone**), keep or change the name, pick the reply language, and tap **Make key**.
2. The key shows **once**. Tap **Copy key** and paste it into the shortcut right away. Lost it? Revoke that device and add a new key.
3. On your iPhone, build the **PFMT** shortcut: the steps are under **How to set up → Build the shortcut, step by step** on the same Settings tab, with the address to paste (**Copy address**).
4. In the shortcut's details, turn on **Show on Apple Watch**. Then on the watch face: **Edit → Complications → Shortcuts → PFMT**. On an iPhone you can also use the Action button or Back Tap.

**Using it:** tap the complication (or say "Hey Siri, PFMT"), then say or type what and how much: `coffee 5.80`, `RM25 nasi lemak`, `salary 3000`, `got 46 from alex`, `taxi claim 18.40`. Chinese amounts work too: `咖啡五块八` (5.80), `午餐十二块五` (12.50), `面包三块五毛五分` (3.55), `糖五块零八` (5.08), `停车八毛` (0.80), `房租一千二百块` (1,200), `咖啡5.8元`. PFMT keeps S$, RM, US$, A$ and USDT only, so an amount in another currency (`拉面1000日元`, `ramen 1000 yen`, `港币200`) is not logged.

The watch shows **Logged S$5.80 / Coffee / Food & Drink** with **Done** and **Undo (until 10:11)**: you can take it back for 2 minutes. If something is unclear, nothing is logged and the card says why, for example **No amount in "coffee". Try: coffee 5.80**.

PFMT asks first in two cases: the same thing again within 60 seconds (**Log again?**), and an amount far above your usual for that item (**Log S$580.00?**, in case "five eighty" was heard as 580). It never shows your usual amount, a balance or any other row. Someone holding your unlocked watch or phone still could, by trying many amounts, guess your usual spend on an item, or whether a person owes you and roughly how much; each try counts toward the key's limits and shows under **last used** in Settings.

The row appears in PFMT the next time it syncs, noted **"Added from Apple Watch"** (the key's name), with a small watch mark (a phone mark for an iPhone key). It is an ordinary row and counts like any other.

**Words after the amount:** an account name picks the account (`grab 18.40 maybank`); a category name picks the category (`grab 12.40 transport`). A bare amount (`5.80`) logs as Expense · Other; fix the category later in PFMT.

**If you see Apple's alert** (for example "The Internet connection appears to be offline"), check PFMT or try again: PFMT asks before logging the same thing twice.

**Lost your watch or phone?** In PFMT on any signed-in device: **Settings → Apple Watch & Shortcuts → Revoke** (停用) that device. Its shortcut stops at once; rows it logged stay. The shortcut is copied by iCloud to every device signed in to your Apple Account with Shortcuts' iCloud Sync on, so if your iPhone, iPad or Mac is lost, revoke every key, not only one. To keep the key off an iPad or Mac, turn off iCloud Sync for Shortcuts on that device. **Never share the shortcut:** it holds your key.

These changes also apply to Telegram quick add: Chinese amounts, a stray comma or full stop, and a category word after the amount now log as described above.

---

## 8. Savings Goals

### Creating a goal

1. Go to **Goals** → **+ New Goal**
2. Give it a **name** and **icon**, set the **target amount** and **currency**
3. Optionally set the **amount saved so far**, a **monthly contribution**, a **target date**, and **remarks**

### Tracking progress

- Each card shows a progress bar, percent complete, amount to go, and (if you set a monthly contribution or date) an estimated **months left**
- **Pace**, under the bar: with a target date, what the goal needs each month to get there on time (for example *S$583.20/mo needed by December 2027*). If you also set a monthly contribution, a chip says **On track** or **Behind**, with how much short each month. With a monthly contribution but no date, it says when you'll reach the target at that rate
- **Quick contribution buttons** in the edit modal add money in one tap
- When savings reach the target, the goal shows a green **Achieved** badge 🎉

Goals in different currencies appear under their own currency section headers.

### Linking a goal to an account

Instead of typing your saved amount by hand, you can link a goal to one of your **Accounts**:

1. Open the goal (or start a new one) and pick an account from **Linked Account**
2. Only accounts in the goal's own currency are offered
3. Once linked, the goal's **saved amount** follows that account's balance automatically — add, edit, or delete a transaction on the account and the goal updates on its own
4. The goal card shows a 🔗 badge with the linked account's name, and the Quick Contribution buttons are hidden (add a transaction on the account instead)
5. To go back to manual entry, edit the goal and set Linked Account back to **None**

---

## 9. Analytics

Deeper insight into your money (the **Stats** tab on a phone):

- **Stat cards** — all time, up to today: Total Income, Total Expenses, **Single biggest row** (was *Largest Expense*) and **Kept, of income received** (was *Savings Rate*). With mixed currencies, each stat breaks out per currency
- **Year in review** — the banner at the top: income, spending, what you kept and how your net worth moved, for the whole year. The year in progress counts up to today; what's booked for later this month is noted under Spent
- **Monthly Review** — one month at a time, with its own **‹ ›** and **Statement**. In the month in progress the table counts up to today, and a line under it says what later entries add. Each category shows its share of the month to 0.1% (the shares add up to exactly 100.0%), its budget, and a **▲ / ▼** chip against last month. The chip compares the same days (1–23 Dec against 1–23 Nov; a finished month against the whole of last month) and shows only for a change of 20% and S$20 or more
- **Category chart** — spending distribution per currency

The four cards at the top all count the same way: genuine earning and spending only. Transfers between your own accounts, asset purchases and currency exchanges are excluded, so Kept always follows from the two figures above it.

If a currency's spending is more than twice its income, Kept reads **N/A** with *spent 6× income* beside it, rather than a number. Dividing RM3,026 of spending by RM522 of actual MYR income gives −479%, which is arithmetically correct and completely useless. When the money arrived by exchange rather than income, hover the N/A for both real figures.

- **Spending Trend** — a bar per month for your last 3/6/9/12 months (pick the range with the **3M / 6M / 9M / 12M** tabs), so you can spot a rising or falling pattern without paging back through the month bar one month at a time. Tap any bar to see its exact figure. The current month's bar counts up to today. Transfers aren't counted — moving your own money between accounts isn't spending. Mixed currencies get their own section each, never added together
- **Monthly In & Out** — a month-by-month table of **money in**, **money out**, and **net**, with a total row. Each currency gets its own table; figures are never combined across currencies. It follows the same 3/6/9/12 range picker as the trend chart, and **⬇ Excel** or **⬇ CSV** downloads the same months
  - **Income** and **Spending** are only what you truly earned and spent
  - Same-currency transfers and asset purchases are excluded entirely — inside one currency they net to zero
  - A **cross-currency** transfer did move money, so it gets its own **Exchanged In / Exchanged Out** columns rather than being added to income or spending. Send `S$1,000` and receive `RM3,173.30` and you'll see `-S$1,000.00` under SGD Exchanged Out and `+RM3,173.30` under MYR Exchanged In — with MYR income showing a dash, because nothing was earned in MYR
  - These columns only appear for a currency that actually saw an exchange
  - **Net** is everything together, and matches the change in that currency's accounts
  - In the month in progress, the current month's row counts up to today, marked **so far**, with what's booked for later on a line under it (*+S$120.00 later this month*). So it matches Home's *Net this month* and the trend bar, and the Total row matches All time. The **Statement** and the downloads still count the **whole** month, entries dated later included, and say *whole month*
- **📊 Generate Full Report** — an AI-written summary of your month (see [AI Insights](#10-ai-insights))

---

## 10. Accounts

Track where your money lives.

### Adding an account

1. Go to **Accounts** → **+ Add Account**
2. Enter the **name** (e.g. "DBS Savings"), pick a **type** (bank / cash / credit card / other), the **institution**, **balance**, and **currency**

Credit cards can have negative balances — shown in red.

### Hiding balances

The 🙈 button next to **+ Add Account** hides every figure on the page — the summary totals, each currency's net, and every account balance — behind `••••••`. It's **on by default**: opening the app for the first time, or on a device that's never set a preference, balances start hidden until you tap 🙈 to reveal them (it becomes 👁️). Your choice is then remembered on that device for next time.

This is scoped to the Accounts page only — the Dashboard and Transactions list are unaffected. It also covers the **Account Insights** panel's Asset Allocation figures below the list; the Debt Ratio percentage and account count stay visible either way, since a ratio or a count doesn't reveal an actual balance.

### Account Insights

Below the list, the Insights panel shows **per currency**:

- **Asset allocation** — how balances split across account types
- **Debt ratio** — debt vs. assets, so a MYR credit card never distorts your SGD picture

---

## 11. Multi-Currency

PFMT supports **SGD, USD, AUD, and MYR** side by side, with one golden rule:

> **Currencies never mix.** An SGD budget only counts SGD spending; MYR income never inflates your SGD Kept figure; each currency gets its own totals everywhere.

How it looks in practice:

- Every transaction, budget, goal, and account carries its own currency
- Symbols: `S$` (SGD), `$` (USD), `A$` (AUD), `RM` (MYR)
- When you hold more than one currency, every page groups items under blue **SGD / MYR / …** section headers, and rows show a small currency badge
- Dashboard hero, KPIs, analytics stats, and charts all split per currency automatically
- With a single currency, the interface stays clean and simple — no headers or badges

Your **default currency** (Settings → Preferences) is what new transactions pre-select.

---

## 12. AI Insights

Get personalised, AI-written analysis of your finances — free.

### One-time setup

1. Get a free API key at [console.groq.com](https://console.groq.com)
2. Go to **Settings → AI Configuration**, paste the key, tap **Save**

You only need to do this **once per account, not once per device**. The key is saved to your account, so signing in on your phone picks it up automatically. If a device already has its own key saved, that one is kept — the account's key never silently replaces it.

Saving while signed out keeps the key on that device only, and the app tells you so.

**Getting "invalid API key" on one device?** That device is holding an older key. It fixes itself the next time you use an AI button — the app notices the rejection and switches to your account's key. To force it immediately, tap **use the key from my account ↻** under Settings → AI Configuration.

### Using it

| Where | Button | What you get |
|---|---|---|
| Top bar / Dashboard | AI Insights · Generate insights | Overall monthly summary and tips |
| Budgets | Analyse my budgets | Which budgets are at risk and why |
| Goals | Coach my goals | Feasibility and pacing advice |
| Analytics | Generate full report | Full written monthly report |
| Accounts | Analyse my accounts | Emergency fund, debt, and allocation tips |

The **AI assistant** toggle in Settings turns AI features on/off. Your financial summary is sent to Groq only when you tap an AI button.

---

## 13. Settings & Profile

**Settings** (⚙️ in the sidebar / hamburger drawer) contains everything else:

Settings has five tabs: **Account**, **Preferences**, **Alerts**, **Data & backup** and **Security**.

- **Profile card** — your avatar, display name, username, email, and member-since date, plus live stats (transactions, accounts, active goals)
- **Edit Profile** — change display name, email, and monthly income target
- **Change Password** (Security tab) — enter your current password, then a new one of at least 8 characters
- **Preferences**
  - **Currency** — default currency for new entries
  - **Language** — English or 中文 (the whole interface switches instantly)
  - **AI assistant** — off hides every AI button (the Dashboard card, AI Insights, Analyse my budgets, Coach my goals, Generate full report and Analyse my accounts); the choice follows you to every device
- **Account** — the Supabase project, who you're signed in as, a manual **Sync Data**, and **Sign Out**. Signing out removes your data from this device, your AI key included. If changes haven't reached the server, or this device holds settings that aren't saved in your account (your own exchange rates, Data check answers, AI key), it tells you first
- **Alerts on Telegram** — Link Telegram, which alerts to send, how far ahead to warn about bills, and a test button ([section 7](#7-alerts-on-telegram))
- **Data tools**
  - **Load Sample Data** — demo data to explore. Offered only before you sign in, on an empty book, and it asks first
  - **Retag Transfers** — sets older transfer rows to the **Transfer** category so they stop showing up as ordinary spending. Safe to run twice; it reports how many it changed
- **Clear All Data** — wipe everything on this device, My notes included (asks first: "Clears this device only. Your data on the server comes back at the next sync.")

---

## 14. Data, Sync & Export

### How your data is stored

| Layer | What | When |
|---|---|---|
| Browser localStorage | Full app state | Instantly, on every change |
| Supabase | Transactions, budgets, bills, goals, accounts, preferences | Pushed in the background, immediately after each change |

On page load the app pulls everything fresh from Supabase, so you can switch
devices freely — just sign in with the same account.

Your rows are visible only to you. Every table has a rule at the database level
saying a row can only be read or written by the account that owns it, so even
holding the app's public key, a stranger's queries return nothing.

### Exporting

- **⬇ CSV** — download all transactions as a spreadsheet-friendly CSV
- **Complete backup (⬇ JSON)** — everything in one file: accounts, transactions,
  budgets, bills, goals, categories, your notes and your profile, including who
  owes you, receipt links and saved searches. Receipt photos themselves stay in
  your account; the weekly Mac backup copies them.

Backups deliberately carry **no** password, AI key, app-lock PIN, Telegram link or
Telegram bot token, so a copied file can never be used to sign in as you.

### Automatic weekly backups

Three backups run on their own once set up, and they cover each other's gaps:

- **A folder on your Mac** — `~/Documents/PFMT_Backups/2026-08-17/`, real files you own outright. Only runs while the Mac is awake; if it's asleep at the scheduled time the backup happens on the next wake rather than being skipped
- **Supabase's own daily backups** — taken by the platform, restored from the dashboard. These cover the database being lost, not you deleting a row by accident
- **The in-app reminder** — the Dashboard nags when it has been too long since your last complete backup

The JSON is the restore file — it keeps every field, including the `transferGroup` that pairs the two legs of a transfer. Restore accounts before transactions, since transactions refer to accounts by name.

An empty or failed pull will never overwrite a good backup: the job stops and leaves the previous one in place, because a network glitch shouldn't be indistinguishable from having deleted everything.

Setup is a one-time job, documented in `backup/README.md`.

---

## 15. Troubleshooting

| Problem | Fix |
|---|---|
| **"Invalid or expired session"** | Your session lapsed. Sign in again. |
| **Can't log in** | Check the email and password, or tap **Forgot password?**. "Confirm your email first" means the confirm link hasn't been opened: tap **Send again**. If an email doesn't come, it's usually the few-an-hour limit on Supabase's built-in mail: wait rather than asking again. |
| **"Budget for this category and currency already exists"** | You already have a budget for that category in that currency. Edit the existing one, or pick a different currency. |
| **Changes not appearing on another device** | Reload the page — data is pulled fresh on load. Or use **Settings → Sync Data**. |
| **Old version showing after an update** | Hard-refresh: `Cmd/Ctrl+Shift+R` on desktop; on mobile, clear the site from browser cache. |
| **Numbers look mixed between currencies** | They never are — check the blue currency section headers; each section's totals are independent. |
| **AI buttons say a key is needed** | Add your free Groq API key under **Settings → AI Configuration**. |
| **"Your API key was rejected" on one device** | That device holds an older key. Use an AI button once and it switches to your account's key automatically, or tap **use the key from my account ↻** in Settings to force it. |
| **Sample data showing** | Sample data is offered only before you sign in, on an empty book, and only after you say yes. Use **Clear All Data**, then sign in: your real data comes back from the server. |
| **A bill won't tick off** | The payment has to match on category, account and amount. Open the transaction and check its category matches the bill's; or set the bill to "amount changes each month" if it's a utility. |
| **The wrong transaction ticked a bill** | A payment goes first to the bill it names, so check its description. A bill marked "amount varies" matches on category and account alone, so it can still take a payment that names no bill, or a payment you logged twice (delete the copy). Tie one of them to a specific account. |
| **No Telegram messages** | Check Settings → Alerts shows **Linked**; if not, tap **Link Telegram**. "Link Telegram first" means this account has no linked chat. More in [TELEGRAM_SETUP.md](TELEGRAM_SETUP.md) § Troubleshooting. |

---

*PFMT · For setup, API, and developer documentation see [README.md](README.md)*
