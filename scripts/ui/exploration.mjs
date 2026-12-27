import { esc } from "./dom.mjs";
import { zoneSeal } from "./zone-seals.mjs";
import { activityCell, zoneCells, layerIdOf, markLayerOf, markOps, attachOps, lineOp } from "../data/world.mjs";
import { isResourceType, isShown } from "../data/view.mjs";
import { events, rounds } from "../data/chronicle.mjs";
import { latestByObject, indicator, counters } from "../data/discovery.mjs";
import { reviseClaim } from "../review/claims.mjs";

const names={area:"Зоны",object:"Метки",line:"Линии"};
const symbol={new:"♦",changed:"!",pending:'<i class="ax-shards"></i>'};
const key=(a,k)=>["artarius",game.world?.id,game.user.id,a.id,k].join(".");
function read(a,k,fallback) {
  try {return JSON.parse(localStorage.getItem(key(a,k)))??fallback} catch {return fallback}
}
function save(a,k,value){
  try{localStorage.setItem(key(a,k),JSON.stringify(value))}
  catch{ui.notifications.warn("Не удалось сохранить личную настройку")}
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
  let frame=0,dirty=true,items=[],visible=[],source,hidden,layout,indexedStates;
  const nodes=new Map(), targets=new WeakMap();
  const tools=document.createElement("div");
  tools.className="ax-tools";
  tools.innerHTML=button("search","Поиск")+button("feed","Летопись");
  let generation=0;
  let slots=new Map();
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
    const v=latestByObject(rows).get(id)??"-";
    const last=rows.find(x=>x.id===id)?.key??"-";
    const feed=read(a,"feed",{});
    if(seen[id]===v&&feed[id]===last)return;
    seen[id]=v;feed[id]=last;
    save(a,"seen",seen);save(a,"feed",feed);
    // Reading does not change geometry, layers or the pending queue.
    for (const item of items) if(item.id===id && item.flag!=="pending")item.flag="";
    refresh(false);
    for(const el of document.querySelectorAll(`.ax-read-state[data-object="${CSS.escape(id)}"]`))el.remove();
  }
  // A single snapshot for the whole inspector. Opening a hex never writes to it.
  function readBadges(){
    const a=b.atlas;
    if(!a||!option("alerts"))return ()=>"";
    const latest=latestByObject(events(a)),seen=read(a,"seen",{});
    return id=>{
      if(!s.states.has(id))return "";
      const flag=indicator(id,latest,seen);
      if(!flag)return "";
      const label=flag==="new"?"Не просмотрено":"Есть изменения";
      return `<span class="ax-read-state ax-${flag}" data-object="${esc(id)}" role="img" aria-label="${label}" title="${label}">${symbol[flag]}</span>`;
    };
  }
  function pins(st,cell) {
    const a=b.atlas,id=st.id;
    if(!b.isGM||!activityCell(st,cell,s.grid))return;
    const area=st.system.kind==="area";
    const old=a.getFlag("artarius","crest."+id)??[];
    popup(app,"Точка на гексе "+cell.join(":"),button("move","Переместить сюда","al-main")+
      (area?button("extra","Добавить герб"):"")+button("reset","Вернуть автоматическое положение"),async(cmd,d)=>{
      if(!b.isGM||a!==b.atlas||!activityCell(s.states.get(id),cell,s.grid))throw Error("Гекс изменился");
      const next=cmd==="extra"&&area?[...(old.length?old:[s.grid.cellAt(s.pointOf(st))]),cell]:cmd==="reset"?[]:[cell];
      await a.setFlag("artarius","crest."+id,[...new Map(next.map(c=>[c.join(),c])).values()]);
      d.close();refresh();
    });
  }
  function index(){
    const a=b.atlas,types=s.layerTypes;
    const seen=read(a,"seen",{}),latest=latestByObject(events(a)),alerts=option("alerts"),crests=option("crests");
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
    for(const st of states.values()) {
      const {id,system:sys}=st,kind=sys.kind,type=defs.get(sys.typeId);
      const area=kind==="area",line=kind==="line";
      const layer=area?layerIdOf(st,types):markLayerOf(st,types);
      if(area&&(!crests||(layer==="terrain"&&!pending.has(id))))continue;
      const flag=alerts?(pending.has(id)?"pending":indicator(id,latest,seen)):"";
      if(!flag&&!area&&!line)continue;
      const fixed=(anchors[id]??[]).filter(c=>activityCell(st,c,s.grid));
      const size=area?zoneCells(st).length:0;
      const taskPoint=locations.get(id);
      const positions=fixed.length?fixed.map(c=>s.grid.center(c)):[s.pointOf(st)];
      if(taskPoint&&flag){
        const p=s.grid.center(taskPoint);
        out.push({id,pos:p,flag,layer,area:false,line:false,size,required:0,st,claim:pending.get(id),standalone:true});
      }
      const required=size>=60?0:size>=14?2:size>=4?3:4;
      for(const pos of positions) {
        if(!pos)continue;
        out.push({id,pos,flag:taskPoint?"":flag,layer,area:area&&layer!=="terrain",line,type,size,required,st,claim:pending.get(id)});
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
    if(!canvas?.ready||app.hidden||!b.atlas||!s.tool||!app.project){
      dirty=true;root.replaceChildren();nodes.clear();return;
    }
    const scale=canvas.stage.scale.x;
    const px=scale*s.grid.radius*2;
    const detail=Math.min(b.mapDetail(),px<13?0:px<21?1:px<36?2:px<54?3:px<78?4:5);
    if(dirty||source!==b.atlas)index();
    const toggles=s.hidden();
    if(hidden!==[...toggles].join())filterLayers(toggles);
    const projected=[],used=new Set(),occupied=new Set();
    const current=s.markSlots().slots;
    if(current!==layout){layout=current;slots=new Map(current.map(sl=>[sl.id,sl]))}
    const far=detail<=2;
    if(!tools.parentNode)root.append(tools);
    const title="Летопись · "+rounds(b.atlas);
    if(tools.lastChild.textContent!==title)tools.lastChild.textContent=title;
    generation++;
    function hit(item,x,y,body,style,cmd) {
      const key=`${item.id}:${item.pos.x}:${item.pos.y}:${style}:${cmd}`;
      let entry=nodes.get(key);
      if(!entry){
        const el=document.createElement("button");
        el.type="button";el.className="ax-node "+style;
        el.dataset.ax=cmd;el.dataset.id=item.id;
        entry={el}; nodes.set(key,entry);root.append(el);
      }
      const {el}=entry;
      entry.frame=generation;
      targets.set(el,item);
      if(entry.body!==body){el.innerHTML=body;entry.body=body}
      if(entry.name!==item.st.name){el.title=item.st.name??"";entry.name=item.st.name}
      const left=Math.round(x),top=Math.round(y);
      if(entry.left!==left){el.style.left=left+"px";entry.left=left}
      if(entry.top!==top){el.style.top=top+"px";entry.top=top}
    }
    // Sample the affine canvas transform once rather than measuring the DOM per object.
    const origin=app.project({x:0,y:0}),u=app.project({x:1,y:0}),v=app.project({x:0,y:1});
    const project=p=>({
      x:origin.x+(u.x-origin.x)*p.x+(v.x-origin.x)*p.y,
      y:origin.y+(u.y-origin.y)*p.x+(v.y-origin.y)*p.y
    });
    for(const item of visible) {
      const slot=slots.get(item.id);
      const {x,y}=project(slot??item.pos);
      if(!Number.isFinite(x+y)||x<0||y<0||x>innerWidth||y>innerHeight)continue;
      const {area,line,flag,type,st,layer,id}=item;
      const loc={...item,x,y};
      if(flag&&far)projected.push(loc);
      if(area&&detail>=item.required) {
        const bin=Math.round(x/26)+":"+Math.round(y/26);
        if(!used.has(bin)){
          used.add(bin);
          item.seal??=zoneSeal(type,st.system.style?.color||type?.color,layer);
          hit(loc,x,y,item.seal,"ax-crest","open");
        }
      } else if(line&&detail>=3)hit(loc,x,y,"","ax-knot","open");
      if(flag&&!far){
        const off=slot?Math.min(32,slot.d*scale*.42):area?13:8;
        let dx=x+off,dy=y-off;
        for(const [a,b] of [[0,0],[0,20],[-20,0],[20,0],[0,-20],[-20,20],[20,20]]){
          const key=Math.round((x+off+a)/20)+":"+Math.round((y-off+b)/20);
          if(!occupied.has(key)){occupied.add(key);dx+=a;dy+=b;break}
        }
        const count=item.claim?.size>1?item.claim.size:"";
        hit(loc,dx,dy,symbol[flag]+count,"ax-"+flag+(count?" ax-count":""),flag==="pending"?"queue":"open");
      }
    }
    if(far)for(const group of counters(projected,Math.max(1,148/scale))){
      const flags=Object.keys(symbol).filter(f=>group[f].length);
      flags.forEach((f,i)=>{
        const list=group[f],x=group.x+(i-(flags.length-1)/2)*42;
        const first=f==="pending"?{...list[0],claim:new Set(list.flatMap(p=>[...p.claim]))}:list[0];
        hit(first,Math.max(20,Math.min(innerWidth-20,x)),Math.max(14,group.y-18),symbol[f]+(first.claim?.size||list.length),"ax-count ax-"+f,f==="pending"?"queue":"zoom");
      });
    }
    for(const [key,entry] of nodes)if(entry.frame!==generation){
      if(entry.el.matches(".ax-crest:hover"))app._previewSeal(null);
      entry.el.remove();nodes.delete(key);
    }
  }
  function refresh(data=true){dirty||=data;if(!frame)frame=requestAnimationFrame(place)}
  root.onpointerover=e=>{const el=e.target.closest(".ax-crest");if(el)app._previewSeal(el)};
  root.onpointerout=e=>{if(e.target.closest(".ax-crest"))app._previewSeal(null)};
  root.onclick=e=>{
    const el=e.target.closest("button");if(!el)return;
    if(el.dataset.life)return browse(el.dataset.life);
    const x=targets.get(el);if(!x)return;
    if(el.dataset.ax==="queue") {
      s.openQueue();
      requestAnimationFrame(()=>{
        const rows=[...document.querySelectorAll("[data-claim-row]")];
        for(const row of rows)row.classList.toggle("ax-related",x.claim.has(row.dataset.claimRow));
        rows.find(row=>row.classList.contains("ax-related"))?.scrollIntoView({block:"center"});
      });
    } else if(el.dataset.ax==="zoom")canvas.animatePan({...x.pos,scale:Math.max(canvas.stage.scale.x*1.8,30/b.grid.radius),duration:300});
    else if(s.states.has(x.id))app.objectPage(x.id,s.grid.cellAt(x.pos));
  };
  const unsubscribe=s.subscribe(what=>{
    if(what==="data")refresh(indexedStates!==s.states);
    else if(what==="ui" && (!!s.tool!==!!root.childElementCount || source!==b.atlas))refresh(false);
  });
  const resize=()=>refresh(false);
  window.addEventListener("resize",resize);refresh();
  function destroy(){
    unsubscribe?.();sidebar.stop();cancelAnimationFrame(frame);
    window.removeEventListener("resize",resize);root.remove();
  }
  s.onInspectMark=(id,cell)=>app.objectPage(id,cell);
  function toggle(k){save(b.atlas,k,!option(k));refresh();s.changed("ui")}
  function settings(){
    if(!b.atlas)return "";
    return ["crests","alerts"].map(k=>`<button type="button" class="art-btn" data-action="exploreToggle" data-key="${k}" aria-pressed="${option(k)}">${option(k)?"✓":"○"} ${k==="alerts"?"Уведомления":"Гербы зон"}</button>`).join("");
  }
  function browse(mode) {
    const feed=mode==="feed",a=b.atlas,fav=favorites(),seen=read(a,"feed",{});
    const rows=feed?events(a):[...s.states.values()];
    const deleted=new Map(rows.filter(r=>r.deleted).map(r=>[r.id,r.name]));
    const d=popup(app,feed?"Летопись раунда":"Поиск по карте",`<input type="search" placeholder="Название" aria-label="Название">
      <div class="al-row"><label><input type="checkbox" name="star"> Избранное</label>
      ${feed?'<label><input type="checkbox" name="fresh" checked> Скрыть просмотренное</label>'+button("time","Раунды"):""}</div><div class="ax-results"></div>`,async(cmd,doc)=>{
      if(cmd==="time"){doc.close();return time(app)}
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
    let limit=60;
    const render=()=>{
      const q=d.querySelector("input").value.trim().toLowerCase();
      const only=d.querySelector("[name=star]").checked,unread=d.querySelector("[name=fresh]")?.checked;
      const past=new Set(),sections=new Map();
      for(const [n,r] of rows.entries()){
        const st=s.states.get(r.id);
        if(feed&&seen[r.id]===r.key)past.add(r.id);
        if((!st&&!deleted.has(r.id))||(only&&!fav.has(r.id))||(unread&&past.has(r.id)))continue;
        const name=st?.name??r.name??deleted.get(r.id)??"";
        if(!name.toLowerCase().includes(q))continue;
        const group=feed?(fav.has(r.id)?"★ Избранное":"События"):names[st.system.kind];
        if(!sections.has(group))sections.set(group,[]);
        sections.get(group).push(n);
      }
      let html="",total=0;
      for(const title of ["★ Избранное","События",...Object.values(names)]){
        const list=sections.get(title);if(!list?.length)continue;
        if(total<limit)html+=`<h3>${title} · ${list.length}</h3>`;
        for(const n of list){
          if(total++>=limit)continue;
          const row=rows[n],st=s.states.get(row.id);
          const by=b.actors().find(o=>row.actor&&row.actor===o.id)?.name??game.users.get(row.by)?.name??"";
          const who=feed?`<small>Раунд ${row.round} · ${esc(by)} · ${esc(new Date(row.date).toLocaleString("ru"))}</small><p>${esc(row.what)}</p>`:"";
          html+=`<section>${who}<div class="al-row">${st?button("open:"+n,st.name||"Без названия")+button("map:"+n,"На карте"):esc(row.name??deleted.get(row.id))}</div></section>`;
        }
      }
      d.querySelector(".ax-results").innerHTML=(html||"Нет записей")+(total>limit?button("more","Показать ещё"):"");
    };
    d.oninput=render;render();d.querySelector("input").focus();
  }
  function quick(initial="object") {
    const cells=s.inspectCells().map(c=>[...c]);
    if(!cells.length)return;
    const d=popup(app,"Выбрано гексов: "+cells.length,`<div class="al-row">${["object","area","line"].map((k,i)=>button(k,["Новая метка","Новая зона","Новая линия"][i])).join("")}</div>
      <label>Тип<select name="type"></select></label><input name="name" maxlength="160" placeholder="Название" aria-label="Название">
      <div class="al-row">${button("new","Создать тип")}${button("create","Создать","al-main")}</div>`,async(cmd,dialog)=>{
      if(Object.hasOwn(names,cmd)){set(cmd);return}
      if(cmd==="new"){
        dialog.close();s.setTool(({object:"mark",line:"line",area:"zone"})[kind],{toggle:false});s.openTypeForm(kind);return;
      }
      const type=s.typeById(select.value);
      if(!type||type.kind!==kind)throw Error("Выберите тип");
      const name=dialog.querySelector("[name=name]").value.trim()||type.name;
      const cfg={typeId:type.id,name,types:s.types,newId:()=>b.newId()};
      let ops=[];
      if(kind==="object")ops=markOps({...cfg,cells,center:s.grid.center});
      if(kind==="area")ops=attachOps({states:s.states,types:s.types,layers:s.layers,cells,newZone:{
        id:b.newId(),typeId:type.id,name,color:type.layerId==="terrain"?"":s._newZoneColor(type,s.states)}});
      if(kind==="line"){
        if(cells.length<2){
          if(s.line.points.length)throw Error("Завершите начатую линию.");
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
      d.querySelector('[data-life="create"]').textContent=k==="line"&&cells.length===1?"Продолжить на карте":"Создать";
    }
    set(initial);d.querySelector("[name=name]").focus();
  }
  function editClaim(id) {
    const c=b.myClaims().find(c=>c.id===id);
    if(!c)return;
    popup(app,"Моя заявка",`<input value="${esc(c.title)}" aria-label="Название"><textarea maxlength="1800">${esc(c.note)}</textarea>${button("save",c.status==="rejected"?"Подать заново":"Сохранить","al-main")}`,async(_,d)=>{
      await reviseClaim(c,d.querySelector("input").value,d.querySelector("textarea").value);d.close();s.changed("ui");
    });
  }
  function addStatus(id){
    const choices=s.aspects();
    popup(app,"Статусы и аспекты",`<select aria-label="Готовая запись">${choices.map((o,i)=>`<option value="${i}">${o.system.kind==="aspect"?"Аспект":"Статус"} · ${esc(o.name)}</option>`).join("")}</select>
      ${button("attach","Добавить","al-main")}<input maxlength="80" placeholder="Название новой записи"><div class="al-row">${button("status","+ Статус")}${button("aspect","+ Аспект")}</div>`,async(cmd,d)=>{
      if(!s.states.has(id))return d.close();
      if(cmd==="attach"){
        const choice=choices[d.querySelector("select").selectedIndex];
        if(!choice)throw Error("Выберите запись");
        await s.attachAspect(id,choice.id);
      }else{
        const q=d.querySelector("input").value.trim();
        if(!q)throw Error("Введите название");
        s.aspectPick={featureId:id,aspectN:null,q};
        try{await s.createFromPick(cmd);await s.flush()}finally{s.aspectPick=null}
      }
      d.close();app.readPage?.refreshArticle();
    });
  }
  return {addStatus,refresh,markRead,readBadges,fitSidebar:sidebar.schedule,destroy,star,favorites,quick,editClaim,pins,toggle,settings,browse,
    hud:sum=>sum.cells>1?`<div class="ax-confirm">${sum.cells} гекс. <button data-action="quickCreate">Создать…</button><button data-action="cancelSelection">Отмена</button></div>`:""};
}
