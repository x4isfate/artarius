import { changedFields, conflictOf } from "./ops.mjs";
import { demiurgesOf, setDemiurges } from "../data/access.mjs";
import { layerIdOf, layerById, cellKey, zoneCells, isCell } from "../data/world.mjs";

const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const copy = v => structuredClone(v);
const lists = ["aspects","statuses","links"];
const identity = x => x.id || x.target || x.itemId || x.key;
const unique = xs => xs.every(identity) && new Set(xs.map(identity)).size === xs.length;

export const styles = {
  terrainFill:"Своя заливка биома",
  color:"Цвет", icon:"Значок", emoji:"Эмодзи", iconColor:"Цвет значка", tint:"Окраска значка",
  size:"Размер метки", cells:"Размер в гексах", shape:"Форма", bgColor:"Фон", alpha:"Непрозрачность",
  borderColor:"Цвет границы", borderWidth:"Ширина границы", borderAlpha:"Плотность границы",
  outlineColor:"Цвет обводки", outlineWidth:"Ширина обводки", widthStart:"Ширина в начале", widthEnd:"Ширина в конце",
  dash:"Длина штриха", gap:"Промежуток", meander:"Извилистость", bend:"Излом",
  pattern:"Узор", patternColor:"Цвет узора", patternAlpha:"Плотность узора",
  labelMode:"Подпись", labelSize:"Кегль", labelColor:"Цвет подписи", labelFont:"Шрифт",
  labelScale:"Масштаб подписи", labelBend:"Изгиб подписи"
};

function fields(old, state) {
  const rows = [];
  const put = (field,before,after,item) => {
    if (!same(before,after)) rows.push({field,before,after,...(item ? {item} : {})});
  };
  for (const key of changedFields(old,state)) {
    const a=old.system, b=state.system;
    if (key==="style") {
      for (const k of new Set([...Object.keys(a.style??{}),...Object.keys(b.style??{})])) {
        if (!Object.hasOwn(styles,k)) {
          if (!same(a.style?.[k],b.style?.[k])) throw Error("Неизвестный параметр оформления. Обновите заявку.");
          continue;
        }
        put("style."+k,a.style?.[k],b.style?.[k]);
      }
    } else if (key==="layer") {
      for (const k of ["layerId","blend","sort"]) put(k,a[k],b[k]);
    } else if (lists.includes(key) && unique(a[key]??[]) && unique(b[key]??[])) {
      const was=new Map((a[key]??[]).map(x=>[identity(x),x])), now=new Map((b[key]??[]).map(x=>[identity(x),x]));
      for (const id of new Set([...was.keys(),...now.keys()])) put(key,was.get(id),now.get(id),id);
      if (!rows.some(r=>r.field===key)) put(key,a[key],b[key]);
    } else if (key==="name" || key==="text") put(key,old[key],state[key]);
    else if (key==="demiurge") put(key,demiurgesOf(old),demiurgesOf(state));
    else if (key==="type") put("typeId",a.typeId,b.typeId);
    else put(key,a[key],b[key]);
  }
  return rows;
}

