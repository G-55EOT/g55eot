const crypto = require("crypto");

// Text-only WebSocket: what the function returns is sent to everyone on the same path
const frame = (text) => {
  const body = Buffer.from(text);
  const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 255]);
  return Buffer.concat([head, body]);
};

exports.attach = (server, ctx) => {
  const clients = new Map();
  server.on("upgrade", (req, socket) => {
    const route = req.url.split("?")[0];
    const handler = ctx.sockets.get(route);
    const key = req.headers["sec-websocket-key"];
    const origin = req.headers.origin;
    socket.on("error", () => socket.destroy());
    if (!handler || !key || clients.size >= 50 || (origin && origin.replace(/^https?:\/\//, "") !== req.headers.host)) return socket.destroy();
    const accept = crypto.createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    clients.set(socket, route);
    socket.on("close", () => clients.delete(socket));
    socket.on("end", () => socket.end());
    let buffer = Buffer.alloc(0), count = 0, since = Date.now();
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length > 16000) return socket.destroy();
      while (buffer.length >= 6) {
        let size = buffer[1] & 127, start = 2;
        if (size === 126) { if (buffer.length < 8) return; size = buffer.readUInt16BE(2); start = 4; }
        // Only complete, masked, short text messages are accepted
        if (buffer[0] !== 0x81 || !(buffer[1] & 128) || size === 127 || size > 4000) return socket.destroy();
        if (buffer.length < start + 4 + size) return;
        const mask = buffer.subarray(start, start + 4);
        const body = Buffer.from(buffer.subarray(start + 4, start + 4 + size)).map((b, i) => b ^ mask[i % 4]);
        buffer = buffer.subarray(start + 4 + size);
        if (Date.now() - since > 10000) { count = 0; since = Date.now(); }
        if (++count > 20) return socket.destroy();
        ctx.render(handler, Buffer.from(body).toString("utf8")).then((answer) => {
          if (answer === "" || answer === null) return;
          const out = frame(String(ctx.json(answer)).slice(0, 4000));
          for (const [client, where] of clients) if (where === route && client.writableLength < 100000) client.write(out);
        }).catch((e) => console.log("EOT socket error: " + e.message));
      }
    });
  });
};

exports.page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Chat</title>
<style>body{font:16px system-ui;max-width:600px;margin:auto;padding:16px;background:#0d0b1a;color:#ebe8f7}input{width:100%;padding:10px;box-sizing:border-box}</style>
<div id="log"></div><input id="msg" maxlength="500" placeholder="Message, then Enter">
<script>
const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + location.pathname);
const add = (t) => { const p = document.createElement("p"); p.textContent = t; document.getElementById("log").append(p); };
ws.onmessage = (e) => add(e.data);
ws.onclose = () => add("Disconnected");
document.getElementById("msg").onkeydown = (e) => { if (e.key === "Enter" && e.target.value && ws.readyState === 1) { ws.send(e.target.value); e.target.value = ""; } };
</script>`;
