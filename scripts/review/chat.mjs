import { publicFeature as publicState, historyOf, credited, recordEvents } from "../data/chronicle.mjs";
import { MODULE_ID } from "../constants.mjs";
import { changedFields } from "./ops.mjs";
import { resolveStyleOf } from "../canvas/style.mjs";
import { describeOp } from "./describe.mjs";
import { isHidden } from "../data/access.mjs";
import { getAtlas, atlasStates, getTypes, getLayers, pageToState } from "../data/store.mjs";
import { localTypes, localLayers } from "../data/localize.mjs";

/**
 * Сообщения о карте в чате: новая заявка (мастеру, со звуком), принятая заявка
 * и отдельные изменения публичных объектов (при включённой настройке «Изменения карты в чате»).
 */

const L = k => game.i18n.localize(k);
const F = (k, d) => game.i18n.format(k, d);
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const MAX_LINES = 12;
const BATCH_MS = 4000;

const gmIds = () => game.users.filter(u => u.isGM).map(u => u.id);
const enabled = () => game.settings.get(MODULE_ID, "chatChanges");

function ctxFor(scene) {
  const atlas = getAtlas(scene);
  const types = localTypes(getTypes(atlas)), layers = localLayers(getLayers(atlas));
  return {
    types,
    t: (k, d) => (d ? F(k, d) : L(k)),
    typeName: id => types.find(x => x.id === id)?.name ?? id,
    layerName: id => layers.find(x => x.id === id)?.name ?? id
  };
}

/** Строки правок; скрытые метки не попадают в общее сообщение. */
function lines(ops, base, scene, { hideHidden = true } = {}) {
  const ctx = ctxFor(scene);
  const visible = ops.filter(op => !hideHidden || (!isHidden(op.state, ctx.types) && !isHidden(base.get(op.id), ctx.types)));
  const out = visible.slice(0, MAX_LINES).map(op => `<li>${esc(describeOp(op, base, ctx))}</li>`);
  if ( visible.length > MAX_LINES ) out.push(`<li>${esc(F("ART.Chat.more", { n: visible.length - MAX_LINES }))}</li>`);
  return { html: out.join(""), count: visible.length };
}

const card = (title, sub, list) => `<div class="artarius-chat"><h3>${esc(title)}</h3>${sub ? `<p>${esc(sub)}</p>` : ""}${list ? `<ul>${list}</ul>` : ""}</div>`;

/** Игрок отправил заявку: сообщение только мастерам, со звуком. */
export async function postClaimSubmitted(claim, scene) {
  if(!gmIds().length)return;
  const base = atlasStates(getAtlas(scene));
  const { html } = lines(claim.ops ?? [], base, scene, { hideHidden: false });
  const sub = F("ART.Chat.claimFrom", { name: game.user.name, title: claim.title, n: claim.ops.length });
  return ChatMessage.implementation.create({
    content: card(L("ART.Chat.claimNew"), sub, html),
    whisper: gmIds(),
    sound: CONFIG.sounds?.notification,
    speaker: { alias: "Artarius" },
    flags: { [MODULE_ID]: { claimNotice: { claimId: claim.id, userId: game.user.id } } }
  });
}

/** Public history only. Never copy a page, request, author, linked target, HTML or page flags into chat. */
const styleKeys = {
  color: "ART.Field.color", bgColor: "ART.Shape.bgColor", iconColor: "ART.Shape.iconColor",
  shape: "ART.LineStyle.shape", pattern: "ART.LineStyle.pattern", patternColor: "ART.Pattern.color",
  widthStart: "ART.LineStyle.widthStart", widthEnd: "ART.LineStyle.widthEnd", bend: "ART.LineStyle.bend",
  labelScale: "ART.Label.title", labelMode: "ART.Label.view"
};

