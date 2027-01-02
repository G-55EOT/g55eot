const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { parse } = require("./lang");

// Puts the lines  import "file.eot"  of your own project into a single file
exports.build = (file, option) => {
  if (!file || !file.endsWith(".eot")) return console.log("Usage: g55eot build main.eot [--check]");
  const main = fs.realpathSync(path.resolve(file));
  const root = path.dirname(main), done = new Set();
  const expand = (target) => {
    const real = fs.realpathSync(target);
    if (!real.startsWith(root + path.sep) || !real.endsWith(".eot")) throw new Error("Cannot include " + target);
    if (done.has(real)) return "";
    done.add(real);
    return fs.readFileSync(real, "utf8").replace(/^import "([^"\n]+)"[ \t\r]*$/gm, (line, name) =>
      name.startsWith("eot_modules") ? line : expand(path.resolve(root, name)));
  };
  const out = main.slice(0, -4) + ".build.eot";
  const code = expand(main);
  parse(code);
  if (option === "--check") return console.log("Build is valid (" + done.size + " file(s)), nothing written");
  fs.writeFileSync(out, code);
  console.log("Built " + path.basename(out) + " from " + done.size + " file(s)");
};

// Markdown documentation from the comments above functions and classes
exports.doc = (file) => {
  if (!file || !file.endsWith(".eot")) return console.log("Usage: g55eot doc file.eot");
  let notes = [], out = "# " + path.basename(file) + "\n";
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (line.startsWith("#")) { notes.push(line.replace(/^#+ ?/, "")); continue; }
    const found = line.match(/^(func|class) +(\w+)(\([^)]*\))?/);
    if (found) out += `\n## ${found[2]}${found[3] || ""}\n\n${notes.join("\n") || "No description."}\n`;
    notes = [];
  }
  const target = file.slice(0, -4) + ".md";
  try { fs.writeFileSync(target, out, { flag: "wx" }); console.log("Created " + target); }
  catch { console.log(target + " already exists, nothing changed"); }
};

const CHALLENGES = [
  ["Show the even numbers from 2 to 10, one per line", "2\n4\n6\n8\n10"],
  ["Reverse the list [1, 2, 3] and show it", "[3,2,1]"],
  ["Show the word eot in capital letters", "EOT"],
  ["Show the total of the numbers from 1 to 100", "5050"],
  ["Show FizzBuzz for 15", "FizzBuzz"],
  ["Sort [3, 1, 2] and show it", "[1,2,3]"],
];
exports.challenge = (file) => {
  const week = Math.floor((Date.now() - Date.UTC(2026, 11, 28)) / 604800000);
  const [task, expected] = CHALLENGES[((week % CHALLENGES.length) + CHALLENGES.length) % CHALLENGES.length];
  if (!file) return console.log("This week: " + task + "\nThen run: g55eot challenge file.eot");
  const r = spawnSync(process.execPath, [path.join(__dirname, "..", "eot.js"), file], { input: "", encoding: "utf8", timeout: 10000, env: { ...process.env, EOT_TEST: "1" } });
  console.log(r.stdout.trim() === expected ? "Correct!" : "Not yet.\nExpected:\n" + expected + "\nYou got:\n" + r.stdout.trim());
};

const TEMPLATES = {
  web: { "main.eot": 'page "/" "<h1>Hello from EOT</h1>"\nserve "Page not found"\n' },
  bot: {
    "main.eot": 'func hello(user) {\n  return "Hello " + user\n}\ncommand "hello" "Say hello" hello\nstart_bot\n',
    ".env": "DISCORD_TOKEN=\n",
    ".gitignore": ".env\neot-data.json\n",
  },
};
exports.init = (kind) => {
  if (!Object.hasOwn(TEMPLATES, kind ?? "")) return console.log("Usage: g55eot init web|bot");
  for (const [name, content] of Object.entries(TEMPLATES[kind])) {
    try { fs.writeFileSync(name, content, { flag: "wx" }); console.log("Created " + name); }
    catch { console.log(name + " already exists, not changed"); }
  }
};

// Lists the programs that come with EOT, or copies one here and runs it
const library = (folder) => (name) => {
  const dir = path.join(__dirname, "..", folder);
  const all = fs.readdirSync(dir).filter((f) => f.endsWith(".eot")).map((f) => f.slice(0, -4));
  if (!all.includes(name)) return console.log(`Usage: g55eot ${folder} <name>\n` + all.join("\n"));
  const target = name + ".eot";
  try { fs.copyFileSync(path.join(dir, target), target, fs.constants.COPYFILE_EXCL); console.log("Copied " + target); }
  catch { return console.log(target + " already exists here. Run it with: g55eot " + target); }
  spawnSync(process.execPath, [path.join(__dirname, "..", "eot.js"), target], { stdio: "inherit" });
};
exports.examples = library("examples");
exports.games = library("games");
