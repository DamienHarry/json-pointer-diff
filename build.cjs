"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, file), "utf8").replace(/\r\n/g,"\n");
const html = read("src/index.in.html").replace("<!-- REHEARSAL -->", () => read("src/rehearsal.html").trimEnd());
const examples = ["before","after"].map(key => read("examples/" + key + ".json").trim());
const newer = ["edit","current","collision"].map(key => read("examples/" + key + ".json").trim());
const inline = [
  read("src/diff.cjs"),
  read("src/replay.cjs"),
  "const STOPS = " + JSON.stringify(examples).replace(/</g,"\\u003c") + ";",
  "const NEWER = " + JSON.stringify(newer).replace(/</g,"\\u003c") + ";",
  read("src/app.js"),
  read("src/rehearsal.js")
].join("\n");
new vm.Script(inline);
if (/<\/script/i.test(inline) || !html.includes("/* SCRIPT */") || !html.includes("/* STYLE */"))
  throw Error("Check template markers.");
const mark = html.match(/<svg[\s\S]+?<\/svg>/)[0].replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');
const out = html.replace("ICON_DATA", () => encodeURIComponent(mark))
                .replace("/* STYLE */", () => read("src/style.css") + read("src/rehearsal.css").trimEnd())
                .replace("/* SCRIPT */", () => inline.trimEnd());
const target = path.join(__dirname,"index.html");
if (process.argv.length === 2) fs.writeFileSync(target,out);
else if (process.argv.length === 3 && process.argv[2]==="--check") {
  if (read("index.html")!==out) throw Error("Run node build.cjs to rebuild index.html.");
} else throw Error("Use node build.cjs [--check]");
console.log("index.html · " + Buffer.byteLength(out) + " bytes");
