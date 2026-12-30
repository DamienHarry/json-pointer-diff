"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {changes,patch,parseDoc,plan}=require("./src/diff.cjs");
const {spawnSync}=require("node:child_process");
const clone=value=>JSON.parse(JSON.stringify(value));
// Independent interpreter for the five RFC 6902 operations we emit.
function apply(value,ops) {
  let doc=clone(value);
  for (const op of clone(ops)) {
    if (op.op==="test") {
      const address = op.path === "" ? [] :
        op.path.slice(1).split("/").map(k => k.replace(/~1/g,"/").replace(/~0/g,"~"));
      const found = address.reduce((v,k) => {assert.ok(Object.hasOwn(v,k)); return v[k];}, doc);
      assert.deepEqual(found,op.value);
      continue;
    }
    if (op.op==="move") {
      const parts=op.from.slice(1).split("/").map(x=>x.replace(/~1/g,"/").replace(/~0/g,"~"));
      const pos=Number(parts.pop());
      const a=parts.reduce((v,k)=>v[k],doc);
      assert.ok(Array.isArray(a)&&Object.hasOwn(a,pos));
      assert.notEqual(op.from,op.path);
      op.value=a.splice(pos,1)[0];
      op.op="add";
    }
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

function replay(a,b,options) {
  const q=plan(a,b,options);
  for (const [from,to,reverse] of [[a,b,false],[b,a,true]]) {
    const ops=q.operations(reverse);
    assert.equal(ops.length,q.rows.length);
    assert.deepEqual(apply(from,ops),to);
    assert.deepEqual(q.operations(reverse),ops);
  }
  return q;
}
const root={array:"",key:"/id"};
test("timetable: five operations in place of twelve index differences",()=>{
  const a=require("./examples/before.json"), b=require("./examples/after.json");
  const q=replay(a,b,{array:"/stops"});
  assert.equal(replay(a,b).stats.operations,12);
  assert.deepEqual(q.stats,require("./examples/summary.json"));
  assert.equal(q.stats.operations,5);
  assert.equal(q.stats.records.edited,1);
  assert.equal(q.stats.moved,1);
  assert.equal(q.after[0].edits,2);
  assert.equal(q.before[2],q.after[0]);
  assert.deepEqual(q.rows.find(r=>r.path.endsWith("/bay")),{
    type:"changed",fromIndex:2,toIndex:0,beforePath:"/stops/2/bay",path:"/stops/0/bay",before:3,after:5
  });
});

test("identity types, relative pointers, blank property and surrounding array edits",()=>{
  const row=(id,v)=>({z:{"~/":[id]},n:v});
  const a={"":[{"arr/x":[row("1",[1,2]),row(1,[4]),row(0,false)]},3,4],n:{a:1,b:2}};
  const b={"":[{"arr/x":[row(0,true),row(1,[4,5,6]),row("1",[]),row("__proto__",true)]}],n:[2]};
  const q=replay(a,b,{array:"//0/arr~1x",key:"/z/~0~1/0"});
  assert.equal(q.stats.records.matched,3);
  assert.equal(q.stats.moved,2);
  assert.equal(q.stats.records.edited,3);
  assert.equal(q.stats.records.added,1);
  assert.ok(q.rows.find(x=>x.beforePath==="//0/arr~1x/0/n/1"&&x.path==="//0/arr~1x/2/n/1"));
});

test("prototype-like properties are ordinary data and missing inherited values are refused",()=>{
  const a=JSON.parse('[{"__proto__":1,"constructor":7},{"__proto__":9,"prototype":1}]');
  const b=JSON.parse('[{"__proto__":9,"constructor":4},{"__proto__":1}]');
  replay(a,b,{array:"",key:"/__proto__"});
  assert.throws(()=>plan([{}],[{}],{array:"",key:"/constructor"}),/nonblank/);
  assert.throws(()=>plan([{}],[{}],{array:"",key:"/__proto__"}),/nonblank/);
});

test("invalid and ambiguous keys or paths never fall back to positional patches",()=>{
  for(const bad of [false,true,{},[],null,1.25,Number.MAX_SAFE_INTEGER+1,"","  ","\t",undefined]) {
    assert.throws(()=>plan([{id:bad}],[],root),/A\[0\]/);
    assert.throws(()=>plan([],[{id:bad}],root),/B\[0\]/);
  }
  for(const bad of [null,[],true,2,"ok"]) assert.throws(()=>plan([bad],[],root),/A\[0\]/);
  const bad=[{id:"classified"},{id:"classified"}];
  assert.throws(()=>plan(bad,[],root),e=>/A\[0\].*A\[1\]/.test(e.message)&&!e.message.includes("classified"));
  assert.throws(()=>plan([],bad,root),/B\[0\].*B\[1\]/);
  assert.throws(()=>plan([{id:0},{id:-0}],[],root),/Duplicate/);
  for(const p of ["abc","/~9","/unmatched~","/a~B","/x".repeat(161),"/"+"k".repeat(4096)])
    assert.throws(()=>plan([],[],{array:p}),/ointer/);
  for(const p of ["/length","/01","/1.0","/-", "/1e0"])
    assert.throws(()=>plan([[],[]],[[],[]],{array:p}),/array/);
  assert.throws(()=>plan({"0":[]},[[]],{array:"/0"}),/Parent/);
  assert.throws(()=>plan([],[],{array:"",key:""}),/key/);
  assert.throws(()=>plan(Array(100001),[],root),/100,000/);
});

test("no false moves for insertion, removal, or fully disjoint inputs",()=>{
  const rows=s=>Array.from(s,id=>({id}));
  for(const [a,b] of [["",""],["","acd"],["ab",""],["ab","cd"],["abc","xabcy"],["abc","dbcf"]]){
    const q=replay(rows(a),rows(b),root);
    assert.equal(q.stats.moved,0);
    assert.equal(q.stats.contentChanged,a!==b);
  }
  const q=replay(rows("abcd"),rows("dabc"),root);
  assert.equal(q.stats.moved,1);
  assert.equal(q.stats.contentChanged,false);
  assert.equal(q.stats.records.retained,3);
});

test("a report describes final positions, a patch uses running positions",()=>{
  const rows=s=>Array.from(s,id=>({id}));
  const a=rows("axbcd"), b=rows("ydabc");
  const q=replay(a,b,root);
  assert.equal(q.stats.moved,1);
  assert.deepEqual(q.operations().find(x=>x.op==="move"),{op:"move",from:"/3",path:"/0"});
  const moved=q.rows.find(r=>r.type==="moved");
  assert.equal(moved.beforePath,"/4");
  assert.equal(moved.path,"/1");
});

test("full-document tests in both directions catch a stale document",()=>{
  const a=[{id:1},{id:2}], b=[{id:2,x:5},{id:1}];
  const q=plan(a,b,root);
  for (const [from,to,reverse] of [[a,b,false],[b,a,true]]) {
    const guarded=q.operations(reverse,true);
    assert.deepEqual(guarded[0],{op:"test",path:"",value:from});
    assert.deepEqual(apply(from,guarded),to);
    assert.throws(()=>apply([{id:6},from[1]],guarded));
    assert.deepEqual(guarded.slice(1),q.operations(reverse));
  }
});

test("reject decimals that would collapse to a different JSON value",()=>{
  for(const raw of ["1e-999","-0.0000000000000000000001e-998","1.0000000000000001","0.1234567890123456789","9007199254740990.6"])
    assert.throws(()=>parseDoc('{"v":'+raw+'}'),/precision/);
  for(const raw of ["1e-7","1E+3","0.00001000","0.1","-0.000e-20000","1.00000000000","2.50e-2","5e-324","0.30000000000000004","123.4500e+2"])
    assert.equal(parseDoc(raw),Number(raw));
  assert.equal(parseDoc('"1.0000000000000001"'),"1.0000000000000001");
  assert.throws(()=>parseDoc('["DO_NOT_ECHO",broken]'),e=>!e.message.includes("DO_NOT_ECHO"));
  assert.equal(parseDoc("1."+"0".repeat(120000)+"0"),1);
});

test("all 5,040 seven-key permutations agree with independent breadth-first move distances",()=>{
  const queue=["0123456"], distance=new Map([[queue[0],0]]);
  for (let k=0;k<queue.length;k++) {
    const s=queue[k];
    for(let i=0;i<s.length;i++) for(let j=0;j<s.length;j++){
      const t=s.slice(0,i)+s.slice(i+1);
      const next=t.slice(0,j)+s[i]+t.slice(j);
      if (!distance.has(next)) {
        distance.set(next,distance.get(s)+1);
        queue.push(next);
      }
    }
  }
  const rows=s=>Array.from(s,id=>({id}));
  assert.equal(queue.length,5040);
  const a=rows(queue[0]);
  for(const s of queue){
    const q=replay(a,rows(s),root);
    assert.equal(q.stats.moved,distance.get(s),s);
    assert.equal(q.stats.operations,distance.get(s));
  }
});

// Quadratic reference for short, independently sampled before/after subsets.
function lcs(a,b) {
  const dp=Array.from({length:a.length+1},()=>Array(b.length+1).fill(0));
  for (let i=1;i<=a.length;i++) for (let j=1;j<=b.length;j++)
    dp[i][j]=a[i-1]===b[j-1] ? 1+dp[i-1][j-1] : Math.max(dp[i-1][j],dp[i][j-1]);
  return dp[a.length][b.length];
}
test("1,500 mixed edits agree with longest common subsequence and replay in both directions",()=>{
  let seed=0x661167;
  const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/2**32*n);};
  const sample=()=>{
    const ids=["1",1,0,"__proto__","a/b","河","~1","::",10,40,-1,"example"," ABC ","c","b","a","d","k"];
    for(let i=ids.length-1;i>0;i--) {
      const j=rand(i+1);
      [ids[i],ids[j]]=[ids[j],ids[i]];
    }
    const rows=ids.slice(rand(ids.length+1)).map(id=>({
      key:[{id}],"a/b":Array.from({length:rand(5)},()=>rand(3)?{["~"+rand(3)]:rand(4)}:null),
      p:rand(2)?[1,2,3]:rand(3)
    }));
    return {"b~":rows,n:rand(2)?[1]:[3,4],flag:rand(3)?null:false};
  };
  const getIds=doc=>doc["b~"].map(x=>x.key[0].id);
  for(let i=0;i<1500;i++){
    const a=sample(), b=sample();
    const q=replay(a,b,{array:"/b~0",key:"/key/0/id"});
    const x=getIds(a),y=getIds(b);
    const matched=x.filter(v=>y.includes(v)).length, stable=lcs(x,y);
    assert.equal(q.stats.records.retained,stable);
    assert.equal(q.stats.moved,matched-stable);
    assert.equal(q.stats.records.added,y.length-matched);
    assert.equal(q.stats.records.removed,x.length-matched);
    for(const r of q.before) if (r.to!==null) assert.equal(x[r.from],y[r.to]);
  }
});

