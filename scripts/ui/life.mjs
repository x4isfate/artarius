import { esc } from "./dom.mjs";
import { activityCell, cellKey, isCell } from "../data/world.mjs";
import { rounds, events, publicFeature, endRound, chapters, snapshot } from "../data/chronicle.mjs";
import { getAtlas, getTypes, pageToState, ownedActorIds, revOf } from "../data/store.mjs";
import { attachItem, hasItem } from "../data/aspects.mjs";
import { randomId } from "../review/ops.mjs";
import { intervene, applyClaims } from "../review/claims.mjs";
import { flushDirect } from "../review/chat.mjs";

// Existing announcements store a numeric kind. Keep their order.
const kinds=["Вмешательство","Проект","Призыв","Переговоры"];
const paths=["M12 1Q13 11 23 12Q13 13 12 23Q11 13 1 12Q11 11 12 1Z","M4 20L14 10M6 4Q15 1 21 12L17 16Q15 9 6 4ZM5 15L9 19","M4 21V3M4 4L20 3 16 8 20 13 4 14","M2 3H17V13H9L5 17V13H2ZM18 8H22V19H19V22L15 19H10V15"];
const glyph=k=>`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="${paths[k]||paths[0]}"/></svg>`;
const btn=(a,t,c="")=>`<button type="button" class="${c}" data-life="${esc(a)}">${esc(t)}</button>`;
const warn=err=>ui.notifications.warn(err?.message||String(err));
const data=(user,atlas,key)=>user?.getFlag("artarius",key+"."+atlas.id)??[];
const put=(atlas,key,value)=>game.user.setFlag("artarius",key+"."+atlas.id,value);
const local=(atlas,key)=>"artarius."+game.world?.id+"."+game.user.id+"."+atlas.id+"."+key;
const read=(a,k)=>{try{return JSON.parse(localStorage.getItem(local(a,k)))||[]}catch{return []}};
const store=(a,k,v)=>{try{localStorage.setItem(local(a,k),JSON.stringify(v))}catch{warn("Браузер не сохранил отметки")}};
const current=(a,id,types)=>{const page=a?.pages?.get(id);return !!page&&page._source?.system&&publicFeature(pageToState(page),types??getTypes(a))};
const lookup=(s,id)=>s.states.get(id);
const sameCell=(a,b)=>isCell(a)&&isCell(b)&&cellKey(a)===cellKey(b);
const placeLabel=cell=>isCell(cell)?" · гекс "+cell.join(":"):"";
const here=(a,id,cell,grid)=>activityCell(pageToState(a.pages.get(id)),cell,grid);
const acts=(u,a)=>data(u,a,"signals").filter(x=>x&&(!x.cell||isCell(x.cell))&&Number.isInteger(x.kind)&&kinds[x.kind]&&typeof x.text==="string");
export function signalsFor(app){
  const a=app.backend.atlas,s=app.studio;
  if(!a)return [];
  const types=s.layerTypes,n=rounds(a),readIds=read(a,"read");
  return [...game.users].flatMap(u=>acts(u,a).filter(x=>lookup(s,x.id)&&current(a,x.id,types)&&(!x.end||x.end>=n)).map(x=>({...x,user:u.id,by:u.name,fresh:!readIds.includes(x.key)&&u.id!==game.user.id})));
}
function popup(app,title,body,act,extra=""){
  const d=document.createElement("dialog"),user=game.user.id,atlas=app.backend.atlas;
  d.className="art-life "+extra;
  d.innerHTML=`<header><strong>${esc(title)}</strong>${btn("close","×")}</header><div class="al-body">${body}</div>`;
  document.body.append(d);
  d.addEventListener("keydown",ev=>ev.stopPropagation());
  d.onclose=()=>d.remove();
  d.onclick=async ev=>{
    const el=ev.target.closest("[data-life]");if(!el||el.disabled)return;
    const cmd=el.dataset.life;if(cmd==="close"||user!==game.user.id||atlas!==app.backend.atlas)return d.close();
    el.disabled=true;
    try{await act(cmd,d)}catch(err){warn(err)}finally{el.disabled=false}
  };
  d.showModal();return d;
}

