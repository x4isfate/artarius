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
    motion: game.settings.get(MODULE_ID, "gazeReduce") !== true &&
      (!media?.matches || game.settings.get(MODULE_ID, "gazeMotionSource")==="manual")
  };
}
export function registerGaze(register) {
  const shared = {scope:"client", config:true, onChange:update};
  register("gazeMode", {...shared, name:"Взор демиурга", type:String, default:"full",
    choices:{off:"Выкл", soft:"Сдержанно", full:"Выразительно"}});
  register("gazeReduce", {...shared, name:"Взор демиурга · меньше движения", type:Boolean, default:false,
    hint:"Оставить подсветку без сборки рамки, волны и инерции камеры."});
  register("gazeMotionSource", {...shared, name:"Взор демиурга · анимация", type:String, default:"system",
    choices:{system:"Учитывать настройки системы",manual:"Использовать настройки Артария"},
    hint:"Если браузер ограничивает движение, второй вариант разрешит анимацию в Артарии. «Меньше движения» и «Выкл» всегда имеют приоритет."});
  media?.addEventListener?.("change", update);
}
