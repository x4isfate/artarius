import { gazeSettings, watchGaze } from "../gaze-settings.mjs";

const mounted = new WeakMap();
const windows = new WeakMap();
const ns = "http://www.w3.org/2000/svg";
const polygon = pts => "polygon("+pts.map(([x,y])=>x/8.5+"% "+y/8.9+"%").join(",")+")";

// Walk the rim clockwise. Both sides of a joint use the same vertices.
// Keep cuts within the margin even on the compact sheet.
function mosaic(w,h,actor) {
  const rim=[], pieces=[];
  const size=Math.min(w,h);
  const large=actor||size>=560;
  const medium=size>=300;
  const pair=Math.floor(Math.random()*2);
  let index=0;
  function edge(p,corner,dx,dy,r,split) {
    if(!corner&&!medium&&!large)return;
    rim.push(...p);
    function piece(points,seam,x,y,angle){ pieces.push({points,seam,x,y,angle}); }
    if(corner&&!large&&(size<180||index++%2===pair)){
      return piece([...p,corner],p,dx,dy,r);
    }
    if (!split) return piece(p,p,dx,dy,r);
    const [at,outer,cut,end]=split;
    const lo=p.slice(0,at+1);
    piece([...lo,outer],[...lo,outer],dx*.75-dy*.43,dy*.75+dx*.43,r);
    if (!corner) return piece([outer,...p.slice(at)],p.slice(at),dx*.85+dy*.43,dy*.85-dx*.43,-r*.74);
    const mid=p.slice(at,cut+1),tail=p.slice(cut);
    piece([outer,...mid,end,corner],[...mid,end],dx*1.05,dy*1.04,-r*.47);
    piece([end,...tail],tail,dx*.72-dy*.54,dy*.72+dx*.54,r*.76);
  }
  edge([[0,186],[19,147],[27,93],[17,64],[22,28],[66,20],[134,26],[181,0]],[0,0],-30,-26,-4,[4,[0,56],5,[99,0]]);
  edge([[659,0],[709,21],[764,17],[810,26],[835,30],[829,85],[850,131]],[850,0],32,-24,4,[3,[777,0],5,[850,66]]);
  edge([[850,194],[832,229],[825,272],[789,287],[826,301],[835,365],[850,390]],null,36,6,3,[3,[850,267]]);
  edge([[850,669],[833,712],[826,807],[805,851],[747,866],[676,862],[633,890]],[850,890],32,26,4,[3,[850,823],4,[779,890]]);
  edge([[211,890],[175,866],[104,865],[54,853],[23,824],[19,738],[0,695]],[0,890],-32,26,-4,[3,[85,890],4,[0,794]]);
  edge([[0,499],[18,477],[27,443],[17,389],[25,316],[0,271]],null,-28,-5,-3);
  const sx=Math.min(.76,(actor?14:7)*850/(27*w)),sy=Math.min(.8,(actor?17:8)*890/(26*h));
  // Warp shared vertices once, preserving order and keeping outer edges straight.
  const bend=()=>Math.random()*.42-.21;
  const bx=bend(),by=bend(),flip=Math.random()<.5;
  const warp=(v,max,k)=>v+k*Math.sin(2*Math.PI*v/max)*max/(2*Math.PI);
  for (const pt of new Set(pieces.flatMap(p=>p.points))) {
    if(pt[0]<35)pt[0]*=sx;
    if(pt[0]>780)pt[0]=850-(850-pt[0])*sx;
    if(pt[1]<40)pt[1]*=sy;
    if(pt[1]>845)pt[1]=890-(890-pt[1])*sy;
    pt[0]=warp(pt[0],850,bx);
    pt[1]=warp(pt[1],890,by);
    if(flip)pt[0]=850-pt[0];
  }
  if(flip)for(const piece of pieces){piece.x*=-1;piece.angle*=-1}
  return {rim,pieces};
}

