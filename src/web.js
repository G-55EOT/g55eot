const fs = require("fs");
const path = require("path");
const uploads = require("./uploads");
const socket = require("./socket");
const respond = require("./respond");
const http = require("http");

// ctx: { pages, assets, fallback, render(handler, request) }
module.exports = function startServer(ctx) {
  const hits = new Map();
  setInterval(() => hits.clear(), 60000).unref();

  const server = http.createServer(async (req, res) => {
    const send = (status, type, body, csp = "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self'; form-action 'self'") => {
      res.writeHead(status, { "Content-Type": type, "Content-Security-Policy": csp, "X-Content-Type-Options": "nosniff" });
      res.end(body);
    };
    if (process.env.EOT_LOG) res.on("finish", () => console.log(`${new Date().toISOString()} ${req.method} ${req.url.split("?")[0]} ${res.statusCode}`));
    try {
      const ip = req.socket.remoteAddress;
      hits.set(ip, (hits.get(ip) || 0) + 1);
      if (hits.get(ip) > (Number(process.env.EOT_RATE_LIMIT) || 120)) return send(429, "text/plain", "Too many requests");

      const url = new URL(req.url, "http://localhost");
      const route = url.pathname.replace(/(.)\/$/, "$1");
      const play = path.join(__dirname, "..", "eot-playground.html");
      if (route === "/play" && fs.existsSync(play))
        return send(200, "text/html; charset=utf-8", fs.readFileSync(play), "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'");
      if (ctx.sockets.has(route))
        return send(200, "text/html; charset=utf-8", socket.page, "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'");
      if (ctx.assets.has(route)) {
        const asset = ctx.assets.get(route);
        res.setHeader("Cache-Control", "public, max-age=3600");
        return send(200, asset.type, fs.readFileSync(asset.file));
      }
      let page = ctx.pages.get(route), status = 200;
      const params = new Map();
      if (page === undefined) {
        const parts = route.split("/");
        for (const [pattern, handler] of ctx.pages) {
          const wanted = pattern.split("/");
          if (!pattern.includes("/:") || wanted.length !== parts.length) continue;
          if (!wanted.every((w, i) => (w.startsWith(":") ? parts[i] !== "" : w === parts[i]))) continue;
          wanted.forEach((w, i) => w.startsWith(":") && params.set(w.slice(1), decodeURIComponent(parts[i])));
          page = handler;
          break;
        }
      }
      if (page === undefined) {
        page = ctx.pages.get("404");
        status = 404;
        if (page === undefined) return send(404, "text/plain; charset=utf-8", ctx.fallback);
      }

      if (page?.fn) {
        const multipart = (req.headers["content-type"] || "").startsWith("multipart/form-data");
        const limit = multipart ? 1000000 : 10000;
        const parts = [];
        let size = 0;
        for await (const part of req) {
          size += part.length;
          if (size > limit) return send(413, "text/plain", "Form too big");
          parts.push(part);
        }
        const body = Buffer.concat(parts);
        const { form, files } = multipart
          ? await uploads.parse(body, req.headers["content-type"])
          : { form: new Map(new URLSearchParams(body.toString("utf8"))), files: new Map() };
        const request = new Map([
          ["path", route],
          ["params", params],
          ["query", new Map(url.searchParams)],
          ["form", form],
          ["files", files],
          ["method", req.method],
          ["cookie", /(?:^|; )session=([a-f0-9]{64})/.exec(req.headers.cookie || "")?.[1] ?? ""],
        ]);
        const origin = req.headers.origin;
        if (req.method === "POST" && origin && origin.replace(/^https?:\/\//, "") !== req.headers.host)
          return send(403, "text/plain", "Cross-site request blocked");
        page = await ctx.render(page, request);
        if (page instanceof Map && (page.has("cookie") || page.has("redirect"))) {
          if (page.has("cookie")) {
            const token = String(page.get("cookie"));
            if (!/^[a-f0-9]{0,64}$/.test(token)) throw new Error("Bad cookie");
            const secure = process.env.EOT_HTTPS ? "; Secure" : "";
            res.setHeader("Set-Cookie", `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${token ? 3600 : 0}${secure}`);
          }
          const to = String(page.get("redirect") ?? "/");
          if (!/^\/(?![\/\\])[\w\-\/?=&.]*$/.test(to)) throw new Error("Redirect must be a local path");
          res.writeHead(303, { Location: to });
          return res.end();
        }
      }
      const custom = respond.get(page);
      if (custom) {
        for (const [name, value] of custom.headers) res.setHeader(name, value);
        return send(custom.status, custom.type, custom.body);
      }
      const layout = ctx.pages.get("layout");
      if (layout?.fn && typeof page === "string" && !route.endsWith(".css")) {
        const request = new Map([["path", route], ["params", params]]);
        page = await ctx.render(layout, page, request);
      }
      if (typeof page !== "string") return send(status, "application/json", ctx.json(page));
      send(status, (route.endsWith(".css") ? "text/css" : "text/html") + "; charset=utf-8", page);
    } catch (err) {
      console.log("EOT web error: " + err.message);
      send(500, "text/plain", "Server error");
    }
  });
  socket.attach(server, ctx);
  server.on("error", (err) => console.log("EOT error: " + err.message));
  const port = Number(process.env.SERVER_PORT) || 3000;
  server.listen(port, () => console.log("Web server on port " + port));
  return server;
};
