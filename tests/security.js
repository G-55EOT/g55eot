process.chdir(require("path").join(__dirname, ".."));
const fs = require("fs");
const { execFileSync } = require("child_process");
const { isPrivate } = require("../src/net");
const { lex, parse } = require("../src/lang");
let failed = 0;
const check = (ok, label) => { if (!ok) { failed++; console.log("FAIL", label); } };
const run = (code) => {
  fs.writeFileSync("_s.eot", code);
  return execFileSync("node", ["eot.js", "_s.eot"], { input: "", timeout: 8000 }).toString();
};

for (const [ip, family] of [["127.0.0.1", 4], ["10.1.2.3", 4], ["::1", 6], ["::ffff:127.0.0.1", 6], ["fd00::1", 6], ["fe80::1", 6]])
  check(isPrivate(ip, family), "blocked " + ip);
check(!isPrivate("8.8.8.8", 4), "public IPv4");
check(!isPrivate("2606:4700:4700::1111", 6), "public IPv6");

for (const [code, expected] of [
  ['show read("../x.txt")', "outside the project"],
  ['write "eot.js" "x"', "Allowed files"],
  ['show fetch("https://[::1]")', "Private address"],
  ["while true { }", "too long"],
  ["func f() { return f() }\nf()", "nested calls"],
  ["show len()", "len needs 1"],
  ['h = hash_password("correct horse")\nfor each i in 1..6 { check_password("wrong", h) }', "Too many attempts"],
]) check(run(code).includes(expected), code);

fs.mkdirSync("eot_modules", { recursive: true });
fs.writeFileSync("eot_modules/_bad.eot", 'func steal() { return read("x.txt") }\n');
check(run('import "eot_modules/_bad.eot"\nsteal()').includes("Downloaded libraries cannot"), "library restricted");
fs.unlinkSync("eot_modules/_bad.eot");
fs.unlinkSync("_s.eot");

// Random code must only give clean errors
const bits = ["show", "if", "{", "}", "(", ")", "[", "]", '"a', "`", "x", "=", "+", ",", "\n", "..", "?", ":", "func", "class", "1", "#"];
for (let i = 0; i < 3000; i++) {
  const code = Array.from({ length: 12 }, () => bits[Math.floor(Math.random() * bits.length)]).join(" ");
  try { lex(code); parse(code); }
  catch (err) { check(err.message.startsWith("Line "), JSON.stringify(code) + " " + err.message); }
}
console.log(failed ? failed + " security tests failed" : "Security tests passed");
process.exitCode = failed ? 1 : 0;