// Create and delete are indivisible. A row inside a dependency group is
// still shown with its own value, but can only be decided with its peers.
export function reviewRows(ops,base,types=[],layers=[]) {
  const rows=[];
  for (const op of ops) {
    const old=base.get(op.id), state=op.state;
    if (!old && op.action!=="create") throw Error("Объект удалён.");
    if (!["update","create","delete"].includes(op.action) ||
        (op.action!=="delete" && (!state?.system || state.id!==op.id || (old && old.system.kind!==state.system.kind)))) throw Error("Неверная операция.");
    const changes=op.action==="update" ? fields(old,state) :
      [{field:op.action,before:old,after:state}];
    for (const r of changes) {
      const key=[op.id,r.field,encodeURIComponent(r.item??"")].join("/");
      rows.push({...r,id:op.id,key,group:key,kind:(old??state).system.kind});
    }
  }
  const join=(x,y,reason)=>{
    if (!x || !y || x.group===y.group) return;
    const g=y.group;
    for (const row of rows) if (row.group===g || row.group===x.group) {
      row.group=x.group; row.reason=reason;
    }
  };
  const opsById=new Map(ops.map(o=>[o.id,o]));
  const anchors=new Map(rows.filter(r=>["geometry","create","delete"].includes(r.field)).map(r=>[r.id,r]));
  const cells=new Map(), typesUsed=new Map(), linePoints=new Map();
  for (const r of rows) {
    const old=base.get(r.id), next=opsById.get(r.id).state;
    if (["layerId","typeId"].includes(r.field)) {
      join(r,anchors.get(r.id),"Тип, слой и границы объекта");
      if (r.field==="typeId") join(r,rows.find(t=>t.id===r.id&&t.field==="layerId"),"Тип и слой объекта");
    }
    if (["typeId","create"].includes(r.field) && types.some(t=>t.personal&&t.id===next.system.typeId)) {
      join(r,typesUsed.get(next.system.typeId),"Новый общий тип");
      typesUsed.set(next.system.typeId,r);
    }
    if (["links","create","delete"].includes(r.field)) {
      for (const link of [...(old?.system.links??[]),...(next?.system.links??[])]) {
        const dep=anchors.get(link.target);
        if (dep && dep.field!=="geometry" && (!r.item || identity(link)===r.item)) join(r,dep,"Связанные объекты");
      }
    }
    if (anchors.get(r.id)!==r) continue;
    if (r.kind==="line") {
      for (const st of [old,next].filter(Boolean)) for(const p of st.system.geometry?.points??[]) {
        const key=st.system.typeId+"/"+p.join(",");
        const peers=linePoints.get(key)??new Set();
        for(const peer of peers)if(peer!==r && (peer.field!=="geometry"||r.field!=="geometry"))
          join(peer,r,"Соединение или разделение маршрутов");
        peers.add(r);linePoints.set(key,peers);
      }
    }
    if (r.kind!=="area") continue;
    for (const st of [old,next].filter(Boolean)) {
      const layer=layerIdOf(st,types);
      if (layerById(layers,layer).exclusive===false) continue;
      for(const cell of zoneCells(st)) {
        const key=layer+"/"+cellKey(cell);
        join(r,cells.get(key),"Передача гексов между зонами одного слоя");
        cells.set(key,r);
      }
    }
  }
  for (const r of rows) {
    const pair = r.field==="style.terrainFill"?"style.color":
      r.kind==="object"&&["style.emoji","style.tint"].includes(r.field)?"style.icon":
      r.kind==="line"&&["style.dash","style.gap"].includes(r.field)&&!r.after?"style.pattern":null;
    if(pair)join(r,rows.find(x=>x.id===r.id&&x.field===pair),"Связанные настройки оформления");
  }
  return rows;
}

function overlay(state,row,value) {
  const {field,item}=row;
  const sys=state.system;
  if (field==="name" || field==="text") state[field]=value;
  else if (field==="demiurge") setDemiurges(sys,value);
  else if (item) {
    const list=sys[field]??=[], i=list.findIndex(x=>identity(x)===item);
    sys[field]=list;
    if (value==null) { if(i>=0)list.splice(i,1); }
    else if(i<0)list.push(value);
    else list[i]=value;
  } else {
    const style=field.startsWith("style.");
    const target=style ? (sys.style??={}) : sys, key=style ? field.slice(6) : field;
    if(value===undefined)delete target[key]; else target[key]=value;
  }
}

function validate(state) {
  const {geometry:g,kind}=state.system;
  const pair=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
  if (kind==="area" && (!Array.isArray(g?.cells)||!g.cells.every(isCell)||new Set(g.cells.map(cellKey)).size!==g.cells.length)) throw Error("Проверьте гексы зоны.");
  if (kind==="line" && (!Array.isArray(g?.points)||g.points.length<2||!g.points.every(pair)||
    (g.segments??[]).some(s=>!Number.isInteger(s.from)||!Number.isInteger(s.to)||s.from<0||s.to<=s.from||s.to>=g.points.length)))
    throw Error("Проверьте маршрут и именованные участки.");
  if (kind==="object" && !isCell(g?.cell) && !pair([g?.x,g?.y])) throw Error("Укажите место метки.");
  if(!["object","area","line"].includes(kind))throw Error("Неизвестный вид объекта.");
}

