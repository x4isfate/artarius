import { raise } from "./layering.mjs";
import { demiurgesOf } from "../data/access.mjs";
import { movable } from "./panel-position.mjs";
import { mountFrame } from "./gaze-frame.mjs";
import { esc, icon } from "./dom.mjs";
import { reviewRows,styles } from "../review/parts.mjs";
import { reviewFields } from "../review/claims.mjs";
import { sendPrivate } from "../review/private.mjs";
import { plain } from "../review/describe.mjs";
import { MARK_SHAPES,shapeSwatch } from "../data/mark-shape.mjs";
import { resolveStyleOf, changeAppearance } from "../canvas/style.mjs";
import { cellKey,layerIdOf } from "../data/world.mjs";

const names={name:"Название",text:"Описание",create:"Создание",delete:"Удаление",typeId:"Тип",geometry:"На карте",
  demiurge:"Демиурги",links:"Связь",layerId:"Слой",sort:"Порядок",blend:"Смешивание",visibility:"Видимость",
  statuses:"Статус",aspects:"Аспект"};
const terms={circle:"Круг",triangle:"Треугольник",square:"Квадрат",diamond:"Ромб",hexagon:"Шестиугольник",shield:"Щит",
  none:"Нет",hatch:"Штриховка",crosshatch:"Сетка",vertical:"Полосы",dots:"Точки",cross:"Крест",solid:"Сплошная",dash:"Штрих",dot:"Пунктир",
  all:"По типу",open:"Все",gm:"Мастер",some:"Выбранные игроки",curved:"Изгиб",straight:"Прямая",rounded:"Скругление",along:"Вдоль",
  replace:"Замена",multiply:"Умножение",screen:"Осветление",overlay:"Перекрытие",normal:"Обычное",add:"Сложение",mix:"Смешивание"};
