"use strict";
const $ = id => document.getElementById(id);
const zh = {
  offline:"仅在本机处理", stops:"试试站点调序", basic:"基础示例", docs:"输入文档",
  swap:"交换", clear:"清空", before:"原始", after:"新版", loadA:"打开 A", loadB:"打开 B",
  limit:"可粘贴 JSON，或把单个文件拖到对应输入框。UTF-8，每份最多 4 MiB。",
  position:"按位置", keyed:"按编号", array:"数组路径", key:"记录内的编号",
  hint:"文档本身是数组时，左栏留空。编号应为唯一的字符串或整数。",
  posInfo:"逐个位置比较。记录发生调序时，可以用唯一编号跟踪同一条记录。",
  compare:"开始对比", review:"对比结果", intro:"选择两份文档，或点击上方示例。",
  order:"记录顺序", all:"显示全部", stay:"相对顺序保留", move:"移动", remove:"删除", add:"新增",
  mapHint:"点击编号查看相关变化。插入或删除其他记录引起的位置偏移无需移动操作。",
  changes:"变化清单", filter:"筛选路径", changeTable:"各路径的变化", change:"变化",
  prev:"上一页", next:"下一页", sequence:"查看补丁执行顺序",
  stepHint:"请按顺序应用。移动的目标位置按移除后计算。上表使用原始和最终位置。",
  guard:"先核对完整的起始文档（补丁会额外包含这份文档的所有数据）",
  patch:"正向 A → B", undo:"撤销 B → A", export:"全部变化", counts:"仅导出统计",
  privacy:"筛选只影响当前视图。除统计外，导出可能包含原始数据。请仅对完全匹配的起始文档应用补丁。",
  foot:"本地处理 · 不上传或保存输入", source:"源码与命令行 · MIT"
};
const labels = Array.from(document.querySelectorAll("[data-t]"), el => [el,el.textContent]);
const names = {
  operations:["Total","合计"], moved:["Moved","移动"], changed:["Changed","修改"],
  added:["Added","新增"], removed:["Removed","删除"]
};
const size = 100, chunk = 10;
const outputs = ["patch","undo","export","counts"];
let chinese = /-zh$/.test(location.hash) ||
  (!/-en$/.test(location.hash) && navigator.language.toLowerCase().startsWith("zh"));
let active = null, keyed = false, sample = false, focus = null;
let page = 0, cmdPage = 0, lookupPage = 0, reverse = false;
let problem = null;
const reads = {before:0,after:0};
const pending = new Set();
// The three-file view registers a reset after this view is initialized.
let pairChanged = () => {};
const tx = (en,cn) => chinese ? cn : en;
const textID = r => JSON.stringify(r.id);
const kind = r => r.from === null ? "added" : r.to === null ? "removed" : r.moved ? "moved" : "stay";
const coord = (side,n) => n === null ? "—" : side+"["+n+"]";
function make(tag, cls, text) {
  const el=document.createElement(tag);
  if (cls) el.className=cls;
  if (text!==undefined) el.textContent=text;
  return el;
}
function press(el,state) { el.setAttribute("aria-pressed",String(state)); }
function tButton(caption, action, disabled) {
  const el=make("button","",caption);
  el.onclick=action;
  el.disabled=disabled;
  return el;
}

function message() {
  $("status").classList.toggle("error",!!problem);
  $("status").textContent=problem ? tx(problem.message,problem.zh||problem.message) :
    pending.size ? tx("Reading files…","读取文件中…") :
    active ? "" : tx("Compare to refresh the results.","点击「开始对比」刷新结果。");
}

function language() {
  document.documentElement.lang=chinese?"zh-CN":"en";
  for (const [el,en] of labels) el.textContent=tx(en,zh[el.dataset.t]);
  $("language").textContent=tx("中文","English");
  $("language").lang=tx("zh-CN","en");
  $("query").placeholder=tx("Filter paths","筛选路径");
  message();
}
function metrics() {
  const container=$("metrics");
  container.replaceChildren();
  container.hidden=!active;
  $("intro").hidden=!!active;
  $("scope").textContent="";
  $("scope").title="";
  if (!active) return;
  const s=active.stats;
  const desc=keyed ? ($("array").value||tx("(root)","（根）"))+" · "+$("key").value :
                    tx("By index","按位置");
  $("scope").textContent=desc; $("scope").title=desc;
  for (const name of Object.keys(names)) {
    const card=make("div","stat "+name);
    const value=make("strong","",s[name]);
    if (s[name]>999) value.style.fontSize=s[name]>99999?"12px":"15px";
    card.append(value, make("span","",tx(...names[name])));
    container.append(card);
  }
}

