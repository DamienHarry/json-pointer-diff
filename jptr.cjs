#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const {MAX_INPUT, parseDoc, plan} = require("./src/diff.cjs");

const usage = `Usage
  node jptr.cjs A.json B.json [--array /items --key /id] [options]
  node jptr.cjs A.json B.json --root --key /sku --format undo
  node jptr.cjs A.json B.json --onto C.json --array /items [--scope fields --format patch]

By default compare arrays by position and print an RFC 6902 patch.
  --array POINTER   Match one object array by key at this exact JSON Pointer.
  --root            Match the document itself as an array.
  --key POINTER     Field within each item. Defaults to /id in key mode.
  --format FORMAT   patch (default), undo, changes, summary
  --guard           Start a patch or undo with a full-document "test".
  --check CONDITION Exit 1 on any difference (any) or non-move edits (content).
  --help            Show this help.

Rehearse A → B field edits on a newer C by identity. A and B must have
the same records in the same order. C may have new, missing or moved IDs.
  --onto FILE       Requires --array or --root. Exits 1 on any conflict.
  --format FORMAT   summary (default), patch, undo, merged
  --scope SCOPE     document (default, embeds the whole starting document)
                    or fields (ID and old fields, parents for missing names).
Patch and undo always start with tests when there are writes. On conflict,
only summary prints JSON. No input file is changed.

Exit 2 for invalid inputs. Only summary excludes paths, keys and values.
Files must be UTF-8, max 4 MiB each. Use -- before filenames beginning with -.
`;
function parseArgs(args) {
  const opts = {}, files = [];
  let positional = false;
  const flags = new Set(["--guard", "--root"]);
  for (let i = 0; i < args.length; i++) {
    const part = args[i];
    if (positional || !part.startsWith("-")) { files.push(part); continue; }
    if (part === "--") { positional = true; continue; }
    if (!flags.has(part) && !["--array","--key","--format","--check","--onto","--scope"].includes(part))
      throw Error("Unknown option. See --help.");
    const name = part.slice(2);
    if (Object.hasOwn(opts, name)) throw Error("Use each option once.");
    if (flags.has(part)) opts[name] = true;
    else {
      if (args[i+1] === undefined || args[i+1].startsWith("--")) throw Error("Missing value for " + part + ".");
      opts[name] = args[++i];
    }
  }
  if (files.length !== 2) throw Error("Pass two JSON files. See --help.");
  if (opts.root && opts.array !== undefined) throw Error("Choose --array or --root.");
  if (opts.root) opts.array = "";
  if (opts.key !== undefined && opts.array === undefined) throw Error("Provide --array or --root with --key.");
  if (opts.onto !== undefined) {
    if (!opts.onto || opts.array === undefined) throw Error("Use --onto C.json with --array or --root.");
    if (opts.check !== undefined || opts.guard) throw Error("Omit --check and --guard with --onto.");
    opts.format ??= "summary";
    if (!["summary","patch","undo","merged"].includes(opts.format))
      throw Error("Use summary, patch, undo or merged with --onto.");
    if (opts.scope !== undefined && (!["document","fields"].includes(opts.scope) ||
        !["patch","undo"].includes(opts.format))) throw Error("Use --scope document or fields with patch or undo.");
    return {files, opts};
  }
  if (opts.scope !== undefined) throw Error("Use --scope only with --onto.");
  if (opts.format === undefined) opts.format = "patch";
  if (!["patch", "undo", "changes", "summary"].includes(opts.format))
    throw Error("Format must be patch, undo, changes or summary.");
  if (opts.guard && !["patch", "undo"].includes(opts.format)) throw Error("Use --guard with patch or undo.");
  if (opts.check !== undefined && !["any","content"].includes(opts.check)) throw Error("Use --check any or --check content.");
  return {files, opts};
}

function read(file, side) {
  let text;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > MAX_INPUT) throw Error();
    const raw = fs.readFileSync(file);
    if (raw.length > MAX_INPUT) throw Error();
    text = new TextDecoder("utf-8", {fatal:true, ignoreBOM:true}).decode(raw);
  } catch {
    throw Error(side + " · Choose a readable UTF-8 file up to 4 MiB.");
  }
  return parseDoc(text, side);
}

function main(args) {
  if (args.length === 1 && args[0] === "--help") { process.stdout.write(usage); return; }
  const {files, opts} = parseArgs(args);
  const left = read(files[0], "A"), right = read(files[1], "B");
  if (opts.onto !== undefined) {
    const replay = require("./src/replay.cjs").inspect(left, right, read(opts.onto, "C"), opts);
    if (replay.stats.blocked) {
      process.exitCode = 1;
      if (opts.format !== "summary") {
        process.stderr.write("Conflicts. No output written. Use --format summary to review counts.\n");
        return;
      }
    }
    const data = opts.format === "summary" ? replay.stats : opts.format === "merged" ? replay.merged() :
      replay.operations({scope:opts.scope, reverse:opts.format === "undo"});
    process.stdout.write(JSON.stringify(data) + "\n");
    return;
  }
  const result = plan(left, right, opts);
  const data = opts.format === "summary" ? result.stats :
    opts.format === "changes" ? result.rows : result.operations(opts.format === "undo", !!opts.guard);
  // Compact output keeps deeply nested patches proportional to their input.
  process.stdout.write(JSON.stringify(data) + "\n");
  if ((opts.check === "any" && result.stats.operations > 0) ||
      (opts.check === "content" && result.stats.contentChanged)) process.exitCode = 1;
}

try { main(process.argv.slice(2)); }
catch (e) { process.stderr.write("JSON Pointer Diff · " + e.message + "\n"); process.exitCode = 2; }