const title=field=>names[field]??styles[field.slice(6)]??"Свойство";
const captions={offer:"Предложение мастера",accept:"Принято",reject:"Отклонено",return:"Возвращено на доработку"};
const color=v=>/^#[a-f0-9]{6}$/i.test(v)?v:"#b9a883";
const text=v=>esc(plain(v,Infinity));
const img=v=>v&&!/^(?:javascript|data|https?):/i.test(v)?`<img alt="Значок" src="${esc(v)}">`:"—";
const button=(action,label,data="")=>`<button type="button" class="art-btn" data-action="reviewRow" data-do="${action}" ${data}>${label}</button>`;
const list=v=>Array.isArray(v)?v:[v];
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function delta(a,b){
  const keys=new Set(a);
  return [...new Set(b)].filter(k=>!keys.has(k)).length;
}
function geometry(g,kind,old,unit) {
  if(!g)return "—";
  if(kind==="object"){
    const d=old?.cell&&g.cell ? (Math.abs(old.cell[0]-g.cell[0])+Math.abs(old.cell[1]-g.cell[1])):0;
    const px=old&&Math.hypot(g.x-old.x,g.y-old.y);
    return esc(g.cell?.join(":")??[g.x,g.y].map(Math.round).join(", "))+(px?` · ${(px/unit).toFixed(1)} шир. гекса`:d?" · перенос":"");
  }
  const area=kind==="area";
  const parts=v=>area?(v?.cells??[]).map(cellKey):(v?.points??[]).slice(1).map((p,i)=>v.points[i]+"→"+p);
  const a=parts(old), b=parts(g);
  const len=area?`${b.length} гекс.`:`${Math.round(g.points.slice(1).reduce((n,p,i)=>n+distance(g.points[i],p),0))} px · ${b.length} отр.`;
  return len+(old?` · +${delta(a,b)} / −${delta(b,a)}`:"")+(g.segments??[]).map(s=>`<small>${esc(s.name)} · ${+s.from+1}–${+s.to+1}</small>`).join("");
}
function value(app,r,v,old=false) {
  const {field,kind}=r,s=app.studio,b=app.backend;
  const named=(items,id)=>esc(items.find(x=>x.id===id)?.name??"Нет доступа");
  const st=s.states.get(r.id);
  if(field.startsWith("style.")&&v==null&&st) v=resolveStyleOf({...st,system:{...st.system,style:{}}},s.layerTypes)[field.slice(6)];
  if(v==null||v==="")return "—";
  if(field==="name"||field==="text")return text(v);
  if(field==="geometry")return geometry(v,kind,old?null:r.before,s.grid.radius*Math.sqrt(3));
  if(field==="create"||field==="delete"){
    const sys=v.system;
    const items={name:v.name,text:v.text,typeId:sys.typeId,geometry:sys.geometry,layerId:sys.layerId,blend:sys.blend,sort:sys.sort,
      statuses:sys.statuses,aspects:sys.aspects,demiurge:sys.demiurges,links:sys.links,visibility:sys.visibility,
      ...Object.fromEntries(Object.entries(sys.style??{}).filter(([k])=>Object.hasOwn(styles,k)).map(([k,x])=>["style."+k,x]))};
    return Object.entries(items).filter(([,x])=>x!=null&&x!==""&&(!Array.isArray(x)||x.length)).map(([k,x])=>
      `<div><small>${title(k)}</small> ${value(app,{...r,field:k,before:null},x,true)}</div>`).join("");
  }
  if(field==="typeId")return named(s.layerTypes,v);
  if(field==="layerId")return named(s.layers,v);
  if(field==="demiurge")return v.map(id=>named(b.actors(),id)).join(", ")||"—";
  if(field==="links")return list(v).map(l=>esc(l.role||"Связь")+" · "+esc(s.states.get(l.target)?.name??"Новый или недоступный объект")).join("<br>");
  if(field==="visibility")return esc(terms[v.mode]??"По типу")+(v.mode==="some"?" · "+(v.users??[]).map(id=>named(b.players(),id)).join(", "):"");
  if(["statuses","aspects"].includes(field))return list(v).map(x=>{
    const glyph=app.uEntryGlyph(x,field==="aspects");
    return glyph.html+" "+esc(x.name)+(x.value!=null?" · "+esc(x.value)+(x.max?"/"+esc(x.max):""):"")+
      (x.description?"<small>"+text(x.description)+"</small>":"")+(x.statuses?.length?value(app,{...r,field:"statuses"},x.statuses):"");
  }).join("<br>");
  if(field==="style.icon")return img(v);
  if(/color$/i.test(field))return `<i class="ar-swatch" style="background:${color(v)}" title="${esc(v)}"></i>`;
  if(field==="style.shape"&&kind==="object")return shapeSwatch(v)+" "+esc(terms[v]??"Круг");
  if(field==="style.pattern"&&kind==="area")return `<span class="ar-pattern" data-weave="${esc(v)}"></span> ${esc(terms[v]??"Узор")}`;
  if(field==="style.size") {
    const size=Math.max(8,Math.min(64,Math.round(Number(v)*48)));
    const from=r.before??(st&&resolveStyleOf(st,s.layerTypes).size);
    return `<span class="ar-size" style="width:${size}px;height:${size}px">${st?app.uFeatureIcon(st):icon("location-dot")}</span> ${Math.round(v*100)}% гекса${!old&&from?` · ${Math.round(v/from*100)}% от прежнего`:""}`;
  }
  if(typeof v==="boolean")return v?"Да":"Нет";
  const label=esc(Object.hasOwn(terms,v)?terms[v]:v);
  if(kind==="line"&&/^style\.(pattern|widthStart|widthEnd|dash|gap|meander|shape|bend)$/.test(field)){
    const k=field.slice(6), w=k.startsWith("width")?Math.max(1,Math.min(16,+v)):3;
    const dash=v==="dot"?"2 5":v==="dash"?"9 4":k==="dash"?Number(v)+" 4":k==="gap"?"6 "+Number(v):"none";
    const bend=["meander","bend"].includes(k)?Math.min(18,Number(v)*17):v==="straight"?0:9;
    return `<svg viewBox="0 0 90 26" width="90" height="26"><path d="M2 13 Q24 ${13-bend} 45 13 T88 13" fill="none" stroke="#efc986" stroke-width="${w}" stroke-dasharray="${dash}"/></svg> ${label}`;
  }
  return label;
}
function rowView(app,r,result=false){
  const suffix=["statuses","aspects","links"].includes(r.field)?(r.before==null?" · добавление":r.after==null?" · снятие":" · изменение"):"";
  const val=(v,old)=>value(app,r,v,old);
  return `<div class="ar-line"><strong>${esc(r.object??app.studio.states.get(r.id)?.name??r.after?.name)} · ${esc(title(r.field)+suffix)}</strong>
    <div><small>Было</small>${val(r.before,true)}</div><div><small>Игрок</small>${val(r.after)}</div>
    ${result?`<div><small>${result}</small>${val(r.final)}</div>`:""}</div>`;
}
export function historyView(app,c,gm=false){
  if(!c.history?.length)return "";
  const done=c.history.filter(h=>["accept","reject"].includes(h.action)).reduce((n,h)=>n+h.rows.length,0);
  return `<details class="ar-history" ${c.offer?"open":""}><summary>Рассмотрено · ${done} · История решений</summary>${c.history.map(h=>
    `<section><b>${esc(captions[h.action])} · ${esc(game.users.get(h.by)?.name)} · №${+h.revision}</b> <small>${esc(new Date(h.at).toLocaleString())}</small> ${text(h.comment)}
    ${h.rows.map(r=>rowView(app,r,h.action==="accept"?"Принято":h.action==="offer"?"Мастер":"")).join("")}</section>`).join("")}</details>
    ${c.offer?gm?"<p>Ждём ответа игрока</p>":`<div class="art-row-btns" data-claim-row="${esc(c.id)}" data-offer="${esc(c.offer.id)}">${button("agree","Согласиться")}${button("return","На доработку")}</div>`:""}`;
}

