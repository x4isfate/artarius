import { gazeSettings, watchGaze } from "../gaze-settings.mjs";
import { boundaryEdges } from "../data/world.mjs";
import { shapePoints } from "../data/mark-shape.mjs";

// A single pool of light below marks, with one outline and one transient ring.
function lightTexture(edge=false) {
  const img = document.createElement("canvas");
  img.width = img.height = 128;
  const c = img.getContext("2d");
  const ramp = c.createRadialGradient(64,64,0,64,64,64);
  if(edge){
    ramp.addColorStop(.58,"#ffcf8500");
    ramp.addColorStop(.95,"#ffc47035");
    ramp.addColorStop(1,"#ffb07040");
  }else{
    ramp.addColorStop(0,"#fff3aa80");
    ramp.addColorStop(.38,"#ffc56340");
    ramp.addColorStop(1,"#ffe8ab00");
  }
  c.fillStyle=ramp;
  c.fillRect(0,0,128,128);
  return PIXI.Texture.from(img);
}

export function attachGaze(layer, el, studio, point) {
  const rd=layer.renderer;
  let dispose;
  function configure(){
    dispose?.();
    dispose=null;
    const cfg=gazeSettings();
    if(!cfg.level || !PIXI.Texture?.from || !PIXI.Sprite || !el.addEventListener)return;
    dispose=install(layer,el,studio,point,cfg);
    layer.refresh();
  }
  const off=watchGaze(configure);
  configure();
  return ()=>{off();dispose?.();rd.gaze=null};
}

