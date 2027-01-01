const crypto = require("crypto");
const sessions = new Map();
const HOUR = 3600000;
const { MAX_TRIES, LOCK_MINUTES } = require("./config");
const failures = new Map();

exports.hash_password = (password) => {
  const value = String(password);
  if (value.length < 8 || value.length > 200) throw new Error("Password must have 8 to 200 characters");
  const salt = crypto.randomBytes(16);
  return salt.toString("hex") + ":" + crypto.scryptSync(value, salt, 32).toString("hex");
};
exports.check_password = (password, stored) => {
  const [salt, hash] = String(stored).split(":");
  if (!salt || !hash || hash.length !== 64 || String(password).length > 200) return false;
  let f = failures.get(stored);
  if (!f || f.end < Date.now()) f = { count: 0, end: Date.now() + LOCK_MINUTES * 60000 };
  if (f.count >= MAX_TRIES) throw new Error("Too many attempts, try again later");
  const test = crypto.scryptSync(String(password), Buffer.from(salt, "hex"), 32);
  const good = crypto.timingSafeEqual(test, Buffer.from(hash, "hex"));
  if (good) failures.delete(stored);
  else { f.count++; failures.set(stored, f); }
  return good;
};
exports.session_create = (user) => {
  if (sessions.size >= 10000) sessions.clear();
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { user, end: Date.now() + HOUR });
  return token;
};
exports.session_user = (token) => {
  const s = sessions.get(token);
  return s && s.end > Date.now() ? s.user : null;
};
exports.session_end = (token) => sessions.delete(token);

const key = crypto.randomBytes(32);
const sign = (cookie) => crypto.createHmac("sha256", key).update(cookie).digest("hex");
exports.csrf_field = (req) => {
  const cookie = req.get("cookie");
  return cookie ? `<input type="hidden" name="csrf" value="${sign(cookie)}">` : "";
};
exports.csrf_check = (req) => {
  const cookie = req.get("cookie"), given = Buffer.from(String(req.get("form").get("csrf") ?? ""));
  if (!cookie) return false;
  const good = Buffer.from(sign(cookie));
  return given.length === good.length && crypto.timingSafeEqual(given, good);
};
