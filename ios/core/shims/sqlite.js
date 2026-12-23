// Node's SQLite, on top of the database Swift opens.
const run = (mode, sql, args = []) => { const r = JSON.parse(host.sql(mode, sql, JSON.stringify(args))); if (r.error) throw new Error(`Database: ${r.error}`); return r; };
export class DatabaseSync {
  exec(sql) { run('exec', sql); }
  prepare(sql) { return { all: (...a) => run('rows', sql, a).rows, get: (...a) => run('rows', sql, a).rows[0], run: (...a) => run('run', sql, a) }; }
  close() {}
}
