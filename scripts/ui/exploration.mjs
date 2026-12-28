import { movable } from "./panel-position.mjs";
import { timeline } from "./timeline.mjs";
import { esc } from "./dom.mjs";
import { MARK_SHAPES,shapeSwatch } from "../data/mark-shape.mjs";
import { zoneGlyph } from "./zone-seals.mjs";
import { activityCell, zoneCells, layerIdOf, lineLayerOf, markLayerOf, markCell, markOps, attachOps, lineOp } from "../data/world.mjs";
import { isResourceType, isShown } from "../data/view.mjs";
import { events } from "../data/chronicle.mjs";
import { latestByObject, indicator, rowMark, crestSpot } from "../data/discovery.mjs";
import { reviseClaim } from "../review/claims.mjs";
import { L, dateTime } from "../i18n.mjs";

const names={area:"ART.Settings.sec.area",object:"ART.Settings.sec.object",line:"ART.Settings.sec.line"};
const symbol={new:"♦",changed:"!"};
const key=(a,k)=>["artarius",game.world?.id,game.user.id,a.id,k].join(".");
function read(a,k,fallback) {
  try {return JSON.parse(localStorage.getItem(key(a,k)))??fallback} catch {return fallback}
}
function save(a,k,value){
  try{localStorage.setItem(key(a,k),JSON.stringify(value))}
  catch{ui.notifications.warn(L("ART.Life.saveFail"))}
}
const button=(id,label,c="")=>`<button type="button" class="${c}" data-life="${esc(id)}">${esc(label)}</button>`;

// Keep fixed, screen-space map buttons out of Foundry's dock, including during
// slide animations. Clipping also excludes the covered portion from hit testing.
function fitSidebar(root) {
  let frame=0, dock, tabs, content, chat, shift=0;
  const schedule=()=>{ if(!frame) frame=requestAnimationFrame(measure); };
  const size=new ResizeObserver(schedule);
  const changes=new MutationObserver(schedule);
  function measure(){
    frame=0;
    const side=document.getElementById("sidebar");
    const rail=document.getElementById("sidebar-tabs");
    const panel=document.getElementById("sidebar-content");
    const log=side?.querySelector("#chat");
    if(side!==dock||tabs!==rail||panel!==content||chat!==log){
      size.disconnect();changes.disconnect();
      if(tabs!==rail){tabs?.style.removeProperty("--ax-rail-shift");shift=0}
      dock=side;tabs=rail;content=panel;chat=log;
      for(const node of new Set([dock,tabs,content,chat,dock?.parentElement])){
        if(!node)continue;
        size.observe(node);
        changes.observe(node,{childList:true,attributes:true,attributeFilter:["class","hidden","style"]});
      }
    }
    const rect=node=>{
      if(!node||getComputedStyle(node).visibility==="hidden")return;
      const box=node.getBoundingClientRect();
      if(box.width&&box.height&&box.right>0&&box.left<innerWidth&&box.bottom>0&&box.top<innerHeight)return box;
    };
    const chatBox=rect(chat),panelBox=rect(content)??chatBox??(!tabs?rect(dock):null);
    const edge=Math.floor(Math.min(panelBox?.left??innerWidth,chatBox?.left??innerWidth));
    const railBox=rect(tabs);
    // Account for Carolingian's vertical rail extending into the chat, without
    // changing the stored sidebar width or the horizontal layout.
    const vertical=railBox && railBox.height>railBox.width &&
      document.body.matches(".crlngn-ui:not(.crlngn-horiz-sidebar-tabs)");
    const overlap=vertical && panelBox && edge>railBox.width ?
      Math.max(0,Math.ceil(railBox.right+shift-edge+2)):0;
    if(shift!==overlap){
      tabs?.style.setProperty("--ax-rail-shift",overlap?`-${overlap}px`:"");
    }
    // The short tab rail should not block the rest of the map when collapsed.
    let cut=panelBox?`inset(0 ${innerWidth-edge}px 0 0)`:"";
    if(railBox && railBox.left+shift-overlap<edge){
      const x=Math.floor(railBox.left+shift-overlap),y=Math.max(0,Math.floor(railBox.top)),z=Math.ceil(railBox.bottom);
      cut=`polygon(0 0,${edge}px 0,${edge}px ${y}px,${x}px ${y}px,${x}px ${z}px,${edge}px ${z}px,${edge}px 100%,0 100%)`;
    }
    const free=Math.floor(railBox?Math.min(edge,railBox.left+shift-overlap):edge)+"px";
    if(root.style.getPropertyValue("--ax-free")!==free)root.style.setProperty("--ax-free",free);
    shift=overlap;
    if(root.style.clipPath!==cut)root.style.clipPath=cut;
    if([dock,tabs,content].some(el=>el?.getAnimations?.().some(a=>a.playState==="running"&&a.effect?.getTiming().iterations!==Infinity)))schedule();
  }
  window.addEventListener("resize",schedule);
  measure();
  return {schedule,stop(){
    window.removeEventListener("resize",schedule);
    tabs?.style.removeProperty("--ax-rail-shift");
    size.disconnect();changes.disconnect();cancelAnimationFrame(frame);
  }};
}


