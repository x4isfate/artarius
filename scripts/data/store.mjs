import { LIBRARY_FOLDERS, LIBRARY_TYPES, libraryPlan } from "./library.mjs";
import { ZONE_LAYERS, ZONE_TYPES } from "./zone-library.mjs";
import { personal as privateValue, writePersonal } from "../review/mailbox.mjs";
import { MODULE_ID, FEATURE_TYPE, STARTER_TYPES, STARTER_LAYERS, CLAIM_STATUS } from "../constants.mjs";

const OPEN_STATUSES = [CLAIM_STATUS.pending, CLAIM_STATUS.check, CLAIM_STATUS.rolled];
import { addToDraft, draftOps, applyOps, buildApplyPlan, settleOps } from "../review/ops.mjs";
import { isHidden, pageOwnership } from "./access.mjs";
import { mergeTypes } from "./world.mjs";
import { resolveStyleOf } from "../canvas/style.mjs";

/** Версия формата атласа. 3 — гекс-мир: слои с exclusive, типы зон знают свой слой. */
export const ATLAS_VERSION = 4;

/**
 * Где лежат данные карты.
 * - Атлас: журнал на сцену. Страницы журнала — элементы карты, флаги — типы и слои.
 * - Черновики, заявки и личные типы — отдельный журнал с доступом автора и мастера.
 * Мастер применяет подтверждённые операции к атласу.
 */

/* ---------------------------------------------------------------- */
/*  Атлас                                                            */
/* ---------------------------------------------------------------- */

/** Сцена, для которой заведён атлас, если она ещё есть в мире. */
const ownerScene = atlas => game.scenes.get(atlas?.getFlag(MODULE_ID, "sceneId")) ?? null;

/**
 * Атлас сцены или null. Копия сцены хранит во флаге id чужого атласа: пока жив оригинал,
 * такой атлас ей не принадлежит. Если оригинал удалён, атлас переходит к копии.
 */
export function getAtlas(scene = canvas?.scene) {
  if ( !scene ) return null;
  const id = scene.getFlag(MODULE_ID, "atlas");
  const byId = id ? game.journal.get(id) : null;
  if ( byId && [null, scene].includes(ownerScene(byId)) ) return byId;
  return game.journal.find(j => j.getFlag(MODULE_ID, "sceneId") === scene.id) ?? null;
}

/** Атласы, которые создаются прямо сейчас: два вызова подряд не заводят два журнала. */
const creating = new Map();

/** Атлас сцены; если его нет, мастер его создаёт. */
export async function ensureAtlas(scene = canvas?.scene) {
  if ( !scene ) return null;
  const existing = getAtlas(scene);
  if ( existing ) {
    // Атлас удалённой сцены теперь принадлежит этой.
    if ( game.user.isGM && existing.getFlag(MODULE_ID, "sceneId") !== scene.id ) await existing.setFlag(MODULE_ID, "sceneId", scene.id);
    return existing;
  }
  if ( !game.user.isGM ) return null;
  if ( !creating.has(scene.id) ) creating.set(scene.id, createAtlas(scene).finally(() => creating.delete(scene.id)));
  return creating.get(scene.id);
}

async function createAtlas(scene) {
  const name = game.i18n.format("VMAP.Atlas.name", { scene: scene.name });
  const source = game.journal.get(scene.getFlag(MODULE_ID, "atlas"));
  const atlas = source ? await copyAtlas(source, scene, name) : await JournalEntry.implementation.create({
    name,
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
    flags: { [MODULE_ID]: { sceneId: scene.id, types: STARTER_TYPES, folders: LIBRARY_FOLDERS, layers: STARTER_LAYERS, version: ATLAS_VERSION } }
  });
  await scene.setFlag(MODULE_ID, "atlas", atlas.id);
  return atlas;
}

