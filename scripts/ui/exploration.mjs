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
const coord=(x,y)=>`left:${Math.round(x)}px;top:${Math.round(y)}px`;


export function exploration(app,popup,time){
  const s=app.studio,b=app.backend;
  const root=document.createElement("div");
  root.className="al-overlay ax-map";
  document.body.append(root);
  let frame=0,dirty=true,items=[],targets=[],lastScale,source,hidden,layout;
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
    save(a,"seen",seen);save(a,"feed",feed);refresh();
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
    const a=b.atlas,types=s.layerTypes,toggles=s.hidden(),view=s.view();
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
      if(layer&&!isShown(layer,toggles))continue;
      if(area&&(!crests||(layer==="terrain"&&!pending.has(id))))continue;
      if(line&&!(sys.typeId==="river"?view.rivers:view.lines))continue;
      if(kind==="object"&&!(isResourceType(sys.typeId)?view.resources:view.marks))continue;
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
    items=out.sort((a,b)=>b.size-a.size);dirty=false;source=a;hidden=[...toggles].join();
  }
  function place(){
    frame=0;
    if(!canvas?.ready||app.hidden||!b.atlas||s.tool!=="select"||!app.project){
      dirty=true;root.replaceChildren();return;
    }
    const scale=canvas.stage.scale.x;
    const px=scale*s.grid.radius*2;
    const detail=Math.min(b.mapDetail(),px<13?0:px<21?1:px<36?2:px<54?3:px<78?4:5);
    if(dirty||source!==b.atlas||hidden!==[...s.hidden()].join()||lastScale!==detail)index();
    lastScale=detail;
    const projected=[],used=new Set(),occupied=new Set();
    const current=s.markSlots().slots;
    if(current!==layout){layout=current;slots=new Map(current.map(sl=>[sl.id,sl]))}
    const far=detail<=2;
    let html=`<div class="ax-tools">${button("search","Поиск")}${button("feed","Летопись · "+rounds(b.atlas))}</div>`;
    targets=[];
    function hit(item,x,y,body,style,cmd) {
      const i=targets.push(item)-1;
      html+=`<button type="button" data-ax="${cmd}" data-i="${i}" data-id="${esc(item.id)}" style="${coord(x,y)}" class="ax-node ${style}" title="${esc(item.st.name)}">${body}</button>`;
    }
    // Sample the affine canvas transform once rather than measuring the DOM per object.
    const origin=app.project({x:0,y:0}),u=app.project({x:1,y:0}),v=app.project({x:0,y:1});
    const project=p=>({
      x:origin.x+(u.x-origin.x)*p.x+(v.x-origin.x)*p.y,
      y:origin.y+(u.y-origin.y)*p.x+(v.y-origin.y)*p.y
    });
    for(const item of items) {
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
          hit(loc,x,y,zoneSeal(type,st.system.style?.color||type?.color,layer),"ax-crest","open");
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
    if(html!==root._html||!root.childElementCount){
      if(root.querySelector(".ax-crest:hover"))app._previewSeal(null);
      root.innerHTML=html;root._html=html;
    }
  }
  function refresh(data=true){dirty||=data;if(!frame)frame=requestAnimationFrame(place)}
  root.onpointerover=e=>{const el=e.target.closest(".ax-crest");if(el)app._previewSeal(el)};
  root.onpointerout=e=>{if(e.target.closest(".ax-crest"))app._previewSeal(null)};
  root.onclick=e=>{
    const el=e.target.closest("button");if(!el)return;
    if(el.dataset.life)return browse(el.dataset.life);
    const x=targets[+el.dataset.i];if(!x)return;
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
  s.subscribe(what=>{if(what==="data"||what==="ui")refresh(what==="data"||source!==b.atlas)});
  window.addEventListener("resize",()=>refresh(false));refresh();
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
  return {addStatus,refresh,markRead,star,favorites,quick,editClaim,pins,toggle,settings,browse,
    hud:sum=>sum.cells>1?`<div class="ax-confirm">${sum.cells} гекс. <button data-action="quickCreate">Создать…</button><button data-action="cancelSelection">Отмена</button></div>`:""};
}
