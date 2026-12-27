import test from "node:test";
import assert from "node:assert/strict";
import "./harness/i18n.mjs";
import { publicFeature,eventOf,credited } from "../scripts/data/chronicle.mjs";

const types=[{id:"mark"},{id:"closed",visibility:{mode:"some",users:["u"]}}];
const st={id:"a",name:"Тест",system:{kind:"object",typeId:"mark",geometry:{x:1,y:2}}};
const changed=props=>({...st,system:{...st.system,...props}});

test("След · видимость до и после изменения",()=>{
  for(const secret of [changed({typeId:"closed"}),changed({visibility:{mode:"gm"}})]){
    assert.equal(publicFeature(secret,types),false);
    assert.equal(eventOf(null,secret,types),null);
    assert.equal(eventOf(secret,st,types),null);
    assert.equal(eventOf(st,secret,types),null);
  }
  assert.equal(eventOf(null,st,types).created,true);
});
test("След · оформление, статья и порядок гексов не считаются ходом",()=>{
  const cosmetic=changed({style:{color:"#444444"},geometry:{x:1,y:2,centers:[[1,2]]}});
  assert.equal(eventOf(st,{...cosmetic,text:"секрет",name:"другое"},types),null);
  const zone=cells=>changed({kind:"area",geometry:{cells}});
  assert.equal(eventOf(zone([[1,2],[4,3]]),zone([[4,3],[1,2]]),types),null);
  assert.match(eventOf(zone([[1,2]]),zone([[1,2],[4,3]]),types).what,/1 → 2/);
});
test("След · перемещение и ступени, без служебного описания",()=>{
  const moved=eventOf(st,changed({geometry:{x:3,y:7}}),types);
  assert.deepEqual(moved.from,[1,2]);assert.deepEqual(moved.to,[3,7]);
  const level=value=>changed({aspects:[{name:"Поиск",description:"скрыто",statuses:[{name:"След",value,max:4}]}]});
  const step=eventOf(level(1),level(2),types);
  assert.match(step.what,/1\/4.*2\/4/);
  assert.doesNotMatch(JSON.stringify(step),/скрыто/);
  assert.match(eventOf(level(2),st,types).what,/→ —/);
});
test("След · проверяется право игрока на демиурга",()=>{
  const prior=globalThis.game;
  try{
    globalThis.game={actors:[]};
    const entry={claim:{sceneId:"x",ops:[{id:"a"}],actorId:"stranger"},user:{character:{id:"deva"}}};
    assert.equal(credited([entry],"x","a"),null);
    entry.claim.actorId="deva";
    assert.equal(credited([entry],"x","a"),"deva");
    assert.equal(credited([entry],"other","a"),null);
    assert.equal(credited([],"x","a"),null);
  }finally{globalThis.game=prior}
});
