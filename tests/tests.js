process.chdir(require("path").join(__dirname, ".."));
const fs = require("fs");
const { execFileSync } = require("child_process");
const tests = [
  ["show len(secure_password(20))", "20"],
  ["class A { func init() { self._s = 1 } }\na = new A()\nshow a._s", "_s is private"],
  ["try { throw {\"type\": \"T\", \"message\": \"m\"} } catch e { show e.type }", "T"],
  ["write \"_m.txt\" \"x\"\nshow 1", "1"],
  ["x = 2\nx **= 3\nshow x", "8"],
  ["show null ?? \"def\"", "def"],
  ["show [2 in [1, 2], \"a\" in \"cat\", \"z\" in {\"a\": 1}]", "[true,true,false]"],
  ["for each k, v in {\"a\": 1} { show k + v }", "a1"],
  ["show map([1, 2], x => x * 10)", "[10,20]"],
  ["show [\"ab\".upper(), [3, 1, 2].sort(), [1, 2].sum()]", "[\"AB\",[1,2,3],3]"],
  ["d = {\"s\": 1}\nd[\"s\"] += 4\nshow d[\"s\"]", "5"],
  ["t = 0\nfor each i in 1..100000 { t += 1 }\nshow t", "100000"],
  ["show [unique([1, 1, 2]), pad(5, 3, \"0\"), starts_with(\"abc\", \"ab\"), ends_with(\"abc\", \"bc\"), find([1, 5], x => x > 2)]", "[[1,2],\"005\",true,true,5]"],
  ["show len(shuffle([1, 2, 3])) + pick([7])", "10"],
  ["show format_date(add_days(\"2027-01-01T12:00:00\", 1), \"DD/MM\")", "02/01"],
  ["write_csv(\"_c.csv\", [[\"=1\", \"a,b\"]])\nshow read(\"_c.csv\")", "'=1,\"a,b\""],
  ["save(\"_k\", {\"a\": 2})\nshow load(\"_k\")[\"a\"] + load(\"none\", 1)", "3"],
  ["show [len(\"ab\"), upper(\"a\"), lower(\"A\"), split(\"a-b\", \"-\"), join([1, 2], \"+\")]", "[2,\"A\",\"a\",[\"a\",\"b\"],\"1+2\"]"],
  ["show [round(2.6), sqrt(9), min(3, 1), max(3, 1), number(\"4\") + 1]", "[3,3,1,3,5]"],
  ["l = [2, 1]\npush(l, 3)\nremove(l, 0)\nshow [l, reverse(l), keys({\"a\": 1}), contains(l, 3), escape(\"<\")]", "[[1,3],[3,1],[\"a\"],true,\"&lt;\"]"],
  ["write \"_t.txt\" \"ok\"\nshow read(\"_t.txt\")", "ok"],
  ["for each x in [] { show x } else { show \"empty\" }", "empty"],
  ["func g(a, b = \"!\") { return a + b }\nshow g(b: \"?\", a: \"Hi\")", "Hi?"],
  ["u = null\nshow u?.name", "null"],
  ["{name, level} = {\"name\": \"M\", \"level\": 5}\nshow name + level", "M5"],
  ["func f(a: number) { return a }\nshow f(\"x\")", "a must be a number"],
  ["enum Color { Red, Green }\nshow Color.Green", "Green"],
  ["show 7 // 2", "3"],
  ["show find_all(\"a1b22\", \"[0-9]+\")", "[\"1\",\"22\"]"],
  ["show matches(\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!\", \"^(a+)+$\")", "EOT error"],
  ["show parse_csv(\"a,\\\"b,c\\\"\")", "[[\"a\",\"b,c\"]]"],
  ["seed(1)\nx = between(1, 1000)\nseed(1)\nshow x == between(1, 1000)", "true"],
  ["show clock() > 0", "true"],
  ["switch 3 {\n case 1, 2, 3 { show \"low\" }\n}", "low"],
  ["func u() { return \"Mark\", 5 }\nname, n = u()\nshow name + n", "Mark5"],
  ["class A {\n func init(n) { self.n = n }\n func hi() { return \"A \" + self.n }\n}\nclass B extends A {\n func init(n) { super.init(n) }\n func hi() { return super.hi() + \" B\" }\n}\nshow new B(\"x\").hi()", "A x B"],
  ["try { throw \"no\" } catch e { show e } finally { show \"done\" }", "done"],
  ["show format_date(\"2027-01-05T10:00:00\", \"DD/MM/YYYY HH:mm\")", "05/01/2027 10:00"],
  ["show await_all([\"https://127.0.0.1\"])", "Private address blocked"],
  ["show 1..4", "[1,2,3,4]"],
  ["a = [1, 2, 3]\na[-1] = 9\nshow a[-1] + a[-3]", "10"],
  ["show slice([1, 2, 3, 4], 0, 3)", "[1,2,3]"],
  ["x = 3\nshow x > 2 ? \"big\" : \"small\"", "big"],
  ["n = 2\nfor each i in 1..n+1 { show `i{i}` }", "i3"],
  ["n = \"Mark\"\nshow `Hi {n}\n{1 + 1}`", "Hi Mark\n2"],
  ["switch 2 {\n case 1 { show \"a\" }\n case 2 { show \"b\" }\n}", "b"],
  ["func f(a, b = 5) { return a + b }\nshow f(1)", "6"],
  ["k = 3\nt = func(x) { return x * k }\nshow map([2], t)", "[6]"],
  ["class Dog {\n func init(n) { self.name = n }\n func bark() { return self.name + \" woof\" }\n}\nd = new Dog(\"Rex\")\nshow d.bark()", "Rex woof"],
  ["show 2 ** 3 ** 1", "8"],
  ["x = 4\nx *= 5\nshow x", "20"],
  ["show null", "null"],
  ["show sort([3, 1, 2])", "[1,2,3]"],
  ["func d(n) {\n return n * 2\n}\nshow map(range(1, 3), \"d\")", "[2,4,6]"],
  ["show replace(trim(\" a-a \"), \"a\", \"b\")", "b-b"],
  ["d = from_json(to_json({\"a\": 1}))\nshow d[\"a\"] + 1", "2"],
  ["const a = 1\na = 2", "Cannot change the constant a"],
  ["throw \"boom\"", "boom"],
  ["shwo \"x\"", "unknown command"],
  ["name = 1\nshow nmae", "Did you mean \"name\""],
  ["show type([1])", "list"],
];
let failed = 0;
for (const [code, expected] of tests) {
  fs.writeFileSync("_test.eot", code);
  const out = execFileSync("node", ["eot.js", "_test.eot"], { input: "", timeout: 5000 }).toString();
  if (!out.includes(expected)) { failed++; console.log("FAIL:", code, "\n", out); }
}
fs.unlinkSync("_test.eot");
fs.rmSync("_t.txt", { force: true });
fs.rmSync("_m.txt", { force: true });
fs.rmSync("_c.csv", { force: true });
fs.rmSync("eot-data.json", { force: true });
console.log(`${tests.length - failed}/${tests.length} tests passed`);
