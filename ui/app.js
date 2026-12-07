// The form is built from gui.json (see args.js for how values become
// command line arguments); the Rust side (src-tauri/src/main.rs) reads and
// writes files and runs the backend executable.
"use strict";

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const dialog = window.__TAURI__.dialog;
const $ = id => document.getElementById(id);

let config, app;
let tab; // the active tab's id, with tabs
const fields = new Map(); // flag -> the option's field element
let running = false, stopping = false;

function log(text) {
  const el = $("log");
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
  el.append(text + "\n");
  if (atBottom) el.scrollTop = el.scrollHeight;
}

const idOf = flag => "opt" + flag;

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) e[k] = v;
  e.append(...children);
  return e;
}

function filters(o) {
  return o.extensions ? [{ name: o.extensions.join(", "), extensions: o.extensions }] : [];
}

// The input of one column cell of a file-list row.
function cellInput(c, value, label) {
  if (c.type === "select")
    return el("select", { ariaLabel: label }, ...c.choices.map(x => el("option", { value: x, selected: x === value }, x)));
  return el("input", { type: c.type, ariaLabel: label, value, min: c.min, max: c.max, step: c.step ?? "any", spellcheck: false });
}

// A row of a file-list with columns: the path, its column cells, a remove button.
function fileRow(o, path, cells) {
  const remove = el("button", { type: "button", title: "Remove", ariaLabel: "Remove " + path }, "×");
  const tr = el("tr", {}, el("td", { className: "path", title: path }, el("bdi", {}, path)),
    ...o.columns.map((c, j) => el("td", {}, cellInput(c, cells[j], c.label + " for " + path))),
    el("td", {}, remove));
  tr.dataset.path = path;
  remove.onclick = () => tr.remove();
  return tr;
}

function setFileList(o, paths, values) {
  const e = $(idOf(o.flag));
  if (!o.columns) return e.replaceChildren(...paths.map(f => el("option", { value: f }, f)));
  e.replaceChildren(...paths.map((f, i) => fileRow(o, f, o.columns.map(c => values[c.flag][i] ?? defaultCell(c)))));
}

const defaultCell = c => c.default === undefined ? "" : String(c.default);

// One labelled field per option, in the order of gui.json.
function renderField(o) {
  const id = idOf(o.flag);
  const info = el("span", { className: "info", title: o.help, tabIndex: 0, ariaLabel: o.help }, "ⓘ");
  const label = el("label", { className: "label", htmlFor: id }, o.label, " ", info);
  const num = (extra = {}) => el("input", { id, type: "number", min: o.min, max: o.max, step: o.step ?? "any",
    placeholder: o.placeholder, ...extra });
  let control;
  switch (o.type) {
    case "file-list": {
      const list = o.columns
        ? el("tbody", { id })
        : el("select", { id, multiple: true, size: 4, className: "file-list" });
      const add = el("button", { type: "button" }, "Add files…");
      const remove = el("button", { type: "button" }, o.columns ? "Remove all" : "Remove selected");
      add.onclick = async () => {
        const files = await dialog.open({ multiple: true, filters: filters(o) });
        for (const f of files || []) list.append(o.columns ? fileRow(o, f, o.columns.map(defaultCell)) : el("option", { value: f }, f));
      };
      remove.onclick = () => o.columns ? list.replaceChildren()
        : [...list.selectedOptions].forEach(opt => opt.remove());
      const view = o.columns
        ? el("div", { className: "file-table" }, el("table", {},
            el("thead", {}, el("tr", {}, el("th", {}, "File"), ...o.columns.map(c => el("th", {}, c.label)), el("th"))), list))
        : list;
      control = el("div", { className: "stack" }, view, el("div", { className: "row" }, add, remove));
      break;
    }
    case "folder":
    case "file":
    case "save-file": {
      const input = el("input", { id, type: "text", placeholder: o.placeholder, spellcheck: false });
      const browse = el("button", { type: "button" }, "Browse…");
      browse.onclick = async () => {
        const p = o.type === "folder" ? await dialog.open({ directory: true })
          : o.type === "file" ? await dialog.open({ multiple: false, filters: filters(o) })
          : await dialog.save({ filters: filters(o), defaultPath: input.value || undefined });
        if (p) { input.value = p; refresh(); }
      };
      control = el("div", { className: "row" }, input, browse);
      break;
    }
    case "number":
      control = num();
      break;
    case "number-unit":
      control = el("div", { className: "row" }, num(),
        el("select", { id: id + "-unit", ariaLabel: o.label + " unit" },
          ...o.units.map(u => el("option", { value: u }, u))));
      break;
    case "select":
      control = el("select", { id },
        el("option", { value: "" }, "default" + (o.placeholder ? " (" + o.placeholder + ")" : "")),
        ...o.choices.map(c => el("option", { value: c }, c)));
      break;
    case "checkbox":
      return el("div", { className: "field check" }, el("input", { id, type: "checkbox" }), label);
    case "text":
      control = el("input", { id, type: "text", placeholder: o.placeholder, spellcheck: false });
      break;
  }
  return el("div", { className: o.type === "file-list" ? "field field-grow" : "field" }, label, control);
}

