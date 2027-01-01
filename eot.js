#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const VERSION = "0.1.2";
const arg = process.argv[2];
if (arg === "update") {
  const link = "https://github.com/G-55EOT/g55eot/archive/refs/heads/main.tar.gz";
  require("child_process").spawnSync("npm install -g " + link, { shell: true, stdio: "inherit" });
  return;
}
if (arg === "check") { require("./src/tools").check(process.argv[3]); return; }
if (arg === "exercise") { require("./src/tools").exercise(process.argv[3], process.argv[4]); return; }
if (arg === "help") { require("./src/tools").help(process.argv[3]); return; }
if (arg === "doctor") { require("./src/tools").doctor(); return; }
if (arg === "add") { require("./src/add")(process.argv[3]); return; }
if (arg === "test" || arg === "format") { require("./src/tools")[arg](process.argv[3]); return; }
if (arg === "watch") { require("./src/watch")(process.argv[3]); return; }
if (arg === "--help") { console.log("Usage: g55eot [file.eot | console | new <name> | watch <file.eot> | test | format <file.eot> | add <url> | debug <file.eot> | doctor | update | help <tool> | check <file> | coverage <file> | --version | --help] \n\nHello, feel free to join our official discord server to get updated about updates : https://discord.gg/UeyNcx2jTJ"); process.exit(0); }
if (arg === "--version") { console.log("EOT " + VERSION); process.exit(0); }
if (arg === "new") {
  const name = path.basename(process.argv[3] || "main", ".eot") + ".eot";
  try { fs.writeFileSync(name, 'show "Hello from EOT"\n', { flag: "wx" }); console.log("Created " + name); }
  catch { console.log("Cannot create " + name + " (does it already exist?)"); }
  process.exit(0);
}
const DEBUG = arg === "debug", COVER = arg === "coverage";
const covered = new Set();
const file = path.resolve(DEBUG ? process.argv[3] || "main.eot" : COVER ? process.argv[3] || "main.eot" : arg && arg !== "console" ? arg : fs.existsSync("main.eot") ? "main.eot" : "site.eot");
const ROOT = fs.realpathSync(path.dirname(file));
const TIME_LIMIT = Number(process.env.EOT_TIME_LIMIT) || 0;
const { MAX_STEPS, MAX_DEPTH, MAX_SIZE } = require("./src/config");
const { safeFetch: fetchSafe } = require("./src/net");
let restricted = 0;
const BROWSER = Boolean(process.env.EOT_BROWSER);
const safeFetch = async (link) => { allow("web"); return fetchSafe(link); };

// ---------- Input ----------
const queue = [];
let waiting = null, closed = false;
const rl = require("readline").createInterface({ input: process.stdin });
rl.on("line", (l) => (waiting ? (waiting(l), (waiting = null)) : queue.push(l)));
rl.on("close", () => { closed = true; if (waiting) waiting(null); });
const read = () => queue.length ? Promise.resolve(queue.shift())
  : closed ? Promise.resolve(null) : new Promise((r) => (waiting = r));

const { lex, parse, suggest, format } = require("./src/lang");

// ---------- Security helpers ----------
function allow(what) {
  if (restricted && !process.env.EOT_TRUST_MODULES) throw new Error(`Downloaded libraries cannot use ${what}`);
  if ((process.env.EOT_DENY || "").split(",").includes(what)) throw new Error("Permission denied: " + what);
}
function safePath(name, extensions) {
  allow("files");
  const full = path.resolve(ROOT, String(name));
  const real = fs.existsSync(full) ? fs.realpathSync(full)
    : path.join(fs.realpathSync(path.dirname(full)), path.basename(full));
  if (!real.startsWith(ROOT + path.sep)) throw new Error("File outside the project folder");
  if (!extensions.includes(path.extname(real))) throw new Error("Allowed files: " + extensions.join(" "));
  if (fs.existsSync(real) && fs.statSync(real).size > MAX_SIZE) throw new Error("File too big");
  return real;
}
// Data kept by save() and load()
function store() {
  const file = safePath("eot-data.json", [".json"]);
  const toMap = (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? new Map(Object.entries(v)) : v);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8"), toMap) : new Map();
}

// ---------- Interpreter ----------
const globals = new Map(), funcs = new Map(), imported = new Set();
let started = Date.now(), steps = 0, depth = 0, server = null, inRequest = false, chain = Promise.resolve(), domain = "localhost";
const pages = new Map(), assets = new Map(), commands = new Map();
const BREAK = { kind: "break" }, CONTINUE = { kind: "continue" };

