/**
 * Слой гекс-мира на холсте Foundry. Рисует мир и передаёт мышь студии.
 * Вся логика инструментов живёт в студии; здесь только перевод событий Foundry.
 */
import { MODULE_ID } from "../constants.mjs";
import { attachGaze } from "./gaze.mjs";
import HexRenderer from "./hex-renderer.mjs";
import { MODES } from "../studio.mjs";
import { activityCell } from "../data/world.mjs";

const { InteractionLayer } = foundry.canvas.layers;

export const LAYER_NAME = "artarius";

/** Инструменты в группе Артария в колонке слева. */
const CONTROL_TOOLS = [
  ["select", "fa-solid fa-arrow-pointer"],
  ["zone", "fa-solid fa-draw-polygon"],
  ["mark", "fa-solid fa-location-dot"],
  ["line", "fa-solid fa-route"]
];

/** Модуль кладёт сюда студию и backend при запуске. */
export const runtime = { studio: null, backend: null, isWorld: () => false };

/** Модификаторы клавиш из DOM-события. */
function mods(e = {}) {
  return { shift: !!e.shiftKey, alt: !!e.altKey, ctrl: !!(e.ctrlKey || e.metaKey) };
}

/** Элемент <canvas> Foundry. PIXI 7 зовёт его view, PIXI 8 — canvas. */
export function boardElement() {
  return canvas.app?.canvas ?? canvas.app?.view ?? document.getElementById("board");
}

/**
 * Точка DOM-события в координатах сцены.
 * Глобальные координаты PIXI — это CSS-пиксели относительно элемента холста.
 */
export function scenePoint(ev, el = boardElement()) {
  const r = el.getBoundingClientRect();
  const p = canvas.stage.worldTransform.applyInverse(new PIXI.Point(ev.clientX - r.left, ev.clientY - r.top));
  return { x: p.x, y: p.y };
}

/** Отладка ввода: api.debugInput(true) пишет в консоль каждое нажатие. */
export const inputDebug = { on: false, warned: false };
const dlog = (...args) => { if ( inputDebug.on ) console.log(`${MODULE_ID} | ввод:`, ...args); };

export default class HexLayer extends InteractionLayer {
  constructor() {
    super();
    this.renderer = null;
    this._frame = null;
    this._unsub = null;
  }

  static get layerOptions() {
    return foundry.utils.mergeObject(super.layerOptions, { name: LAYER_NAME, zIndex: 180 });
  }

  /**
   * Группа в колонке инструментов слева. Видна только на сцене Артария.
   * Четыре инструмента и кнопки: заявки, слои, аспекты, настройки и генератор (мастер), справка, кнопки расширений.
   */
  static prepareSceneControls() {
    const tools = {};
    // Порядок колонки (0.9.9): Осмотр, Зоны, Метки, Линии, Заявки, Слои, Аспекты, Настройки, Генератор, Как играть.
    const TITLE = { select: "ART.Mode.select", zone: "ART.Mode.zones", mark: "ART.Mode.marks", line: "ART.Mode.lines" };
    CONTROL_TOOLS.forEach(([name, icon], order) => {
      tools[name] = { name, order, icon, title: TITLE[name] };
    });
    const gm = !!game.user?.isGM;
    const button = (name, icon, title, order, visible = true) => {
      tools[name] = {
        name, order, icon, title, button: true, visible,
        onChange: () => runtime.buttons?.[name]?.()
      };
    };
    button("queue", "fa-solid fa-scroll", "ART.Mode.players", 4);
    button("layers", "fa-solid fa-layer-group", "ART.Layer.title", 5);
    button("aspects", "art-star4", "ART.Aspect.title", 6);
    button("settings", "fa-solid fa-gear", "ART.Settings.title", 7, gm);
    button("generator", "fa-solid fa-mountain-sun", "ART.Gen.title", 8, gm);
    button("guide", "fa-solid fa-circle-question", "ART.Guide.title", 9);
    let order = 20;
    for ( const a of runtime.extraButtons?.() ?? [] ) {
      if ( a.gmOnly && !gm ) continue;
      if ( a.visible && !a.visible() ) continue;
      const name = `x-${a.id}`;
      const ic = String(a.icon ?? "star");
      tools[name] = {
        name, order: order++, title: a.label ?? a.id, button: true,
        icon: ic.includes("fa-") ? ic : `fa-solid fa-${ic}`,
        onChange: () => a.onClick?.()
      };
    }
    return {
      name: LAYER_NAME,
      order: 2,
      title: "ART.Menu.open",
      icon: "fa-solid fa-dice-d6",
      layer: LAYER_NAME,
      visible: runtime.isWorld(),
      activeTool: "select",
      tools,
      onChange: (event, active) => {
        if ( active === false ) runtime.studio?.layerDeactivated();
      },
      onToolChange: (event, tool) => {
        if ( tool?.name && runtime.studio && runtime.studio.tool !== tool.name ) {
          runtime.studio.setTool(tool.name, { toggle: false, fromCanvas: true });
        }
      }
    };
  }

