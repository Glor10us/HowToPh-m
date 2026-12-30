/** Dựng các dịch vụ dùng chung cho server tự chạy và các hàm trên Vercel. */
import { createAuth } from './auth.js';
import { createEngine } from './engine.js';
import { RoomService } from './rooms.js';
import { createStore } from './store.js';

/** Chỉ nạp trình điều khiển đang cần. */
async function openDatabase(database, options) {
  if (/^postgres(ql)?:/.test(database)) return (await import('./database/postgres.js')).openPostgres(database, options);
  return (await import('./database/sqlite.js')).openSqlite(database);
}

export async function createServices({ database, workers, onPool, ...roomOptions }) {
  const store = await createStore(await openDatabase(database, { onPool }));
  await store.deleteExpiredSessions();
  const engine = createEngine(workers);
  return {
    store,
    auth: createAuth(store),
    rooms: new RoomService({ store, engine, ...roomOptions }),
    async close() {
      await engine.close();
      await store.close();
    },
  };
}
