"use strict";
// Used as-is in the offline app. No network, filesystem access or dynamic code.
const Diff = (() => {
  const MAX_INPUT = 4 * 1024 * 1024, MAX_ROWS = 100000, MAX_PATHS = 6000000;
  const isRecord = v => v !== null && typeof v === "object" && !Array.isArray(v);
  const token = k => String(k).replace(/~/g, "~0").replace(/\//g, "~1");

  function fail(en, zh) {
    const error = new Error(en);
    error.zh = zh;
    throw error;
  }

  // Compare decimal values, ignoring the written exponent and redundant zeroes.
  // An input is admissible only if emitting it as JSON preserves that value.
  function decimal(raw) {
    const [mantissa, e = "0"] = raw.toLowerCase().split("e");
    const [whole, fraction = ""] = mantissa.replace("-", "").split(".");
    const digits = (whole + fraction).replace(/^0+/, "");
    if (!digits.length) return "0";
    let end = digits.length;
    while (digits[end - 1] === "0") end--;
    const significant = digits.slice(0, end);
    return (raw.startsWith("-") ? "-" : "") + significant + "e" +
      (Number(e) - fraction.length + digits.length - significant.length);
  }

  // Scan only syntactically valid JSON. JSON.parse alone overwrites repeated
  // names. Decode string tokens first, so "\u0061" and "a" collide as names.
  function parseDoc(text, label = "JSON") {
    const bad = (en, zh) => fail(label + " · " + en, label + " · " + zh);
    if (text.length > MAX_INPUT) bad("Use at most 4,194,304 characters.", "最多 4,194,304 个 UTF-16 单元。");
    text = text.replace(/^\uFEFF/, "");
    let data;
    try { data = JSON.parse(text); }
    catch (error) {
      // Avoid echoing potentially private values in a command-line diagnostic.
      const at = /position (\d+)/i.exec(error.message);
      bad("Invalid JSON" + (at ? " near character " + (Number(at[1]) + 1) : "") + ".",
          "JSON 格式错误" + (at ? "，请检查第 " + (Number(at[1]) + 1) + " 个字符附近" : "") + "。");
    }
    const stack = [];
    for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\]]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)) {
      const word = match[0];
      if (word === "{" || word === "[") {
        stack.push(word === "{" ? new Set() : null);
        if (stack.length > 160) bad("Nesting exceeds 160 levels.", "嵌套超过 160 层。");
      } else if (word === "}" || word === "]") stack.pop();
      else if (word[0] === '"') {
        let i = match.index + word.length;
        while (i < text.length && /\s/.test(text[i])) i++;
        if (text[i] !== ":") continue;
        const key = JSON.parse(word), seen = stack[stack.length - 1];
        if (seen.has(key)) bad("Duplicate object key near character " + (match.index + 1) + ".",
                               "第 " + (match.index + 1) + " 个字符附近有重复属性。");
        seen.add(key);
      } else {
        const value = Number(word);
        if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)) ||
            (word !== String(value) && decimal(word) !== decimal(String(value)))) {
          bad("Number loses precision at character " + (match.index + 1) + ". Use a quoted string.",
              "第 " + (match.index + 1) + " 个字符处的数字可能丢失精度，请用引号包成字符串。");
        }
      }
    }
    return data;
  }

  function parts(pointer) {
    if (pointer === "") return [];
    if (typeof pointer !== "string" || !pointer.startsWith("/") || /~(?![01])/.test(pointer))
      fail("Use a JSON Pointer. Start with / and escape ~ as ~0 and / as ~1.",
           "请输入以 / 开头的 JSON 指针。属性名中的 ~ 写作 ~0，/ 写作 ~1。");
    if (pointer.length > 4096 || pointer.split("/").length > 161)
      fail("Pointer exceeds 4,096 characters or 160 levels.", "指针超过 4,096 个字符或 160 层。");
    return pointer.slice(1).split("/").map(k => k.replace(/~1/g, "/").replace(/~0/g, "~"));
  }

  function child(parent, key) {
    if (Array.isArray(parent)) {
      if (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= parent.length) return undefined;
    } else if (!isRecord(parent) || !Object.hasOwn(parent, key)) return undefined;
    return parent[key];
  }

  function selectPair(a, b, pointer) {
    for (const k of parts(pointer)) {
      if (Array.isArray(a) !== Array.isArray(b)) {
        fail("Parent containers must be of the same type on both sides.", "两份文档中，数组上层的容器类型须一致。");
      }
      a = child(a, k); b = child(b, k);
    }
    if (!Array.isArray(a) || !Array.isArray(b))
      fail("The selected path must point to an array in both documents.", "所选路径在两边都要指向数组。");
    if (Math.max(a.length, b.length) > MAX_ROWS)
      fail("Match at most 100,000 records per side.", "每边最多按编号匹配 100,000 条记录。");
    return [a, b];
  }

  function keysOf(records, path, side) {
    const index = new Map();
    for (let i = 0; i < records.length; i++) {
      const row = records[i];
      let id = row;
      for (const part of path) id = child(id, part);
      if (!isRecord(row) || !(Number.isSafeInteger(id) || (typeof id === "string" && id.trim().length))) {
        fail(side + "[" + i + "] needs an object with a nonblank string or safe integer key.",
             side + "[" + i + "] 应为对象，编号须为非空白字符串或安全整数。");
      }
      if (index.has(id)) {
        const locations = side + "[" + index.get(id) + "] / " + side + "[" + i + "]";
        fail("Duplicate key at " + locations + ". Choose a unique field.", locations + " 编号重复，请换用唯一字段。");
      }
      index.set(id, i);
    }
    return index;
  }

  function budget() {
    let n = 0, chars = 0;
    return (entry) => {
      chars += entry.path.length + (entry.beforePath?.length || 0);
      if (++n > MAX_ROWS || chars > MAX_PATHS)
        fail("Too many changes or path characters. Compare smaller subtrees.", "差异条数或路径过长，请分段比较。");
    };
  }

  // Array positions are the default everywhere except one explicitly selected
  // subtree. Tail edits are safe because the common prefix keeps its positions.
  function visit(a, b, path, append, omit) {
    if (a === b || path === omit) return;
    if (Array.isArray(a) && Array.isArray(b)) {
      const common = Math.min(a.length, b.length);
      for (let i = 0; i < common; i++) visit(a[i], b[i], path + "/" + i, append, omit);
      for (let i = common; i < a.length; i++) append({type:"removed", path:path + "/" + i, before:a[i]});
      for (let i = common; i < b.length; i++) append({type:"added", path:path + "/" + i, after:b[i]});
    } else if (isRecord(a) && isRecord(b)) {
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
      for (const key of keys) {
        const next = path + "/" + token(key);
        if (!Object.hasOwn(a,key)) append({type:"added", path:next, after:b[key]});
        else if (!Object.hasOwn(b,key)) append({type:"removed", path:next, before:a[key]});
        else visit(a[key], b[key], next, append, omit);
      }
    } else append({type:"changed", path, before:a, after:b});
  }

  function changes(a, b) {
    const result = [], count = budget();
    visit(a, b, "", item => { count(item); result.push(item); });
    return result;
  }

  function patch(entries, reverse = false) {
    const remove = [], write = [];
    for (const item of entries) {
      const path = item.path;
      if (item.type === (reverse ? "added" : "removed")) remove.push({op:"remove", path});
      else write.push({op:item.type === "changed" ? "replace" : "add", path,
                       value:reverse ? item.before : item.after});
    }
    return remove.reverse().concat(write);
  }

  // Original ranks, read in target order. The keys not moved by any plan
  // form an increasing subsequence. Keeping a longest one reaches this bound.
  function anchors(order) {
    const tails = [], previous = new Int32Array(order.length);
    for (let i = 0; i < order.length; i++) {
      let lo = 0, hi = tails.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (order[tails[mid]] < order[i]) lo = mid + 1;
        else hi = mid;
      }
      previous[i] = lo ? tails[lo - 1] : -1;
      tails[lo] = i;
    }
    const stay = new Set();
    for (let i = tails.at(-1); i >= 0; i = previous[i]) stay.add(order[i]);
    return stay;
  }

  // Indexed buckets. A retained original slot contains its item plus any
  // moves placed immediately before it. An extra slot represents the end.
  // No repeated splice/indexOf when a large array is reversed.
  class Positions {
    constructor(n) {
      this.tree = new Int32Array(n + 2);
      for (let i = 1; i <= n; i++) this.tree[i] = i & -i;
      // The end bucket starts empty.
      this.tree[n + 1] = ((n + 1) & -(n + 1)) - 1;
    }
    shift(slot, amount) {
      for (let i = slot + 1; i < this.tree.length; i += i & -i) this.tree[i] += amount;
    }
    before(slot) {
      let n = 0;
      for (let i = slot; i; i -= i & -i) n += this.tree[i];
      return n;
    }
  }

  function plan(a, b, options = {}) {
    const keyed = options.array !== undefined || options.key !== undefined;
    const rows = [], count = budget(), plain = [], fields = [], steps = [], inverse = [];
    const before = [], after = [];
    const stats = {format:"json-pointer-diff/1", mode:keyed ? "key" : "index",
      added:0, removed:0, changed:0, moved:0};
    function record(row) {
      count(row);
      rows.push(row);
      stats[row.type]++;
    }
    function push(op, undo) {
      steps.push(op);
      inverse.push(undo);
    }
    if (keyed) {
      const path = options.array ?? "", key = options.key ?? "/id";
      const [left, right] = selectPair(a, b, path);
      if (!key) fail("Choose a key within each object, such as /id.", "请填写对象内的编号指针，例如 /id。");
      const lookup = parts(key);
      const oldIds = keysOf(left, lookup, "A"), newIds = keysOf(right, lookup, "B");
      const at = i => path + "/" + i;
      const rank = new Map();
      for (const [id, i] of oldIds) {
        const j = newIds.get(id);
        const item = {id, from:i, to:j ?? null, moved:false, edits:0};
        before[i] = item;
        if (j !== undefined) {
          after[j] = item;
          rank.set(id, rank.size);
        }
      }
      const common = [];
      for (const [id, j] of newIds) {
        if (oldIds.has(id)) common.push(after[j]);
        else after[j] = {id, from:null, to:j, moved:false, edits:0};
      }
      // 1. Tail to head. Every removal still has its original index.
      for (let i = left.length - 1; i >= 0; i--) {
        if (before[i].to !== null) continue;
        record({type:"removed", fromIndex:i, toIndex:null, path:at(i), before:left[i]});
        push({op:"remove", path:at(i)}, {op:"add", path:at(i), value:left[i]});
      }
      // 2. Work backwards, putting each moved item at the front of the
      // next anchor's bucket. An RFC 6902 destination is *after* removal.
      const order = common.map(item => rank.get(item.id)), keep = anchors(order);
      const positions = new Positions(common.length);
      let anchor = common.length;
      for (let i = common.length - 1; i >= 0; i--) {
        const original = order[i];
        if (keep.has(original)) { anchor = original; continue; }
        const item = common[i], from = at(positions.before(original));
        positions.shift(original, -1);
        const destination = at(positions.before(anchor));
        positions.shift(anchor, 1);
        item.moved = true;
        record({type:"moved", fromIndex:item.from, toIndex:item.to,
                beforePath:at(item.from), path:at(item.to)});
        push({op:"move", from, path:destination}, {op:"move", from:destination, path:from});
      }
      // 3. With the retained items in target order, insert new records and
      // describe edits at their final coordinates. The inverse edits fields
      // before reversing insertions, moves and deletions.
      for (const item of after) {
        const i = item.from, j = item.to;
        if (i === null) {
          record({type:"added", fromIndex:null, toIndex:j, path:at(j), after:right[j]});
          push({op:"add", path:at(j), value:right[j]}, {op:"remove", path:at(j)});
        } else {
          visit(left[i], right[j], "", delta => {
            const row = {...delta, fromIndex:i, toIndex:j, beforePath:at(i) + delta.path,
                         path:at(j) + delta.path};
            record(row);
            fields.push(row);
            item.edits++;
          });
        }
      }
      stats.records = {before:left.length, after:right.length, matched:common.length,
        removed:left.length - common.length, added:right.length - common.length,
        edited:common.filter(r => r.edits).length, retained:keep.size};
    }
    // Both paths must exist, with the same parent kinds. Common ancestor
    // array positions cannot be changed by another edit at the tail.
    visit(a, b, "", row => { record(row); plain.push(row); }, keyed ? (options.array ?? "") : undefined);
    stats.operations = rows.length;
    stats.contentChanged = rows.length > stats.moved;
    function operations(reverse = false, guard = false) {
      const check = guard ? [{op:"test", path:"", value:reverse ? b : a}] : [];
      return reverse
        ? check.concat(patch(plain, true), patch(fields, true), inverse.slice().reverse())
        : check.concat(steps, patch(fields), patch(plain));
    }
    return {rows, stats, before, after, operations};
  }

  return {MAX_INPUT, parseDoc, changes, patch, plan,
          pointer: {parts, token, isRecord, keysOf, fail, budget}};
})();
if (typeof module === "object" && module.exports) module.exports = Diff;