/** Копия атласа для копии сцены: те же элементы и статьи, но свой журнал и новый счёт раундов. */
async function copyAtlas(source, scene, name) {
  const copy = async (journal, flags, relink = html => html) => {
    const { _id, ...data } = journal.toObject();
    for ( const page of data.pages ?? [] ) if ( page.text?.content ) page.text.content = relink(page.text.content);
    return JournalEntry.implementation.create({
      ...data, ...(flags.sceneId ? { name } : { name: `${game.i18n.localize("ART.Article.book")} · ${name}` }),
      flags: { ...data.flags, [MODULE_ID]: { ...data.flags?.[MODULE_ID], ...flags } }
    }, { keepEmbeddedIds: true });
  };
  const atlas = await copy(source, { sceneId: scene.id, round: 1, events: [] });
  const relink = html => html.replaceAll(`JournalEntry.${source.id}.`, `JournalEntry.${atlas.id}.`);
  const texts = atlas.pages.filter(p => (p.text?.content ?? "") !== relink(p.text?.content ?? ""))
    .map(p => ({ _id: p.id, "text.content": relink(p.text.content) }));
  if ( texts.length ) await atlas.updateEmbeddedDocuments("JournalEntryPage", texts);
  const articles = game.journal.find(j => j.getFlag(MODULE_ID, "articlesFor") === source.id);
  if ( articles ) await copy(articles, { articlesFor: atlas.id }, relink);
  return atlas;
}

/**
 * Атлас старой версии: добавить недостающие слои и типы гекс-мира, свои не трогать.
 * Вызывает мастер. Возвращает true, если атлас поменялся.
 */
export async function upgradeAtlas(atlas) {
  if ( !atlas || !game.user.isGM ) return false;
  if ( (atlas.getFlag(MODULE_ID, "version") ?? 0) >= ATLAS_VERSION ) return false;
  const { types, layers } = upgradedTypesAndLayers(atlas.getFlag(MODULE_ID, "types") ?? [], atlas.getFlag(MODULE_ID, "layers") ?? []);
  await atlas.update({
    [`flags.${MODULE_ID}.types`]: types,
    [`flags.${MODULE_ID}.layers`]: layers,
    [`flags.${MODULE_ID}.version`]: ATLAS_VERSION
  });
  return true;
}

/** Чистая часть обновления: старые записи плюс недостающие из стартового набора. */
export function upgradedTypesAndLayers(oldTypes, oldLayers) {
  const layers = oldLayers.map(l => ({ exclusive: l.id !== "overlay" && l.exclusive !== false, ...l }));
  for ( const l of STARTER_LAYERS ) {
    if ( ZONE_LAYERS.some(x => x.id === l.id) || layers.some(x => x.id === l.id) ) continue;
    // Новый свободный слой встаёт под «Прочее», чтобы свои пометки мастера оставались сверху.
    const over = layers.findIndex(x => x.id === "overlay");
    if ( over >= 0 && l.id !== "overlay" ) layers.splice(over, 0, { ...l });
    else layers.push({ ...l });
  }
  const types = [...oldTypes];
  for ( const t of STARTER_TYPES ) {
    if ( LIBRARY_TYPES.includes(t) || ZONE_TYPES.includes(t) || types.some(x => x.id === t.id) ) continue;
    types.push(foundry.utils.deepClone(t));
  }
  return { types, layers: layers.map((l, i) => ({ ...l, sort: i })) };
}

/** Страница журнала → состояние элемента для черновиков и рендера. */
export function pageToState(page) {
  return {
    id: page.id,
    name: page.name,
    text: page.text?.content ?? "",
    system: foundry.utils.deepClone(page._source.system)
  };
}

/** Все элементы атласа: Map id → состояние. */
export function atlasStates(atlas) {
  const out = new Map();
  if ( !atlas ) return out;
  for ( const page of atlas.pages ) {
    if ( page.type === FEATURE_TYPE ) out.set(page.id, pageToState(page));
  }
  return out;
}

/** Типы атласа без личных типов игроков. */
export const getAtlasTypes = atlas => foundry.utils.deepClone(atlas?.getFlag(MODULE_ID, "types") ?? STARTER_TYPES);

/** Личные типы пользователей: их игроки создают сами, пока мастер не перенёс их в атлас. */
export function personalTypes() {
  return (game.users?.contents ?? []).map(u => ({ userId: u.id, types: privateValue(u, "types") ?? [] }))
    .filter(p => p.types.length);
}

/** Все типы: атлас и личные типы игроков. */
export const getTypes = atlas => mergeTypes(getAtlasTypes(atlas), foundry.utils.deepClone(personalTypes()));
export const getLayers = atlas => foundry.utils.deepClone(atlas?.getFlag(MODULE_ID, "layers") ?? STARTER_LAYERS)
  .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));

/** Папки типов и слоёв атласа (0.9.9): [{ id, kind, name, color }]. */
export const getFolders = atlas => foundry.utils.deepClone(atlas?.getFlag(MODULE_ID, "folders") ?? []);
export async function setFolders(atlas, folders) {
  return atlas.update({ [`flags.${MODULE_ID}.folders`]: folders });
}

