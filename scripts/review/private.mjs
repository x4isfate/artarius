import { MODULE_ID as M } from "../constants.mjs";
import { mailbox, writePersonal } from "./mailbox.mjs";
import { randomId } from "./ops.mjs";

// A player's mailbox is writable by its owner. Never trust a decision, a
// grant or the sender's identity from it. The GM's index is world-scoped.
export function activeGM() {
  return game.user.isGM && game.users.activeGM?.isSelf!==false;
}
let tail=Promise.resolve();
export function withVault(fn) {
  const job=tail.then(async()=>{
    if(!activeGM())throw Error("Нужен действующий мастер.");
    let id=game.settings.get(M,"decisionVault");
    if(!id) {
      const doc=await JournalEntry.implementation.create({name:"Артарий · Решения мастера",ownership:{default:0}});
      await game.settings.set(M,"decisionVault",doc.id);
      id=doc.id;
    }
    const doc=game.journal.get(id);
    if(!doc || doc.ownership?.default!==0 || Object.entries(doc.ownership).some(([k,v])=>v>0&&!game.users.get(k)?.isGM))
      throw Error("Проверьте доступ к журналу решений мастера.");
    return fn(doc);
  });
  tail=job.catch(()=>{});
  return job;
}

export async function sendPrivate(action,data) {
  if(!game.users.activeGM)throw Error("Для этого действия мастер должен быть в игре.");
  const request={id:randomId(),action,data};
  const box=mailbox(game.user);
  const response=new Promise((resolve,reject)=>{
    const end=()=>{clearTimeout(timer);Hooks.off?.("updateJournalEntry",hook)};
    const hook=Hooks.on("updateJournalEntry",(doc,change,options,sender)=>{
      if(doc.id!==box?.id||!game.users.get(sender)?.isGM)return;
      const reply=doc.getFlag(M,"reply");
      if(reply?.id!==request.id)return;
      end();
      if(reply.ok)resolve();else reject(Error("Действие недоступно или данные изменились. Обновите страницу."));
    });
    const timer=setTimeout(()=>{end();reject(Error("Нет ответа мастера. Проверьте результат перед повтором."))},18000);
  });
  await Promise.all([writePersonal(game.user,{[`flags.${M}.request`]:request}),response]);
}

// Process only live document updates attributed to the actual mailbox
// owner by Foundry. No public socket, no replay of flags on startup.
export async function receivePrivate(doc,change,sender,handlers) {
  if(!activeGM())return;
  const user=game.users.get(sender), request=change.flags?.[M]?.request;
  if(!user||user.isGM||typeof request?.id!=="string"||!request.id||mailbox(user)?.id!==doc.id||!Object.hasOwn(handlers,request.action))return;
  const current=doc.getFlag(M,"request");
  if(current?.id!==request.id || current.action!==request.action || doc.getFlag(M,"reply")?.id===request.id)return;
  let ok=false;
  try { await handlers[request.action](user,current.data,request.id); ok=true; }
  catch { /* No private input or journal contents in diagnostics. */ }
  await doc.update({[`flags.${M}.reply`]:{id:request.id,ok},
    ...(doc.getFlag(M,"request")?.id===request.id?{[`flags.${M}.-=request`]:null}:{})});
}