function getValues() {
  const values = { extra: $("extra").value };
  if (config.tabs) values["@tab"] = tab;
  for (const o of config.options) {
    const e = $(idOf(o.flag));
    if (o.type === "file-list" && o.columns) {
      const rows = [...e.children];
      values[o.flag] = rows.map(tr => tr.dataset.path);
      o.columns.forEach((c, j) => { values[c.flag] = rows.map(tr => tr.querySelectorAll("input, select")[j].value); });
    } else if (o.type === "file-list") values[o.flag] = [...e.options].map(opt => opt.value);
    else if (o.type === "checkbox") values[o.flag] = e.checked;
    else if (o.type === "number-unit") values[o.flag] = { value: e.value, unit: $(idOf(o.flag) + "-unit").value };
    else values[o.flag] = e.value;
  }
  return values;
}

function setValues(values) {
  $("extra").value = values.extra;
  if (config.tabs) tab = values["@tab"];
  for (const o of config.options) {
    const e = $(idOf(o.flag)), v = values[o.flag];
    if (o.type === "file-list") setFileList(o, v, values);
    else if (o.type === "checkbox") e.checked = v;
    else if (o.type === "number-unit") { e.value = v.value; $(idOf(o.flag) + "-unit").value = v.unit; }
    else {
      // a value the dropdown does not offer would otherwise vanish silently
      if (o.type === "select" && v && !o.choices.includes(v)) e.append(el("option", { value: v }, v));
      e.value = v;
    }
  }
  refresh();
}

// Shows the active tab's fields and disables those whose enabled_if fails.
function refresh() {
  const values = getValues();
  for (const b of $("tabs").children) b.ariaSelected = String(b.dataset.tab === tab);
  for (const o of config.options) {
    const f = fields.get(o.flag);
    f.hidden = o.tab !== undefined && o.tab !== tab;
    const off = !f.hidden && !CliArgs.isActive(config, o, values);
    f.classList.toggle("disabled", off);
    for (const c of f.querySelectorAll("input, select, button")) c.disabled = off;
  }
}

const joinPath = (folder, name) => {
  const sep = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return folder.replace(/[\\/]+$/, "") + sep + name;
};

// Checks the form, writes each pass "file" file list into its folder;
// returns { values, listFiles } or null.
async function prepare() {
  const values = getValues();
  const problems = CliArgs.validate(config, values);
  if (problems.length) {
    problems.forEach(log);
    return null;
  }
  const listFiles = {};
  for (const o of config.options) {
    if (o.type !== "file-list" || o.pass !== "file" || !CliArgs.isActive(config, o, values) || !values[o.flag].length) continue;
    const folder = values[o.pass_file_dir].trim();
    listFiles[o.flag] = joinPath(folder, o.pass_file);
    try {
      await invoke("mkdir", { path: folder });
      await invoke("write_text", { path: listFiles[o.flag], text: values[o.flag].join("\n") + "\n" });
    } catch (e) {
      log("Could not write " + listFiles[o.flag] + ": " + e);
      return null;
    }
  }
  return { values, listFiles };
}

async function onRun() {
  if (running) {
    log("Stopping " + app.name + ".");
    stopping = true;
    await invoke("stop").catch(e => log("Could not stop " + app.name + ": " + e));
    return;
  }
  const p = await prepare();
  if (!p) { log("Could not start " + app.name + ", fix the issues above and try again."); return; }
  const args = CliArgs.prefixArgs(config, p.values).concat(CliArgs.buildArgs(config, p.values, p.listFiles));
  log("Command: " + app.executable + " " + CliArgs.joinArgs(args));
  try {
    await invoke("run", { args });
    setRunning(true);
  } catch (e) {
    log(app.name + " failed to start: " + e);
  }
}

