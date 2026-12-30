/**
 * Mọi thứ cần lưu: người chơi, phiên đăng nhập, ván đã đánh và bàn đang mở.
 * Các câu lệnh ở đây chạy được trên cả SQLite lẫn Postgres, phần khác nhau nằm trong database/.
 */
import { START_ELO } from '../shared/elo.js';
import { Room } from '../game/room.js';

const schemaFor = (idColumn) => `
  CREATE TABLE IF NOT EXISTS users (
    id ${idColumn},
    name TEXT NOT NULL,
    name_key TEXT UNIQUE,
    password TEXT,
    elo INTEGER NOT NULL DEFAULT ${START_ELO},
    created_at BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    expires_at BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY,
    created_at BIGINT NOT NULL,
    mode TEXT NOT NULL,
    players TEXT NOT NULL,
    record TEXT NOT NULL,
    result TEXT NOT NULL,
    analysis TEXT
  );
  CREATE TABLE IF NOT EXISTS results (
    game_id TEXT NOT NULL REFERENCES games(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    seat INTEGER NOT NULL,
    created_at BIGINT NOT NULL,
    rated INTEGER NOT NULL,
    place INTEGER NOT NULL,
    delta INTEGER NOT NULL,
    is_u INTEGER NOT NULL,
    is_mom INTEGER NOT NULL,
    elo_after INTEGER NOT NULL,
    accuracy DOUBLE PRECISION,
    PRIMARY KEY (game_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS results_by_user ON results (user_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS rooms (
    code TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    is_public INTEGER NOT NULL,
    seen_at BIGINT NOT NULL,
    state TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS room_users (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    code TEXT NOT NULL
  );
`;

const STATS = `
  COUNT(*) AS games,
  COUNT(*) FILTER (WHERE r.rated = 1) AS "ratedGames",
  COUNT(*) FILTER (WHERE r.place = 1) AS wins,
  COUNT(*) FILTER (WHERE r.is_u = 1) AS us,
  COUNT(*) FILTER (WHERE r.is_mom = 1) AS moms,
  COALESCE(SUM(r.delta), 0) AS points,
  AVG(r.accuracy) AS accuracy
`;

const nameKey = (name) => name.normalize('NFC').toLocaleLowerCase('vi');

/** Danh sách "$2, $3, $4" cho mệnh đề IN, bắt đầu từ tham số thứ `first`. */
const placeholders = (values, first = 1) => values.map((_, index) => `$${first + index}`).join(', ');

const parseGame = (row) =>
  row && {
    id: row.id,
    createdAt: row.created_at,
    mode: row.mode,
    players: JSON.parse(row.players),
    record: JSON.parse(row.record),
    result: JSON.parse(row.result),
    analysis: row.analysis ? JSON.parse(row.analysis) : null,
  };

const parseRoom = ({ version, state }) => ({ version, room: new Room(JSON.parse(state)) });

/** Kết quả của từng người chơi thật trong ván. */
function resultsOf({ mode, players, result }) {
  return players.flatMap(({ userId, eloAfter }, seat) => {
    if (userId === null) return [];
    const { place, isMom } = result.standings.find((entry) => entry.seat === seat);
    const isU = result.kind === 'u' && result.winner === seat;
    return [{ userId, seat, eloAfter, place, isMom, isU, isRated: mode === 'rated', delta: result.delta[seat] }];
  });
}

