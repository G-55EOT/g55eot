process.chdir(require("path").join(__dirname, ".."));
const fs = require("fs");
const assert = require("assert");
const { execFileSync, spawn } = require("child_process");
const run = (code, args = [], env = {}) => {
  fs.writeFileSync("_x.eot", code);
  return execFileSync("node", ["eot.js", ...args, "_x.eot"], { input: "", timeout: 5000, env: { ...process.env, ...env } }).toString();
};
assert(run('a = [1, 2]\nshow [0, ...a]\nshow max(...a)').includes("[0,1,2]\n2"));
assert(run('show sort_by([3, 1, 2], x => x)').includes("[1,2,3]"));
assert(run('show group_by([1, 2, 3], x => x % 2)').includes('{"0":[2],"1":[1,3]}'));
assert(run('show validate({"e": "bad"}, {"e": "required|email"})').includes("e: email"));
assert(run('x = (').includes("^"));
assert(run('func f() { return 1 }\nf()', ["profile"]).includes("f: 1 call"));
assert(run('save_upload({"name": "a.txt"}, "a.txt")').includes("Not an uploaded file"));

(async () => {
  fs.writeFileSync("_x.eot", 'page "/up" func(r) {\n  return save_upload(r.files.doc, "_t.txt")\n}\nsocket "/chat" func(m) { return "you: " + m }\nserve "no"');
  const server = spawn("node", ["eot.js", "_x.eot"], { env: { ...process.env, SERVER_PORT: "3917" } });
  await new Promise((ok) => server.stdout.once("data", ok));
  try {
    const body = new FormData();
    body.append("doc", new Blob(["hello"]), "x.txt");
    const res = await fetch("http://localhost:3917/up", { method: "POST", body });
    assert.strictEqual(await res.text(), "uploads/_t.txt");
    assert((await (await fetch("http://localhost:3917/chat")).text()).includes("new WebSocket"));
    if (globalThis.WebSocket) {
      const ws = new WebSocket("ws://localhost:3917/chat");
      await new Promise((ok) => (ws.onopen = ok));
      const got = new Promise((ok) => (ws.onmessage = (e) => ok(e.data)));
      ws.send("hi");
      assert.strictEqual(await got, "you: hi");
      ws.close();
    }
    console.log("Extra tests passed" + (globalThis.WebSocket ? "" : " (WebSocket not tested)"));
  } finally {
    server.kill();
    fs.rmSync("_x.eot", { force: true });
    fs.rmSync("uploads/_t.txt", { force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