export function reviewView(app,c,base,blocked) {
  if(!c.ops.length)return "";
  const s=app.studio;
  let rows;
  try { rows=reviewRows(c.ops,base,s.layerTypes,s.layers); }
  catch { return "<p>Не удалось сравнить объект. Проверьте его версию.</p>"; }
  const decided=(c.history??[]).filter(h=>["accept","reject"].includes(h.action)).reduce((n,h)=>n+h.rows.length,0);
  return `<section class="ar-review">${button("book","Страницы мира",blocked?"data-readonly":"")} · ${decided} из ${decided+rows.length} ${c.offer?"· Ждём ответа":c.status==="check"?"· Ждём броска":""}</section>`;

}


const el=(tag,attrs={})=>Object.assign(document.createElement(tag),attrs);
const optionList=(xs,sel)=>xs.map(x=>`<option value="${esc(x.id)}" ${sel.includes(x.id)?"selected":""}>${esc(x.name)}</option>`).join("");
const choices=xs=>xs.map(id=>({id,name:terms[id]??id}));
function editor(app,holder,r,val,set) {
  const {field,kind}=r, key=field.slice(6), s=app.studio;
  const line=el("section");
  holder.append(line);
  line.append(el("b",{textContent:title(field)}));
  const select=(items,selected,change,multi=false)=>{
    const input=el("select",{multiple:multi,innerHTML:optionList(items,list(selected))});
    input.onchange=()=>change(multi?[...input.selectedOptions].map(o=>o.value):input.value);
    line.append(input);
  };
  const input=(v,change,type="text",label=title(field))=>{
    const f=el(type==="textarea"?"textarea":"input");
    if(type!=="textarea")f.type=type;
    f.setAttribute("aria-label",label);f.value=v??"";
    if(type==="number")f.step="any";
    f.oninput=()=>change(type==="number"?f.valueAsNumber:f.value);
    line.append(f);return f;
  };
  if(field==="delete"){line.append(" · удаление целиком");return}
  if(field==="create"){
    const state=structuredClone(val);
    const sys=state.system;
    for(const k of ["name","text","geometry","typeId","layerId","sort","blend","visibility",
      ...["statuses","aspects","links"].filter(x=>sys[x]?.length),
      ...Object.keys(resolveStyleOf(state,s.layerTypes)).filter(x=>Object.hasOwn(styles,x)).map(x=>"style."+x)]){
      const target=["name","text"].includes(k)?state:k.startsWith("style.")?(sys.style??={}):sys;
      const prop=k.replace("style.","");
      editor(app,line,{...r,field:k,before:null},target[prop]??resolveStyleOf(state,s.layerTypes)[prop],v=>{
        if(target===sys.style)changeAppearance(target,prop,v,{kind,emoji:sys.style.emoji,terrain:kind==="area"&&layerIdOf(state,s.layerTypes)==="terrain"});
        else target[prop]=v;
        set(state);
      });
    }
    return;
  }
  if(field==="geometry")return;
  if(field==="text")return input(plain(val,Infinity),v=>set(esc(v).replaceAll("\n","<br>")),"textarea");
  if(field==="style.icon"){
    const box=el("div"), model={icon:val};line.append(box);
    function refresh(){
      box.innerHTML=app.renderIconPicker(model,{title:false});
      box.querySelectorAll("label,.art-hint").forEach(e=>e.remove());
      const search=box.querySelector('[type="search"]');
      search.oninput=()=>{model.iconQuery=search.value;refresh();box.querySelector('[type="search"]').focus()};
      box.querySelector('[type="text"]').onchange=e=>pick(e.target.value);
    }
    function pick(path){model.icon=path;set(path);refresh()}
    box.onclick=e=>{
      const btn=e.target.closest("[data-action]");
      if(!btn)return;
      if(btn.dataset.icon)pick(btn.dataset.icon);
      else if(btn.dataset.cat){model.iconCat=btn.dataset.cat;refresh()}
      else if(btn.dataset.action==="browseIcon")app.backend.pickFile(val,pick);
    };
    refresh();return;
  }
  if(field==="typeId")return select(s.layerTypes.filter(t=>t.kind===kind&&(!t.personal||t.id===val)),val,set);
  if(field==="layerId")return select([{id:"",name:"По типу"},...s.layers],val,set);
  if(field==="demiurge")return select(app.backend.actors(),val,set,true);
  if(field==="visibility"){
    const v=structuredClone(val??{mode:"all",users:[]});
    select(choices(["all","open","gm","some"]),v.mode,m=>{v.mode=m;set({...v,users:m==="some"?v.users:[]})});
    select(app.backend.players(),v.users,x=>{v.users=x;if(v.mode==="some")set(v)},true);return;
  }
  if(["statuses","aspects","links"].includes(field)){
    if(!val){line.append(" · снятие целиком");return}
    const data=structuredClone(val);
    for(const entry of list(data)){
      if(field==="links"){
        select([...s.states.values()].filter(st=>st.id!==r.id),entry.target,v=>{entry.target=v;set(data)});
        input(entry.role,v=>{entry.role=v;set(data)});continue;
      }
      for(const [k,l] of [["name","Название"],["description","Описание"],["value","Значение"],["max","Максимум"]]){
        const num=["value","max"].includes(k);
        line.append(el("small",{textContent:l}));
        input(entry[k],v=>{entry[k]=num&&!Number.isFinite(v)?null:v;set(data)},num?"number":"text",l);
      }
    }
    return;
  }
  if(field==="style.shape")return select(choices(kind==="object"?MARK_SHAPES:["straight","rounded","curved"]),val,set);
  if(field==="style.pattern")return select(choices(kind==="area"?["none","hatch","crosshatch","cross","dots","vertical"]:["solid","dash","dot"]),val,set);
  if(field==="style.labelMode")return select(choices(["none","straight",kind==="line"?"along":"curved"]),val,set);
  if(field==="blend")return select(choices([...new Set([val,"replace","multiply","screen","overlay"])]),val,set);
  if(/color$/i.test(field))return input(color(val),set,"color");
  if(typeof val==="boolean")return select([{id:"yes",name:"Да"},{id:"no",name:"Нет"}],val?"yes":"no",k=>set(k==="yes"));
  if(field==="style.size"){
    const old=r.before??resolveStyleOf(s.states.get(r.id)??{system:{}},s.layerTypes).size??val;
    const percent=el("output");
    const update=n=>{percent.textContent=Math.round(100*n/old)+"% от текущего размера";set(n)};
    const f=input(val,n=>{bar.value=n;update(n)},"number");
    const bar=input(val,v=>{f.value=v;update(+v)},"range");
    for(const i of [bar,f])Object.assign(i,{min:"0.2",max:String(Math.max(2,val??1)),step:"0.01",value:val});
    line.append(percent);percent.textContent=Math.round(100*val/old)+"% от текущего размера";return;
  }
  input(val,set,typeof val==="number"?"number":"text");
}