function trace(item) {
  focus=focus===item?null:item;
  page=0;
  highlight(); table();
}
function highlight() {
  const picked = focus;
  for (const el of $("links").querySelectorAll(".item")) {
    press(el, el.record===picked);
  }
  for (const el of $("links").querySelectorAll(".wire")) {
    el.classList.toggle("selected",el.record===picked);
    el.classList.toggle("dim",!!picked && el.record!==picked);
  }
  const note=$("traced");
  note.textContent="";
  if (picked) {
    const path=coord("A",picked.from)+" → "+coord("B",picked.to);
    const action=kind(picked);
    const label=action==="stay" ? tx("Kept in order","相对顺序保留") : tx(...names[action]);
    note.textContent=path+"  ·  "+textID(picked)+"  ·  "+label+
      (picked.from!==null && picked.to!==null ? tx(" · Field edits "+picked.edits," · 字段变化 "+picked.edits) : "");
  }
  $("all").disabled=!focus && !$("query").value && !$("lookup")?.value;
}
function badge(item, side) {
  const label=textID(item), style=kind(item);
  const address=side==="both" ? coord("A",item.from)+" → "+coord("B",item.to) :
                coord(side,side==="A"?item.from:item.to);
  const btn=make("button","item "+style);
  btn.record=item;
  btn.append(make("span","coord",address),make("span","id",label));
  if (item.edits) btn.append(make("span","edits",tx(item.edits===1?"1 edit":item.edits+" edits","改 "+item.edits)));
  const action=style==="stay" ? tx("Kept in order","相对顺序保留") : tx(...names[style]);
  btn.title=address+" · "+label+" · "+action;
  btn.append(make("span","sr"," · "+action));
  btn.onclick=()=>trace(item);
  return btn;
}
const svgNS="http://www.w3.org/2000/svg";
function board() {
  const box=make("div","board");
  const left=make("div","mapSide"),right=make("div","mapSide");
  const tracks=document.createElementNS(svgNS,"svg");
  const n=Math.max(active.before.length,active.after.length);
  tracks.style.height=n*37+"px";
  tracks.setAttribute("viewBox","0 0 180 "+(n*37));
  tracks.setAttribute("preserveAspectRatio","none"); tracks.setAttribute("aria-hidden","true");
  const y=i=>i*37+18.5;
  function wire(item) {
    const line=document.createElementNS(svgNS,"path");
    const x1=y(item.from),x2=y(item.to);
    const d=item.to===null ? "M0 "+x1+"h29m-4 -4l8 8m0 -8l-8 8" :
      item.from===null ? "M180 "+x2+"h-29m0 -5v10m-5 -5h10" :
      "M0 "+x1+"C81 "+x1+" 99 "+x2+" 180 "+x2;
    line.setAttribute("d",d); line.setAttribute("class","wire "+kind(item)); line.record=item;
    tracks.append(line);
  }
  for (const r of active.before) { left.append(badge(r,"A")); if(!r.moved) wire(r); }
  for (const r of active.after) { right.append(badge(r,"B")); if(r.from===null || r.moved) wire(r); }
  box.append(left,tracks,right);
  $("links").append(box);
}
function ledger(needle) {
  const search=make("input");
  search.type="search"; search.id="lookup"; search.autocomplete="off"; search.value=needle;
  search.placeholder=tx("Find a key","搜索编号"); search.setAttribute("aria-label",search.placeholder);
  const list=make("div"); list.id="ledger";
  const nav=make("div","line pages");
  const records=active.before.concat(active.after.filter(r=>r.from===null));
  const all=records.map(r=>textID(r).toLowerCase());
  function filter() {
    const query=search.value.toLowerCase();
    const filtered=query ? records.filter((_,i)=>all[i].includes(query)) : records;
    list.replaceChildren(); nav.replaceChildren();
    const start=lookupPage*chunk;
    for (const item of filtered.slice(start,start+chunk)) list.append(badge(item,"both"));
    if (!filtered.length) list.append(make("span","hint",tx("No matching key.","没有匹配的编号。")));
    if (filtered.length>chunk) {
      for (const [offset,caption,disabled] of [[-1,tx("Previous","上一页"),start===0],
          [1,tx("Next","下一页"),start+chunk>=filtered.length]]) {
        const code=offset<0?"left":"right";
        const btn=tButton(caption,()=>{
          lookupPage+=offset;filter();
          const next=nav.querySelector("button[data-side="+code+"]");
          (next?.disabled?nav.querySelector("button:enabled"):next)?.focus();
        },disabled);
        btn.dataset.side=code;
        if (offset>0) nav.append(make("span","",(start+1)+"–"+Math.min(start+chunk,filtered.length)+" / "+filtered.length));
        nav.append(btn);
      }
    }
    highlight();
  }
  $("links").append(search,list,nav);
  search.oninput=()=>{lookupPage=0;filter();};
  filter();
}
function drawMap(preserveSearch) {
  const needle=preserveSearch ? $("lookup")?.value||"" : "";
  $("links").replaceChildren();
  const n=active ? Math.max(active.before.length,active.after.length) : 0;
  $("map").hidden=!n;
  if (!n) { $("traced").textContent=""; return; }
  if (n<=10) board();
  else ledger(needle);
  highlight();
}