const check = (v) => {
  if ((typeof v === "string" || Array.isArray(v)) && v.length > MAX_SIZE) throw new Error("Value too big");
  return v;
};
const num = (v) => {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error("Expected a number");
  return v;
};
const text = (v) => v?.fn ? "[function]" : typeof v === "object"
  ? JSON.stringify(v, (_, x) => (x instanceof Map ? Object.fromEntries(x) : x)) : String(v);

const builtins = {
  len: (v) => (v instanceof Map ? v.size : v.length),
  upper: (s) => text(s).toUpperCase(),
  lower: (s) => text(s).toLowerCase(),
  split: (s, sep) => text(s).split(text(sep)),
  join: (l, sep) => l.map(text).join(text(sep)),
  round: (n) => Math.round(num(n)),
  sqrt: (n) => num(Math.sqrt(num(n))),
  min: (...n) => Math.min(...n.map(num)),
  max: (...n) => Math.max(...n.map(num)),
  push: (l, v) => { l.push(v); return check(l); },
  get: (box, key, fallback = null) => (box instanceof Map ? (box.has(text(key)) ? box.get(text(key)) : fallback) : box.at(num(key)) ?? fallback),
  save: (key, v) => {
    const data = store(); data.set(text(key), v);
    const json = text(data);
    if (json.length > MAX_SIZE) throw new Error("Saved data is too big");
    const target = safePath("eot-data.json", [".json"]);
    const temp = target + "." + process.pid + ".tmp";
    fs.writeFileSync(temp, json, { flag: "wx" });
    fs.renameSync(temp, target);
    return true;
  },
  load: (key, fallback = null) => { const data = store(); return data.has(text(key)) ? data.get(text(key)) : fallback; },
  assert: (ok, message = "Assertion failed") => { if (!ok) throw new Error(text(message)); return true; },
  ...require("./src/auth"),
  slice: (box, start, end) => {
    if (!Array.isArray(box) && typeof box !== "string") throw new Error("slice needs a list or a text");
    return box.slice(num(start), end === undefined ? undefined : num(end));
  },
  format_date: (value, pattern = "DD/MM/YYYY") => {
    const d = new Date(text(value));
    if (Number.isNaN(d.getTime())) throw new Error("Bad date");
    const two = (n) => String(n).padStart(2, "0");
    const parts = { YYYY: d.getFullYear(), MM: two(d.getMonth() + 1), DD: two(d.getDate()), HH: two(d.getHours()), mm: two(d.getMinutes()), ss: two(d.getSeconds()) };
    return text(pattern).replace(/YYYY|MM|DD|HH|mm|ss/g, (k) => parts[k]);
  },
  await_all: (links) => {
    if (!Array.isArray(links) || links.length > 10) throw new Error("await_all needs a list of 10 links at most");
    return Promise.all(links.map(safeFetch));
  },
  matches: (s, p) => regex(s, p, false),
  find_all: (s, p) => regex(s, p, true),
  parse_csv: (s, separator) => parseCsv(s, separator),
  seed: (n) => {
    let state = num(n) >>> 0;
    rand = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let x = Math.imul(state ^ (state >>> 15), state | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    return true;
  },
  clock: () => Math.round(performance.now()),
  sum: (l) => l.reduce((total, x) => total + num(x), 0),
  unique: (l) => [...new Set(l)],
  shuffle: (l) => {
    const out = [...l];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  },
  pick: (l) => (l.length ? l[Math.floor(rand() * l.length)] : null),
  pad: (v, size, fill = " ") => {
    if (num(size) > MAX_SIZE) throw new Error("Value too big");
    return text(v).padStart(size, text(fill));
  },
  starts_with: (s, part) => text(s).startsWith(text(part)),
  ends_with: (s, part) => text(s).endsWith(text(part)),
  add_days: (date, days) => {
    const d = new Date(text(date));
    d.setDate(d.getDate() + num(days));
    if (Number.isNaN(d.getTime())) throw new Error("Bad date");
    return d.toISOString();
  },
  env: (name) => (allow("secrets"), process.env["EOT_PUBLIC_" + text(name).toUpperCase()] ?? ""),
  write_csv: (file, rows) => {
    // A leading quote stops spreadsheets from running a cell as a formula
    const cell = (x) => {
      let s = text(x);
      if (typeof x === "string" && /^[=+\-@]/.test(s)) s = "'" + s;
      return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    };
    fs.writeFileSync(safePath(file, [".csv"]), check(rows.map((r) => r.map(cell).join(",")).join("\n")));
    return true;
  },
  secure_password: (size = 16) => {
    if (!Number.isInteger(size) || size < 8 || size > 100) throw new Error("Password size: 8 to 100");
    const source = globalThis.crypto ?? require("crypto").webcrypto;
    const chars = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!?#%+-";
    const limit = 256 - (256 % chars.length), byte = new Uint8Array(1);
    let out = "";
    while (out.length < size) { source.getRandomValues(byte); if (byte[0] < limit) out += chars[byte[0] % chars.length]; }
    return out;
  },
  keys: (d) => [...d.keys()],
  read: (f) => fs.readFileSync(safePath(f, [".txt", ".json", ".csv"]), "utf8"),
  fetch: safeFetch,
  secret: (name) => (allow("secrets"), process.env)["EOT_" + text(name).toUpperCase()] ?? "",
  discord: async (message) => {
    allow("discord");
    const url = process.env.DISCORD_WEBHOOK || "";
    if (!url.startsWith("https://discord.com/api/webhooks/")) throw new Error("Set the DISCORD_WEBHOOK variable first");
    const res = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: text(message).slice(0, 2000), allowed_mentions: { parse: [] } }),
    });
    return res.ok;
  },
  replace: (s, a, b) => check(text(s).replaceAll(text(a), () => text(b))),
  contains: (box, v) => (box instanceof Map ? box.has(text(v)) : box.includes(v)),
  trim: (s) => text(s).trim(),
  sort: (l) => [...l].sort((a, b) => (typeof a === "number" && typeof b === "number" ? a - b : text(a).localeCompare(text(b)))),
  reverse: (l) => [...l].reverse(),
  remove: (l, i) => l.splice(position(l, i), 1)[0],
  number: (v) => num(Number(v)),
  type: (v) => v === null ? "null" : Array.isArray(v) ? "list" : v instanceof Map ? "dictionary" : typeof v === "string" ? "text" : typeof v,
  now: () => new Date().toISOString(),
  between: (a, b) => Math.floor(rand() * (num(b) - num(a) + 1)) + a,
  range: (a, b) => {
    const size = num(b) - num(a) + 1;
    if (size > MAX_SIZE) throw new Error("Value too big");
    return Array.from({ length: Math.max(0, size) }, (_, i) => a + i);
  },
  to_json: (v) => text(v),
  from_json: (s) => JSON.parse(text(s), (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? new Map(Object.entries(v)) : v)),
  escape: (s) => text(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]),
  domain_name: (d) => {
    if (d !== undefined) {
      if (!/^[a-z0-9.-]+$/i.test(d)) throw new Error("Bad domain name");
      domain = d.toLowerCase();
    }
    return domain;
  },
};

