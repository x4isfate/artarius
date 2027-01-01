import { movable } from "./panel-position.mjs";
import { esc } from "./dom.mjs";
import { L, dateOnly, dateTime } from "../i18n.mjs";
import { showBlocking } from "./layering.mjs";
import { activityCell, cellKey, isCell } from "../data/world.mjs";
import { rounds, events, publicFeature, endRound, chapters, snapshot } from "../data/chronicle.mjs";
import { getAtlas, getTypes, pageToState, ownedActorIds, revOf } from "../data/store.mjs";
import { attachItem, hasItem } from "../data/aspects.mjs";
import { randomId } from "../review/ops.mjs";
import { intervene, applyClaims } from "../review/claims.mjs";
import { flushDirect } from "../review/chat.mjs";

import { exploration } from "./exploration.mjs";
// Old user signals remain intact for rollback. They are never presented as current activity.
const btn=(a,t,c="")=>`<button type="button" class="${c}" data-life="${esc(a)}">${esc(t)}</button>`;
const warn=err=>ui.notifications.warn(err?.message||String(err));
const data=(user,atlas,key)=>user?.getFlag("artarius",key+"."+atlas.id)??[];
const put=(atlas,key,value)=>game.user.setFlag("artarius",key+"."+atlas.id,value);
const local=(atlas,key)=>"artarius."+game.world?.id+"."+game.user.id+"."+atlas.id+"."+key;
const read=(a,k)=>{try{return JSON.parse(localStorage.getItem(local(a,k)))||[]}catch{return []}};
const store=(a,k,v)=>{try{localStorage.setItem(local(a,k),JSON.stringify(v))}catch{warn(L("ART.Life.saveFail"))}};
const current=(a,id,types)=>{const page=a?.pages?.get(id);return !!page&&page._source?.system&&publicFeature(pageToState(page),types??getTypes(a))};
const lookup=(s,id)=>s.states.get(id);
const sameCell=(a,b)=>isCell(a)&&isCell(b)&&cellKey(a)===cellKey(b);
const placeLabel=cell=>isCell(cell)?" · "+L("ART.Log.hex",{hex:cell.join(":")}):"";
const here=(a,id,cell,grid)=>activityCell(pageToState(a.pages.get(id)),cell,grid);
function popup(app,title,body,act,extra=""){
  const d=document.createElement("dialog"),user=game.user.id,atlas=app.backend.atlas;
  d.className="art-life "+extra;
  d.innerHTML=`<header><strong>${esc(title)}</strong>${btn("close","×")}</header><div class="al-body">${body}</div>`;
  document.body.append(d);
  d.onclose=()=>d.remove();
  d.onclick=async ev=>{
    const el=ev.target.closest("[data-life]");if(!el||el.disabled)return;
    const cmd=el.dataset.life;if(cmd==="close"||user!==game.user.id||atlas!==app.backend.atlas)return d.close();
    el.disabled=true;
    try{await act(cmd,d)}catch(err){warn(err)}finally{el.disabled=false}
  };
  showBlocking(d);return d;
}