function mapEditor(app,box,rows,changes,refresh){
  const s=app.studio, grid=s.grid;
  const parts=rows.filter(r=>["create","delete","geometry"].includes(r.field));
  if(!parts.length)return;
  const ref=r=>r.field==="geometry"?s.states.get(r.id):r.after??r.before;
  const proposed=r=>r.field==="geometry"?r.after:r.after?.system.geometry;
  const current=r=>changes[r.key]??r.after;
  const geometryOf=r=>r.field==="geometry"?current(r):current(r)?.system.geometry;
  const select=el("select",{innerHTML:optionList(parts.map(r=>({id:r.key,name:ref(r).name})),[parts[0].key])});
  const hint=el("p"),point=el("select"), reset=el("button",{type:"button",textContent:"Отменить правку карты"});
  const operation=el("select",{innerHTML:optionList([{id:"move",name:"Переместить точку"},{id:"insert",name:"Вставить после неё"},{id:"remove",name:"Убрать точку"}],["move"])});
  const confirm=el("button",{type:"button",textContent:"Готово на карте"});
  const part=()=>parts.find(r=>r.key===select.value);
  const legend=el("div",{innerHTML:'<span style="color:#ff9797">Было</span> · <span style="color:#74d7ff">Игрок</span> · <span style="color:#80efaf">Мастер</span>'});
  box.append(legend,select,hint,point,operation,reset,confirm);
  function show(){
    const r=part(),g=geometryOf(r);
    point.hidden=operation.hidden=!g?.points;
    if(g?.points)point.innerHTML=g.points.map((p,i)=>`<option value="${i}">Точка ${i+1} · ${p.map(Math.round).join(", ")}</option>`).join("");
    hint.textContent=!g?"Удаление объекта":r.kind==="area"?"Щелчок по гексу добавляет или убирает его.":r.kind==="line"?"Выберите точку и укажите её новое место.":"Щёлкните по новому месту метки.";
    const ghosts=[];
    for(const p of parts){
      const before=s.states.get(p.id);
      if(before)ghosts.push({state:before,tint:0xff7777,width:14});
      for(const [geom,tint,width] of [[proposed(p),0x51c4ff,9],[geometryOf(p),0x50e58c,4]]){
        if(!geom)continue;
        if(width===4&&!Object.hasOwn(changes,p.key))continue;
        ghosts.push({state:{...ref(p),system:{...ref(p).system,geometry:geom}},tint,width});
      }
    }
    s.reviewMap={ghosts,click(p){
      if(!g)return;
      const cell=grid.cellAt(p);
      if(!grid.inBounds(cell))return;
      const next=structuredClone(g);
      if(r.kind==="area"){
        const i=next.cells.findIndex(c=>cellKey(c)===cellKey(cell));
        if(i<0)next.cells.push(cell);else next.cells.splice(i,1);
      }else if(r.kind==="object")Object.assign(next,{cell,...(g.free?p:grid.center(cell))});
      else {
        const index=Number(point.value), at=[Math.round(p.x),Math.round(p.y)];
        if(operation.value==="move")next.points[index]=at;
        else{
          const add=operation.value==="insert";
          const segments=next.segments??[];
          if(!add&&(next.points.length<=2||segments.some(x=>x.from===index||x.to===index))){
            hint.textContent="Эта точка нужна для маршрута или границы именованного участка.";return;
          }
          if(add)next.points.splice(index+1,0,at);
          else next.points.splice(index,1);
          for(const seg of segments)for(const k of ["from","to"])if(seg[k]>index)seg[k]+=add?1:-1;
          operation.value="move";
        }
      }
      if(r.field==="geometry")changes[r.key]=next;
      else{
        changes[r.key]??=structuredClone(r.after);
        changes[r.key].system.geometry=next;
      }
      const n=point.selectedIndex;show();point.selectedIndex=n;refresh();
    }};
    confirm.textContent="Готово на карте";
    s.changed("overlay");
  }
  const go=()=>{show();const g=geometryOf(part());const p=g?s.pointOf({...ref(part()),system:{...ref(part()).system,geometry:g}}):s.pointOf(ref(part()));if(p)app.backend.panTo?.(p)};
  select.onchange=go;
  reset.onclick=()=>{
    const r=part();
    if(r.field==="create" && changes[r.key])changes[r.key].system.geometry=structuredClone(proposed(r));
    else delete changes[r.key];
    show();refresh();
  };
  confirm.onclick=()=>{
    if(!s.reviewMap)return show();
    s.reviewMap=null;s.changed("overlay");confirm.textContent="Вернуться к карте";
    hint.textContent="Вариант сохранён в этом окне. Мир ещё не изменился.";
  };
  go();
}

