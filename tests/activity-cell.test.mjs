import test from "node:test";
import assert from "node:assert/strict";
import { activityCell, tileContents } from "../scripts/data/world.mjs";

const grid={
  radius:10, center:([i,j])=>({x:j*20,y:i*20}),
  inBounds:cell=>cell.every(n=>n>=0&&n<20)
};
const area={system:{kind:"area",geometry:{cells:[["4","3"],[4,4],[4,5],[4,6],[4,7]]}}};
const river={system:{kind:"line",geometry:{points:[[0,88],[300,88]]}}};

test("An intention records a copy of the inspected hex, including legacy zone coordinates",()=>{
  const selected=[4,3];
  const anchor=activityCell(area,selected,grid);
  selected[1]=7;
  assert.deepEqual(anchor,[4,3]);
  assert.equal(activityCell(area,[4,8],grid),null);
  for(const bad of [null,undefined,[4,3,7],[4,3.2],["4",3],[4,-1],[4,20]]){
    assert.equal(activityCell(river,bad,grid),null);
  }
  assert.equal(activityCell({system:{kind:"object"}},[4,3],grid),null);
});

test("River anchors match inspection along a segment and stop matching after rerouting",()=>{
  const line=structuredClone(river);
  for(const cell of [[4,3],[4,11],[5,11],[4,17]]){
    const {lines}=tileContents({states:new Map([["test",line]]),types:[],layers:[],cell,center:grid.center(cell),radius:grid.radius});
    assert.equal(!!activityCell(line,cell,grid),lines.includes(line));
  }
  assert.deepEqual(activityCell(line,[4,3],grid),[4,3]);
  line.system.geometry.points=[[0,89],[300,89]];
  assert.equal(activityCell(line,[4,3],grid),null);
});
