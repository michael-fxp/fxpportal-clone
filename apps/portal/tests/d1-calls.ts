/**
 * Issue #660: counts the D1 round trips code makes. The wrapper passes every call through to the real (local) database and records one entry per `first`, `all`,
 * `run` or `raw` of a statement, and one per `batch` however many statements it holds (D1 sends a batch in one request).
 */
export function countD1Calls(database: D1Database) {
  const calls: string[] = [];
  const real = new WeakMap<object, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const run = <T>(method: string, work: () => Promise<T>) => { calls.push(`${method} ${sql}`); return work(); };
    const wrapped = {
      bind: (...values: unknown[]) => wrap(statement.bind(...values), sql),
      first: (column?: string) => run("first", () => column === undefined ? statement.first() : statement.first(column)),
      all: () => run("all", () => statement.all()),
      run: () => run("run", () => statement.run()),
      raw: () => run("raw", () => statement.raw()),
    } as unknown as D1PreparedStatement;
    real.set(wrapped, statement);
    return wrapped;
  };
  const counted = new Proxy(database, {
    get(target, key) {
      if (key === "prepare") return (sql: string) => wrap(target.prepare(sql), sql);
      if (key === "batch") return (statements: D1PreparedStatement[]) => { calls.push(`batch of ${statements.length}`); return target.batch(statements.map(statement => real.get(statement) ?? statement)); };
      if (key === "exec" || key === "withSession") throw new Error(`countD1Calls does not count ${String(key)}`);
      const value = Reflect.get(target, key, target) as unknown;
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
  return { database: counted, calls };
}