const TEXT_METHODS = "len upper lower split trim replace contains starts_with ends_with pad matches find_all".split(" ");
const LIST_METHODS = "len push sort reverse remove contains join slice sum unique shuffle pick map filter find".split(" ");
const ARITY = Object.fromEntries("len:1 upper:1 lower:1 split:2 join:2 round:1 sqrt:1 push:2 keys:1 read:1 fetch:1 escape:1 replace:3 contains:2 trim:1 sort:1 reverse:1 remove:2 number:1 type:1 now:0 between:2 range:2 to_json:1 from_json:1 secret:1 discord:1 matches:2 find_all:2 seed:1 clock:0 await_all:1 sum:1 unique:1 shuffle:1 pick:1 starts_with:2 ends_with:2 add_days:2 env:1 write_csv:2"
  .split(" ").map((x) => { const [name, count] = x.split(":"); return [name, [Number(count), Number(count)]]; }));
function guard(box, key, from) {
  if (owners.has(box) && String(key).startsWith("_") && from.name !== "self") throw new Error(`${key} is private`);
}
function position(box, i) {
  if (!(box instanceof Map) && i < 0) i += box?.length;
  if (box instanceof Map) return String(i);
  if ((Array.isArray(box) || typeof box === "string") && Number.isInteger(i) && i >= 0 && i < box.length) return i;
  throw new Error("Bad index: " + text(i));
}

