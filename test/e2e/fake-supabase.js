// A stand-in for supabase-js in the browser tests. Nothing touches the network.
//   window.__sb.calls       every query, in order
//   window.__sb.tables      rows the "server" holds, returned by selects
//                           (range() pages through them, maybeSingle() gives one)
//   window.__sb.failWrites  true: writes fail the way a dropped connection does
//   window.__sb.failWith    an error object: writes are refused with it, the way
//                           a database constraint refuses a row
//   window.__sb.without     { table: [column] }: columns a migration hasn't
//                           added yet (selects leave them out, writes naming
//                           them are refused as Postgres would)
//   window.__sb.apply       true: writes change the tables, checked the way
//                           Postgres checks them (the schema below, from
//                           supabase/migrations): an unknown column, a blank
//                           or malformed date, a non-uuid id, a missing
//                           required value or a duplicate id is refused with
//                           Postgres's own error code
//   window.__sb.readDelay   ms each select waits before answering (a slow line)
//   window.__sb.writeDelay  ms each write waits before answering
//   window.__sb.failSelect  { table: error }: selects of that table are
//                           refused with it (a 500, or PGRST205 for a missing table).
//                           A function fn(query) instead answers per query: an error,
//                           or null to answer as usual (query.cols is what select() named)
//   window.__sb.failIf      fn(query): an error refuses that one write with it, null
//                           lets it through (e.g. only next_run_date updates fail)
//   window.__sb.rls         true: row-level security as the live database has it.
//                           A select returns only the signed-in person's rows, and a
//                           write naming someone else's user_id, or with no one
//                           signed in, is refused with 42501. Every call records
//                           who was signed in when it was made (call.as)
//   window.__sb.users       { email: { id, password } }: who can sign in. With
//                           none (the default) every sign-in fails as before
//   window.__sb.session     the signed-in session, or null (signOut clears it)
//   window.__sb.onSelect    fn(query) called as each select is answered, before
//                           its rows are read: lets a check change the server
//                           between two pages of one load
//   window.__sb.pg          true: selects apply order(), limit() and the
//                           eq/neq/lt/lte/gt/gte/in/is/or filters as Postgres
//                           would (off by default; the older checks never set it)
(function () {
  const sb = window.__sb = { calls: [], failWrites: false, failWith: null, tables: {}, apply: false, without: {}, noTables: [],
                             readDelay: 0, writeDelay: 0, onSelect: null, pg: false, failSelect: {}, failIf: null, rls: false, users: {}, session: null };
  // column: [type, required, default]
  const S = (o) => o;
  const SCHEMA = {
    transactions: S({ id: ['uuid', 1], user_id: ['uuid', 1], type: ['text', 1], amount: ['numeric', 1], description: ['text', 1, ''],
      category: ['text'], account: ['text'], date: ['date', 1], notes: ['text', 1, ''], currency: ['text', 1, 'SGD'],
      transfer_group: ['text'], transfer_peer: ['text'], is_recurring: ['bool', 1, false], recurring_frequency: ['text'],
      next_run_date: ['date'], created_at: ['ts', 1], recurring_source: ['uuid'],
      owed_by: ['text'], settles: ['uuid'], receipt_path: ['text'] }),   // migration 008
    accounts: S({ id: ['uuid', 1], user_id: ['uuid', 1], name: ['text', 1], type: ['text', 1, 'Checking'], institution: ['text', 1, ''],
      currency: ['text', 1, 'SGD'], starting_balance: ['numeric', 1, 0], is_active: ['bool', 1, true], icon: ['text', 1, ''], created_at: ['ts', 1],
      sort_order: ['int'] }),   // migration 007
    budgets: S({ id: ['uuid', 1], user_id: ['uuid', 1], category: ['text', 1], amount: ['numeric', 1], spent: ['numeric', 1, 0],
      alert_amount: ['numeric', 1, 0], currency: ['text', 1, 'SGD'], rollover: ['bool', 1, false], period_start: ['date'], period_end: ['date'], created_at: ['ts', 1] }),
    goals: S({ id: ['uuid', 1], user_id: ['uuid', 1], name: ['text', 1], icon: ['text', 1, '🎯'], target: ['numeric', 1], current: ['numeric', 1, 0],
      monthly: ['numeric', 1, 0], target_date: ['date'], remarks: ['text', 1, ''], currency: ['text', 1, 'SGD'], linked_account: ['text'], created_at: ['ts', 1] }),
    bills: S({ id: ['uuid', 1], user_id: ['uuid', 1], name: ['text', 1], amount: ['numeric', 1, 0], currency: ['text', 1, 'SGD'], category: ['text', 1, 'Bills'],
      account: ['text'], due_day: ['int', 1, 1], amount_varies: ['bool', 1, false], is_active: ['bool', 1, true], notes: ['text', 1, ''], created_at: ['ts', 1] }),
    backups: S({ id: ['uuid', 1], user_id: ['uuid', 1], taken_at: ['ts', 1], file_name: ['text', 1, ''], counts: ['json', 1, {}], device: ['text', 1, ''] }),
    preferences: S({ user_id: ['uuid', 1], currency: ['text', 1, 'SGD'], language: ['text', 1, 'en'], theme: ['text', 1, 'auto'], budget_alerts: ['bool', 1, true],
      now_assist: ['bool', 1, true], balances_masked: ['bool', 1, true], trend_months: ['int', 1, 6], trend_metric: ['text', 1, 'expense'], updated_at: ['ts', 1],
      display_name: ['text'], avatar_color: ['text'], monthly_income_target: ['numeric'], ai_api_key: ['text'], telegram_chat_id: ['text', 1, ''],
      notify_budget: ['bool', 1, false], notify_bills: ['bool', 1, false], bill_lead_days: ['int', 1, 3],
      saved_searches: ['json', 1, []] }),   // migration 008
    notes: S({ id: ['uuid', 1], user_id: ['uuid', 1], body: ['text', 1, ''], amount: ['numeric'], currency: ['text'], due_date: ['date'],
      kind: ['text'], account: ['text'], pinned: ['bool', 1, false], done_at: ['ts'], txn_id: ['uuid'], created_at: ['ts', 1] })   // migration 008
  };
  // The primary key, where it isn't "id".
  const KEY = { preferences: 'user_id' };
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const err = (code, message) => ({ code, message });
  // The value as Postgres would store it, or an error.
  const hasCol = (table, col) => !!SCHEMA[table][col] && !((sb.without[table] || []).includes(col));
  function cell(table, col, v) {
    const def = hasCol(table, col) && SCHEMA[table][col];
    if (!def) return { e: err('PGRST204', `Could not find the '${col}' column of '${table}' in the schema cache`) };
    const [type, required] = def;
    if (v === null || v === undefined) return required ? { e: err('23502', `null value in column "${col}" of relation "${table}" violates not-null constraint`) } : { v: null };
    if (type === 'date') {
      const ok = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
      return ok ? { v } : { e: err('22007', `invalid input syntax for type date: "${v}"`) };
    }
    if (type === 'uuid') return UUID.test(String(v)) ? { v: String(v) } : { e: err('22P02', `invalid input syntax for type uuid: "${v}"`) };
    if (type === 'numeric' || type === 'int') {
      const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
      if (!Number.isFinite(n) || (type === 'int' && !Number.isInteger(n))) return { e: err('22P02', `invalid input syntax for type ${type === 'int' ? 'integer' : 'numeric'}: "${v}"`) };
      return { v: n };
    }
    if (type === 'bool') return typeof v === 'boolean' ? { v } : { e: err('22P02', `invalid input syntax for type boolean: "${v}"`) };
    if (type === 'text') return { v: String(v) };
    return { v };
  }
  function checked(table, patch, base) {
    const out = Object.assign({}, base || {});
    for (const [k, v] of Object.entries(patch)) {
      const c = cell(table, k, v);
      if (c.e) return { e: c.e };
      out[k] = c.v;
    }
    return { row: out };
  }
  function withDefaults(table, row) {
    const out = {};
    for (const [col, [, required, def]] of Object.entries(SCHEMA[table])) {
      if (!hasCol(table, col)) continue;
      if (col in row) out[col] = row[col];
      else if (SCHEMA[table][col][0] === 'ts') out[col] = new Date().toISOString();
      else if (def !== undefined) out[col] = def;
      else if (required) return { e: err('23502', `null value in column "${col}" of relation "${table}" violates not-null constraint`) };
      else out[col] = null;
    }
    return { row: out };
  }
  const matches = (row, filters) => filters.every(([k, a]) => k !== 'eq' || String(row[a[0]]) === String(a[1]));
  // sb.pg: filters and order as PostgREST applies them. Values compare as
  // numbers when both sides are numbers, otherwise as text (dates and uuids
  // order correctly as text).
  const cmp = (x, y) => {
    if (x === null || x === undefined) return y === null || y === undefined ? 0 : 1;   // nulls last
    if (y === null || y === undefined) return -1;
    const nx = Number(x), ny = Number(y);
    if (typeof x === 'number' && Number.isFinite(ny)) return nx - ny;
    return String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
  };
  const OPS = { eq: c => c === 0, neq: c => c !== 0, lt: c => c < 0, lte: c => c <= 0, gt: c => c > 0, gte: c => c >= 0 };
  const test1 = (row, op, col, val) => {
    if (OPS[op]) return OPS[op](cmp(row[col], val));
    if (op === 'in') return (Array.isArray(val) ? val : String(val).replace(/^\(|\)$/g, '').split(',')).some(v => cmp(row[col], v) === 0);
    if (op === 'is') return val === null || val === 'null' ? row[col] === null || row[col] === undefined : row[col] === (val === true || val === 'true');
    return true;
  };
  // PostgREST's or=(...) grammar: "a.lt.1,and(b.eq.2,c.gt.3)".
  function splitTop(s) {
    const out = []; let depth = 0, cur = '';
    for (const ch of s) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
    }
    if (cur) out.push(cur);
    return out;
  }
  function orTerm(row, term) {
    const m = /^(and|or)\((.*)\)$/.exec(term);
    if (m) { const parts = splitTop(m[2]); return m[1] === 'and' ? parts.every(p => orTerm(row, p)) : parts.some(p => orTerm(row, p)); }
    const [col, op, ...rest] = term.split('.');
    const val = rest.join('.');
    return test1(row, op, col, val === 'null' ? null : val);
  }
  function pgSelect(rows, filters) {
    let out = rows.filter(row => filters.every(([k, a]) => {
      if (OPS[k] || k === 'in' || k === 'is') return test1(row, k, a[0], a[1]);
      if (k === 'or') return splitTop(String(a[0])).some(t => orTerm(row, t));
      return true;
    }));
    const order = filters.filter(f => f[0] === 'order');
    if (order.length) out = out.slice().sort((x, y) => {
      for (const [, [col, opt]] of order) { const c = cmp(x[col], y[col]); if (c) return opt && opt.ascending === false ? -c : c; }
      return 0;
    });
    const lim = filters.find(f => f[0] === 'limit');
    if (lim) out = out.slice(0, lim[1][0]);
    return out;
  }
  // sb.rls: a write is the signed-in person's own, or it is refused (42501).
  // An update or delete never reaches anyone else's row: to it they aren't
  // there, so it changes nothing, as Postgres does (see write()).
  const othersRow = (r, q) => 'user_id' in r && String(r.user_id) !== String(q.as);
  function rlsRefuses(q) {
    if (!q.as) return true;
    const list = q.op === 'insert' || q.op === 'upsert' ? (Array.isArray(q.row) ? q.row : [q.row]) : q.op === 'update' ? [q.patch] : [];
    if (list.some(r => r && 'user_id' in r && String(r.user_id) !== String(q.as))) return true;
    if (q.op === 'upsert') {   // the conflicting row is someone else's
      const rows = sb.tables[q.table] || [], key = KEY[q.table] || 'id';
      return rows.some(r => othersRow(r, q) && list.some(x => x && String(x[key]) === String(r[key])));
    }
    return false;
  }
  const later = (ms, v) => ms > 0 ? new Promise(r => setTimeout(() => r(v), ms)) : Promise.resolve(v);
  function write(q) {
    const table = q.table, rows = sb.tables[table] = sb.tables[table] || [];
    if (!SCHEMA[table]) return null;   // preferences and the like: accepted, not modelled
    if (q.op === 'insert' || q.op === 'upsert') {
      const list = Array.isArray(q.row) ? q.row : [q.row];
      const staged = [];
      for (const r of list) {
        const c = checked(table, r);
        if (c.e) return c.e;
        const key = KEY[table] || 'id';
        const i = rows.findIndex(x => String(x[key]) === String(c.row[key]));
        if (i >= 0 && q.op === 'insert') return err('23505', `duplicate key value violates unique constraint "${table}_pkey"`);
        if (i >= 0) { staged.push([i, Object.assign({}, rows[i], c.row)]); continue; }
        const d = withDefaults(table, c.row);
        if (d.e) return d.e;
        staged.push([-1, d.row]);
      }
      staged.forEach(([i, r]) => { if (i >= 0) rows[i] = r; else rows.push(r); });
      return null;
    }
    if (q.op === 'update') {
      const hit = rows.filter(r => matches(r, q.filters) && !(sb.rls && othersRow(r, q)));
      for (const r of hit) {
        const c = checked(table, q.patch, r);
        if (c.e) return c.e;
        Object.assign(r, c.row);
      }
      return null;
    }
    if (q.op === 'delete') { sb.tables[table] = rows.filter(r => !matches(r, q.filters) || (sb.rls && othersRow(r, q))); return null; }
    return null;
  }
  function query(table) {
    const q = { table, op: 'select', filters: [] };
    const target = {
      insert(row) { q.op = 'insert'; q.row = row; return api; },
      upsert(row) { q.op = 'upsert'; q.row = row; return api; },
      update(patch) { q.op = 'update'; q.patch = patch; return api; },
      delete() { q.op = 'delete'; return api; },
      select(cols) { if (q.op === 'select') q.cols = cols; return api; },
      then(resolve, reject) {
        q.as = sb.session ? sb.session.user.id : null;
        sb.calls.push(q);
        let res;
        const failSel = q.op === 'select' && (sb.failSelect || {})[table];
        const selErr = typeof failSel === 'function' ? failSel(q) : failSel;
        const writeErr = q.op !== 'select' && typeof sb.failIf === 'function' ? sb.failIf(q) : null;
        if (sb.noTables.includes(table)) {
          // A table a migration hasn't made yet, as PostgREST says it.
          res = { data: null, error: { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache` } };
        } else if (selErr) {
          res = { data: null, error: selErr };
        } else if (q.op === 'select') {
          if (sb.onSelect) sb.onSelect(q);
          // As Postgres returns them: every column the table has, null where unset.
          let all = sb.tables[table] || [];
          if (sb.rls) all = all.filter(r => !('user_id' in r) || (q.as && String(r.user_id) === String(q.as)));
          let rows = (sb.pg ? pgSelect(all, q.filters) : all).map(r => {
            if (!sb.apply) return r;
            const out = Object.assign({}, r);
            if (SCHEMA[table]) Object.keys(SCHEMA[table]).forEach(c => { if (!hasCol(table, c)) delete out[c]; else if (!(c in out)) out[c] = null; });
            return out;
          });
          const range = q.filters.find(f => f[0] === 'range');
          if (range) rows = rows.slice(range[1][0], range[1][1] + 1);
          const one = q.filters.some(f => f[0] === 'maybeSingle' || f[0] === 'single');
          res = { data: one ? (rows[0] || null) : rows, error: null };
        } else if (writeErr) {
          res = { data: null, error: writeErr };
        } else if (sb.rls && rlsRefuses(q)) {
          res = { data: null, error: err('42501', `new row violates row-level security policy for table "${table}"`) };
        } else if (sb.failWith) {
          res = { data: null, error: sb.failWith };
        } else if (sb.failWrites) {
          res = { data: null, error: { message: 'Failed to fetch', code: '' } };
        } else if (sb.apply) {
          res = { data: null, error: write(q) };
        } else {
          res = { data: null, error: null };
        }
        // The answer is worked out now (the server's state when asked) and
        // arrives after the delay, as on a slow line.
        return later(q.op === 'select' ? sb.readDelay : sb.writeDelay, res).then(resolve, reject);
      }
    };
    // Any filter (eq, order, range, in, …) is recorded and chains on.
    const api = new Proxy(target, {
      get: (t, k) => (k in t ? t[k] : (...args) => { q.filters.push([k, args]); return api; })
    });
    return api;
  }
  // Sign-in for the tests that need people (B-20: two on one device). With no
  // users set, every sign-in fails as it always has.
  const listeners = [];
  const tell = (event, session) => listeners.slice().forEach(cb => { try { cb(event, session); } catch (e) {} });
  const auth = {
    getSession: async () => ({ data: { session: sb.session || null } }),
    getUser: async () => ({ data: { user: sb.session ? sb.session.user : null } }),
    onAuthStateChange: cb => { listeners.push(cb); return { data: { subscription: { unsubscribe() { const i = listeners.indexOf(cb); if (i >= 0) listeners.splice(i, 1); } } } }; },
    // As supabase-js: 'global' (the default) and 'local' end this device's
    // session; 'others' ends everyone else's and keeps this one (M-07).
    signOut: async opts => {
      const scope = (opts && opts.scope) || 'global';
      sb.calls.push({ table: 'auth', op: 'signOut', scope });
      if (scope === 'others') return { error: null };
      const had = !!sb.session; sb.session = null; if (had) tell('SIGNED_OUT', null); return { error: null };
    },
    signInWithPassword: async ({ email, password } = {}) => {
      const u = (sb.users || {})[email];
      if (!u) return { data: {}, error: { message: 'No network in tests' } };
      if (u.password !== password) return { data: {}, error: { message: 'Invalid login credentials' } };
      sb.calls.push({ table: 'auth', op: 'signIn', email });
      sb.session = { access_token: 'test-token-' + u.id, user: { id: u.id, email } };
      tell('SIGNED_IN', sb.session);
      return { data: { session: sb.session, user: sb.session.user }, error: null };
    },
    signUp: async () => ({ data: {}, error: { message: 'No network in tests' } }),
    resetPasswordForEmail: async () => ({ data: {}, error: null }),
    resend: async () => ({ data: {}, error: null }),
    // A new password is the one that signs in from then on.
    updateUser: async attrs => {
      const u = sb.session && (sb.users || {})[sb.session.user.email];
      if (u && attrs && attrs.password) u.password = attrs.password;
      return { data: { user: sb.session ? sb.session.user : null }, error: null };
    }
  };
  // Storage: files kept in memory, per bucket. failWrites makes uploads fail too.
  sb.files = {};
  const storage = {
    from: bucket => ({
      upload: async (path, blob, opts) => {
        sb.calls.push({ table: 'storage:' + bucket, op: 'upload', path, opts });
        if (sb.failWrites) return { data: null, error: { message: 'Failed to fetch' } };
        if (sb.files[bucket + '/' + path] && !(opts && opts.upsert)) return { data: null, error: { message: 'The resource already exists' } };
        sb.files[bucket + '/' + path] = blob; return { data: { path }, error: null };
      },
      createSignedUrl: async (path, secs) => {
        sb.calls.push({ table: 'storage:' + bucket, op: 'sign', path, secs });
        return sb.files[bucket + '/' + path] ? { data: { signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }, error: null } : { data: null, error: { message: 'Object not found' } };
      },
      remove: async paths => { sb.calls.push({ table: 'storage:' + bucket, op: 'remove', paths }); paths.forEach(x => delete sb.files[bucket + '/' + x]); return { data: [], error: null }; }
    })
  };
  window.supabase = {
    createClient: () => ({
      from: query,
      storage,
      auth,
      functions: { invoke: async () => ({ data: null, error: null }) },
      // window.__sb.onRpc(name, args): answers a database function call ({ data, error });
      // every call is kept in window.__sb.rpcCalls. With no onRpc, every call answers nothing.
      rpc: async (name, args) => { (sb.rpcCalls = sb.rpcCalls || []).push({ name, args }); return sb.onRpc ? sb.onRpc(name, args) : { data: null, error: null }; }
    })
  };
})();
