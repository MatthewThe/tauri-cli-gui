# tauri-cli-gui

A desktop GUI for a command line tool, built from one config file. The form,
the parameter files and the installers (Linux .deb/.rpm, macOS .dmg, Windows
NSIS .exe) all come from `gui.json`. The GUI only builds a command line and
runs one bundled executable, so the backend can be written in any language;
for a Python tool, bundle its PyInstaller build.

Used by [MaRaCluster](https://github.com/statisticalbiotechnology/maracluster).
`examples/` has configs for MaRaCluster, SIMSI-Transfer and PickedGroupFDR.

## Use it from a project

Put `gui.json` and a square `icon.png` (512x512 or larger) in a folder, e.g.
`src/gui/`. In a GitHub workflow, put the executable (plus anything it needs
next to it, such as DLLs) in a folder and call the action:

```yaml
jobs:
  gui:
    strategy:
      matrix:
        os: [ubuntu-22.04, macos-15, windows-2022]
    runs-on: ${{ matrix.os }}
    steps:
    - uses: actions/checkout@v6
    - run: ...                       # build or download the executable into backend/
    - uses: matthewthe/tauri-cli-gui@v1
      id: gui
      with:
        config_dir: src/gui
        backend_dir: backend
        version: 1.2.3
    - uses: actions/upload-artifact@v4
      with:
        name: gui-${{ runner.os }}
        path: ${{ steps.gui.outputs.bundles_dir }}
```

The action checks that every flag of `gui.json` is in `<executable> --help`
(turn off with `check_flags: "false"`), builds, and on Linux installs the
.deb to check it. On Linux the executable goes to
`/usr/lib/<package_name>/backend/`, so the GUI package can be installed next
to a command line package of the same tool.

## Build locally

Needs Node, Rust, the Tauri CLI (`cargo install tauri-cli --version "^2"`,
or `npm install -g @tauri-apps/cli@^2` with `TAURI_CLI=tauri` set for
`prepare.js`) and, on Linux, the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
node prepare.js <config_dir> <backend_dir> [version]
cd src-tauri && cargo tauri dev      # or: cargo tauri build
node --test tests/args.test.js       # the tests of ui/args.js
```

`prepare.js` validates `gui.json` and writes the files it is built from
(`ui/gui.json`, `src-tauri/backend/`, `src-tauri/icons/`,
`src-tauri/tauri.conf.json`); none of them is in git.

## gui.json

```jsonc
{
  "schema_version": 1,
  "app": {
    "name": "MaRaCluster",                 // window title, Run/Stop button, log messages
    "package_name": "maracluster-gui",     // package, binary and /usr/lib folder name
    "identifier": "org.example.tool",      // reverse domain name, unique per app
    "executable": "maracluster",           // in the backend folder, without .exe
    "prefix_args": ["batch"],              // optional, before the form's arguments
    "description": "...", "homepage": "https://...", "publisher": "...", "license": "Apache-2.0",
    "linux_depends": { "deb": ["libgomp1"], "rpm": ["libgomp"] },
    "params_file_name": "tool_params.txt", // default name for Save parameters
    "log_file_name": "tool.log",           // default name for Save log
    "extra_placeholder": "e.g. --lib \"/path/lib.mgf\"",
    "help_html": ["<p>...</p>"],           // the Help dialog, HTML (string or list of lines)
    "footer_html": "Please cite ..."       // HTML next to the version
  },
  "tabs": [                                // optional: alternative sets of options
    { "id": "mq", "label": "MaxQuant input", "prefix_args": ["mq"] }  // prefix_args replace app's
  ],
  "options": [ ... ]                       // one field per option, in this order
}
```

Every option has `flag`, `type`, `label`, `help` (the ⓘ tooltip) and
`section` (`main`, or `advanced` for the collapsed Advanced part), and
optionally:

- `required`: a run needs a value.
- `default`: filled in and passed when the field is left empty.
- `placeholder`: grey text in an empty field, e.g. the command line default.
- `tab`: only shown, checked and passed while that tab is active. Options
  without a tab are always active.
- `enabled_if: { "flag": "--do_quant", "value": true }`: greyed out and not
  passed unless that option has that value (a boolean for a checkbox).

An empty optional field is left out of the command line, so the tool's own
default applies.

| type | field | passed as | extra keys |
|---|---|---|---|
| `text` | text input | `--flag value` | |
| `number` | number input | `--flag 5` | `min`, `max`, `step` |
| `number-unit` | number and unit | `--flag 20ppm` | `units` (the first is the default), `min`, `max`, `step` |
| `select` | dropdown | `--flag choice` | `choices` |
| `checkbox` | checkbox | `--flag` when checked | |
| `folder` | path and Browse | `--flag path` | |
| `file` | path and Browse (open) | `--flag path` | `extensions` |
| `save-file` | path and Browse (save) | `--flag path` | `extensions` |
| `file-list` | list of files | see `pass` | `pass`, `extensions`, `columns` |

A `file-list` sets `pass`:

- `"values"`: `--flag a b c`, as for argparse `nargs="+"`.
- `"file"`: the paths are written to `pass_file` (e.g. `file_list.txt`) in
  the folder of the option `pass_file_dir` (a required `folder` option) and
  `--flag <that file>` is passed.

With `pass: "values"`, `columns` adds settings per file, shown as a table:
each column `{ "flag", "type": "text" | "number" | "select", "label",
"default", "choices", "min", "max", "step" }` is passed as its own
`--column-flag v1 v2 ...`, one value per file in the order of the files.

**Parameter files.** *Save parameters…* writes the arguments (without
`prefix_args`) to a text file, preceded by `# tab: <id>` with tabs; *Open
parameters…* reads them back, putting unknown arguments under *Extra command
line parameters*. Flags with several values take the arguments up to the next
one starting with `--`.

## Release

Tag `vX.Y.Z` and move the major tag: `git tag -f v1 && git push -f origin v1`.