// Fast path: constants, variables and number maths need no "await"
const MISS = Symbol("miss");
function quick(n, scope) {
  if (n.op === "lit") return n.v;
  if (n.op === "var") return scope.has(n.name) ? scope.get(n.name) : MISS;
  if (n.op !== "bin") return MISS;
  const a = quick(n.a, scope), b = quick(n.b, scope);
  if (typeof a !== "number" || typeof b !== "number") return MISS;
  const r = n.o === "+" ? a + b : n.o === "-" ? a - b : n.o === "*" ? a * b : n.o === "<" ? a < b : n.o === ">" ? a > b : MISS;
  return typeof r === "number" && !Number.isFinite(r) ? MISS : r;
}
async function value(n, scope) {
  if (BROWSER && steps % 500 === 0) await new Promise((r) => setTimeout(r));
  if (globalThis.EOT_STOP) throw new Error("Stopped");
  const fast = quick(n, scope);
  if (fast !== MISS && ++steps <= MAX_STEPS) return fast;
  if (++steps > MAX_STEPS) throw new Error("Program too long (infinite loop?)");
  if (steps % 1000 === 0 && process.memoryUsage().heapUsed > (Number(process.env.EOT_MEMORY_MB) || 200) * 1048576)
    throw new Error("Memory limit reached");
  if (TIME_LIMIT && Date.now() - started > TIME_LIMIT * 1000) throw new Error("Time limit reached");
  if (n.op === "lit") return n.v;
  if (n.op === "var" && scope.has(n.name)) return scope.get(n.name);
  const v = (x) => value(x, scope);
  const all = async (xs) => { const out = []; for (const x of xs) out.push(await v(x)); return out; };
  switch (n.op) {
    case "lit": return n.v;
    case "var": {
      if (scope.has(n.name)) return scope.get(n.name);
      if (globals.has(n.name)) return globals.get(n.name);
      throw new Error("Unknown variable: " + n.name + suggest(n.name, [...scope.keys(), ...globals.keys()]));
    }
    case "template": return check((await all(n.parts)).map(text).join(""));
    case "lambda": return { fn: n, closure: scope };
    case "new": {
      const methods = classes.get(n.name);
      if (!methods) throw new Error("Unknown class: " + n.name);
      const object = new Map();
      owners.set(object, methods);
      if (methods.has("init")) await invoke(methods.get("init"), await all(n.args), "init", new Map([["self", object]]));
      return object;
    }
    case "method": {
      const object = await v(n.a);
      if (typeof object === "string" || Array.isArray(object)) {
        const allowed = typeof object === "string" ? TEXT_METHODS : LIST_METHODS;
        if (!allowed.includes(n.name)) throw new Error("Unknown method: " + n.name + suggest(n.name, allowed));
        return value({ op: "call", name: n.name, args: [{ op: "lit", v: object }, ...n.args] }, scope);
      }
      const own = object instanceof Map ? object.get(n.name) : null;
      const method = owners.get(object)?.get(n.name);
      if (!method && !own?.fn) throw new Error("Unknown method: " + n.name);
      return method ? invoke(method, await all(n.args), n.name, new Map([["self", object]])) : callFunc(own, await all(n.args));
    }
    case "pick": return v((await v(n.a)) ? n.yes : n.no);
    case "super": {
      const method = scope.get("super")?.get(n.name);
      if (!method) throw new Error("No parent method: " + n.name);
      return invoke(method, await all(n.args), n.name, [["self", scope.get("self")]]);
    }
    case "named": return new Named(n.name, await v(n.a));
    case "safe": {
      const box = await v(n.a);
      return box instanceof Map ? box.get(n.name) ?? null : null;
    }
    case "neg": return -num(await v(n.a));
    case "not": return !(await v(n.a));
    case "random": return Math.floor(rand() * num(await v(n.a))) + 1;
    case "list": return all(n.items);
    case "dict": {
      const d = new Map();
      for (const [k, x] of n.items) d.set(String(await v(k)), await v(x));
      return d;
    }
    case "index": {
      const box = await v(n.a), i = position(box, await v(n.i));
      guard(box, i, n.a);
      if (box instanceof Map && !box.has(i)) throw new Error("Unknown key: " + i);
      return box instanceof Map ? box.get(i) : box[i];
    }
    case "bin": {
      const a = await v(n.a);
      if (n.o === "??") return a ?? v(n.b);
      if (n.o === "in") return builtins.contains(await v(n.b), a);
      if (n.o === "and") return Boolean(a && (await v(n.b)));
      if (n.o === "or") return Boolean(a || (await v(n.b)));
      const b = await v(n.b);
      if (n.o === "==") return a === b;
      if (n.o === "!=") return a !== b;
      if (n.o === "+") return check(typeof a === "string" || typeof b === "string" ? text(a) + text(b) : num(a) + num(b));
      if (n.o === "<") return a < b;
      if (n.o === ">") return a > b;
      if (n.o === "<=") return a <= b;
      if (n.o === ">=") return a >= b;
      num(a); num(b);
      if (n.o === "//") return num(Math.floor(num(a) / num(b)));
      if (n.o === "..") return builtins.range(num(a), num(b));
      if (n.o === "**") return num(a ** b);
      return num(n.o === "-" ? a - b : n.o === "*" ? a * b : n.o === "/" ? a / b : a % b);
    }
    case "call": {
      const args = await all(n.args);
      const key = n.name.toLowerCase() === "domain_name" ? "domain_name" : n.name;
      if (Object.hasOwn(builtins, key)) {
        const [low, high] = ARITY[key] || [0, 99];
        if (args.length < low || args.length > high) throw new Error(`${key} needs ${low === high ? low : `${low} to ${high}`} value(s)`);
        if (args.some((a) => a instanceof Named)) throw new Error(`${key} does not take named values`);
        return builtins[key](...args);
      }
      if (n.name === "find") {
        for (const item of args[0]) if (await callFunc(args[1], [item])) return item;
        return null;
      }
      if (n.name === "map" || n.name === "filter") {
        const out = [];
        for (const item of args[0]) {
          const result = await callFunc(args[1], [item]);
          if (n.name === "map") out.push(result);
          else if (result) out.push(item);
        }
        return out;
      }
      const held = scope.get(n.name) ?? globals.get(n.name);
      return callFunc(held?.fn ? held : n.name, args);
    }
  }
}