function install(layer,el,s,point,{level,motion}) {
  const rd=layer.renderer, root=rd.container;
  const beam=new PIXI.Sprite(lightTexture()), outline=new PIXI.Graphics(), ring=new PIXI.Graphics();
  beam.anchor.set(.5);
  beam.alpha=level*.42;
  beam.blendMode=PIXI.BLEND_MODES.SCREEN;
  root.addChildAt(beam,root.getChildIndex(rd.marks));
  root.addChildAt(outline,root.getChildIndex(rd.labels));
  root.addChildAt(ring,root.getChildIndex(rd.labels));
  for(const node of [beam,outline,ring]){node.eventMode="none";node.visible=false}
  const zones=new Map(), controller=new AbortController();
  let edge,fade;
  function moving(dx,dy){
    const stage=canvas.stage;
    if(!edge){
      edge=new PIXI.Sprite(lightTexture(true));
      edge.anchor.set(.5);
      edge.eventMode="none";
      root.addChildAt(edge,root.getChildIndex(beam));
    }
    const w=el.clientWidth/scale(),h=el.clientHeight/scale();
    edge.position.set(stage.pivot.x+Math.sign(dx)*w*.09,stage.pivot.y+Math.sign(dy)*h*.09);
    edge.width=w*1.35;edge.height=h*1.35;
    edge.visible=true;
    fade=performance.now();
    request();
  }
  const inspecting=()=>s.tool==="select"&&!s.reviewMap&&layer._owns()&&layer.renderer===rd;
  const active=()=>inspecting()&&!s.box&&!s.markDrag;
  const scale=()=>canvas.stage.scale.x;
  let last,drag,press,frame=0,flight,flash,pulse;
  function hide(){
    last=flash=null;
    beam.visible=outline.visible=false;
  }
  function stop(){
    cancelAnimationFrame(frame);frame=0;flight=drag=fade=press=null;hide();
    pulse=null;ring.visible=false;
    if(edge)edge.visible=false;
  }
  function request(){
    if(!frame)frame=requestAnimationFrame(tick);
  }
  function tick(now){
    frame=0;
    if(!active())return stop();
    if(flight){
      const t=Math.min(1,Math.max(0,(now-flight.start)/flight.duration));
      flight.run(1-(1-t)**3);
      moving(flight.dx,flight.dy);
      if(t===1)flight=null;
    }
    if(flash){
      const t=Math.min(1,Math.max(0,(now-flash)/570));
      outline.alpha=.26+Math.sin(Math.PI*t)*level*.34;
      if(t===1)flash=null;
    }
    if(pulse){
      const t=Math.min(1,Math.max(0,(now-pulse)/480));
      ring.scale.set((.12+(.55-(level===1?.18:0))*(1-(1-t)**3))/scale());
      ring.alpha=Math.min(1,t*6)*(1-t);
      if(t===1){pulse=null;ring.visible=false}
    }
    if(fade){
      edge.alpha=level*.37*Math.min(1,Math.max(0,1-(now-fade)/130));
      if(!edge.alpha){edge.visible=false;fade=null}
    }
    if(flash||pulse||flight||fade)request();
  }
  function target(p){
    if(!s.grid.inBounds(s.grid.cellAt(p)))return null;
    const signal=rd.signals.hit(p);
    if(signal)return signal.kind==="crest"&&rd._zoneCache.has(signal.item.id)?signal.item.id:null;
    const id=s.hoverLine?.id;
    const mark=rd.markAnchors?.get(id)?.node;
    if(mark?.worldVisible&&mark.worldAlpha>0&&mark.plate?.visible&&mark.artShape!=="none"&&
       Math.hypot(p.x-mark.x,p.y-mark.y)<=rd.markAnchors.get(id).slot.d)return id;
    const line=rd._lineCache.get(id)?.objs[0]?.[0];
    if(line?.worldVisible&&line.worldAlpha>0&&line.artCurve&&
       Math.hypot(p.x-s.hoverLine.at.x,p.y-s.hoverLine.at.y)<s.grid.radius*.3)return id;
    return zones.get(String(s.grid.cellAt(p)));
  }
  function draw(id){
    outline.clear();outline.visible=false;
    if(!id)return;
    outline.lineStyle(2/scale(),0xffe399,1);
    const mark=rd.markAnchors.get(id);
    const curve=rd._lineCache.get(id)?.objs[0]?.[0]?.artCurve;
    if(mark){
      const {x,y,d}=mark.slot,pts=shapePoints(mark.node.artShape,d/2);
      if(pts)outline.drawPolygon(pts.flatMap(([u,v])=>[x+u,y+v]));
      else outline.drawCircle(x,y,d/2);
    }else if(curve?.length){
      outline.moveTo(...curve[0]);
      for(const pt of curve.slice(1))outline.lineTo(...pt);
    }else{
      const cells=visible.get(id);
      if(!cells?.length)return;
      for(const [a,b] of boundaryEdges(cells,s.grid.vertices)){
        outline.moveTo(...a);outline.lineTo(...b);
      }
    }
    outline.visible=true;outline.alpha=.35;
    if(motion){flash=performance.now();request()}
  }
  let visible=new Map();
  rd.gaze={
    index(list,vis){
      press=null;hide();zones.clear();visible=vis;
      for(const z of list){
        if(!rd._zoneCache.has(z.id))continue;
        for(const cell of vis.get(z.id)??[])zones.set(String(cell),z.id);
      }
    },
    move(p){
      if(!active()||drag||flight||!s.grid.inBounds(s.grid.cellAt(p)))return hide();
      beam.visible=true;beam.position.set(p.x,p.y);
      beam.width=beam.height=(level===2?325:215)/scale();
      const id=target(p);
      if(id!==last){last=id;draw(id)}
    },
    hide,stop
  };
  function listen(type,fn){
    window.addEventListener(type,fn,{capture:true,passive:false,signal:controller.signal});
  }
  listen("pointerdown",e=>{
    stop();
    // The editor clears hover while it decides between a click and a drag.
    if(motion&&active()&&e.target===el&&e.button===0&&target(point(e,el))){
      press={x:e.clientX,y:e.clientY,id:e.pointerId};
    }
    if(!motion||!active()||e.target!==el||e.button!==2||!canvas.stage.pivot?.clone)return;
    drag={x:e.clientX,y:e.clientY,t:e.timeStamp,dx:0,dy:0,start:canvas.stage.pivot.clone()};
  });
  listen("pointermove",e=>{
    if(e.target!==el||e.buttons)hide();
    if(!drag||!(e.buttons&2))return;
    const dt=Math.max(6,e.timeStamp-drag.t);
    drag={x:e.clientX,y:e.clientY,t:e.timeStamp,dx:(e.clientX-drag.x)/dt,dy:(e.clientY-drag.y)/dt,start:drag.start};
    if(active())moving(drag.dx,drag.dy);
  });
  listen("pointerup",e=>{
    const d=drag,click=press;drag=press=null;
    if(!motion||!inspecting()||e.target!==el)return;
    if(click&&click.id===e.pointerId&&Math.hypot(click.x-e.clientX,click.y-e.clientY)<5&&
       e.button===0&&!e.shiftKey&&!e.ctrlKey&&!e.altKey&&!e.metaKey){
      const p=point(e,el);
      ring.clear().lineStyle(2,0xffedb5,1).drawCircle(0,0,82);
      ring.position.set(p.x,p.y);ring.alpha=0;ring.visible=true;pulse=performance.now();request();
    }
    if(!d||e.button!==2||e.timeStamp-d.t>65||!canvas.pan)return;
    const {x,y}=canvas.stage.pivot,k=scale();
    if(Math.hypot(x-d.start.x,y-d.start.y)*k<6)return;
    const coast=v=>Math.max(-48,Math.min(48,v*32))/k;
    flight={dx:d.dx,dy:d.dy,start:performance.now(),duration:145,run:t=>canvas.pan({x:x-t*coast(d.dx),y:y-t*coast(d.dy)})};
    request();
  });
  listen("pointercancel",stop);
  listen("blur",stop);
  listen("wheel",e=>{
    const prev=flight?.target;
    stop();
    if(!motion||!active()||e.target!==el||!e.cancelable||e.ctrlKey||e.altKey||e.shiftKey||e.metaKey||!e.deltaY||!canvas.pan||!canvas.stage.pivot)return;
    const anchor=point(e,el), k=scale(), {x,y}=canvas.stage.pivot;
    const delta=Math.max(-.35,Math.min(.35,e.deltaY*(e.deltaMode?16:1)*.0015));
    const goal=Math.max(.001,Math.min(CONFIG.Canvas?.maxZoom??3,(prev??k)*Math.exp(-delta)));
    e.preventDefault();e.stopPropagation();
    flight={dx:anchor.x-x,dy:anchor.y-y,target:goal,start:performance.now(),duration:level===2?170:128,run:t=>{
      const z=k+(goal-k)*t;
      canvas.pan({x:anchor.x+(x-anchor.x)*k/z,y:anchor.y+(y-anchor.y)*k/z,scale:z});
    }};
    request();
  });
  return ()=>{
    controller.abort();stop();rd.gaze=null;
    edge?.destroy({texture:true,baseTexture:true});
    beam.destroy({texture:true,baseTexture:true});outline.destroy();ring.destroy();
  };
}
