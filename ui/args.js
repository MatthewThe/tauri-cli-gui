// Config checking, command line building and parameter file parsing, kept
// free of Tauri so that node --test can run it (tests/args.test.js) and
// prepare.js can validate gui.json. Loaded as a plain script in the page,
// where it defines the global CliArgs.
//
// Form values: values[flag] per option, values.extra (the extra parameters
// line), values["@tab"] (the active tab's id, with tabs) and, for each
// column of a file-list, values[column flag] = one string per file.
(function (root) {
  "use strict";

  const TYPES = ["file-list", "number", "number-unit", "select", "checkbox", "text", "folder", "file", "save-file"];
  const COLUMN_TYPES = ["text", "number", "select"];

  // Splits a command line into arguments: whitespace separates them, double
  // quotes group them, and inside quotes \" and \\ stand for " and \.
  function splitArgs(line) {
    const args = [];
    let cur = "", inQuotes = false, started = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (inQuotes) {
        if (c === "\\" && (line[i + 1] === '"' || line[i + 1] === "\\")) cur += line[++i];
        else if (c === '"') inQuotes = false;
        else cur += c;
      } else if (c === '"') {
        inQuotes = started = true;
      } else if (/\s/.test(c)) {
        if (started) args.push(cur);
        cur = ""; started = false;
      } else {
        cur += c; started = true;
      }
    }
    if (inQuotes) throw new Error("unclosed quote in: " + line);
    if (started) args.push(cur);
    return args;
  }

  function quoteArg(a) {
    return a === "" || /[\s"]/.test(a) ? '"' + a.replace(/(["\\])/g, "\\$1") + '"' : a;
  }

  function joinArgs(args) {
    return args.map(quoteArg).join(" ");
  }

  // Problems with gui.json, as messages; empty if there are none.
  function validateConfig(config) {
    const p = [];
    const str = v => typeof v === "string" && v !== "";
    const strList = v => Array.isArray(v) && v.every(s => typeof s === "string");
    if (config.schema_version !== 1) p.push("schema_version must be 1.");
    const app = config.app || {};
    for (const k of ["name", "package_name", "identifier", "executable"])
      if (!str(app[k])) p.push("app." + k + " is not set.");
    if (str(app.package_name) && !/^[a-z0-9][a-z0-9-]*$/.test(app.package_name))
      p.push("app.package_name must be lower case letters, digits and -.");
    if (app.prefix_args !== undefined && !strList(app.prefix_args)) p.push("app.prefix_args must be a list of strings.");
    const tabIds = new Set();
    for (const t of config.tabs || []) {
      if (!str(t.id) || !str(t.label)) p.push("A tab needs an id and a label.");
      if (tabIds.has(t.id)) p.push("Tab " + t.id + " is defined twice.");
      tabIds.add(t.id);
      if (t.prefix_args !== undefined && !strList(t.prefix_args)) p.push("Tab " + t.id + ": prefix_args must be a list of strings.");
    }
    if (config.tabs !== undefined && tabIds.size === 0) p.push("tabs must not be empty; leave it out instead.");
    const options = config.options;
    if (!Array.isArray(options) || options.length === 0) return p.concat("options must be a non-empty list.");
    const byFlag = new Map(), flags = new Set();
    const addFlag = (f, where) => {
      if (!str(f) || f[0] !== "-") p.push(where + ": flag must start with -.");
      else if (flags.has(f)) p.push(f + " is defined twice.");
      flags.add(f);
    };
    for (const o of options) {
      const at = "Option " + (o.flag || o.label || "?");
      addFlag(o.flag, at);
      byFlag.set(o.flag, o);
      if (!TYPES.includes(o.type)) p.push(at + ": unknown type " + o.type + ".");
      if (!str(o.label) || !str(o.help)) p.push(at + ": label and help are required.");
      if (!["main", "advanced"].includes(o.section)) p.push(at + ": section must be main or advanced.");
      if (o.tab !== undefined && !tabIds.has(o.tab)) p.push(at + ": unknown tab " + o.tab + ".");
      if (o.type === "number-unit" && !(Array.isArray(o.units) && o.units.length)) p.push(at + ": units are required.");
      if (o.type === "select" && !(Array.isArray(o.choices) && o.choices.length)) p.push(at + ": choices are required.");
      if (o.type === "file-list") {
        if (!["file", "values"].includes(o.pass)) p.push(at + ": pass must be file or values.");
        if (o.pass === "file" && !(str(o.pass_file) && str(o.pass_file_dir))) p.push(at + ": pass file needs pass_file and pass_file_dir.");
        if (o.columns && o.pass !== "values") p.push(at + ": columns need pass values.");
        for (const c of o.columns || []) {
          addFlag(c.flag, at + ", column " + (c.label || "?"));
          if (!COLUMN_TYPES.includes(c.type) || !str(c.label)) p.push(at + ", column " + c.flag + ": needs a label and type text, number or select.");
          if (c.type === "select" && !(Array.isArray(c.choices) && c.choices.length)) p.push(at + ", column " + c.flag + ": choices are required.");
        }
      }
    }
    // checks that need every option
    for (const o of options) {
      const at = "Option " + o.flag;
      if (o.type === "file-list" && o.pass === "file") {
        const d = byFlag.get(o.pass_file_dir);
        if (!d || d.type !== "folder" || !d.required || (d.tab !== undefined && d.tab !== o.tab) || d.enabled_if)
          p.push(at + ": pass_file_dir must name a required folder option on the same tab.");
      }
      if (o.enabled_if !== undefined) {
        const r = byFlag.get(o.enabled_if.flag);
        if (!r || r === o) p.push(at + ": enabled_if names an unknown flag.");
        else if (r.type === "checkbox" ? typeof o.enabled_if.value !== "boolean" : typeof o.enabled_if.value !== "string")
          p.push(at + ": enabled_if value must be a boolean for a checkbox, a string otherwise.");
      }
    }
    // an enabled_if loop would make isActive recurse forever
    for (const o of options) {
      const seen = new Set();
      for (let x = o; x && x.enabled_if; x = byFlag.get(x.enabled_if.flag)) {
        if (seen.has(x)) { p.push("Option " + o.flag + ": enabled_if loops."); break; }
        seen.add(x);
      }
    }
    return p;
  }

  // The empty form: defaults filled in, everything else blank.
  function defaultValues(config) {
    const values = { extra: "" };
    if (config.tabs) values["@tab"] = config.tabs[0].id;
    for (const o of config.options) {
      const d = o.default === undefined ? "" : String(o.default);
      if (o.type === "file-list") {
        values[o.flag] = [];
        for (const c of o.columns || []) values[c.flag] = [];
      } else if (o.type === "checkbox") values[o.flag] = o.default === true;
      else if (o.type === "number-unit") values[o.flag] = { value: d, unit: o.units[0] };
      else values[o.flag] = d;
    }
    return values;
  }

  // Whether an option is on the active tab and enabled by its enabled_if.
  function isActive(config, o, values) {
    if (o.tab !== undefined && o.tab !== values["@tab"]) return false;
    if (o.enabled_if === undefined) return true;
    const r = config.options.find(x => x.flag === o.enabled_if.flag);
    return isActive(config, r, values) && values[r.flag] === o.enabled_if.value;
  }

  // A column's value for file i: its own, or the column default.
  function cell(c, values, i) {
    const v = String(values[c.flag][i] ?? "").trim();
    return v !== "" ? v : c.default === undefined ? "" : String(c.default);
  }

  function checkNumber(label, s, spec, problems) {
    if (String(s).trim() === "") return;
    const n = Number(s);
    if (!isFinite(n)) problems.push(label + ": \"" + s + "\" is not a number.");
    else if ((spec.min !== undefined && n < spec.min) || (spec.max !== undefined && n > spec.max))
      problems.push(label + " must be between " + (spec.min ?? "-inf") + " and " + (spec.max ?? "inf") + ".");
  }

  // Problems that block a run, as messages; empty if there are none.
  function validate(config, values) {
    const problems = [];
    for (const o of config.options) {
      if (!isActive(config, o, values)) continue;
      const v = values[o.flag];
      const empty = o.type === "file-list" ? v.length === 0
        : o.type === "checkbox" ? false
        : o.type === "number-unit" ? String(v.value).trim() === "" : String(v).trim() === "";
      if (o.required && empty) problems.push(o.label + " is not set.");
      if (o.type === "number") checkNumber(o.label, v, o, problems);
      if (o.type === "number-unit") checkNumber(o.label, v.value, o, problems);
      for (const c of o.columns || []) {
        v.forEach((_, i) => {
          const s = cell(c, values, i), label = o.label + ", row " + (i + 1) + ", " + c.label;
          if (s === "") problems.push(label + " is not set.");
          else if (c.type === "number") checkNumber(label, s, c, problems);
        });
      }
    }
    try { splitArgs(values.extra); } catch (e) { problems.push("Extra parameters: " + e.message + "."); }
    return problems;
  }

  // The arguments before the form's: those of the active tab, or of the app.
  function prefixArgs(config, values) {
    const tab = (config.tabs || []).find(t => t.id === values["@tab"]);
    return (tab && tab.prefix_args) || config.app.prefix_args || [];
  }

  // The arguments after the prefix. An empty field is left out, so the
  // command line default applies; a field with a GUI default falls back to
  // it. listFiles[flag] is the file a pass "file" file-list is written to.
  function buildArgs(config, values, listFiles = {}) {
    const args = [];
    for (const o of config.options) {
      if (!isActive(config, o, values)) continue;
      const v = values[o.flag];
      if (o.type === "file-list") {
        if (!v.length) continue;
        if (o.pass === "file") args.push(o.flag, listFiles[o.flag]);
        else args.push(o.flag, ...v);
        for (const c of o.columns || []) args.push(c.flag, ...v.map((_, i) => cell(c, values, i)));
      } else if (o.type === "checkbox") {
        if (v) args.push(o.flag);
      } else if (o.type === "number-unit") {
        const n = String(v.value).trim() || (o.default === undefined ? "" : String(o.default));
        if (n !== "") args.push(o.flag, n + v.unit);
      } else {
        const s = String(v).trim() || (o.default === undefined ? "" : String(o.default));
        if (s !== "") args.push(o.flag, s);
      }
    }
    return args.concat(splitArgs(values.extra));
  }

  // A parameter file: the active tab as a comment, then the arguments.
  function paramsText(config, values, listFiles) {
    return (config.tabs ? "# tab: " + values["@tab"] + "\n" : "") + joinArgs(buildArgs(config, values, listFiles)) + "\n";
  }

  // Reads a parameter file: command line arguments, possibly over several
  // lines, lines starting with # ignored except "# tab: <id>". Arguments for
  // options the form does not show go to values.extra. A pass "file"
  // file-list gets the path of its list file in listFiles[flag]; the caller
  // reads the file and fills the list. Flags with several values (pass
  // "values", columns) take the arguments up to the next one starting with --.
  function parseParams(config, text) {
    const byFlag = new Map();
    for (const o of config.options) {
      byFlag.set(o.flag, o);
      for (const c of o.columns || []) byFlag.set(c.flag, { flag: c.flag, type: "column" });
    }
    const values = defaultValues(config), extra = [], problems = [], listFiles = {};
    const tokens = [];
    for (const line of text.split(/\r?\n/)) {
      const tab = /^\s*#\s*tab:\s*(\S+)\s*$/.exec(line);
      if (tab && (config.tabs || []).some(t => t.id === tab[1])) values["@tab"] = tab[1];
      if (line.trim() === "" || line.trim()[0] === "#") continue;
      tokens.push(...splitArgs(line));
    }
    for (let i = 0; i < tokens.length; i++) {
      const o = byFlag.get(tokens[i]);
      if (!o) { extra.push(tokens[i]); continue; }
      if (o.type === "checkbox") { values[o.flag] = true; continue; }
      if (o.type === "column" || (o.type === "file-list" && o.pass === "values")) {
        const list = [];
        while (i + 1 < tokens.length && !tokens[i + 1].startsWith("--")) list.push(tokens[++i]);
        if (!list.length) problems.push(o.flag + " has no value.");
        values[o.flag] = list;
        continue;
      }
      if (i + 1 >= tokens.length) { problems.push(o.flag + " has no value."); continue; }
      const v = tokens[++i];
      if (o.type === "file-list") listFiles[o.flag] = v;
      else if (o.type === "number-unit") {
        const unit = o.units.find(u => v.endsWith(u));
        // no unit: the first one, which the command line should assume too
        values[o.flag] = { value: unit ? v.slice(0, -unit.length) : v, unit: unit || o.units[0] };
      } else values[o.flag] = v;
    }
    values.extra = joinArgs(extra);
    return { values, listFiles, problems };
  }

  const api = { splitArgs, joinArgs, validateConfig, defaultValues, isActive, validate, prefixArgs, buildArgs, paramsText, parseParams };
  if (typeof module !== "undefined") module.exports = api;
  else root.CliArgs = api;
})(this);