let rand = Math.random;
function regex(input, pattern, all) {
  const s = text(input), p = text(pattern);
  if (s.length > 10000 || p.length > 200) throw new Error("Text or pattern too long for a regular expression");
  const found = require("vm").runInNewContext(all ? "Array.from(s.matchAll(new RegExp(p, 'g')), (m) => m[0])" : "new RegExp(p).test(s)", { s, p }, { timeout: 100 });
  return all ? Array.from(found) : found;
}
function parseCsv(source, separator = ",") {
  const rows = [[""]];
  let quoted = false;
  const s = text(source).replace(/\r/g, "").replace(/\n$/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i], row = rows[rows.length - 1];
    if (quoted) {
      if (c !== '"') row[row.length - 1] += c;
      else if (s[i + 1] === '"') { row[row.length - 1] += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === separator) row.push("");
    else if (c === "\n") rows.push([""]);
    else row[row.length - 1] += c;
  }
  return rows;
}
const classes = new Map(), owners = new WeakMap();
class Scope extends Map {
  constructor(up) { super(); this.up = up; }
  has(k) { return super.has(k) || Boolean(this.up?.has(k)); }
  get(k) { return super.has(k) ? super.get(k) : this.up?.get(k); }
  set(k, v) { if (!super.has(k) && this.up?.has(k)) this.up.set(k, v); else super.set(k, v); return this; }
  local(k, v) { super.set(k, v); }
}
class Named { constructor(name, v) { this.name = name; this.v = v; } }
async function invoke(f, values, name, base = []) {
  const args = [];
  for (const a of values) {
    if (!(a instanceof Named)) { args.push(a); continue; }
    const at = f.params.findIndex((x) => x.name === a.name);
    if (at < 0 || args[at] !== undefined) throw new Error(`Bad named value: ${a.name}`);
    args[at] = a.v;
  }
  if (args.length > f.params.length || f.params.some((x, i) => args[i] === undefined && !x.def)) throw new Error(`Wrong number of values for ${name}`);
  f.params.forEach((x, i) => {
    if (x.type && args[i] !== undefined && builtins.type(args[i]?.fn ? () => 0 : args[i]) !== x.type) throw new Error(`${x.name} must be a ${x.type}`);
  });
  if (++depth > MAX_DEPTH) throw new Error("Too many nested calls");
  try {
    const frame = new Scope(base instanceof Map && base !== globals ? base : null);
    if (Array.isArray(base)) for (const [k, v] of base) frame.local(k, v);
    if (f.parent) frame.local("super", f.parent);
    for (const [i, x] of f.params.entries()) frame.local(x.name, args[i] !== undefined ? args[i] : await value(x.def, frame));
    if (f.untrusted) restricted++;
    let signal;
    try { signal = await run(f.body, frame); }
    catch (err) { (err.trace ||= []).push(name); throw err; }
    finally { if (f.untrusted) restricted--; }
    return signal?.kind === "return" ? signal.v : "";
  } finally { depth--; }
}
function callFunc(target, args) {
  if (target?.fn) return invoke(target.fn, args, "function", target.closure);
  const f = funcs.get(target);
  if (!f) throw new Error("Unknown function: " + target + suggest(String(target), [...funcs.keys(), ...Object.keys(builtins)]));
  return invoke(f, args, target);
}

const consts = new WeakMap();
function assign(scope, name, v) {
  if (consts.get(scope)?.has(name)) throw new Error("Cannot change the constant " + name);
  scope.set(name, v);
}