export async function setTypes(atlas, types) {
  return atlas.update({ [`flags.${MODULE_ID}.types`]: types });
}
export async function setLayers(atlas, layers) {
  return atlas.update({ [`flags.${MODULE_ID}.layers`]: layers.map((l, i) => ({ ...l, sort: i })) });
}

/**
 * Добавить или поменять тип. Мастер пишет в атлас, игрок — в свои личные типы.
 * Игрок может менять только свои личные типы.
 */
export async function saveType(type, scene = canvas?.scene) {
  const { personal, ...clean } = type;
  // Личный тип игрока мастер правит там же, где он лежит: в журнале его автора.
  const owner = game.user.isGM ? game.users.get(personal) : game.user;
  if ( owner && !owner.isGM ) {
    const mine = foundry.utils.deepClone(privateValue(owner, "types") ?? []);
    const n = mine.findIndex(t => t.id === clean.id);
    if ( n >= 0 ) mine[n] = clean; else mine.push(clean);
    return writePersonal(owner, { [`flags.${MODULE_ID}.types`]: mine });
  }
  const atlas = getAtlas(scene) ?? await ensureAtlas(scene);
  const types = getAtlasTypes(atlas);
  const n = types.findIndex(t => t.id === clean.id);
  if ( n >= 0 ) types[n] = clean; else types.push(clean);
  return setTypes(atlas, types);
}

/** Записать сразу несколько типов (1.2). Мастер — одним обновлением атласа, игрок — свои личные. */
export async function saveTypes(list, scene = canvas?.scene) {
  if ( !list.length ) return;
  if ( !game.user.isGM ) {
    for ( const t of list ) await saveType(t, scene);
    return;
  }
  for ( const t of list ) if ( t.personal ) await saveType(t, scene);
  list = list.filter(t => !t.personal);
  if ( !list.length ) return;
  const atlas = getAtlas(scene) ?? await ensureAtlas(scene);
  const types = getAtlasTypes(atlas);
  for ( const t of list ) {
    const { personal, ...clean } = t;
    const n = types.findIndex(x => x.id === clean.id);
    if ( n >= 0 ) types[n] = clean; else types.push(clean);
  }
  return setTypes(atlas, types);
}

/** Удалить тип. Мастер — из атласа и из личных типов игроков (иначе тип тут же вернулся бы оттуда), игрок — свой личный. */
export async function deleteType(id, scene = canvas?.scene) {
  const holders = game.user.isGM ? personalTypes().filter(p => p.types.some(t => t.id === id)).map(p => game.users.get(p.userId)).filter(u => u && !u.isGM) : [game.user];
  for ( const user of holders ) {
    const left = (privateValue(user, "types") ?? []).filter(t => t.id !== id);
    await writePersonal(user, { [`flags.${MODULE_ID}.types`]: left });
  }
  if ( !game.user.isGM ) return;
  const atlas = getAtlas(scene);
  const types = getAtlasTypes(atlas);
  if ( atlas && types.some(t => t.id === id) ) await setTypes(atlas, types.filter(t => t.id !== id));
}

/** Итоговый вид элемента (см. canvas/style.mjs). */
export const resolveStyle = resolveStyleOf;

/* ---------------------------------------------------------------- */
/*  Черновик и заявки                                                */
/* ---------------------------------------------------------------- */

/** Черновик пользователя по сцене как объект id → Op. */
export function getDraft(user = game.user, sceneId = canvas?.scene?.id) {
  const list = privateValue(user, `drafts.${sceneId}`) ?? [];
  return Object.fromEntries(list.map(op => [op.id, op]));
}

/** Что лежит в атласе сцены сейчас, поверх — уже поданные заявки claims: с этим сверяются черновик и заявка. */
export function draftBase(sceneId, claims = []) {
  const atlas = getAtlas(game.scenes.get(sceneId));
  const sent = new Map(claims.filter(c => c.sceneId === sceneId && OPEN_STATUSES.includes(c.status)).flatMap(c => c.ops ?? []).map(op => [op.id, op.state]));
  return id => {
    if ( sent.has(id) ) return sent.get(id);
    const page = atlas?.pages.get(id);
    return page?.type === FEATURE_TYPE ? pageToState(page) : undefined;
  };
}

