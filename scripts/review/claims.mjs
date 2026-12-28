import { publicFeature, recordEvents } from "../data/chronicle.mjs";
import { MODULE_ID, CLAIM_STATUS } from "../constants.mjs";
import {
  getAtlas, ensureAtlas, getDraft, setDraft, getClaims, setClaims, revOf, applyPlan, atlasStates,
  getTypes, getAtlasTypes, setTypes, ownedActorIds, pageToState, revise, draftBase
} from "../data/store.mjs";
import { isCell, personalTypesUsed } from "../data/world.mjs";
import { addToDraft, draftOps, buildApplyPlan, conflictOf, randomId, settleOps } from "./ops.mjs";
import { postClaimSubmitted, postClaimsApplied } from "./chat.mjs";
import { mailbox, writePersonal } from "./mailbox.mjs";
import { needsGMApproval, canSee, checkOps, permsFor } from "../data/access.mjs";
import { getLayers, getFolders } from "../data/store.mjs";
import { withFolderLayers } from "../data/folders.mjs";
import { reviewRows, splitDecision, checkTopology } from "./parts.mjs";
import { withVault } from "./private.mjs";

/**
 * Заявки. Игрок собирает правки в черновик и отправляет их одной заявкой с названием
 * и пояснением. Мастер принимает, отклоняет или назначает проверку. Проверка идёт
 * обычным броском Витрувия, результат возвращается в заявку сам.
 *
 * Claim = {
 *   id, sceneId, title, note, ops: [Op], status, createdAt,
 *   difficulty?, messageId?, outcome?, successes?, partial?, comment?
 * }
 */

const L = k => game.i18n.localize(k);
const isActiveGM = () => game.users.activeGM?.isSelf ?? game.user.isGM;
const setting = key => game.settings.get(MODULE_ID, key);

/** Заявки всех игроков: [{ user, claim }], старые первыми. */
export function allClaims({ includeClosed = false } = {}) {
  const out = [];
  for ( const user of game.users ) {
    if (!game.user.isGM && game.user.id !== user.id) continue;
    for ( const claim of getClaims(user) ) {
      if ( !includeClosed && [CLAIM_STATUS.rejected, CLAIM_STATUS.applied].includes(claim.status) ) continue;
      out.push({ user, claim });
    }
  }
  return out.sort((a, b) => (a.claim.createdAt ?? 0) - (b.claim.createdAt ?? 0));
}

/** Открытые заявки, которые ещё ждут решения. */
export const isOpen = claim => [CLAIM_STATUS.pending, CLAIM_STATUS.check, CLAIM_STATUS.rolled].includes(claim.status);

/** Конфликты правок заявки с текущим атласом: id → "exists" | "missing" | "stale". */
export function claimConflicts(claim, atlas = getAtlas(game.scenes.get(claim.sceneId))) {
  const out = {};
  for ( const op of claim.ops ?? [] ) {
    const c = conflictOf(op, revOf(atlas, op.id));
    if ( c ) out[op.id] = c;
  }
  return out;
}

/* ---------------------------------------------------------------- */
/*  Игрок                                                            */
/* ---------------------------------------------------------------- */

/** Отправить черновик сцены заявкой. */
export async function submitDraft({ title = "", note = "" } = {}, scene = canvas.scene) {
  const draft = getDraft(game.user, scene.id);
  const ops = settleOps(draftOps(draft), draftBase(scene.id, getClaims(game.user)));
  if ( !ops.length ) {
    // Мастер уже внёс то же самое: сдавать нечего, черновик пустеет.
    if ( draftOps(draft).length ) await setDraft({}, game.user, scene.id);
    return ui.notifications.warn(L("VMAP.Claims.emptyDraft"));
  }
  return enqueue(scene,ops,title,note,{[`flags.${MODULE_ID}.drafts.${scene.id}`]:[]});
}

export function sendPlanClaim({title,ops,planId},scene,patch){
  if(game.user.isGM || getClaims().some(c=>c.planId===planId))throw Error("План уже отправлен или недоступен.");
  return enqueue(scene,ops,title,"",patch,planId);
}

