import { mountFrame, unmountFrame } from "./gaze-frame.mjs";
import { movable } from "./panel-position.mjs";
import { timeglass } from "./timeglass.mjs";
import { esc } from "./dom.mjs";
import { rounds, pendingEvents, chapters } from "../data/chronicle.mjs";

const button=(key,title,main=false)=>`<button type="button" class="art-btn${main?" art-accent":""}" data-round="${key}">${esc(title)}</button>`;

export function timeline(app,tools,popup,time,root){
  const b=app.backend,s=app.studio,book=b.plans;
  if(!book)return ()=>{};
  const glass=timeglass(root);
  let open=false,cursor=null,source,round,reminded="",busy=false;
  const strip=document.createElement("section");
  strip.className="artarius art-rounds";
  const toggle=document.createElement("button");
  toggle.type="button";toggle.dataset.round="toggle";
  tools.append(toggle,strip);
  const position=movable(strip,"timeline",".art-round-head");
  function paint(){
    if(!b.atlas)return;
    const now=rounds(b.atlas);
    if(source!==b.atlas){source=b.atlas;cursor=null;open=false;reminded=""}
    if(round!==now)cursor=null;
    round=now;
    const plans=book.list(),active=plans.find(p=>p.id===book.active),due=plans.filter(p=>p.round<=now);
    const key=due.map(p=>p.id).join(",");
    if(key&&key!==reminded)b.notify("info",`Пора проверить планы (${due.length}). Откройте ленту раундов.`);
    reminded=key;
    toggle.textContent=active?`План · Р${active.round} · ${active.title.slice(0,22)}`:`Раунд ${now}${due.length?" · Пора решить "+due.length:""}`;
    toggle.setAttribute("aria-expanded",String(open));
    toggle.classList.toggle("on",!!active||!!due.length);
    glass.show(open && cursor!==null ? cursor-now : 0);
    if(!open&&!strip.hidden)unmountFrame(strip);
    strip.hidden=!open;
    if(!open){strip.replaceChildren();return}
    const at=cursor??now,first=Math.max(1,at-2);
    const claims=b.claims().filter(e=>e.claim.sceneId===b.sceneId&&["pending","check","rolled"].includes(e.claim.status));
    const chaptersByRound=new Map(chapters(b.atlas).map(ch=>[ch.getFlag("artarius","chapter"),ch]));
    const cells=Array.from({length:5},(_,i)=>{
      const r=first+i,items=plans.filter(p=>p.round===r);
      const note=r===now?"Сейчас":r<now?"Летопись":"Планы";
      const head=`<button type="button" data-round="go:${r}" aria-pressed="${at===r}"><b>${r}</b> ${note}</button>`;
      const events=r<now?(chaptersByRound.has(r)?button("past:"+r,chaptersByRound.get(r).name):""):
        r===now?button("queue",`Заявки · ${claims.length}`)+button("feed",`События · ${pendingEvents(b.atlas).filter(e=>s.states.has(e.id)).length}`):"";
      return `<div class="art-round-cell">${head}${events}${items.map(p=>button("item:"+p.id,p.title,p.id===book.active)).join("")}</div>`;
    }).join("");
    strip.innerHTML=`<div class="art-round-head">Лента · раунд ${now}${button("close","×")}</div>
      <div class="art-round-actions">${button("prev","‹")}${button("now","Сейчас")}${button("next","›")}${button("drafts","Мои черновики")}${button("time",b.isGM&&!active&&at===now?"Снимки · Завершить раунд…":"Снимки")}</div>
      <div class="art-round-grid">${cells}</div>
      <div class="art-round-actions">${active?button("present","Выйти из плана")+button("item:"+active.id,"Редактировать · Р"+active.round,true):""}
      ${due.length?button("due","Пора решить · "+due.length,true):""}
      ${at>now?button("new","+ План · Р"+at,true):at===now?button("new","+ План · Р"+(at+1),true):button("past:"+at,"Смотреть снимок")}
      </div>`;
    mountFrame(strip);
  }
  async function flush(){
    if(app.readPage?.canLeave?.()===false)return false;
    if(s.reviewMap||s._drag||s.markDrag||b._optimistic?.size)throw Error("Завершите действие на карте.");
    if(s.line.points.length&&!await b.confirm("Сбросить незавершённую линию?"))return false;
    if(await s.flush()===null)throw Error("Дождитесь сохранения правок.");
    await book.idle();
    if(s._pending?.size||b._optimistic?.size||source!==b.atlas)throw Error("Карта изменилась. Повторите действие.");
    app.readPage?.close();
    return true;
  }
  function change(id,tool="select"){
    s.clearHistory();s.clearSelection();s.markSel.clear();s.previewIds.clear();
    s.zone.target="new";s.zone.paint=s.zone.erase=s.mark.paint=false;
    s.editId=s.openId=s.inspected=s.toast=s.aspectPick=null;
    s.rightOpen=false;s.hudOpen=false;
    s.claimForm={title:"",note:""};
    book.select(id);
    s.setTool(tool,{toggle:false});s.changed("data");
    open=false;cursor=null;paint();
  }
  function chooseTool(p){
    popup(app,"План · "+p.title,`<p>Раунд ${p.round} · ${p.ops.length} изм. Правки видны только в этом плане.</p>
      <div class="al-row">${button("zone","Зоны")}${button("mark","Метки")}${button("line","Линии")}${button("select","Осмотр и страницы")}</div>
      <div class="al-row">${button("move","Перенести")}${button("cancel","Отменить план")}
      ${p.round<=rounds(b.atlas)?button("send",b.isGM?"Исполнить событие":"Подтвердить и отправить",true):""}</div>`.replaceAll("data-round=","data-life="),async(cmd,d)=>{
        if(!await flush())return;
        const item=book.list().find(o=>o.id===p.id);
        if(!item||item.revision!==p.revision){d.close();paint();throw Error("План обновлён. Откройте его заново.")}
        if(["zone","line","mark","select"].includes(cmd)){d.close();return change(p.id,cmd)}
        if(cmd==="move"){d.close();return edit(p)}
        if(cmd==="cancel"&&await b.confirm("Удалить этот план вместе с его правками?")){
          const editing=book.active===p.id;
          await book.cancel(p);if(editing)change(null);
        }
        if(cmd==="send"){
          if(!await b.confirm(b.isGM?"Применить изменения плана к миру?":"Передать изменения мастеру на рассмотрение?"))return;
          const editing=book.active===p.id;
          await book.send(p);if(editing)change(null);
          b.notify("info",b.isGM?"Событие исполнено.":"Заявка отправлена мастеру.");
        }
        d.close();paint();
      },"artarius art-plan-dialog");
  }
  function edit(p){
    const min=rounds(b.atlas)+1;
    popup(app,p?"Перенести план":"Новый план",`<label>Название<input name="title" maxlength="100" value="${esc(p?.title??"")}" ${p?"readonly":""}></label>
      <label>Раунд<input name="round" type="number" step="1" min="${min}" value="${Math.max(min,p?.round??cursor??min)}"></label>
      <button class="art-btn art-accent" data-life="save">${p?"Перенести":"Выбрать инструмент"}</button>`,async(cmd,d)=>{
        const n=d.querySelector("[name=round]").valueAsNumber;
        if(p){await book.move(p,n);d.close()}
        else{
          const id=await book.create(d.querySelector("[name=title]").value,n);
          d.close();chooseTool(book.list().find(o=>o.id===id));
        }
        cursor=n;paint();
      },"artarius art-plan-dialog");
  }
  tools.addEventListener("click",async ev=>{
    const action=ev.target.closest("[data-round]")?.dataset.round;
    if(!action||busy)return;
    const [cmd,arg]=action.split(":");
    busy=true;
    try{
      if(cmd==="toggle")open=!open;
      if(cmd==="close")open=false;
      if(cmd==="prev"||cmd==="next")cursor=Math.max(1,(cursor??round)+(cmd==="prev"?-1:1));
      if(cmd==="go")cursor=Number(arg);
      if(cmd==="now")cursor=null;
      if(cmd==="time")time(app,paint.pastRound());
      if(cmd==="feed")time(app);
      if(cmd==="past"){cursor=Number(arg);time(app,cursor)}
      if(cmd==="new"||cmd==="item"){
        if(!await flush())return;
        if(cmd==="new")edit();
        else chooseTool(book.list().find(p=>p.id===arg));
      }
      if(cmd==="queue"||cmd==="present"){
        if(!await flush())return;
        if(book.active)change(null);
        open=false;if(cmd==="queue")s.openQueue();
      }
      if(cmd==="drafts"||cmd==="due"){
        const rows=book.list().filter(p=>cmd==="drafts"||p.round<=round).sort((a,b)=>a.round-b.round);
        popup(app,"Мои черновики",(cmd==="drafts"?'<button data-life="queue">Текущий раунд · заявки</button>':"")+
          rows.map((p,i)=>`<button class="art-btn" data-life="${i}">Р${p.round} · ${esc(p.title)}</button>`).join(""),async(k,d)=>{
            if(!await flush())return;
            d.close();
            if(k==="queue"){if(book.active)change(null);open=false;s.openQueue();paint()}
            else chooseTool(rows[Number(k)]);
          },"artarius art-plan-dialog");
      }
      paint();
    }catch(err){b.notify("warn",err.message)}finally{busy=false}
  });
  paint.pastRound=()=>open&&cursor!==null&&cursor<round?cursor:null;
  paint.hide=()=>glass.show(0);
  paint.destroy=()=>{unmountFrame(strip);position.dispose();glass.destroy()};
  return paint;
}
