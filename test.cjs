"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const script=fs.readFileSync(path.join(__dirname,"index.html"),"utf8").split("<script>")[1].split("</script>")[0];
new vm.Script(script);
const {changes,patch,parseDoc}=vm.runInNewContext(script.split("let result=null")[0]+";({changes,patch,parseDoc})");
const clone=value=>JSON.parse(JSON.stringify(value));
// Small independent interpreter for the three RFC 6902 operations we emit.
function apply(value,ops) {
  let doc=clone(value);
  for (const op of clone(ops)) {
    if (op.path==="") { assert.equal(op.op,"replace");doc=op.value;continue; }
    const parts=op.path.slice(1).split("/").map(x=>x.replace(/~1/g,"/").replace(/~0/g,"~"));
    const key=parts.pop();
    const parent=parts.reduce((obj,k)=>{assert.ok(Object.hasOwn(obj,k));return obj[k];},doc);
    if (op.op!=="add") assert.ok(Object.hasOwn(parent,key));
    if (Array.isArray(parent)) {
      const i=Number(key);
      assert.ok(Number.isSafeInteger(i)&&i>=0&&i<=parent.length);
      if (op.op==="remove") parent.splice(i,1);
      else parent.splice(i,op.op==="add"?0:1,op.value);
    } else if (op.op==="remove") delete parent[key];
    else Object.defineProperty(parent,key,{value:op.value,enumerable:true,writable:true,configurable:true});
  }
  return doc;
}
function roundtrip(a,b) {
  const diff=changes(a,b);
  assert.deepEqual(apply(a,patch(diff)),b);
  assert.deepEqual(apply(b,patch(diff,true)),a);
}
test("root, escaped pointers, empty key and literal prototype-like names",()=>{
  const a=JSON.parse('{"a/b":{"~":null},"":4,"__proto__":1}'), b={"a/b":{"~":false},"":6};
  assert.deepEqual(Array.from(changes(a,b),d=>d.path),["/","/__proto__","/a~1b/~0"]);
  roundtrip(a,b);roundtrip(b,null);roundtrip("","x");roundtrip([{},[]],{});
  assert.equal(changes({x:1,b:2},{b:2,x:1}).length,0);
});
test("removals from arrays descend numerically and reverse becomes ascending additions",()=>{
  const diff=changes(Array.from({length:13},(_,i)=>i),[0,1]);
  assert.equal(patch(diff)[0].path,"/12");
  assert.equal(patch(diff,true)[0].path,"/2");
  roundtrip({a:[[],[1,2,3],null],b:[]},{a:[[4,5],[1]],b:[6,7,8]});
});
test("escaped duplicate keys are rejected without treating strings as objects",()=>{
  for(const s of ['{"k":1,"k":2}','{"\\u0061":null,"a":{}}','[{"":2,"":1}]'])
    assert.throws(()=>parseDoc(s,"A"),/Duplicate/);
  const original=[{a:'"a":{}}',b:{a:1}},{a:'\\"\n:'}];
  assert.deepEqual(clone(parseDoc("\uFEFF"+JSON.stringify(original),"B")),original);
});
test("protect number precision, depth and path output",()=>{
  for(const s of ["9007199254740992","1e999","[".repeat(161)+"]".repeat(161)])
    assert.throws(()=>parseDoc(s,"A"),/A/);
  assert.throws(()=>changes([],Array(100001).fill(1)),/Too many/);
});
test("2,000 generated JSON pairs round trip to the expected documents",()=>{
  let seed=1123;
  const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/2**32*n);};
  function item(depth=0) {
    const t=rand(depth<4?6:4);
    if(t<4)return [null,rand(100),rand(2)===0,"字\""+rand(30)][t];
    if(t===4)return Array.from({length:rand(5)},()=>item(depth+1));
    return Object.fromEntries(Array.from({length:rand(6)},()=>[
      ["","0","~1","/","1","constructor","a/~b","__proto__","🔭"][rand(9)],item(depth+1)]));
  }
  for(let i=0;i<2000;i++) {
    const a=item(),b=item();
    parseDoc(JSON.stringify(a),"test");
    roundtrip(a,b);
  }
});