  /* ------------------------------------------------------------ */

  /** @override */
  async _draw(options) {
    await super._draw(options);
    if ( !runtime.isWorld() || !runtime.studio ) return;
    // Сетка могла смениться вместе со сценой: кэш центров и вершин сбрасываем до первой отрисовки.
    runtime.backend.grid.reset();
    this.renderer = new HexRenderer(runtime.backend.grid, () => this.refresh());
    this.addChild(this.renderer.container);
    // Данные карты перерисовываются только когда поменялись данные. Окна, выделение и мазок кистью
    // трогают одну накладку: так кисть не перерисовывает всю карту на каждый гекс.
    this._unsub = runtime.studio.subscribe(what => {
      if ( runtime.studio?.tool !== "select" ) this.renderer?.gaze?.stop();
      if ( what === "hover" ) return;
      if ( what === "data" ) this.refresh();
      else if ( what === "cursor" ) { if ( this.renderer && !this._frame ) this.renderer.drawCursor(runtime.studio); }
      else this.refreshOverlay();
    });
    this._listen();
    this.refresh(true);
    runtime.ui?.life?.refresh();
  }

  /** @override */
  async _tearDown(options) {
    this._unlisten();
    this._unsub?.();
    this._unsub = null;
    if ( this._frame ) cancelAnimationFrame(this._frame);
    if ( this._overlayFrame ) cancelAnimationFrame(this._overlayFrame);
    if ( this._moveFrame ) cancelAnimationFrame(this._moveFrame);
    this._frame = this._overlayFrame = this._moveFrame = null;
    if ( this.renderer ) {
      this.removeChild(this.renderer.container);
      this.renderer.destroy();
    }
    this.renderer = null;
    return super._tearDown(options);
  }

  /** Перерисовать всё в следующем кадре. Вызовы в одном кадре склеиваются. */
  refresh(base = false) {
    this._needBase ||= base;
    if ( this._frame ) return;
    if ( this._overlayFrame ) cancelAnimationFrame(this._overlayFrame);
    this._overlayFrame = null;
    this._frame = requestAnimationFrame(() => {
      this._frame = null;
      if ( !this.renderer || !runtime.studio ) return;
      try {
        const s = runtime.studio;
        if ( this._needBase ) this.renderer.drawBase(runtime.backend.world());
        this._needBase = false;
        this.renderer.drawData(s.states, s.layerTypes, s.layers, runtime.backend.world(), s.view(), runtime.backend.fields?.());
        this.renderer.drawOverlay(s);
      } catch(err) {
        console.error(`${MODULE_ID} | draw`, err);
      }
    });
  }