export function activity(app,id,origin=null){
  const a=app.backend.atlas,s=app.studio,st=lookup(s,id);
  if(!st||!a)return;
  const listed=current(a,id),fav=read(a,"favorites");
  const spatial=["line","area"].includes(st.system.kind);
  const cell=listed?here(a,id,origin,s.grid):null;
  const anchor=spatial&&isCell(origin)?origin:null;
  const all=signalsFor(app).filter(x=>x.id===id&&(!anchor||!x.cell||sameCell(anchor,x.cell)));
  if(all.some(x=>x.fresh))store(a,"read",[...new Set([...read(a,"read"),...all.map(x=>x.key)])].slice(-1500));
  const own=all.find(x=>x.user===game.user.id&&sameCell(x.cell,origin))??all.find(x=>x.user===game.user.id&&!x.cell);
  const things=listed?events(a).filter(x=>x.id===id):[];
  const stories=listed?[...game.users].flatMap(u=>data(u,a,"witnesses").filter(y=>y.id===id).map(y=>({...y,by:u.name}))):[];
  const actors=app.backend.actors();
  const body=`<div class="al-row">${btn("page","Страница объекта")}${btn("star",fav.includes(id)?"★ В моих местах":"☆ В мои места")}</div>
    ${all.map(x=>`<section><b>${glyph(x.kind)} ${kinds[x.kind]} · ${esc(x.by)}${placeLabel(x.cell)}</b><p>${esc(x.text)}</p><small>${x.end?"Осталось раундов · "+(x.end-rounds(a)+1):"Без срока"} · Обсудите в чате</small></section>`).join("")}
    <div class="al-chips">${app.statusChips(st,{limit:12,nested:true})}</div>
    ${listed?`<div class="al-row">${!spatial||cell?btn("post",own?"Изменить намерение":"Объявить намерение","al-main"):"<small>Выбери гекс этого объекта в «Осмотре», чтобы объявить намерение.</small>"}${own?btn("end","Завершить намерение"):""}${game.user.isGM?"":btn("act","Подать заявку мастеру")}</div>`:"<p>Для непубличного объекта доступны только личные отметки.</p>"}
    ${things.length?`<h3>Хроника объекта</h3>${things.map(x=>{
      const actor=actors.find(p=>p.id===x.actor),loc=p=>x.kind==="area"?p:s.grid.cellAt({x:p[0],y:p[1]});
      return `<section><small>Раунд ${x.round} · ${new Date(x.date).toLocaleDateString("ru")} ${actor?btn("trace:"+actor.id,actor.name):""}</small><p>${esc(x.what)}</p>
        ${x.from?btn("from:"+x.key,"Из "+loc(x.from).join(":")):""} ${x.to?btn("to:"+x.key,"К "+loc(x.to).join(":")):""}
        ${isCell(x.cell)?btn("event:"+x.key,"Гекс "+x.cell.join(":")):""}
        ${stories.filter(y=>y.event===x.key).map(y=>`<blockquote>${esc(y.by)} · ${esc(y.text)} ${isCell(y.cell)?btn("storyCell:"+cellKey(y.cell),"Гекс "+y.cell.join(":")):""}</blockquote>`).join("")}
        ${btn("story:"+x.key,"Оставить свидетельство")}</section>`}).join("")}`:""}`;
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
    const mine=()=>acts(game.user,a).filter(v=>(v.id!==id||v.key!==own?.key)&&(!v.end||v.end>=rounds(a)));
    if(action==="end"){await put(a,"signals",mine());d.close();return}
    const post=action==="post",claim=action==="act",ids=ownedActorIds(game.user);
    const location=cell?{cell}:{};
    const fields=post?`<div class="al-row"><select name="kind">${kinds.map((k,i)=>`<option value="${i}" ${i===(own?.kind??3)?"selected":""}>${k}</option>`).join("")}</select><label>На сколько раундов <input name="time" type="number" min="0" max="999" value="${own?.end?Number(own.end)-rounds(a)+1:0}"></label></div><small>0 — без срока. Намерение увидят все игроки.</small>`:
      claim?`<label>Демиург<select name="actor"><option value="">Без привязки</option>${actors.filter(x=>ids.includes(x.id)).map(x=>`<option value="${esc(x.id)}" ${x.id===game.user.character?.id||ids.length===1?"selected":""}>${esc(x.name)}</option>`).join("")}</select></label>`:"<small>Публичная запись. Подтверждённый итог сохранится отдельно.</small>";
    d.close();
    popup(app,(claim?"Заявка · "+st.name:post?"Намерение · "+st.name:"Свидетельство")+placeLabel(cell),fields+`<textarea maxlength="${post?180:1800}" placeholder="${claim?"Чего ты хочешь добиться?":post?"Например, приглашаю богов обсудить переправу":"Как ты это запомнил?"}">${esc(post?own?.text:"")}</textarea>${btn("ok",claim?"Подать заявку":"Опубликовать","al-main")}`,async(_,form)=>{
      const val=k=>form.querySelector(k).value,text=val("textarea").trim();
      if(!text||!current(a,id))throw Error("Нужен текст и доступный объект");
      if((post&&spatial&&!cell)||(cell&&!here(a,id,cell,s.grid)))throw Error("Этот гекс больше не относится к объекту. Выбери другой гекс.");
      if(post){
        const n=Math.max(0,Math.min(999,Math.floor(+val("input"))));
        const existing=acts(game.user,a).find(x=>x.id===id&&(!x.end||x.end>=rounds(a))&&(!x.cell||sameCell(x.cell,cell)));
        if(existing?.key!==own?.key)throw Error("Намерение уже изменилось. Открой его заново.");
        await put(a,"signals",[...mine(),{id,key:randomId(),...location,kind:+val("select"),text,end:n?rounds(a)+n-1:0}]);
      }else if(claim)await intervene(canvas.scene,st,text,val("select"),cell);
      else await put(a,"witnesses",[...data(game.user,a,"witnesses"),{id,event:key,text,...location}]);
      form.close();if(claim)ui.notifications.info("Заявка передана мастеру");else activity(app,id,cell);
    });
  });
  app.life?.refresh();
}


