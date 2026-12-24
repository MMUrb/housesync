// A small stand-in for the database, for tests of the daily reminders. It is
// strict on purpose, like the real one: a column or link that doesn't exist is
// an error, only the columns asked for come back, and a page is never longer
// than its limit. So a reminder that forgets to read something it needs fails
// a test instead of quietly chasing someone who has paid.

/* eslint-disable @typescript-eslint/no-explicit-any */

type Row = Record<string, any>;
export type Tables = Record<string, Row[]>;

const COLUMNS: Record<string, string> = {
  houses: "id name currency settle_mode created_by created_at",
  expenses:
    "id house_id title amount category paid_by split_type date created_by created_at bill_id auto_cycle nudge_after_days nudge_on cycle_due cycle_next cycle_frequency",
  expense_splits: "id expense_id user_id amount_owed status paid_at confirmed_at",
  settlements: "id house_id from_user to_user amount status absorbed created_at confirmed_at",
  house_members: "id house_id user_id role joined_at",
  profiles: "id name email last_active_at",
  account_settings: "user_id notify_email notify_email_bills notify_email_nudges notify_push_bill notify_push_paid",
  recurring_bills:
    "id house_id title amount frequency due_day next_due_date paid_by created_by reminder_enabled reminder_days active",
  bill_splits: "id bill_id user_id share_type value",
  messages: "id house_id user_id kind created_at",
};
const has = (table: string, column: string) => COLUMNS[table]?.split(" ").includes(column) ?? false;

/** "from>to": [column here, column there, many?] */
const LINKS: Record<string, [string, string, boolean]> = {
  "expense_splits>expenses": ["expense_id", "id", false],
  "expenses>houses": ["house_id", "id", false],
  "recurring_bills>bill_splits": ["id", "bill_id", true],
  "recurring_bills>expenses": ["id", "bill_id", true],
};

type Select = { columns: string[]; embeds: { alias: string; table: string; inner: boolean; select: Select }[] };
function parseSelect(text: string): Select {
  const parts: string[] = [];
  let depth = 0;
  let part = "";
  for (const ch of `${text},`) {
    if (ch === "," && depth === 0) {
      if (part.trim()) parts.push(part.trim());
      part = "";
      continue;
    }
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    part += ch;
  }
  const out: Select = { columns: [], embeds: [] };
  for (const p of parts) {
    const m = p.match(/^(?:(\w+):)?(\w+)(!inner)?\(([\s\S]*)\)$/);
    if (m) out.embeds.push({ alias: m[1] ?? m[2], table: m[2], inner: Boolean(m[3]), select: parseSelect(m[4]) });
    else out.columns.push(p);
  }
  return out;
}

type Filter = { path: string; test: (v: any) => boolean };

/** One row as the database would return it, or null when an inner link has no match. */
function project(tables: Tables, table: string, row: Row, select: Select, filters: Filter[], prefix = ""): Row | null {
  const out: Row = {};
  for (const c of select.columns) {
    if (c === "*") Object.assign(out, row);
    else if (!has(table, c)) throw new Error(`column ${table}.${c} does not exist`);
    else out[c] = row[c] ?? null;
  }
  for (const e of select.embeds) {
    const link = LINKS[`${table}>${e.table}`];
    if (!link) throw new Error(`no link from ${table} to ${e.table}`);
    const [here, there, many] = link;
    const path = `${prefix}${e.alias}.`;
    const own = filters.filter((f) => f.path.startsWith(path) && !f.path.slice(path.length).includes("."));
    for (const f of own) if (!has(e.table, f.path.slice(path.length))) throw new Error(`filter ${f.path} does not exist`);
    const hits = (tables[e.table] ?? [])
      .filter((r) => r[there] === row[here] && own.every((f) => f.test(r[f.path.slice(path.length)] ?? null)))
      .map((r) => project(tables, e.table, r, e.select, filters, path))
      .filter((r): r is Row => r !== null);
    if (!many && e.inner && hits.length === 0) return null;
    out[e.alias] = many ? hits : (hits[0] ?? null);
  }
  return out;
}

export function fakeDb(
  tables: Tables,
  opts: {
    /** Tables whose reads fail. */
    fail?: string[];
    rpc?: (name: string, args: any) => { data: unknown; error: unknown };
  } = {},
) {
  const reads: string[] = [];
  const db = {
    rpc: async (name: string, args?: any) => opts.rpc?.(name, args) ?? { data: null, error: null },
    from(table: string) {
      let select = parseSelect("*");
      const filters: Filter[] = [];
      let sortBy: string | null = null;
      let limit = 1000; // the real one never returns more in one go
      let writing = false;
      let headOnly = false;
      const where = (path: string, test: Filter["test"]) => (filters.push({ path, test }), b);
      const b: any = {
        select: (text = "*", o?: { head?: boolean }) => {
          if (!writing) select = parseSelect(text);
          headOnly = Boolean(o?.head);
          return b;
        },
        insert: () => ((writing = true), b),
        update: () => ((writing = true), b),
        eq: (c: string, v: any) => where(c, (x) => x === v),
        neq: (c: string, v: any) => where(c, (x) => x !== null && x !== v),
        in: (c: string, vs: any[]) => where(c, (x) => vs.includes(x)),
        gt: (c: string, v: any) => where(c, (x) => x !== null && x > v),
        gte: (c: string, v: any) => where(c, (x) => x !== null && x >= v),
        lt: (c: string, v: any) => where(c, (x) => x !== null && x < v),
        not: (c: string, _op: string, v: any) => where(c, (x) => x !== v),
        order: (c: string) => ((sortBy ??= c), b),
        limit: (n: number) => ((limit = Math.min(limit, n)), b),
        then(resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) {
          const run = () => {
            reads.push(table);
            if (opts.fail?.includes(table)) return { data: null, error: { message: "boom" }, count: null };
            if (writing) return { data: [], error: null, count: null };
            try {
              const own = filters.filter((f) => !f.path.includes("."));
              for (const f of own) if (!has(table, f.path)) throw new Error(`filter ${table}.${f.path} does not exist`);
              let rows = (tables[table] ?? []).filter((r) => own.every((f) => f.test(r[f.path] ?? null)));
              if (sortBy) rows = [...rows].sort((x, y) => (x[sortBy!] < y[sortBy!] ? -1 : 1));
              const found = rows.map((r) => project(tables, table, r, select, filters)).filter((r) => r !== null);
              return { data: headOnly ? null : found.slice(0, limit), error: null, count: found.length };
            } catch (e) {
              return { data: null, error: { message: (e as Error).message }, count: null };
            }
          };
          return Promise.resolve(run()).then(resolve, reject);
        },
      };
      return b;
    },
  };
  return { db: db as any, reads };
}
