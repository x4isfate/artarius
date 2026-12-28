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

const reasons={access:"Нет доступа к объекту или действию.",body:"Введите текст до 20 000 знаков.",version:"Данные изменились. Откройте страницу снова.",empty:"Выберите получателей.",recipient:"Получатели не видят объект.",offline:"Мастер должен быть в игре.",mail:"Закрытый журнал недоступен. Проверьте права или повторите позже.",timeout:"Мастер не ответил. Проверьте результат перед повтором.",save:"Не удалось сохранить изменения. Мастеру нужно проверить права журналов."};
export const safeReason=e=>reasons[e?.reason]??reasons.save;
function failure(reason){return Object.assign(Error(reasons[reason]??reasons.save),{reason})}
export async function sendPrivate(action,data) {
  if(!game.users.activeGM)throw failure("offline");
  const request={id:randomId(),action,data};
  const box=mailbox(game.user);
  if(!box)throw failure("mail");
  let cancel;
  const response=new Promise((resolve,reject)=>{
    const end=()=>{clearTimeout(timer);Hooks.off?.("updateJournalEntry",hook)};
    cancel=end;
    const hook=Hooks.on("updateJournalEntry",(doc,change,options,sender)=>{
      if(doc.id!==box?.id||!game.users.get(sender)?.isGM)return;
      const reply=doc.getFlag(M,"reply");
      if(reply?.id!==request.id)return;
      end();
      if(reply.ok)resolve(reply.result);else reject(failure(reply.reason));
    });
    const timer=setTimeout(()=>{end();reject(failure("timeout"))},18000);
  });
  try{return (await Promise.all([writePersonal(game.user,{[`flags.${M}.request`]:request}).catch(()=>{throw failure("mail")}),response]))[1]}
  finally{cancel()}
}

// Process only live document updates attributed to the actual mailbox
// owner by Foundry. No public socket, no replay of flags on startup.
export async function receivePrivate(doc,change,sender,handlers) {
  if(!activeGM())return;
  const user=game.users.get(sender), request=change.flags?.[M]?.request;
  if(!user||user.isGM||typeof request?.id!=="string"||!request.id||mailbox(user)?.id!==doc.id)return;
  const current=doc.getFlag(M,"request");
  if(current?.id!==request.id || !Object.hasOwn(handlers,current.action) || doc.getFlag(M,"reply")?.id===request.id)return;
  let ok=false,result=null,reason=null;
  try { result=await handlers[current.action](user,current.data,request.id)??null; ok=true; }
  catch(e) { reason=Object.hasOwn(reasons,e.reason)?e.reason:"save"; }
  await doc.update({[`flags.${M}.reply`]:{id:request.id,ok,result,reason},
    ...(doc.getFlag(M,"request")?.id===request.id?{[`flags.${M}.-=request`]:null}:{})});
}