export async function setDraft(draft, user = game.user, sceneId = canvas?.scene?.id) {
  const claims = getClaims(user);
  const touched = new Set();
  for (const op of draftOps(draft)) {
    const claim = claims.find(c => c.sceneId === sceneId && OPEN_STATUSES.includes(c.status) &&
      !c.objectId && c.ops.some(o => o.id === op.id));
    if (!claim) continue;
    if(claim.offer) throw Error("Сначала ответьте на предложение мастера в заявке.");
    const merged = addToDraft(Object.fromEntries(claim.ops.map(o => [o.id,o])), op);
    claim.ops = settleOps(draftOps(merged), draftBase(sceneId));
    touched.add(op.id);
    revise(claim);
    if(!claim.ops.length && claim.history?.length){
      claim.status=claim.history.some(h=>h.action==="accept")?"applied":"rejected";
      claim.decidedAt=Date.now();
    }
  }
  return writePersonal(user, {
    [`flags.${MODULE_ID}.drafts.${sceneId}`]: settleOps(draftOps(draft).filter(op=>!touched.has(op.id)), draftBase(sceneId, claims)),
    ...(touched.size ? {[`flags.${MODULE_ID}.claims`]:claims.filter(c=>c.objectId || c.ops?.length || c.article || !OPEN_STATUSES.includes(c.status))} : {})
  });
}

export function revise(claim) {
  if(claim.offer)throw Error("Сначала ответьте на предложение мастера.");
  if(claim.history?.length) {
    claim.revision=(claim.revision??0)+1;
    claim.editedAt=Date.now();
    return;
  }
  Object.assign(claim,{revision:(claim.revision ?? 0)+1, editedAt:Date.now(), status:CLAIM_STATUS.pending});
  for (const k of ["messageId","difficulty","checkNote","outcome","successes","partial","rollId"]) delete claim[k];
}

/** Заявки пользователя. */
export const getClaims = (user = game.user) => privateValue(user, "claims") ?? [];

export async function setClaims(claims, user = game.user) {
  return writePersonal(user, { [`flags.${MODULE_ID}.claims`]: claims });
}

/** Правки открытых заявок пользователя по сцене, в порядке подачи. */
export function pendingClaimOps(user = game.user, sceneId = canvas?.scene?.id) {
  return getClaims(user)
    .filter(c => c.sceneId === sceneId && OPEN_STATUSES.includes(c.status))
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
    .flatMap(c => c.ops ?? []);
}

/**
 * Состояние карты так, как его видит этот пользователь: атлас, поверх его открытые
 * заявки и черновик. Мастер видит только атлас, заявки он смотрит в очереди.
 */
export function effectiveStates(scene = canvas?.scene) {
  const base = atlasStates(getAtlas(scene));
  if ( game.user.isGM ) return base;
  const withClaims = applyOps(base, pendingClaimOps(game.user, scene?.id));
  return applyOps(withClaims, draftOps(getDraft(game.user, scene?.id)));
}

/** Текущая версия элемента в атласе (или undefined, если его там нет). */
export function revOf(atlas, id) {
  const page = atlas?.pages.get(id);
  return page ? (page._source.system?.rev ?? 0) : undefined;
}

/**
 * Записать правку. Мастер пишет прямо в атлас, игрок — в свой черновик.
 * op: { action, id, state?, name? }; baseRev ставится здесь.
 * Хук artarius.preCommit может отменить правку (вернуть false), artarius.commit сообщает о ней.
 */
export async function commit(op, scene = canvas?.scene) {
  const atlas = getAtlas(scene) ?? await ensureAtlas(scene);
  if ( !atlas ) {
    ui.notifications.warn(game.i18n.localize("VMAP.Notify.noAtlas"));
    return;
  }
  if ( Hooks.call("artarius.preCommit", op, { scene, direct: game.user.isGM }) === false ) return;
  let result;
  const before = game.user.isGM ? atlasStates(atlas).get(op.id) : undefined;
  if ( game.user.isGM ) {
    const plan = buildApplyPlan([{ ...op, baseRev: revOf(atlas, op.id) }], id => revOf(atlas, id), { force: true });
    result = await applyPlan(atlas, plan);
  } else {
    const draft = getDraft(game.user, scene.id);
    const prev = draft[op.id];
    const baseRev = prev?.baseRev ?? revOf(atlas, op.id) ?? null;
    result = await setDraft(addToDraft(draft, { ...op, baseRev }), game.user, scene.id);
  }
  if (!result?.skipped?.length) Hooks.callAll("artarius.commit", op, { scene, direct: game.user.isGM, before });
  return result;
}

/**
 * Записать несколько правок разом (например, зона забрала гексы у соседей).
 * Мастер применяет их одним планом, игрок кладёт в черновик одним обновлением.
 */
