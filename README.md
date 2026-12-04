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