export async function reviewAction(app,btn,selection){
  const s=app.studio, article=btn.closest("[data-claim-row]"), id=article.dataset.claimRow, cmd=btn.dataset.do;
  if(!app.backend.isGM){
    if(!["agree","return"].includes(cmd))return;
    const comment=cmd==="return"?await app.backend.promptText("Что изменить? Можно оставить пустым."):"";
    if(comment===null)return;
    return sendPrivate("answer",{id,offer:article.dataset.offer,agree:cmd==="agree",comment});
  }
  const [entry]=s.reviewEntries([id]);
  const c=entry.claim;
  if(c.sceneId!==app.backend.sceneId)throw Error("Откройте сцену этой заявки.");
  if(cmd==="book")return openBook(app,c,btn.hasAttribute("data-readonly"));
  if(article.dataset.version!==undefined&&article.dataset.version!==String(c.revision??0))throw Error("Заявка изменилась. Откройте её заново.");
  const groups=new Set(selection);
  const rows=reviewRows(c.ops,app.backend.atlasStates(),s.layerTypes,s.layers).filter(r=>groups.has(r.group));
  if(!rows.length)throw Error("Выберите изменения.");
  const edits=Object.create(null);
  const send=async(action,comment="")=>{
    await reviewFields(entry,{action,keys:rows.map(r=>r.key),edits,comment});
    app.reviewBook?.close();
    s.reviewVersions.delete(id);s.checkedIds.delete(id);s.previewIds.delete(id);
    s.changed("ui");s.changed("overlay");
  };
  if(cmd!=="edit"){
    const comment=cmd==="reject"?await app.backend.promptText("Причина отказа (необязательно)"):"";
    if(comment!==null)await send(cmd,comment);
    return;
  }
  if(app.reviewDialog?.open)throw Error("Завершите предыдущую правку.");
  app.reviewBook?.close();
  const dlg=el("dialog",{className:"artarius ar-decision"});
  app.reviewDialog=dlg;
  dlg.innerHTML=`<header>Решение мастера<button type="button" aria-label="Отмена">×</button></header><form>
    <div class="ar-map"></div><div class="ar-inputs"></div><div class="ar-result"></div>
    <label>Комментарий<textarea rows="2"></textarea></label>
    <p role="alert"></p><footer><button type="button" data-choice="accept">Принять с правками</button>
    <button type="button" data-choice="offer">Отправить игроку на подтверждение</button></footer></form>`;
  const find=q=>dlg.querySelector(q);
  const refresh=()=>{find(".ar-result").innerHTML=rows.map(r=>rowView(app,{...r,final:Object.hasOwn(edits,r.key)?edits[r.key]:r.after},"Мастер")).join("")};
  const form=find("form");form.onsubmit=e=>e.preventDefault();
  for(const r of rows){
    const sec=el("fieldset");
    sec.append(el("legend",{textContent:s.states.get(r.id)?.name??r.after?.name??"Объект"}));
    find(".ar-inputs").append(sec);
    editor(app,sec,r,r.after,v=>{
      if(r.field==="create"&&edits[r.key])v.system.geometry=edits[r.key].system.geometry;
      edits[r.key]=v;refresh();
    });
  }
  find("header button").onclick=()=>dlg.close();
  dlg.onclose=()=>{s.reviewMap=null;s.changed("overlay");dlg.remove();app.reviewDialog=null};
  dlg.onkeydown=e=>{e.stopPropagation();if(e.key==="Escape")dlg.close()};
  for(const btn of dlg.querySelectorAll("[data-choice]"))btn.onclick=async()=>{
    if(!form.reportValidity())return;
    btn.disabled=true;
    try{await send(btn.dataset.choice,find("form>label textarea").value.trim());dlg.close()}
    catch(err){find("[role=alert]").textContent=err.message;btn.disabled=false}
  };
  refresh();document.body.append(dlg);dlg.show();mountFrame(dlg);
  mapEditor(app,find(".ar-map"),rows,edits,refresh);
}

