// ---------- Lexer ----------
function lex(src) {
  const re = /([ \t\r]+|#[^\n]*|\/\*[\s\S]*?\*\/)|(\n)|("(?:\\.|[^"\\\n])*"|`[^`]*`)|(\d+(?:\.\d+)?)|([A-Za-z_]\w*)|((?:\+\+|--)(?=[ \t\r]*(?:\n|$|\}|#))|\*\*=|=>|\?\?|\?\.|\.\.\.|\/\/|\.\.|==|!=|<=|>=|\*\*|\+=|-=|\*=|\/=|[-+*/%<>=()[\]{},:.?])/y;
  const out = [];
  let line = 1, lineStart = 0;
  while (re.lastIndex < src.length) {
    const m = re.exec(src);
    if (!m) throw new Error(`Line ${line}, column ${re.lastIndex - lineStart + 1 || 1}: unreadable character`);
    if (m[1]) continue;
    const type = m[2] ? "nl" : m[3] ? (m[3][0] === "`" ? "tpl" : "str") : m[4] ? "num" : m[5] ? "name" : "sym";
    const v = m[3] ? m[3].slice(1, -1).replace(/\\(.)/g, (_, c) => (c === "n" ? "\n" : c))
      : m[4] ? Number(m[4]) : m[0];
    out.push({ type, v, line, col: m.index - lineStart + 1 });
    if (m[0].includes("\n")) lineStart = m.index + m[0].lastIndexOf("\n") + 1;
    line += m[0].split("\n").length - 1;
  }
  out.push({ type: "end", v: "end of file", line });
  return out;
}

// ---------- Suggestions ----------
const WORDS = ["show", "ask", "open", "wait", "serve", "page", "import", "write", "return", "break", "continue", "repeat", "while", "for", "if", "try", "func", "const", "throw", "asset", "command", "start_bot"];
function distance(a, b) {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
function suggest(word, list) {
  const best = list.map((w) => [distance(word, w), w]).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= 2 && word.length > 2 ? `. Did you mean "${best[1]}"?` : "";
}

// ---------- Parser (builds the tree) ----------
const LEVEL = { "??": 1, in: 4, or: 1, and: 2, "==": 3, "!=": 3, "<": 4, ">": 4, "<=": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6, "//": 6, "**": 7, "..": 4.5 };

function parse(src) {
  const t = lex(src);
  let p = 0;
  const is = (v) => t[p].type !== "str" && t[p].v === v;
  const fail = (msg) => { throw new Error(`Line ${t[p].line}, column ${t[p].col ?? 1}: ${msg}`); };
  const eat = (v) => is(v) && ++p;
  const need = (v) => eat(v) || fail(`expected "${v}"`);
  const skip = () => { while (eat("\n")); };
  const name = () => (t[p].type === "name" ? t[p++].v : fail("expected a name"));

  function list(close, item) {
    const items = [];
    skip();
    while (!eat(close)) {
      items.push(item());
      skip();
      if (!eat(",")) { need(close); break; }
      skip();
    }
    return items;
  }
  const item = () => (eat("...") ? { op: "spread", a: expr() } : expr());
  const argument = () => {
    if (is("...")) return item();
    if (t[p].type === "name" && t[p + 1].v === ":" && t[p + 1].type === "sym") { const n = t[p].v; p += 2; return { op: "named", name: n, a: expr() }; }
    return expr();
  };
  function atom() {
    const k = t[p];
    if (k.type === "tpl") {
      p++;
      const parts = k.v.split(/\{([^{}\n]+)\}/).map((x, i) => (i % 2 ? parse("show " + x)[0].a : { op: "lit", v: x }));
      return { op: "template", parts };
    }
    if (eat("super")) { need("."); const n = name(); need("("); return { op: "super", name: n, args: list(")", expr) }; }
    if (eat("func")) return { op: "lambda", ...signature() };
    if (eat("new")) { const n = name(); need("("); return { op: "new", name: n, args: list(")", expr) }; }
    if (k.type === "num" || k.type === "str") { p++; return { op: "lit", v: k.v }; }
    if (eat("true")) return { op: "lit", v: true };
    if (eat("null")) return { op: "lit", v: null };
    if (eat("false")) return { op: "lit", v: false };
    if (eat("-")) return { op: "neg", a: postfix() };
    if (eat("not")) return { op: "not", a: expr(3) };
    if (eat("random")) return { op: "random", a: postfix() };
    if (eat("(")) { skip(); const e = expr(); skip(); need(")"); return e; }
    if (eat("[")) return { op: "list", items: list("]", item) };
    if (eat("{")) return { op: "dict", items: list("}", () => { const key = expr(); need(":"); return [key, expr()]; }) };
    const id = name();
    if (eat("=>")) return { op: "lambda", params: [{ name: id, type: null, def: null }], body: [{ op: "return", line: k.line, a: expr() }] };
    if (eat("(")) return { op: "call", name: id, args: list(")", argument), line: k.line };
    return { op: "var", name: id };
  }
  function postfix() {
    let e = atom();
    for (;;) {
      if (eat("[")) {
        const from = is(":") ? null : expr();
        if (eat(":")) e = { op: "cut", a: e, from, to: is("]") ? null : expr() };
        else e = { op: "index", a: e, i: from };
        need("]");
      }
      else if (eat("?.")) e = { op: "safe", a: e, name: name() };
      else if (eat(".")) {
        const n = name();
        e = eat("(") ? { op: "method", a: e, name: n, args: list(")", expr) } : { op: "index", a: e, i: { op: "lit", v: n } };
      } else break;
    }
    return e;
  }
  function expr(min = 1) {
    let a = postfix(), last = null;
    while (t[p].type !== "str" && Object.hasOwn(LEVEL, t[p].v) && LEVEL[t[p].v] >= min) {
      const o = t[p++].v;
      const b = expr(o === ".." ? 5 : LEVEL[o] + (o === "**" ? 0 : 1));
      const compare = ["<", ">", "<=", ">="].includes(o);
      // 1 < x < 10 checks both sides and reads x once
      if (compare && last === a && a.op === "chain") a.items.push([o, b]);
      else if (compare && last === a) a = last = { op: "chain", a: a.a, items: [[a.o, a.b], [o, b]] };
      else { a = { op: "bin", o, a, b }; last = compare ? a : null; }
    }
    if (min === 1 && eat("?")) {
      const yes = expr();
      need(":");
      return { op: "pick", a, yes, no: expr() };
    }
    return a;
  }
  function block() {
    need("{");
    const body = [];
    skip();
    while (!eat("}")) {
      if (t[p].type === "end") fail('missing "}"');
      body.push(statement());
      skip();
    }
    return body;
  }
  function signature() {
    need("(");
    const params = list(")", () => ({ name: name(), type: eat(":") ? name() : null, def: eat("=") ? expr() : null }));
    return { params, body: block() };
  }
  function statement() {
    const line = t[p].line;
    const s = (op, rest) => ({ op, line, ...rest });
    if (is("unless") && t[p + 1].v !== "=") { p++; return s("if", { a: { op: "not", a: expr() }, body: block(), other: eat("else") ? block() : [] }); }
    if (is("loop") && t[p + 1].v === "{") { p++; return s("while", { a: { op: "lit", v: true }, body: block() }); }
    if (eat("throw")) return s("throw", { a: expr() });
    if (eat("const")) { const n = name(); need("="); return s("const", { name: n, a: expr() }); }
    if (eat("every")) return s("every", { a: expr(), body: block() });
    if (eat("static")) return s("static", { a: expr(), b: expr() });
    if (eat("{")) {
      const names = list("}", name);
      need("=");
      return s("pluck", { names, a: expr() });
    }
    if (eat("enum")) { const n = name(); need("{"); return s("enum", { name: n, items: list("}", name) }); }
    if (eat("daily")) return s("daily", { a: expr(), body: block() });
    if (eat("autorole")) return s("autorole", { a: expr() });
    if (eat("socket")) return s("socket", { a: expr(), b: expr() });
    if (eat("welcome")) return s("welcome", { a: expr(), b: expr() });
    if (eat("admin_command")) return s("command", { a: expr(), b: expr(), c: expr(), admin: true });
    if (eat("show")) return s("show", { a: expr() });
    if (eat("open")) return s("open", { a: expr() });
    if (eat("wait")) return s("wait", { a: expr() });
    if (eat("serve")) return s("serve", { a: expr() });
    if (eat("import")) { const a = expr(); return s("import", { a, as: eat("as") ? name() : null }); }
    if (eat("page")) return s("page", { a: expr(), b: expr() });
    if (eat("asset")) return s("asset", { a: expr(), b: expr() });
    if (eat("command")) return s("command", { a: expr(), b: expr(), c: expr() });
    if (eat("start_bot")) return s("start_bot");
    if (eat("write")) return s("write", { a: expr(), b: expr() });
    if (eat("ask")) return s("ask", { name: name(), a: expr() });
    if (eat("return")) {
      if (is("\n") || is("}")) return s("return", { a: null });
      const items = [expr()];
      while (eat(",")) items.push(expr());
      return s("return", { a: items.length > 1 ? { op: "list", items } : items[0] });
    }
    if (eat("break")) return s("break");
    if (eat("continue")) return s("continue");
    if (eat("repeat")) return s("repeat", { a: expr(), body: block() });
    if (eat("while")) return s("while", { a: expr(), body: block() });
    if (eat("for")) { eat("each"); const n = name(); const second = eat(",") ? name() : null; need("in"); const a = expr(); const body = block(); return s("for", { name: n, second, a, body, other: eat("else") ? block() : null }); }
    if (eat("if")) {
      const node = s("if", { a: expr(), body: block(), other: [] });
      if (eat("else")) node.other = is("if") ? [statement()] : block();
      return node;
    }
    if (eat("try")) { const body = block(); need("catch"); const n = name(); const other = block(); return s("try", { body, name: n, other, last: eat("finally") ? block() : null }); }
    if (eat("func")) { const n = name(); return s("func", { name: n, ...signature() }); }
    if (eat("class")) {
      const n = name();
      const parent = eat("extends") ? name() : null;
      const body = block();
      if (body.some((x) => x.op !== "func")) fail("a class can only contain functions");
      return s("class", { name: n, parent, methods: new Map(body.map((x) => [x.name, x])) });
    }
    if (eat("switch")) {
      const node = s("switch", { a: expr(), cases: [], other: [] });
      need("{"); skip();
      while (!eat("}")) {
        if (eat("default")) node.other = block();
        else { if (!eat("case")) fail('expected "case"'); const values = [expr()]; while (eat(",")) values.push(expr()); node.cases.push([values, block()]); }
        skip();
      }
      return node;
    }
    const target = expr();
    if (eat(",")) {
      const names = [target.name, name()];
      while (eat(",")) names.push(name());
      if (target.op !== "var") fail("cannot assign to this");
      need("=");
      return s("unpack", { names, a: expr() });
    }
    for (const o of ["++", "--"]) {
      if (eat(o)) {
        if (target.op !== "var" && target.op !== "index") fail("cannot assign to this");
        return s("set", { o: o[0] + "=", target, a: { op: "lit", v: 1 } });
      }
    }
    for (const o of ["=", "+=", "-=", "*=", "/=", "**="]) {
      if (eat(o)) {
        if (target.op !== "var" && target.op !== "index") fail("cannot assign to this");
        return s("set", { o, target, a: expr() });
      }
    }
    if (!["call", "method", "super"].includes(target.op)) fail("unknown command" + (target.op === "var" ? suggest(target.name, WORDS) : ""));
    return s("expr", { a: target });
  }

  const program = [];
  skip();
  const errors = [];
  while (t[p].type !== "end") {
    const start = p;
    try {
      program.push(statement());
      if (!is("\n") && t[p].type !== "end") fail("one command per line");
    } catch (err) {
      errors.push(err.message);
      if (errors.length === 5) break;
      // Skip to the end of the broken command, including its { } block
      let open = 0;
      for (p = start; t[p].type !== "end"; p++) {
        if (t[p].type === "sym") open += t[p].v === "{" ? 1 : t[p].v === "}" ? -1 : 0;
        if (t[p].type === "nl" && open <= 0) break;
      }
    }
    skip();
  }
  if (errors.length) throw new Error(errors.join("\n"));
  return program;
}

function format(code) {
  const source = code.replace(/\r/g, "");
  const tokens = lex(source);
  const keep = new Set();
  for (const m of source.matchAll(/`[^`]*`|\/\*[\s\S]*?\*\//g)) {
    const first = source.slice(0, m.index).split("\n").length;
    for (let i = 1; i < m[0].split("\n").length; i++) keep.add(first + i);
  }
  let depth = 0;
  const out = source.split("\n").map((line, i) => {
    const braces = tokens.filter((t) => t.line === i + 1 && t.type === "sym" && "{}[]".includes(t.v));
    const indent = Math.max(0, depth - (/^\s*[}\]]/.test(line) ? 1 : 0));
    for (const t of braces) depth += "{[".includes(t.v) ? 1 : -1;
    if (keep.has(i + 1)) return line;
    return line.trim() ? "  ".repeat(indent) + line.trim() : "";
  });
  return out.join("\n");
}
module.exports = { lex, parse, suggest, format };
