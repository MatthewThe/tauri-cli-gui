// Run with: node --test tests/args.test.js
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const fs = require("node:fs");
const A = require("../ui/args.js");

const load = name => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", name, "gui.json"), "utf8"));
const mara = load("maracluster"), simsi = load("simsi_transfer"), picked = load("picked_group_fdr");
const examples = fs.readdirSync(path.join(__dirname, "..", "examples"));

test("every example config is valid", () => {
  for (const name of examples) assert.deepStrictEqual(A.validateConfig(load(name)), [], name);
});

test("validateConfig reports broken configs", () => {
  const bad = JSON.parse(JSON.stringify(picked));
  bad.schema_version = 2;
  bad.app.package_name = "Picked GUI";
  bad.options[0].tab = "nope";
  bad.options[2].enabled_if = { flag: "--do_quant", value: "yes" };
  bad.options[4].pass = "file";
  bad.options.push({ ...bad.options[5] }); // duplicate flag
  const p = A.validateConfig(bad);
  for (const s of ["schema_version", "package_name", "unknown tab", "enabled_if value", "columns need pass values",
    "pass file needs", "--protein_groups_out is defined twice"])
    assert.ok(p.some(m => m.includes(s)), s + " in\n" + p.join("\n"));
  const loop = { schema_version: 1, app: mara.app, options: [
    { flag: "--a", type: "checkbox", section: "main", label: "a", help: "a", enabled_if: { flag: "--b", value: true } },
    { flag: "--b", type: "checkbox", section: "main", label: "b", help: "b", enabled_if: { flag: "--a", value: true } }] };
  assert.ok(A.validateConfig(loop).some(m => m.includes("loops")));
});

test("splitArgs handles quotes and escapes", () => {
  assert.deepStrictEqual(A.splitArgs('  -a "b c"  d\\e "x\\"y\\\\" "" '), ["-a", "b c", "d\\e", 'x"y\\', ""]);
  assert.throws(() => A.splitArgs('"open'));
});

test("joinArgs round-trips through splitArgs", () => {
  const args = ["--specOut", "C:\\My Data\\out.mgf", "plain", 'a"b', ""];
  assert.deepStrictEqual(A.splitArgs(A.joinArgs(args)), args);
});

// MaRaCluster: the pre-extraction tests, unchanged in substance

test("maracluster buildArgs: defaults, empty advanced fields left out, checkboxes, extra", () => {
  const v = A.defaultValues(mara);
  v["--batch"] = ["/data/a.mzML"];
  v["--output-folder"] = "/out dir";
  v["--addSpecIds"] = true;
  v["--prefix"] = "  ";
  v.extra = '--verbatim 4 --lib "/my lib.mgf"';
  assert.deepStrictEqual(A.prefixArgs(mara, v), ["batch"]);
  assert.deepStrictEqual(A.buildArgs(mara, v, { "--batch": "/out dir/file_list.txt" }), [
    "--batch", "/out dir/file_list.txt", "--output-folder", "/out dir",
    "--pvalThreshold", "-10", "--precursorTolerance", "20ppm", "--addSpecIds",
    "--verbatim", "4", "--lib", "/my lib.mgf"]);
});

test("maracluster validate reports missing required fields and bad numbers", () => {
  const v = A.defaultValues(mara);
  v["--pvalThreshold"] = "5";
  v["--precursorTolerance"] = { value: "abc", unit: "Da" };
  v.extra = '"open';
  const p = A.validate(mara, v);
  assert.strictEqual(p.length, 5, p.join("\n"));
  v["--batch"] = ["a.ms2"]; v["--output-folder"] = "o"; v["--pvalThreshold"] = "-5";
  v["--precursorTolerance"].value = "0.5"; v.extra = "";
  assert.deepStrictEqual(A.validate(mara, v), []);
});

test("maracluster parseParams reads a Qt-era parameter file", () => {
  const text = "# saved by the Qt GUI\n --batch /out/file_list.txt --output-folder /out --pvalThreshold -15 --precursorTolerance 5Da --specOut /out/c.mgf --verbatim 1 --unknown x\n";
  const r = A.parseParams(mara, text);
  assert.deepStrictEqual(r.listFiles, { "--batch": "/out/file_list.txt" });
  assert.strictEqual(r.values["--output-folder"], "/out");
  assert.strictEqual(r.values["--pvalThreshold"], "-15");
  assert.deepStrictEqual(r.values["--precursorTolerance"], { value: "5", unit: "Da" });
  assert.strictEqual(r.values["--specOut"], "/out/c.mgf");
  assert.strictEqual(r.values["--verbatim"], "1");
  assert.strictEqual(r.values.extra, "--unknown x");
  assert.deepStrictEqual(r.problems, []);
});

test("maracluster parseParams: no unit means the first unit, missing value is a problem", () => {
  const r = A.parseParams(mara, "--precursorTolerance 10 --prefix");
  assert.deepStrictEqual(r.values["--precursorTolerance"], { value: "10", unit: "ppm" });
  assert.deepStrictEqual(r.problems, ["--prefix has no value."]);
});

