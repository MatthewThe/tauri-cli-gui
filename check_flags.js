// Fails if a flag in gui.json (options and file-list columns) is not in the
// backend's help text, e.g. after a flag was renamed.
// Usage: <executable> --help 2>&1 | node check_flags.js <config_dir>/gui.json
"use strict";
const fs = require("node:fs");

const config = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const help = fs.readFileSync(0, "utf8");
const flags = config.options.flatMap(o => [o.flag, ...(o.columns || []).map(c => c.flag)]);
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const missing = flags.filter(f => !new RegExp("(^|[\\s,\\[])" + escape(f) + "([\\s,=\\]]|$)", "m").test(help));
if (missing.length) {
  console.error("Not in " + config.app.executable + " --help: " + missing.join(" "));
  // e.g. a traceback when the executable cannot start
  console.error("\n" + config.app.executable + " --help printed:\n" + help.slice(0, 5000));
  process.exit(1);
}
console.log("All " + flags.length + " flags of gui.json are in " + config.app.executable + " --help.");
