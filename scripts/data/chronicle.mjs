import { getAtlas, getTypes, atlasStates, ownedActorIds } from "./store.mjs";
import { isCell } from "./world.mjs";
import { isHidden } from "./access.mjs";
import { randomId, formatStatus } from "../review/ops.mjs";
import { esc } from "../ui/dom.mjs";

export function publicFeature(st, types) {
  return !!st && !isHidden(st,types) && types.some(t=>t.id===st.system.typeId && !["gm","some"].includes(t.visibility?.mode));
}

// Only gameplay data. No descriptions, GM notes, image paths or player drafts.
function footprint(st) {
  const g=st.system.geometry??{};
  const pairs=a=>(a??[]).map(([x,y])=>[Number(x),Number(y)]);
  if(st.system.kind==="area")return pairs(g.cells).sort(([a,b],[c,d])=>a-c||b-d);
  if(st.system.kind==="line")return pairs(g.points);
  return [[Number(g.x),Number(g.y)]];
}
function levels(st){
  const read=x=>[formatStatus(x),...(x.statuses??[]).flatMap(read)];
  return [...(st.system.statuses??[]),...(st.system.aspects??[])].flatMap(read).filter(Boolean).sort();
}
export function eventOf(before,after,types,cell=null){
  if(!publicFeature(after,types)||(before&&!publicFeature(before,types)))return null;
  const kind=after.system.kind,now=footprint(after),old=before?footprint(before):[];
  const what=[],from=old[Math.floor(old.length/2)],to=now[Math.floor(now.length/2)];
  if(!before)what.push("Создание");
  else if(JSON.stringify(old)!==JSON.stringify(now)){
    what.push(kind==="area"?"Территория · "+old.length+" → "+now.length+" гекс.":kind==="line"?"Изменён путь":"Перемещение");
  }
  const was=before?levels(before):[],is=levels(after);
  if(JSON.stringify(was)!==JSON.stringify(is))what.push((was.join(", ")||"—")+" → "+(is.join(", ")||"—"));
  return what.length?{id:after.id,kind,...(isCell(cell)?{cell:[...cell]}:{from:from??null,to:to??null}),what:what.join(" · "),created:!before}:null;
}
// The activity trace is deliberately narrower than the history. Never copy
// arbitrary descriptions, links, art paths, private flags or draft text here.
export function historyOf(before,after,types,cell) {
  if (!after) return publicFeature(before,types)
    ? {id:before.id,kind:before.system.kind,what:"Удаление",deleted:true,name:before.name} : null;
  if (!publicFeature(after,types) || (before && !publicFeature(before,types))) return null;
  const play=eventOf(before,after,types,cell);
  if (!before) return {...play,impact:true};
  const what=play?[play.what]:[];
  const diff=k=>JSON.stringify(before.system[k])!==JSON.stringify(after.system[k]);
  if(before.name!==after.name)what.push("Название · "+before.name+" → "+after.name);
  if(before.text!==after.text)what.push("Изменено описание");
  if(diff("typeId"))what.push("Изменён тип");
  if(diff("layerId"))what.push("Изменён слой");
  if(diff("links"))what.push("Изменены связи");
  if(diff("demiurges")||diff("demiurge"))what.push("Изменены демиурги");
  if(!play&&(diff("statuses")||diff("aspects")))what.push("Изменены статусы или аспекты");
  if(!what.length && !["style","sort","blend","ext","geometry"].some(diff))return null;
  return {id:after.id,kind:after.system.kind,...play,impact:!!play,visual:!what.length,
    what:what.length?what.join(" · "):"Изменено оформление"};
}
export function credited(entries,sceneId,id){
  const matches=entries.filter(e=>e.claim.sceneId===sceneId&&e.claim.ops?.some(o=>o.id===id)).sort((a,b)=>a.claim.createdAt-b.claim.createdAt);
  const last=matches.at(-1);
  if(!last)return null;
  if(last.claim.actorId==="")return null;
  const ids=ownedActorIds(last.user),actor=last.claim.actorId||last.user.character?.id||(ids.length===1?ids[0]:null);
  return actor&&ids.includes(actor)?actor:null;
}