export function instanceFields(app,host,st){
  const sys=st.system, kind=sys.kind, types=app.studio.layerTypes;
  const style=structuredClone(sys.style??{}), resolved=resolveStyleOf(st,types);
  const fields={object:["shape","color","bgColor","iconColor","size"],area:["color","pattern","patternColor","borderColor"],line:["color","pattern","shape","widthStart","widthEnd","bend"]};
  const details=el("details",{innerHTML:"<summary>Выбрать значок</summary>"});
  host.append(details);
  for(const key of ["icon",...fields[kind]]){
    const value=resolved[key]??(key==="shape"?(kind==="line"?"curved":"circle"):key==="pattern"?(kind==="line"?"solid":"none"):key==="bend"?0:resolved.color);
    editor(app,key==="icon"?details:host,{id:st.id,field:"style."+key,kind,before:value},key==="icon"?resolved.icon:value,v=>{
      changeAppearance(style,key,v,{kind,emoji:resolved.emoji,terrain:kind==="area"&&layerIdOf(st,types)==="terrain"});
    });
  }
  return style;
}

function silhouette(app,st,pair){
  const {kind,geometry:g}=st.system;
  if(kind==="object")return app.uFeatureIcon(st," art-book-mark");
  const paths=o=>kind==="area"?o.system.geometry.cells.map(c=>app.studio.grid.vertices(c).map(p=>[p.x,p.y])):[o.system.geometry.points];
  const points=pair.flatMap(paths).flat();
  if(!points.length)return "";
  let x=Infinity,y=Infinity,x2=-Infinity,y2=-Infinity;
  for(const [a,b] of points){x=Math.min(x,a);y=Math.min(y,b);x2=Math.max(x2,a);y2=Math.max(y2,b)}
  const ink=color(resolveStyleOf(st,app.studio.layerTypes).color),area=kind==="area";
  return `<svg width="105" height="75" viewBox="${x-6} ${y-6} ${x2-x+12} ${y2-y+12}" fill="${area?ink:"none"}" stroke="${area?"#fff1c8":ink}" stroke-width="${area?1:4}" stroke-linecap="round">${paths(st).map(p=>`<path vector-effect="non-scaling-stroke" d="M${p.map(([a,b])=>Number(a)+" "+Number(b)).join(" L")}${area?"Z":""}"/>`).join("")}</svg>`;
}