function untrust(node) {
  if (node instanceof Map) node.forEach(untrust);
  else if (node && typeof node === "object") {
    if (node.body) node.untrusted = true;
    Object.values(node).forEach(untrust);
  }
}
async function exec(n, scope) {
  const v = (x) => value(x, scope);
  switch (n.op) {
    case "show": console.log(text(await v(n.a))); break;
    case "expr": await v(n.a); break;
    case "set": {
      let x = await v(n.a);
      if (n.o !== "=") x = await value({ op: "bin", o: n.o.slice(0, -1), a: n.target, b: { op: "lit", v: x } }, scope);
      if (n.target.op === "var") assign(scope, n.target.name, x);
      else {
        const box = await v(n.target.a), i = await v(n.target.i);
        guard(box, i, n.target.a);
        if (box instanceof Map) box.set(String(i), x);
        else if (Array.isArray(box)) box[position(box, i)] = x;
        else throw new Error("Cannot change this value");
      }
      break;
    }
    case "ask": {
      if (inRequest) throw new Error("ask cannot be used inside a page");
      console.log(text(await v(n.a)));
      if (BROWSER) document.getElementById("answer").hidden = false;
      const answer = ((await read()) ?? "").trim();
      assign(scope, n.name, /^-?\d+(\.\d+)?$/.test(answer) ? Number(answer) : answer);
      break;
    }
    case "class": {
      if (n.parent && !classes.has(n.parent)) throw new Error("Unknown class: " + n.parent);
      const inherited = classes.get(n.parent);
      const own = [...n.methods].map(([k, f]) => [k, { ...f, parent: inherited }]);
      classes.set(n.name, new Map([...(inherited || []), ...own]));
      break;
    }
    case "switch": {
      const x = await v(n.a);
      for (const [values, body] of n.cases) for (const match of values) if ((await v(match)) === x) return run(body, scope);
      return run(n.other, scope);
    }
    case "const":
      assign(scope, n.name, await v(n.a));
      if (!consts.has(scope)) consts.set(scope, new Set());
      consts.get(scope).add(n.name);
      break;
    case "unpack": {
      const items = await v(n.a);
      if (!Array.isArray(items) || items.length !== n.names.length) throw new Error(`Expected ${n.names.length} values`);
      n.names.forEach((name, i) => assign(scope, name, items[i]));
      break;
    }
    case "pluck": {
      const box = await v(n.a);
      if (!(box instanceof Map)) throw new Error("Expected a dictionary");
      for (const name of n.names) assign(scope, name, box.get(name) ?? null);
      break;
    }
    case "enum":
      assign(scope, n.name, new Map(n.items.map((x) => [x, x])));
      if (!consts.has(scope)) consts.set(scope, new Set());
      consts.get(scope).add(n.name);
      break;
    case "throw": { const thrown = await v(n.a); throw Object.assign(new Error(text(thrown?.get?.("message") ?? thrown)), { thrown }); }
    case "if": return run((await v(n.a)) ? n.body : n.other, scope);
    case "repeat": case "while": case "for": {
      // "for each i in 1..n" counts without building a list
      let items = null, first = null, times = Infinity;
      if (n.op === "for" && n.a.op === "bin" && n.a.o === ".." && !n.second) {
        first = num(await v(n.a.a));
        times = Math.max(0, Math.floor(num(await v(n.a.b)) - first) + 1);
      } else if (n.op === "for") {
        const source = await v(n.a);
        items = source instanceof Map ? (n.second ? [...source] : [...source.keys()])
          : n.second ? [...source].map((x, i) => [i, x]) : source;
        times = items.length;
      } else if (n.op === "repeat") times = num(await v(n.a));
      if (n.op === "for" && !times && n.other) return run(n.other, scope);
      for (let i = 0; i < times; i++) {
        if (++steps > MAX_STEPS) throw new Error("Program too long (infinite loop?)");
        if (n.op === "while" && !(await v(n.a))) break;
        if (first !== null) assign(scope, n.name, first + i);
        else if (items && n.second) { assign(scope, n.name, items[i][0]); assign(scope, n.second, items[i][1]); }
        else if (items) assign(scope, n.name, items[i]);
        const signal = await run(n.body, scope);
        if (signal === BREAK) break;
        if (signal && signal !== CONTINUE) return signal;
      }
      break;
    }
    case "func": funcs.set(n.name, n); break;
    case "return": return { kind: "return", v: n.a ? await v(n.a) : "" };
    case "break": return BREAK;
    case "continue": return CONTINUE;
    case "try": {
      let signal;
      try { signal = await run(n.body, scope); }
      catch (err) {
        if (steps > MAX_STEPS) throw err;
        scope.set(n.name, err.thrown ?? err.message);
        signal = await run(n.other, scope);
      } finally {
        if (n.last) signal = (await run(n.last, scope)) ?? signal;
      }
      return signal;
    }
    case "wait": {
      const ms = Math.min(num(await v(n.a)), 60) * 1000;
      await new Promise((r) => setTimeout(r, ms));
      break;
    }
    case "write": {
      const target = safePath(await v(n.a), [".txt", ".json"]);
      fs.writeFileSync(target, check(text(await v(n.b))));
      break;
    }
    case "import": {
      const target = safePath(await v(n.a), [".eot"]);
      if (imported.has(target)) break;
      imported.add(target);
      const before = new Map(funcs), known = new Set(consts.get(globals));
      const tree = parse(fs.readFileSync(target, "utf8"));
      const downloaded = target.startsWith(path.join(ROOT, "eot_modules") + path.sep);
      if (downloaded) untrust(tree);
      if (downloaded) restricted++;
      try { await run(tree, globals); } finally { if (downloaded) restricted--; }
      if (n.as) {
        const module = new Map();
        for (const [k, f] of funcs) if (before.get(k) !== f) module.set(k, { fn: f, closure: module });
        for (const k of module.keys()) before.has(k) ? funcs.set(k, before.get(k)) : funcs.delete(k);
        for (const k of consts.get(globals) || []) if (!known.has(k)) module.set(k, globals.get(k));
        assign(scope, n.as, module);
      }
      break;
    }
    case "page": { const route = text(await v(n.a)); pages.set(route, await v(n.b)); break; }
    case "asset": {
      const route = text(await v(n.a));
      const file = safePath(await v(n.b), [".png", ".jpg", ".gif", ".webp"]);
      const ext = path.extname(file).slice(1);
      assets.set(route, { file, type: "image/" + (ext === "jpg" ? "jpeg" : ext) });
      break;
    }
    case "daily": {
      if (BROWSER) throw new Error("daily is not available in the browser");
      const at = text(await v(n.a));
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) throw new Error('daily needs a time like "09:00"');
      let done = "";
      setInterval(() => {
        const now = new Date(), day = now.toDateString();
        if (done === day || now.toTimeString().slice(0, 5) !== at) return;
        done = day;
        guarded(() => run(n.body, globals)).catch((e) => console.log("EOT error: " + e.message));
      }, 20000);
      break;
    }
    case "welcome": {
      const channel = text(await v(n.a));
      if (!/^\d{15,25}$/.test(channel)) throw new Error('welcome needs the channel ID as text');
      commands.welcome = { channel, message: text(await v(n.b)) };
      break;
    }
    case "every": {
      if (BROWSER) throw new Error("every is not available in the browser");
      const seconds = num(await v(n.a));
      if (seconds < 5 || seconds > 86400) throw new Error("every needs 5 to 86400 seconds");
      setInterval(() => guarded(() => run(n.body, globals)).catch((e) => console.log("EOT error: " + e.message)), seconds * 1000);
      break;
    }
    case "static": {
      allow("files");
      const route = text(await v(n.a)).replace(/\/$/, "");
      const dir = fs.realpathSync(path.resolve(ROOT, text(await v(n.b))));
      if (!dir.startsWith(ROOT + path.sep)) throw new Error("Folder outside the project folder");
      const types = { ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".css": "text/css", ".txt": "text/plain" };
      for (const name of fs.readdirSync(dir)) {
        const ext = path.extname(name);
        if (types[ext]) assets.set(route + "/" + name, { file: safePath(path.join(dir, name), [ext]), type: types[ext] });
      }
      break;
    }
    case "command": {
      const name = text(await v(n.a)), description = text(await v(n.b)), fn = await v(n.c);
      if (!/^[a-z0-9_-]{1,32}$/.test(name) || !fn?.fn) throw new Error("command needs a lowercase name, a description and a func");
      const params = fn.fn.params;
      const options = params.filter((p) => p.name !== "user").map((p) => ({ name: p.name, required: !p.def }));
      commands.set(name, { description, options, admin: Boolean(n.admin), run: (user, given) => guarded(() => {
        const args = params.map((p) => (p.name === "user" ? user : given[p.name]));
        while (args.length && args.at(-1) === undefined) args.pop();
        return callFunc(fn, args.map((a) => a ?? null));
      }) });
      break;
    }
    case "start_bot": allow("discord"); await require("./src/bot")(commands); break;
    case "serve": {
      allow("server");
      const fallback = text(await v(n.a));
      if (server) throw new Error("Server already running");
      server = require("./src/web")({ pages, assets, fallback, json: text, render: (fn, ...args) => guarded(() => callFunc(fn, args.slice(0, fn.fn.params.length))) });
      break;
    }
    case "open": {
      allow("open");
      const url = new URL(text(await v(n.a)));
      if (!["http:", "https:"].includes(url.protocol)) throw new Error("Not a web link");
      const [cmd, args] = process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url.href]]
        : [process.platform === "darwin" ? "open" : "xdg-open", [url.href]];
      execFile(cmd, args, (err) => err && console.log("Could not open the link"));
      break;
    }
  }
}