export const rounds=atlas=>atlas?.getFlag("artarius","round")||1;
export const pendingEvents=atlas=>atlas?.getFlag("artarius","events")??[];
const book=atlas=>game.journal.find(j=>j.getFlag("artarius","historyOf")===atlas.id);
export const chapters=atlas=>[...(book(atlas)?.pages??[])].filter(p=>p.getFlag("artarius","chapter")).sort((a,b)=>a.getFlag("artarius","chapter")-b.getFlag("artarius","chapter"));
export function events(atlas){
  return [...chapters(atlas).flatMap(p=>p.getFlag("artarius","events")??[]),...pendingEvents(atlas)].reverse();
}
let writing=Promise.resolve();
function serialize(fn){
  const task=writing.then(fn);
  writing=task.catch(err=>{console.error("Artarius | хроника",err);ui.notifications.warn("Не удалось сохранить хронику. Проверь права на журнал.")});
  return task;
}
export function recordEvents(atlas,changes){
  if(!changes.length||!game.user.isGM)return writing;
  return serialize(async()=>{
    const round=rounds(atlas);
    const add=changes.map(change=>({by:game.user.id,...change,round,key:randomId(),date:Date.now()}));
    await atlas.setFlag("artarius","events",[...pendingEvents(atlas),...add]);
  });
}

// Keep one compact public keyframe per completed round. Render only on demand.
export function snapshot(atlas){
  const types=getTypes(atlas),frame=[];
  for(const st of atlasStates(atlas).values()){
    if(!publicFeature(st,types))continue;
    const type=types.find(t=>t.id===st.system.typeId);
    const color=st.system.style?.color||type?.style?.color||type?.color;
    frame.push({id:st.id,kind:st.system.kind,points:footprint(st),color:/^#[0-9a-f]{6}$/i.test(color)?color:"#b9ad82"});
  }
  return frame;
}
export function endRound(scene,title){
  if(!game.user.isGM)throw Error("Только мастер завершает раунд");
  const atlas=getAtlas(scene),n=rounds(atlas);
  return serialize(async()=>{
    if(!atlas||getAtlas(scene)!==atlas||n!==rounds(atlas))throw Error("Карта или раунд изменились");
    const journal=book(atlas)??await JournalEntry.implementation.create({
      name:"Летопись · "+scene.name,ownership:{default:CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER},
      flags:{artarius:{historyOf:atlas.id}}
    });
    const types=getTypes(atlas),live=atlasStates(atlas);
    const pending=pendingEvents(atlas);
    const deleted=new Map(pending.filter(x=>x.deleted&&!live.has(x.id)).map(x=>[x.id,x.name]));
    const items=pending.filter(x=>publicFeature(live.get(x.id),types)||deleted.has(x.id))
      .map(x=>deleted.has(x.id)?{...x,name:deleted.get(x.id),deleted:true}:x);
    const name="Раунд "+n+(title?" · "+title:"");
    const plain=x=>esc(x).replaceAll("@","＠").replaceAll("[[","［［");
    const text=items.map(x=>"<p><b>"+plain(live.get(x.id)?.name??x.name)+"</b>"+(isCell(x.cell)?" · гекс "+x.cell.join(":"):"")+" · "+plain(x.what)+"</p>").join("");
    const page={name,type:"text",text:{content:"<h2>"+plain(name)+"</h2>"+text,format:CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML},
      flags:{artarius:{chapter:n,events:items,frame:snapshot(atlas)}}};
    const old=chapters(atlas).find(p=>p.getFlag("artarius","chapter")===n);
    if(old)await old.update(page);else await journal.createEmbeddedDocuments("JournalEntryPage",[page]);
    await atlas.update({"flags.artarius.round":n+1,"flags.artarius.events":[]});
  });
}
