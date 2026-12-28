import { gazeSettings, watchGaze } from "../gaze-settings.mjs";

// Две узкие полосы поверх карты. Не читаем пиксели сцены и не копируем её содержимое.
export function timeglass(root){
  let delta=0, shown=0, frame=0, bands=[];
  const stop=()=>{
    cancelAnimationFrame(frame);
    frame=0;
    for(const band of bands)band.remove();
    bands=[];
    shown=0;
  };
  function render(value,level){
    if(!bands.length){
      for(const right of [false,true]){
        const band=document.createElement("canvas");
        band.setAttribute("aria-hidden","true");
        band.className="art-timeglass";
        band.width=300;
        band.height=960;
        band.style.cssText="position:absolute;top:0;height:100%;width:min(20%,300px);pointer-events:none;"+
          (right?"right:calc(100% - var(--ax-free,100%));transform:scaleX(-1)":"left:0");
        root.prepend(band);
        bands.push(band);
      }
    }
    bands.forEach((band,i)=>draw(band,value,i,level));
  }
  function refresh(){
    const {motion,level}=gazeSettings();
    if(!level||!delta)return stop();
    cancelAnimationFrame(frame);
    const target=Math.sign(delta)*Math.min(1,.07+.31*Math.abs(delta));
    const from=shown,start=performance.now();
    function step(now){
      const t=motion?Math.min(1,(now-start)/320):1;
      shown=from+(target-from)*(1-(1-t)**3);
      render(shown,level);
      frame=t<1?requestAnimationFrame(step):0;
    }
    step(start);
  }
  const unwatch=watchGaze(refresh);
  return {
    show(next){if(next!==delta){delta=next;refresh()}},
    destroy(){unwatch();stop()}
  };
}

function draw(band,value,side,level){
  const g=band.getContext("2d"),p=Math.abs(value),past=value<0;
  g.clearRect(0,0,300,960);
  band.style.opacity=level===1?".48":"1";
  const light=g.createLinearGradient(0,0,90+210*p,0);
  light.addColorStop(0,past?`rgba(20,8,25,${p*.86})`:`rgba(255,235,154,${p*.74})`);
  light.addColorStop(1,past?"#31112900":"#ffd67000");
  g.fillStyle=light;
  g.fillRect(0,0,300,960);
  if(!past){
    // Свет в центре боковой грани виден и на светлой равнине в первом будущем раунде.
    g.save();
    g.scale(1,2.4);
    const glow=g.createRadialGradient(0,176,0,0,176,120+175*p);
    glow.addColorStop(0,`rgba(255,255,235,${Math.min(.94,1.8*p)})`);
    glow.addColorStop(.42,`rgba(255,222,134,${.72*p})`);
    glow.addColorStop(1,"#ffbf5000");
    g.fillStyle=glow;
    g.fillRect(0,0,300,400);
    g.restore();
  }
  // Соседние грани делят вершины. Один и тот же разлом при обратном ходе.
  let seed=910+side;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  const row=j=>Array.from({length:8},(_,i)=>[(i-1+rand()*.78)*56,(j-1+rand()*.8)*65]);
  let prev=row(0);
  for(let j=1;j<=16;j++){
    const next=row(j);
    for(let i=1;i<8;i++){
      const a=prev[i-1],b=prev[i],c=next[i],d=next[i-1];
      for(const tri of rand()<.5?[[a,b,c],[a,c,d]]:[[a,b,d],[b,c,d]]){
        const x=(tri[0][0]+tri[1][0]+tri[2][0])/3,y=(tri[0][1]+tri[1][1]+tri[2][1])/3;
        const r=rand(),t=rand(),depth=x/300+rand()*.21;
        const alpha=Math.min(1,Math.max(0,(p*1.22-depth)*4))*Math.min(1,p*5)*Math.min(1,(300-x)/65);
        if(alpha<=0)continue;
        const path=()=>{
          g.beginPath();
          for(const pt of tri)g.lineTo(...pt);
          g.closePath();g.fill();g.stroke();
        };
        g.save();
        g.globalAlpha=alpha;
        g.fillStyle=past?"#10081884":"#fff7c727";
        g.strokeStyle=past?"#ffe094a0":"#fff5bf55";
        path();
        if(past){
          const k=alpha**2*(1-Math.max(0,depth)*.65),size=1-k*(.08+t*.6);
          g.translate(x-k*r*38,y+k*(t-.5)*122);
          g.rotate(k*(r-.5)*1.6);g.scale(size,size);g.translate(-x,-y);
          g.fillStyle=r>.66?"#92254496":r>.3?"#3945769e":"#d5803680";
          g.strokeStyle="#ffe39ec9";
          path();
        }
        g.restore();
      }
    }
    prev=next;
  }
}
