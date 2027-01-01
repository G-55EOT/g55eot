process.chdir(require("path").join(__dirname, ".."));
const fs = require("fs");
const { execFileSync } = require("child_process");
const programs = {
  loop: "x = 0\nfor each i in 1..50000 { x += i }",
  calls: "func f(n) { return n + 1 }\nfor each i in 1..20000 { f(i) }",
};
for (const [name, code] of Object.entries(programs)) {
  fs.writeFileSync("_b.eot", code);
  const start = Date.now();
  execFileSync("node", ["eot.js", "_b.eot"], { input: "" });
  console.log(name, Date.now() - start, "ms");
}
fs.unlinkSync("_b.eot");
