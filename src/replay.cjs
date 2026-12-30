"use strict";

// Replay field edits by record identity. All three inputs come from Diff.parseDoc.
// The field walk treats nested arrays as single values. Replaying positions in a
// second array would require a second identity rule that the caller didn't give.
const Replay = (({pointer: {parts, token, isRecord, keysOf, fail, budget}}) => {
  function equal(a, b, omit) {
    if (a === b || (omit !== undefined && a === omit)) return true;
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length &&
      a.every((value, i) => equal(value, b[i], omit));
    if (!isRecord(a) || !isRecord(b)) return false;
    const names = Object.keys(a);
    return names.length === Object.keys(b).length &&
      names.every(k => Object.hasOwn(b, k) && equal(a[k], b[k], omit));
  }

  function atObject(value, path) {
    for (const name of path) {
      if (!isRecord(value) || !Object.hasOwn(value, name)) return undefined;
      value = value[name];
    }
    return value;
  }

  function edits(before, after, path, put) {
    if (before === after) return;
    if (isRecord(before) && isRecord(after)) {
      const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
      for (const k of keys) {
        path.push(k);
        edits(Object.hasOwn(before, k) ? before[k] : undefined,
              Object.hasOwn(after, k) ? after[k] : undefined, path, put);
        path.pop();
      }
    } else if (!equal(before, after)) put(before, after, path);
  }

  // A missing property in an existing object is distinct from a missing parent,
  // null, and every JSON value. No inherited names are read or assigned.
  function find(record, path) {
    const parent = atObject(record, path.slice(0, -1));
    const name = path.at(-1);
    if (!isRecord(parent)) return {parent: false};
    return {parent: true, value: Object.hasOwn(parent, name) ? parent[name] : undefined};
  }

  function records(doc, path, key, side) {
    const array = atObject(doc, path);
    if (!Array.isArray(array) || array.length > 100000)
      fail(side + " · Point to an array of at most 100,000 records. Use only object properties above it.",
           side + " · 要指向至多 100,000 条记录的数组。上层只能经过对象属性。");
    const index = keysOf(array, key, side);
    const ids = [...index.keys()];
    for (let i = 0; i < ids.length; i++) {
      if (atObject(array[i], key) !== ids[i])
        fail("Use only object properties on the way to the ID.", "编号路径只可经过对象属性。");
    }
    return {array, index, ids};
  }

  function inspect(a, b, c, options = {}) {
    const array = options.array ?? "", key = options.key ?? "/id";
    const root = parts(array), keyPath = parts(key);
    if (!keyPath.length) fail("Specify a key such as /id.", "请指定编号路径，例如 /id。");
    const base = records(a, root, keyPath, "A");
    const proposed = records(b, root, keyPath, "B");
    const current = records(c, root, keyPath, "C");
    if (!equal(a, b, base.array))
      fail("A → B also changes data outside the selected array. Separate those edits first.",
           "A → B 还改了选中数组之外的内容，请先拆开这些改动。");
    if (base.ids.length !== proposed.ids.length || base.ids.some((id, i) => proposed.ids[i] !== id))
      fail("Keep the same IDs in the same order in A and B. C may reorder, add or remove records.",
           "A 与 B 的编号和顺序应相同。C 可以调序、增加或移除记录。");

    const rows = [], count = budget();
    const stats = {format:"json-pointer-replay/1", fields:0, records:0, wrongRecord:0, noRecord:0,
      sameOldValue:0, ready:0, already:0, conflict:0, missing:0, parent:0, blocked:false};
    for (const [i, id] of base.ids.entries()) {
      const j = current.index.get(id);
      const oldSlot = i < current.ids.length ? (current.ids[i] === id ? "same" : "wrong") : "absent";
      const start = rows.length;
      edits(base.array[i], proposed.array[i], [], (before, after, names) => {
        const field = "/" + names.map(token).join("/");
        const beforePath = array + "/" + i + field;
        const path = j === undefined ? null : array + "/" + j + field;
        count({path: path ?? "", beforePath});
        const direct = find(current.array[i], names);
        const target = find(j === undefined ? undefined : current.array[j], names);
        const oldValuePass = before !== undefined && direct.parent && equal(direct.value, before);
        const status = j === undefined ? "missing" : !target.parent ? "parent" :
          equal(target.value, after) ? "already" : equal(target.value, before) ? "ready" : "conflict";
        if (oldSlot === "absent") stats.noRecord++;
        if (oldSlot === "wrong") {
          stats.wrongRecord++;
          if (oldValuePass) stats.sameOldValue++;
        }
        stats[status]++;
        rows.push({id, from:i, to:j ?? null, field, beforePath, path, oldSlot, slotId:current.ids[i],
                   oldValuePass, direct, target, before, after, status});
      });
      if (rows.length !== start) stats.records++;
    }
    stats.fields = rows.length;
    stats.blocked = stats.conflict + stats.missing + stats.parent > 0;
    return {rows, stats, ...exportsFor(c, root, array, key, rows, stats)};
  }

  // Decode only pointers we just generated. Field names need not fit the
  // 4,096-character limit for the two user-entered selectors.
  function fieldNames(field) {
    return field.slice(1).split("/").map(k => k.replace(/~1/g,"/").replace(/~0/g,"~"));
  }

  function exportsFor(c, root, array, key, rows, stats) {
    function requireClear() {
      if (stats.blocked) fail("Resolve all conflicts before exporting.", "请先处理所有冲突，再导出。");
    }
    function merged() {
      requireClear();
      const copy = JSON.parse(JSON.stringify(c));
      const list = atObject(copy, root);
      for (const row of rows) {
        if (row.status !== "ready") continue;
        const names = fieldNames(row.field);
        const name = names.pop();
        const parent = atObject(list[row.to], names);
        if (row.after === undefined) delete parent[name];
        else Object.defineProperty(parent, name, {value:row.after, enumerable:true, writable:true, configurable:true});
      }
      return copy;
    }

    // Test one ID per record and each old field. JSON Patch has no assertion
    // for absence, so test the containing object before adding a missing name.
    // A parent test subsumes every child test, including the record ID.
    function focused(source, reverse) {
      const list = atObject(source, root);
      const guards = new Map(), seen = new Set();
      let chars = 0;
      function add(path, value) {
        if (guards.has(path)) return;
        if ((chars += path.length) > 6000000)
          fail("Too many test path characters.", "校验路径的总长度过大。");
        guards.set(path, value);
      }
      for (const row of rows) {
        if (reverse && row.status !== "ready") continue;
        if (!seen.has(row.to)) {
          add(array + "/" + row.to + key, row.id);
          seen.add(row.to);
        }
        const value = reverse ? row.after : row.target.value;
        if (value !== undefined) add(row.path, value);
        else {
          const parent = atObject(list[row.to], fieldNames(row.field).slice(0, -1));
          add(row.path.slice(0, row.path.lastIndexOf("/")), parent);
        }
      }
      const checked = [];
      outer: for (const [path, value] of guards) {
        for (let i = path.indexOf("/", 1); i >= 0; i = path.indexOf("/", i + 1)) {
          if (guards.has(path.slice(0, i))) continue outer;
        }
        checked.push({op:"test", path, value});
      }
      return checked;
    }

    function operations({reverse = false, scope = "document"} = {}) {
      requireClear();
      if (!["document", "fields"].includes(scope)) fail("Unknown test scope.", "未知校验范围。");
      if (stats.ready === 0) return [];
      const source = reverse ? merged() : c;
      const ops = scope === "document" ? [{op:"test", path:"", value:source}] : focused(source, reverse);
      for (const row of rows) {
        if (row.status !== "ready") continue;
        const old = reverse ? row.after : row.before;
        const value = reverse ? row.before : row.after;
        if (value === undefined) ops.push({op:"remove", path:row.path});
        else ops.push({op:old === undefined ? "add" : "replace", path:row.path, value});
      }
      return ops;
    }
    return {merged, operations};
  }
  return {inspect};
})(typeof module === "object" && module.exports ? require("./diff.cjs") : Diff);
if (typeof module === "object" && module.exports) module.exports = Replay;