export async function commitOps(ops, scene = canvas?.scene, { source = "object", planned = false } = {}) {
  ops = ops.filter(Boolean);
  if ( !ops.length ) return;
  const atlas = getAtlas(scene) ?? await ensureAtlas(scene);
  if ( !atlas ) {
    ui.notifications.warn(game.i18n.localize("VMAP.Notify.noAtlas"));
    return false;
  }
  const allowed = ops.filter(op => Hooks.call("artarius.preCommit", op, { scene, direct: game.user.isGM }) !== false);
  if ( !allowed.length || (planned && allowed.length !== ops.length) ) return false;
  let result;
  // Прежнее состояние нужно хуку только для затронутых элементов: весь атлас не копируем.
  const base = new Map();
  if ( game.user.isGM ) for ( const op of allowed ) {
    const page = atlas.pages.get(op.id);
    if ( page?.type === FEATURE_TYPE ) base.set(op.id, pageToState(page));
  }
  if ( game.user.isGM ) {
    const plan = buildApplyPlan(planned ? allowed : allowed.map(op => ({ ...op, baseRev: revOf(atlas, op.id) })), id => revOf(atlas, id), { force: !planned });
    if(planned && plan.skipped.length) return false;
    result = await applyPlan(atlas, plan, {review:planned});
  } else {
    let draft = getDraft(game.user, scene.id);
    for ( const op of allowed ) {
      const baseRev = draft[op.id]?.baseRev ?? revOf(atlas, op.id) ?? null;
      draft = addToDraft(draft, { ...op, baseRev });
    }
    result = await setDraft(draft, game.user, scene.id);
  }
  const skipped = new Set((result?.skipped ?? []).map(x => x.op.id));
  for (const op of allowed) if (!skipped.has(op.id)) Hooks.callAll("artarius.commit", op, { scene, direct: game.user.isGM, before: base.get(op.id), source });
  return result;
}

// An approval may require several embedded document calls. Do not let a
// concurrent direct edit on this client enter between those calls.
const inflight=new WeakMap();
export async function applyPlan(atlas,plan,{review=false}={}) {
  const active=inflight.get(atlas)??new Map();
  const ids=[...plan.create,...plan.update].map(s=>s.id).concat(plan.delete);
  if(ids.some(id=>active.has(id)&&(review||active.get(id).review)))
    throw Error("Объект сейчас сохраняется. Дождитесь окончания записи и обновите заявку.");
  for(const id of ids)active.set(id,{review,count:(active.get(id)?.count??0)+1});
  inflight.set(atlas,active);
  try{return await writePlan(atlas,plan)}
  finally{
    for(const id of ids)if(--active.get(id).count===0)active.delete(id);
    if(!active.size)inflight.delete(atlas);
  }
}

/** Применить план к атласу: создания, правки и удаления пакетными вызовами. */
async function writePlan(atlas, plan) {
  const toPage = s => ({
    _id: s.id,
    name: s.name || game.i18n.localize("VMAP.Feature.unnamed"),
    type: FEATURE_TYPE,
    text: { content: s.text ?? "", format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML },
    system: s.system
  });
  const guard = guardFor(atlas);
  if ( plan.create.length ) await atlas.createEmbeddedDocuments("JournalEntryPage", plan.create.map(s => ({ ...toPage(s), ...guard(s) })), { keepId: true });
  if ( plan.update.length ) {
    // Права раньше текста: у спрятанного элемента новое описание не должно мелькнуть в открытом журнале.
    const rights = plan.update.map(s => guard(s, atlas.pages.get(s.id))).filter(Boolean);
    if ( rights.length ) await atlas.updateEmbeddedDocuments("JournalEntryPage", rights);
    // На сервер уходит только то, что поменялось. Где из объекта что-то убрали, страница пишется целиком.
    const partial = [], whole = [];
    for ( const s of plan.update ) {
      const page = atlas.pages.get(s.id);
      const { type, ...full } = toPage(s);
      const diff = page ? pageDiff(page._source, full) : null;
      if ( diff === null ) whole.push(full);
      else if ( Object.keys(diff).length > 1 ) partial.push(diff);
    }
    if ( partial.length ) await atlas.updateEmbeddedDocuments("JournalEntryPage", partial);
    if ( whole.length ) await atlas.updateEmbeddedDocuments("JournalEntryPage", whole, { recursive: false });
  }
  if ( plan.delete.length ) await atlas.deleteEmbeddedDocuments("JournalEntryPage", plan.delete);
  return plan;
}

