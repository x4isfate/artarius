import { markerFrame } from "../canvas/glass.mjs";
import { esc } from "./dom.mjs";
import { articlesOf, saveArticle } from "../data/articles.mjs";
import { mountWorldBoard } from "./world-board.mjs";
import { rounds, events, publicFeature, endRound, chapters, snapshot } from "../data/chronicle.mjs";
import { getAtlas, getTypes, pageToState, ownedActorIds, revOf } from "../data/store.mjs";
import { attachItem, hasItem } from "../data/aspects.mjs";
import { randomId } from "../review/ops.mjs";
import { intervene, applyClaims } from "../review/claims.mjs";
import { flushDirect } from "../review/chat.mjs";

const kinds=["Вмешательство","Проект","Призыв"];
const paths=["M12 1Q13 11 23 12Q13 13 12 23Q11 13 1 12Q11 11 12 1Z","M4 20L14 10M6 4Q15 1 21 12L17 16Q15 9 6 4ZM5 15L9 19","M4 21V3M4 4L20 3 16 8 20 13 4 14"];
const glyph=k=>`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="${paths[k]||paths[0]}"/></svg>`;
const btn=(a,t,c="")=>`<button type="button" class="${c}" data-life="${esc(a)}">${esc(t)}</button>`;
const warn=err=>ui.notifications.warn(err?.message||String(err));
const imagePath=x=>typeof x==="string"&&/^(?!\/\/)(?:https:\/\/|[\w.%/-]+\/)[^<>"]+\.(?:png|jpe?g|webp|gif|svg)(?:\?[^<>"]*)?$/i.test(x)?x:"";
const data=(user,atlas,key)=>user?.getFlag("artarius",key+"."+atlas.id)??[];
const put=(atlas,key,value)=>game.user.setFlag("artarius",key+"."+atlas.id,value);
const local=(atlas,key)=>"artarius."+game.world?.id+"."+game.user.id+"."+atlas.id+"."+key;
const read=(a,k)=>{try{return JSON.parse(localStorage.getItem(local(a,k)))||[]}catch{return []}};
const store=(a,k,v)=>{try{localStorage.setItem(local(a,k),JSON.stringify(v))}catch{warn("Браузер не сохранил отметки")}};
const current=(a,id,types)=>{const page=a?.pages?.get(id);return !!page&&page._source?.system&&publicFeature(pageToState(page),types??getTypes(a))};
const lookup=(s,id)=>s.states.get(id);
const acts=(u,a)=>data(u,a,"signals").filter(x=>x&&Number.isInteger(x.kind)&&kinds[x.kind]&&typeof x.text==="string");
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