async function enqueue(scene,ops,title,note,patch,planId){
  const claim = {
    ...(planId?{planId}:{}),
    id: randomId(), sceneId: scene.id,
    title: title.trim() || L("VMAP.Claims.untitled"),
    note: note.trim(), ops, actorId:game.user.character?.id??null,
    status: CLAIM_STATUS.pending, createdAt: Date.now()
  };
  // Сначала заявка, потом пустой черновик: так правки не пропадут при сбое между вызовами.
  await writePersonal(game.user, {
    [`flags.${MODULE_ID}.claims`]: [...getClaims(game.user), claim],
    ...patch
  });
  notifyGM("submitted", { userId: game.user.id, claimId: claim.id });
  try { await postClaimSubmitted(claim, scene); } catch(err) { console.warn("Artarius | claim chat message", err); }
  return claim;
}

/** Отдельное вмешательство не захватывает несвязанные правки черновика. */
export async function intervene(scene,st,note,actorId,cell=null) {
  const atlas=getAtlas(scene);
  if(!note.trim()||game.user.isGM||!publicFeature(atlasStates(atlas).get(st.id),getTypes(atlas)))throw Error(L("ART.Queue.noObject"));
  if(actorId&&!ownedActorIds(game.user).includes(actorId))throw Error(L("ART.Queue.noDemiurge"));
  const claim={id:randomId(),sceneId:scene.id,baseRev:revOf(atlas,st.id),objectId:st.id,actorId,...(isCell(cell)?{cell:[...cell]}:{}),title:game.i18n.format("ART.Queue.intervention",{name:st.name}),note:note.trim(),ops:[],status:CLAIM_STATUS.pending,createdAt:Date.now()};
  await setClaims([...getClaims(game.user),claim],game.user);
  notifyGM("submitted",{userId:game.user.id,claimId:claim.id});
  await postClaimSubmitted(claim,scene).catch(console.warn);
  return claim;
}

/** Вернуть обычную заявку в черновик. */
export async function returnToDraft(claimId, user = game.user) {
  const claims = getClaims(user);
  const claim = claims.find(c => c.id === claimId);
  if ( !claim || claim.objectId ) return;
  if(claim.history?.length || claim.offer)throw Error("Продолжите правку на карте. Решения по заявке уже записаны.");
  let draft = getDraft(user, claim.sceneId);
  if (claim.ops.some(op=>draft[op.id])) throw Error(L("ART.Queue.draftBusy"));
  for ( const op of claim.ops ) draft = addToDraft(draft, op);
  await writePersonal(user, {
    [`flags.${MODULE_ID}.claims`]: claims.filter(c => c.id !== claimId || claim.status === CLAIM_STATUS.rejected),
    [`flags.${MODULE_ID}.drafts.${claim.sceneId}`]: draftOps(draft)
  });
}

export async function reviseClaim(snapshot, title, note) {
  const claims=getClaims(), c=claims.find(x=>x.id===snapshot.id);
  if (!c || JSON.stringify(c)!==JSON.stringify(snapshot)) throw Error(L("ART.Queue.reopen"));
  if(c.status===CLAIM_STATUS.rejected){
    const copy={...c,id:randomId(),createdAt:Date.now(),previous:c.id};
    delete copy.decidedAt; delete copy.comment;
    claims.push(copy);
    return reviseAndSave(copy);
  }
  if(!isOpen(c)) throw Error(L("ART.Queue.decided"));
  return reviseAndSave(c);
  function reviseAndSave(row) {
    row.title=title.trim()||c.title;
    row.note=note.trim();
    if(row.objectId&&!row.note) throw Error(L("ART.Queue.needNote"));
    revise(row);
    return setClaims(claims);
  }
}

/** Убрать заявку совсем (свою закрытую, или отозвать открытую). */
export async function dropClaim(claimId, user = game.user) {
  if(getClaims(user).some(c=>c.id===claimId && (c.history?.length||c.offer))) throw Error("История решения сохранена.");
  return setClaims(getClaims(user).filter(c => c.id !== claimId), user);
}

/** Убрать из списка все закрытые заявки. */
export async function clearClosed(user = game.user) {
  return setClaims(getClaims(user).filter(c=>isOpen(c)||c.history?.length), user);
}

