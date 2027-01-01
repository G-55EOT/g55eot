const https = require("https");
const dns = require("dns").promises;
const net = require("net");
const { MAX_SIZE } = require("./config");

// Two lists: mixing IPv4 and IPv6 rules in one would block every IPv4 address
const v4 = new net.BlockList(), v6 = new net.BlockList();
for (const [ip, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]])
  v4.addSubnet(ip, bits, "ipv4");
for (const [ip, bits] of [["::", 96], ["::ffff:0:0", 96], ["64:ff9b::", 96], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]])
  v6.addSubnet(ip, bits, "ipv6");
const isPrivate = (address, family) => (family === 6 ? v6.check(address, "ipv6") : v4.check(address, "ipv4"));

async function safeFetch(link) {
  const url = new URL(String(link));
  if (url.protocol !== "https:") throw new Error("Only https links");
  const found = await dns.lookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true });
  if (!found.length || found.some((a) => isPrivate(a.address, a.family))) throw new Error("Private address blocked");
  const { address, family } = found[0];
  return new Promise((resolve, reject) => {
    // The connection uses the address that was just checked
    const lookup = (host, options, done) => (options.all ? done(null, [{ address, family }]) : done(null, address, family));
    const req = https.get(url, { lookup, signal: AbortSignal.timeout(5000) }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400) return req.destroy(new Error("Redirects are not allowed"));
      let size = 0;
      const parts = [];
      res.on("data", (part) => {
        if ((size += part.length) > MAX_SIZE) return req.destroy(new Error("Answer too big"));
        parts.push(part);
      });
      res.on("end", () => resolve(Buffer.concat(parts).toString()));
      res.on("error", reject);
    });
    req.on("error", reject);
  });
}
module.exports = { safeFetch, isPrivate };