test("maracluster buildArgs -> paramsText -> parseParams round-trips", () => {
  const v = A.defaultValues(mara);
  v["--batch"] = ["/a.mzML"];
  v["--output-folder"] = "/my out";
  v["--precursorTolerance"] = { value: "0.5", unit: "Da" };
  v["--consensusMethod"] = "ppm";
  v["--splitMassChargeStates"] = true;
  v.extra = '--lib "/x y.mgf"';
  const r = A.parseParams(mara, A.paramsText(mara, v, { "--batch": "/my out/file_list.txt" }));
  assert.deepStrictEqual(r.listFiles, { "--batch": "/my out/file_list.txt" });
  delete v["--batch"]; delete r.values["--batch"];
  assert.deepStrictEqual(r.values, v);
});

// SIMSI-Transfer: tabs

test("simsi tabs: only the active tab's options are validated and passed", () => {
  const v = A.defaultValues(simsi);
  assert.strictEqual(v["@tab"], "single");
  v["--output_folder"] = "/out";
  v["--meta_input_file"] = "/meta.tsv"; // on the other tab
  assert.deepStrictEqual(A.validate(simsi, v), ["MaxQuant txt folder is not set.", "Raw file folder is not set."]);
  v["@tab"] = "meta";
  assert.deepStrictEqual(A.validate(simsi, v), []);
  assert.deepStrictEqual(A.buildArgs(simsi, v), ["--meta_input_file", "/meta.tsv", "--output_folder", "/out", "--tmt_ms_level", "ms2"]);
});

test("simsi paramsText keeps the tab", () => {
  const v = A.defaultValues(simsi);
  v["@tab"] = "meta"; v["--meta_input_file"] = "/m.tsv"; v["--output_folder"] = "/o";
  const r = A.parseParams(simsi, A.paramsText(simsi, v));
  assert.deepStrictEqual(r.values, v);
});

// PickedGroupFDR: pass values, columns, enabled_if, tab prefix_args

test("picked file-list with columns: one value per file per column, defaults filled in", () => {
  const v = A.defaultValues(picked);
  v["--mq_evidence"] = ["/a/evidence.txt", "/b/evidence.txt"];
  v["--fasta"] = ["/h.fasta", "/c.fasta"];
  v["--enzyme"] = ["", "lys-c"];
  v["--cleavages"] = ["3"];
  v["--protein_groups_out"] = "/pg.txt";
  assert.deepStrictEqual(A.validate(picked, v), []);
  assert.deepStrictEqual(A.buildArgs(picked, v), [
    "--mq_evidence", "/a/evidence.txt", "/b/evidence.txt",
    "--fasta", "/h.fasta", "/c.fasta",
    "--enzyme", "trypsin", "lys-c", "--digestion", "full", "full", "--cleavages", "3", "2",
    "--min-length", "7", "7", "--max-length", "60", "60", "--special-aas", "KR", "KR",
    "--protein_groups_out", "/pg.txt", "--protein_group_fdr_threshold", "0.01"]);
});

test("picked columns are validated per row", () => {
  const v = A.defaultValues(picked);
  v["--mq_evidence"] = ["/e.txt"]; v["--protein_groups_out"] = "/pg.txt";
  v["--fasta"] = ["/h.fasta"]; v["--cleavages"] = ["-1"];
  assert.deepStrictEqual(A.validate(picked, v), ["Fasta files, row 1, Missed cleavages must be between 0 and inf."]);
});

test("picked enabled_if: LFQ option only with quantification", () => {
  const v = A.defaultValues(picked);
  const lfq = picked.options.find(o => o.flag === "--lfq_min_peptide_ratios");
  assert.strictEqual(A.isActive(picked, lfq, v), false);
  v["--do_quant"] = true;
  assert.strictEqual(A.isActive(picked, lfq, v), true);
  v["@tab"] = "percolator"; // --do_quant is not on this tab, so neither is lfq
  assert.strictEqual(A.isActive(picked, lfq, v), false);
});

test("picked round-trips columns and pass values through a parameter file", () => {
  const v = A.defaultValues(picked);
  v["@tab"] = "percolator";
  v["--perc_evidence"] = ["/p 1.tab", "/p2.tab"];
  v["--fasta"] = ["/h.fasta"];
  for (const c of picked.options.find(o => o.flag === "--fasta").columns) v[c.flag] = [String(c.default)];
  v["--protein_groups_out"] = "/pg.txt";
  v["--gene_level"] = true;
  const r = A.parseParams(picked, A.paramsText(picked, v));
  assert.deepStrictEqual(r.problems, []);
  v["--protein_group_fdr_threshold"] = "0.01"; // the default, written out
  assert.deepStrictEqual(r.values, v);
});

test("tab prefix_args replace the app's", () => {
  const c = JSON.parse(JSON.stringify(picked));
  c.app.prefix_args = ["run"];
  c.tabs[1].prefix_args = ["percolator"];
  const v = A.defaultValues(c);
  assert.deepStrictEqual(A.prefixArgs(c, v), ["run"]);
  v["@tab"] = "percolator";
  assert.deepStrictEqual(A.prefixArgs(c, v), ["percolator"]);
});