/** Бросить проверку по заявке. Персонаж: выделенный токен или персонаж пользователя. */
export async function rollForClaim(message) {
  const flag = message.getFlag(MODULE_ID, "claimCheck");
  if ( !flag ) return;
  if ( flag.userId !== game.user.id && !game.user.isGM ) return ui.notifications.warn(L("VMAP.Check.notYours"));
  const owner = game.users.get(flag.userId);
  const token = canvas?.tokens?.controlled?.find(t => t.actor?.isOwner);
  if (!owner) return;
  const claim=getClaims(owner).find(c=>c.id===flag.claimId);
  if (!claim || claim.status !== CLAIM_STATUS.check || claim.messageId !== message.id) return;
  const chosen=claim?.actorId&&ownedActorIds(owner).includes(claim.actorId)?game.actors.get(claim.actorId):null;
  const actor = chosen ?? token?.actor ?? owner?.character ?? game.user.character;
  if ( !actor ) return ui.notifications.warn(L("VMAP.Check.noActor"));
  if ( !game.vitruvium?.check ) return ui.notifications.error(L("VMAP.Check.noSystem"));
  return game.vitruvium.check(actor, { difficulty: flag.difficulty, lockDifficulty: true, requestId: message.id });
}

/* ---------------------------------------------------------------- */
/*  Мастер                                                           */
/* ---------------------------------------------------------------- */

/** Поменять заявку в личном журнале её автора. */
async function patchClaim(user, claimId, patch) {
  const claims = getClaims(user);
  const claim = claims.find(c => c.id === claimId);
  if ( !claim ) return null;
  Object.assign(claim, patch);
  await setClaims(claims, user);
  return claim;
}

/**
 * Собрать один план из нескольких заявок. Правки к одному элементу склеиваются
 * в порядке подачи заявок, baseRev берётся у первой.
 */
export function planFor(entries, atlas, { force = false } = {}) {
  let merged = {};
  for ( const { claim } of [...entries].sort((a, b) => (a.claim.createdAt ?? 0) - (b.claim.createdAt ?? 0)) ) {
    for ( const op of claim.ops ?? [] ) merged = addToDraft(merged, op);
  }
  return buildApplyPlan(draftOps(merged), id => revOf(atlas, id), { force });
}

const stale = () => Error(L("ART.Queue.stale"));
export function checkCurrent(entries) {
  for (const entry of entries) {
    const {user,claim}=entry;
    const saved=getClaims(user).find(c=>c.id===claim.id);
    if (!saved || !isOpen(saved) || JSON.stringify(saved)!==JSON.stringify(entry.original ?? claim)) throw stale();
  }
}

// Serialize all routes into approval (manual, trusted and dice). Recheck after
// acquiring the author's journal and after any awaited work before applying.
let decisions=Promise.resolve();
function decide(entries,fn) {
  if (!game.user.isGM || !entries.length) return;
  if (!isActiveGM()) throw Error(L("ART.Queue.activeGM"));
  const task=decisions.then(async()=>{
    checkCurrent(entries);
    const boxes=new Set(entries.map(e=>mailbox(e.user)));
    if (boxes.has(null)) throw Error(L("ART.Mail.unavailable"));
    const held=[];
    try {
      for (const box of boxes) {
        if (box.getFlag(MODULE_ID,"busy")>Date.now()) throw Error(L("ART.Queue.busy"));
        await box.setFlag(MODULE_ID,"busy",Date.now()+60000);
        held.push(box);
      }
      checkCurrent(entries);
      return await fn();
    } finally { for(const box of held) await box.setFlag(MODULE_ID,"busy",0); }
  });
  decisions=task.catch(()=>{});
  return task;
}

export function applyClaims(entries, options) {
  return decide(entries,async()=>{
    for (const {claim} of entries) if(claim.offer||claim.status===CLAIM_STATUS.check) throw Error("Дождитесь ответа игрока или броска.");
    const jobs=entries.map(e=>{
      if(e.claim.objectId)return e;
      const {base,types,layers}=context(e);
      const rows=reviewRows(e.claim.ops,base,types,layers);
      if(!rows.length)throw Error("В заявке нет доступных изменений.");
      return prepare(e,rows.map(r=>r.key),"accept",{}, "",{base,types,layers});
    });
    return accept(jobs,options);
  });
}

