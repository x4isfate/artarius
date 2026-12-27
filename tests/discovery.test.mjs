import test from "node:test";
import assert from "node:assert/strict";
import {historyOf} from "../scripts/data/chronicle.mjs";
import "./harness/i18n.mjs";
import {counters,indicator,latestByObject,visibleEdge} from "../scripts/data/discovery.mjs";
import {mailbox,personal,writePersonal,prepareMail} from "../scripts/review/mailbox.mjs";

test("Летопись · оформление остаётся в истории без уведомления, содержательная правка зажигает знак",()=>{
  const types=[{id:"mark"}];
  const before={id:"a",name:"Башня",text:"",system:{kind:"object",typeId:"mark",geometry:{x:1,y:2}}};
  const styled={...before,system:{...before.system,style:{color:"#ffba98"}}};
  const visual=historyOf(before,styled,types);
  const event=historyOf(styled,{...styled,name:"Пост",text:"служебная запись"},types);
  assert.equal(visual.visual,true);
  assert.equal(event.impact,false);
  assert.doesNotMatch(JSON.stringify(event),/служебная/);
  const latest=latestByObject([{...visual,key:"v"},{...event,key:"e"}]);
  assert.equal(indicator("a",latest,{},{since:5,created:9}),"new");
  assert.equal(indicator("a",latest,{},{since:5,created:2}),"","старый объект не новый, хотя его не открывали");
  assert.equal(indicator("a",latest,{a:"-"}),"changed");
  assert.equal(indicator("a",latest,{a:"e"}),"");
  assert.equal(historyOf(before,null,types).deleted,true);
  assert.equal(historyOf({...before,system:{...before.system,visibility:{mode:"gm"}}},null,types),null);
});

test("Обзор · дубли герба не увеличивают счётчик, перенос камеры сохраняет разбивку",()=>{
  const pt=(id,x,flag)=>({id,pos:{x,y:5},x,y:20,flag});
  const rows=[pt("a",10,"new"),pt("a",15,"new"),pt("b",19,"changed"),pt("c",101,"pending")];
  const a=counters(rows,100),b=counters(rows.map(r=>({...r,x:r.x+200})),100);
  assert.equal(a.length,2);
  assert.equal(a[0].new.length,1);assert.equal(a[0].changed.length,1);
  assert.equal(a[1].pending.length,1);
  assert.equal(b[0].x-a[0].x,200);
});

test("Большое выделение · внутренняя вершина трёх гексов исключена",()=>{
  const inside={x:300,y:200},edge={x:320,y:220};
  assert.deepEqual(visibleEdge([inside,inside,inside,edge,{x:-20,y:10}],600,400),edge);
});

test("Старый мир · перенос личных данных, повторный вход, права и сохранность архива",async()=>{
  const read=(flags,k)=>k.split(".").reduce((o,x)=>o?.[x],flags);
  const gm={id:"gm",isGM:true},old={claims:[{id:"q"}],drafts:{a:[{id:"d"}]},types:[{id:"t"}],signals:[{id:"archive"}]};
  const user={id:"u",isGM:false,getFlag:(_,k)=>read(old,k),update:async patch=>{
    for(const k of Object.keys(patch))delete old[k.split("-=")[1]];
  }};
  let index={};
  globalThis.game={user:gm,users:[gm,user],journal:new Map(),settings:{get:()=>index,set:(_m,_k,v)=>{index=v}},
    i18n:{localize:k=>k,format:k=>k}};
  game.users.get=id=>game.users.find(u=>u.id===id);
  globalThis.foundry={utils:{deepClone:structuredClone}};
  globalThis.JournalEntry={implementation:{create:async src=>{
    const f=structuredClone(src.flags.artarius);
    const doc={id:"box",ownership:src.ownership,getFlag:(_,k)=>read(f,k)};
    game.journal.set(doc.id,doc);return doc;
  }}};
  await prepareMail();await prepareMail();
  assert.equal(game.journal.size,1);
  assert.deepEqual(Object.keys(old),["signals"]);
  assert.deepEqual(personal(user,"drafts.a"),[{id:"d"}]);
  const box=mailbox(user);
  game.user={id:"other",isGM:false};
  assert.equal(mailbox(user),null);
  assert.equal(personal(user,"claims"),undefined);
  game.user=user;
  assert.equal(personal(user,"claims")[0].id,"q");
  box.ownership.default=2;
  assert.equal(mailbox(user),null);
  assert.throws(()=>writePersonal(user,{}),/ART\.Mail\.missing/);
});