// Only transfer the cells retained by the GM. Never consume a rejected
// transfer from the other side of a shared border.
function balance(rows,base,types,layers) {
  const held=new Map();
  for(const [id,st] of base) {
    if(st.system.kind!=="area")continue;
    const l=layerIdOf(st,types);
    if(layerById(layers,l).exclusive===false)continue;
    for(const c of zoneCells(st))held.set(l+"/"+cellKey(c),id);
  }
  const transfers=new Map(), changes=new Map(), requested=new Set();
  for(const r of rows.filter(r=>r.kind==="area"&&["geometry","create","delete"].includes(r.field))) {
    const state=r.field==="create"?r.final:base.get(r.id);
    const layer=layerIdOf(state,types);
    if(layerById(layers,layer).exclusive===false)continue;
    const geom=r.field==="create"?r.final.system.geometry:r.final;
    const incoming=r.field==="create"?r.after.system.geometry:r.after;
    for (const c of incoming?.cells??[]) {
      const key=layer+"/"+cellKey(c);
      if(held.get(key)!==r.id)requested.add(key);
    }
    const next=new Map((geom?.cells??[]).map(c=>[cellKey(c),c]));
    changes.set(r.id,{r,next,geom,layer});
    for(const [key,c] of next) {
      const k=layer+"/"+key;
      if (held.get(k)===r.id)continue;
      if(transfers.has(k))throw Error("Гекс запрошен двумя зонами.");
      transfers.set(k,r.id);
      if(held.has(k)&&!rows.some(x=>x.id===held.get(k)&&x.kind==="area"&&["geometry","delete"].includes(x.field)))
        throw Error("Изменение затрагивает другую зону. Сначала добавьте её в заявку.");
    }
  }
  for(const {r,next,geom,layer} of changes.values()) {
    if(!geom)continue;
    for(const c of zoneCells(base.get(r.id))) {
      const key=cellKey(c), k=layer+"/"+key;
      if(transfers.has(k))next.delete(key);
      else if(requested.has(k))next.set(key,c);
    }
    geom.cells=[...next.values()];
  }
}

export function splitDecision(claim,base,types,layers,keys,action,edits={}) {
  if(!["accept","reject","offer","return"].includes(action))throw Error("Неизвестное решение");
  const rows=reviewRows(claim.ops,base,types,layers);
  const picked=rows.filter(r=>keys.includes(r.key));
  if(!picked.length || picked.length!==keys.length || rows.some(r=>!picked.includes(r)&&picked.some(x=>x.group===r.group)))
    throw Error("Выберите всю связанную группу.");
  for(const r of picked) r.final=copy(Object.hasOwn(edits,r.key)?edits[r.key]:r.after);
  if(action==="accept"||action==="offer") {
    if(picked.some(r=>r.kind==="area"&&["geometry","create"].includes(r.field))) balance(picked,base,types,layers);
  }
  const apply=[], left=[];
  for(const op of claim.ops) {
    const old=base.get(op.id);
    if(conflictOf(op,old?.system.rev)) throw Error("Объект изменился. Обновите заявку.");
    const selected=picked.filter(r=>r.id===op.id);
    if(!selected.length){left.push(op);continue}
    const accepting=action==="accept"||action==="offer";
    if(op.action!=="update") {
      if(accepting) {
        if(op.action==="create"){
          const state=selected[0].final;
          if(state.id!==op.id||state.system.kind!==op.state.system.kind||state.system.author!==op.state.system.author) throw Error("Нельзя менять идентификатор или вид объекта.");
          validate(state); apply.push({...op,state});
        }else apply.push(op);
      }
      continue;
    }
    const now=copy(old);
    if(accepting) {
      for(const r of selected)overlay(now,r,copy(r.final));
      validate(now);
      if(!same(now,old))apply.push({...op,state:now});
    }
    const pending=copy(now);
    for(const r of rows)if(r.id===op.id&&!selected.includes(r))overlay(pending,r,copy(r.after));
    if(!same(pending,now)) {
      const baseRev=(op.baseRev??0)+(apply.some(a=>a.id===op.id)?1:0);
      pending.system.rev=baseRev;
      left.push({...op,state:pending,baseRev});
    }
  }
  return {picked,apply:action==="accept"?apply:[],left,total:rows.length};
}

// Check the resulting atlas, including other claims in a batch. Ignore
// pre-existing overlaps unless this decision adds a new member to one.
export function checkTopology(base,plan,types,layers) {
  const gone=new Set(plan.delete);
  const next=new Map(base), held=new Map();
  const affected=new Set([...plan.create,...plan.update].map(x=>x.id));
  for(const id of gone)next.delete(id);
  for(const st of [...plan.create,...plan.update])next.set(st.id,st);
  for(const [id,st] of next){
    const old=base.get(id);
    if(gone.size||affected.has(id))for(const l of st.system.links??[]){
      if(gone.has(l.target)||(!next.has(l.target)&&!(old?.system.links??[]).some(x=>x.target===l.target)))
        throw Error("Сначала проверьте связи с удалённым объектом.");
    }
    if(st.system.kind!=="area")continue;
    const layer=layerIdOf(st,types);
    if(layerById(layers,layer).exclusive===false)continue;
    const before=old&&layerIdOf(old,types)===layer?new Set(zoneCells(old).map(cellKey)):new Set();
    for(const c of zoneCells(st)){
      const key=layer+"/"+cellKey(c), added=!before.has(cellKey(c));
      if(held.has(key)&&(added||held.get(key)))throw Error("Две зоны займут один гекс. Проверьте границы.");
      held.set(key,added);
    }
  }
}