async function accept(entries, { ask = true } = {}) {
  const seen=new Set();
  for(const {claim,user} of entries){
    const atlas=getAtlas(game.scenes.get(claim.sceneId));
    if(!atlas || Object.keys(claimConflicts(claim,atlas)).length) throw stale();
    if(claim.objectId && claim.baseRev!=null && claim.baseRev!==revOf(atlas,claim.objectId)) throw stale();
    const actors=ownedActorIds(user),types=getTypes(atlas);
    for(const op of claim.ops){
      const key=claim.sceneId+"/"+op.id;
      if(seen.has(key))throw Error(L("ART.Queue.twice"));
      seen.add(key);
      const old=atlas.pages.get(op.id);
      if(old&&!canSee(pageToState(old),user.id,false,actors,types))throw stale();
    }
  }
  for(const entry of entries){
    const c=entry.claim;
    if(!c.objectId)continue;
    if(!ask||entries.length!==1||!entry.resolution){
      ui.notifications.warn(L("ART.Queue.useVerdict"));return;
    }
    const scene=game.scenes.get(c.sceneId),atlas=getAtlas(scene);
    if(!scene||!atlas||!publicFeature(atlasStates(atlas).get(c.objectId),getTypes(atlas)))throw Error(L("ART.Queue.noObject"));
  }
  const bases = new Map(), applied = new Map();
  const bySceneId = Map.groupBy?.(entries, e => e.claim.sceneId) ?? groupBy(entries, e => e.claim.sceneId);
  for ( const [sceneId, list] of bySceneId ) {
    const scene = game.scenes.get(sceneId);
    if ( !scene ) continue;
    const atlas = getAtlas(scene) ?? await ensureAtlas(scene);
    const plan = planFor(list, atlas);
    if (plan.skipped.length) throw stale();
    const base=atlasStates(atlas);
    if(plan.delete.length||[...plan.create,...plan.update].some(st=>st.system.kind==="area"||st.system.links?.length))
      checkTopology(base,plan,withFolderLayers(getTypes(atlas),getFolders(atlas)),getLayers(atlas));
    // Личные типы игроков, которыми пользуются правки, становятся общими.
    const used = personalTypesUsed(list.flatMap(e => e.claim.ops ?? []), getTypes(atlas));
    if ( used.length ) await setTypes(atlas, [...getAtlasTypes(atlas), ...used]);
    checkCurrent(list);
    if(list.some(x=>Object.keys(claimConflicts(x.claim,atlas)).length))throw stale();
    bases.set(sceneId, base);
    await applyPlan(atlas, plan,{review:true});
    applied.set(sceneId, [...plan.create, ...plan.update, ...plan.delete.map(id=>({id,deleted:true}))]);
  }
  for ( const { user, claim, next } of entries ) {
    const result=entries.find(x=>x.claim===claim)?.resolution;
    await patchClaim(user, claim.id, next ?? { status: CLAIM_STATUS.applied, decidedAt: Date.now(),...(result?{comment:result}:{}) });
    if(result&&claim.objectId){
      const atlas=getAtlas(game.scenes.get(claim.sceneId)),st=atlasStates(atlas).get(claim.objectId);
      await recordEvents(atlas,[{id:claim.objectId,kind:st.system.kind,what:result,by:user.id,key:claim.id,actor:null,verdict:true,...(isCell(claim.cell)?{cell:claim.cell}:{})}]);
    }
  }
  await postClaimsApplied(entries,bases,applied);
  ui.notifications.info(game.i18n.format("VMAP.Claims.appliedN", { n: entries.length }));
  Hooks.callAll("artarius.claimsApplied", entries, bases, applied);
}

