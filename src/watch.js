const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

// Restarts the program every time the file is saved
module.exports = function watch(name) {
  const file = path.resolve(name || "main.eot");
  let child;
  const start = () => {
    if (child) child.kill();
    console.log("--- Running " + path.basename(file) + " (Ctrl+C to stop) ---");
    child = spawn(process.execPath, [path.join(__dirname, "..", "eot.js"), file], { stdio: "inherit" });
  };
  fs.watchFile(file, { interval: 500 }, start);
  start();
};