export async function showBoard(app,id){
  const a=app.backend.atlas,st=lookup(app.studio,id);
  if(!st||!a.pages.get(id))return;
  let page=articlesOf(a).get(id);
  if(!page&&game.user.isGM){
    if(!confirm("Создать закрытую страницу с доской? Доступ соавторам и читателям можно выдать в правах страницы."))return;
    page=await saveArticle(a,st,page,"","Страницы мира","Страница изменилась");
  }
  if(!page)return warn("Мастер ещё не предоставил доступ к странице.");
  const write=game.user.isGM||page.isOwner,model=page.getFlag("artarius","board");
  const objects=[...app.studio.states.values()].filter(o=>a.pages.has(o.id)).map(o=>({
    id:o.id,name:o.name,kind:app.studio.typeById(o.system.typeId)?.name||"Объект",
    frame:markerFrame(o.system.style?.icon||app.studio.typeById(o.system.typeId)?.style?.icon),
    image:o.system.style?.icon||app.studio.typeById(o.system.typeId)?.style?.icon,
    text:""
  }));
  const base={nodes:[{id:"anchor",ref:id,tone:1,x:0,y:0}],links:[]};
  const ids=new Set(objects.map(o=>o.id));
  for(const l of st.system.links??[]){
    if(!ids.has(l.target)||base.nodes.some(n=>n.ref===l.target))continue;
    const k=base.nodes.length;
    base.nodes.push({ref:l.target,id:"ref"+k,x:k%2?360:-360,y:Math.floor((k-1)/2)*210,tone:2});
    base.links.push({a:"anchor",b:"ref"+k,label:l.role||""});
  }
  let board,dirty=false,version=JSON.stringify(model),saving=false;
  const d=popup(app,st.name+"  /  Доска",`<div class="al-board"></div><footer><span>${write?"Общий доступ по правам страницы":"Только чтение"}</span>${write?btn("save","Сохранить доску","al-main"):""}</footer>`,async cmd=>{
    if(cmd!=="save"||!write||saving)return;
    if(articlesOf(a).get(id)!==page||(!game.user.isGM&&!page.isOwner)||!lookup(app.studio,id))throw Error("Доступ к странице изменился");
    if(JSON.stringify(page.getFlag("artarius","board"))!==version)throw Error("У соавтора есть новые изменения. Открой доску заново.");
    saving=true;
    const value=board.value();d.querySelector(".al-board").inert=true;
    try{await page.setFlag("artarius","board",value);version=JSON.stringify(value);dirty=false;d.querySelector("footer span").textContent="Доска сохранена"}
    finally{saving=false;d.querySelector(".al-board").inert=false}
  },"al-full");
  const leave=()=>!saving&&(!dirty||confirm("Закрыть без сохранения изменений доски?"));
  d.oncancel=e=>{if(!leave())e.preventDefault()};
  d.querySelector("header button").onclick=e=>{if(!leave())e.stopPropagation()};
  board=mountWorldBoard(d.querySelector(".al-board"),{data:model||base,objects,canEdit:write,asset:imagePath,
    save:()=>{dirty=true;d.querySelector("footer span").textContent="Есть несохранённые изменения"},
    open:target=>{if(leave()){d.close();app.objectPage(target)}}});
}
export function activity(app,id){
  const a=app.backend.atlas,s=app.studio,st=lookup(s,id);
  if(!st||!a)return;
  const listed=current(a,id),fav=read(a,"favorites"),all=signalsFor(app).filter(x=>x.id===id);
  if(all.some(x=>x.fresh))store(a,"read",[...new Set([...read(a,"read"),...all.map(x=>x.key)])].slice(-1500));
  const own=all.find(x=>x.user===game.user.id);
  const things=listed?events(a).filter(x=>x.id===id):[];
  const stories=listed?[...game.users].flatMap(u=>data(u,a,"witnesses").filter(y=>y.id===id).map(y=>({...y,by:u.name}))):[];
  const actors=app.backend.actors();
  const body=`<div class="al-row">${btn("page","Страница объекта")}${btn("star",fav.includes(id)?"★ В моих местах":"☆ В мои места")}</div>
    ${all.map(x=>`<section><b>${glyph(x.kind)} ${kinds[x.kind]} · ${esc(x.by)}</b><p>${esc(x.text)}</p><small>${x.end?"Осталось раундов · "+(x.end-rounds(a)+1):"Без срока"}</small></section>`).join("")}
    <div class="al-chips">${app.statusChips(st,{limit:12,nested:true})}</div>
    ${listed?`<div class="al-row">${game.user.isGM?"":btn("act","Вмешаться","al-main")}${btn("post",own?"Изменить объявление":"Объявить дело")}${own?btn("end","Завершить дело"):""}</div>`:"<p>Для непубличного объекта доступны только личные отметки.</p>"}
    ${things.length?`<h3>Хроника объекта</h3>${things.map(x=>{
      const actor=actors.find(p=>p.id===x.actor),loc=p=>x.kind==="area"?p:s.grid.cellAt({x:p[0],y:p[1]});
      return `<section><small>Раунд ${x.round} · ${new Date(x.date).toLocaleDateString("ru")} ${actor?btn("trace:"+actor.id,actor.name):""}</small><p>${esc(x.what)}</p>
        ${x.from?btn("from:"+x.key,"Из "+loc(x.from).join(":")):""} ${x.to?btn("to:"+x.key,"К "+loc(x.to).join(":")):""}
        ${stories.filter(y=>y.event===x.key).map(y=>`<blockquote>${esc(y.by)} · ${esc(y.text)}</blockquote>`).join("")}
        ${btn("story:"+x.key,"Оставить свидетельство")}</section>`}).join("")}`:""}`;
  popup(app,st.name,body,async(cmd,d)=>{
    const [action,key]=cmd.split(":");
    if(action==="star"){store(a,"favorites",fav.includes(id)?fav.filter(v=>v!==id):[...fav,id]);d.close();return activity(app,id)}
    if(action==="page"){d.close();if(app.readPage?.open&&app.readPage.dataset.id===id)return;return app.objectPage(id)}
    if(!current(a,id))return d.close();
    if(action==="trace"){d.close();return trace(app,key)}
    if(action==="from"||action==="to"){
      const x=things.find(x=>x.key===key),p=x[action];d.close();return app.backend.panTo(x.kind==="area"?s.grid.center(p):{x:p[0],y:p[1]});
    }
    const mine=()=>acts(game.user,a).filter(v=>v.id!==id&&(!v.end||v.end>=rounds(a)));
    if(action==="end"){await put(a,"signals",mine());d.close();return}
    const post=action==="post",claim=action==="act",ids=ownedActorIds(game.user);
    const fields=post?`<div class="al-row"><select name="kind">${kinds.map((k,i)=>`<option value="${i}" ${i===own?.kind?"selected":""}>${k}</option>`).join("")}</select><label>На сколько раундов <input name="time" type="number" min="0" max="999" value="${own?.end?Number(own.end)-rounds(a)+1:0}"></label></div><small>0 — без срока. Объявление увидят все игроки.</small>`:
      claim?`<label>Демиург<select name="actor"><option value="">Без привязки</option>${actors.filter(x=>ids.includes(x.id)).map(x=>`<option value="${esc(x.id)}" ${x.id===game.user.character?.id||ids.length===1?"selected":""}>${esc(x.name)}</option>`).join("")}</select></label>`:"<small>Публичная запись. Подтверждённый итог сохранится отдельно.</small>";
    d.close();
    popup(app,claim?"Заявка · "+st.name:post?"Дело · "+st.name:"Свидетельство",fields+`<textarea maxlength="${post?180:1800}" placeholder="${claim?"Чего ты хочешь добиться?":post?"Зачем другим сюда прийти?":"Как ты это запомнил?"}">${esc(post?own?.text:"")}</textarea>${btn("ok",claim?"Подать заявку":"Опубликовать","al-main")}`,async(_,form)=>{
      const val=k=>form.querySelector(k).value,text=val("textarea").trim();
      if(!text||!current(a,id))throw Error("Нужен текст и доступный объект");
      if(post){
        const n=Math.max(0,Math.min(999,Math.floor(+val("input"))));
        await put(a,"signals",[...mine(),{id,key:randomId(),kind:+val("select"),text,end:n?rounds(a)+n-1:0}]);
      }else if(claim)await intervene(canvas.scene,st,text,val("select"));
      else await put(a,"witnesses",[...data(game.user,a,"witnesses"),{id,event:key,text}]);
      form.close();if(claim)ui.notifications.info("Заявка передана мастеру");else activity(app,id);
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
  popup(app,claim.title,`<p>${esc(claim.note)}</p><label>Публичный итог для хроники<textarea maxlength="1800"></textarea></label>
    <label>Игровое изменение<select><option value="">Только решение, без влияния</option>${items.map(i=>`<option value="${esc(i.id)}">Добавить · ${esc(i.name)}</option>`).join("")}</select></label>
    ${btn("yes","Подтвердить","al-main")}`,async(_,d)=>{
      const resolution=d.querySelector("textarea").value.trim(),item=d.querySelector("select").value;
      if(!resolution)throw Error("Укажи публичный итог");
      await s.flush();await flushDirect();
      if(!current(a,id)||a!==app.backend.atlas||!app.backend.claims().some(e=>e.claim.id===claim.id))throw Error("Заявка или объект изменились");
      const ops=[];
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
  const rows=flag=>list.filter(x=>x.created===flag).map(x=>btn(x.id,"Раунд "+x.round+" · "+lookup(app.studio,x.id).name+" — "+x.what)).join("")||"<small>Пока нет записей</small>";
  popup(app,"След в мире · "+who.name,"<h3>Создание</h3>"+rows(true)+"<h3>Влияние</h3>"+rows(false),(id,d)=>{d.close();activity(app,id)});
}

export function addTrace(app,sheet,html){
  const actor=sheet.actor??sheet.document,root=html?.[0]??html;
  if(!app?.backend.atlas||!actor||!root?.querySelector||app.hidden||root.querySelector(".al-trace"))return;
  const target=root.querySelector(".window-header,.sheet-header,header");
  if(!target)return;
  const el=document.createElement("button");el.type="button";el.className="al-trace";el.textContent="След в мире";el.onclick=()=>trace(app,actor.id);target.append(el);
}

function overview(app,favorites=false,ids=null){
  const a=app.backend.atlas,s=app.studio,all=signalsFor(app);
  const items=favorites?read(a,"favorites").map(id=>({id})):all.filter(x=>!ids||ids.includes(x.id));
  const body=items.filter(x=>s.states.has(x.id)).map(x=>btn("see:"+x.id,(x.fresh?"● ":"")+s.states.get(x.id).name+(favorites?"":" · "+x.by+" · "+x.text))).join("");
  popup(app,favorites?"Мои места":"Дела мира · раунд "+rounds(a),`<div class="al-row">${btn("switch",favorites?"Все дела":"★ Мои места")}${btn("time","Раунды")}</div>${body||"<p>Открой страницу объекта и нажми «Дела и хроника». Можно добавить место в избранное или объявить проект.</p>"}`,(cmd,d)=>{
    d.close();
    if(cmd==="switch")return overview(app,!favorites);
    if(cmd==="time")return time(app);
    const id=cmd.slice(4);s.panTo(id);activity(app,id);
  });
}

export function mountLife(app){
  const s=app.studio,root=document.createElement("div");root.className="al-overlay";document.body.append(root);
  let frame=0,all=[],groups=[],invalidate=true;
  const place=()=>{
    frame=0;if(!canvas?.ready||app.hidden||!app.backend.atlas||s.tool!=="select"){invalidate=true;root.replaceChildren();return}
    if(invalidate){all=signalsFor(app);invalidate=false}
    const groupsNow=[];
    for(const x of all){
      const st=s.states.get(x.id),pos=st&&s.pointOf(st);
      if(!pos)continue;
      const p=app.project(pos);
      if(!Number.isFinite(p.x+p.y)||p.x<0||p.y<0||p.x>innerWidth||p.y>innerHeight)continue;
      const distance=app.backend.grid.radius*(canvas.stage?.scale?.x??1);
      const near=groupsNow.find(g=>Math.hypot(g.x-p.x,g.y-p.y)<(distance<16?110:46));
      if(near)near.list.push(x);else groupsNow.push({...p,list:[x]});
    }
    groups=groupsNow;
    const unread=all.filter(x=>x.fresh).length;
    const html=btn("all","✧  Дела мира"+(unread?"  ·  "+unread:""),"al-all")+groups.map(({x,y,list},i)=>{
      const first=list[0],n=list.filter(x=>x.fresh).length;
      return `<button type="button" class="al-gem al-k${first.kind}" data-life="${i}" style="left:${x+14}px;top:${y-32}px" title="${esc(list.map(o=>o.by+" · "+o.text).join("\n"))}">${glyph(first.kind)}${list.length>1?"<b>"+list.length+"</b>":""}${n?"<i></i>":""}</button>`;
    }).join("");
    if(root._html!==html||!root.childElementCount){root.innerHTML=html;root._html=html}
  };
  const refresh=(data=true)=>{invalidate||=data;if(!frame)frame=requestAnimationFrame(place)};
  root.onclick=ev=>{
    const cmd=ev.target.closest("[data-life]")?.dataset.life;
    if(cmd==="all")return overview(app);
    const ids=[...new Set(groups[+cmd]?.list.map(x=>x.id))];
    if(ids.length===1)activity(app,ids[0]);else if(ids.length)overview(app,false,ids);
  };
  s.subscribe(what=>{if(what==="data"||what==="ui")refresh(what==="data")});
  window.addEventListener("resize",()=>refresh(false));refresh();
  return {refresh,hud:sum=>{
    const ids=new Set([...sum.zones,...sum.lines,...sum.marks].map(o=>o.id));
    return signalsFor(app).filter(x=>ids.has(x.id)).map(x=>`<button type="button" class="al-hud" data-life-id="${esc(x.id)}">${glyph(x.kind)} ${esc(x.text)} · ${esc(x.by)}${x.end?" · "+(x.end-rounds(app.backend.atlas)+1)+" р.":""}</button>`).join("");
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