export function exploration(app,popup,time){
  const s=app.studio,b=app.backend;
  const root=document.createElement("div");
  root.className="al-overlay ax-map";
  document.body.append(root);
  const sidebar=fitSidebar(root);
  let frame=0,dirty=true,items=[],visible=[],source,hidden,indexedStates;
  const signals=()=>globalThis.canvas?.artarius?.renderer?.signals;
  const tools=document.createElement("div");
  tools.className="ax-tools";
  tools.innerHTML=button("search",L("ART.Life.search"))+button("feed",L("ART.Life.feed"));
  const grip=document.createElement("span");
  grip.className="art-move-grip";grip.title="Переместить панель";grip.textContent="⠿";tools.prepend(grip);
  const dockPosition=movable(tools,"shortcuts",".art-move-grip");
  const paintTime=timeline(app,tools,popup,time,root);
  const option=k=>read(b.atlas,k,true);
  const favorites=()=>new Set(read(b.atlas,"favorites",[]));
  function star(id){
    const fav=favorites();
    if(fav.has(id))fav.delete(id);else fav.add(id);
    save(b.atlas,"favorites",[...fav]);
  }
  function markRead(id){
    const a=b.atlas;
    if(!a||!s.states.has(id))return;
    const rows=events(a),seen=read(a,"seen",{});
    const v=latestByObject(rows,b.userId).get(id)?.mark??"-";
    const row=rows.find(x=>x.id===id),last=row?rowMark(row):"-";
    const feed=read(a,"feed",{});
    if(seen[id]===v&&feed[id]===last)return;
    seen[id]=v;feed[id]=last;
    save(a,"seen",seen);save(a,"feed",feed);
    // Reading does not change geometry, layers or the pending queue.
    for (const item of items) if(item.id===id && item.flag!=="pending")item.flag="";
    refresh(false);
    for(const el of document.querySelectorAll(`.ax-read-state[data-object="${CSS.escape(id)}"]`))el.remove();
  }
  // Everything that existed before the reader first saw this map is not news.
  function since(a){
    let at=read(a,"since",0);
    if(!at)save(a,"since",at=Date.now());
    return at;
  }
  // Badge of one object for the reader. Own objects and own changes are never news.
  function flagger(a){
    const latest=latestByObject(events(a),b.userId),seen=read(a,"seen",{}),from=since(a);
    return (id,st)=>indicator(id,latest,seen,{since:from,created:st?.system.author===b.userId?0:st?.system.created??0});
  }
  function markAllRead(){
    const a=b.atlas,feed={};
    if(!a)return;
    for(const row of events(a))feed[row.id]??=rowMark(row);
    save(a,"seen",{});save(a,"feed",feed);save(a,"since",Date.now());
    refresh();s.changed("ui");
  }
  // A single snapshot for the whole inspector. Opening a hex never writes to it.
  function readBadges(){
    const a=b.atlas;
    if(!a||!option("alerts"))return ()=>"";
    const flagOf=flagger(a);
    return id=>{
      if(!s.states.has(id))return "";
      const flag=flagOf(id,s.states.get(id));
      if(!flag)return "";
      const label=L(flag==="new"?"ART.Life.unseen":"ART.Life.changed");
      return `<span class="ax-read-state ax-${flag}" data-object="${esc(id)}" role="img" aria-label="${label}" title="${label}">${symbol[flag]}</span>`;
    };
  }
  const shapes=MARK_SHAPES.filter(shape=>shape!=="none");
  const shapeOf=(a,id)=>a.getFlag("artarius","crestShape."+id)??"hexagon";
  async function dropCrest(item,cell){
    if(b.plans?.active)return false;
    const a=b.atlas,{id}=item,st=s.states.get(id);
    if(!b.isGM||a!==source||!item.area||!items.includes(item)||!activityCell(st,cell,s.grid))return false;
    const old=a.getFlag("artarius","crest."+id)??[];
    const n=old.findIndex(c=>c.join()===s.grid.cellAt(item.pos).join());
    if(n<0 && old.some(c=>activityCell(st,c,s.grid)))return false;
    if(old.some(c=>c.join()===cell.join()))return false;
    const next=n<0?[cell]:old.map((c,i)=>i===n?cell:c);
    await a.setFlag("artarius","crest."+id,next);
    refresh();
    return true;
  }
  function pins(st,cell) {
    if(b.plans?.active)return;
    const a=b.atlas,id=st.id;
    if(!b.isGM||!activityCell(st,cell,s.grid))return;
    const area=st.system.kind==="area";
    const old=a.getFlag("artarius","crest."+id)??[];
    const shapeMenu=area?'<div class="al-row">'+esc(L("ART.Life.crestShape"))+' '+shapes.map(shape=>
      '<button type="button" class="art-pattern-pick" data-life="shape-'+shape+'" aria-pressed="'+(shape===shapeOf(a,id))+'" title="'+esc(app.t("ART.Shape."+shape))+'">'+shapeSwatch(shape)+'</button>').join("")+'</div>':"";
    popup(app,L("ART.Life.pointAt",{hex:cell.join(":")}),shapeMenu+button("move",L("ART.Life.moveHere"),"al-main")+
      (area?button("extra",L("ART.Life.addCrest")):"")+button("reset",L("ART.Life.autoPoint")),async(cmd,d)=>{
      if(!b.isGM||a!==b.atlas||!activityCell(s.states.get(id),cell,s.grid))throw Error(L("ART.Life.hexChanged"));
      if(cmd.startsWith("shape-")&&area&&shapes.includes(cmd.slice(6))){
        await a.setFlag("artarius","crestShape."+id,cmd.slice(6));d.close();refresh();return;
      }
      const next=cmd==="extra"&&area?[...(old.length?old:[s.grid.cellAt(items.find(x=>x.id===id&&x.area)?.pos??s.pointOf(st))]),cell]:cmd==="reset"?[]:[cell];
      await a.setFlag("artarius","crest."+id,[...new Map(next.map(c=>[c.join(),c])).values()]);
      d.close();refresh();
    });
  }
  function index(){
    const a=b.atlas,types=s.layerTypes;
    const alerts=option("alerts"),crests=option("crests"),flagOf=alerts?flagger(a):()=>"";
    const claims=b.claims().filter(e=>e.claim.sceneId===b.sceneId);
    const pending=new Map(),states=new Map(s.states),locations=new Map();
    function addPending(id,c){
      if(!pending.has(id))pending.set(id,new Set());
      pending.get(id).add(c.id);
      if(c.cell&&activityCell(states.get(id),c.cell,s.grid))locations.set(id,c.cell);
    }
    for(const entry of claims) {
      const c=entry.claim;
      if(c.objectId)addPending(c.objectId,c);
      for(const op of c.ops) {
        addPending(op.id,c);
        if(!states.has(op.id)&&op.action==="create"&&op.state)states.set(op.id,{...op.state,id:op.id});
      }
    }
    const defs=new Map(types.map(t=>[t.id,t]));
    const out=[];
    const anchors=a.getFlag("artarius","crest")??{};
    const pinned=st=>(anchors[st.id]??[]).filter(c=>activityCell(st,c,s.grid));
    // Automatic crests keep off marks and off each other. Small zones have fewer free hexes, so they choose first.
    const spots=new Map();
    if(crests){
      const busy=new Set(),free=[];
      for(const st of states.values()) {
        if(st.system.kind==="object")busy.add(markCell(st,p=>s.grid.cellAt(p)).join());
        else if(st.system.kind==="area"&&layerIdOf(st,types)!=="terrain"){
          const fixed=pinned(st);
          if(fixed.length)fixed.forEach(c=>busy.add(c.join()));
          else free.push([st,zoneCells(st)]);
        }
      }
      free.sort((x,y)=>x[1].length-y[1].length);
      for(const [st,cells] of free) {
        const spot=crestSpot(cells,cells[Math.floor(cells.length/2)],busy,c=>s.grid.center(c));
        if(!spot)continue;
        busy.add(spot.cell.join());
        const p=s.grid.center(spot.cell),r=s.grid.radius;
        // No free hex left: the crest moves to the corner and leaves the mark visible.
        spots.set(st.id,spot.free?p:{x:p.x-r*.45,y:p.y-r*.5});
      }
    }
    for(const st of states.values()) {
      const {id,system:sys}=st,kind=sys.kind,type=defs.get(sys.typeId);
      const area=kind==="area",line=kind==="line";
      const layer=area?layerIdOf(st,types):line?lineLayerOf(st,types):markLayerOf(st,types);
      if(area&&(!crests||(layer==="terrain"&&!pending.has(id))))continue;
      const flag=alerts&&pending.has(id)?"pending":flagOf(id,st);
      if(!flag&&!area&&!line)continue;
      const fixed=pinned(st);
      const size=area?zoneCells(st).length:0;
      const taskPoint=locations.get(id);
      const positions=fixed.length?fixed.map(c=>s.grid.center(c)):[spots.get(id)??s.pointOf(st)];
      if(taskPoint&&flag){
        const p=s.grid.center(taskPoint);
        out.push({id,pos:p,flag,layer,area:false,line:false,size,required:0,st,claim:pending.get(id),standalone:true});
      }
      const required=size>=60?0:size>=14?2:size>=4?3:4;
      for(const pos of positions) {
        if(!pos)continue;
        out.push({id,pos,shape:area?shapeOf(a,id):null,glyph:area?zoneGlyph(type,layer):null,flag:taskPoint?"":flag,layer,area:area&&layer!=="terrain",line,type,size,required,st,claim:pending.get(id)});
      }
    }
    items=out.sort((a,b)=>b.size-a.size);dirty=false;source=a;hidden=null;indexedStates=s.states;
  }
  function filterLayers(toggles){
    const view=s.view();
    visible=items.filter(({layer,st:{system:sys}})=>{
      if(layer&&!isShown(layer,toggles))return false;
      if(sys.kind==="line")return sys.typeId==="river"?view.rivers:view.lines;
      if(sys.kind==="object")return isResourceType(sys.typeId)?view.resources:view.marks;
      return true;
    });
    hidden=[...toggles].join();
  }
  function place(){
    frame=0;
    if(!canvas?.ready||app.hidden||!b.atlas||!s.tool){
      paintTime.hide?.();dirty=true;root.replaceChildren();signals()?.set([]);return;
    }
    if(dirty||source!==b.atlas)index();
    const toggles=s.hidden();
    if(hidden!==[...toggles].join())filterLayers(toggles);
    if(!tools.parentNode)root.append(tools);
    paintTime();
    signals()?.set(visible);
  }
  function refresh(data=true){dirty||=data;if(!frame)frame=requestAnimationFrame(place)}
  root.onclick=e=>{
    const cmd=e.target.closest("button")?.dataset.life;
    if(cmd)browse(cmd);
  };
  function hoverCrest(item){
    app._previewSeal(item?{dataset:{id:item.id},title:item.st.name}:null);
  }
  function activateSignal({item:x,kind}){
    if(source!==b.atlas||!s.tool||app.hidden)return;
    if(kind==="pending") {
      s.openQueue();
      requestAnimationFrame(()=>{
        const rows=[...document.querySelectorAll("[data-claim-row]")];
        for(const row of rows)row.classList.toggle("ax-related",x.claim.has(row.dataset.claimRow));
        rows.find(row=>row.classList.contains("ax-related"))?.scrollIntoView({block:"center"});
      });
    } else if(x.counter)canvas.animatePan({...x.pos,scale:Math.max(canvas.stage.scale.x*1.8,80/(b.grid.radius*Math.sqrt(3))),duration:300});
    else if(s.states.has(x.id))app.objectPage(x.id,s.grid.cellAt(x.pos));
  };
  const unsubscribe=s.subscribe(what=>{
    if(what==="data")refresh(indexedStates!==s.states);
    else if(what==="ui" && (!!s.tool!==!!root.childElementCount || source!==b.atlas))refresh(false);
  });
  const resize=()=>refresh(false);
  window.addEventListener("resize",resize);refresh();
  function destroy(){
    dockPosition.dispose();paintTime.destroy?.();unsubscribe?.();sidebar.stop();cancelAnimationFrame(frame);
    window.removeEventListener("resize",resize);root.remove();
  }
  s.onInspectMark=(id,cell)=>app.objectPage(id,cell);
  function toggle(k){save(b.atlas,k,!option(k));refresh();s.changed("ui")}
  function settings(){
    if(!b.atlas)return "";
    return ["crests","alerts"].map(k=>`<button type="button" class="art-btn" data-action="exploreToggle" data-key="${k}" aria-pressed="${option(k)}">${option(k)?"✓":"○"} ${esc(L("ART.Life."+k))}</button>`).join("");
  }
  function browse(mode) {
    const feed=mode==="feed",a=b.atlas,fav=favorites();
    let seen=read(a,"feed",{});
    const rows=feed?events(a):[...s.states.values()];
    const deleted=new Map(rows.filter(r=>r.deleted).map(r=>[r.id,r.name]));
    const d=popup(app,L(feed?"ART.Life.feedTitle":"ART.Life.searchTitle"),`<input type="search" placeholder="${esc(L("ART.Field.name"))}" aria-label="${esc(L("ART.Field.name"))}">
      <div class="al-row ax-filters"><label><input type="checkbox" name="star"> ${esc(L("ART.Life.favorites"))}</label>
      ${feed?`<label><input type="checkbox" name="fresh" checked> ${esc(L("ART.Life.hideSeen"))}</label>`+button("allread",L("ART.Life.allSeen"))+button("time",L("ART.Life.rounds")):""}</div><div class="ax-results"></div>`,async(cmd,doc)=>{
      if(cmd==="time"){doc.close();return time(app)}
      if(cmd==="allread"){markAllRead();seen=read(a,"feed",{});render();return}
      if(cmd==="more"){limit+=60;render();return}
      const [act,n]=cmd.split(":"),row=rows[n];
      if(!row)return;
      const st=s.states.get(row.id);doc.close();
      if(st&&act==="open")return app.objectPage(row.id,row.cell);
      if(st&&act==="map"){
        if(row.cell)s.goTo(row.cell.join(":"));
        else if(row.to)b.panTo(row.kind==="area"?s.grid.center(row.to):{x:row.to[0],y:row.to[1]});
        else s.panTo(row.id);
      }
    });
    movable(d,feed?"feed":"search");
    let limit=60;
    const render=()=>{
      const q=d.querySelector("input").value.trim().toLowerCase();
      const only=d.querySelector("[name=star]").checked,unread=d.querySelector("[name=fresh]")?.checked;
      const past=new Set(),sections=new Map();
      for(const [n,r] of rows.entries()){
        const st=s.states.get(r.id);
        if(feed&&seen[r.id]===rowMark(r))past.add(r.id);
        if((!st&&!deleted.has(r.id))||(only&&!fav.has(r.id))||(unread&&past.has(r.id)))continue;
        const name=st?.name??r.name??deleted.get(r.id)??"";
        if(!name.toLowerCase().includes(q))continue;
        const group=feed?(fav.has(r.id)?"star":"events"):st.system.kind;
        if(!sections.has(group))sections.set(group,[]);
        sections.get(group).push(n);
      }
      let html="",total=0;
      for(const group of ["star","events",...Object.keys(names)]){
        const list=sections.get(group);if(!list?.length)continue;
        const title=group==="star"?"★ "+L("ART.Life.favorites"):L(names[group]??"ART.Life.events");
        if(total<limit)html+=`<h3>${esc(title)} · ${list.length}</h3>`;
        for(const n of list){
          if(total++>=limit)continue;
          const row=rows[n],st=s.states.get(row.id);
          const by=b.actors().find(o=>row.actor&&row.actor===o.id)?.name??game.users.get(row.by)?.name??"";
          const who=feed?`<small>${esc([L("ART.Life.round",{n:row.round}),by,dateTime(row.date)].filter(Boolean).join(" · "))}</small><p>${esc(row.what)}</p>`:"";
          html+=`<section>${who}<div class="al-row">${st?button("open:"+n,st.name||L("ART.Card.unnamed"))+button("map:"+n,L("ART.Unified.onMap")):esc(row.name??deleted.get(row.id)??"")}</div></section>`;
        }
      }
      d.querySelector(".ax-results").innerHTML=(html||esc(L("ART.Life.noRows")))+(total>limit?button("more",L("ART.Life.more")):"");
    };
    d.oninput=render;render();d.querySelector("input").focus();
  }
  function quick(initial="object") {
    const cells=s.inspectCells().map(c=>[...c]);
    if(!cells.length)return;
    const d=popup(app,L("ART.Unified.selected")+": "+cells.length,`<div class="al-row">${["object","area","line"].map((k,i)=>button(k,L(["ART.Unified.newMark","ART.Zone.newZone","ART.Unified.newLine"][i]))).join("")}</div>
      <label>${esc(L("ART.Field.type"))}<select name="type"></select></label><input name="name" maxlength="160" placeholder="${esc(L("ART.Field.name"))}" aria-label="${esc(L("ART.Field.name"))}">
      <div class="al-row">${button("new",L("ART.Life.newType"))}${button("create",L("ART.Ruby.make"),"al-main")}</div>`,async(cmd,dialog)=>{
      if(Object.hasOwn(names,cmd)){set(cmd);return}
      if(cmd==="new"){
        dialog.close();s.setTool(({object:"mark",line:"line",area:"zone"})[kind],{toggle:false});s.openTypeForm(kind);return;
      }
      const type=s.typeById(select.value);
      if(!type||type.kind!==kind)throw Error(L("ART.Life.pickType"));
      const name=dialog.querySelector("[name=name]").value.trim()||type.name;
      const cfg={typeId:type.id,name,types:s.types,newId:()=>b.newId()};
      let ops=[];
      if(kind==="object")ops=markOps({...cfg,cells,center:s.grid.center});
      if(kind==="area")ops=attachOps({states:s.states,types:s.types,layers:s.layers,cells,newZone:{
        id:b.newId(),typeId:type.id,name,color:type.layerId==="terrain"?"":s._newZoneColor(type,s.states)}});
      if(kind==="line"){
        if(cells.length<2){
          if(s.line.points.length)throw Error(L("ART.Life.finishLine"));
          s.lineFromHere();Object.assign(s.line,{name,typeId:type.id});s.changed("ui");dialog.close();return;
        }
        const points=cells.map(c=>{const p=s.grid.center(c);return [p.x,p.y]});
        ops=[lineOp({...cfg,points})];
      }
      if(await s._commit(ops)){dialog.close();s.hudMenu=null;s.changed("ui")}
    });
    let kind;
    const select=d.querySelector("select");
    function set(k){
      kind=k;
      for(const el of d.querySelectorAll(".al-row:first-child button"))el.classList.toggle("al-main",el.dataset.life===k);
      select.replaceChildren(...s.typesOf(k).map(t=>new Option(t.name,t.id)));
      const preferred=({area:s.zone.typeId,object:s.mark.typeId,line:s.line.typeId})[k];
      if([...select.options].some(o=>o.value===preferred))select.value=preferred;
      d.querySelector('[data-life="create"]').textContent=L(k==="line"&&cells.length===1?"ART.Life.onMap":"ART.Ruby.make");
    }
    set(initial);d.querySelector("[name=name]").focus();
  }
  function editClaim(id) {
    const c=b.myClaims().find(c=>c.id===id);
    if(!c)return;
    popup(app,L("ART.Life.myClaim"),`<input value="${esc(c.title)}" aria-label="${esc(L("ART.Field.name"))}"><textarea maxlength="1800">${esc(c.note)}</textarea>${button("save",L(c.status==="rejected"?"ART.Life.resubmit":"ART.Save"),"al-main")}`,async(_,d)=>{
      await reviseClaim(c,d.querySelector("input").value,d.querySelector("textarea").value);d.close();s.changed("ui");
    });
  }
  function addStatus(id){
    const choices=s.aspects();
    popup(app,L("ART.Aspect.title"),`<select aria-label="${esc(L("ART.Life.readyEntry"))}">${choices.map((o,i)=>`<option value="${i}">${esc(L(o.system.kind==="aspect"?"ART.Aspect.kindAspect":"ART.Aspect.kindStatus"))} · ${esc(o.name)}</option>`).join("")}</select>
      ${button("attach",L("ART.Aspect.add"),"al-main")}<input maxlength="80" placeholder="${esc(L("ART.Life.newEntry"))}"><div class="al-row">${button("status",L("ART.Life.addStatus"))}${button("aspect",L("ART.Life.addAspect"))}</div>`,async(cmd,d)=>{
      if(!s.states.has(id))return d.close();
      if(cmd==="attach"){
        const choice=choices[d.querySelector("select").selectedIndex];
        if(!choice)throw Error(L("ART.Life.pickEntry"));
        await s.attachAspect(id,choice.id);
      }else{
        const q=d.querySelector("input").value.trim();
        if(!q)throw Error(L("ART.Life.needName"));
        s.aspectPick={featureId:id,aspectN:null,q};
        try{await s.createFromPick(cmd);await s.flush()}finally{s.aspectPick=null}
      }
      d.close();app.readPage?.refreshArticle();
    });
  }
  return {activateSignal,hoverCrest,dropCrest,addStatus,refresh,markRead,readBadges,fitSidebar:sidebar.schedule,destroy,star,favorites,quick,editClaim,pins,toggle,settings,browse,
    hud:sum=>sum.cells>1?`<div class="ax-confirm">${esc(L("ART.Life.hexes",{n:sum.cells}))} <button data-action="quickCreate">${esc(L("ART.Life.createHere"))}</button><button data-action="cancelSelection">${esc(L("ART.Cancel"))}</button></div>`:""};
}
