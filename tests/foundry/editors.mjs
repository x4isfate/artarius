import { blankState } from "../../scripts/data/world.mjs";
import { resolveStyleOf, lineDash } from "../../scripts/canvas/style.mjs";
import { flushDirect } from "../../scripts/review/chat.mjs";

export async function editors({ api, F, check, assert, scene, gm, p1, win, tick, layer }) {
  const { studio: s, backend: b } = api();
  const settle = async () => { await F.settle(); await tick(); };
  const at = (which, sel) => {
    const obj = win(which)?.querySelector(sel);
    assert(obj, which + " • " + sel);
    return obj;
  };
  const click = async (which, sel) => { at(which, sel).click(); await settle(); };
  const set = async (which, sel, value) => {
    const el = at(which, sel);
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
    await settle(); await s.flush(); await settle();
  };
  const open = async id => {
    const { typeId, kind } = s.states.get(id).system;
    s.setTool({ area: "zone", line: "line", object: "mark" }[kind], { toggle: false });
    s.pickType(kind, typeId);
    await settle();
    await click("left", '[data-action="toolTab"][data-view="list"]');
    await click("left", '[data-action="editListed"][data-id="' + id + '"]');
  };
  const info = async cell => {
    s.setTool("select", { toggle: false });
    s.clearSelection();
    s.inspect(cell);
    await settle();
    await click("hud", '[data-action="hudDetails"]');
  };
  const add = async (name, typeId, geometry, style = {}) => {
    const type = s.typeById(typeId), id = b.newId();
    const state = blankState({ id, name, typeId, kind: type.kind, geometry, style, layerId: type.layerId ?? "" });
    await s._commit([{ action: "create", id, state }]);
    await settle();
    return id;
  };
  const edit = id => click("right", '[data-action="editItem"][data-id="' + id + '"]');
  const snapshot = id => JSON.stringify(s.states.get(id));
  const style = id => s.states.get(id).system.style;
  const field = name => '[data-field="' + name + '"]';
  await game.settings.set("artarius", "chatChanges", false);
  await b.setHidden([]); await settle();
  let realm, mark;
  await check("Зоны • выключенный слой, кисть, индивидуальная заливка и штриховка через оба входа", async () => {
    s.hideToast();
    await b.toggleLayer("art-special");
    const id = await add("Найяль · Утраченная территория", "area-vow", { cells: [[1, 4]] });
    assert(b.hiddenIds().has("art-special") && s.toast?.text.includes("Особые территории"), "нет подсказки слоя");
    const show = document.querySelector('[data-action="revealLayer"]');
    assert(show, "нет кнопки включения слоя");
    show.click(); await settle();
    assert(!b.hiddenIds().has("art-special"), "слой не включён");
    const other = await add("Другая территория", "area-vow", { cells: [[2, 4]] });
    assert(!s.toast?.layer, "показана подсказка видимого слоя");
    const before = snapshot(other);
    await open(id);
    assert(document.getElementById("artarius-brushbar").hidden, "редактор и кисть активны вместе");
    await set("left", field("color"), "#009966");
    await click("left", '[data-action="pickPattern"][data-pattern="hatch"]');
    await set("left", field("patternColor"), "#bb3355");
    await info([1, 4]); await edit(id);
    assert(at("right", field("patternColor")).value === "#bb3355", "штриховка не дошла до Инфо");
    await click("right", '[data-action="pickPattern"][data-pattern="dots"]');
    assert(style(id).pattern === "dots" && style(id).patternColor === "#bb3355" && style(id).color === "#009966", "нет индивидуальной раскраски");
    assert(snapshot(other) === before, "поменялась соседняя зона");
    await open(id);
    await click("left", '[data-action="toolTab"][data-view="list"]');
    await click("left", '[data-action="zoneTarget"][data-id="' + id + '"]');
    assert(s.zone.target === id, "потеряна кисть");
  });
  await check("Держава • страница без описания, две равнины одного типа", async () => {
    realm = await add("АтАум-Вены", "realm", { cells: [[5, 5], [5, 6]] });
    await open(realm);
    await set("left", field("color"), "#932331");
    await info([5, 5]);
    if (s.openId !== realm) await click("right", '[data-action="openItem"][data-id="' + realm + '"]');
    await click("right", '[data-action="objectPage"][data-id="' + realm + '"]');
    const page = document.querySelector(".art-read-page");
    assert(page?.open && page.textContent.includes("АтАум-Вены") && !page.querySelector("input,textarea"), "нет страницы");
    page.close();
    const one = await add("Первая равнина", "plains", { cells: [[3, 5]] });
    const two = await add("Вторая равнина", "plains", { cells: [[3, 6]] });
    const before = snapshot(two), base = JSON.stringify(s.typeById("plains"));
    await open(one); await set("left", field("color"), "#99aa23");
    assert(style(one).color === "#99aa23" && style(one).terrainFill && snapshot(two) === before && base === JSON.stringify(s.typeById("plains")), "равнины не независимы");
  });
  await check("Линии • красный и зелёный маршруты, старый dash/gap и сохранение точек", async () => {
    const path = [[2, 3], [3, 3], [4, 4]].map(c => { const p = s.grid.center(c); return [p.x, p.y]; });
    const id = await add("Поисковый маршрут", "road", { points: path }, { color: "#cc1122", dash: 10, gap: 5 });
    const green = await add("Зелёный маршрут", "road", { points: [[101, 102], [201, 202]] }, { color: "#008800" });
    const before = snapshot(green), base = JSON.stringify(s.typeById("road"));
    await open(id);
    await click("left", '[data-action="lineShape"][data-v="rounded"]');
    await set("left", field("bend"), "0.75");
    await set("left", field("widthStart"), "4");
    await set("left", field("widthEnd"), "9");
    await click("left", '[data-action="linePattern"][data-v="dot"]');
    await info([3, 3]); await edit(id);
    await set("right", field("color"), "#ad2133");
    assert(at("right", field("bend")).value === "0.75" && style(id).widthStart === 4 && style(id).widthEnd === 9 && style(id).color === "#ad2133", "свойства линии");
    assert(lineDash(resolveStyleOf(s.states.get(id), s.types), 9)[0] === 0.01, "старый штрих перекрыл точки");
    assert(snapshot(green) === before && base === JSON.stringify(s.typeById("road")) && JSON.stringify(s.states.get(id).system.geometry.points) === JSON.stringify(path), "чужие изменения");
  });
  await check("Метка • быстрое создание, щит и переход к точной записи базы", async () => {
    s.mark.text = "Черновик другой метки";
    await info([6, 8]);
    await click("hud", '[data-action="hudMark"]');
    await set("hud", '[data-key="quick-name"]', "Поисковый отряд ящеров");
    await click("hud", '[data-action="namedMark"]');
    mark = s.contents().marks.find(x => x.name === "Поисковый отряд ящеров")?.id;
    assert(mark && s.states.get(mark).system.typeId === "marker" && !s.states.get(mark).text, "быстрая метка взяла черновик");
    await open(mark);
    await click("left", '[data-action="setShape"][data-shape="shield"]');
    await set("left", field("bgColor"), "#672025");
    const record = await b.saveAspect({ name: "Поиск древних руин", system: { kind:"status", icon:"eye", color:"#ffffff", steps:5, start:1 } });
    await settle(); await s.attachAspect(mark, record); await s.flush(); await settle();
    await info([6, 8]);
    if (s.editId === mark) await edit(mark);
    if (s.openId !== mark) await click("right", '[data-action="openItem"][data-id="' + mark + '"]');
    assert(style(mark).shape === "shield" && style(mark).bgColor === "#672025", "нет своего оформления");
    const chip = at("right", '.art-chip[data-entry="' + record + '"]');
    assert(chip.title.includes("Поиск"), "нет подсказки");
    await click("right", '[data-action="entryEdit"][data-id="' + mark + '"]');
    await click("right", '.art-entries [data-action="stepLevel"][data-delta="1"]');
    await s.flush(); await settle();
    assert(s.states.get(mark).system.statuses[0].value === 2, "не изменилась ступень");
    at("right", '.art-erow[data-entry="' + record + '"] .art-erow-name').dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await settle();
    assert(s.aspectForm.id === record && win("aspects").textContent.includes("Общая база"), "открылась чужая запись");
    s.toggleAspects(false);
  });
  await check("Аспект и вложенный статус • переход из Инфо к соответствующим предметам", async () => {
    const aspect = s.aspects().find(a => a.name === "Неурожай" && a.system.kind === "aspect");
    await s.attachAspect(mark, aspect.id); await s.flush(); await settle();
    const nested = s.states.get(mark).system.aspects.find(x => x.itemId === aspect.id).statuses[0];
    for (const id of [aspect.id, nested.itemId]) {
      at("right", '.art-erow[data-entry="' + id + '"] .art-erow-name').dispatchEvent(new MouseEvent("dblclick", {bubbles:true}));
      await settle();
      assert(s.aspectForm.id === id, "открылась другая запись");
      s.toggleAspects(false); await settle();
    }
  });
  await check("Возврат в Предметы • снять с одного объекта, не трогать базу и соседей", async () => {
    const items = document.createElement("section");
    items.id = "items";
    document.body.append(items);
    const aspect = s.states.get(mark).system.aspects[0];
    await s.attachAspect(realm, aspect.itemId); await settle();
    const drag = async (item, target) => {
      const el = at("right", '.art-erow[data-entry="' + item + '"]');
      const dataTransfer = new DataTransfer();
      el.dispatchEvent(new DragEvent("dragstart", {bubbles:true, dataTransfer}));
      assert(document.querySelector(".art-item-return"), "нет цели снятия");
      target.dispatchEvent(new DragEvent("drop", {bubbles:true, dataTransfer}));
      await settle();
    };
    try {
      await drag(aspect.itemId, document.body);
      assert(s.states.get(mark).system.aspects.length, "сняли при отмене");
      await drag(aspect.statuses[0].itemId, items);
      assert(!s.states.get(mark).system.aspects[0].statuses.some(x=>x.itemId===aspect.statuses[0].itemId), "не снят вложенный статус");
      await drag(aspect.itemId, items);
      assert(!s.states.get(mark).system.aspects.length && s.aspectById(aspect.itemId), "ошибка снятия или удалён предмет");
      assert(s.states.get(realm).system.aspects.some(x=>x.itemId===aspect.itemId), "снят с другой зоны");
      await s.undo(); await settle();
      assert(s.states.get(mark).system.aspects.length, "отмена снятия не сработала");
    } finally { items.remove(); }
  });
  await check("Страницы мира • заметка, рисунок, ссылки и права без доступа к атласу", async () => {
    const { articlesOf } = await import("../../scripts/data/articles.mjs");
    const card = () => document.querySelector(".art-read-page[open]");
    const cmd = async key => { card().querySelector('[data-cmd="'+key+'"]').click(); await settle(); };
    const show = async () => {
      await info([6,8]);
      if (s.openId !== mark) await click("right", '[data-action="openItem"][data-id="'+mark+'"]');
      await click("right", '[data-action="objectPage"][data-id="'+mark+'"]');
    };
    await show();
    assert(!articlesOf(b.atlas).size, "чтение создало записи");
    await cmd("edit");
    card().querySelector(".art-page-desc").value = "Осмотр моста";
    card().querySelector(".art-page-editor textarea").value = '<h3>Следы</h3><img src="icons/example.png"><p>[[АтАум-Вены]]</p><section class="secret">Секрет</section>';
    await cmd("save");
    const page = articlesOf(b.atlas).get(mark);
    assert(page && page.parent !== b.atlas && page.ownership.default === 0, "не изолирована статья");
    assert(s.states.get(mark).text === "Осмотр моста" && card().querySelector(".art-article-text img"), "потеряны описание или рисунок");
    const al=async key=>{document.querySelector('[data-life="'+key+'"]').click();await settle()};
    assert(!card().querySelector('[data-cmd="board"]'), "лишняя кнопка доски");
    const oldBoard={nodes:[{name:"До обновления"}]};
    await page.setFlag("artarius","board",oldBoard); await settle();
    await gm.setFlag("artarius","signals."+b.atlas.id,[{id:mark,text:"Ищем строителей"}]);await settle();
    await cmd("activity");
    assert(!document.querySelector('[data-life="post"],.al-gem')&&!document.querySelector(".art-life").textContent.includes("Ищем строителей"),"старое намерение показано");
    await al("close");await cmd("star");
    assert(card().querySelector("[data-cmd=star]").getAttribute("aria-pressed")==="true","закладка не установлена");
    const internal=card().querySelector(".art-article-text a");
    const external=document.createElement("a");
    external.href="https://example.org/";
    internal.after(external);
    let externalHandled=false;
    external.addEventListener("click",event=>{externalHandled=true;event.preventDefault()});
    external.click();assert(externalHandled&&card().dataset.id===mark,"перехвачена внешняя ссылка");
    assert(!internal.hasAttribute("href")&&internal.tabIndex===0,"ссылка откроет ещё одно окно Foundry");
    let escaped=false;
    const watch=e=>{if(e.target===internal)escaped=true};
    document.addEventListener("click",watch);
    internal.click(); await settle();
    document.removeEventListener("click",watch);
    assert(!escaped,"внутренний переход всплыл до обработчика Foundry");
    assert(card().dataset.id === realm && card().querySelector("aside [data-article-id]"), "нет перехода и обратной ссылки");
    await cmd("back"); await cmd("close");
    await show();
    await cmd("edit");
    const updated = page.text.content + "<p>Правка из журнала</p>";
    await page.update({ "text.content": updated }); await settle();
    await cmd("save");
    assert(page.text.content === updated && card().querySelector(".art-page-editor"), "устаревшая правка затёрла статью");
    await cmd("cancel"); await cmd("close");
    let level = 0;
    page.testUserPermission = () => level >= 2;
    Object.defineProperty(page, "isOwner", { get: () => level === 3 });
    const before = snapshot(mark);
    try {
      game.user = p1; b.emit(); await settle();
      await show();
      assert(!card().textContent.includes("Следы") && !card().querySelector("[data-cmd=edit]"), "открылась приватная статья");
      await cmd("suggest");
      card().querySelector(".art-proposal").value = "Уточнить место";
      await cmd("save");
      const proposal=b.myClaims().find(c=>c.ops.some(o=>o.id===mark&&o.state?.text==="Уточнить место"));
      assert(proposal&&JSON.stringify(b.atlasStates().get(mark))===before,"текст вне очереди или без согласования");
      assert(card().querySelector(".ax-compare"),"нет сравнения версий");
      const slider=card().querySelector(".ax-compare input");
      const glass=()=>getComputedStyle(card(),"::after").opacity;
      assert(glass()==="1"&&getComputedStyle(card().querySelector(".ax-diff")).backgroundColor==="rgba(0, 0, 0, 0)","не цельный витраж");
      for (const value of [50,100,0]){
        slider.value=value;slider.dispatchEvent(new Event("input"));
        assert(+glass()===1-value/100,"неверная прозрачность сравнения");
      }
      level = 2;
      await cmd("close"); await show();
      assert(card().textContent.includes("Следы") && !card().textContent.includes("Секрет"), "доступ читателя");
      assert(!card().querySelector("[data-cmd=board]"),"доска у читателя");
      const actor={id:"deva",name:"Древада",testUserPermission:()=>true};
      game.actors.set(actor.id,actor);p1.character=actor;b.emit();await settle();
      await cmd("activity");
      await al("act");document.querySelector(".art-life textarea").value="Помогу мосту";await al("ok");
      assert(b.myClaims().some(c=>c.objectId===mark&&!c.ops.length),"нет вмешательства");
      level = 3;
      await cmd("close"); await show();
      assert(!card().querySelector("[data-cmd=edit]")&&card().querySelector("[data-cmd=suggest]"),"обход заявки");
      assert(page.getFlag("artarius","board").nodes[0].name===oldBoard.nodes[0].name,"утрачены старые данные");
      assert(gm.getFlag("artarius","signals."+b.atlas.id)[0].text==="Ищем строителей","потерян архив");
    } finally { card()?.close(); game.user = gm; b.emit(); await settle(); }
  });
  await check("Летопись • решение мастера, событие, глава и сравнение раундов",async()=>{
    const entry=b.claims().find(e=>e.claim.objectId===mark);
    assert(entry,"нет заявки на объект");
    s.openQueue();await settle();
    const apply=document.querySelector('[data-action="apply"][data-id="'+entry.claim.id+'"]');
    assert(apply,"нет кнопки решения");apply.click();await settle();
    const form=document.querySelector(".art-life");
    form.querySelector("textarea").value="Переправа открыта";
    const choice=s.aspects().find(o=>o.system.kind==="aspect"&&o.name!=="Неурожай");
    assert(choice,"нет тестового аспекта");form.querySelector("select").value=choice.id;
    form.querySelector('[data-life=yes]').click();await settle();
    assert(b.atlas.getFlag("artarius","events").some(e=>e.what==="Переправа открыта"&&!e.actor),"нет вердикта");
    await settle();
    assert(b.atlas.getFlag("artarius","events").some(e=>e.id===mark&&e.actor==="deva"&&e.what.includes(choice.name)),"не назначен аспект от имени демиурга");
    const shell=document.createElement("div");shell.innerHTML="<header></header>";
    Hooks.callAll("renderActorSheetV2",{actor:p1.character},shell);
    shell.querySelector(".al-trace").click();await settle();
    assert(document.querySelector(".art-life").textContent.includes(choice.name),"не показано влияние на листе");
    document.querySelector(".art-life").close();await settle();p1.character=null;game.actors.delete("deva");b.emit();
    s.setTool("select",{toggle:false});await settle();
    document.querySelector('[data-life=feed]').click();await settle();
    document.querySelector('[data-life=time]').click();await settle();
    const oldConfirm=window.confirm;window.confirm=()=>true;
    try{document.querySelector('[data-life=end]').click();await settle();await settle()}finally{window.confirm=oldConfirm}
    assert(b.atlas.getFlag("artarius","round")===2,"не закрыт раунд");
    assert(document.querySelectorAll(".al-map canvas").length===2,"нет сравнения");
    document.querySelector(".art-life").close();
  });
  await check("Гербы • две точки в зоне, точка реки и заявка с координатами", async () => {
    const area=await add("Пойма","area-vow",{cells:[[6,2],[6,3],[6,4],[6,5],[6,6]]});
    const river=await add("Река у переправы","river",{points:[[2,1],[2,5],[2,9]].map(c=>{
      const {x,y}=s.grid.center(c);return [x,y];
    })});
    const al=async key=>{
      const el=document.querySelector('[data-life="'+key+'"]');
      assert(el,"нет действия "+key);el.click();await settle();
    };
    const cmd=async key=>{document.querySelector('.art-read-page[open] [data-cmd="'+key+'"]').click();await settle()};
    const show=async(id,c,action="activity")=>{
      await info(c);
      if(s.openId!==id)await click("right",'[data-action="openItem"][data-id="'+id+'"]');
      await click("right",'[data-action="objectPage"][data-id="'+id+'"]');
      s.inspect([4,4]);await settle();
      await cmd(action);
      assert(document.querySelector(".art-life[open] header").textContent.includes(c.join(":")),"потерян выбранный гекс");
    };
    for(const [id,c,cmdKey] of [[area,[6,2],"move"],[area,[6,6],"extra"],[river,[2,3],"move"]]){
      await show(id,c,"pin");await al(cmdKey);await cmd("close");
    }
    assert(b.atlas.getFlag("artarius","crest."+area).length===2,"нет двух гербов");
    assert(b.atlas.getFlag("artarius","crest."+river)[0].join()==="2,3","река потеряла точку");
    const pins=()=>b.atlas.getFlag("artarius","crest."+area).map(c=>c.join()).join("|");
    const geometry=JSON.stringify(s.states.get(area).system.geometry);
    const signals=layer.renderer.signals;
    const send=(type,p)=>{
      const {x,y}=canvas.stage.toGlobal(new PIXI.Point(p.x,p.y));
      canvas.app.view.dispatchEvent(new PointerEvent(type,{bubbles:true,clientX:x,clientY:y,button:0,pointerId:6}));
    };
    const drag=async (from,to,cancel=false)=>{
      const crest=signals.entries.find(e=>e.kind==="crest"&&e.item.id===area&&s.grid.cellAt(e.item.pos).join()===from.join());
      assert(crest&&signals.hit(crest)===crest,"не доступен герб "+from);
      send("pointerdown",crest);
      send("pointermove",s.grid.center(to));
      send(cancel?"pointercancel":"pointerup",s.grid.center(to));await settle();
    };
    for (const shape of ["circle","square","triangle"]){
      await show(area,[6,2],"pin");await al("shape-"+shape);await cmd("close");
      assert(signals.entries.some(e=>e.kind==="crest"&&e.item.id===area&&e.item.shape===shape),"не применена форма "+shape);
    }
    await drag([6,2],[5,4]);await drag([6,2],[6,4],true);
    assert(pins()==="6,2|6,6","изменение вне зоны или после отмены");
    await drag([6,2],[6,4]);layer.refresh(true);await settle();
    assert(pins()==="6,4|6,6"&&JSON.stringify(s.states.get(area).system.geometry)===geometry,"перенос изменил зону или соседний герб");
    const crest=signals.entries.find(e=>e.kind==="crest"&&e.item.id===area);
    send("pointerdown",crest);send("pointerup",crest);await settle();
    assert(document.querySelector(".art-read-page[open]")?.dataset.id===area,"герб не открыл страницу");
    await cmd("close");
    try {
      game.user=p1;b.emit();await settle();
      await drag([6,4],[6,5]);
      assert(pins()==="6,4|6,6","игрок передвинул герб мастера");
      await show(river,[2,3]);
      await al("act");document.querySelector(".art-life[open] textarea").value="Обустроить брод";await al("ok");
      assert(b.myClaims().some(c=>c.objectId===river&&c.cell?.join()==="2,3"),"заявка потеряла место");await cmd("close");
    } finally { game.user=gm;b.emit();await settle(); }
    const {claim}=b.claims().find(e=>e.claim.objectId===river);
    s.openQueue();await settle();
    s.inspect([4,4]);
    document.querySelector('[data-action="claimGoTo"][data-id="'+claim.id+'"]').click();await settle();
    assert(s.inspected.join()==="2,3","мастер не попал к переправе");
    document.querySelector('[data-action="apply"][data-id="'+claim.id+'"]').click();await settle();
    const form=document.querySelector(".art-life[open]");
    form.querySelector("textarea").value="Брод готов";
    form.querySelector("select").selectedIndex=1;
    await al("yes");await settle();
    const log=b.atlas.getFlag("artarius","events").filter(e=>e.id===river&&!e.created);
    assert(log.length===2&&log.every(e=>e.cell?.join()==="2,3"&&!e.to),"хроника потеряла гекс");
    await show(river,[2,7]);
    await al("story:"+log[0].key);
    document.querySelector(".art-life[open] textarea").value="Вниз по течению";await al("ok");
    await al("storyCell:2,7");assert(s.inspected.join()==="2,7","свидетельство потеряло гекс");
    await cmd("close");
    await show(river,[2,7]);await al("event:"+log[0].key);
    assert(s.inspected.join()==="2,3","переход к событию ведёт в середину реки");await cmd("close");
  });
  await check("Метки и линии • выключенные переключатели, отказ и повторное включение", async () => {
    await b.setHidden(["@marks","@lines"]);
    await add("Флаг", "marker", { ...s.grid.center([2,4]), cell:[2,4] });
    assert(s.toast?.layer?.includes("@marks") && b.hiddenIds().has("@marks"), "нет подсказки для меток");
    s.hideToast();
    await add("Путь", "road", { points:[[50,10],[50,100]] });
    assert(s.toast?.layer?.includes("@lines") && b.hiddenIds().has("@lines"), "нет подсказки для линий");
    await click("toast", '[data-action="revealLayer"]');
    assert(b.hiddenIds().has("@marks") && !b.hiddenIds().has("@lines"), "лишнее переключение");
    await b.setHidden([]); await settle();
  });
  await check("Столицы • Меркинтополь, порог 36/32.5 px и пересечение", async () => {
    const rd = layer.renderer;
    const { zoomLevel } = await import("../../scripts/canvas/glass.mjs");
    assert(zoomLevel(72, 3) === 4 && zoomLevel(64.9, 4) === 3, "базовый порог поменялся");
    const m = (name, c) => add(name, "capital", { ...s.grid.center(c), cell:c });
    await m("Меркинтополь", [1, 1]); await m("Меркинтополь II", [1, 2]); await m("Дальняя", [1, 11]);
    await scene.update({ "flags.artarius.world.style": "glass" }); await settle();
    layer.refresh(true); await settle();
    const zoom = width => rd.setScale(width / (s.grid.radius * Math.sqrt(3)));
    const visible = () => rd.markLabels.visible && rd.markLabels.children.some(l => l.text === "Меркинтополь" && l.visible);
    zoom(20); zoom(35); assert(!visible(), "слишком рано");
    zoom(36.1); assert(visible(), "столица пропала");
    assert(rd.markLabels.children.some(l => l.text === "Меркинтополь II" && !l.visible), "пересекающиеся подписи не разрешены");
    assert(rd.markLabels.children.some(l => l.text === "Дальняя" && l.visible), "подавлены все столицы");
    zoom(32.6); assert(visible(), "исчезла раньше порога");
    zoom(32.4); assert(!visible(), "не исчезла");
    zoom(100);
  });
  await check("Журнал • сохранение, две роли, скрытые поля, шаблоны и отменённые правки", async () => {
    await flushDirect();
    await game.settings.set("artarius", "chatChanges", true);
    const count = () => F.created.messages.length;
    const start = count();
    const before = s.states.get(realm);
    s.setField(realm, "name", "Республика Суверенный Мидланд");
    await s.flush(); await settle();
    await s.edit(realm, st => {
      st.text = '<section class="secret">тайна мастера</section>';
      st.system.ext = { private: "тайна мастера" };
      st.system.style.color = "#135792";
    }, { now:true });
    await settle(); await flushDirect();
    assert(count() === start + 1, "двойной журнал");
    const msg = F.created.messages.at(-1), change = msg.getFlag("artarius", "mapChange");
    assert(change?.name === "Республика Суверенный Мидланд" && !JSON.stringify(msg._source).includes("тайна мастера"), "данные мастера попали в сообщение");
    const read = async user => {
      game.user = user;
      b.emit(); await settle();
      const box = document.createElement("section");
      box.innerHTML = msg.content;
      Hooks.callAll("renderChatMessageHTML", msg, box);
      await settle();
      box.querySelector("button")?.click(); await settle();
      return box;
    };
    for (const user of [gm, p1]) {
      const box = await read(user);
      assert(box.textContent.includes(before.name) && box.textContent.includes("#932331") && box.textContent.includes("#135792") && s.openId === realm, "нет перехода и различий");
    }
    game.user = gm; b.emit(); await settle();
    const n = count();
    await b.commitOps([{action:"update", id:realm, state:structuredClone(s.states.get(realm))}], {source:"template"});
    await flushDirect(); assert(count() === n, "запись о шаблоне");
    await s.edit(realm, st => {
      st.system.visibility = {mode:"gm", users:[]};
      st.name = "Скрытый Мидланд";
    }, {now:true});
    await settle(); await flushDirect();
    assert(count() === n && !(await read(p1)).querySelector("button"), "доступ к скрытой зоне");
    game.user = gm; b.emit(); await settle();
    const secret = blankState({ id:b.newId(), kind:"object", name:"Тайное святилище", typeId:"marker", geometry:{cell:[2,4], x:100,y:100} });
    secret.system.visibility = {mode:"some", users:[]};
    await b.commitOps([{action:"create", id:secret.id, state:secret}]);
    await settle(); await flushDirect();
    assert(count() === n, "сообщение о скрытом объекте");
    const privateType = { ...s.typeById("marker"), id:"secret-test", name:"Закрытый тип", visibility:{mode:"gm",users:[]} };
    await b.saveType(privateType);
    await settle();
    await add("Скрыта типом", "secret-test", { ...s.grid.center([2,3]), cell:[2,3] });
    await flushDirect();
    assert(count() === n, "сообщение о скрытом типе");
    const temp = await add("Пробная", "area-vow", { cells:[[3,3]] });
    await s.deleteFeature(temp);
    await settle(); await flushDirect();
    assert(count() === n, "сообщение об отменённом создании");
    await game.settings.set("artarius", "chatChanges", false);
  });

  await check("Осмотр • быстрое создание, поиск, статусы и личное прочтение",async()=>{
    s.closeRight();s.setTool("select",{toggle:false});s.clearSelection();
    const modal=()=>document.querySelector("dialog.art-life[open]");
    const choose=async action=>{
      const btn=modal()?.querySelector('[data-life="'+action+'"]');
      assert(btn,"нет кнопки "+action);btn.click();await settle();
    };
    // Второй игрок видел карту до новых объектов: для него всё дальше — новое.
    const asPlayer=async fn=>{
      try{game.user=game.users.get("p2");b.emit();await settle();return await fn()}
      finally{game.user=gm;b.emit();await settle()}
    };
    await asPlayer(()=>{});
    const made=[];
    for(const [kind,name,type] of [["object","Переправа демиурга","marker"],["area","Земли демиурга","area-vow"],["line","Тропы демиурга","road"]]){
      s.inspect([4,3]);if(kind==="line")s.inspectToggle([4,4]);
      await settle();await click("hud","[data-action=quickCreate]");
      await choose(kind);
      modal().querySelector("select").value=type;modal().querySelector("[name=name]").value=name;
      await choose("create");
      const st=[...s.states.values()].find(x=>x.name===name);
      assert(st?.system.kind===kind,"не создано "+name);made.push(st);
    }
    s.clearSelection();s.closeHud();await settle();
    const signals=layer.renderer.signals,board=canvas.app.view;
    const id=made[0].id,indicator=()=>signals.entries.find(e=>e.item.id===id&&e.kind==="new");
    const screen=p=>canvas.stage.toGlobal(new PIXI.Point(p.x,p.y));
    const pointer=(type,p)=>{
      const {x,y}=screen(p);
      board.dispatchEvent(new PointerEvent(type,{bubbles:true,clientX:x,clientY:y,button:0,pointerId:3}));
    };
    assert(!document.querySelector(".ax-node"),"остались плавающие кнопки");
    assert(!indicator(),"1.6.3: своё показано как новое");
    // Дальше те же объекты поставил другой игрок.
    await b.atlas.updateEmbeddedDocuments("JournalEntryPage",made.map(({id})=>({_id:id,"system.author":"p1"})));
    b.emit();await settle();
    assert(indicator(),"нет нового объекта");
    const badge=indicator();
    assert(badge.node.parent===layer.renderer.markAnchors.get(id)?.node,"уведомление не прикреплено к метке");
    for(let i=0;i<20;i++)Hooks.callAll("canvasPan",canvas,{scale:canvas.stage.scale.x});
    await settle();
    assert(indicator()===badge,"пересборка при панорамировании");
    for(const mode of ["zones","marks","lines","players","layers","select"]){
      await click("layerbar",`[data-mode="${mode}"]`);
      assert(indicator(),"нет уведомлений в режиме "+mode);
    }
    if(s.layersOpen)s.toggleLayers();
    s.closeRight();
    await info([4,3]);
    for(const obj of made)assert(win("right").querySelector(`[data-id="${obj.id}"] .ax-read-state.ax-new`),"нет уведомления в Инфо: "+obj.name);
    assert(indicator(),"осмотр гекса прочитал объект");
    s.closeRight();s.clearSelection();s.closeHud();await settle();
    const dock=document.getElementById("sidebar");
    const original=dock.style.width, scale=canvas.stage.scale.x;
    const tabs=document.createElement("nav"), panel=document.createElement("div");
    tabs.id="sidebar-tabs";panel.id="sidebar-content";
    tabs.style.cssText="position:absolute;left:-24px;top:0;width:40px;height:370px";
    panel.innerHTML='<section id="chat" style="height:100vh"><button id="chat-controls">Чат</button></section>';
    try {
      const atPoint=(el)=>{
        const r=el.getBoundingClientRect();
        return document.elementsFromPoint(r.left+r.width/2,r.top+r.height/2).includes(el);
      };
      dock.style.width="93vw";await tick();await tick();
      const covered=()=>dock.getBoundingClientRect().left<=screen(indicator()).x && !document.querySelector(".ax-node");
      assert(covered(),"ромб над панелью Foundry");
      dock.style.width="60px";await tick();await tick();
      assert(!covered(),"ромб не вернулся при сужении");
      canvas.stage.scale.set(.12);Hooks.callAll("canvasPan",canvas,{scale:.12});await settle();
      const count=signals.entries.find(e=>e.item.counter&&e.kind==="new"&&e.x>0&&e.y>0);
      assert(count&&signals.hit(count)===count,"не видно счётчика");
      canvas.panned=null;
      pointer("pointerdown",count);pointer("pointerup",count);assert(canvas.panned?.scale>.12,"не работает переход по счётчику");
      document.body.classList.add("crlngn-ui");
      dock.append(tabs,panel);Hooks.callAll("renderSidebar");
      for(const width of ["320px","440px","250px"]){
        dock.style.width=width;await tick();await tick();
        assert(tabs.getBoundingClientRect().right<=panel.getBoundingClientRect().left,"вкладки перекрывают чат");
        assert(atPoint(tabs),"вкладки недоступны");
      }
      panel.hidden=true;Hooks.callAll("collapseSidebar");await tick();await tick();
      assert(!tabs.style.getPropertyValue("--ax-rail-shift"),"отступ остался после сворачивания");
    } finally {
      tabs.remove();panel.remove();document.body.classList.remove("crlngn-ui");Hooks.callAll("renderSidebar");
      dock.style.width=original;canvas.stage.scale.set(scale);
      Hooks.callAll("canvasPan",canvas,{scale});await settle();
    }
    const search=async()=>{
      document.querySelector(".ax-tools [data-life=search]").click();await settle();
      const input=modal().querySelector("input");
      assert(!modal().textContent.includes("Тайное святилище")||game.user.isGM,"секрет в поиске");
      input.value="Переправа демиурга";input.dispatchEvent(new Event("input",{bubbles:true}));
      modal().querySelector(".ax-results button").click();await settle();
    };
    await search();
    const card=()=>document.querySelector(".art-read-page[open]");
    assert(card().dataset.id===id&&!indicator(),"объект остался непрочитанным");
    card().querySelector("[data-cmd=add]").click();await settle();
    modal().querySelector("input").value="Защита переправы";await choose("status");
    await settle();assert(s.states.get(id).system.statuses.some(o=>o.name==="Защита переправы"),"не добавлен статус");
    card().close();await settle();
    const changed=()=>signals.entries.some(e=>e.item.id===id&&e.kind==="changed");
    await asPlayer(async()=>{
      assert(indicator(),"прочтение одного пользователя скрыло объект от другого");
      await search();card().close();await settle();
      assert(!indicator()&&!changed(),"прочитанный объект остался отмеченным");
    });
    s.edit(id,st=>{st.system.statuses.push({id:"st-later",name:"Мост достроен"})},{now:true});await settle();
    assert(!changed(),"1.6.3: своя правка показана как чужая");
    await asPlayer(async()=>{
      assert(changed(),"нет индикатора изменения");
      await info([4,3]);
      assert(win("right").querySelector(`[data-id="${id}"] .ax-read-state.ax-changed`),"изменения не показаны в Инфо");
      document.querySelector(".ax-tools [data-life=feed]").click();await settle();
      await choose("allread");
      modal()?.close();await settle();
      assert(!signals.entries.some(e=>["new","changed"].includes(e.kind)),"1.6.3: «Отметить всё как просмотренное» оставило значки");
    });
  });
}