const moduleWindows=".artarius-part,.artarius-dialog,.artarius-news,#artarius-guide,.artarius-azgaar-frame,#artarius-azgaar";
export function renderModuleFrame(app,html){
  const root=app.element?.matches?app.element:html?.matches?html:html?.[0];
  if(root?.matches?.(moduleWindows))mountFrame(root,app);
}
export function unmountFrame(root){mounted.get(root)?.dispose()}

export function mountFrame(root,app) {
  if (!root.animate || !globalThis.game?.settings?.get) return;
  const actor=root.classList.contains("artarius-actor");
  const old=windows.get(app);
  if(old&&old!==root)mounted.get(old)?.dispose();
  if(app)windows.set(app,root);
  const existing=mounted.get(root);
  if (existing) {
    if(existing.seams && !existing.seams.isConnected)root.append(existing.seams);
    return;
  }
  const state={};
  if(root.tagName==="DIALOG")root.addEventListener("close",()=>unmountFrame(root),{once:true});
  mounted.set(root,state);
  function stop(){
    state.cancel?.();
    state.cancel=null;
  }
  function paint(first=false){
    stop();
    state.seams?.remove();
    state.seams=null;
    const {level,motion}=gazeSettings();
    if(!level||!root.isConnected||(actor&&!root.matches(".artarius-legacy,body.vitruvium-theme-artarius .artarius-actor")))return;
    state.shape??=mosaic(root.offsetWidth,root.offsetHeight,actor);
    const {rim,pieces}=state.shape;
    const svg=state.seams=document.createElementNS(ns,"svg");
    svg.setAttribute("viewBox","0 0 850 890");
    svg.setAttribute("preserveAspectRatio","none");
    svg.setAttribute("aria-hidden","true");
    svg.classList.add("art-gaze-seams");
    for(const {seam} of pieces){
      const path=document.createElementNS(ns,"path");
      path.setAttribute("d","M"+seam.join("L"));
      path.setAttribute("vector-effect","non-scaling-stroke");
      svg.append(path);
    }
    root.append(svg);
    svg.style.opacity=level===2?".92":".6";
    const clip=root.style.clipPath;
    if(!first||!motion||!root.offsetWidth||(clip&&clip!=="none"))return;
    const css=getComputedStyle(root);
    const layer=document.createElement("div");
    layer.className="art-gaze-rim";
    layer.setAttribute("aria-hidden","true");
    root.after(layer);
    root.style.clipPath=polygon(rim);
    const ownClip=root.style.clipPath;
    svg.style.visibility="hidden";
    const controller=new AbortController();
    const interrupt=()=>stop();
    for(const type of ["pointerdown","wheel","resize","keydown"])window.addEventListener(type,interrupt,{signal:controller.signal,capture:true,passive:true});
    // Foundry and UI themes may finish positioning after render. Follow their
    // transform during assembly only. A real user gesture still ends it.
    let follow,previous;
    function sync(){
      if(!root.isConnected||!layer.isConnected)return stop();
      const {left,top,width,height}=root.getBoundingClientRect();
      const key=[left,top,width,height,css.zIndex].join();
      if(previous!==key){
        Object.assign(layer.style,{left:left+"px",top:top+"px",width:width+"px",height:height+"px",zIndex:css.zIndex});
        previous=key;
      }
      follow=requestAnimationFrame(sync);
    }
    state.cancel=()=>{
      controller.abort();cancelAnimationFrame(follow);layer.remove();
      if(root.style.clipPath===ownClip)root.style.clipPath=clip;
      svg.style.visibility="";
    };
    sync();
    // Sample the frame only. Never duplicate actor forms, controls or document IDs.
    const header=root.querySelector(":scope > :is(.window-header,header,.art-round-head)");
    const headerStyle=header && getComputedStyle(header);
    const skin={borderRadius:css.borderRadius};
    if(css.borderTopStyle!=="none")skin.border=css.borderTop;
    if(css.boxShadow!=="none")skin.boxShadow=css.boxShadow;
    if(css.backgroundColor!=="rgba(0, 0, 0, 0)")skin.background=css.background;
    let pending=pieces.length;
    pieces.forEach(({points,seam,x,y,angle},i)=>{
      const part=document.createElement("div");
      layer.append(part);
      const [cx,cy]=points[Math.floor(points.length/2)];
      Object.assign(part.style,skin,{clipPath:polygon(points),transformOrigin:cx/8.5+"% "+cy/8.9+"%"});
      if(headerStyle && points.some(([,y])=>y<100)){
        const band=document.createElement("div");
        Object.assign(band.style,{background:headerStyle.background,height:header.offsetHeight+"px",borderBottom:headerStyle.borderBottom});
        part.append(band);
      }
      // Keep the metal edge visible while its matching socket is open.
      const joint=svg.cloneNode(false);
      joint.style.visibility="visible";
      const line=document.createElementNS(ns,"path");
      line.setAttribute("d","M"+seam.join("L"));
      line.setAttribute("vector-effect","non-scaling-stroke");
      line.setAttribute("stroke-width","2");
      joint.append(line);
      part.append(joint);
      const strength=level===2?1:.64;
      const pose=(k,s=0)=>`translate(${(x*k-y*s)*strength/8.5}%,${(y*k+x*s)*strength/8.9}%) rotate(${angle*k*strength}deg)`;
      const wait=[213,252,205,266,233][i%5],total=wait+[342,315,375,338,365][i%5],turn=i%2?1:-1;
      const a=part.animate([
        {transform:pose(1),easing:"ease-in-out"},
        {transform:pose(1.09,.12*turn),offset:wait/total,easing:"cubic-bezier(.49,0,.8,.44)"},
        {transform:pose(.17,.023*turn),offset:1-74/total,easing:"cubic-bezier(.14,.68,.38,1)"},
        {transform:"none"}
      ],{duration:total*2,fill:"both"});
      a.onfinish=()=>{
        if(--pending||!layer.isConnected)return;
        stop();
        svg.animate([{stroke:"#fff2c3"},{stroke:"#dcac60"}],{duration:285});
      };
    });
  }
  // ApplicationV2 can announce a render before attachment or final positioning.
  // Let the window settle once, without restarting on subsequent part renders.
  let previous,stable=0,waiting=true;
  const until=performance.now()+1600;
  function ready(){
    const box=root.getBoundingClientRect();
    const key=[box.x,box.y,box.width,box.height].map(Math.round).join();
    const style=getComputedStyle(root);
    const visible=root.isConnected&&box.width>0&&box.height>0&&style.visibility!=="hidden"&&Number(style.opacity)>.01;
    stable=visible&&previous===key?stable+1:0;
    previous=key;
    if(stable<3&&performance.now()<until){state.frame=requestAnimationFrame(ready);return}
    waiting=false;
    if(!visible){state.dispose();return}
    paint(true);
  }
  state.restore=()=>{if(!waiting)paint()};
  state.off=watchGaze(state.restore);
  const theme=new MutationObserver(()=>{
    if(!waiting&&!root.isConnected)return state.dispose();
    const enabled=document.body.classList.contains("vitruvium-theme-artarius");
    if(enabled!==state.theme){state.theme=enabled;state.restore()}
  });
  state.theme=document.body.classList.contains("vitruvium-theme-artarius");
  if(actor)theme.observe(document.body,{attributes:true,attributeFilter:["class"]});
  state.dispose=()=>{cancelAnimationFrame(state.frame);theme.disconnect();stop();state.off();state.seams?.remove();mounted.delete(root)};
  state.frame=requestAnimationFrame(ready);
}
export function closeFrame(app){
  const root=windows.get(app)??(app.element?.matches ? app.element : app.element?.[0]);
  windows.delete(app);
  mounted.get(root)?.dispose();
}
