// Count objects, not the number of crests or historical edits.
export function latestByObject(rows) {
  const latest = new Map();
  for (const row of rows) if (!row.visual && !latest.has(row.id)) latest.set(row.id,row.key);
  return latest;
}

export function indicator(id,latest,read) {
  if (!Object.hasOwn(read,id)) return "new";
  return read[id] === (latest.get(id) ?? "-") ? "" : "changed";
}

// Stable map-space bins: panning must not shuffle the counters.
export function counters(items,span) {
  const bins=new Map(), seen=new Set();
  for(const item of items) {
    if(!item.flag || seen.has(item.id))continue;
    seen.add(item.id);
    const key=Math.floor(item.pos.x/span)+":"+Math.floor(item.pos.y/span);
    if(!bins.has(key))bins.set(key,{x:0,y:0,new:[],changed:[],pending:[]});
    const bin=bins.get(key);
    bin.x+=item.x;bin.y+=item.y;
    bin[item.flag].push(item);
  }
  return [...bins.values()].map(b=>{
    const n=b.new.length+b.changed.length+b.pending.length;
    return {...b,x:b.x/n,y:b.y/n};
  });
}

export function visibleEdge(points,width,height) {
  const clamp=(n,m)=>Math.min(m,Math.max(0,n));
  let best,score=Infinity;
  const vertices=new Map();
  for(const p of points) {
    const key=Math.round(p.x*100)+":"+Math.round(p.y*100);
    if(vertices.has(key))vertices.get(key).count++;
    else vertices.set(key,{p,count:1});
  }
  for(const {p,count} of vertices.values()) {
    if(count>=3)continue;
    const x=clamp(p.x,width),y=clamp(p.y,height);
    const cost=Math.hypot(x-p.x,y-p.y)*10+Math.hypot(x-width/2,y-height/2);
    if(cost<score){score=cost;best={x,y};}
  }
  return best;
}
