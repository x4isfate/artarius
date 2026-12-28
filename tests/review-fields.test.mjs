import test from "node:test";
import assert from "node:assert/strict";
import { reviewRows, splitDecision } from "../scripts/review/parts.mjs";
import { blankState } from "../scripts/data/world.mjs";

const state=(id,kind,geometry)=>blankState({id,kind,geometry,name:id,layerId:"land"});
const update=state=>({id:state.id,action:"update",baseRev:state.system.rev,state});
const layers=[{id:"land",exclusive:true}];

test("Решение сохраняет независимые изменения и отказывает устаревшей версии",()=>{
  const a=state("Город","object",{cell:[3,4]});
  a.system.style={size:.6,color:"#101010"};
  const b=structuredClone(a);b.name="Юг";b.text="Гавань";b.system.style={size:.9,color:"#aabbcc"};
  const base=new Map([[a.id,a]]), ops=[update(b)];
  const rows=reviewRows(ops,base);
  assert.deepEqual(rows.map(r=>r.field),["name","text","style.size","style.color"]);
  const first=splitDecision({ops},base,[],[],[rows[0].key],"accept",{[rows[0].key]:"Север"});
  const now=first.apply[0].state;
  assert.equal(now.name,"Север");assert.equal(now.text,"");assert.equal(now.system.style.size,.6);
  assert.equal(first.left[0].state.name,"Север");assert.equal(first.left[0].state.text,"Гавань");
  now.system.rev=1;base.set(a.id,now);
  assert.throws(()=>splitDecision({ops},base,[],[],[rows[1].key],"accept"));
  const after=splitDecision({ops:JSON.parse(JSON.stringify(first.left))},base,[],[],[rows[1].key],"reject");
  assert.equal(after.left[0].state.text,"");assert.equal(after.left[0].baseRev,1);
  const last=splitDecision({ops:after.left},base,[],[],rows.slice(2).map(r=>r.key),"accept");
  assert.equal(last.left.length,0);assert.deepEqual(last.apply[0].state.system.style,b.system.style);
});
test("Смежные зоны • из десяти гексов переданы шесть",()=>{
  const cells=Array.from({length:10},(_,i)=>[i,1]);
  const a=state("Край","area",{cells}),b=state("Порт","area",{cells:[]});
  const base=new Map([[a.id,a],[b.id,b]]);
  const ops=[update(state(a.id,"area",{cells:[]})),update(state(b.id,"area",{cells}))];
  const rows=reviewRows(ops,base,[],layers);
  assert.throws(()=>splitDecision({ops},base,[],layers,[rows[0].key],"accept"));
  const data=splitDecision({ops},base,[],layers,rows.map(r=>r.key),"accept",{[rows[1].key]:{cells:cells.slice(0,6)}});
  assert.deepEqual(data.apply.map(x=>x.state.system.geometry.cells),[cells.slice(6),cells.slice(0,6)]);
  assert.equal(a.system.geometry.cells.length,10);
});
test("Маршрут и удаление при слиянии неделимы, ширина независима",()=>{
  const a=state("Лесная","line",{points:[[0,1],[1,1]]}),b=state("Полевая","line",{points:[[1,1],[2,1]]});
  const base=new Map([[a.id,a],[b.id,b]]);
  const c=structuredClone(a);c.system.geometry={points:[[0,1],[1,1],[2,1]],segments:[{name:"Верховье",from:0,to:2}]};
  c.system.style.widthStart=8;
  const ops=[update(c),{id:b.id,action:"delete",baseRev:0}];
  const [route,width,del]=reviewRows(ops,base);
  assert.equal(route.group,del.group);assert.notEqual(width.group,del.group);
  const keys=[route.key,del.key];
  assert.throws(()=>splitDecision({ops},base,[],[],keys,"accept",{[route.key]:{...c.system.geometry,points:a.system.geometry.points}}));
  const result=splitDecision({ops},base,[],[],keys,"accept");
  assert.equal(result.apply.length,2);
  assert.deepEqual(result.left[0].state.system.geometry,c.system.geometry);
});

test("Статус, участники и связи можно рассмотреть по отдельности",()=>{
  const a=state("Переправа","object",{cell:[2,2]});
  a.system.statuses=[{id:"s",name:"Поиск",value:1,max:4}];
  const b=structuredClone(a);
  b.system.statuses[0].value=3;
  b.system.statuses.push({id:"guard",name:"Под охраной"});
  b.system.demiurges=["owner"];
  b.system.links.push({target:"Сосед",role:"Союзник"});
  const base=new Map([[a.id,a]]), ops=[update(b)];
  const rows=reviewRows(ops,base), row=rows.find(x=>x.item==="s");
  const part=splitDecision({ops},base,[],[],[row.key],"accept",{[row.key]:{...row.after,value:2}});
  assert.equal(part.apply[0].state.system.statuses[0].value,2);
  assert.equal(part.apply[0].state.system.statuses.length,1);
  assert.deepEqual(part.apply[0].state.system.links,[]);
  assert.equal(part.left[0].state.system.statuses.length,2);
  assert.equal(part.left[0].state.system.statuses[0].value,2);
  assert.equal(part.left[0].state.system.demiurge,"owner");
});
test("Связь с новой меткой и создание неделимы, предложение мастера не меняет карту",()=>{
  const a=state("Берег","area",{cells:[[0,1]]}), b=structuredClone(a);
  const c=state("Маяк","object",{cell:[0,1]});
  b.system.links=[{target:c.id,role:"Ориентир"}];
  const ops=[update(b),{action:"create",id:c.id,state:c}];
  const base=new Map([[a.id,a]]), rows=reviewRows(ops,base);
  assert.equal(rows[0].group,rows[1].group);
  assert.throws(()=>splitDecision({ops},base,[],[],[rows[1].key],"accept"));
  const offer=splitDecision({ops},base,[],[],rows.map(r=>r.key),"offer",{[rows[1].key]:{...c,name:"Сигнальная башня"}});
  assert.equal(offer.apply.length,0);assert.equal(c.name,"Маяк");
});
test("Нельзя забрать занятый гекс без правки соседней зоны",()=>{
  const a=state("Граница","area",{cells:[[2,1]]}), b=state("Посольство","area",{cells:[[2,2]]});
  const base=new Map([[a.id,a],[b.id,b]]);
  const requested=structuredClone(b);
  requested.system.geometry.cells.push([2,1]);
  const ops=[update(requested)];
  assert.throws(()=>splitDecision({ops},base,[],layers,[reviewRows(ops,base)[0].key],"accept"),/другую зону/);
});