export function resolveIntervention(app,claimId){
  const entry=app.backend.claims().find(e=>e.claim.id===claimId);
  if(!game.user.isGM||!entry)return;
  const {claim}=entry,a=app.backend.atlas,id=claim.objectId,s=app.studio;
  if(claim.sceneId!==canvas.scene.id||!current(a,id))return warn("Открой сцену с доступным объектом заявки");
  const target=pageToState(a.pages.get(id)),items=s.aspects().filter(i=>!hasItem(target,i.id));
  popup(app,claim.title+placeLabel(claim.cell),`<p>${esc(claim.note)}</p><label>Публичный итог для хроники<textarea maxlength="1800"></textarea></label>
    <label>Игровое изменение<select><option value="">Только решение, без влияния</option>${items.map(i=>`<option value="${esc(i.id)}">Добавить · ${esc(i.name)}</option>`).join("")}</select></label>
    ${btn("yes","Подтвердить","al-main")}`,async(_,d)=>{
      const resolution=d.querySelector("textarea").value.trim(),item=d.querySelector("select").value;
      if(!resolution)throw Error("Укажи публичный итог");
      await s.flush();await flushDirect();
      if(!current(a,id)||a!==app.backend.atlas||!app.backend.claims().some(e=>e.claim.id===claim.id))throw Error("Заявка или объект изменились");
      const ops=[];
      if(claim.cell&&!here(a,id,claim.cell,s.grid))throw Error("Гекс заявки больше не относится к объекту. Уточните место с игроком.");
      if(item){
        const st=pageToState(a.pages.get(id)),it=s.aspectById(item);
        const state=it&&attachItem(st,it,randomId,s.aspects());
        if(!state)throw Error("Уже назначено или предмет недоступен");
        ops.push({id,action:"update",baseRev:revOf(a,id),state});
      }
      await applyClaims([{...entry,claim:{...claim,ops},resolution}]);
      d.close();s.changed("ui");
    });
}

