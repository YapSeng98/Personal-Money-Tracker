#!/usr/bin/python3
# ============================================================
# PFMT system backup — every user's rows, straight from Supabase.
#
#   ./setup_supabase_keychain.sh     once: stores the service-role key
#   ./supabase_backup.py             take one now
#   ./supabase_backup.py --if-due 7  take one only if the newest is 7+ days old
#   ./install_schedule.sh            weekly: checked every day at 09:00
#
# Writes ~/PFMT_Backups/<date>/<table>.json plus manifest.json.
# Override the folder with PFMT_BACKUP_DIR and how many runs to keep with
# PFMT_KEEP_RUNS (default 12).
#
# Uses the service-role key because it is the only key that reads past row-level
# security, which is what lets one run see every user. The key lives only in the
# macOS Keychain; it is never written to a file or a log.
# ============================================================

import datetime
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

SUPABASE_URL = os.environ.get('PFMT_SUPABASE_URL', 'https://oqsqfrpblinvsizitmgl.supabase.co')
KC_SERVICE   = 'pfmt-supabase-backup'
KC_ACCOUNT   = 'service_role'
TABLES       = ['accounts', 'transactions', 'budgets', 'goals', 'bills',
                'preferences', 'notifications_sent', 'backups', 'notes']
PAGE         = 1000
# Columns that authenticate as someone. A backup gets copied to places a
# credential should never follow, so these are blanked like the app export does.
REDACT       = {'preferences': ['ai_api_key']}

BACKUP_DIR = os.path.expanduser(os.environ.get('PFMT_BACKUP_DIR', '~/PFMT_Backups'))
KEEP_RUNS  = int(os.environ.get('PFMT_KEEP_RUNS', '12'))


def log(msg):
    print(f'[{datetime.datetime.now():%H:%M:%S}] {msg}', flush=True)


# A scheduled run wakes the Mac at 9:00, often before Wi-Fi is back: the runs
# of 11 and 18 October 2026 both died on their first request ("nodename nor
# servname provided") and left nothing but a log line. So the network gets
# about 13 minutes to come up, and a run that still fails says so on screen.
RETRY_WAITS = [float(x) for x in os.environ.get('PFMT_RETRY_WAITS', '15,30,60,120,240,300').split(',') if x]


def notify(title, msg):
    if sys.platform != 'darwin' or os.environ.get('PFMT_NO_NOTIFY'):
        return
    script = f'display notification {json.dumps(msg)} with title {json.dumps(title)} sound name "Basso"'
    subprocess.run(['osascript', '-e', script], capture_output=True)


def fail(msg):
    log('ERROR: ' + msg)
    notify('PFMT backup failed', msg)
    sys.exit(1)


def service_key():
    r = subprocess.run(['security', 'find-generic-password', '-s', KC_SERVICE, '-a', KC_ACCOUNT, '-w'],
                       capture_output=True, text=True)
    if r.returncode != 0 or not r.stdout.strip():
        fail('no service-role key in the Keychain — run ./setup_supabase_keychain.sh first')
    return r.stdout.strip()


def get(key, table, params):
    headers = {'apikey': key, 'Prefer': 'count=exact'}
    # A legacy service_role key is a JWT and must also go in Authorization; the
    # newer sb_secret_ keys are rejected there and only belong in apikey.
    if key.startswith('eyJ'):
        headers['Authorization'] = 'Bearer ' + key
    url = f'{SUPABASE_URL}/rest/v1/{table}?' + urllib.parse.urlencode(params)
    last = None
    for wait in [0] + RETRY_WAITS:
        if wait:
            log(f'  Supabase not reachable yet ({last.reason if hasattr(last, "reason") else last}) — retrying in {wait:g}s')
            time.sleep(wait)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60) as r:
                total = r.headers.get('Content-Range', '*/*').split('/')[-1]
                return json.load(r), (int(total) if total.isdigit() else None)
        except urllib.error.HTTPError:
            raise                      # Supabase answered: retrying won't change it
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            last = e
    raise last if isinstance(last, urllib.error.URLError) else urllib.error.URLError(last)


def fetch_table(key, table):
    # Order by id so pages can't overlap or skip; a table without an id column
    # (notifications_sent) is read in insertion order and checked by count.
    order = [('order', 'id')]
    rows, total = [], None
    while True:
        params = [('select', '*')] + order + [('limit', PAGE), ('offset', len(rows))]
        try:
            page, total = get(key, table, params)
        except urllib.error.HTTPError as e:
            body = e.read().decode(errors='replace')[:300]
            if e.code == 400 and order and 'id' in body:
                order = []
                continue
            if e.code == 404:
                log(f'  {table}: table not found — skipped')
                return None
            if e.code in (401, 403):
                fail(f'Supabase refused {table} (HTTP {e.code}) — the key is wrong or not the service-role key')
            fail(f'{table}: HTTP {e.code} {body}')
        except urllib.error.URLError as e:
            fail(f'could not reach Supabase: {e.reason}')
        if not page:
            break
        rows.extend(page)
    if total is not None and total != len(rows):
        fail(f'{table}: read {len(rows)} rows but Supabase reports {total} — refusing a partial copy')
    for col in REDACT.get(table, []):
        for row in rows:
            if row.get(col):
                row[col] = '__REDACTED__'
    return rows