function setRunning(r) {
  running = r;
  stopping = false;
  $("run").textContent = (r ? "Stop " : "Run ") + app.name;
  $("run").classList.toggle("danger", r);
}

async function saveParams() {
  const p = await prepare();
  if (!p) { log("Could not save the parameter file, fix the issues above and try again."); return; }
  const path = await dialog.save({ defaultPath: app.params_file_name || app.package_name + "_params.txt" });
  if (!path) return;
  try {
    await invoke("write_text", { path, text: CliArgs.paramsText(config, p.values, p.listFiles) });
    log("Saved parameters to " + path);
  } catch (e) {
    log("Could not save the parameter file: " + e);
  }
}

async function openParams() {
  const path = await dialog.open({ multiple: false });
  if (!path) return;
  try {
    const { values, listFiles, problems } = CliArgs.parseParams(config, await invoke("read_text", { path }));
    problems.forEach(p => log("In " + path + ": " + p));
    for (const [flag, file] of Object.entries(listFiles)) {
      try {
        values[flag] = (await invoke("read_text", { path: file })).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      } catch (e) {
        log("Could not read the file list " + file + ": " + e);
      }
    }
    setValues(values);
    log("Loaded parameters from " + path);
  } catch (e) {
    log("Could not read the parameter file: " + e);
  }
}

async function saveLog() {
  const path = await dialog.save({ defaultPath: app.log_file_name || app.package_name + ".log",
    filters: [{ name: "Log file", extensions: ["log", "txt"] }] });
  if (!path) return;
  await invoke("write_text", { path, text: $("log").textContent })
    .then(() => log("Saved log to " + path), e => log("Could not save the log: " + e));
}

async function main() {
  config = await (await fetch("gui.json")).json();
  const problems = CliArgs.validateConfig(config);
  if (problems.length) throw new Error("gui.json:\n" + problems.join("\n"));
  app = config.app;

  document.title = app.name;
  $("help-title").textContent = "Using " + app.name;
  // trusted: gui.json is bundled with the app, written by its developers
  $("help-body").innerHTML = [].concat(app.help_html || "<p>Hover over ⓘ for what an option does.</p>").join("\n");
  $("footer").innerHTML = app.footer_html || "";
  if (app.extra_placeholder) $("extra").placeholder = app.extra_placeholder;
  for (const t of config.tabs || []) {
    const b = el("button", { type: "button", role: "tab" }, t.label);
    b.dataset.tab = t.id;
    b.onclick = () => { tab = t.id; refresh(); };
    $("tabs").append(b);
  }
  $("tabs").hidden = !config.tabs;
  for (const o of config.options) {
    const f = renderField(o);
    fields.set(o.flag, f);
    $(o.section === "advanced" ? "advanced-options" : "main-options").append(f);
  }
  setValues(CliArgs.defaultValues(config));
  setRunning(false);
  for (const f of ["main-options", "advanced-options"]) $(f).addEventListener("change", refresh);

  $("run").onclick = onRun;
  $("open-params").onclick = openParams;
  $("save-params").onclick = saveParams;
  $("clear-log").onclick = () => $("log").replaceChildren();
  $("save-log").onclick = saveLog;
  $("help").onclick = () => $("help-dialog").showModal();
  for (const f of document.querySelectorAll("form")) f.onsubmit = e => { if (f.method !== "dialog") e.preventDefault(); };
  document.addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === "o") { e.preventDefault(); openParams(); }
    if (e.key === "s") { e.preventDefault(); saveParams(); }
  });
  // links open in the system browser, not in the app window
  document.addEventListener("click", e => {
    const a = e.target.closest("a[href^='http']");
    if (a) { e.preventDefault(); window.__TAURI__.shell.open(a.href); }
  });

  await listen("output", e => log(e.payload));
  await listen("exit", e => {
    const code = e.payload;
    log(stopping ? app.name + " was stopped."
      : code === 0 ? app.name + " finished successfully."
      : app.name + " failed (exit code " + code + ").");
    setRunning(false);
  });

  $("version").textContent = app.name + " v" + await window.__TAURI__.app.getVersion();
}

main().catch(e => log("Error: " + e.message));
