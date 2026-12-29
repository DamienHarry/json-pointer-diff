# JSON Pointer Diff

Compare JSON documents by value and export a change list with a JSON Pointer for every difference. 在浏览器本地对比两份 JSON，按路径定位新增、删除和修改的值。

[Open the live app](https://damienharry.github.io/json-pointer-diff/)

## Try it

Download [index.html](./index.html) and open it in a modern browser. The application runs entirely on your device, with no install, account, API key, or build step.

## Example

Change `{"settings":{"a/b":1}}` to `{"settings":{"a/b":2}}`. The report shows one change at `/settings/a~1b`. A key named `~x` becomes `~0x`. An empty pointer in the exported file refers to the document root.

Object key order is ignored. Arrays are compared by index, so inserting at the start can change many rows. Added or removed subtrees appear as a single change. The path filter affects the table, while export always includes every change. Input follows browser JSON number semantics, including floating-point rounding. Use strings for exact decimal values or large IDs.

## Contributing

If you find an edge case, open an issue with a small, non-sensitive input, the expected output, and the browser you used. Fixes and accessibility improvements are welcome.

## License

[MIT](./LICENSE).

## Forward and undo patches

Open two UTF-8 files or paste documents. In the built-in example, removing two tags emits `remove /tags/1` before `remove /tags/0`. **Patch A → B** exports [RFC 6902](https://www.rfc-editor.org/rfc/rfc6902) add, remove and replace operations. **Undo B → A** builds the opposite patch, with the original values and array ordering. Both use [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901). You can also download the original change list with before/after values.

- Apply each patch only to its exact starting document. It contains no precondition tests. Review sensitive values before sharing.
- The algorithm compares indexes. It makes no attempt to infer array moves or minimize operation count. Formatting and key order are outside the comparison.
- Duplicate names, unsafe integers and non-finite numbers are rejected. Limits per input are 4 MiB for files, 4,194,304 UTF-16 code units and 160 nesting levels. Reports are capped at 100,000 changes and 6 million combined path characters.
- All 100-row pages are accessible. Search filters the view. All downloads include the full comparison.

**正向与撤销**　导出 A → B 补丁可以把原始版本变为新版本。B → A 使用旧值还原，数组删除会从末尾开始。只对完全匹配的起始版本使用。两种补丁都可能包含敏感信息。

Run `node --test test.cjs` with Node 18+. The tests apply both patches to 2,000 generated pairs using an independent interpreter.
