// Capture on the panel: the timeline can rebuild its header during a drag.
export function movable(panel, name, handle="header"){
  panel.classList.add("art-movable");
  const key=`artarius.position.${game.world?.id}.${game.user.id}.${name}`;
  let pos,drag;
  try{
    const p=JSON.parse(localStorage.getItem(key));
    if(Number.isFinite(p?.x)&&Number.isFinite(p?.y))pos=p;
  }catch{/* local storage may be disabled */}
  const controller=new AbortController(), options={signal:controller.signal};
  if(["timeline","history","book"].includes(name)){
    panel.classList.add("art-scalable");
    if(pos?.w&&pos.h)Object.assign(panel.style,{width:pos.w+"px",height:pos.h+"px"});
    panel.addEventListener("pointerdown",e=>{
      const r=panel.getBoundingClientRect();
      if(e.button||e.clientX<r.right-22||e.clientY<r.bottom-22)return;
      e.stopPropagation();e.preventDefault();
      pos={x:r.left,y:r.top,w:r.width,h:r.height};
      drag={id:e.pointerId,size:true,x:r.right-e.clientX,y:r.bottom-e.clientY};
      panel.setPointerCapture(e.pointerId);fit();
    },options);
  }
  function fit(){
    if(!pos||!panel.getClientRects().length)return;
    const free=parseFloat(getComputedStyle(panel).getPropertyValue("--ax-free"))||innerWidth;
    const clamp=(n,max)=>Math.max(0,Math.min(n,max))+"px";
    Object.assign(panel.style,{margin:"0",transform:"none",right:"auto",bottom:"auto",
      left:clamp(pos.x,Math.min(innerWidth,free)-panel.offsetWidth),top:clamp(pos.y,innerHeight-panel.offsetHeight)});
  }
  panel.addEventListener("pointerdown",e=>{
    if(drag||e.button!==0||!e.isPrimary||!e.target.closest(handle)||e.target.closest("button,input,textarea,select,a,[contenteditable],[role=slider]"))return;
    if(!panel.contains(e.target.closest(handle)))return;
    e.preventDefault();e.stopPropagation();
    const rect=panel.getBoundingClientRect();
    drag={id:e.pointerId,x:e.clientX-rect.left,y:e.clientY-rect.top};
    panel.setPointerCapture(e.pointerId);
  },options);
  panel.addEventListener("pointermove",e=>{
    if(e.pointerId!==drag?.id)return;
    e.stopPropagation();
    if(drag.size){
      const r=panel.getBoundingClientRect();
      panel.style.width=Math.max(1,Math.min(innerWidth,e.clientX+drag.x)-r.left)+"px";
      panel.style.height=Math.max(1,Math.min(innerHeight,e.clientY+drag.y)-r.top)+"px";
      Object.assign(pos,{w:panel.offsetWidth,h:panel.offsetHeight});
    }else pos={...pos,x:e.clientX-drag.x,y:e.clientY-drag.y};
    fit();
  },options);
  panel.addEventListener("lostpointercapture",e=>{
    if(e.pointerId!==drag?.id)return;
    drag=null;
    if(pos)try{localStorage.setItem(key,JSON.stringify(pos))}catch{/* session only */}
  },options);
  const observer=new ResizeObserver(fit);
  observer.observe(panel);
  const map=panel.closest(".ax-map");
  const limits=map&&new MutationObserver(fit);
  limits?.observe(map,{attributes:true,attributeFilter:["style"]});
  window.addEventListener("resize",fit,options);
  const dispose=()=>{controller.abort();observer.disconnect();limits?.disconnect()};
  panel.addEventListener("close",dispose,options);
  fit();
  return {fit,dispose};
}