async function insertGame(tx, game, createdAt) {
  const { id, mode, players, record, result } = game;
  const added = await tx.execute(
    `INSERT INTO games (id, created_at, mode, players, record, result)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING`,
    [id, createdAt, mode, JSON.stringify(players), JSON.stringify(record), JSON.stringify(result)],
  );
  if (added === 0) return false;
  for (const entry of resultsOf(game)) {
    await tx.execute(
      `INSERT INTO results (game_id, user_id, seat, created_at, rated, place, delta, is_u, is_mom, elo_after)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        id,
        entry.userId,
        entry.seat,
        createdAt,
        Number(entry.isRated),
        entry.place,
        entry.delta,
        Number(entry.isU),
        Number(entry.isMom),
        entry.eloAfter,
      ],
    );
    if (entry.isRated) await tx.execute('UPDATE users SET elo = $1 WHERE id = $2', [entry.eloAfter, entry.userId]);
  }
  return true;
}

const updateRoom = (tx, room, version) =>
  tx.execute('UPDATE rooms SET version = version + 1, seen_at = $1, state = $2 WHERE code = $3 AND version = $4', [
    Date.now(),
    JSON.stringify(room.data),
    room.code,
    version,
  ]);

/** Ghi lại ai đang ngồi ở bàn nào. Mỗi người chỉ ngồi một bàn. */
async function updateSeating(tx, room) {
  const ids = room.presentIds;
  const others = ids.length ? ` AND user_id NOT IN (${placeholders(ids, 2)})` : '';
  await tx.execute(`DELETE FROM room_users WHERE code = $1${others}`, [room.code, ...ids]);
  for (const id of ids) {
    await tx.execute(
      'INSERT INTO room_users (user_id, code) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET code = excluded.code',
      [id, room.code],
    );
  }
}

/** `db` là kết quả của openSqlite hoặc openPostgres. */
export async function createStore(db) {
  await db.createSchema(schemaFor(db.idColumn));
  const first = async (text, params) => (await db.query(text, params))[0] ?? null;

  return {
    close: () => db.close(),

    // ---- Người chơi ---------------------------------------------------

    /** Trả về `null` nếu tên đã có người dùng. */
    createUser: ({ name, password = null }) =>
      first(
        `INSERT INTO users (name, name_key, password, created_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (name_key) DO NOTHING RETURNING *`,
        [name, password && nameKey(name), password, Date.now()],
      ),
    findUser: (id) => first('SELECT * FROM users WHERE id = $1', [id]),
    findUserByName: (name) => first('SELECT * FROM users WHERE name_key = $1', [nameKey(name)]),
    /** Biến tài khoản khách thành tài khoản có mật khẩu, giữ nguyên Elo và lịch sử. */
    registerGuest: (id, name, password) =>
      first('UPDATE users SET name = $1, name_key = $2, password = $3 WHERE id = $4 RETURNING *', [
        name,
        nameKey(name),
        password,
        id,
      ]),

    createSession: (token, userId, expiresAt) =>
      db.execute('INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)', [token, userId, expiresAt]),
    findSessionUser: (token) =>
      first('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1 AND s.expires_at > $2', [
        token,
        Date.now(),
      ]),
    deleteSession: (token) => db.execute('DELETE FROM sessions WHERE token = $1', [token]),
    deleteExpiredSessions: () => db.execute('DELETE FROM sessions WHERE expires_at <= $1', [Date.now()]),

    // ---- Ván đã đánh --------------------------------------------------

    findGame: async (id) => parseGame(await first('SELECT * FROM games WHERE id = $1', [id])),
    /** Lưu một ván không tính Elo. Gửi lại cùng một ván thì bỏ qua. */
    addGame: (game, createdAt) => db.transaction((tx) => insertGame(tx, game, createdAt)),
    /** Chỉ nhận bản phân tích đầu tiên của mỗi ván. */
    saveAnalysis: (id, analysis) =>
      db.transaction(async (tx) => {
        const text = JSON.stringify(analysis);
        if (!(await tx.execute('UPDATE games SET analysis = $1 WHERE id = $2 AND analysis IS NULL', [text, id])))
          return;
        for (const [seat, accuracy] of analysis.accuracy.entries())
          await tx.execute('UPDATE results SET accuracy = $1 WHERE game_id = $2 AND seat = $3', [accuracy, id, seat]);
      }),

    statsOf: (userId) => first(`SELECT ${STATS} FROM results r WHERE r.user_id = $1`, [userId]),
    async recentGames(userId, limit) {
      const rows = await db.query(
        `SELECT r.game_id AS id, r.created_at AS "createdAt", r.seat, r.place, r.delta, r.is_u AS "isU",
                r.is_mom AS "isMom", r.accuracy, g.mode, g.players
         FROM results r JOIN games g ON g.id = r.game_id
         WHERE r.user_id = $1 ORDER BY r.created_at DESC LIMIT $2`,
        [userId, limit],
      );
      return rows.map((row) => ({
        ...row,
        isU: row.isU === 1,
        isMom: row.isMom === 1,
        players: JSON.parse(row.players).map(({ name, level }) => ({ name, level })),
      }));
    },
    async eloHistory(userId, limit) {
      const rows = await db.query(
        `SELECT elo_after AS elo, created_at AS at FROM results
         WHERE user_id = $1 AND rated = 1 ORDER BY created_at DESC LIMIT $2`,
        [userId, limit],
      );
      return rows.reverse();
    },
    /** Chỉ tính các ván có Elo, vì ván luyện tập do trình duyệt tự gửi lên. */
    leaderboard: (limit) =>
      db.query(
        `SELECT u.id, u.name, u.elo, ${STATS} FROM users u JOIN results r ON r.user_id = u.id AND r.rated = 1
         WHERE u.password IS NOT NULL GROUP BY u.id ORDER BY u.elo DESC, wins DESC LIMIT $1`,
        [limit],
      ),

    // ---- Bàn đang mở --------------------------------------------------

    /** Trả về false nếu mã bàn đã có người dùng. */
    addRoom: (room) =>
      db.transaction(async (tx) => {
        const added = await tx.execute(
          `INSERT INTO rooms (code, version, is_public, seen_at, state) VALUES ($1, 1, $2, $3, $4)
           ON CONFLICT (code) DO NOTHING`,
          [room.code, Number(room.data.isPublic), Date.now(), JSON.stringify(room.data)],
        );
        if (added) await updateSeating(tx, room);
        return added === 1;
      }),
    /** Trả về { version, room } hoặc `null`. */
    async findRoom(code) {
      const row = await first('SELECT version, state FROM rooms WHERE code = $1', [code]);
      return row && parseRoom(row);
    },
    /** Ghi bàn nếu chưa ai ghi sau `version`. Trả về false nếu đã có người ghi trước. */
    saveRoom(room, version, { isSeatingChanged }) {
      if (!isSeatingChanged) return updateRoom(db, room, version).then((count) => count === 1);
      return db.transaction(async (tx) => {
        if (!(await updateRoom(tx, room, version))) return false;
        await updateSeating(tx, room);
        return true;
      });
    },
    /** Như `saveRoom`, cho bàn vừa hết ván: chốt điểm theo Elo mới nhất và lưu ván trong cùng một giao dịch. */
    async settleRoom(room, version) {
      const ids = room.data.game.players.map((id) => room.data.members[id].userId).filter(Boolean);
      const isStale = new Error('Bàn đã đổi trong lúc chốt ván');
      try {
        await db.transaction(async (tx) => {
          const ratings = await tx.query(
            `SELECT id, elo, (SELECT COUNT(*) FROM results WHERE user_id = users.id AND rated = 1) AS games
             FROM users WHERE id IN (${placeholders(ids)}) ORDER BY id ${db.lockRows}`,
            ids,
          );
          const game = room.settle(new Map(ratings.map((row) => [row.id, row])));
          if (!(await updateRoom(tx, room, version))) throw isStale;
          await updateSeating(tx, room);
          await insertGame(tx, game, Date.now());
        });
        return true;
      } catch (error) {
        if (error === isStale) return false;
        throw error;
      }
    },
    deleteRoom: (code) =>
      db.transaction(async (tx) => {
        await tx.execute('DELETE FROM room_users WHERE code = $1', [code]);
        await tx.execute('DELETE FROM rooms WHERE code = $1', [code]);
      }),

    async roomCodeOf(userId) {
      const row = await first('SELECT r.code FROM room_users u JOIN rooms r ON r.code = u.code WHERE u.user_id = $1', [
        userId,
      ]);
      return row?.code ?? null;
    },
    async publicRooms(seenAfter, limit) {
      const rows = await db.query(
        'SELECT version, state FROM rooms WHERE is_public = 1 AND seen_at > $1 ORDER BY seen_at DESC LIMIT $2',
        [seenAfter, limit],
      );
      return rows.map((row) => parseRoom(row).room);
    },
    /** Phiên bản hiện tại của các bàn: Map từ mã bàn tới số phiên bản. */
    async roomVersions(codes) {
      const rows = await db.query(`SELECT code, version FROM rooms WHERE code IN (${placeholders(codes)})`, codes);
      return new Map(rows.map(({ code, version }) => [code, version]));
    },
    touchRooms: (codes, now) =>
      db.execute(`UPDATE rooms SET seen_at = $1 WHERE code IN (${placeholders(codes, 2)})`, [now, ...codes]),
    async abandonedRooms(seenBefore, limit) {
      const rows = await db.query('SELECT code FROM rooms WHERE seen_at < $1 LIMIT $2', [seenBefore, limit]);
      return rows.map(({ code }) => code);
    },
  };
}
