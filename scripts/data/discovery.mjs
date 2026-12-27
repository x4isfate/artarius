// Count objects, not the number of crests or historical edits.
/** What a reader has seen of a history row: a coalesced row keeps its key and raises rev. */
export const rowMark = row => row.rev ? row.key + "." + row.rev : row.key;

/** Newest meaningful row per object, rows go from new to old. Own changes are no news for the reader. */
export function latestByObject(rows, reader = null) {
  const latest = new Map();
  for (const row of rows) {
    if (row.visual || (reader && row.by === reader)) continue;
    if (!latest.has(row.id)) latest.set(row.id,{mark:rowMark(row),date:row.date ?? 0,made:0});
    if (row.created) latest.get(row.id).made = row.date ?? 0;
  }
  return latest;
}

/**
 * "new": someone else created the object after the reader's starting point.
 * "changed": it changed since the reader opened it, or since the starting point.
 */
export function indicator(id,latest,read,{since = 0,created = 0} = {}) {
  const row = latest.get(id);
  if (Object.hasOwn(read,id)) return !row || read[id] === row.mark ? "" : "changed";
  if (Math.max(created,row?.made ?? 0) > since) return "new";
  return row && row.date > since ? "changed" : "";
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

/**
 * Hex for an automatic crest: the closest one to the start that holds no mark and no other crest.
 * When every hex is taken, the start hex is returned with free = false.
 */
export function crestSpot(cells,start,busy,center) {
  if(!start||!cells.length)return null;
  const from=center(start);
  let best=null,dist=Infinity;
  for(const cell of cells) {
    if(busy.has(cell[0]+","+cell[1]))continue;
    const p=center(cell),d=(p.x-from.x)**2+(p.y-from.y)**2;
    if(d<dist-1e-6){best=cell;dist=d}
  }
  return best?{cell:best,free:true}:{cell:start,free:false};
}
