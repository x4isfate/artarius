import { counters } from "../data/discovery.mjs";
import { zoomLevel } from "./glass.mjs";
import { isHidden } from "../data/access.mjs";

// All geometry is in scene units. The stage moves the whole subtree. Only
// a data/visibility change or crossing a detail boundary changes its contents.
export class MapSignals {
  constructor(renderer) {
    this.r = renderer;
    this.root = new PIXI.Container();
    this.root.minDetail = 0;
    this.root.eventMode = "none";
    this.items = [];
    this.rev = 0;
    this.entries = [];
    this.tiles = new Map();
    this.textures = new Map();
    this.crests = new Map();
    this.level = -1;
  }

  set(items) {
    if (items !== this.items) this.rev++;
    this.items = items;
    this.rebind();
    // Crests may have moved, zone labels keep clear of them.
    this.r.spreadLabels?.();
  }

  rebind() {
    this.r.marks.addChild(this.root);
    this.zoom(globalThis.canvas?.stage?.scale.x ?? 1, true);
  }

  zoom(scale, force = false) {
    const unit = this.r.grid.radius * Math.sqrt(3);
    const level = this.r.glass ? this.r.detail : zoomLevel(scale*unit, this.level);
    if (!force && level === this.level) return;
    this.level = level;
    this.layout(unit,level);
  }