export function activity(app,id,origin=null){
  const a=app.backend.atlas,s=app.studio,st=lookup(s,id);
  if(!st||!a)return;
  const listed=current(a,id),fav=read(a,"favorites");
  const spatial=["line","area"].includes(st.system.kind);
  const cell=listed?here(a,id,origin,s.grid):null;
  const things=listed?events(a).filter(x=>x.id===id):[];
  const stories=listed?[...game.users].flatMap(u=>data(u,a,"witnesses").filter(y=>y.id===id).map(y=>({...y,by:u.name}))):[];
  const actors=app.backend.actors();
  const body=`<div class="al-row">${btn("page",L("ART.Life.page"))}${btn("star",L(fav.includes(id)?"ART.Life.starOn":"ART.Life.starOff"))}</div>
    <div class="al-chips">${app.statusChips(st,{limit:12,nested:true})}</div>
    ${listed&&!game.user.isGM?btn("act",L("ART.Life.claimGM"),"al-main"):""}
    ${things.length?`<h3>${esc(L("ART.Life.history"))}</h3>${things.map(x=>{
      const actor=actors.find(p=>p.id===x.actor),loc=p=>x.kind==="area"?p:s.grid.cellAt({x:p[0],y:p[1]});
      return `<section><small>${esc(L("ART.Life.round",{n:x.round}))} · ${esc(dateOnly(x.date))} ${actor?btn("trace:"+actor.id,actor.name):""}</small><p>${esc(x.what)}</p>
        ${x.from?btn("from:"+x.key,L("ART.Life.from",{hex:loc(x.from).join(":")})):""} ${x.to?btn("to:"+x.key,L("ART.Life.to",{hex:loc(x.to).join(":")})):""}
        ${isCell(x.cell)?btn("event:"+x.key,L("ART.Life.hex",{hex:x.cell.join(":")})):""}
        ${stories.filter(y=>y.event===x.key).map(y=>`<blockquote>${esc(y.by)} · ${esc(y.text)} ${isCell(y.cell)?btn("storyCell:"+cellKey(y.cell),L("ART.Life.hex",{hex:y.cell.join(":")})):""}</blockquote>`).join("")}
        ${btn("story:"+x.key,L("ART.Life.leaveStory"))}</section>`}).join("")}`:""}`;
  popup(app,st.name+placeLabel(spatial?origin:null),body,async(cmd,d)=>{
    const [action,key]=cmd.split(":");
    if(action==="star"){store(a,"favorites",fav.includes(id)?fav.filter(v=>v!==id):[...fav,id]);d.close();return activity(app,id,origin)}
    if(action==="page"){d.close();return app.objectPage(id,cell)}
    if(!current(a,id))return d.close();
    if(action==="trace"){d.close();return trace(app,key)}
    if(action==="event"||action==="storyCell"){
      const target=action==="event"?things.find(x=>x.key===key)?.cell:key.split(",").map(Number);
      if(isCell(target)){d.close();s.goTo(target.join(":"))}
      return;
    }
    if(action==="from"||action==="to"){
      const x=things.find(x=>x.key===key),p=x[action];d.close();return app.backend.panTo(x.kind==="area"?s.grid.center(p):{x:p[0],y:p[1]});
    }
    if(!["act","story"].includes(action))return;
    const claim=action==="act",ids=ownedActorIds(game.user);
    const location=cell?{cell}:{};
    const fields=claim?`<label>${esc(L("ART.Field.owner"))}<select name="actor"><option value="">${esc(L("ART.Life.noDemiurge"))}</option>${actors.filter(x=>ids.includes(x.id)).map(x=>`<option value="${esc(x.id)}" ${x.id===game.user.character?.id||ids.length===1?"selected":""}>${esc(x.name)}</option>`).join("")}</select></label>`:`<small>${esc(L("ART.Life.storyHint"))}</small>`;
    d.close();
    popup(app,L(claim?"ART.Life.claimTitle":"ART.Life.storyTitle")+" · "+st.name+placeLabel(cell),fields+`<textarea maxlength="1800" placeholder="${esc(L(claim?"ART.Life.claimPh":"ART.Life.storyPh"))}"></textarea>${btn("ok",L(claim?"ART.Life.claimSend":"ART.Life.storySend"),"al-main")}`,async(_,form)=>{
      const val=k=>form.querySelector(k).value,text=val("textarea").trim();
      if(!text||!current(a,id))throw Error(L("ART.Life.needText"));
      if((cell&&!here(a,id,cell,s.grid)))throw Error(L("ART.Life.hexGone"));
      if(claim)await intervene(canvas.scene,st,text,val("select"),cell);
      else await put(a,"witnesses",[...data(game.user,a,"witnesses"),{id,event:key,text,...location}]);
      form.close();if(claim)ui.notifications.info(L("ART.Life.claimSent"));else activity(app,id,cell);
    });
  });
  app.life?.refresh();
}


