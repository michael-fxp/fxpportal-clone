/**
 * A D1 handle that counts its queries, for a job that must stay inside a Worker's D1 limit (1,000 queries per invocation on Workers Paid; one `batch` counts as one query).
 * Each `first`, `all`, `run` or `raw` of a statement counts one, and each `batch` or `exec` of the handle counts one. `batch` takes the statements this handle prepared.
 */
export function countedDatabase(database: D1Database): { database: D1Database; used: () => number } {
  let used = 0;
  const originals = new WeakMap<object, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const wrapped = {
      bind: (...values: unknown[]) => wrap(statement.bind(...values)),
      first: (column?: string) => { used += 1; return column === undefined ? statement.first() : statement.first(column); },
      all: () => { used += 1; return statement.all(); },
      run: () => { used += 1; return statement.run(); },
      raw: (options?: { columnNames?: boolean }) => { used += 1; return statement.raw(options as { columnNames: true }); },
    } as unknown as D1PreparedStatement;
    originals.set(wrapped, statement);
    return wrapped;
  };
  const counted = {
    prepare: (query: string) => wrap(database.prepare(query)),
    batch: (statements: D1PreparedStatement[]) => { used += 1; return database.batch(statements.map(statement => originals.get(statement) ?? statement)); },
    exec: (query: string) => { used += 1; return database.exec(query); },
    dump: () => database.dump(),
    withSession: (...args: Parameters<D1Database["withSession"]>) => database.withSession(...args),
  } as unknown as D1Database;
  return { database: counted, used: () => used };
}