test("50,000 keys can reverse without quadratic array mutations",()=>{
  const a=Array.from({length:50000},(_,id)=>({id})), b=a.slice().reverse();
  const q=plan(a,b,root);
  assert.equal(q.stats.moved,a.length-1);
  assert.equal(q.stats.records.retained,1);
  assert.equal(q.operations(true).length,a.length-1);
  assert.equal(q.stats.contentChanged,false);
});

test("summary, outputs, guards and exit status are reproducible via CLI",()=>{
  const before="examples/before.json", after="examples/after.json";
  const cli=(status,...args)=>{
    const out=spawnSync(process.execPath,["jptr.cjs",...args],{cwd:__dirname,encoding:"utf8",timeout:10000});
    assert.equal(out.status,status,out.stderr);
    if (status===2) {assert.equal(out.stdout,"");assert.ok(out.stderr);return out.stderr;}
    assert.equal(out.stderr,"");
    return out.stdout;
  };
  const args=[before,after,"--array","/stops","--key","/id"];
  for(const kind of ["patch","undo","changes","summary"]){
    const text=cli(1,...args,"--format",kind,"--check","content");
    assert.equal(text,fs.readFileSync(path.join(__dirname,"examples",kind+".json"),"utf8").replace(/\r\n/g,"\n"));
    if(kind==="summary") assert.doesNotMatch(text,/stops|LAKE|HILL|08:|bay/);
  }
  const tmp=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"jptr-cli-"));
  const x=path.join(tmp,"input-a.json"),y=path.join(tmp,"input-b.json");
  try {
    fs.writeFileSync(x,'[{"id":1},{"id":2}]');
    fs.writeFileSync(y,'[{"id":2},{"id":1}]');
    const run=(status,check)=>cli(status,x,y,"--root","--check",check,"--format","summary");
    assert.equal(run(0,"content"),run(1,"any"));
    assert.equal(JSON.parse(run(0,"content")).moved,1);
  } finally {
    fs.rmSync(tmp,{recursive:true,force:true});
  }
  const guarded=JSON.parse(cli(1,...args,"--guard","--check","any"));
  assert.deepEqual(apply(require("./"+before),guarded),require("./"+after));
  assert.equal(cli(0,before,before,"--check","any"),"[]\n");
  for(const flags of [["--root"],["--array","/missing"],["--key","/id"],["--format","summary","--guard"],
                      ["--check","maybe"],["--format","summary","--format","undo"],["--array"],["--"],["--unknown"]]){
    if(flags[0]==="--") {cli(0,before,after,...flags);continue;}
    cli(2,before,after,...flags);
  }
});

