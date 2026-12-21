import { entriesOf } from "../data/aspects.mjs";

// Keep this gesture private. Foundry must never interpret it as dropping an
// Item document (which can import it or move it between folders).
export function bindItemReturn(ui) {
  const { studio } = ui;
  const life = new AbortController();
  const opts = { capture: true, signal: life.signal };
  const selector = "#items, #items-popout, .items-sidebar, .item-directory, #sidebar-tabs [data-tab='items'], #sidebar-tabs [data-action='items'], #artarius-aspects, .art-aspectwin, .art-item-return";
  let drag, hint, active;
  const reset = () => {
    active?.classList.remove("art-return-over");
    hint?.remove();
    active = drag = hint = null;
  };
  document.addEventListener("dragstart", ev => {
    reset();
    const el = ev.target.closest?.("[data-return-feature]");
    if (!el || el.closest(".art-article-text, .art-page-editor") || !ev.dataTransfer || ev.target.closest("button,input,textarea,select")) return;
    if (![ui.hud, ui.readPage, ...Object.values(ui.parts)].some(node => node?.contains(el))) return;
    const { returnFeature: feature, entry: item } = el.dataset;
    const st = studio.states.get(feature);
    if (!st || !studio.aspectById(item) || !entriesOf(st).some(x => x.itemId === item)) return;
    ev.stopPropagation();
    drag = { feature, item };
    ev.dataTransfer.setData("application/x-artarius-detach", item);
    ev.dataTransfer.effectAllowed = "move";
    hint = document.createElement("div");
    hint.className = "art-item-return";
    hint.textContent = ui.t("ART.Obj.return");
    document.body.append(hint);
  }, opts);
  for (const name of ["dragover", "drop"]) document.addEventListener(name, ev => {
    if (!drag) return;
    ev.stopPropagation();
    ev.preventDefault();
    const target = ev.target.closest?.(selector);
    if (name === "dragover") {
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = target ? "move" : "none";
      if (active !== target) active?.classList.remove("art-return-over");
      active = target;
      active?.classList.add("art-return-over");
      return;
    }
    const { feature, item } = drag;
    reset();
    if (target && ev.dataTransfer?.getData("application/x-artarius-detach") === item)
      studio.detachAspect(feature, item).catch(err => ui.backend.notify("error", err.message));
  }, opts);
  document.addEventListener("dragend", reset, opts);
  window.addEventListener("blur", reset, opts);
  return () => { life.abort(); reset(); };
}