// Pages and bot commands run one at a time, with fresh limits
function guarded(job) {
  const result = chain.then(async () => {
    steps = 0; started = Date.now(); inRequest = true;
    try { return await job(); } finally { inRequest = false; }
  });
  chain = result.catch(() => {});
  return result;
}

let lines = [];
async function pause(n, scope) {
  console.log(`[line ${n.line}] ${(lines[n.line - 1] || "").trim()}   (Enter = next, v = variables, q = quit)`);
  for (;;) {
    const answer = ((await read()) ?? "q").trim();
    if (answer === "q") process.exit(0);
    if (answer !== "v") return;
    for (const [k, x] of scope) console.log(`  ${k} = ${text(x)}`);
  }
}
async function run(body, scope) {
  for (const n of body) {
    if (DEBUG) await pause(n, scope);
    if (COVER) covered.add(n.line);
    try {
      const signal = await exec(n, scope);
      if (signal) return signal;
    } catch (err) {
      if (!err.message.startsWith("Line ")) err.message = `Line ${n.line}: ${err.message}`;
      throw err;
    }
  }
}

// Never print the value of a secret
function hide(message) {
  for (const [key, v] of Object.entries(process.env))
    if (/^(EOT_SECRET|EOT_KEY|EOT_TOKEN|EOT_PASSWORD|DISCORD_)/.test(key) && v.length > 3) message = message.replaceAll(v, "***");
  return message;
}
async function safeRun(source) {
  steps = 0;
  started = Date.now();
  lines = source.split("\n");
  try { await run(parse(source), globals); }
  catch (err) {
    const red = (t) => (process.stdout.isTTY ? `\x1b[31m${t}\x1b[0m` : t);
    console.log(red("EOT error: " + hide(err.message)));
    if (process.env.EOT_FR) {
      const help = [["Unknown variable", "Cette variable n'existe pas : vérifie son nom."], ["unknown command", "Le début de la ligne est mal écrit."],
        ["expected", "Il manque un symbole : regarde les parenthèses et accolades."], ["unreadable", "Il y a un caractère inconnu (ou ton EOT est trop ancien)."],
        ["too long", "La boucle ne s'arrête sans doute jamais."], ["Expected a number", "Il faut un nombre ici, pas du texte."]].find(([k]) => err.message.includes(k));
      if (help) console.log("  Aide : " + help[1]);
    }
    for (const name of err.trace || []) console.log("  in function " + name);
    if (process.env.EOT_ERROR_LOG) {
      const log = path.join(ROOT, "eot-errors.log");
      const full = fs.existsSync(log) && fs.statSync(log).size > 1e6;
      if (!full) fs.appendFileSync(log, `${new Date().toISOString()} ${hide(err.message)}\n`);
    }
    const at = err.message.match(/^Line (\d+)/);
    if (process.env.EOT_TEST) process.exitCode = 1;
    if (at) console.log("  > " + (source.split("\n")[at[1] - 1] || "").trim());
  }
}