/**
 * Права на страницы скрытых элементов. Возвращает функцию (state, page) → что дописать странице или null.
 * Открытые страницы, которые модуль не закрывал сам (флаг guard), остаются как есть: их права мог поменять мастер.
 */
function guardFor(atlas) {
  const types = getTypes(atlas);
  let users = null;
  return (state, page = null) => {
    const hidden = isHidden(state, types);
    const guarded = !!page?.getFlag(MODULE_ID, "guard");
    if ( !hidden && !guarded ) return null;
    users ??= game.users.filter(u => !u.isGM).map(u => ({ id: u.id, actorIds: ownedActorIds(u) }));
    const want = pageOwnership(state, types, users);
    const now = page?._source.ownership ?? {};
    const changed = hidden !== guarded || Object.entries(want).some(([k, v]) => now[k] !== v);
    if ( page && !changed ) return null;
    return { ...(page ? { _id: page.id } : {}), ownership: want, flags: { [MODULE_ID]: { guard: hidden } } };
  };
}

/** Сверить права на страницы атласа: видимость элементов и типов, персонажи игроков могли поменяться. Возвращает, сколько страниц поправлено. */
export async function syncOwnership(atlas) {
  if ( !atlas || !game.user.isGM ) return 0;
  const guard = guardFor(atlas);
  const updates = [];
  for ( const page of atlas.pages ) {
    const patch = page.type === FEATURE_TYPE ? guard(pageToState(page), page) : null;
    if ( patch ) updates.push(patch);
  }
  for ( let i = 0; i < updates.length; i += 200 ) await atlas.updateEmbeddedDocuments("JournalEntryPage", updates.slice(i, i + 200));
  return updates.length;
}

const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const sameJSON = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Есть ли в старом объекте ключи, которых нет в новом (на любой глубине). Массивы заменяются целиком. */
function lostKeys(before, after) {
  if ( !isObj(before) ) return false;
  if ( !isObj(after) ) return true;
  return Object.keys(before).some(k => !(k in after) || lostKeys(before[k], after[k]));
}

/**
 * Правка страницы только по изменённым полям: { _id, name?, "text.content"?, "system.<ключ>"? }.
 * null — если из системы что-то убрали: тогда страница пишется целиком без слияния.
 */
export function pageDiff(source, full) {
  const out = { _id: full._id };
  if ( source.name !== full.name ) out.name = full.name;
  if ( (source.text?.content ?? "") !== (full.text?.content ?? "") ) out["text.content"] = full.text.content;
  const a = source.system ?? {}, b = full.system ?? {};
  for ( const k of Object.keys(a) ) {
    if ( !(k in b) ) return null;
    if ( lostKeys(a[k], b[k]) ) return null;
  }
  for ( const k of Object.keys(b) ) if ( !sameJSON(a[k], b[k]) ) out[`system.${k}`] = b[k];
  return out;
}

/** Персонажи, которыми владеет пользователь: закреплённый за ним и те, где у него права владельца. */
export function ownedActorIds(user) {
  if ( !user || user.isGM ) return [];
  const out = new Set();
  if ( user.character?.id ) out.add(user.character.id);
  for ( const a of game.actors ?? [] ) {
    try { if ( a.testUserPermission(user, "OWNER") ) out.add(a.id); } catch { /* актёр без прав */ }
  }
  return [...out];
}

// Read and write the target journal once, even if the GM switches scenes during the save.
export async function fillLibrary(kind, scene = canvas?.scene) {
  if (!game.user.isGM || !["object", "line", "area", "layer"].includes(kind)) return 0;
  const atlas = await ensureAtlas(scene);
  if (!atlas) return 0;
  const folders = getFolders(atlas);
  const layers = getLayers(atlas);
  const plan = libraryPlan(STARTER_TYPES, getTypes(atlas), folders, kind, layers, STARTER_LAYERS);
  const update = {};
  if (plan.types.length) update[`flags.${MODULE_ID}.types`] = [...getAtlasTypes(atlas), ...plan.types];
  if (plan.folders.length) update[`flags.${MODULE_ID}.folders`] = [...folders, ...plan.folders];
  if (plan.layers.length) update[`flags.${MODULE_ID}.layers`] = [...layers, ...plan.layers];
  if (Object.keys(update).length) await atlas.update(update);
  return kind === "layer" ? plan.layers.length : plan.types.length;
}