  /** Перерисовать накладку в следующем кадре (если полная перерисовка уже ждёт, она нарисует и накладку). */
  refreshOverlay() {
    if ( this._frame || this._overlayFrame ) return;
    this._overlayFrame = requestAnimationFrame(() => {
      this._overlayFrame = null;
      if ( !this.renderer || !runtime.studio ) return;
      try { this.renderer.drawOverlay(runtime.studio); }
      catch(err) { console.error(`${MODULE_ID} | overlay`, err); }
    });
  }

  /* ------------------------------------------------------------ */
  /*  Мышь                                                          */
  /* ------------------------------------------------------------ */

  /**
   * Мышь ловим DOM-событиями элемента <canvas> в фазе перехвата на window.
   * Колбэки слоя и события PIXI на canvas.stage в Foundry 14 (сборка 370) до нас не доходят,
   * а DOM-событие элемента холста приходит при любой раскладке слоёв и тем интерфейса.
   */
  _listen() {
    this._unlisten();
    const el = boardElement();
    if ( !el ) return console.warn(`${MODULE_ID} | нет элемента холста, мышь не подключена`);
    this._disposeGaze = attachGaze(this, el, runtime.studio, scenePoint);
    let down = null;
    let last = null;
    let hovered = null;
    const hover = entry => {
      const item=entry?.kind==="crest"?entry.item:null;
      if (hovered===item)return;
      hovered=item;
      runtime.ui?.life?.hoverCrest(item);
      if(item)el.title=item.st.name;
      else if(el.title===this._crestName)el.removeAttribute("title");
      this._crestName=item?.st.name;
    };
    const cancelSignal = () => {
      if (!down?.signal)return;
      const {x,y,node}=down.signal;
      if(!node.destroyed){node.position.set(x,y);node.alpha=down.alpha}
      down=null;
      hover(null);
    };
    const add = (target, type, fn) => {
      target.addEventListener(type, fn, true);
      this._listeners.push([target, type, fn]);
    };
    this._listeners = [];

    // Перехват на window срабатывает раньше всех обработчиков страницы, в том числе PIXI.
    add(window, "pointerdown", ev => {
      if ( ev.target !== el ) return;
      const s = runtime.studio;
      const owned = this._owns();
      dlog(ev.type, { button: ev.button, tool: s?.tool, owned, activeLayer: canvas.activeLayer?.options?.name, control: ui.controls?.control?.name });
      if ( !s ) return;
      if(s.reviewMap && ev.button===0 && owned){
        ev.stopPropagation();ev.preventDefault();
        s.reviewMap.click(scenePoint(ev,el));return;
      }
      // Группа Артария активна, а инструмент студии погас (окно закрыли, Foundry сбросил слой):
      // щелчок по карте снова включает инструмент, выбранный в колонке Foundry, вместо «мёртвого» холста.
      if ( !s.tool && owned && ev.button === 0 ) this._restoreTool();
      if ( !s.tool ) return;
      if ( !owned ) {
        if ( !inputDebug.warned && ev.button === 0 ) {
          inputDebug.warned = true;
          console.warn(`${MODULE_ID} | инструмент «${s.tool}» выбран, но активна не группа Артария (${ui.controls?.control?.name ?? "?"}). Щелчок отдан Foundry.`);
        }
        return;
      }
      flushMove();
      const p = scenePoint(ev, el);
      if ( ev.button === 2 ) { down = { right: true, x: ev.clientX, y: ev.clientY }; return; }
      if ( ev.button !== 0 ) return;
      const hit = s.tool === "select" && !ev.shiftKey && !ev.altKey && !ev.ctrlKey && !ev.metaKey && this.renderer.signals.hit(p);
      if(hit){
        last=null;
        down={signal:hit,alpha:hit.node.alpha,x:ev.clientX,y:ev.clientY,pointer:ev.pointerId};
        ev.stopPropagation();ev.preventDefault();return;
      }
      // Двойной щелчок (тот же инструмент, то же место): у линии заканчивает её,
      // в осмотре и у меток по метке открывает её карточку (0.9.9).
      const now = performance.now();
      const dbl = last?.tool === s.tool && (now - last.t) < 320
        && Math.hypot(ev.clientX - last.x, ev.clientY - last.y) < 8;
      last = dbl ? null : { t: now, tool: s.tool, x: ev.clientX, y: ev.clientY };
      down = { right: false, x: ev.clientX, y: ev.clientY };
      dlog("точка", p, "гекс", runtime.backend?.grid.cellAt(p));
      try {
        if ( dbl && s.tool === "line" ) s.finishLine();
        else if ( dbl && ["select", "mark"].includes(s.tool) && s.doubleClick(p) ) { ev.stopPropagation(); ev.preventDefault(); }
        else if ( s.pointerDown(p, mods(ev)) === "grab" ) {
          // Метку взяли мышью: Foundry не должен начинать свою протяжку (рамку выделения).
          ev.stopPropagation();
          ev.preventDefault();
        }
      } catch(err) {
        console.error(`${MODULE_ID} | щелчок`, err);
      }
    });

    // Движения мыши копятся и обрабатываются раз в кадр: мышь шлёт их чаще, чем экран успевает рисовать.
    let moveAt = null;
    const flushMove = () => {
      if ( this._moveFrame ) cancelAnimationFrame(this._moveFrame);
      this._moveFrame = null;
      const p = moveAt;
      moveAt = null;
      const s = runtime.studio;
      if ( !p || !s?.tool ) return;
      try { s.pointerMove(p); if (!down) this.renderer?.gaze?.move(p); }
      catch(err) { console.error(`${MODULE_ID} | мышь`, err); }
    };
    this._flushMove = flushMove;
    add(window, "pointermove", ev => {
      const s = runtime.studio;
      if(down?.signal){
        if(down.pointer!==ev.pointerId)return;
        if(Math.hypot(ev.clientX-down.x,ev.clientY-down.y)>5)down.moved=true;
        const {kind,item,node}=down.signal;
        if(down.moved&&kind==="crest"&&runtime.backend.isGM&&!node.destroyed){
          const point=scenePoint(ev,el);
          const valid=ev.target===el&&activityCell(s.states.get(item.id),s.grid.cellAt(point),s.grid);
          node.position.set(point.x,point.y);node.alpha=valid ? .92 : .4;
        }
        return;
      }
      // Гербы и значки ловят щелчок только в «Осмотре»: кистью, метками и линиями работают прямо поверх них.
      if(!down)hover(ev.target===el&&s?.tool==="select"&&this._owns()?this.renderer.signals.hit(scenePoint(ev,el)):null);
      if ( !s?.tool || !this._owns() ) return;
      if ( ev.target !== el && !down ) {
        // Курсор ушёл с холста на окно: подсветку гекса снять.
        if ( s.hover ) { moveAt = { x: -1e9, y: -1e9 }; flushMove(); }
        return;
      }
      moveAt = scenePoint(ev, el);
      if ( !this._moveFrame ) this._moveFrame = requestAnimationFrame(flushMove);
    });

    add(window, "pointerup", ev => {
      const s = runtime.studio;
      const d = down;
      if(d?.signal){
        if(d.pointer!==ev.pointerId)return;
        const {signal,moved}=d;
        cancelSignal();
        ev.stopPropagation();ev.preventDefault();
        if(!s?.tool||!this._owns()||ev.target!==el||!this.renderer.signals.entries.includes(signal))return;
        if(moved){
          if(signal.kind==="crest"&&runtime.backend.isGM){
            runtime.ui.life.dropCrest(signal.item,s.grid.cellAt(scenePoint(ev,el))).catch(e=>ui.notifications.warn(e.message));
          }
        } else runtime.ui.life.activateSignal(signal);
        return;
      }
      down = null;
      if ( !s?.tool || !d ) return;
      // Последнее движение до отпускания кнопки — ещё часть мазка.
      if ( !d.right && ev.target === el ) moveAt = scenePoint(ev, el);
      flushMove();
      if ( d.right ) {
        // Правая кнопка без протяжки; протяжкой Foundry двигает карту.
        if ( Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6 ) s.rightClick();
        return;
      }
      s.pointerUp();
    });

    add(window,"pointercancel",cancelSignal);
    add(window,"blur",cancelSignal);
    this._clearSignal=()=>{cancelSignal();hover(null)};
    add(window, "keydown", ev => {
      if(down?.signal&&ev.key==="Escape"){cancelSignal();ev.stopPropagation();return}
      if ( ev.target?.matches?.("input, textarea, select, [contenteditable]") ) return;
      // Открыто окно, которое ждёт ответа, или работают внутри страницы мира: клавиши карте не достаются.
      if ( ev.target?.closest?.("dialog[open]") || document.querySelector("dialog.art-life[open], dialog:modal") ) return;
      if ( !runtime.studio?.tool ) return;
      const s = runtime.studio;
      const ctrl = ev.ctrlKey || ev.metaKey;
      const own = () => { ev.preventDefault(); ev.stopPropagation(); };
      if ( !this._owns() ) return;
      // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y: отмена и возврат правок Артария (Foundry их не получает).
      if ( ctrl && ev.code === "KeyZ" ) { own(); (ev.shiftKey ? s.redo() : s.undo()); return; }
      if ( ctrl && ev.code === "KeyY" ) { own(); s.redo(); return; }
      // Delete: удалить выбранные метки.
      if ( (ev.key === "Delete" || ev.key === "Backspace") && s.markSel.size ) { own(); s.deleteMarks(); return; }
      // Shift+Пробел: перейти к гексу по координатам.
      if ( ev.shiftKey && ev.code === "Space" ) { own(); runtime.ui?.openGoto?.(); return; }
      // 1–6: Осмотр, Зоны, Метки, Линии, Заявки, Слои. Пока инструменты Артария активны,
      // эти клавиши наши, а не панели макросов Foundry.
      const digit = /^Digit([1-6])$/.exec(ev.code);
      if ( digit && !ctrl && !ev.altKey && !ev.shiftKey ) { own(); s.setMode(MODES[Number(digit[1]) - 1]); return; }
      if ( ev.key === "Enter" && runtime.studio.tool === "line" && !ev.target?.matches?.("button, a, summary") ) {
        ev.preventDefault();
        runtime.studio.finishLine();
      }
    });
    dlog("подключено к", el);
  }