function publicRows(before, after, types) {
  const fields = changedFields(before, after);
  const rows = [];
  const add = (label, a, b) => {
    if (a !== b) rows.push([L(label), String(a ?? "—"), String(b ?? "—")]);
  };
  if (fields.includes("name")) add("ART.Diff.name", before?.name, after.name);
  if (fields.includes("type")) {
    const type = st => types.find(t => t.id === st?.system.typeId && !t.visibility)?.name;
    add("ART.Diff.type", type(before), type(after));
  }
  if (fields.includes("geometry")) {
    const place = st => {
      if (!st) return;
      const g = st.system.geometry ?? {};
      if (st.system.kind === "area") return F("ART.Diff.cells", { n: g.cells?.length ?? 0 });
      if (st.system.kind === "line") return F("ART.Diff.points", { n: g.points?.length ?? 0 });
      return g.cell?.join(":") ?? [g.x, g.y].map(Math.round).join(", ");
    };
    add("ART.Diff.geometry", place(before), place(after));
  }
  if (before && (fields.includes("style") || fields.includes("type"))) {
    const a = resolveStyleOf(before, types), b = resolveStyleOf(after, types);
    for (const [k, label] of Object.entries(styleKeys)) {
      const value = v => {
        if (typeof v === "number") return v;
        if (typeof v !== "string") return;
        if (/^#[0-9a-f]{3,8}$/i.test(v)) return v;
        if (!/^[a-z]{1,14}$/i.test(v)) return;
        const prefix = k === "labelMode" ? "Label" : k === "shape" && after.system.kind === "object" ? "Shape"
          : k === "pattern" && after.system.kind === "area" ? "Pattern" : "LineStyle";
        return L(`ART.${prefix}.${v}`);
      };
      add(label, value(a[k]), value(b[k]));
    }
  }
  if (before) for (const key of ["statuses", "aspects", "text", "geometry", "style", "layer", "demiurge"]) {
    if (!fields.includes(key) || rows.some(r => r[0] === L("ART.Diff." + key))) continue;
    if (key === "style" && rows.some(r => Object.values(styleKeys).some(l => L(l) === r[0]))) continue;
    if (key === "statuses" || key === "aspects") {
      const old = before.system[key] ?? [], current = after.system[key] ?? [];
      if (old.length !== current.length) {
        add("ART.Diff." + key, old.length, current.length);
        continue;
      }
      const levels = list => list.flatMap(x => [x, ...(x.statuses ?? [])])
        .filter(x => Number.isInteger(x.value))
        .map(x => Number.isInteger(x.max) ? x.value + "/" + x.max : String(x.value)).join(", ");
      if (levels(old) !== levels(current)) {
        add("ART.Diff." + key, levels(old) || "—", levels(current) || "—");
        continue;
      }
    }
    rows.push([L("ART.Diff." + key), "—", L("ART.Obj.changed")]);
  }
  return rows;
}

async function publish(scene, changes, entries=[]) {
  if (!scene || !game.user.isGM) return;
  const log=[];
  const atlas = getAtlas(scene), types = localTypes(getTypes(atlas));
  for (const { id, before, chat = true } of changes) {
    const page = atlas?.pages.get(id);
    const after = page ? pageToState(page) : null;
    const source=entries.find(e=>e.claim.sceneId===scene.id && (e.claim.objectId===id||e.claim.ops?.some(o=>o.id===id)));
    const event=historyOf(before,after,types,source?.claim.cell);
    if(event && entries.length) log.push({...event,by:source?.user.id??game.user.id,actor:event.impact?credited(entries,scene.id,id):null});
    if(!after)continue;
    if (!publicState(after, types) || (before && !publicState(before, types))) continue;
    if(!chat || !enabled())continue;
    const rows = publicRows(before, after, types);
    if (!rows.length) continue;
    const title = L(before ? "ART.Obj.updated" : "ART.Obj.created");
    // All dynamic text is inserted only with textContent, never parsed as Foundry enrichers.
    await ChatMessage.implementation.create({
      content: `<div class="artarius-chat" data-art-change>${esc(title)}</div>`,
      speaker: { alias: "Artarius" },
      flags: { [MODULE_ID]: { mapChange: { id, sceneId: scene.id, rows, title, name: after.name } } }
    }).catch(err=>console.warn("Artarius | chat",err));
  }
  await recordEvents(atlas,log);
}

export function bindChange(message, html, studio) {
  const change = message.getFlag(MODULE_ID, "mapChange");
  if (!change || !Array.isArray(change.rows)) return;
  const box = html.querySelector("[data-art-change]");
  if (!box) return;
  const { id, sceneId, name, title, rows } = change;
  const available = () => {
    const scene = game.scenes.get(sceneId);
    if (!scene || scene.visible === false && !game.user.isGM) return false;
    const atlas = getAtlas(scene), page = atlas?.pages.get(id);
    return page && publicState(pageToState(page), getTypes(atlas));
  };
  if (!available()) { box.textContent = L("ART.Obj.gone"); return; }
  box.textContent = title;
  const button = document.createElement("button"), details = document.createElement("div");
  button.type = "button";
  button.className = "art-change-name";
  button.textContent = name;
  button.setAttribute("aria-expanded", "false");
  details.hidden = true;
  box.append(button, details);
  button.onclick = () => {
    if (!available()) { box.textContent = L("ART.Obj.gone"); return; }
    details.hidden = !details.hidden;
    button.setAttribute("aria-expanded", String(!details.hidden));
    if (details.hidden) return;
    if (!details.childElementCount) for (const [field, a, b] of rows) {
      const line = document.createElement("div");
      line.className = "art-change-row";
      for (const [node, text] of [["b", field], ["span", a + " →"], ["span", b]]) {
        const part = document.createElement(node);
        part.textContent = text;
        line.appendChild(part);
      }
      details.appendChild(line);
    }
    if (canvas?.scene?.id === sceneId && studio?.states.has(id)) studio.focusFeature(id);
    else ui.notifications.warn(L("ART.Obj.gone"));
  };
}

/** Only the merged, actually applied plan, never the unfiltered submissions. */
export async function postClaimsApplied(entries, bases, applied = new Map()) {
  for (const [sceneId, states] of applied) {
    await publish(game.scenes.get(sceneId), states.map(({ id }) => ({ id, before: bases.get(sceneId)?.get(id) })),entries);
  }
}

const pending = new Map();
let batchTimer;
// One journal write per synchronous batch, even when a brush touches many zones.
// Queue the write immediately so closing a round cannot overtake the batch.
const directEvents=new Map();
function logDirect(atlas,before,page){
  let group=directEvents.get(atlas);
  if(!group){
    group={events:[],types:localTypes(getTypes(atlas))};directEvents.set(atlas,group);
    queueMicrotask(()=>directEvents.delete(atlas));
  }
  const event=historyOf(before,page?pageToState(page):null,group.types);
  if(!event)return;
  group.events.push(event);
  if(group.events.length===1)recordEvents(atlas,group.events,{fold:true}).catch(console.warn);
}
export function onDirectCommit(op, { scene, direct, before, source } = {}) {
  if (!direct || !game.user.isGM || !scene || source === "template") return;
  const atlas=getAtlas(scene);
  const page=atlas?.pages.get(op.id);
  if(atlas)logDirect(atlas,before,page);
  const key = scene.id + "/" + op.id;
  const prev = pending.get(key);

  pending.delete(key);
  if (op.action === "delete" ||
      isHidden(op.state) || (before && isHidden(before))) return;
  const item = { id: op.id, scene, chat:enabled(), before: prev ? prev.before : before };
  clearTimeout(batchTimer);
  batchTimer=setTimeout(()=>flushDirect().catch(console.error),BATCH_MS);
  pending.set(key, item);
}

export async function flushDirect() {
  const batch = [...pending.values()];
  pending.clear();
  clearTimeout(batchTimer);
  const groups = new Map();
  for (const item of batch) {
    if (!groups.has(item.scene)) groups.set(item.scene, []);
    groups.get(item.scene).push(item);
  }
  for (const [scene, items] of groups) await publish(scene, items);
}
