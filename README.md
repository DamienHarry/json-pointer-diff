# JSON Pointer Diff

**Your JSON Patch passes its test. Which record will it change?** Compare two files by ID, then check your edit against a newer copy. Runs offline in a single HTML file or in Node.js.

[Try the wrong-record example](https://damienharry.github.io/json-pointer-diff/#drift-en) · [Compare two files](https://damienharry.github.io/json-pointer-diff/#stops-en) · [Offline HTML](index.html) · [CLI](#use-the-cli) · [简体中文](README.zh-CN.md)

[![The proposed change moves HILL from bay 3 to 5. The same index now holds PARK, also at bay 3. Follow HILL to its new index before changing the bay.](docs/drift.png)](https://damienharry.github.io/json-pointer-diff/#drift-en)

## The old value still matches

You move **HILL** from bay 3 to 5 in a timetable. While you edit, someone reorders the stops. Your patch checks that `/stops/2/bay` is still 3. It is. That stop is now **PARK**.

| File | Index 0 | Index 2 |
| --- | --- | --- |
| [A · original](examples/before.json) | PIER · 2 | HILL · 3 at 08:26 |
| [B · your edit](examples/edit.json) | PIER · 2 | HILL · **5** at 08:26 |
| [C · current](examples/current.json) | HILL · 3 at **08:03** | PARK · 3 |
| [Updated copy of C](examples/merged.json) | HILL · **5** at **08:03** | PARK · 3 |

[Open the example](https://damienharry.github.io/json-pointer-diff/#drift-en) and select **IDs and fields**. The [patch for C](examples/replay.json) checks the ID and the old bay before writing. Its [undo](examples/reverse.json) restores the previous bay. Both leave the new time alone.

```json
[
  {"op":"test", "path":"/stops/0/id", "value":"HILL"},
  {"op":"test", "path":"/stops/0/bay", "value":3},
  {"op":"replace", "path":"/stops/0/bay", "value":5}
]
```

[What if HILL has already moved to bay 6?](https://damienharry.github.io/json-pointer-diff/#collision-en) Both edits touch the same field. The tool shows the conflict and withholds the entire patch, undo and updated copy.

### Bring your edits to a newer file

Select **Check a newer file**. If you already entered your own A and B, their values are copied across. Open C or paste it under **View inputs**. For a fresh start, choose **Clear three inputs**. Enter the array path and the relative ID path, then select **Check on C**.

```sh
node jptr.cjs examples/before.json examples/edit.json --array /stops --onto examples/current.json
node jptr.cjs examples/before.json examples/edit.json --array /stops --onto examples/current.json --format patch --scope fields
node jptr.cjs examples/before.json examples/edit.json --array /stops --onto examples/collision.json
```

- With `--onto` the default is a counts-only summary. A conflict, a missing record with edits or a missing parent returns exit 1. In that case, `--format patch`, `undo` and `merged` write nothing to stdout. Invalid inputs return 2. No command changes the input files.
- A and B must have the same IDs in the same order and match outside the selected array. C can add, remove or reorder records. Array and ID paths must follow object properties. Use `--root` for a top-level array. Nested arrays are compared as whole values.
- Edits already in C are skipped. By default each nonempty patch starts by testing the **entire starting document**. This embeds all its data. With `--scope fields`, check the affected IDs and old values instead. A new property requires testing the parent object, including siblings, since JSON Patch has no test for absence. This narrower check assumes the same container types and unique IDs. Re-run the comparison if those can change.
- Use a patch engine that honors `test`, stops on failure and applies the steps as a unit. Keep the full-document default when unsure. Review all exports other than counts for private data.

## Compare two files by ID

[![A route diff. HILL moves from A[2] to B[0]. Its bay and time also change.](docs/route.png)](https://damienharry.github.io/json-pointer-diff/#stops-en)

### From 12 differences to 5 operations

Compare the [old timetable](examples/before.json) with the [new one](examples/after.json). Select **By index** and three stops appear to have changed their IDs. Return to **By key** with `/stops` and `/id`.

- **HILL** moves from index 2 to 0. The bay changes from 3 to 5 and the time from 08:26 to 08:03.
- **PIER** and **MILL** shift with it. Neither needs an edit or a separate move.
- **LAKE** leaves and **PARK** joins. **WEST** stays.

Select either end of a line to see that record's changes. Searching `/2/bay` still finds the edit at `/stops/0/bay`. Open **View patch steps** to see the exact order of operations.

[Forward patch](examples/patch.json) · [Undo](examples/undo.json) · [Change list](examples/changes.json) · [Counts only](examples/summary.json)

## Compare your documents

Download [index.html](index.html) and open it in a modern browser. The app has no remote dependencies, stores no input history and makes no upload. Use **Open A** and **Open B**, drop one file into each editor or paste text. Loading a file over the example clears both examples.

| What you have | What to select |
| --- | --- |
| A config file or a list of values | **By index** compares corresponding positions. Object key order and formatting are ignored. |
| Two arrays of objects | **By key** with an empty array path. Set a key such as `/sku`. |
| An API response with `data.items` | Set array path `/data/items` and a field within each item, such as `/meta/id`. |

Paths use [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901). The root is `""`, while `/` refers to a property with an empty name. Encode `~` as `~0` and `/` as `~1`. For example, changing `{"settings":{"a/b":1}}` to `{"settings":{"a/b":2}}` yields `/settings/a~1b`. [Try the basic example](https://damienharry.github.io/json-pointer-diff/#basic).

Key matching applies to **one explicit array**. The path must exist on both sides with the same parent container types. Other arrays, including those inside a record, compare by index. Use a stable, unique, nonblank string or safe integer. `1` and `"1"` are different. Duplicate or missing keys stop the comparison. A changed ID counts as one removal and one addition.

## Use the CLI

Node.js 22 or 24, no installation step. For a two-file comparison, run these in a checkout of the repository. See [three-file replay](#bring-your-edits-to-a-newer-file) for `--onto`.

```sh
node jptr.cjs examples/before.json examples/after.json --array /stops --key /id
node jptr.cjs examples/before.json examples/after.json --array /stops --format undo --guard
node jptr.cjs examples/before.json examples/after.json --array /stops --format summary
```

Omit `--array` for positional comparison. Use `--root` to match a top-level array. Key mode defaults to `/id`. The browser and CLI use the [same implementation](src/diff.cjs).

| Output | Contents |
| --- | --- |
| `--format patch` | A → B [RFC 6902](https://www.rfc-editor.org/rfc/rfc6902) operations, the default. |
| `--format undo` | B → A operations with the original values. |
| `--format changes` | Review rows. Keyed field edits have `beforePath` in A and `path` at the final position in B. Entire record removals use their A address. |
| `--format summary` | Only counts, comparison mode and whether content changed. No field names, paths, keys or values. |

For CI, add `--check any` to fail on any edit or `--check content` to allow pure reordering of the selected records. In index mode a change of position usually changes values. Exit codes are 0 for success, 1 for a triggered check, 2 for invalid input or usage. The summary counts individual operations. Its `records` section counts entire records in the selected array.

**Review before sharing.** Filters only affect the view. Both patch directions and the change list may contain sensitive data. Use `--guard` to add an initial `test` of the **full** starting document, including unchanged values. Use a patch engine that honors `test` and aborts on failure. Without this option, apply only to the exact input. Some consumers disallow property names such as `__proto__`.

## How the move plan works

First remove vanished IDs from high to low indexes. For the shared IDs, read their original ranks in target order. Keep a longest increasing subsequence. Any items left unmoved have to preserve their relative order, so at least `matched − retained` moves are necessary. Place the other records before their next retained neighbor, working backwards. A Fenwick tree tracks current positions in O(n log n) time for the reorder plan. Finally insert new records and edit fields.

This minimizes the **number of moves among shared keys**. There may be several valid plans. It does not infer a user's intent or minimize patch bytes. Patch addresses change after each operation. A `move` removes its source before resolving the destination. The undo patch reverses the structural steps after undoing field edits.

### Limits and checks

- UTF-8 files up to 4 MiB each. Up to 4,194,304 UTF-16 code units per input, nesting depth 160, selected array length 100,000 per side, 100,000 changes and 6 million combined path characters. User-specified pointers are limited to 4,096 code units.
- Repeated object names, non-finite numbers, unsafe integers and decimal tokens that change value when written back are rejected. Quote high-precision IDs. Whitespace and number spelling are outside the comparison.
- Run `node --test test.cjs`. Tests cover 2,000 arbitrary pairs, all 5,040 orders of seven keys, 1,500 mixed edits and a 50,000-key reversal. Run `node build.cjs` after changing `src/` or the timetable. Verify with `node build.cjs --check`.
- For an optional UI check, install Python Playwright with its Chromium engine and run `python browser_test.py` and `python browser_replay.py`. Set `TEST_ENGINE` to `firefox` or `webkit` for another engine. Tests serve local HTML from memory and refuse other requests.

Found an edge case? Share a minimal **synthetic** pair or triple, selected paths and expected result. Keep private documents out of issues.

[MIT license](LICENSE)