export function resolveIntervention(app,claimId){
  const entry=app.backend.claims().find(e=>e.claim.id===claimId);
  if(!game.user.isGM||!entry)return;
  const {claim}=entry,a=app.backend.atlas,id=claim.objectId,s=app.studio;
  if(claim.sceneId!==canvas.scene.id||!current(a,id))return warn(L("ART.Life.openScene"));
  const target=pageToState(a.pages.get(id)),items=s.aspects().filter(i=>!hasItem(target,i.id));
  popup(app,claim.title+placeLabel(claim.cell),`<p>${esc(claim.note)}</p><label>${esc(L("ART.Life.verdict"))}<textarea maxlength="1800"></textarea></label>
    <label>${esc(L("ART.Life.effect"))}<select><option value="">${esc(L("ART.Life.noEffect"))}</option>${items.map(i=>`<option value="${esc(i.id)}">${esc(L("ART.Life.addEntry",{name:i.name}))}</option>`).join("")}</select></label>
    ${btn("yes",L("ART.Life.confirm"),"al-main")}`,async(_,d)=>{
      const resolution=d.querySelector("textarea").value.trim(),item=d.querySelector("select").value;
      if(!resolution)throw Error(L("ART.Life.needVerdict"));
      await s.flush();await flushDirect();
      if(!current(a,id)||a!==app.backend.atlas||!app.backend.claims().some(e=>e.claim.id===claim.id))throw Error(L("ART.Life.claimChanged"));
      const ops=[];
      if(claim.cell&&!here(a,id,claim.cell,s.grid))throw Error(L("ART.Life.claimHexGone"));
      if(item){
        const st=pageToState(a.pages.get(id)),it=s.aspectById(item);
        const state=it&&attachItem(st,it,randomId,s.aspects());
        if(!state)throw Error(L("ART.Life.already"));
        ops.push({id,action:"update",baseRev:revOf(a,id),state});
      }
      await applyClaims([{...entry,original:claim,claim:{...claim,ops},resolution}]);
      d.close();s.changed("ui");
    });
}

function trace(app,actor){
  const a=app.backend.atlas,who=app.backend.actors().find(o=>o.id===actor);
  if(!who||!a)return;
  const list=events(a).filter(x=>x.actor===actor&&lookup(app.studio,x.id)&&current(a,x.id,app.studio.layerTypes));
  const rows=flag=>list.filter(x=>x.created===flag).map(x=>btn(x.key,L("ART.Life.round",{n:x.round})+" · "+lookup(app.studio,x.id).name+placeLabel(x.cell)+" — "+x.what)).join("")||`<small>${esc(L("ART.Life.noTrace"))}</small>`;
  popup(app,L("ART.Life.trace")+" · "+who.name,`<h3>${esc(L("ART.Life.made"))}</h3>${rows(true)}<h3>${esc(L("ART.Life.influence"))}</h3>${rows(false)}`,(key,d)=>{
    const event=list.find(x=>x.key===key);
    d.close();
    if(event&&current(a,event.id))activity(app,event.id,event.cell);
  });
}

export function addTrace(app,sheet,html){
  const actor=sheet.actor??sheet.document,root=html?.[0]??html;
  if(!app?.backend.atlas||!actor||!root?.querySelector||app.hidden||root.querySelector(".al-trace"))return;
  const target=root.querySelector(".window-header,.sheet-header,header");
  if(!target)return;
  const el=document.createElement("button");el.type="button";el.className="al-trace";el.textContent=L("ART.Life.trace");el.onclick=()=>trace(app,actor.id);target.append(el);
}

export function mountLife(app){return exploration(app,popup,time)}

