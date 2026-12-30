/** SQLite có sẵn trong Node: mọi thứ nằm trong một tệp, không cần cài thêm gì. */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const BUSY_MS = 5000;

/** Tham số trong câu lệnh viết $1, $2 như Postgres. */
const named = (params) => Object.fromEntries(params.map((value, index) => [`$${index + 1}`, value ?? null]));

export function openSqlite(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = ${BUSY_MS};`);

  const prepared = new Map();
  const prepare = (text) => {
    if (!prepared.has(text)) prepared.set(text, db.prepare(text));
    return prepared.get(text);
  };
  const direct = {
    query: async (text, params = []) => prepare(text).all(named(params)),
    execute: async (text, params = []) => Number(prepare(text).run(named(params)).changes),
  };

  // Chỉ có một kết nối, nên việc sau phải chờ giao dịch trước xong.
  let last = Promise.resolve();
  const inOrder = (work) => {
    const result = last.then(work);
    last = result.catch(() => {});
    return result;
  };

  return {
    idColumn: 'INTEGER PRIMARY KEY',
    lockRows: '',
    query: (text, params) => inOrder(() => direct.query(text, params)),
    execute: (text, params) => inOrder(() => direct.execute(text, params)),
    transaction: (work) =>
      inOrder(async () => {
        db.exec('BEGIN IMMEDIATE');
        try {
          const result = await work(direct);
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      }),
    createSchema: async (schema) => db.exec(schema),
    close: () => inOrder(() => db.close()),
  };
}
