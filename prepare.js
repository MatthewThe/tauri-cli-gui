// Prepares a build of the GUI for one project:
//   node prepare.js <config_dir> <backend_dir> [version]
// config_dir holds gui.json and icon.png; backend_dir holds the executable
// app.executable (.exe on Windows) and anything it needs next to it.
// Writes ui/gui.json, src-tauri/backend/, src-tauri/icons/ and
// src-tauri/tauri.conf.json; then `cargo tauri dev` or `cargo tauri build`
// in src-tauri.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { validateConfig } = require("./ui/args.js");

function fail(msg) {
  console.error("prepare.js: " + msg);
  process.exit(1);
}

const [configDir, backendDir, version = "0.0.0"] = process.argv.slice(2);
if (!configDir || !backendDir) fail("usage: node prepare.js <config_dir> <backend_dir> [version]");
if (!/^\d+\.\d+\.\d+$/.test(version)) fail("version must be <major>.<minor>.<patch>, not " + version);

const configFile = path.join(configDir, "gui.json");
const config = JSON.parse(fs.readFileSync(configFile, "utf8"));
const problems = validateConfig(config);
if (problems.length) fail(configFile + ":\n  " + problems.join("\n  "));
const app = config.app;

const exe = path.join(backendDir, app.executable + (process.platform === "win32" ? ".exe" : ""));
if (!fs.existsSync(exe)) fail("the backend executable " + exe + " does not exist");

const here = __dirname, tauri = path.join(here, "src-tauri");
fs.copyFileSync(configFile, path.join(here, "ui", "gui.json"));
fs.rmSync(path.join(tauri, "backend"), { recursive: true, force: true });
fs.cpSync(backendDir, path.join(tauri, "backend"), { recursive: true });

// TAURI_CLI: the Tauri CLI command, e.g. "tauri" from npm (@tauri-apps/cli)
const [cli, ...cliArgs] = (process.env.TAURI_CLI || "cargo tauri").split(" ");
// Windows runs an npm command (tauri.cmd) only through the shell, which needs the paths quoted
const win = process.platform === "win32", q = s => (win ? '"' + s + '"' : s);
const icon = spawnSync(cli, [...cliArgs, "icon", q(path.join(configDir, "icon.png")), "-o", q(path.join(tauri, "icons"))],
  { stdio: "inherit", shell: win });
if (icon.status !== 0) fail(cli + " icon failed" + (icon.error ? ": " + icon.error.message : ""));

const depends = app.linux_depends || {};
const conf = {
  $schema: "https://schema.tauri.app/config/2",
  productName: app.package_name,
  mainBinaryName: app.package_name,
  version,
  identifier: app.identifier,
  build: { frontendDist: "../ui" },
  app: {
    withGlobalTauri: true,
    windows: [{ label: "main", title: app.name, width: 1150, height: 760, minWidth: 700, minHeight: 500 }],
    security: { csp: "default-src 'self'; style-src 'self' 'unsafe-inline'" },
  },
  plugins: { shell: { open: true } },
  bundle: {
    active: true,
    targets: ["deb", "rpm", "dmg", "nsis"],
    publisher: app.publisher,
    copyright: app.publisher,
    license: app.license,
    homepage: app.homepage,
    shortDescription: app.description,
    category: "Utility",
    icon: ["icons/32x32.png", "icons/128x128.png", "icons/128x128@2x.png", "icons/icon.icns", "icons/icon.ico"],
    linux: { deb: { depends: depends.deb || [] }, rpm: { depends: depends.rpm || [] } },
    resources: { "backend/": "backend/" },
  },
};
fs.writeFileSync(path.join(tauri, "tauri.conf.json"), JSON.stringify(conf, null, 2) + "\n");
console.log("Prepared " + app.name + " " + version + " with the backend " + exe);