function trace(app,actor){
  const a=app.backend.atlas,who=app.backend.actors().find(o=>o.id===actor);
  if(!who||!a)return;
  const list=events(a).filter(x=>x.actor===actor&&lookup(app.studio,x.id)&&current(a,x.id,app.studio.layerTypes));
  const rows=flag=>list.filter(x=>x.created===flag).map(x=>btn(x.key,"Раунд "+x.round+" · "+lookup(app.studio,x.id).name+placeLabel(x.cell)+" — "+x.what)).join("")||"<small>Пока нет записей</small>";
  popup(app,"След в мире · "+who.name,"<h3>Создание</h3>"+rows(true)+"<h3>Влияние</h3>"+rows(false),(key,d)=>{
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
  const el=document.createElement("button");el.type="button";el.className="al-trace";el.textContent="След в мире";el.onclick=()=>trace(app,actor.id);target.append(el);
}

function overview(app,favorites=false,keys=null){
  const a=app.backend.atlas,s=app.studio,all=signalsFor(app);
  const items=(favorites?read(a,"favorites").map(id=>({id})):all.filter(x=>!keys||keys.includes(x.key))).filter(x=>s.states.has(x.id));
  const body=items.map((x,i)=>btn("see:"+i,(x.fresh?"● ":"")+s.states.get(x.id).name+placeLabel(x.cell)+(favorites?"":" · "+x.by+" · "+x.text))).join("");
  popup(app,favorites?"Мои места":"Намерения богов · раунд "+rounds(a),`<div class="al-row">${btn("switch",favorites?"Все намерения":"★ Мои места")}${btn("time","Раунды")}</div>${body||"<p>Выбери гекс и открой страницу объекта → «Намерения и хроника». Здесь можно объявить о переговорах или проекте.</p>"}`,(cmd,d)=>{
    d.close();
    if(cmd==="switch")return overview(app,!favorites);
    if(cmd==="time")return time(app);
    const {id,cell}=items[Number(cmd.slice(4))];
    if(!favorites&&!current(a,id))return;
    if(isCell(cell))s.goTo(cell.join(":"));else s.panTo(id);
    activity(app,id,cell);
  });
}

export function mountLife(app){
  const s=app.studio,root=document.createElement("div");root.className="al-overlay";document.body.append(root);
  let frame=0,all=[],groups=[],invalidate=true;
  const place=()=>{
    frame=0;if(!canvas?.ready||app.hidden||!app.backend.atlas||s.tool!=="select"){invalidate=true;root.replaceChildren();return}
    if(invalidate){
      all=signalsFor(app).map(x=>{
        const st=s.states.get(x.id);
        // Only old announcements and mobile markers follow the object's default point.
        const anchor=x.cell?here(app.backend.atlas,x.id,x.cell,s.grid):null;
        const pos=x.cell?(anchor?s.grid.center(anchor):null):s.pointOf(st);
        return {...x,pos};
      });
      invalidate=false;
    }
    const groupsNow=[];
    for(const x of all){
      const {pos}=x;
      if(!pos)continue;
      const p=app.project(pos);
      if(!Number.isFinite(p.x+p.y)||p.x<0||p.y<0||p.x>innerWidth||p.y>innerHeight)continue;
      const distance=app.backend.grid.radius*(canvas.stage?.scale?.x??1);
      const near=groupsNow.find(g=>Math.hypot(g.x-p.x,g.y-p.y)<(distance<16?110:Math.min(46,distance*1.5)));
      if(near)near.list.push(x);else groupsNow.push({...p,list:[x]});
    }
    groups=groupsNow;
    const unread=all.filter(x=>x.fresh).length;
    const html=btn("all","✧  Намерения богов"+(unread?"  ·  "+unread:""),"al-all")+groups.map(({x,y,list},i)=>{
      const first=list[0],n=list.filter(x=>x.fresh).length;
      const offset=first.cell?[0,0]:[14,-32];
      return `<button type="button" class="al-gem al-k${first.kind}" data-life="${i}" style="left:${x+offset[0]}px;top:${y+offset[1]}px" title="${esc(list.map(o=>kinds[o.kind]+placeLabel(o.cell)+" · "+o.by+" · "+o.text).join("\n"))}">${glyph(first.kind)}${list.length>1?"<b>"+list.length+"</b>":""}${n?"<i></i>":""}</button>`;
    }).join("");
    if(root._html!==html||!root.childElementCount){root.innerHTML=html;root._html=html}
  };
  const refresh=(data=true)=>{invalidate||=data;if(!frame)frame=requestAnimationFrame(place)};
  root.onclick=ev=>{
    const cmd=ev.target.closest("[data-life]")?.dataset.life;
    if(cmd==="all")return overview(app);
    const list=groups[+cmd]?.list;
    if(!list?.length)return;
    const first=list[0];
    if(list.every(x=>x.id===first.id&&(!x.cell&&!first.cell||sameCell(x.cell,first.cell))))activity(app,first.id,first.cell);
    else overview(app,false,list.map(x=>x.key));
  };
  s.subscribe(what=>{if(what==="data"||what==="ui")refresh(what==="data")});
  window.addEventListener("resize",()=>refresh(false));refresh();
  return {refresh,hud:sum=>{
    const ids=new Set([...sum.zones,...sum.lines,...sum.marks].map(o=>o.id));
    const selected=new Set(s.inspectCells().map(cellKey));
    return signalsFor(app).filter(x=>ids.has(x.id)&&(!x.cell||isCell(x.cell)&&selected.has(cellKey(x.cell)))).map(x=>`<button type="button" class="al-hud" data-life-id="${esc(x.id)}" data-life-cell="${cellKey(x.cell??sum.cell)}">${glyph(x.kind)} ${esc(x.text)} · ${esc(x.by)}${x.end?" · "+(x.end-rounds(app.backend.atlas)+1)+" р.":""}</button>`).join("");
  }};
}


function time(app){
  const a=app.backend.atlas,s=app.studio,old=chapters(a),scene=canvas.scene;
  const d=popup(app,"Летопись мира",`<div class="al-row"><select name="left"></select><span>↔</span><select name="right"></select>${btn("play","▶ Проиграть")}</div>
    <div class="al-map"><canvas width="1500" height="840"></canvas><canvas width="1500" height="840"></canvas><i></i>
    <input type="range" min="0" max="100" value="45" aria-label="Граница сравнения"></div>
    <div class="al-row"><small>Слева и справа — общедоступные объекты. Сдвигай разделитель.</small>${game.user.isGM?'<input class="al-title" placeholder="Название раунда" maxlength="80">'+btn("end","Завершить раунд","al-main"):""}</div>`,async(cmd,el)=>{
      if(cmd==="play"){
        if(timer)return stop();
        right.selectedIndex=0;update();el.querySelector('[data-life="play"]').textContent="Ⅱ Пауза";
        timer=setInterval(()=>{if(!el.open||right.selectedIndex>=old.length)return stop();right.selectedIndex++;update()},1500);
        return;
      }
      if(cmd==="end"&&game.user.isGM&&confirm("Закрыть текущий раунд и опубликовать общедоступную главу с картой?")){
        await s.flush();await flushDirect();await endRound(scene,el.querySelector(".al-title").value.trim());d.close();app.life.refresh();time(app);
      }
    },"al-time");
  let timer=0;
  function stop(){clearInterval(timer);timer=0;d.querySelector('[data-life="play"]').textContent="▶ Проиграть"}
  d.addEventListener("close",stop);
  const [left,right]=d.querySelectorAll("select"),[base,top]=d.querySelectorAll("canvas"),range=d.querySelector("input[type=range]");
  const now=snapshot(a),allowed=new Set(now.map(o=>o.id));
  const options=old.map(p=>`<option>${esc(p.name)}</option>`).join("")+"<option>Сейчас · "+rounds(a)+"</option>";
  left.innerHTML=right.innerHTML=options;left.selectedIndex=Math.max(0,old.length-1);right.selectedIndex=old.length;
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
  }
  function update(){paint(base,left.selectedIndex);paint(top,right.selectedIndex)}
  range.oninput=()=>{top.style.clipPath="inset(0 0 0 "+range.value+"%)";d.querySelector(".al-map i").style.left=range.value+"%"};
  left.onchange=right.onchange=update;update();range.oninput();
}
