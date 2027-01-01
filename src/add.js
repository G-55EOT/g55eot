const fs = require("fs");
const path = require("path");

// Downloads one .eot library from GitHub into eot_modules/
module.exports = async function add(address) {
  try {
    const url = new URL(address);
    const name = path.basename(url.pathname);
    if (url.protocol !== "https:" || url.hostname !== "raw.githubusercontent.com" || !/^[\w-]+\.eot$/.test(name))
      throw new Error("Use a raw.githubusercontent.com link to a .eot file");
    const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error("Download failed: " + res.status);
    const code = await res.text();
    if (code.length > 1e5) throw new Error("File too big");
    fs.mkdirSync("eot_modules", { recursive: true });
    fs.writeFileSync(path.join("eot_modules", name), code, { flag: "wx" });
    console.log(`Added. Read it, then use: import "eot_modules/${name}" as ${name.slice(0, -4).replace(/-/g, "_")}`);
  } catch (err) {
    console.log("Cannot add: " + err.message);
  }
};
