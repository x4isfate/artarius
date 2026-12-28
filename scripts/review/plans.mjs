import { checkTopology } from "./parts.mjs";
import { withFolderLayers } from "../data/folders.mjs";
import { MODULE_ID as M } from "../constants.mjs";
import { rounds } from "../data/chronicle.mjs";
import { visibleStates, checkOps } from "../data/access.mjs";
import { atlasStates, revOf, pendingClaimOps, commitOps } from "../data/store.mjs";
import { buildApplyPlan, addToDraft, applyOps, conflictOf, draftOps, settleOps } from "./ops.mjs";
import { mailbox, writePersonal } from "./mailbox.mjs";
import { sendPlanClaim } from "./claims.mjs";

// No fallback to user or scene flags. The master has no player mailbox.
function journal(user) {
  if(!user.isGM)return mailbox(user);
  return game.journal.find(doc=>{
    if(doc.getFlag(M,"planner")!==user.id || doc.ownership?.default!==0)return false;
    return Object.entries(doc.ownership).every(([id,n])=>!n||game.users.get(id)?.isGM);
  });
}
const key=scene=>"plans."+scene.id;
const read=(box,scene)=>foundry.utils.deepClone(box?.getFlag(M,key(scene))??[]);
const dictionary=ops=>Object.fromEntries(ops.map(op=>[op.id,op]));
function error(message){throw Error(message)}

export class PlanBook {
  constructor(backend){this.b=backend}
  get active(){
    const a=this.selection;
    return a?.user===game.user && a.scene===canvas?.scene ? a.id : null;
  }
  list(){
    if(!canvas?.scene)return [];
    return read(journal(game.user),canvas.scene);
  }
  current(){return this.active?this.list().find(p=>p.id===this.active):null}
  async idle(){await this.tail}
  select(id){
    if(id&&!this.list().some(p=>p.id===id))error("План недоступен.");
    this.selection=id?{id,scene:canvas.scene,user:game.user}:null;
    this.b.emit();
  }
  // Serialize writes per editor. Capture the context before any await.
  change(fn,create=false){
    const user=game.user,scene=canvas.scene,atlas=this.b.atlas;
    const valid=()=>user===game.user&&scene===canvas.scene&&atlas===this.b.atlas&&atlas;
    const job=async()=>{
      if(!valid())error("Сцена изменилась. Откройте ленту заново.");
      let box=journal(user);
      if(!box&&user.isGM&&create){
        await JournalEntry.implementation.create({name:"Планы мастера",ownership:{default:0},flags:{[M]:{planner:user.id}}});
        box=journal(user);
      }
      if(!box||!valid())error("Личное хранилище недоступно. Проверьте подключение мастера.");
      const list=read(box,scene);
      const result=await fn(list,scene,atlas);
      if(!valid()||journal(user)!==box)error("Доступ к плану изменился.");
      const patch={[`flags.${M}.${key(scene)}`]:list};
      if(result?.claim)await sendPlanClaim(result.claim,scene,patch);
      else if(user.isGM)await box.update(patch);
      else await writePersonal(user,patch);
      if(this.active&&!list.some(p=>p.id===this.active))this.selection=null;
      this.b.emit();
      return result;
    };
    const next=(this.tail??Promise.resolve()).then(job);
    this.tail=next.catch(()=>{});
    return next;
  }
  create(title,round){
    return this.change((list,scene,atlas)=>{
      if(!title.trim()||!Number.isSafeInteger(round)||round<=rounds(atlas))error("Укажите название и будущий раунд.");
      const id=this.b.newId();
      list.push({id,title:title.trim().slice(0,100),round,ops:[],revision:1});
      return id;
    },true);
  }
  modify(id,revision,fn){
    return this.change((list,scene,atlas)=>{
      const p=list.find(a=>a.id===id);
      if(!p||p.revision!==revision)error("План изменился. Откройте его заново.");
      p.revision++;
      return fn(p,list,scene,atlas);
    });
  }
  move(p,round){
    return this.modify(p.id,p.revision,(item,list,scene,atlas)=>{
      if(!Number.isSafeInteger(round)||round<=rounds(atlas))error("Выберите будущий раунд.");
      item.round=round;
    });
  }
  cancel(p){return this.modify(p.id,p.revision,(item,list)=>{list.splice(list.indexOf(item),1)})}
  accessible(base){
    return visibleStates(base,game.user.id,game.user.isGM,this.b.myActorIds(),this.b.types());
  }
  preview(){
    const base=atlasStates(this.b.atlas), allowed=this.accessible(base);
    const ops=(this.current()?.ops??[]).filter(op=>op.action==="create"?!base.has(op.id):allowed.has(op.id));
    return this.accessible(applyOps(allowed,ops));
  }
  save(ops){
    const id=this.active;
    return this.change((list,scene,atlas)=>{
      const p=list.find(a=>a.id===id);
      if(!p)error("План больше недоступен.");
      let draft=dictionary(p.ops);
      const base=atlasStates(atlas);
      if(p.ops.some(o=>conflictOf(o,revOf(atlas,o.id))))error("Мир изменился. Создайте новый план по актуальной карте.");
      for(const op of ops){
        if(!op.id)error("У изменения нет объекта.");
        draft=addToDraft(draft,{...op,baseRev:revOf(atlas,op.id)??null});
      }
      p.ops=settleOps(draftOps(draft),k=>base.get(k));
      p.revision++;
      return {skipped:[]};
    });
  }
  send(p){
    return this.modify(p.id,p.revision,async(item,list,scene,atlas)=>{
      if(rounds(atlas)<item.round)error("Срок плана ещё не наступил.");
      const ops=item.ops,base=this.accessible(atlasStates(atlas));
      if(!ops.length)error("В плане нет изменений карты.");
      if(ops.some(o=>conflictOf(o,revOf(atlas,o.id))||(o.action!=="create"&&!base.has(o.id))))
        error("Мир изменился. Сверьте план с текущей картой.");
      if(!game.user.isGM){
        const busy=new Set(pendingClaimOps(game.user,scene.id).map(o=>o.id));
        if(ops.some(o=>busy.has(o.id)))error("Сначала дождитесь решения по заявке на этот объект.");
        if(checkOps(ops,id=>base.get(id),this.b.permissions(),game.user.id,this.b.myActorIds()).denied.length)
          error("Для части изменений больше нет прав.");
      }
      checkTopology(base,buildApplyPlan(ops,id=>revOf(atlas,id)),withFolderLayers(this.b.types(),this.b.folders()),this.b.layers());
      list.splice(list.indexOf(item),1);
      if(!game.user.isGM)return {claim:{title:item.title,ops,planId:item.id}};
      const result=await commitOps(ops,scene,{planned:true});
      if(!result||result.skipped?.length)error("Событие не исполнено. Проверьте изменения.");
    });
  }
}