def fetch_receipts(key, txn_rows, stage):
    # Receipt photos (migration 008) live in the private "receipts" bucket, not
    # in a table. Each one a transaction points at is copied into the backup
    # under receipts/<user id>/<transaction id>.jpg. A photo that can't be
    # fetched is noted and skipped: the rows are the backup; the photos are extra.
    paths = sorted({r['receipt_path'] for r in txn_rows or [] if r.get('receipt_path')})
    got = missing = 0
    for p in paths:
        safe = os.path.normpath(p)
        if safe.startswith('..') or os.path.isabs(safe):
            missing += 1
            continue
        headers = {'apikey': key}
        if key.startswith('eyJ'):
            headers['Authorization'] = 'Bearer ' + key
        url = f'{SUPABASE_URL}/storage/v1/object/receipts/' + urllib.parse.quote(p)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60) as r:
                data = r.read()
        except (urllib.error.HTTPError, urllib.error.URLError) as e:
            log(f'  receipt {p}: not copied ({getattr(e, "code", None) or getattr(e, "reason", e)})')
            missing += 1
            continue
        dest = os.path.join(stage, 'receipts', safe)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, 'wb') as f:
            f.write(data)
        got += 1
    return got, missing


def newest_backup_age(today):
    """Days since the newest finished backup folder, or None if there is none."""
    if not os.path.isdir(BACKUP_DIR):
        return None
    dates = []
    for d in os.listdir(BACKUP_DIR):
        try:
            if os.path.isfile(os.path.join(BACKUP_DIR, d, 'manifest.json')):
                dates.append(datetime.date.fromisoformat(d))
        except ValueError:
            pass                       # .logs, x.partial and anything else
    return (today - max(dates)).days if dates else None


# The schedule fires every day and asks whether a backup is due. A weekly
# backup that fails (the Mac woke on 22 November 2026 with no network, retried
# into the next day and gave up) is then retried the next morning, not a
# week later. Nothing is fetched until a backup is due.
def due(days, today):
    age = newest_backup_age(today)
    if age is not None and age < days:
        log(f'not due: the newest backup is {age} day{"" if age == 1 else "s"} old (due at {days})')
        return False
    return True


def main():
    today_date = datetime.date.today()
    if '--if-due' in sys.argv:
        i = sys.argv.index('--if-due')
        try:
            days = int(sys.argv[i + 1])
        except (IndexError, ValueError):
            fail('--if-due needs a number of days, e.g. --if-due 7')
        if not due(days, today_date):
            return
    key = service_key()
    today = today_date.isoformat()
    final = os.path.join(BACKUP_DIR, today)
    stage = final + '.partial'
    shutil.rmtree(stage, ignore_errors=True)
    # Folders a failed run left half-written on earlier days.
    for d in os.listdir(BACKUP_DIR) if os.path.isdir(BACKUP_DIR) else []:
        if d.endswith('.partial') and d != today + '.partial':
            shutil.rmtree(os.path.join(BACKUP_DIR, d), ignore_errors=True)
            log(f'  removed the unfinished {d}')
    os.makedirs(stage)

    counts, per_user = {}, {}
    txn_rows = []
    for table in TABLES:
        rows = fetch_table(key, table)
        if rows is None:
            continue
        if table == 'transactions':
            txn_rows = rows
        with open(os.path.join(stage, table + '.json'), 'w') as f:
            json.dump(rows, f, indent=1, ensure_ascii=False)
        counts[table] = len(rows)
        for row in rows:
            uid = row.get('user_id')
            if uid:
                per_user.setdefault(uid, {}).setdefault(table, 0)
                per_user[uid][table] += 1
        log(f'  {table}: {len(rows)} rows')

    # An expired key or a network fault that still answers 200 looks exactly
    # like "everything was deleted". Never let that replace a good backup.
    if not counts.get('transactions'):
        shutil.rmtree(stage, ignore_errors=True)
        fail('no transactions came back — refusing to write an empty backup; previous ones are untouched')

    receipts_saved, receipts_missing = fetch_receipts(key, txn_rows, stage)
    if receipts_saved or receipts_missing:
        log(f'  receipts: {receipts_saved} copied' + (f', {receipts_missing} could not be' if receipts_missing else ''))

    with open(os.path.join(stage, 'manifest.json'), 'w') as f:
        json.dump({'exported_on': today, 'source': SUPABASE_URL, 'tables': counts,
                   'receipts': {'copied': receipts_saved, 'missing': receipts_missing},
                   'total_rows': sum(counts.values()), 'per_user': per_user,
                   'redacted_fields': [f'{t}.{c}' for t, cols in REDACT.items() for c in cols]},
                  f, indent=2)

    # Publish the folder only once it is whole, so an interrupted run can never
    # leave something that looks like a finished backup.
    shutil.rmtree(final, ignore_errors=True)
    os.rename(stage, final)
    log(f'✅ wrote {final} — {sum(counts.values())} rows, {len(per_user)} users')

    runs = sorted(d for d in os.listdir(BACKUP_DIR)
                  if len(d) == 10 and d[4] == '-' and os.path.isdir(os.path.join(BACKUP_DIR, d)))
    for old in runs[:-KEEP_RUNS] if KEEP_RUNS > 0 else []:
        shutil.rmtree(os.path.join(BACKUP_DIR, old))
        log(f'  pruned {old}')


if __name__ == '__main__':
    main()
