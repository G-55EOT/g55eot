// Builds eot-playground.html from the real source files
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8");
const wrap = (name, code) => `"${name}": function (module, exports, require, process, console) {\n${code.replace(/^#!.*\n/, "")}\n}`;
const modules = [wrap("eot", read("eot.js")), wrap("./src/lang", read("src/lang.js")), wrap("./src/config", read("src/config.js"))];

const runtime = `
const $ = (id) => document.getElementById(id);
let input = null, count = 0;
(() => {
  const files = new Map(), cache = {};
  const no = () => { throw new Error("Not available in the browser"); };
  const fs = {
    realpathSync: (f) => f, existsSync: (f) => files.has(f), statSync: (f) => ({ size: files.get(f).length }),
    readFileSync: (f) => files.has(f) ? files.get(f) : no(), writeFileSync: (f, t) => files.set(f, String(t)),
    renameSync: (a, b) => { files.set(b, files.get(a)); files.delete(a); },
  };
  const join = (...p) => p.join("/").replace(/\\/+/g, "/");
  const fake = {
    fs,
    path: { sep: "/", join, resolve: (...p) => p.length > 1 ? join(p[0], p[1]) : join("/app", p[0]), dirname: (f) => f.slice(0, f.lastIndexOf("/")) || "/", basename: (f) => f.split("/").pop(), extname: (f) => (/\\.[^./]*$/.exec(f) || [""])[0] },
    readline: { createInterface: () => ({ on(type, handler) {
      if (type === "line") input = handler;
    } }) },
    http: {}, child_process: { execFile: no }, vm: { runInNewContext: no },
    "./src/auth": {}, "./src/net": { safeFetch: async () => no() },
  };
  const output = { log: (text) => {
    if (++count > 500) { globalThis.EOT_STOP = true; return; }
    $("out").append(String(text) + "\\n");
  } };
  const process = { argv: ["node", "eot.js"], env: { EOT_BROWSER: "1" }, stdout: {}, on() {} };
  const load = (name) => {
    if (name in fake) return fake[name];
    if (!MODULES[name]) return no();
    if (!cache[name]) { const module = { exports: {} }; cache[name] = module; MODULES[name](module, module.exports, load, process, output); }
    return cache[name].exports;
  };
  load("eot");
})();`;

const bundle = `const MODULES = {\n${modules.join(",\n")}\n};\n${runtime}`;
fs.writeFileSync(path.join(__dirname, "eot-playground.html"), read("playground.template.html").replace("/*BUNDLE*/", () => bundle));
console.log("eot-playground.html built");
