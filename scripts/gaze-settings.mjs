import { MODULE_ID } from "./constants.mjs";

const clients = new Set();
const media = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
function update() {
  for (const refresh of clients) refresh();
}
export function watchGaze(refresh) {
  clients.add(refresh);
  return () => clients.delete(refresh);
}
export function gazeSettings() {
  const mode = game.settings.get(MODULE_ID, "gazeMode");
  return {
    level: mode === "off" ? 0 : mode === "soft" ? 1 : 2,
    motion: !media?.matches && game.settings.get(MODULE_ID, "gazeReduce") !== true
  };
}
export function registerGaze(register) {
  const shared = {scope:"client", config:true, onChange:update};
  register("gazeMode", {...shared, name:"Взор демиурга", type:String, default:"full",
    choices:{off:"Выкл", soft:"Сдержанно", full:"Выразительно"}});
  register("gazeReduce", {...shared, name:"Взор демиурга · меньше движения", type:Boolean, default:false,
    hint:"Оставить подсветку без сборки рамки, волны и инерции камеры."});
  media?.addEventListener?.("change", update);
}
