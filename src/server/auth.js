/** Tài khoản, mật khẩu (scrypt) và phiên đăng nhập bằng cookie. */
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from './http.js';

const derive = promisify(scrypt);
const KEY_LENGTH = 32;
const COOKIE = 'a05_session';
const SESSION_DAYS = 60;
const DAY = 86_400_000;
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,18}[\p{L}\p{N}]$/u;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, KEY_LENGTH);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derive(password, salt, KEY_LENGTH), key);
}

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

function readCookie(request) {
  const pair = (request.headers.cookie ?? '').split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`));
  return pair?.slice(COOKIE.length + 1) ?? null;
}

function cookieHeader(request, value, maxAge) {
  const isSecure = request.headers['x-forwarded-proto'] === 'https' || request.socket.encrypted;
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isSecure ? '; Secure' : ''}`;
}

function cleanName(value) {
  const name = String(value ?? '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ');
  if (!NAME_PATTERN.test(name)) throw new HttpError(400, 'Tên cần 2–20 ký tự, gồm chữ, số, dấu cách, gạch hoặc chấm');
  return name;
}

function checkPassword(value) {
  if (typeof value !== 'string' || value.length < MIN_PASSWORD || value.length > MAX_PASSWORD) {
    throw new HttpError(400, `Mật khẩu cần ít nhất ${MIN_PASSWORD} ký tự`);
  }
  return value;
}

export function createAuth(store) {
  /** Mở phiên mới và trả về header đặt cookie. */
  const openSession = async (request, user) => {
    const token = randomBytes(32).toString('base64url');
    await store.createSession(hashToken(token), user.id, Date.now() + SESSION_DAYS * DAY);
    return { 'Set-Cookie': cookieHeader(request, token, (SESSION_DAYS * DAY) / 1000) };
  };

  return {
    async userOf(request) {
      const token = readCookie(request);
      return token ? store.findSessionUser(hashToken(token)) : null;
    },

    async enterAsGuest(request, { name }) {
      const user = await store.createUser({ name: name ? cleanName(name) : `Khách ${randomInt(1000, 10000)}` });
      return { user, headers: await openSession(request, user) };
    },

    async register(request, currentUser, { name, password }) {
      const wanted = cleanName(name);
      const hash = await hashPassword(checkPassword(password));
      const taken = new HttpError(409, 'Tên này đã có người dùng');
      if (await store.findUserByName(wanted)) throw taken;
      if (currentUser && !currentUser.password) {
        return { user: await store.registerGuest(currentUser.id, wanted, hash), headers: {} };
      }
      const user = await store.createUser({ name: wanted, password: hash });
      if (!user) throw taken;
      return { user, headers: await openSession(request, user) };
    },

    async login(request, { name, password }) {
      const user = await store.findUserByName(String(name ?? '').trim());
      const isValid =
        user &&
        typeof password === 'string' &&
        password.length <= MAX_PASSWORD &&
        (await verifyPassword(password, user.password));
      if (!isValid) throw new HttpError(401, 'Sai tên hoặc mật khẩu');
      return { user, headers: await openSession(request, user) };
    },

    async logout(request) {
      const token = readCookie(request);
      if (token) await store.deleteSession(hashToken(token));
      return { 'Set-Cookie': cookieHeader(request, '', 0) };
    },
  };
}
