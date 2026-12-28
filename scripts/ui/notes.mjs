import { notesFor,recipients,updateNote } from "../review/notes.mjs";
import { safeReason } from "../review/private.mjs";
const element=(tag,attrs={})=>Object.assign(document.createElement(tag),attrs);
const hint=(parent,text)=>parent.append(element("p",{textContent:text}));
function button(parent,label,click){
  const btn=element("button",{type:"button",className:"art-btn",textContent:label});
  parent.append(btn);
  btn.onclick=async ev=>{
    ev.stopPropagation();btn.disabled=true;
    try{await click()}catch(e){ui.notifications.warn(safeReason(e))}
    finally{btn.disabled=false}
  };
}

export function mountNotes(host,scene,object){
  const user=game.user;
  function paint(){
    if(!host.isConnected || user!==game.user)return;
    const records=notesFor(scene,object);
    host.replaceChildren();
    const top=element("div",{className:"art-row-btns"});
    host.append(top);
    button(top,"Скрыть все",paint);
    button(top,"Создать скрытую заметку",()=>write(top));
    const submit=async request=>{
      if(!host.isConnected||user!==game.user)return;
      const result=await updateNote(request);
      if(result?.skipped)ui.notifications.warn("Недоступные получатели пропущены · "+result.skipped);
      paint();
    };
    function write(parent,note){
      const area=element("textarea",{rows:5,maxLength:20000,value:note?.versions.at(-1).body??"",placeholder:"Текст заметки"});
      const form=element("div",{className:"ar-write"});
      if(parent.querySelector(".ar-write"))return;
      form.append(area);
      button(form,note?"Сохранить версию":"Сохранить",()=>submit(note?
        {op:"edit",id:note.id,body:area.value,version:note.versions.length}:{op:"create",object,scene,body:area.value}));
      button(form,"Отмена",()=>form.remove());
      parent.append(form);area.focus();
    }
    for(const [index,n] of records.entries()){
      const wrap=element("section"),body=element("div");
      button(wrap,"Скрытая заметка · "+(index+1),()=>{
        if(body.childNodes.length){body.replaceChildren();return}
        const fresh=notesFor(scene,object).find(x=>x.id===n.id);
        if(!fresh||user!==game.user)return paint();
        const latest=fresh.versions.at(-1);
        hint(body,latest.body);
        hint(body,"Автор · "+(game.users.get(n.author)?.name??"—")+" · Мастер видит запись всегда");
        if(fresh.versions.length>1){
          const history=element("details",{innerHTML:"<summary>Предыдущие версии</summary>"});
          for(const item of fresh.versions.slice(0,-1).reverse()){
            hint(history,(game.users.get(item.by)?.name??"—")+" · "+new Date(item.at).toLocaleString());
            hint(history,item.body);
          }
          body.append(history);
        }
        if(user.isGM||user.id===n.author)button(body,"Изменить",()=>write(body,fresh));
        const options=recipients();
        if(user.isGM){
          hint(body,"Знают · "+(fresh.readers.map(id=>game.users.get(id)?.name).filter(Boolean).join(", ")||"только мастер"));
          for(const ref of fresh.grants)button(body,"Отозвать · "+(options.find(o=>o.ref===ref)?.name??"Бывший участник"),
            ()=>submit({op:"revoke",id:n.id,target:ref}));
        }
        const list=element("details",{innerHTML:"<summary>Передать другим</summary>"});
        for(const target of options){
          if(target.ref==="user:"+user.id||fresh.grants?.includes(target.ref))continue;
          const label=element("label");
          label.append(element("input",{type:"checkbox",value:target.ref}),target.name+(target.ref.startsWith("actor:")?" · Демиург":""));
          list.append(label);
        }
        button(list,"Передать выбранным",()=>submit({op:"grant",id:n.id,targets:[...list.querySelectorAll("input:checked")].map(x=>x.value)}));
        body.append(list);
        button(body,"Передать всем",async()=>{
          const preview=await updateNote({op:"preview",id:n.id});
          if(!preview?.count)return ui.notifications.warn("Нет доступных получателей.");
          if(host.isConnected&&body.isConnected&&user===game.user&&confirm("Передать эту заметку всем игрокам, которые видят объект? Получателей — "+preview.count+". Отозвать доступ сможет только мастер."))
            await submit({op:"all",id:n.id,token:preview.token});
        });
      });
      wrap.append(body);host.append(wrap);
    }
  }
  paint();
  return paint;
}