test("single file app is in sync with its sources and parses offline",()=>{
  const vm=require("node:vm");
  const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
  const script=html.split("<script>")[1].split("</script>")[0];
  for (const file of ["src/diff.cjs","src/replay.cjs"]) {
    assert.ok(script.includes(fs.readFileSync(path.join(__dirname,file),"utf8").trim()));
  }
  new vm.Script(script);
  const run=spawnSync(process.execPath,["build.cjs","--check"],{cwd:__dirname,encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
});

const {inspect} = require("./src/replay.cjs");
const trip = () => ["before","edit","current","collision"].map(key => clone(require("./examples/"+key+".json")));
const stops = {array:"/stops"};
function checked(result, current, wanted) {
  assert.equal(result.stats.blocked,false);
  assert.deepEqual(result.merged(), wanted);
  for (const scope of ["document","fields"]) {
    const patch = result.operations({scope}), undo = result.operations({scope,reverse:true});
    for (const ops of [patch,undo]) {
      const first = ops.findIndex(op => op.op !== "test");
      if (ops.length) assert.ok(first > 0 && !ops.slice(first).some(op=>op.op==="test"));
      const guards = ops.filter(op=>op.op==="test").map(op=>op.path);
      assert.equal(guards.length, new Set(guards).size);
    }
    assert.deepEqual(apply(current,patch), wanted);
    assert.deepEqual(apply(wanted,undo), current);
  }
}

test("the old value check passes on PARK, the keyed edit belongs to HILL", () => {
  const [a,b,c] = trip();
  const old = plan(a,b,stops).operations();
  assert.deepEqual(old,[{op:"replace",path:"/stops/2/bay",value:5}]);
  const wrong = apply(c,[{op:"test",path:"/stops/2/bay",value:3},...old]);
  assert.deepEqual(wrong.stops.find(s=>s.bay===5).id,"PARK");
  assert.throws(()=>apply(c,plan(a,b,stops).operations(false,true)));
  const result = inspect(a,b,c,stops);
  assert.deepEqual(result.stats,{format:"json-pointer-replay/1",fields:1,records:1,
    wrongRecord:1,noRecord:0,sameOldValue:1,ready:1,already:0,conflict:0,missing:0,parent:0,blocked:false});
  assert.equal(result.rows[0].oldValuePass,true);
  const expected = clone(c);
  expected.stops[0].bay = 5;
  checked(result,c,expected);
  assert.equal(result.merged().stops[0].time,"08:03");
  assert.deepEqual(result.operations({scope:"fields"}),[
    {op:"test",path:"/stops/0/id",value:"HILL"},
    {op:"test",path:"/stops/0/bay",value:3},
    {op:"replace",path:"/stops/0/bay",value:5}
  ]);
  assert.throws(()=>apply(a,result.operations({scope:"fields"})));
  assert.throws(()=>result.operations({scope:"none"}));
  assert.equal(c.stops[0].bay,3);
  const again=inspect(a,b,expected,stops);
  assert.equal(again.stats.already,1);
  assert.deepEqual(again.operations(),[]);
  checked(again,expected,expected);
});

test("one conflict blocks all three exports, even for other ready records", () => {
  const [a,b,,c] = trip();
  b.stops[0].time="08:11";
  const x=inspect(a,b,c,stops);
  assert.equal(x.stats.ready,1);
  assert.equal(x.stats.conflict,1);
  assert.equal(x.stats.blocked,true);
  assert.throws(()=>x.merged(),/conflicts/);
  for (const scope of ["document","fields"])
    for (const reverse of [false,true]) assert.throws(()=>x.operations({scope,reverse}),/conflicts/);
  c.stops.shift();
  const gone=inspect(a,b,c,stops);
  assert.equal(gone.stats.missing,1);
  assert.equal(gone.rows.find(row=>row.id==="HILL").path,null);
  assert.equal(inspect(a,b,{stops:[]},stops).stats.noRecord,2);
});

test("new names guard a parent once, including a missing name versus null",()=>{
  const a=[{id:9,m:{x:1},other:1}], b=[{id:9,m:{p:null,q:7,x:2},other:1}];
  const c=[{id:9,m:{x:1,y:2},other:8}];
  const r=inspect(a,b,c);
  const p=r.operations({scope:"fields"});
  assert.deepEqual(p.slice(0,2),[
    {op:"test",path:"/0/id",value:9},{op:"test",path:"/0/m",value:{x:1,y:2}}
  ]);
  assert.equal(p.length,5);
  checked(r,c,[{id:9,m:{x:2,y:2,p:null,q:7},other:8}]);
  assert.throws(()=>apply([{...c[0],m:{...c[0].m,p:4}}],p));
  assert.equal(apply([{...c[0],other:22}],p)[0].other,22);
  assert.throws(()=>apply([{...c[0],other:22}],r.operations()));
  assert.equal(inspect(a,b,[{id:9,m:null}]).stats.parent,3);
  assert.equal(inspect(a,b,[{id:9,m:{p:null,x:1}}]).stats.already,1);
  assert.equal(inspect(a,b,[{id:9,m:{p:1,x:1}}]).stats.conflict,1);
});

test("empty keys, escaped names, typed IDs and properties named after prototypes",()=>{
  const a=parseDoc('{"a/b":[{"x~":{"":1},"__proto__":null,"constructor":{"":9}},{"x~":{"":"1"}}]}');
  const b=parseDoc('{"a/b":[{"x~":{"":1},"__proto__":true,"constructor":{}},{"x~":{"":"1"},"~a/b":"ok"}]}');
  const c=clone(a); c["a/b"].reverse();
  const opts={array:"/a~1b",key:"/x~0/"};
  const x=inspect(a,b,c,opts);
  assert.equal(x.stats.wrongRecord,3);
  assert.equal(x.stats.ready,3);
  assert.ok(x.rows.some(row=>row.path==="/a~1b/0/~0a~1b"));
  const expected=clone(b);expected["a/b"].reverse();
  checked(x,c,expected);
  assert.equal(Object.getPrototypeOf(x.merged()["a/b"][1]), Object.prototype);
  assert.throws(()=>inspect(a,b,{"a/b":[c["a/b"][0],c["a/b"][0]]},opts),/Duplicate/);
});

test("changing a nested array compares its entire prior value, preserving object equality",()=>{
  const a=[{id:"i",value:[{x:1,y:2},null]}], b=[{id:"i",value:[{x:7,y:2},null]}];
  const c=[{id:"i",value:[{y:2,x:1},null]}];
  const r=inspect(a,b,c);
  assert.equal(r.rows[0].path,"/0/value");
  checked(r,c,b);
  c[0].value.reverse();
  assert.equal(inspect(a,b,c).stats.conflict,1);
  c[0].value=b[0].value;
  assert.equal(inspect(a,b,c).stats.already,1);
});

test("a scoped test includes already applied fields and collapses repeated ID checks",()=>{
  const a=[{id:"x",a:null,b:2,c:3}], b=[{id:"x",a:4,b:7}], c=[{id:"x",a:4,b:2,c:3}];
  const r=inspect(a,b,c);
  assert.equal(r.stats.already,1);
  checked(r,c,b);
  assert.throws(()=>apply(a,r.operations({scope:"fields"})));
  const undo=r.operations({scope:"fields",reverse:true});
  assert.equal(undo.filter(op=>op.op==="test").length,1);
  assert.equal(undo[0].path,"/0");
});

test("reject a changed selection, nested positional selectors and edits outside the array",()=>{
  const [a,b,c] = trip();
  assert.throws(()=>inspect(a,{...b,tag:"X"},c,stops),/outside/);
  assert.throws(()=>inspect(a,require("./examples/after.json"),c,stops),/same IDs/);
  assert.throws(()=>inspect([a],[b],[c],{array:"/0/stops"}),/object properties/);
  assert.throws(()=>inspect([{n:[3]}],[{n:[3]}],[{n:[3]}],{key:"/n/0"}),/object properties/);
  assert.throws(()=>inspect([],[],[],{key:""}),/Specify/);
  assert.throws(()=>inspect(a,b,{stops:[{id:null}]},stops),/nonblank/);
  assert.throws(()=>inspect(a,b,{stops:[{id:1},{id:1}]},stops),/Duplicate/);
  assert.throws(()=>inspect(a,b,c,{array:"/stops~9"}),/Pointer/);
});

test("CLI summary has counts only, scoped undo preserves C and no partial patch on conflict",()=>{
  const [,,c]=trip();
  function run(extra, status=0) {
    const out=spawnSync(process.execPath,["jptr.cjs","examples/before.json","examples/edit.json",
      "--array","/stops",...extra],{cwd:__dirname,encoding:"utf8",timeout:10000});
    assert.equal(out.status,status,out.stderr);
    assert.doesNotMatch(out.stderr,/HILL|08:03|PARK|\/stops/);
    return out.stdout;
  }
  const current=["--onto","examples/current.json"];
  const bad=["--onto","examples/collision.json"];
  const clean=run(current);
  assert.doesNotMatch(clean,/HILL|08:03|PARK|\/stops/);
  assert.equal(JSON.parse(clean).sameOldValue,1);
  const merged=JSON.parse(run([...current,"--format","merged"]));
  for (const scope of ["fields","document"]) {
    const p=JSON.parse(run([...current,"--format","patch","--scope",scope]));
    assert.deepEqual(apply(c,p),merged);
    const u=JSON.parse(run([...current,"--format","undo","--scope",scope]));
    assert.deepEqual(apply(merged,u),c);
    if (scope==="fields") {
      assert.deepEqual(p,require("./examples/replay.json"));
      assert.deepEqual(u,require("./examples/reverse.json"));
      assert.deepEqual(merged,require("./examples/merged.json"));
    }
  }
  assert.equal(JSON.parse(run(bad,1)).conflict,1);
  for (const f of ["patch","undo","merged"]) assert.equal(run([...bad,"--format",f],1),"");
  for (const wrong of [["--scope","fields"],[...current,"--guard"],[...current,"--format","changes"],
                       [...current,"--scope","fields"],[...current,"--check","content"],[...current,"--format","patch","--scope","none"],
                       [...current,...current],["--onto","does-not-exist.json"]])
    assert.equal(run(wrong,2),"");
});

test("50,000 records, reordered current data, one test per ID and no change to independent data",()=>{
  const a=Array.from({length:50000},(_,id)=>({id,x:0}));
  const b=a.map(({id})=>({id,x:1}));
  const c=a.slice().reverse().map(x=>({...x,note:"C"}));
  const result=inspect(a,b,c);
  assert.equal(result.stats.wrongRecord,50000);
  assert.equal(result.stats.sameOldValue,50000);
  const ops=result.operations({scope:"fields"});
  assert.equal(ops.length,150000);
  assert.equal(ops[0].path,"/49999/id");
  assert.equal(ops.at(-1).path,"/0/x");
  const merged=result.merged();
  assert.ok(merged.every((row,i)=>row.id===49999-i && row.note==="C" && row.x===1));
  assert.ok(c.every(row=>row.x===0));
});
