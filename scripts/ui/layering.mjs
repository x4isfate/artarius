import { mountFrame } from "./gaze-frame.mjs";
/**
 * Свои окна поверх окон Foundry, но под его уведомлениями и подсказками.
 * Foundry раздаёт окнам z-index по счётчику ApplicationV2._maxZ: берём следующий номер там же.
 */
export function raise(el) {
  const App = globalThis.foundry?.applications?.api?.ApplicationV2;
  const own = parseInt(el.style.zIndex) || 0;
  if ( Number.isFinite(App?._maxZ) ) {
    if ( own !== App._maxZ ) el.style.zIndex = String(++App._maxZ);
    return;
  }
  const others = [...document.querySelectorAll(".application, dialog.art-life, dialog.art-read-page")]
    .filter(x => x !== el).map(x => parseInt(getComputedStyle(x).zIndex) || 0);
  const top = Math.max(100, ...others);
  if ( own <= top ) el.style.zIndex = String(top + 1);
}

const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]";

/**
 * Показать dialog как окно, которое ждёт ответа: карта под ним закрыта затемнением, Tab не уходит наружу, Esc закрывает.
 * showModal() не годится: он кладёт окно поверх всего, и сообщения Foundry об ошибках оказываются под ним.
 */
export function showBlocking(dialog) {
  const back = document.activeElement;
  const shade = document.createElement("div");
  shade.className = "art-life-shade";
  // Щелчок мимо окна не уводит фокус: иначе клавиши достались бы Foundry.
  shade.addEventListener("pointerdown", ev => { ev.preventDefault(); ev.stopPropagation(); });
  dialog.before(shade);
  dialog.setAttribute("aria-modal", "true");
  dialog.addEventListener("keydown", ev => {
    ev.stopPropagation();
    if ( ev.key === "Escape" && !ev.defaultPrevented ) { ev.preventDefault(); dialog.close(); }
    if ( ev.key !== "Tab" ) return;
    const list = [...dialog.querySelectorAll(FOCUSABLE)].filter(x => x.offsetParent !== null);
    const edge = ev.shiftKey ? list[0] : list.at(-1);
    if ( document.activeElement !== edge && dialog.contains(document.activeElement) ) return;
    ev.preventDefault();
    (ev.shiftKey ? list.at(-1) : list[0])?.focus();
  });
  dialog.addEventListener("close", () => {
    shade.remove();
    if ( back?.isConnected ) back.focus?.({ preventScroll: true });
  }, { once: true });
  raise(dialog);
  shade.style.zIndex = dialog.style.zIndex;
  dialog.show();mountFrame(dialog);
}