async function main() {
  process.on("SIGTERM", () => { if (server) server.close(); process.exit(0); });
  if (arg !== "console") {
    if (fs.existsSync(file)) await safeRun(fs.readFileSync(file, "utf8"));
    else console.log("File not found: " + path.basename(file));
  }
  if (COVER) {
    const all = require("./src/tools").statements(parse(fs.readFileSync(file, "utf8")));
    const missed = [...all].filter((l) => !covered.has(l));
    console.log(`Coverage: ${all.size - missed.length}/${all.size} lines` + (missed.length ? ", never run: " + missed.join(", ") : ""));
    process.exit(0);
  }
  if (process.env.EOT_TEST) process.exit(process.exitCode || 0);
  console.log("EOT ready. Type a command:");
  let block = [], input;
  while ((input = await read()) !== null) {
    if (input.trim() === "clear" && !block.length) { console.clear(); continue; }
    block.push(input);
    let open = 0;
    try { for (const k of lex(block.join("\n"))) if (k.type === "sym") open += k.v === "{" ? 1 : k.v === "}" ? -1 : 0; } catch {}
    if (open > 0) continue;
    let code = block.join("\n");
    try { parse(code); }
    catch { try { parse(`show (${code})`); code = `show (${code})`; } catch {} }
    await safeRun(code);
    block = [];
  }
}

if (BROWSER) globalThis.EOT = {
  format,
  run(source) { globals.clear(); funcs.clear(); classes.clear(); depth = 0; return safeRun(source); },
};
else main();
