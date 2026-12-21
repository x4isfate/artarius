// Content belongs to one object. Pan, zoom and selection are local.
export function mountWorldBoard(root,{data,objects,canEdit,save,open,asset,lang='ru',localImages=false}) {
  const txt=(ru,en)=>lang==='ru'?ru:en;
  const h=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const bound=(x,min,max)=>Math.min(max,Math.max(min,Number(x)||0));
  const clone=v=>JSON.parse(JSON.stringify(v));
  let model=clone(data||{nodes:[],links:[]}),selected=null,linking=null,drag=null,zoom=1,x=0,y=0;
  let hand=false,group=new Set(),future=[],history=[],changed=false,editing=false;
  const obj=i=>objects.find(o=>o.id===i);
  const node=i=>model.nodes.find(o=>o.id===i);
  const exists=n=>!n.ref||obj(n.ref);
  const signs={note:'◩',ref:'⬡',image:'▧',link:'↗',undo:'↶',redo:'↷',pan:'✥',pointer:'➤',remove:'×',fit:'⛶',minus:'−',plus:'+'};
  const btn=(k,v)=>`<button type="button" title="${h(v)}" aria-label="${h(v)}" data-b="${k}">${signs[k]?'<b>'+signs[k]+'</b>':''}${['fit','undo','redo','minus','plus','remove'].includes(k)?'':h(v)}</button>`;
  root.classList.add('aw-board');
  root.tabIndex=0;
  root.innerHTML=`<div class="aw-viewport"><div class="aw-plane"></div><svg class="aw-nav"></svg></div>
    <div class="aw-tools">
      <div class="aw-rail">${canEdit?btn('pointer','Выбор')+btn('pan','Рука')+'<hr>'+btn('note','Стикер')+btn('ref','Объект')+btn('image','Фото')+btn('link','Связь'):btn('pan','Рука')}</div>
      <div class="aw-float" hidden>${canEdit?btn('edit','Изменить')+btn('tone','Цвет')+btn('copy','Копия')+btn('remove','Удалить'):''}</div>
      <div class="aw-scale">${canEdit?btn('undo','Отменить')+btn('redo','Вернуть')+'<i></i>':''}${btn('minus','Уменьшить')}<output></output>${btn('plus','Увеличить')}${btn('fit','Уместить всё')}</div>
    </div>
    <div class="aw-entry" hidden></div><div class="aw-msg"></div>`;
  const q=sel=>root.querySelector(sel), view=q('.aw-viewport'), plane=q('.aw-plane'),entry=q('.aw-entry');
  const msg=s=>q('.aw-msg').textContent=s;
  const hint=()=>msg(canEdit?txt('Shift + щелчок · группа     /     Тяни ● для связи     /     Двойной щелчок · открыть','Drag cards or pan. Use Link to connect two cards. Double click an object to open it.'):txt('Просмотр · тяните фон, меняйте масштаб колесом.','Read only · drag background and zoom with wheel.'));
  const transform=()=>{plane.style.transform=`translate(${x}px,${y}px) scale(${zoom})`;view.style.backgroundPosition=`${x}px ${y}px`;view.style.backgroundSize=24*zoom+'px '+24*zoom+'px';q('output').textContent=Math.round(zoom*100)+'%';mini()};
  const moveZoom=(value,a=view.clientWidth/2,b=view.clientHeight/2)=>{const prev=zoom;zoom=bound(value,.15,2.4);x=a-(a-x)*zoom/prev;y=b-(b-y)*zoom/prev;transform()};
  function mini(){
    const nav=q('.aw-nav'),vx=-x/zoom,vy=-y/zoom,vw=view.clientWidth/zoom,vh=view.clientHeight/zoom;
    const items=[...plane.querySelectorAll('.aw-piece')], l=Math.min(vx,...items.map(o=>o.offsetLeft)),t=Math.min(vy,...items.map(o=>o.offsetTop)),w=Math.max(vx+vw,...items.map(o=>o.offsetLeft+o.offsetWidth))-l,z=Math.max(vy+vh,...items.map(o=>o.offsetTop+o.offsetHeight))-t;
    nav.setAttribute('viewBox',[l-20,t-20,w+40,z+40].join(' '));
    nav.innerHTML=items.map(o=>`<rect x="${o.offsetLeft}" y="${o.offsetTop}" width="${o.offsetWidth}" height="${o.offsetHeight}" fill="${o.classList.contains('aw-picked')?'#923145':'#b0a695'}"/>`).join('')+`<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" stroke="#885333" stroke-width="2" vector-effect="non-scaling-stroke" fill="#ebbb6133"/>`;
    nav.onpointerdown=e=>{e.stopPropagation();const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(nav.getScreenCTM().inverse());x=view.clientWidth/2-p.x*zoom;y=view.clientHeight/2-p.y*zoom;transform()};
  }
  function fit(){
    const els=[...plane.querySelectorAll('.aw-piece')];
    if(!els.length){zoom=1;x=y=0;transform();return}
    const l=Math.min(...els.map(e=>e.offsetLeft)),t=Math.min(...els.map(e=>e.offsetTop));
    const r=Math.max(...els.map(e=>e.offsetLeft+e.offsetWidth)),b=Math.max(...els.map(e=>e.offsetTop+e.offsetHeight));
    zoom=bound(Math.min(1.3,(view.clientWidth-320)/(r-l),(view.clientHeight-120)/(b-t)),.15,2);
    x=(view.clientWidth-(l+r)*zoom)/2;y=(view.clientHeight-(b+t)*zoom)/2;transform();
  }
  function paths(){
    const centers=new Map([...plane.querySelectorAll('.aw-piece')].map(e=>[e.dataset.node,[e.offsetLeft+e.offsetWidth/2,e.offsetTop+e.offsetHeight/2]]));
    q('.aw-plane>svg').innerHTML=model.links.map(({a,b,label})=>{
      const from=centers.get(a),to=centers.get(b);if(!from||!to)return '';
      const [x1,y1]=from,[x2,y2]=to,mid=(x1+x2)/2;
      return `<path d="M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}" fill="none" stroke="#e1ae6d" stroke-width="2.4"/><text x="${mid}" y="${(y1+y2)/2-7}">${h(label)}</text>`;
    }).join('');
  }
  function update(){
    for(const e of plane.querySelectorAll('.aw-piece'))e.classList.toggle('aw-picked',group.has(e.dataset.node));
    for(const key of ['edit','tone','remove'])if(q(`[data-b=${key}]`))q(`[data-b=${key}]`).disabled=!selected||!!(key==='edit'&&node(selected)?.ref);
    if(canEdit){
      q('.aw-float').hidden=!selected||editing||linking!==null||hand;
      q('[data-b=pointer]').classList.toggle('aw-on',!hand&&linking===null);
      q('[data-b=pan]').classList.toggle('aw-on',hand);
      q('[data-b=redo]').disabled=!future.length;
      q('[data-b=copy]').disabled=!!node(selected)?.ref;
      q('[data-b=undo]').disabled=!history.length;q('[data-b=link]').classList.toggle('aw-on',linking!==null)}
  }
  function draw(){
    plane.innerHTML='<svg aria-hidden="true"></svg>'+model.nodes.filter(exists).map(n=>{
      const ref=obj(n.ref),src=asset?.(ref?.image||n.image)||'';
      const frame=ref?.frame;
      const model=Number.isInteger(frame)?'<div class="aw-model" style="background-position:-'+(frame%15*128)+'px -'+(Math.floor(frame/15)*128)+'px"></div>':'';
      return `<div class="aw-piece" data-node="${h(n.id)}" ${ref?"data-ref":""} data-tone="${bound(n.tone,0,2)}" style="left:${bound(n.x,-6000,6000)}px;width:${bound(n.w||222,162,560)}px;top:${bound(n.y,-6000,6000)}px">
        ${canEdit?'<i class="aw-port" title="Соединить"></i><i class="aw-resize"></i>':''}<small>${h(ref?.kind||n.kind||txt('Заметка','Note'))}</small>${model||(src?`<img draggable="false" alt="" src="${h(src)}">`:'')}<strong>${h(ref?.name||n.name)}</strong><p>${h(ref?.text||n.text)}</p></div>`;
    }).join('');
    paths();update();transform();
  }
  const checkpoint=()=>{future=[];history.push(clone(model));if(history.length>25)history.shift()};
  const commit=()=>{changed=true;save?.(clone(model));draw()};
  const close=()=>{entry.hidden=true;entry.replaceChildren();editing=false;linking=null;hint();update()};
  function freeSpot(){
    const rects=[...plane.querySelectorAll('.aw-piece')].map(e=>[e.offsetLeft,e.offsetTop,e.offsetWidth,e.offsetHeight]);
    let best=null,score=Infinity;
    for(let i=0;i<700;i++){
      const radius=30*Math.sqrt(i),px=(view.clientWidth/2-x)/zoom-111+Math.cos(i*2.4)*radius,py=(view.clientHeight/2-y)/zoom-80+Math.sin(i*2.4)*radius;
      const cost=radius+(px*zoom+x<94||py*zoom+y<40||(px+222)*zoom+x>view.clientWidth-30||(py+185)*zoom+y>view.clientHeight-70?500:0);
      if(cost>=score||rects.some(([l,t,w,h])=>px<l+w+10&&px+234>l&&py<t+h+10&&py+184>t))continue;
      score=cost;best={x:px,y:py};
    }
    return best||{x:(view.clientWidth/2-x)/zoom,y:(view.clientHeight/2-y)/zoom}
  }
  view.ondblclick=e=>{
    if(!canEdit||editing||hand||e.target!==view)return;
    const rect=view.getBoundingClientRect();
    form('note',null,{x:(e.clientX-rect.left-x)/zoom-111,y:(e.clientY-rect.top-y)/zoom-64});
  };
  function form(kind,n,spot){
    entry.hidden=false;editing=true;update();
    const pick=kind==='ref',edge=kind==='edge',image=kind==='image';
    const old=edge?model.links.find(l=>[l.a,l.b].includes(n.a)&&[l.a,l.b].includes(n.b)):null;
    const choices=objects.filter(o=>!model.nodes.some(k=>k.ref===o.id));
    if(pick&&!choices.length){close();msg(txt('Нет других доступных объектов','All available objects are on the board'));return}
    entry.innerHTML=(pick?`<select aria-label="Object">${choices.map(o=>`<option value="${h(o.id)}">${h(o.name)} · ${h(o.kind)}</option>`).join('')}</select>`:
    `<input maxlength="90" value="${h(edge?old?.label:n?.name)}" placeholder="${edge?txt('Название связи','Relationship'):txt('Название','Title')}">${edge?'':image?`<input class="aw-src" placeholder="${txt('Ссылка https:// или выбери файл','Image path or https://')}" value="${h(n?.image?.startsWith('data:')?'':n?.image)}"><input class="aw-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif">`:`<textarea maxlength="650" placeholder="${txt('Текст','Text')}">${h(n?.text)}</textarea>`}`)+btn('ok',txt('Готово','Done'))+(old?btn('cut',txt('Разорвать','Unlink')):'')+btn('cancel',txt('Отмена','Cancel'));
    entry.firstElementChild.focus();if(image&&!localImages){q(".aw-file").hidden=true;q(".aw-src").placeholder="Путь к файлу в Foundry"}
    let local=n?.image?.startsWith('data:')?n.image:'';
    if(image){
      q('.aw-file').onchange=()=>{
        const file=q('.aw-file').files[0];if(!file)return;
        if(file.size>1200000){msg('Выбери изображение до 1,2 МБ');return}
        const reader=new FileReader(),ok=q('[data-b=ok]');ok.disabled=true;
        reader.onload=()=>{if(ok.isConnected){local=reader.result;q('.aw-src').value='';ok.disabled=false}};
        reader.onerror=()=>{ok.disabled=false;msg('Не удалось открыть файл')};reader.readAsDataURL(file);
      }
    }
    entry.onclick=e=>{
      const cmd=e.target.closest('button')?.dataset.b;
      if(cmd==='cancel')return close();
      if(!['ok','cut'].includes(cmd))return;
      const val=entry.firstElementChild.value.trim();
      if(image&&!asset?.((q('.aw-src').value.trim()||local)))return msg(txt('Нужен путь к PNG, JPG, WebP или GIF.','Use a PNG, JPG, WebP or GIF path.'));
      if(!pick&&!edge&&!val)return entry.firstElementChild.focus();
      checkpoint();
      if(edge){
        if(old)model.links=model.links.filter(l=>l!==old);
        if(cmd==='ok')model.links.push({...n,label:val.slice(0,40)});
      }else{
        const card=n||{id:globalThis.crypto?.randomUUID?.()??Math.random().toString(36).slice(2),...(spot||freeSpot()),tone:0};
        if(pick)card.ref=val;
        else {card.name=val;if(image)card.image=(q('.aw-src').value.trim()||local);else card.text=q('textarea').value}
        if(!n)model.nodes.push(card);
        selected=card.id;group=new Set([selected]);
      }
      close();commit();if(!n)fit();
    };
  }
  q('.aw-tools').onclick=e=>{
    const cmd=e.target.closest('button')?.dataset.b;if(!cmd)return;
    if(cmd==='fit')return fit();
    if(cmd==='minus'||cmd==='plus')return moveZoom(zoom*(cmd==='plus'?1.2:1/1.2));
    if(!canEdit||editing)return;
    if(cmd==='pan'||cmd==='pointer'){hand=cmd==='pan';close();return}
    hand=false;
    if(cmd==='link'){
      if(linking!==null)return close();
      linking=selected||'';update();msg(linking?txt('Выберите вторую карточку','Select second card'):txt('Выберите две карточки','Select two cards'));return;
    }
    const n=node(selected);linking=null;update();
    if(['undo','redo'].includes(cmd)){
      const [from,to]=cmd==='undo'?[history,future]:[future,history];if(!from.length)return;
      to.push(model);model=from.pop();selected=null;group.clear();close();commit();return
    }
    if(cmd==='copy'&&n&&!n.ref){checkpoint();const c={...n,id:globalThis.crypto?.randomUUID?.()??Math.random().toString(36).slice(2),x:n.x+32,y:n.y+36};selected=c.id;group=new Set([selected]);model.nodes.push(c);commit();return}
    if(cmd==='edit'&&n)return form(n.image?'image':'note',n);
    if(['note','image','ref'].includes(cmd))return form(cmd);
    if(!n)return;
    if(cmd==='tone'){checkpoint();for(const a of model.nodes)if(group.has(a.id))a.tone=((a.tone||0)+1)%6;commit()}
    if(cmd==='remove'){checkpoint();model.nodes=model.nodes.filter(z=>!group.has(z.id));model.links=model.links.filter(l=>!group.has(l.a)&&!group.has(l.b));group.clear();selected=null;commit()}
  };
  view.onwheel=e=>{e.preventDefault();e.stopPropagation();const r=view.getBoundingClientRect();moveZoom(zoom*Math.exp(-e.deltaY*.001),e.clientX-r.left,e.clientY-r.top)};
  root.onkeydown=e=>{
    if(editing){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}return}
    if(e.target.matches('input,textarea,select'))return;
    const k=e.key.toLowerCase(),cmd=e.ctrlKey||e.metaKey?(k==='z'?(e.shiftKey?'redo':'undo'):k==='y'?'redo':k==='d'?'copy':null):({delete:'remove',v:'pointer',h:'pan',n:'note',escape:'pointer'})[k];
    if(cmd){e.preventDefault();e.stopPropagation();q('[data-b='+cmd+']')?.click()}
  };
  let lastHit;view.onpointerdown=e=>{
    if(e.button!==0||editing)return;
    root.focus({preventScroll:true});
    const el=e.target.closest('.aw-piece'),n=hand?null:node(el?.dataset.node);
    if(n&&canEdit&&e.target.matches('.aw-port')){
      lastHit=null;view.setPointerCapture(e.pointerId);drag={port:n.id,el};return
    }
    if(e.shiftKey&&n&&canEdit){lastHit=null;if(group.has(n.id))group.delete(n.id);else group.add(n.id);selected=[...group].at(-1);update();return}
    if(linking!==null){
      lastHit=null;if(!n)return close();
      if(!linking){selected=linking=n.id;update();msg(txt('Выберите вторую карточку','Select second card'));return}
      if(linking!==n.id)form('edge',{a:linking,b:n.id});
      return;
    }
    selected=n?.id||null;if(!group.has(selected))group=new Set(n?[selected]:[]);update();
    const twice=!e.target.matches('.aw-resize')&&n&&lastHit?.id===n.id&&performance.now()-lastHit.at<450;lastHit=n?{id:n.id,at:performance.now()}:null;if(twice){lastHit=null;if(n.ref)open?.(n.ref);else if(canEdit)form(n.image?'image':'note',n);return}
    view.setPointerCapture(e.pointerId);
    drag={n:canEdit?n:null,el,resize:e.target.matches('.aw-resize'),width:el?.offsetWidth,others:model.nodes.filter(a=>a!==n&&group.has(a.id)).map(a=>[a,a.x,a.y]),ox:e.clientX,oy:e.clientY,x:n&&canEdit?n.x:x,y:n&&canEdit?n.y:y};
  };
  view.onpointermove=e=>{
    if(!drag)return;
    if(drag.port){
      paths();const o=drag.el,rect=view.getBoundingClientRect();
      q('.aw-plane>svg').insertAdjacentHTML('beforeend',`<path d="M${o.offsetLeft+o.offsetWidth} ${o.offsetTop+o.offsetHeight/2} L${(e.clientX-rect.left-x)/zoom} ${(e.clientY-rect.top-y)/zoom}" stroke="#aa3147" stroke-width="3" stroke-dasharray="6 4"/>`);return
    }
    const dx=e.clientX-drag.ox,dy=e.clientY-drag.oy;
    if(!drag.n){x=drag.x+dx;y=drag.y+dy;transform();return}
    if(!drag.moved){if(Math.hypot(dx,dy)<3)return;lastHit=null;checkpoint();drag.moved=true}
    if(drag.resize){drag.n.w=bound(drag.width+dx/zoom,162,560);drag.el.style.width=drag.n.w+'px';paths();return}
    for(const [a,ox,oy] of drag.others){a.x=ox+dx/zoom;a.y=oy+dy/zoom;const o=[...plane.children].find(k=>k.dataset.node===a.id);if(o){o.style.left=a.x+'px';o.style.top=a.y+'px'}}
    drag.n.x=bound(drag.x+dx/zoom,-6000,6000);drag.n.y=bound(drag.y+dy/zoom,-6000,6000);
    drag.el.style.left=drag.n.x+'px';drag.el.style.top=drag.n.y+'px';paths();
  };
  view.onpointerup=e=>{
    if(!drag?.port)return;const a=drag.port;drag=null;paths();
    const o=document.elementFromPoint(e.clientX,e.clientY)?.closest('.aw-piece');
    if(o&&plane.contains(o)&&o.dataset.node!==a)form('edge',{a,b:o.dataset.node})
  };
  view.onlostpointercapture=()=>{const was=drag;drag=null;if(was?.port)paths();if(was?.moved)commit()};
  plane.addEventListener('load',()=>{paths();mini()},true);
  draw();hint();fit();
  return {value:()=>clone(model),dirty:()=>changed||editing,fit};
}
