process.chdir(require("path").join(__dirname, ".."));
const fs = require("fs");
const assert = require("assert");
const { execFileSync, spawn } = require("child_process");
const run = (code, extra = []) => {
  fs.writeFileSync("_y.eot", code);
  return execFileSync("node", ["eot.js", "_y.eot", ...extra], { input: "", timeout: 5000 }).toString();
};
const is = (code, expected, extra) => {
  const out = run("show " + code, extra);
  assert.strictEqual(out.split("\n")[0], expected, code + " -> " + out);
};
is("[abs(-2), floor(2.7), ceil(2.2), average([1, 2, 3]), clamp(20, 0, 10), round(3.14159, 2)]", "[2,2,3,2,10,3.14]");
is('[capitalize("eot"), repeat_text("ab", 3), count("banana", "a"), index_of("abc", "c")]', '["Eot","ababab",3,2]');
is('len(lines("a\\nb"))', "2");
is("[first([1, 2]), last([1, 2]), flatten([[1], 2]), chunk([1, 2, 3], 2), zip([1, 2], [3, 4])]", "[1,2,[1,2],[[1,2],[3]],[[1,3],[2,4]]]");
is("insert([1, 3], 1, 2)", "[1,2,3]");
is("[count_if([1, 2, 3], x => x > 1), any([1], x => x > 0), all([1, -1], x => x > 0)]", "[2,true,false]");
is("reduce([1, 2, 3], func(t, x) { return t + x }, 10)", "16");
is('[values({"a": 1}), entries({"a": 1}), len(merge({"a": 1}, {"b": 2}))]', '[[1],[["a",1]],2]');
is('[days_between("2027-01-01", "2027-01-31"), weekday("2027-01-02")]', '[30,"Saturday"]');
is("[[1, 2, 3, 4][1:3], \"hello\"[:2], [1, 2][1:]]", '[[2,3],"he",[2]]');
is("[1 < 2 < 3, 1 < 5 < 3, 3 >= 3 > 1]", "[true,false,true]");
is("args()", '["a","b"]', ["a", "b"]);
is('markdown("**x** <b>")', "<p><strong>x</strong> &lt;b&gt;</p>");
assert(run('x = 1\nx++\nx++\nx--\nshow x\nshow 5 --3').startsWith("2\n8\n"));
assert(run('unless false { show "u" }\nn = 0\nloop {\n  n++\n  if n == 3 { break }\n}\nshow n').startsWith("u\n3\n"));
assert(run('func count(x) { return "mine" }\nshow count(1)').startsWith("mine"));
assert(run('class A { func init() { self._s = 1 } }\nshow values(new A())').startsWith("[]"));
assert(run('a = [[1]]\nb = copy(a)\npush(b[0], 2)\nshow a').startsWith("[[1]]"));
fs.writeFileSync(".env.tmp", "");
const hadEnv = fs.existsSync(".env");
if (!hadEnv) {
  fs.writeFileSync(".env", "EOT_PUBLIC_NAME=mark\nEOT_DENY=files\n");
  assert(run('show env("name")\nwrite "_y.txt" "ok"\nshow 1').startsWith("mark\n1"));
  fs.rmSync(".env");
  fs.rmSync("_y.txt", { force: true });
}
fs.rmSync(".env.tmp");

(async () => {
  fs.writeFileSync("_y.eot", 'page "/x" func(r) { return respond("no", 403, {"x-why": "test"}) }\nserve "nf"');
  const server = spawn("node", ["eot.js", "_y.eot", "--port", "3918"]);
  await new Promise((ok) => server.stdout.once("data", ok));
  try {
    const res = await fetch("http://localhost:3918/x");
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.headers.get("x-why"), "test");
    assert.strictEqual(await res.text(), "no");
    console.log("0.1.4 tests passed");
  } finally {
    server.kill();
    fs.rmSync("_y.eot", { force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
