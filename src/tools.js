const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { lex } = require("./lang");

// Runs every *.test.eot file of the current folder
exports.test = () => {
  const files = fs.readdirSync(".").filter((f) => f.endsWith(".test.eot"));
  let failed = 0;
  for (const f of files) {
    const r = spawnSync(process.execPath, [path.join(__dirname, "..", "eot.js"), f], {
      input: "", encoding: "utf8", timeout: 10000, env: { ...process.env, EOT_TEST: "1" },
    });
    if (r.status !== 0) { failed++; console.log("FAIL " + f + "\n" + r.stdout); }
    else console.log("PASS " + f);
  }
  console.log(`${files.length - failed}/${files.length} passed`);
  process.exitCode = failed ? 1 : 0;
};

// Fixes the indentation; text inside multi-line strings and comments is kept
exports.format = (file) => {
  if (!file || !file.endsWith(".eot")) return console.log("Usage: g55eot format file.eot");
  fs.writeFileSync(file, require("./lang").format(fs.readFileSync(file, "utf8")));
  console.log("Formatted " + file);
};

exports.doctor = () => {
  const ok = (good, label) => console.log((good ? "OK   " : "MISSING ") + label);
  ok(Number(process.versions.node.split(".")[0]) >= 18, "Node.js " + process.versions.node + " (18 or newer)");
  for (const f of ["lang.js", "web.js", "bot.js", "auth.js", "add.js", "watch.js", "config.js", "net.js", "extra.js", "uploads.js", "socket.js", "respond.js"]) ok(fs.existsSync(path.join(__dirname, f)), f);
  let discord = true;
  try { require.resolve("discord.js"); } catch { discord = false; }
  ok(discord, "discord.js (only needed for the bot)");
};

const HELP = {
  len: "len(x): size of a list, text or dictionary", sum: "sum(list): adds the numbers", unique: "unique(list): removes duplicates",
  find: "find(list, x => x > 2): first match or null", map: "map(list, x => x * 2): changes every item", filter: "filter(list, x => x > 2): keeps matches",
  shuffle: "shuffle(list): random order", pick: "pick(list): one random item", pad: 'pad(5, 3, "0"): gives 005',
  starts_with: 'starts_with(text, "a")', ends_with: 'ends_with(text, "a")', add_days: "add_days(now(), 7): date in 7 days",
  env: 'env("name"): reads EOT_PUBLIC_NAME', write_csv: 'write_csv("a.csv", [["name", "score"]])',
  slice: "slice(list, 0, 3)", save: 'save("key", value)', load: 'load("key", default)', get: 'get(dict, "key", default)',
};
exports.help = (name) => console.log(HELP[name] || "Tools with help: " + Object.keys(HELP).join(", "));

function walk(node, visit) {
  if (node instanceof Map) return node.forEach((x) => walk(x, visit));
  if (!node || typeof node !== "object") return;
  visit(node);
  Object.values(node).forEach((x) => walk(x, visit));
}
exports.statements = (tree) => {
  const lines = new Set();
  walk(tree, (n) => n.line && n.op !== "call" && n.op !== "func" && lines.add(n.line));
  return lines;
};
exports.check = (file) => {
  try {
    const { parse } = require("./lang");
    const set = new Map(), used = new Set();
    const targets = new Set();
    walk(parse(fs.readFileSync(file, "utf8")), (n) => {
      if (n.op === "set" && n.target.op === "var") {
        if (!set.has(n.target.name)) set.set(n.target.name, n.line);
        if (n.o === "=") targets.add(n.target);
      }
      if ((n.op === "var" && !targets.has(n)) || n.op === "call") used.add(n.name);
    });
    const unused = [...set].filter(([name]) => !used.has(name));
    for (const [name, line] of unused) console.log(`Line ${line}: "${name}" is never used`);
    if (!unused.length) console.log("No problem found");
  } catch (err) {
    console.log(err.message);
    process.exitCode = 1;
  }
};

const EXERCISES = [
  ["Show the text Hello EOT", "Hello EOT"], ["Show 12 times 12", "144"], ["Show the numbers 1 to 3, one per line", "1\n2\n3"],
  ["Write a function that doubles a number, then show it for 21", "42"], ["Show the sum of [4, 8, 15]", "27"],
];
exports.exercise = (number, file) => {
  const ex = EXERCISES[number - 1];
  if (!ex || !file) return console.log("Usage: g55eot exercise <1-5> file.eot\n" + EXERCISES.map((e, i) => `${i + 1}. ${e[0]}`).join("\n"));
  const r = spawnSync(process.execPath, [path.join(__dirname, "..", "eot.js"), file], { input: "", encoding: "utf8", timeout: 10000, env: { ...process.env, EOT_TEST: "1" } });
  const got = r.stdout.trim();
  console.log(got === ex[1] ? "Correct!" : `Not yet.\nExpected:\n${ex[1]}\nYou got:\n${got}`);
};
