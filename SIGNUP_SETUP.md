# Sign-up setup: email, passwords and the robot check

PFMT is open to anyone who signs up. This guide sets up three things, each in a few minutes:

1. **Emails from your Gmail.** The "confirm your email" and "reset your password" emails go out through your Gmail. Supabase's built-in sender is meant for testing and sends only a few emails an hour for the whole project.
2. **Passwords of at least 8 characters**, for new passwords only.
3. **A robot check** (Cloudflare Turnstile) on Create account, Sign in, Send again and Forgot password, and on the two other places that ask for your password: Change Password and Forgot PIN. This one is switched on **last**, and only when the AI CEO tells you the app is ready.

**Where it stands (9 Dec 2026):** none of the three parts is recorded as done yet. The app (v2.5) already has "Check your inbox", Send again, Forgot password and the 8-character rule, and it works with the robot check off. Its Turnstile site key is still empty, so no robot check shows yet.

You do every step yourself. The app password and the Turnstile secret key go straight from Google or Cloudflare into Supabase: don't send them to anyone, and don't paste them into a chat, a file or the app.

Supabase dashboard: open the PFMT project. Every setting below is under **Authentication** in the left menu.

---

## Part 1 · Emails from your Gmail (about 10 minutes)

### 1a. Turn on 2-Step Verification
Google only issues app passwords to accounts with 2-Step Verification.
1. Go to your Google Account → **Security**.
2. Under "How you sign in to Google", open **2-Step Verification** and turn it on. Skip this if it's already on.

### 1b. Make an app password
1. Go to your Google Account and search for **App passwords**, or open `myaccount.google.com/apppasswords`.
2. Name it `PFMT Supabase` and press **Create**.
3. Google shows a 16-character password **once**. The spaces are only for reading; leave them out. Keep this page open for the next step. Don't save the password anywhere else.

If the page says app passwords aren't available, check three things:
- 2-Step Verification is on.
- The account isn't in Advanced Protection.
- It is a personal Gmail, not a work or school account.

### 1c. Put it in Supabase
**Authentication → Emails → SMTP Settings** → turn on **Enable custom SMTP**:

| Field | What to enter |
|---|---|
| Sender email | Your Gmail address |
| Sender name | `PFMT` |
| Host | `smtp.gmail.com` |
| Port | `587` |
| Username | Your Gmail address again |
| Password | The 16-character app password from 1b |
| Minimum interval between emails | Leave as it is (60 seconds) |

Press **Save**. You can now close the Google page: the app password can't be shown again, and doesn't need to be.

### 1d. The email limit
**Authentication → Rate Limits** → "Rate limit for sending emails" → **30** per hour → **Save**.

On a normal day this keeps PFMT far inside Gmail's own limit (below).

### 1e. Optional: the email wording
Under **Authentication → Emails → Templates** you can put PFMT in the subjects, for example "Confirm your PFMT email" and "Reset your PFMT password". Leave the link part, `{{ .ConfirmationURL }}`, exactly as it is.

### Check it
Tell the AI CEO it's done. QA then signs up with a throwaway inbox, never your own, and checks three things: the confirm email arrives from "PFMT", its link opens PFMT, and a Forgot password email arrives and opens "Set a new password".

### What to know
- **Everyone who signs up sees your Gmail address** as the sender of their PFMT emails. If they reply, the reply lands in your inbox.
- Each email PFMT sends also appears in your Gmail's **Sent** folder.
- **Gmail's limit** for a personal account is about **500 emails a day**. If PFMT goes over it, Google pauses sending from your Gmail for 1 to 24 hours: your own email and PFMT's both stop. The 30-an-hour limit in 1d keeps PFMT far below 500 on a normal day. Only a whole day at that rate (720 emails) would pass it, and the robot check (Part 3) stops the scripts that could cause one. Emails you send yourself count towards the same 500.
- **Changing your Google password cancels the app password.** PFMT's emails then stop until you make a new one (1b) and paste it into Supabase (1c).
- An app password can send **and read** mail as your account. Supabase keeps it encrypted. If you'd rather keep your main inbox apart from PFMT, a new Gmail made only for PFMT works exactly the same way.

**Undo:** Authentication → Emails → SMTP Settings → turn off **Enable custom SMTP**. Then, in your Google Account → App passwords, delete `PFMT Supabase`.

---

## Part 2 · Passwords of at least 8 characters (1 minute)

**Authentication → Sign In / Providers → Email**:
- **Minimum password length:** `8`
- **Password requirements:** leave as **No required characters**

Press **Save**.

This applies when someone creates an account or sets a new password. **Existing passwords keep working**: anyone whose password is shorter still signs in as before.

**Undo:** set the minimum back to `6`.

### 2b. Secure password change (same page, same sitting)
Do this only after Part 1's check has passed (PFMT's emails arrive), because it can send a code by email.

On the same page, **Authentication → Sign In / Providers → Email**, turn on **Secure password change** and press **Save**.

With it on, changing a password from a session more than 24 hours old needs a code sent by email. PFMT's Change Password asks for your current password first, which signs you in afresh, so in practice nobody is asked for a code. QA checks Change Password straight after you switch it on.

**Undo:** turn **Secure password change** off and press **Save**.

---

## Part 3 · The robot check (Cloudflare Turnstile)

Turnstile is free. Most people see nothing, or a single tick box. It stops scripts from making accounts and guessing passwords.

### 3a. Now: make the widget, and send the site key
1. Make a free account at `dash.cloudflare.com`. No website or domain is needed.
2. Open **Turnstile** → **Add widget**:
   - Widget name: `PFMT`
   - Hostname: your PFMT site's hostname, as in the browser's address bar, without `https://` and without anything after the first `/`
   - Widget mode: **Managed**
   - Pre-clearance: **No**
3. Press **Create**. Cloudflare shows a **Site key** and a **Secret key**.
   - **Site key:** this one is public. Send it to the AI CEO; the Developer puts it in the app.
   - **Secret key:** leave it in Cloudflare (you can copy it again later from the widget's settings). It's for 3b only.

### 3b. Later: switch it on (only when the AI CEO says the app is ready)
If CAPTCHA is switched on before the app sends Turnstile's answer, **no one can sign in or sign up**, you included. So this step comes last. The AI CEO will tell you when:
- the app that sends the answer is live,
- QA has checked sign-up, sign-in, Send again, Forgot password, Change Password and Forgot PIN on phone and laptop, and
- someone is watching while you switch it on.

Then: **Authentication → Attack Protection** → **Enable CAPTCHA protection** → provider **Turnstile** → paste the **Secret key** → **Save**.

QA checks straight away that sign-in, sign-up, Send again, Forgot password, Change Password and Forgot PIN still work.

**Undo (if sign-in fails for anyone):** Authentication → Attack Protection → turn off **Enable CAPTCHA protection** → **Save**. Everyone can sign in again at once.
