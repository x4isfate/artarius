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
  function fit(){
    if(!pos||!panel.getClientRects().length)return;
    const free=parseFloat(getComputedStyle(panel).getPropertyValue("--ax-free"))||innerWidth;
    const clamp=(n,max)=>Math.max(0,Math.min(n,max))+"px";
    Object.assign(panel.style,{margin:"0",transform:"none",right:"auto",bottom:"auto",
      left:clamp(pos.x,Math.min(innerWidth,free)-panel.offsetWidth),top:clamp(pos.y,innerHeight-panel.offsetHeight)});
  }
  panel.addEventListener("pointerdown",e=>{
    if(e.button!==0||!e.isPrimary||!e.target.closest(handle)||e.target.closest("button,input,textarea,select,a,[contenteditable],[role=slider]"))return;
    if(!panel.contains(e.target.closest(handle)))return;
    e.preventDefault();e.stopPropagation();
    const rect=panel.getBoundingClientRect();
    drag={id:e.pointerId,x:e.clientX-rect.left,y:e.clientY-rect.top};
    panel.setPointerCapture(e.pointerId);
  },options);
  panel.addEventListener("pointermove",e=>{
    if(e.pointerId!==drag?.id)return;
    e.stopPropagation();
    pos={x:e.clientX-drag.x,y:e.clientY-drag.y};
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
