"use strict";

const trial = (() => {
  const sides = ["a", "b", "c"], tickets = {a:0,b:0,c:0}, waiting = new Set();
  const text = {
    drift:["Same old value","旧值相同"], collision:["Conflicting update","改动冲突"],
    clear:["Clear three inputs","清空三份输入"], title:["Which record will this edit reach?","改动会落在哪条记录上？"],
    open:["View inputs","查看输入"], close:["Hide inputs","折叠输入"],
    explain:["Keep the same IDs in the same order in A and B. C can change order or membership. Edit only the selected records. A nested array counts as one field.",
             "A、B 的编号和顺序须一致。C 可以增删记录或调序。请只修改所选记录中的字段。嵌套数组作为整个字段处理。"],
    array:["Array path","数组路径"],id:["Key in record","记录内的编号"],review:["Check on C","在 C 中核对"],
    limits:["Paste or drop one UTF-8 JSON file per box, up to 4 MiB each. Leave the array path empty for a root array. Use only object properties in selectors.",
            "可粘贴 JSON 或将 UTF-8 文件拖入对应输入框，每份最多 4 MiB。根数组的路径留空。路径中只可经过对象属性。"],
    retention:["These are separate copies. You can switch back and forth until you change the original pair or its matching rules.",
               "这里使用独立副本。可以来回切换，直到更改原来两份输入或匹配规则。"],
    prev:["Previous","上一处"], next:["Next","下一处"], all:["All edits","全部改动"],
    wrong:["Wrong record","指向别处"], blocked:["Conflicts","有冲突"],
    save:["Downloads for C","下载适用于 C 的文件"], summary:["Counts only","仅统计"],
    whole:["Full document","校验整份文档"], fields:["IDs and fields","校验编号和字段"],
    patch:["Download patch","下载补丁"],undo:["Undo patch","撤销补丁"],copy:["Updated copy","修改后副本"],
    a:["Original","原文件"],b:["Proposed edit","计划修改"],c:["Current file","现有文件"],
    conflict:["Changed by both","两边都改了"], parent:["Parent changed","上层结构已变"],
    missing:["Record missing","记录缺失"], ready:["Ready","可以更新"],already:["Already applied","已是新值"]
  };
  const t = key => tx(...text[key]);
  let demo = "", expanded = false, plan = null, error = null, saveError = null;
  let pageIndex = 0, visible = [], scope = "document", loaded = false;
  const input = key => $("file-"+key);
  const set = (id,value) => {$(id).textContent=value;};
  const details = $("trip-preview");
  const current = () => !$("rehearsal").hidden;
  function openEditor(open) {
    expanded = open;
    $("edit-three").hidden = !open;
    $("open-three").setAttribute("aria-expanded",String(open));
    set("open-three",t(open?"close":"open"));
  }

  function cancel() {
    for (const key of sides) tickets[key]++;
    waiting.clear();
  }
  function invalidate() {
    plan = error = saveError = null;
    pageIndex = 0;
    visible = [];
    details.open = false;
    $("story").replaceChildren();
    set("preview-body","");
    set("outcome","");
    set("breakdown","");
    set("scope-three","");
    $("read-three").hidden = true;
    set("recap",waiting.size ? tx("Reading files…","读取中…") :
      tx("Check on C to refresh the result.","点击「在 C 中核对」查看新结果。"));
    warn(null);
  }
  function warn(e) {
    $("replay-error").hidden = !e;
    set("replay-error",e ? tx(e.message,e.zh || e.message) : "");
  }
  function scenario() {
    set("scenario", demo==="drift" ?
      tx("Move HILL from bay 3 to bay 5. The route changed since your edit.",
         "你把 HILL 从 3 号站台改到 5 号。准备合并时，站点顺序已经变了。") :
      demo==="collision" ?
      tx("You requested bay 5. A colleague has already moved HILL to bay 6.",
         "计划把 HILL 改到 5 号站台。同事已经把它调到了 6 号。") :
      tx("Check the field edits from A → B against the IDs and values in C. Nothing is applied to your files.",
         "用 C 的编号和字段值核对 A → B 的改动。原文件保持不变。"));
    for (const name of ["drift","collision"]) press($(name+"-demo"),demo===name);
  }
  function markEdit() {
    demo = ""; scope = "document"; scenario(); invalidate();
  }
  function clear() {
    cancel();
    for (const key of sides) {
      input(key).value="";
      $("pick-three-"+key).value="";
      input(key).classList.remove("over");
    }
    $("root-three").value="";
    $("key-three").value="/id";
    markEdit();
    openEditor(true);
  }
  function check() {
    invalidate();
    if (waiting.size) return;
    try {
      const values = sides.map(key => Diff.parseDoc(input(key).value,key.toUpperCase()));
      plan = Replay.inspect(...values,{array:$("root-three").value, key:$("key-three").value});
    } catch(e) {
      error=e; warn(e); set("recap",""); openEditor(true); return;
    }
    choose("all");
  }
  function showSample(name) {
    clear(); demo=name;
    input("a").value=STOPS[0]; input("b").value=NEWER[0];
    input("c").value=NEWER[name==="collision" ? 2 : 1];
    $("root-three").value="/stops";
    scenario(); openEditor(false); check();
  }
  async function file(key, files) {
    if (!files.length) return;
    if (demo) clear();
    const ticket=++tickets[key];
    waiting.add(key);
    input(key).value="";
    markEdit();
    try {
      if (files.length!==1 || files[0].size>Diff.MAX_INPUT) throw Error();
      const data = new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await files[0].arrayBuffer());
      if (ticket!==tickets[key]) return;
      input(key).value=data;
      waiting.delete(key);
      if (!waiting.size && sides.every(k=>input(k).value.trim())) check();
      else if (!waiting.size) translate();
    } catch {
      if (ticket!==tickets[key]) return;
      waiting.delete(key);
      error={message:key.toUpperCase()+" · Choose one UTF-8 JSON file up to 4 MiB.",
             zh:key.toUpperCase()+" · 请选择一份不超过 4 MiB 的 UTF-8 JSON 文件。"};
      warn(error);
      set("recap","");
    }
  }

  // Always show strings as JSON literals outside the fictional route.
  // Escape invisible direction controls and isolate literals from surrounding text.
  const quote = s => s.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gi,
    ch=>"\\u"+ch.charCodeAt(0).toString(16).padStart(4,"0"));
  function word(value, full=false) {
    if (value===undefined) return tx("absent","无此字段");
    const out=quote(JSON.stringify(value));
    return full ? out : shorten(out,50);
  }
  function shorten(s,n) {
    if (s.length<=n) return s;
    const cut=s.charCodeAt(n-1);
    return s.slice(0,n-Number(cut>=0xd800&&cut<=0xdbff))+"…";
  }
  function card(label, index, id, address, values, caption, hue) {
    const box=make("section","address-card "+hue);
    const top=make("div","line tagline");
    top.append(make("h3","",label), make("code","",index));
    const displayed = id===undefined ? "—" : demo ? String(id) : shorten(word(id),26);
    const area=make("div","values");
    for(const [i,v] of values.entries()) {
      if(i)area.append(make("span","","→"));
      area.append(make("bdi","",v));
    }
    box.append(top,make("bdi","place",displayed),make("bdi","where",address===null?"—":shorten(quote(address),75)),
               area,make("p","desc",caption));
    return box;
  }
  function exact(row) {
    const view=make("details");
    const title=make("summary","",tx("View full paths and values","查看完整路径与数值"));
    const raw=make("pre");
    raw.tabIndex=0;
    view.append(title,raw);
    view.ontoggle=()=>{
      if (!view.open) { raw.textContent=""; return; }
      const info={
        id:row.id,requested:{path:row.beforePath,before:row.before,after:row.after},
        oldAddressInC:{id:row.slotId,parentPresent:row.direct.parent,value:row.direct.value},
        matchedInC:{path:row.path,parentPresent:row.target.parent,value:row.target.value}
      };
      // Indenting a wide array inside a deep object can expand a small
      // input by hundreds of megabytes. Keep large examples compact.
      const compact=JSON.stringify(info);
      raw.textContent=quote(compact.length>12000 ? compact : JSON.stringify(info,null,2));
    };
    return view;
  }

  function drawRow() {
    const story=$("story");
    story.replaceChildren();
    const row=visible[pageIndex];
    $("step-prev").disabled=pageIndex<=0;
    $("step-next").disabled=pageIndex+1>=visible.length;
    $("step-nav").hidden=visible.length<2;
    set("step-count", (pageIndex+1)+" / "+visible.length);
    if (!row) {
      set("outcome",tx("No field edits to replay","没有需要带到 C 的改动"));
      story.append(make("p","hint",tx("A and B have the same JSON values. A separate change in C is left alone.",
                                         "A、B 的 JSON 值相同。C 独有的修改保持原样。")));
      return;
    }
    const missed=row.oldSlot==="wrong", oldCheck=missed&&row.oldValuePass;
    set("outcome",oldCheck ? tx("The value matches. The ID doesn't.","旧值相同，编号却不同。") :
      missed ? tx("This position belongs to a different ID","原位置已经换了记录") :
      row.oldSlot==="absent" ? tx("The original position no longer exists","原位置已不存在") :
      tx("Check the field on the same record","核对同一记录上的字段"));
    const orig=card(tx("Your edit","计划修改"),"A["+row.from+"] → B["+row.from+"]",row.id,
      row.beforePath,[word(row.before),word(row.after)],tx("Requested change","这条记录的预期改动"),"");
    const oldNote=oldCheck ? tx("Testing the old value alone would pass.","仅校验原值会通过，却会改错记录。") :
      missed ? tx("The old address points to a different record.","旧路径指向另一条记录。") :
      row.oldSlot==="absent" ? tx("No record at this index.","这个位置已没有记录。") :
      tx("This index still holds the same ID.","这个位置仍是同一条记录。");
    const direct=card(tx("Old position","沿用原位置"),"C["+row.from+"]",row.slotId,row.beforePath,
      [row.direct.parent?word(row.direct.value):"—"],oldNote,row.oldSlot==="same"?"":"bad");
    const targetValues=row.target.parent?[word(row.target.value)]:["—"];
    if (row.status==="ready") targetValues.push(word(row.after));
    const lastNote={
      ready:tx("Change only this field.","只在这里更新这个字段。"),
      already:tx("The new value is already here. Skip this edit.","已是目标值，跳过这处修改。"),
      missing:tx("No matching ID in C. Stop here.","C 中找不到此编号，停止写出。"),
      conflict:tx("Both edits touch this field. No automatic choice.","同一字段出现两种改法，需人工核对。"),
      parent:tx("A parent object is missing or has changed type.","上层对象已缺失或类型改变。")
    }[row.status];
    const target=card(tx("Follow the ID","按编号查找"),row.to===null?"C[—]":"C["+row.to+"]",
      row.to===null?undefined:row.id,row.path,targetValues,lastNote,
      row.status==="ready"||row.status==="already"?"ok":"conflict");
    const cards=make("div","triad");
    cards.append(orig,direct,target);
    const trail=make("div","trail");
    trail.append(make("strong","",t(row.status)));
    if (demo) {
      trail.append(make("span","", demo==="drift" ?
        tx("HILL keeps its new time of 08:03. PARK stays at bay 3.",
           "HILL 的新时刻 08:03 保留，PARK 仍在 3 号站台。") :
        tx("HILL is already at bay 6. Review the change before updating the route.",
           "HILL 已在 6 号站台，更新线路前请先核对这处冲突。")));
    } else {
      trail.append(make("code","",shorten(quote($("key-three").value),55)),
                   make("code","",shorten(quote(row.field),75)));
    }
    story.append(cards,trail,exact(row));
  }

  function choose(key) {
    if (!plan) return;
    const {rows,stats:s}=plan;
    visible=key==="all" ? rows : key==="wrong" ? rows.filter(row=>row.oldSlot==="wrong") :
      rows.filter(row=>!["ready","already"].includes(row.status));
    pageIndex=0;
    $("wrong-three").disabled=!s.wrongRecord;
    $("blocked-three").disabled=!s.blocked;
    for (const k of ["all","wrong","blocked"]) press($(k+"-three"),key===k);
    draw();
  }
  function patch() { return plan.operations({scope}); }
  function paintPreview() {
    set("preview-body","");
    if (!details.open || !plan || plan.stats.blocked || !plan.stats.ready) return;
    try {
      const ops=patch();
      const rows=ops.slice(0,8).map(op=>shorten(quote(JSON.stringify(op)),1000));
      if(ops.length>8)rows.push("…");
      set("preview-body",rows.join("\n"));
    } catch(e) {saveError=e;warn(e);}
  }
  function exportsPanel() {
    const s=plan.stats;
    $("replay-export").hidden=s.blocked || !s.ready;
    $("refuse").hidden=!$("replay-export").hidden;
    $("save-replay").disabled=$("save-reverse").disabled=$("save-copy").disabled=s.blocked || !s.ready;
    if (s.blocked || !s.ready) {
      set("refuse",s.blocked ?
        tx("Resolve all conflicts before exporting. No partial patch, undo or copy is available.",
           "请先处理所有冲突。为避免只更新一部分，未生成补丁、撤销或副本。") :
        tx("No writes needed. C already contains every requested change.","无需写入。C 已包含全部计划修改。"));
      $("refuse").className=s.blocked?"":"nothing";
      details.open=false;
      return;
    }
    press($("check-whole"),scope==="document");press($("check-fields"),scope==="fields");
    set("scope-three",scope==="document" ?
      tx("Both patches include their entire starting document, even unrelated fields. The copy contains all current data. Only the counts omit original text.",
         "两种补丁都包含各自完整的起始文档，包括无关字段。副本也会保留所有当前数据。仅统计不含原文。") :
      tx("Test IDs and old values before writing. An absent field requires testing its parent, including siblings. Check that C still has the same structure and unique IDs. Only the counts omit original text.",
         "先检查对应编号和旧值。新增属性须校验上层对象，可能带上其他字段。请自行确认 C 的结构未变、编号仍唯一。只有「仅统计」不含原文。"));
    set("preview-title",tx("Preview patch steps · first 8, shortened","预览补丁步骤 · 前 8 步，长内容会截断"));
    paintPreview();
  }
  function draw() {
    if (!plan) return;
    const s=plan.stats;
    const blocked=s.conflict+s.missing+s.parent;
    const count=(n,noun)=>n+" "+noun+(n===1?"":"s");
    set("recap",tx(count(s.records,"record")+" · "+count(s.fields,"field")+" · "+
                   count(s.wrongRecord,"wrong target")+" · "+s.sameOldValue+" would pass the old value check",
                   s.records+" 条记录 · "+s.fields+" 处改动 · "+s.wrongRecord+" 处原位置指向别的编号 · 其中 "+s.sameOldValue+" 处旧值仍相同"));
    $("read-three").hidden=false;
    $("group-filters").hidden=s.fields<2;
    set("breakdown",tx(s.ready+" ready · "+s.already+" already applied · "+count(blocked,"conflict"),
                       s.ready+" 处可更新 · "+s.already+" 处已是新值 · "+blocked+" 处冲突"));
    drawRow();
    exportsPanel();
  }

  function downloadThree(name) {
    if (!current() || !plan || (name!=="summary" && (plan.stats.blocked || !plan.stats.ready))) return;
    try {
      const data=name==="summary"?plan.stats : name==="copy"?plan.merged() :
        plan.operations({scope, reverse:name==="undo"});
      const href=URL.createObjectURL(new Blob([JSON.stringify(data)+"\n"],{type:"application/json"}));
      const link=make("a");
      link.href=href;link.download="replay-"+name+".json";link.click();
      setTimeout(()=>URL.revokeObjectURL(href),8000);
      saveError=null;warn(error);
    } catch(e) {saveError=e;warn(e);}
  }

  function translate() {
    for(const label of document.querySelectorAll("[data-r]"))label.textContent=t(label.dataset.r);
    for(const key of sides)set("open-three-"+key,tx("Open ","打开 ")+key.toUpperCase());
    navigation();
    scenario();openEditor(expanded);
    if (plan) draw();
    else set("recap", error?"":waiting.size?tx("Reading files…","读取中…"):
      tx("Check on C to refresh the result.","点击「在 C 中核对」查看新结果。"));
    warn(saveError || error);
  }
  function navigation() {
    const trip=current();
    set("try-c",trip?tx("Back to two files","返回两份对比"):tx("Check a newer file","在新版上核对改动"));
    $("try-c").classList.toggle("primary",!trip);
    $("try-c").setAttribute("aria-expanded",String(trip));
    for (const id of ["stops","example"]) $(id).hidden=trip;
    for (const id of ["drift-demo","collision-demo","clear-three"]) $(id).hidden=!trip;
  }
  function show(name) {
    if (pending.size) {
      $("status").focus();
      return;
    }
    $("two-docs").hidden=true;
    $("rehearsal").hidden=false;
    if (name) showSample(name);
    else if (!loaded) {
      if (sample) showSample("drift");
      else {
        clear();
        input("a").value=$("before").value;
        input("b").value=$("after").value;
        $("root-three").value=keyed ? $("array").value : "";
        $("key-three").value=keyed ? $("key").value : "/id";
      }
    }
    loaded=true;
    translate();
  }
  function close() {
    if (!current()) return;
    if (waiting.size) {cancel();invalidate();}
    $("two-docs").hidden=false;
    $("rehearsal").hidden=true;
    navigation();
  }

  for (const key of sides) {
    const field=make("div","doc"), title=make("div","line");
    const name=make("label"), textarea=make("textarea"), id=key.toUpperCase();
    const badge=make("span","side "+key,id), label=make("span");
    label.dataset.r=key;
    name.htmlFor=textarea.id="file-"+key;
    name.append(badge,label);
    textarea.wrap="off"; textarea.spellcheck=false;
    textarea.setAttribute("autocapitalize","off");textarea.autocomplete="off";
    textarea.placeholder="{}";
    const picker=make("input");
    picker.type="file";picker.accept=".json,application/json";picker.hidden=true;
    picker.id="pick-three-"+key;picker.setAttribute("aria-label",id);
    const button=make("button");button.id="open-three-"+key;button.onclick=()=>picker.click();
    picker.onchange=()=>{const files=Array.from(picker.files);picker.value="";file(key,files);};
    textarea.ondragover=e=>{e.preventDefault();textarea.classList.add("over");};
    textarea.ondragleave=()=>textarea.classList.remove("over");
    textarea.ondrop=e=>{
      e.preventDefault();textarea.classList.remove("over");
      file(key,Array.from(e.dataTransfer.files));
    };
    textarea.oninput=()=>{tickets[key]++;waiting.delete(key);markEdit();};
    title.append(name,button,picker); field.append(title,textarea); $("input-row").append(field);
  }
  for(const id of ["key-three","root-three"]) {
    $(id).oninput=markEdit;
    $(id).onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)check();};
  }
  $("try-c").onclick=()=>{if (current())close();else show();};
  // Clear stale copies, previews and pending reads immediately when the
  // original pair changes. Avoid retaining a second snapshot just to compare it.
  pairChanged=()=>{
    if (loaded) { clear(); loaded=false; }
  };
  $("drift-demo").onclick=()=>showSample("drift");
  $("collision-demo").onclick=()=>showSample("collision");
  $("open-three").onclick=()=>openEditor(!expanded);
  $("clear-three").onclick=()=>{clear();input("a").focus();};
  $("rehearse").onclick=check;
  for(const group of ["all","wrong","blocked"]) $(group+"-three").onclick=()=>choose(group);
  $("step-prev").onclick=()=>{if(pageIndex>0){pageIndex--;drawRow();}};
  $("step-next").onclick=()=>{if(pageIndex+1<visible.length){pageIndex++;drawRow();}};
  for(const [id,choice] of [["whole","document"],["fields","fields"]]) {
    $("check-"+id).onclick=()=>{scope=choice;saveError=null;warn(null);exportsPanel();};
  }
  details.ontoggle=paintPreview;
  $("save-summary").onclick=()=>downloadThree("summary");
  $("save-replay").onclick=()=>downloadThree("patch");
  $("save-reverse").onclick=()=>downloadThree("undo");
  $("save-copy").onclick=()=>downloadThree("copy");
  const preset=location.hash.match(/^#(drift|collision)(?:-(en|zh))?$/);
  if (preset) show(preset[1]);
  else translate();
  return {close,translate};
})();
