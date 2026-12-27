import { getAtlas, getTypes, atlasStates, ownedActorIds } from "./store.mjs";
import { isCell } from "./world.mjs";
import { isHidden } from "./access.mjs";
import { randomId, formatStatus } from "../review/ops.mjs";
import { esc } from "../ui/dom.mjs";
import { L } from "../i18n.mjs";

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
// A change is a list of parts {k, a?, b?}: a and b are the values before and after.
// The text is rendered from the parts, so several edits of one round fold into one line.
function describe(parts){
  return parts.map(({k,a,b})=>k==="levels"?(a||"—")+" → "+(b||"—"):k==="cells"&&a===b?L("ART.Log.border"):L("ART.Log."+k,{from:a,to:b})).join(" · ");
}
const eventText=parts=>({parts,what:describe(parts)});

/** Fold the next edit of an object into the previous one. Null when the object is back to where it was. */
export function foldEvent(prev,next){
  const kept={...prev,...(next.cell?{cell:next.cell}:{to:next.to??prev.to}),name:next.name??prev.name};
  if(prev.created)return kept;
  const parts=prev.parts.map(p=>({...p}));
  for(const p of next.parts){
    const same=parts.find(x=>x.k===p.k);
    if(same)same.b=p.b;else parts.push({...p});
  }
  const changed=parts.filter(p=>p.k==="cells"||p.a===undefined||p.a!==p.b);
  const real=changed.filter(p=>p.k!=="style");
  if(!changed.length)return null;
  return {...kept,...eventText(real.length?real:changed),visual:!real.length,impact:!!(prev.impact||next.impact)};
}

export function eventOf(before,after,types,cell=null){
  if(!publicFeature(after,types)||(before&&!publicFeature(before,types)))return null;
  const kind=after.system.kind,now=footprint(after),old=before?footprint(before):[];
  const parts=[],from=old[Math.floor(old.length/2)],to=now[Math.floor(now.length/2)];
  if(!before)parts.push({k:"created"});
  else if(JSON.stringify(old)!==JSON.stringify(now)){
    parts.push(kind==="area"?{k:"cells",a:old.length,b:now.length}:{k:kind==="line"?"path":"moved"});
  }
  const was=before?levels(before):[],is=levels(after);
  if(JSON.stringify(was)!==JSON.stringify(is))parts.push({k:"levels",a:was.join(", "),b:is.join(", ")});
  return parts.length?{id:after.id,kind,...(isCell(cell)?{cell:[...cell]}:{from:from??null,to:to??null}),...eventText(parts),created:!before}:null;
}
// The activity trace is deliberately narrower than the history. Never copy
// arbitrary descriptions, links, art paths, private flags or draft text here.
export function historyOf(before,after,types,cell) {
  if (!after) return publicFeature(before,types)
    ? {id:before.id,kind:before.system.kind,...eventText([{k:"deleted"}]),deleted:true,name:before.name} : null;
  if (!publicFeature(after,types) || (before && !publicFeature(before,types))) return null;
  const play=eventOf(before,after,types,cell);
  if (!before) return {...play,impact:true};
  const parts=play?[...play.parts]:[];
  const diff=k=>JSON.stringify(before.system[k])!==JSON.stringify(after.system[k]);
  if(before.name!==after.name)parts.push({k:"name",a:before.name,b:after.name});
  if(before.text!==after.text)parts.push({k:"text"});
  if(diff("typeId"))parts.push({k:"type"});
  if(diff("layerId"))parts.push({k:"layer"});
  if(diff("links"))parts.push({k:"links"});
  if(diff("demiurges")||diff("demiurge"))parts.push({k:"demiurges"});
  if(!play&&(diff("statuses")||diff("aspects")))parts.push({k:"statuses"});
  if(!parts.length && !["style","sort","blend","ext","geometry"].some(diff))return null;
  return {id:after.id,kind:after.system.kind,...play,impact:!!play,visual:!parts.length,
    ...eventText(parts.length?parts:[{k:"style"}])};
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
  writing=task.catch(err=>{console.error("Artarius | хроника",err);ui.notifications.warn(L("ART.Log.failed"))});
  return task;
}
// The whole list travels with every write, so its length matters.
const MAX_EVENTS=2000;

/** Add changes to the open round. With fold, one person's edits of one object stay one row of the round. */
export function foldInto(list,changes,{round,by,fold=false,now=Date.now()}){
  const out=[...list];
  for(const change of changes){
    const row={by,...change,round,key:randomId(),date:now,...(fold?{direct:true}:{})};
    const n=out.findLastIndex(x=>x.id===row.id),last=out[n];
    if(!fold||!last?.direct||last.by!==row.by||last.round!==round){out.push(row);continue}
    // Made and removed, or removed and brought back by Ctrl+Z: nothing happened.
    if((row.deleted&&last.created)||(last.deleted&&row.created)){out.splice(n,1);continue}
    if(row.deleted||last.deleted){out.push(row);continue}
    const next=foldEvent(last,row);
    out.splice(n,1);
    if(next)out.push({...next,date:now,rev:(last.rev??0)+1});
  }
  while(out.length>MAX_EVENTS){
    const n=out.findIndex(x=>x.visual);
    out.splice(Math.max(0,n),1);
  }
  return out;
}
export function recordEvents(atlas,changes,{fold=false}={}){
  if(!changes.length||!game.user.isGM)return writing;
  return serialize(async()=>{
    await atlas.setFlag("artarius","events",foldInto(pendingEvents(atlas),changes,{round:rounds(atlas),by:game.user.id,fold}));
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
  if(!game.user.isGM)throw Error(L("ART.Log.gmOnly"));
  const atlas=getAtlas(scene),n=rounds(atlas);
  return serialize(async()=>{
    if(!atlas||getAtlas(scene)!==atlas||n!==rounds(atlas))throw Error(L("ART.Log.stale"));
    const journal=book(atlas)??await JournalEntry.implementation.create({
      name:L("ART.Life.feed")+" · "+scene.name,ownership:{default:CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER},
      flags:{artarius:{historyOf:atlas.id}}
    });
    const types=getTypes(atlas),live=atlasStates(atlas);
    const pending=pendingEvents(atlas);
    const deleted=new Map(pending.filter(x=>x.deleted&&!live.has(x.id)).map(x=>[x.id,x.name]));
    const items=pending.filter(x=>publicFeature(live.get(x.id),types)||deleted.has(x.id))
      .map(x=>deleted.has(x.id)?{...x,name:deleted.get(x.id),deleted:true}:x);
    const name=L("ART.Log.round",{n})+(title?" · "+title:"");
    const plain=x=>esc(x).replaceAll("@","＠").replaceAll("[[","［［");
    const text=items.map(x=>"<p><b>"+plain(live.get(x.id)?.name??x.name)+"</b>"+(isCell(x.cell)?" · "+L("ART.Log.hex",{hex:x.cell.join(":")}):"")+" · "+plain(x.what)+"</p>").join("");
    const page={name,type:"text",text:{content:"<h2>"+plain(name)+"</h2>"+text,format:CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML},
      flags:{artarius:{chapter:n,events:items,frame:snapshot(atlas)}}};
    const old=chapters(atlas).find(p=>p.getFlag("artarius","chapter")===n);
    if(old)await old.update(page);else await journal.createEmbeddedDocuments("JournalEntryPage",[page]);
    await atlas.update({"flags.artarius.round":n+1,"flags.artarius.events":[]});
  });
}