  // The same texture is shared by every matching badge. No canvas is
  // attached to the DOM and no text object is created for each marker.
  texture(key, paint) {
    let tex = this.textures.get(key);
    if (!tex) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 96;
      const ctx = canvas.getContext("2d");
      ctx.scale(4,4);
      paint(ctx);
      tex = PIXI.Texture.from(canvas);
      this.textures.set(key,tex);
    }
    return tex;
  }

  glyph(path) {
    return this.texture(path, c=>{
      c.lineJoin = c.lineCap = "round";
      c.strokeStyle = "#fff1cd";
      c.lineWidth = 2.2;
      c.stroke(new Path2D(path));
    });
  }

  badge(flag, n) {
    return this.texture(flag+":"+n, c=>{
      const ink = {new:"#91ddff",changed:"#ffbd63",pending:"#fd8e9b",line:"#ffdea1"}[flag];
      c.fillStyle="#221520";
      c.strokeStyle=ink;
      c.lineWidth=1.3;
      c.beginPath(); c.arc(12,12,11,0,Math.PI*2); c.fill(); c.stroke();
      c.fillStyle=ink;
      if (n) {
        c.textAlign="center"; c.textBaseline="middle";
        c.font="bold 11px sans-serif";
        c.fillText(String(n),15,12.5,11);
        c.translate(2,7.5); c.scale(.36,.36);
      }
      if(flag==="pending") c.fill(new Path2D("M11 3L19 9 10 8Z M20 11L16 20 13 12Z M11 17L4 13 7 6Z"));
      else if(flag==="changed") c.fill(new Path2D("M10 5H14L13.3 14H10.7ZM10.4 16H13.6V19H10.4Z"));
      else c.fill(new Path2D("M12 4L17 12 12 20 7 12Z"));
    });
  }

  clear() {
    for(const entry of this.entries) {
      const el=entry.node;
      if(el.destroyed)continue;
      el.parent?.removeChild(el);
      if(entry.kind!=="crest") el.destroy({children:true});
    }
    this.entries.length=0;
    this.tiles.clear();
    this.root.removeChildren().forEach(tile=>tile.destroy());
  }

  layout(unit,level) {
    this.clear();
    const far=level<=2, size=unit/[10,20,36,57,90,135][level];
    const radius=unit*6, containers=new Map(), keep=new Set();
    this.bin=radius;
    const add=(node,item,kind,x,y,d,host=null)=>{
      const tx=Math.floor(x/radius),ty=Math.floor(y/radius),key=tx+":"+ty;
      if(!host) {
        if(!containers.has(key)){
          const tile=this.root.addChild(new PIXI.Container());
          tile.cullable=true;
          tile.cullArea=new PIXI.Rectangle((tx-1)*radius,(ty-1)*radius,3*radius,3*radius);
          containers.set(key,tile);
        }
        host=containers.get(key);
        node.position.set(x,y);
      } else node.position.set(x-host.x,y-host.y);
      host.addChild(node);
      const entry={node,item,kind,x,y,d};
      this.entries.push(entry);
      if(!this.tiles.has(key))this.tiles.set(key,[]);
      this.tiles.get(key).push(entry);
    };
    const flag=(item,x,y,d,n,host)=>{
      const node=new PIXI.Sprite(this.badge(item.flag,n));
      node.anchor.set(.5);
      node.width=node.height=d;
      add(node,item,item.flag,x,y,d,host);
    };
    const groups=[];
    for(const item of this.items) {
      const {id,pos,area,line,st}=item;
      if(far&&item.flag)groups.push({...item,x:pos.x,y:pos.y});
      let {x,y}=pos,host=null,d=0;
      if(area){
        if(level<item.required)continue;
        d=Math.max(unit*.46,26*size);
        const color=st.system.style?.color||item.type?.style?.color||item.type?.color||"#dcae77";
        const key=JSON.stringify([id,x,y,item.shape,item.glyph,color,d,isHidden(st,item.type?[item.type]:[])]);
        host=this.crests.get(key);
        if(!host){
          const style={shape:item.shape,color,bgColor:"#21131d"};
          host=this.r._drawMark(st,style,{x,y,d,glyph:this.glyph(item.glyph)},false,this.root);
          this.crests.set(key,host);
        }
        keep.add(key);
        add(host,item,"crest",x,y,d);
      } else if(!far&&line){
        d=Math.max(unit*.15,13*size);
        host=new PIXI.Container();
        const knot=host.addChild(new PIXI.Sprite(this.badge("line",0)));
        knot.anchor.set(.5);knot.width=knot.height=d;
        add(host,item,"line",x,y,d);
      } else if(!far&&!item.standalone) {
        const anchor=this.r.markAnchors?.get(id);
        if(anchor){
          if(!anchor.node.parent.visible)continue;
          ({x,y,d}=anchor.slot);
          host=anchor.node;
        }
      }
      if(!far&&item.flag){
        const off=d*.39;
        flag(item,x+off,y-off,Math.max(unit*.17,17*size),item.claim?.size>1?item.claim.size:0,host);
      }
    }
    for(const [key,node] of this.crests) if(!keep.has(key)){
      node.destroy({children:true});this.crests.delete(key);
    }
    if(far)for(const group of counters(groups,148*size)){
      const flags=["new","changed","pending"].filter(f=>group[f].length);
      flags.forEach((f,i)=>{
        const list=group[f],item={...list[0],counter:true};
        if(f==="pending")item.claim=new Set(list.flatMap(p=>[...p.claim]));
        flag(item,group.x+(i-(flags.length-1)/2)*33*size,group.y-19*size,30*size,item.claim?.size||list.length);
      });
    }
  }

  // Only test the pointer neighbourhood, never all scene objects on pan.
  hit(p) {
    if(!this.entries.length)return null;
    const a=Math.floor(p.x/this.bin),b=Math.floor(p.y/this.bin);
    let best=null, dist=Infinity;
    for(let i=a-1;i<=a+1;i++)for(let j=b-1;j<=b+1;j++){
      const list=this.tiles.get(i+":"+j);
      if(!list)continue;
      for(const entry of list){
        const {x,y,d}=entry;
        const r2=((p.x-x)**2+(p.y-y)**2)/(d*d);
        if(r2<=.27 && r2<dist){best=entry;dist=r2}
      }
    }
    return best;
  }

  destroy() {
    this.clear();
    for(const c of this.crests.values())c.destroy({children:true});
    for(const tex of this.textures.values())tex.destroy(true);
    this.crests.clear();this.textures.clear();
  }
}