/** Отклонить заявки с пояснением. */
export function rejectClaims(entries, comment = "") { return decide(entries,()=>reject(entries,comment)); }
async function reject(entries, comment) {
  if ( !game.user.isGM ) return;
  if(entries.some(e=>e.claim.offer)) throw Error("Дождитесь ответа игрока.");
  for ( const entry of entries ) {
    const {user,claim}=entry;
    if(claim.history?.length && !Object.keys(claimConflicts(claim)).length) {
      const ctx=context(entry);
      const keys=reviewRows(claim.ops,ctx.base,ctx.types,ctx.layers).map(r=>r.key);
      const {next}=prepare(entry,keys,"reject",{},comment,ctx);
      await patchClaim(user,claim.id,next);
      continue;
    }
    await patchClaim(user, claim.id, { status: CLAIM_STATUS.rejected, comment, decidedAt: Date.now() });
  }
  Hooks.callAll("artarius.claimsRejected", entries, comment);
}

/** Назначить проверку: карточка в чат, игрок бросает по кнопке. */
export function requestClaimCheck(entry, difficulty, note = "") { return decide([entry],()=>requestCheck(entry,difficulty,note)); }
async function requestCheck({ user, claim }, difficulty, note) {
  if ( !game.user.isGM ) return;
  if(claim.offer||claim.status!==CLAIM_STATUS.pending||claim.history?.some(h=>h.action==="accept"))throw Error("Заявка уже рассматривается.");
  const content = await foundry.applications.handlebars.renderTemplate(`modules/${MODULE_ID}/templates/check-card.hbs`, {
    title: claim.title, note, difficulty, player: user.name,
    count: claim.ops.length
  });
  const message = await ChatMessage.implementation.create({
    content,
    whisper: [...new Set([user.id,...game.users.filter(u=>u.isGM).map(u=>u.id)])],
    speaker: { alias: L("VMAP.Check.speaker") },
    flags: { [MODULE_ID]: { claimCheck: { userId: user.id, claimId: claim.id, difficulty } } }
  });
  await patchClaim(user, claim.id, {
    status: CLAIM_STATUS.check, difficulty, messageId: message.id, checkNote: note,
    outcome: null, successes: null, partial: false
  });
  return message;
}

/**
 * Бросок Витрувия пришёл в чат. Если он сделан по карточке заявки, записать результат.
 * Успех принимается сам, если включена настройка.
 */
export async function onCheckMessage(message) {
  if ( !isActiveGM() ) return;
  const check = message.getFlag("vitruvium", "check");
  const requestId = check?.options?.requestId;
  if ( !requestId ) return;
  const request = game.messages.get(requestId);
  const flag = request?.getFlag(MODULE_ID, "claimCheck");
  if ( !flag ) return;
  const user = game.users.get(flag.userId);
  if ( !user ) return;
  const fresh=getClaims(user).find(c=>c.id===flag.claimId);
  if(!fresh||fresh.status!==CLAIM_STATUS.check||fresh.messageId!==requestId||!request.author?.isGM||
    (message.author?.id!==user.id&&!message.author?.isGM)||check.difficulty!==fresh.difficulty)return;
  const claim = await patchClaim(user, flag.claimId, {
    status: CLAIM_STATUS.rolled, outcome: check.outcome, successes: check.successes,
    partial: !!check.partial, rollId: message.id
  });
  if ( claim && !claim.planId && !claim.objectId && check.outcome === "success" && setting("autoApplyOnSuccess") ) {
    await applyClaims([{ user, claim }], { ask: false });
  }
}

/** Мастер отметил провал частичным успехом: перенести отметку в заявку. */
export async function onCheckUpdated(message, changes) {
  if ( !isActiveGM() ) return;
  if ( foundry.utils.getProperty(changes, "flags.vitruvium.check.partial") === undefined ) return;
  const check = message.getFlag("vitruvium", "check");
  for ( const { user, claim } of allClaims() ) {
    if ( claim.rollId === message.id ) await patchClaim(user, claim.id, { partial: !!check.partial });
  }
}