function prettyPointer(pointer) {
  if (!pointer) return tx("(root)","（根）");
  // Quote controls and directional marks to keep addresses unambiguous.
  return pointer.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g,
    c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"));
}
function show(cell,value,entry) {
  const str=JSON.stringify(value);
  if (str===undefined) { cell.textContent="—"; return; }
  if (str.length<85 && !entry) {cell.textContent=str;return;}
  const details=make("details");
  const label=entry ? textID(entry) : "";
  details.append(make("summary","",entry && label.length<28 ? label : str.length+tx(" chars"," 个字符")));
  details.ontoggle=()=>{
    if (details.open && !details.querySelector("pre")) {
      const text=make("pre","",str); text.tabIndex=0;
      details.append(text);
    }
  };
  cell.append(details);
}
function range(prefix,n,current) {
  const start=current*size;
  $(prefix+"pages").hidden=n<=size;
  $(prefix+"prev").disabled=!current;
  $(prefix+"next").disabled=start+size>=n;
  $(prefix+"range").textContent=(start+1)+"–"+Math.min(start+size,n)+" / "+n;
}
function table() {
  $("rows").replaceChildren(); $("pages").hidden=true; $("summary").textContent="";
  if (!active) return;
  const query=$("query").value;
  const list=active.rows.filter(r=>{
    if (focus && (r.fromIndex!==focus.from || r.toIndex!==focus.to)) return false;
    return r.path.includes(query) || r.beforePath?.includes(query);
  });
  $("summary").textContent=active.rows.length ?
    list.length+" / "+active.rows.length+tx(" changes match"," 项变化符合条件") :
    tx("Documents are equal by value.","两份内容相同。");
  range("",list.length,page);
  for (const r of list.slice(page*size,(page+1)*size)) {
    const tr=$("rows").insertRow();
    tr.dataset.kind=r.type;
    const type=tr.insertCell();
    type.className=r.type; type.textContent=tx(...names[r.type]);
    const ptr=tr.insertCell();
    if (r.beforePath!==undefined && r.beforePath!==r.path)
      ptr.append(make("small","","A "+prettyPointer(r.beforePath)));
    ptr.append(document.createTextNode(prettyPointer(r.path)));
    if (r.type==="moved") {
      tr.insertCell().textContent=coord("A",r.fromIndex);
      tr.insertCell().textContent=coord("B",r.toIndex);
    } else {
      show(tr.insertCell(),r.before,r.toIndex===null ? active.before[r.fromIndex] : null);
      show(tr.insertCell(),r.after,r.fromIndex===null ? active.after[r.toIndex] : null);
    }
  }
}
function sequence() {
  const list=$("commands");
  list.replaceChildren();
  $("sequence").hidden=!active;
  press($("preview-forward"),!reverse); press($("preview-back"),reverse);
  if (!active || !$("sequence").open) return;
  const ops=active.operations(reverse,$("guard").checked);
  list.start=cmdPage*size+1;
  range("cmd-",ops.length,cmdPage);
  list.hidden=!ops.length;
  for (const op of ops.slice(cmdPage*size,(cmdPage+1)*size)) {
    const from=op.op==="move" ? prettyPointer(op.from)+" → " : "";
    list.append(make("li","",op.op+"  "+from+prettyPointer(op.path)));
  }
}
function redraw(preserveSearch=false) {
  metrics();drawMap(preserveSearch);table();sequence();message();
  for (const id of outputs) $(id).disabled=!active;
}
function reset() {
  active=null;problem=null;focus=null;page=cmdPage=lookupPage=0;
}
function invalidate() { reset();redraw(); }
function compare() {
  reset();
  if (!pending.size) {
    try {
      const a=Diff.parseDoc($("before").value,"A"),b=Diff.parseDoc($("after").value,"B");
      active=Diff.plan(a,b,keyed?{array:$("array").value,key:$("key").value}:{});
    } catch (e) { problem=e; }
  }
  redraw();
}
function mode(value) {
  if (keyed !== value) pairChanged();
  keyed=value;
  press($("keyed"),keyed);press($("positional"),!keyed);
  $("key-form").hidden=!keyed;$("pos-info").hidden=keyed;
}
function cancelReads() {
  reads.before++;reads.after++;pending.clear();
}
function clean() {
  pairChanged();
  cancelReads(); sample=false;
  $("before").value=$("after").value=$("query").value=$("array").value="";
  $("key").value="/id";$("guard").checked=false;
  $("sequence").open=false;reverse=false;
  mode(false);invalidate();
}
function example(route) {
  clean();
  sample=true;
  if (route) {
    mode(true);
    $("array").value="/stops";
    [$("before").value,$("after").value]=STOPS;
  } else {
    $("before").value=JSON.stringify({model:"demo",settings:{"a/b":1},tags:["draft","old"]},null,2);
    $("after").value=JSON.stringify({model:"demo",settings:{"a/b":2,stream:true},tags:[]},null,2);
  }
  compare();
}
function refresh() {
  if (!pending.size && $("before").value.trim() && $("after").value.trim()) compare();
  else invalidate();
}
async function load(id,files) {
  if (!files?.length) return;
  if (sample) clean();
  else pairChanged();
  const ticket=++reads[id];
  pending.add(id); $(id).value=""; $("query").value="";
  invalidate();
  try {
    if (files.length!==1 || files[0].size>Diff.MAX_INPUT) throw Error();
    const value=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await files[0].arrayBuffer());
    if (ticket!==reads[id]) return;
    pending.delete(id);
    $(id).value=value;
    refresh();
  } catch {
    if (ticket!==reads[id]) return;
    pending.delete(id);
    problem={message:"Choose one UTF-8 JSON file up to 4 MiB.",zh:"请选择一份 UTF-8 JSON 文件，最大 4 MiB。"};
    message();
  }
}
function download(id) {
  if (!active) return;
  const data=id==="counts" ? active.stats : id==="export" ? active.rows :
    active.operations(id==="undo",$("guard").checked);
  const url=URL.createObjectURL(new Blob([JSON.stringify(data)+"\n"],{type:"application/json"}));
  const a=make("a");
  a.download="json-"+(id==="export"?"changes":id)+".json";a.href=url;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}