  _unlisten() {
    this._disposeGaze?.();
    this._disposeGaze=null;
    this._clearSignal?.();
    this._clearSignal=null;
    for ( const [target, type, fn] of this._listeners ?? [] ) target.removeEventListener(type, fn, true);
    this._listeners = [];
  }

  /** Мышь наша, когда в колонке слева выбрана группа Артария (или наш слой активен). */
  _owns() {
    return !!(this.active || canvas.activeLayer === this || ui.controls?.control?.name === LAYER_NAME);
  }

  /* ------------------------------------------------------------ */
  /*  Включение                                                     */
  /* ------------------------------------------------------------ */

  /** @override */
  _activate() {
    super._activate?.();
    // Слой включили из колонки инструментов: показать инструмент.
    if ( runtime.studio && !runtime.studio.tool ) this._restoreTool();
  }

  /** Включить инструмент студии по кнопке, выбранной в колонке Foundry («Осмотр», если не наша). */
  _restoreTool() {
    const name = ui.controls?.tool?.name;
    runtime.studio?.setTool(CONTROL_TOOLS.some(([n]) => n === name) ? name : "select", { toggle: false, fromCanvas: true });
  }

  /** @override */
  _deactivate() {
    super._deactivate?.();
    runtime.studio?.layerDeactivated();
  }

  /** @override */
  _onDismissKey(event) {
    return runtime.studio?.dismiss() ?? false;
  }
}