/** Доверенные игроки: их заявки активный мастер принимает сразу. */
export async function autoApplyTrusted(user) {
  if ( !isActiveGM() || user.isGM ) return;
  const trusted = setting("trustedUsers") ?? [];
  if ( !trusted.includes(user.id) ) return;
  // Смену демиургов подтверждает мастер сам: такая заявка остаётся в очереди.
  const actorIds = ownedActorIds(user);
  const held = claim => {
    if(claim.planId||claim.objectId||claim.offer||claim.history?.length)return true;
    const scene = game.scenes.get(claim.sceneId);
    const atlas = scene ? getAtlas(scene) : null;
    const base = atlas ? atlasStates(atlas) : new Map();
    return (claim.ops ?? []).some(op => needsGMApproval(op, base.get(op.id), actorIds));
  };
  const entries = getClaims(user).filter(c => c.status === CLAIM_STATUS.pending && !held(c) && !Object.keys(claimConflicts(c)).length).map(claim => ({ user, claim }));
  if ( entries.length ) await applyClaims(entries, { ask: false });
}

/* ---------------------------------------------------------------- */
/*  Призраки для предпросмотра                                       */
/* ---------------------------------------------------------------- */

/** Как правки заявок выглядят на карте: [{ state, mode }]. */
export function ghostsFor(entries, atlas) {
  const base = atlasStates(atlas);
  const out = [];
  for ( const { claim } of entries ) {
    for ( const op of claim.ops ?? [] ) {
      const state = op.action === "delete" ? base.get(op.id) : op.state;
      if ( state ) out.push({ state: { ...state, id: op.id }, mode: op.action });
    }
  }
  return out;
}

/* ---------------------------------------------------------------- */
/*  Сокет                                                            */
/* ---------------------------------------------------------------- */

export const SOCKET = `module.${MODULE_ID}`;

export function notifyGM(event, data) {
  game.socket?.emit(SOCKET, { event, ...data });
}

export function onSocket(msg) {
  if ( !game.user.isGM || msg?.event !== "submitted" ) return;
  const user = game.users.get(msg.userId);
  if ( !user ) return;
  const trusted = (setting("trustedUsers") ?? []).includes(user.id);
  if ( !trusted ) ui.notifications.info(game.i18n.format("VMAP.Claims.newClaim", { name: user.name }));
}