for(const id of ["before","after"]) {
  const pick=$("pick-"+id);
  $("load-"+id).onclick=()=>pick.click();
  pick.onchange=()=>{
    const files=Array.from(pick.files);
    pick.value="";load(id,files);
  };
  $(id).oninput=()=>{pairChanged();reads[id]++;pending.delete(id);sample=false;invalidate();};
  $(id).ondragover=e=>{e.preventDefault();$(id).classList.add("over");};
  $(id).ondragleave=()=>$(id).classList.remove("over");
  $(id).ondrop=e=>{
    e.preventDefault();$(id).classList.remove("over");
    load(id,Array.from(e.dataTransfer.files));
  };
}
for (const id of ["array","key"]) {
  $(id).oninput=()=>{pairChanged();invalidate();};
  $(id).onkeydown=e=>{if(e.key==="Enter" && !e.isComposing)compare();};
}
for (const id of outputs) $(id).onclick=()=>download(id);
$("all").onclick=()=>{
  focus=null;page=lookupPage=0;
  $("query").value="";drawMap();table();
};
$("positional").onclick=()=>{mode(false);$("query").value="";refresh();};
$("keyed").onclick=()=>{mode(true);$("query").value="";refresh();};
$("stops").onclick=()=>{trial.close();example(true);};
$("example").onclick=()=>{trial.close();example(false);};
$("language").onclick=()=>{chinese=!chinese;language();redraw(true);trial.translate();};
$("compare").onclick=compare;
$("swap").onclick=()=>{
  pairChanged();cancelReads();
  [$("before").value,$("after").value]=[$("after").value,$("before").value];
  $("query").value="";
  refresh();
};
$("clear").onclick=()=>{clean();$("before").focus();};
$("query").oninput=()=>{page=0;table();highlight();};
$("guard").onchange=()=>{cmdPage=0;sequence();};
$("sequence").ontoggle=sequence;
$("preview-forward").onclick=()=>{reverse=false;cmdPage=0;sequence();};
$("preview-back").onclick=()=>{reverse=true;cmdPage=0;sequence();};
$("prev").onclick=()=>{page--;table();};
$("next").onclick=()=>{page++;table();};
$("cmd-prev").onclick=()=>{cmdPage--;sequence();};
$("cmd-next").onclick=()=>{cmdPage++;sequence();};
document.addEventListener("dragover",e=>e.preventDefault());
document.addEventListener("drop",e=>e.preventDefault());
language();
example(!/^#basic(?:-(?:zh|en))?$/.test(location.hash));
