import { MODULE_ID as M } from "../constants.mjs";
import { canSee } from "../data/access.mjs";
import { getAtlas, getTypes, ownedActorIds, pageToState } from "../data/store.mjs";
import { randomId } from "./ops.mjs";
import { withVault, activeGM, sendPrivate } from "./private.mjs";

const deny=(reason="access")=>{throw Object.assign(Error("Действие недоступно."),{reason})};
const previews=new Map();
const userRef=u=>"user:"+u.id;
function allowedObject(user,note) {
  const scene=game.scenes.get(note.scene);
  if(!scene)return false;
  const atlas=getAtlas(scene), page=atlas?.pages.get(note.object);
  if(!page||!page._source?.system?.kind)return false;
  if(user.isGM)return true;
  if(page.testUserPermission&&!page.testUserPermission(user,"OBSERVER"))return false;
  // Foundry displays the active scene to players without granting access
  // to its directory entry. The atlas page and Artarius still gate reading.
  if(!scene.active && game.scenes.active?.id!==scene.id && scene.testUserPermission&&!scene.testUserPermission(user,"OBSERVER"))return false;
  return canSee(pageToState(page),user.id,false,ownedActorIds(user),getTypes(atlas));
}
const readers=ref=>game.users.filter(u=>!u.isGM&&(ref===userRef(u)||ownedActorIds(u).some(id=>ref==="actor:"+id)));
const knows=(note,user)=>user.isGM||note.grants.includes(userRef(user))||ownedActorIds(user).some(id=>note.grants.includes("actor:"+id));
const canRead=(note,user)=>knows(note,user)&&allowedObject(user,note);
const audience=note=>game.users.filter(u=>!u.isGM&&canRead(note,u)).map(u=>u.id);
function revision(user,body) {
  if(typeof body!=="string"||!body.trim()||body.length>20000)deny("body");
  return {by:user.id,at:Date.now(),body:body.trim()};
}

// No ACL or object from the caller is used on update. All permissions refer
// to the canonical record and the current Foundry owners, including on share.
function change(notes,user,req) {
  if(req.op==="create"){
    const note={id:randomId(),scene:req.scene,object:req.object,author:user.id,
      grants:user.isGM?[]:[userRef(user)],versions:[revision(user,req.body)]};
    if(!allowedObject(user,note))deny();
    notes.push(note);return;
  }
  const note=notes.find(x=>x.id===req.id);
  if(!note||!canRead(note,user))deny();
  if(req.op==="edit"){
    if(!user.isGM&&user.id!==note.author)deny();
    if(req.version!==note.versions.length)deny("version");
    note.versions.push(revision(user,req.body));
  }else if(req.op==="grant"){
    if(!Array.isArray(req.targets)||!req.targets.length)deny("empty");
    const refs=req.targets.filter(ref=>readers(ref).some(u=>allowedObject(u,note)));
    if(!refs.length)deny("recipient");
    note.grants=[...new Set([...note.grants,...refs])];
    return {skipped:req.targets.length-refs.length};
  }else if(req.op==="all"||req.op==="preview"){
    const ids=game.users.filter(u=>!u.isGM&&allowedObject(u,note)).map(userRef).sort();
    const token=randomId(), signature=JSON.stringify([note.id,ids]);
    if(req.op==="preview"){
      previews.set(user.id,{token,signature,until:Date.now()+120000});
      return {count:ids.length,token};
    }
    const p=previews.get(user.id);
    if(!p||p.token!==req.token||p.signature!==signature||Date.now()>p.until)deny("version");
    previews.delete(user.id);
    note.grants=[...new Set([...note.grants,...ids])];
  }else if(req.op==="revoke"&&user.isGM){
    note.grants=note.grants.filter(ref=>ref!==req.target);
  }else deny();
}

// One GM-owned, read-only journal per recipient. Publish only that reader's
// records. No global scene flag, atlas index or broadcast note event.
function isShelf(doc,id){
  return doc?.ownership?.default===0&&doc.ownership[id]===2&&doc.getFlag(M,"reader")===id&&
    Object.entries(doc.ownership).every(([k,v])=>v<=0||k===id||game.users.get(k)?.isGM);
}
export function projectNotes(notes,user) {
  return notes.filter(n=>canRead(n,user)).map(({grants,...record})=>structuredClone(record));
}
async function publish(doc,notes){
  const shelves=doc.getFlag(M,"shelves")??{};
  for(const user of game.users){
    if(user.isGM)continue;
    const items=projectNotes(notes,user);
    let shelf=game.journal.get(shelves[user.id]);
    if(!shelf&&!items.length)continue;
    if(!shelf){
      shelf=await JournalEntry.implementation.create({name:"Артарий · Личное",ownership:{default:0,[user.id]:2},flags:{[M]:{reader:user.id}}});
      shelves[user.id]=shelf.id;
      await doc.setFlag(M,"shelves",shelves);
    }
    if(!isShelf(shelf,user.id))deny();
    if(JSON.stringify(items)!==JSON.stringify(shelf.getFlag(M,"records")??[]))await shelf.setFlag(M,"records",items);
  }
}

export function changeNote(user,req,token=randomId()){
  if(!activeGM()||!user||game.users.get(user.id)!==user)deny();
  return withVault(async doc=>{
    const data=doc.getFlag(M,"archive")??{notes:[],receipts:[]};
    let result;
    if(!data.receipts.includes(token)){
      result=change(data.notes,user,req);
      if(req.op==="preview")return result;
      data.receipts=[...data.receipts.slice(-127),token];
      await doc.setFlag(M,"archive",data);
    }
    await publish(doc,data.notes);
    return result;
  });
}
export function updateNote(req){
  return game.user.isGM?changeNote(game.user,req):sendPrivate("note",req);
}

let timer;
export function refreshRecipients(){
  if(!activeGM()||!game.settings.get(M,"decisionVault"))return;
  clearTimeout(timer);
  timer=setTimeout(()=>withVault(doc=>publish(doc,doc.getFlag(M,"archive")?.notes??[]))
    .catch(()=>ui.notifications.warn("Проверьте доступ к личным журналам.")),200);
}

export function notesFor(scene,object){
  const user=game.user;
  if(user.isGM){
    const doc=game.journal.get(game.settings.get(M,"decisionVault"));
    return (doc?.getFlag(M,"archive")?.notes??[]).filter(n=>n.scene===scene&&n.object===object)
      .map(n=>({...n,readers:audience(n)}));
  }
  const shelf=game.journal.find(j=>isShelf(j,user.id));
  return (shelf?.getFlag(M,"records")??[]).filter(n=>n.scene===scene&&n.object===object&&allowedObject(user,n));
}
export function recipients(){
  const users=game.users.filter(u=>!u.isGM);
  const actors=new Set(users.flatMap(ownedActorIds));
  return [...users.map(u=>({ref:userRef(u),name:u.name})),...[...actors].map(id=>({
    ref:"actor:"+id,name:game.actors.get(id)?.name??"Демиург"
  }))];
}