function groupBy(list, fn) {
  const m = new Map();
  for ( const x of list ) {
    const k = fn(x);
    if ( !m.has(k) ) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}

function context({user,claim}) {
  const scene=game.scenes.get(claim.sceneId), atlas=scene&&getAtlas(scene);
  if(!atlas||Object.keys(claimConflicts(claim,atlas)).length)throw stale();
  const base=atlasStates(atlas), types=withFolderLayers(getTypes(atlas),getFolders(atlas)), layers=getLayers(atlas);
  const actors=ownedActorIds(user);
  if(new Set(claim.ops.map(op=>op.id)).size!==claim.ops.length)throw stale();
  for(const op of claim.ops){
    const old=base.get(op.id);
    if(old&&!canSee(old,user.id,false,actors,types))throw stale();
    if(op.action!=="delete"){
      const type=types.find(t=>t.id===op.state?.system?.typeId);
      if(!type&&op.state?.system?.typeId&&old?.system.typeId!==op.state.system.typeId)throw stale();
      if(type?.personal&&type.personal!==user.id)throw stale();
      if(type&&type.kind!==op.state.system.kind)throw stale();
    }
  }
  return {base,types,layers};
}

function prepare(entry,keys,action,edits,comment,{base,types,layers},answer=null) {
  const {user,claim}=entry;
  if(claim.objectId||claim.status===CLAIM_STATUS.check || (claim.offer&&!answer))throw Error("Дождитесь ответа или результата проверки.");
  const {picked,apply,left}=splitDecision(claim,base,types,layers,keys,action,edits);
  const perms=permsFor(setting("permissions"),user), actors=ownedActorIds(user);
  if(action==="accept"){
    const relevant=claim.ops.filter(op=>picked.some(r=>r.id===op.id));
    if(checkOps([...relevant,...apply],id=>base.get(id),perms,user.id,actors).denied.length)
      throw Error("Права на объект изменились. Проверьте доступ игрока.");
    if(!perms.statuses&&picked.some(r=>["statuses","aspects"].includes(r.field)))throw Error("Изменения статусов недоступны.");
    for(const op of apply){
      if(!op.state)continue;
      const state=op.state, type=types.find(t=>t.id===state.system.typeId);
      if(type?.personal&&type.personal!==user.id||type&&type.kind!==state.system.kind)throw stale();
      if(!type&&state.system.typeId&&base.get(op.id)?.system.typeId!==state.system.typeId)throw stale();
    }
  }
  const time=Date.now(), revision=(claim.revision??0)+1;
  const rows=picked.map(r=>({...r,object:base.get(r.id)?.name??r.after?.name??"",author:user.id}));
  const event={action,rows,revision,at:time,by:answer?user.id:game.user.id,comment,roll:claim.rollId??null,
    ...(answer?{confirmedBy:user.id,offeredBy:claim.offer.by}:{})};
  const history=[...(claim.history??[]),event];
  const closed=!left.length&&!["offer","return"].includes(action);
  const next={history,revision,offer:null,ops:closed||action==="offer"||action==="return"?claim.ops:left};
  if(closed)Object.assign(next,{status:history.some(h=>h.action==="accept")?CLAIM_STATUS.applied:CLAIM_STATUS.rejected,decidedAt:time,comment});
  return {user,original:claim,claim:{...claim,ops:apply},next};
}

async function commitReview(job) {
  if(job.claim.ops.length)return accept([job]);
  checkCurrent([job]);
  return patchClaim(job.user,job.claim.id,job.next);
}

export function reviewFields(entry,{keys,action,edits={},comment=""}) {
  return decide([entry],async()=>{
    if(!["accept","reject","offer"].includes(action))throw stale();
    const ctx=context(entry);
    const job=prepare(entry,keys,action,edits,comment,ctx);
    if(action==="offer"){
      const {user,claim}=entry;
      const offer={id:randomId(),by:game.user.id,rows:job.next.history.at(-1).rows,comment};
      job.next.offer=offer;
      // An owner can edit the mailbox. Only this GM-only copy can authorize
      // an automatic decision. A new revision invalidates the entire offer.
      await withVault(async doc=>{
        const pending=(doc.getFlag(MODULE_ID,"offers")??[]).filter(o=>o.user!==user.id||o.claim.id!==claim.id);
        pending.push({user:user.id,claim:{...claim,...job.next},keys,edits,types:contextTypes(ctx,claim)});
        await doc.setFlag(MODULE_ID,"offers",pending);
      });
      checkCurrent([entry]);
      return patchClaim(user,claim.id,job.next);
    }
    return commitReview(job);
  });
}

function contextTypes(ctx,claim) {
  const ids=new Set(claim.ops.map(o=>o.state?.system.typeId));
  return ctx.types.filter(t=>ids.has(t.id));
}

export async function answerReview(user,{id,offer,agree,comment}) {
  if(!game.user.isGM||typeof agree!=="boolean")throw stale();
  const claim=getClaims(user).find(c=>c.id===id);
  if(!claim?.offer||claim.offer.id!==offer)throw stale();
  const entry={claim,user};
  return decide([entry],()=>withVault(async doc=>{
    const pending=doc.getFlag(MODULE_ID,"offers")??[];
    const seal=pending.find(o=>o.user===user.id&&o.claim.offer.id===offer);
    if(!seal||seal.claim.id!==id||seal.claim.sceneId!==claim.sceneId)throw stale();
    if(agree){
      if(JSON.stringify(seal.claim)!==JSON.stringify(claim))throw stale();
      const ctx=context(entry);
      if(JSON.stringify(contextTypes(ctx,claim))!==JSON.stringify(seal.types))throw stale();
      const job=prepare(entry,seal.keys,"accept",seal.edits,String(comment??""),ctx,true);
      if(JSON.stringify(job.next.history.at(-1).rows)!==JSON.stringify(claim.offer.rows))throw stale();
      await commitReview(job);
    }else{
      // Returning an offer never writes a map document, even on a stale base.
      const revision=claim.revision+1;
      await patchClaim(user,claim.id,{offer:null,revision,history:[...claim.history,{
        action:"return",by:user.id,at:Date.now(),revision,rows:claim.offer.rows,comment:String(comment??"")
      }]});
    }
    await doc.setFlag(MODULE_ID,"offers",pending.filter(o=>o!==seal));
  }));
}