function time(app,round=null){
  const a=app.backend.atlas,s=app.studio,old=chapters(a),scene=canvas.scene;
  app.timeDialog?.close();
  const d=popup(app,L("ART.Life.world"),`<div class="art-chronicle"><aside><b></b><input type="search" placeholder="Поиск по событиям"><label><input type="checkbox" name="star"> Избранное</label><label><input type="checkbox" name="fresh" checked> Скрыть просмотренное</label><button type="button" data-read>${esc(L("ART.Life.allSeen"))}</button><section></section></aside><main><div class="al-row"><select name="left"></select><span>↔</span><select name="right"></select>${btn("play","▶ "+L("ART.Life.play"))}</div>
    <div class="al-map"><canvas width="1500" height="840"></canvas><canvas width="1500" height="840"></canvas><i></i>
    <input type="range" min="0" max="100" value="45" aria-label="${esc(L("ART.Life.compareEdge"))}"></div>
    <div class="al-row"><small>${esc(L("ART.Life.compareHint"))}</small>${!round&&!app.backend.plans?.active&&game.user.isGM?`<input class="al-title" placeholder="${esc(L("ART.Life.roundName"))}" maxlength="80">`+btn("end",L("ART.Life.endRound"),"al-main"):""}</div></main></div>`,async(cmd,el)=>{
      if(cmd==="play"){
        if(timer)return stop();
        picked=null;right.selectedIndex=0;update();el.querySelector('[data-life="play"]').textContent="Ⅱ "+L("ART.Life.pause");
        timer=setInterval(()=>{picked=null;if(!el.open||right.selectedIndex>=old.length)return stop();right.selectedIndex++;update()},1500);
        return;
      }
      if(cmd==="end"&&right.selectedIndex===old.length&&!round&&!app.backend.plans?.active&&game.user.isGM&&await app.backend.confirm(L("ART.Life.endAsk",{n:rounds(a)}))){
        await s.flush();await flushDirect();await endRound(scene,el.querySelector(".al-title").value.trim());d.close();app.life.refresh();time(app);
      }
    },"al-time");
  app.timeDialog=d;movable(d,"history");
  let timer=0;
  function stop(){clearInterval(timer);timer=0;const end=d.querySelector('[data-life="end"]');if(end)end.disabled=right.selectedIndex!==old.length;d.querySelector('[data-life="play"]').textContent="▶ "+L("ART.Life.play")}
  d.addEventListener("close",stop);
  const [left,right]=d.querySelectorAll("select"),[base,top]=d.querySelectorAll("canvas"),range=d.querySelector("input[type=range]");
  const now=snapshot(a),allowed=new Set(now.map(o=>o.id));
  const options=old.map(p=>`<option>${esc(p.name)}</option>`).join("")+`<option>${esc(L("ART.Life.now",{n:rounds(a)}))}</option>`;
  left.innerHTML=right.innerHTML=options;left.selectedIndex=Math.max(0,old.length-1);right.selectedIndex=old.length;
  if(round){
    const at=old.findIndex(p=>p.getFlag("artarius","chapter")===round);
    if(at<0){d.close();return app.backend.notify("warn","Снимок этого раунда недоступен.")}
    left.selectedIndex=Math.max(0,at-1);right.selectedIndex=at;
  }
  const grid=s.grid,rect=canvas.dimensions?.sceneRect??{x:0,y:0,width:scene.width||4000,height:scene.height||3000};
  function paint(c,k){
    const data=k===old.length?now:old[k].getFlag("artarius","frame")??[],ctx=c.getContext("2d");
    ctx.resetTransform();ctx.fillStyle="#1d475c";ctx.fillRect(0,0,c.width,c.height);
    const scale=Math.min(c.width/rect.width,c.height/rect.height);
    ctx.translate((c.width-rect.width*scale)/2,(c.height-rect.height*scale)/2);
    ctx.scale(scale,scale);ctx.translate(-rect.x,-rect.y);
    for(const kind of ["area","line","object"])for(const f of data){
      if(f.kind!==kind||!allowed.has(f.id))continue;
      ctx.fillStyle=f.color;ctx.strokeStyle=f.color;ctx.lineWidth=2/scale;ctx.beginPath();
      if(kind==="area"){

        for(const cell of f.points){
          const vertices=grid.vertices(cell);
          vertices.forEach(({x,y},j)=>ctx[j?"lineTo":"moveTo"](x,y));
          ctx.closePath();
        }
        ctx.globalAlpha=.72;ctx.fill();ctx.globalAlpha=1;
      }else if(kind==="line"){for(const [x,y] of f.points)ctx.lineTo(x,y);ctx.stroke()}
      else if(f.points.length){
        const [x,y]=f.points[0];ctx.arc(x,y,5/scale,0,Math.PI*2);ctx.fillStyle="#522131";ctx.fill();ctx.strokeStyle="#ffe1a0";ctx.stroke();
      }
    }
    if(picked)highlight(ctx,k,scale);
  }
  const records=events(a),fav=app.life.favorites(),side=d.querySelector("aside");
  for(const e of records)if(e.deleted&&!a.pages.get(e.id))allowed.add(e.id);
  const user=game.user.id;
  const off=s.subscribe(what=>{
    if(what!=="data"||!d.open)return;
    if(game.user.id!==user||a!==app.backend.atlas||canvas.scene!==scene)return d.close();
    const types=getTypes(a);
    if(now.some(f=>!current(a,f.id,types)))d.close();
  });
  d.addEventListener("close",off,{once:true});
  let picked=null;
  function listing(){
    const n=old[right.selectedIndex]?.getFlag("artarius","chapter")??rounds(a);
    const q=side.querySelector("input").value.trim().toLowerCase(),seen=app.life.seenEvents(),read=new Set();
    const list=records.filter(e=>{
      if(seen[e.id]===app.life.rowMark(e))read.add(e.id);
      if(e.round!==n||!allowed.has(e.id)||side.querySelector("[name=star]").checked&&!fav.has(e.id)
        ||side.querySelector("[name=fresh]").checked&&read.has(e.id))return false;
      return [e.name,s.states.get(e.id)?.name,e.what].join(" ").toLowerCase().includes(q);
    }).sort((a,b)=>Number(fav.has(b.id))-Number(fav.has(a.id)));
    side.querySelector("b").textContent="Раунд "+n+" · "+list.length;
    side.querySelector("section").innerHTML=list.map((e,i)=>{
      const by=app.backend.actors().find(o=>e.actor&&o.id===e.actor)?.name??game.users.get(e.by)?.name??"";
      return `<button type="button" data-event="${i}" aria-pressed="${picked===e}">${fav.has(e.id)?"★ ":""}${esc(e.name||s.states.get(e.id)?.name||"Событие")}<small>${esc(e.what)}<br>${esc([by,e.date&&dateTime(e.date)].filter(Boolean).join(" · "))}</small></button>`;
    }).join("")||esc(L("ART.Life.noRows"));
    side.querySelector("section").onclick=ev=>{
      const target=ev.target.closest("[data-event]");if(!target)return;
      stop();picked=list[target.dataset.event];
      for(const row of side.querySelectorAll("[data-event]"))row.setAttribute("aria-pressed",row===target);
      paint(base,left.selectedIndex);paint(top,right.selectedIndex);
    };
  }
  side.oninput=()=>{picked=null;update()};
  side.querySelector("[data-read]").onclick=()=>{app.life.markAllRead();picked=null;update()};
  function highlight(ctx,k,scale){
    const frames=i=>i===old.length?now:old[i]?.getFlag("artarius","frame")??[];
    const find=i=>frames(i).find(f=>f.id===picked.id);
    const before=find(left.selectedIndex),after=find(right.selectedIndex);
    const f=find(k)??before??after;
    if(!f&&!isCell(picked.cell)&&!picked.from&&!picked.to)return;
    ctx.strokeStyle=k===left.selectedIndex&&k!==right.selectedIndex?"#9ce4ff":"#fff2a9";ctx.lineWidth=5/scale;ctx.shadowColor="#462022";ctx.shadowBlur=6;
    ctx.beginPath();
    if(f?.kind==="area"){
      const other=f===before?after:before;
      const cells=new Set(other?.points.map(cellKey)??[]);
      const delta=f.points.filter(c=>!cells.has(cellKey(c)));
      for(const cell of delta.length?delta:f.points){
        grid.vertices(cell).forEach(({x,y},i)=>ctx[i?"lineTo":"moveTo"](x,y));ctx.closePath();
      }
    }else if(f?.kind==="line"){for(const p of f.points)ctx.lineTo(...p)}
    else{
      const pts=[picked.from??before?.points[0],picked.to??after?.points[0]].filter(Array.isArray).map(p=>{
        if(picked.kind!=="area")return p;
        const {x,y}=grid.center(p);return [x,y];
      });
      for(const p of pts)ctx.lineTo(...p);
      for(const [x,y] of pts){ctx.moveTo(x+17/scale,y);ctx.arc(x,y,17/scale,0,Math.PI*2)}
    }
    if(isCell(picked.cell)){
      const {x,y}=grid.center(picked.cell);ctx.moveTo(x+22/scale,y);ctx.arc(x,y,22/scale,0,Math.PI*2);
    }
    ctx.stroke();ctx.shadowBlur=0;
  }
  function update(){
    listing();paint(base,left.selectedIndex);paint(top,right.selectedIndex);
    const end=d.querySelector('[data-life="end"]');
    if(end)end.disabled=right.selectedIndex!==old.length||!!timer;
  }
  range.oninput=()=>{top.style.clipPath="inset(0 0 0 "+range.value+"%)";d.querySelector(".al-map i").style.left=range.value+"%"};
  left.onchange=right.onchange=()=>{stop();picked=null;update()};update();range.oninput();
}