function openBook(app,c,blocked){
  app.reviewBook?.close();
  const s=app.studio,b=app.backend,base=b.atlasStates(),rows=reviewRows(c.ops,base,s.layerTypes,s.layers);
  const groups=Map.groupBy(rows,r=>r.group),selected=new Set(),d=el("dialog",{className:"artarius art-life ar-book"});
  const user=game.user.id,atlas=b.atlas;
  const pref="artarius.onlyChanges."+game.user.id;
  let only=true,index=0;
  try{only=localStorage.getItem(pref)!=="false"}catch{}
  const ops=c.ops.filter(o=>rows.some(r=>r.id===o.id));
  if(!ops.length)return;
  app.reviewBook=d;
  d.dataset.claimRow=c.id;d.dataset.version=String(c.revision??0);
  const label=o=>esc(o.state?.name||base.get(o.id)?.name||"Без названия");
  const linked=[...groups.values()].some(list=>new Set(list.map(r=>r.id)).size>1);
  const nav=ops.length===1?"":linked?`<nav>${ops.map((o,i)=>`<button data-index="${i}">${label(o)}</button>`).join("")}</nav>`:
    `<select aria-label="Объект">${ops.map(o=>`<option>${label(o)}</option>`).join("")}</select>`;
  d.innerHTML=`<header><strong>Страницы мира</strong><button aria-label="Закрыть">×</button></header>${nav}
    <div class="ar-leaves"></div>
    <footer><div><label><input type="checkbox" name="changes" ${only?"checked":""}> Только изменения</label>
    <label>Мир <input type="range" min="0" max="100" value="60" aria-label="Сравнить на карте"> Заявка</label></div>
    <div><small></small>${blocked?"Только просмотр":button("accept","Принять")+button("reject","Отклонить")+button("edit","Изменить или согласовать")}</div></footer>`;
  const find=q=>d.querySelector(q);
  function pair(){
    const op=ops[index];return [base.get(op.id),op.action==="delete"?null:op.state];
  }
  function preview(){
    const t=find("[type=range]").value/100,[old,next]=pair();
    s.bookGhosts=[{state:old,tint:0x70cfff,opacity:1-t},{state:next,tint:0xffc258,opacity:t,origin:old?.system.geometry}].filter(p=>p.state&&p.opacity);
    s.changed("overlay");
  }
  function sync(){
    const parts=rows.filter(r=>selected.has(r.group));
    const reason=parts.find(r=>r.reason)?.reason;
    find("footer small").textContent="Выбрано правок · "+parts.length+(parts.length>selected.size?" · "+(reason||"Связанные правки решаются вместе"):"");
    for(const input of d.querySelectorAll("[data-part]"))input.checked=selected.has(input.dataset.part);
    for(const btn of d.querySelectorAll("[data-do]"))btn.disabled=!parts.length||btn.dataset.do==="edit"&&parts.every(r=>r.field==="delete");
  }
  function render(){
    const op=ops[index],changes=rows.filter(r=>r.id===op.id),atomic=changes.find(r=>["create","delete"].includes(r.field));
    for(const tab of d.querySelectorAll("[data-index]"))tab.setAttribute("aria-pressed",Number(tab.dataset.index)===index);
    find("header strong").textContent="Страницы мира · "+(op.state??base.get(op.id)).name;
    find(".ar-leaves").scrollTop=0;
    find(".ar-leaves").innerHTML=pair().map((st,i)=>{
      const check=r=>i&&r&&!blocked?`<input type="checkbox" aria-label="${esc(r.reason||title(r.field))}" data-part="${esc(r.group)}">`:"";
      const head=`<small>${i?"Заявка игрока":"Текущий мир"} ${atomic?esc(title(atomic.field)):""} ${check(atomic)}</small>`;
      if(!st)return `<article>${head}<h2>${i?"Удаление объекта":"Новый объект"}</h2></article>`;
      const sys=st.system,style=resolveStyleOf(st,s.layerTypes);
      const fields={text:st.text,typeId:sys.typeId,demiurge:demiurgesOf(st),statuses:sys.statuses,aspects:sys.aspects,links:sys.links,visibility:sys.visibility,geometry:sys.geometry,layerId:sys.layerId,sort:sys.sort,blend:sys.blend};
      for(const k of Object.keys(styles))if(style[k]!=null)fields["style."+k]=style[k];
      const section=[[],[],[]],name=changes.find(r=>r.field==="name");
      for(const field of new Set([...Object.keys(fields),...changes.map(r=>r.field)])){
        if(["create","delete","name"].includes(field))continue;
        const diff=changes.filter(r=>r.field===field),v=fields[field];
        if(!diff.length&&((only&&!atomic)||v==null||v===""||Array.isArray(v)&&!v.length))continue;
        if(!only&&diff.some(r=>r.item)&&Array.isArray(v)){
          const unchanged=v.filter(x=>!diff.some(r=>r.item===(x.id||x.target||x.itemId||x.key)));
          if(unchanged.length)section[0].push('<div class="ar-field"><small>'+esc(title(field))+'</small>'+value(app,{field,kind:sys.kind},unchanged,true)+'</div>');
        }
        const n=field.startsWith("style.")||["sort","blend"].includes(field)?2:["geometry","layerId"].includes(field)?1:0;
        for(const r of diff.length?diff:[null]){
          const out=value(app,r??{field,kind:sys.kind},r?(i?r.after:r.before):v,!i);
          section[n].push(`<div class="ar-field ${r?"ar-delta":""}${field==="text"?" ar-prose":""}" ${field==="geometry"?"data-locate":""}><small>${esc(title(field))}</small>${check(r)}${out}</div>`);
        }
      }
      return `<article>${head}<button class="ar-place" data-place="${i}" title="Показать на карте">${silhouette(app,st,pair().filter(Boolean))}</button>
        <h2>${check(name)}${esc(st.name||"Без названия")}</h2>${section.map((a,j)=>a.length?`<section>${j?"<h3>"+(j===1?"Местность":"Внешний вид")+"</h3>":""}<div>${a.join("")}</div></section>`:"").join("")}</article>`;
    }).join("");
    sync();preview();
  }
  d.onchange=e=>{
    const t=e.target;
    if(t.name==="changes"){only=t.checked;try{localStorage.setItem(pref,String(only))}catch{}render()}
    if(t.matches("select")){index=t.selectedIndex;render()}
    if(t.dataset.part){selected[t.checked?"add":"delete"](t.dataset.part);sync()}
  };
  find("[type=range]").oninput=preview;
  find(".ar-leaves").addEventListener("click",ev=>{
    const loc=ev.target.closest("[data-locate]");
    if(loc&&!ev.target.closest("input,button"))loc.closest("article").querySelector("[data-place]")?.click();
  });
  d.onclick=async e=>{
    const btn=e.target.closest("button");if(!btn)return;
    if(btn.closest("header"))return d.close();
    if(btn.dataset.index){index=Number(btn.dataset.index);render()}
    if(btn.dataset.place){const p=s.pointOf(pair()[Number(btn.dataset.place)]);if(p)b.panTo(p)}
    if(btn.dataset.do){
      btn.disabled=true;
      try{await reviewAction(app,btn,selected)}catch(err){b.notify("warn",err.message)}finally{sync()}
    }
  };
  d.onkeydown=e=>{e.stopPropagation();if(e.key==="Escape")d.close()};
  const off=s.subscribe(what=>{
    if(what!=="data"||!d.open)return;
    const live=b.claims().find(e=>e.claim.id===c.id)?.claim;
    if(game.user.id!==user||!b.isGM||b.atlas!==atlas||!live||(live.revision??0)!==(c.revision??0))d.close();
  });
  d.onclose=()=>{off();d.remove();if(app.reviewBook===d){app.reviewBook=null;s.bookGhosts=null;s.changed("overlay")}};
  document.body.append(d);d.show();raise(d);d.addEventListener("pointerdown",()=>raise(d));render();movable(d,"book");mountFrame(d);
}
