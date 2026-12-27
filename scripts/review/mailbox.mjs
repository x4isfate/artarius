// User flags are not a private queue. Only the active GM provisions the per-author
// journals and their index. No fallback writes to shared flags or module sockets.
import { MODULE_ID as M } from "../constants.mjs";

const permitted = user => user && (game.user.isGM || game.user.id === user.id);
export function mailbox(user) {
  if (!permitted(user) || user.isGM) return null;
  const id = game.settings.get(M, "mailboxes")?.[user.id];
  const doc = id && game.journal.get(id);
  if (!doc || doc.getFlag(M, "privateFor") !== user.id) return null;
  const rights = doc.ownership;
  if (rights?.default !== 0 || rights[user.id] !== 3 ||
      Object.entries(rights).some(([k,v]) => k !== user.id && v > 0 && !game.users.get(k)?.isGM)) return null;
  return doc;
}

export function personal(user, key) {
  if (!permitted(user)) return undefined;
  const box = mailbox(user);
  return foundry.utils.deepClone((box ?? user).getFlag(M, key));
}

export function writePersonal(user, patch) {
  const box = mailbox(user);
  if (!box) throw Error(game.i18n.localize("ART.Mail.missing"));
  if (!game.user.isGM && box.getFlag(M, "busy") > Date.now()) throw Error(game.i18n.localize("ART.Mail.busy"));
  return box.update(patch);
}

let provisioning = Promise.resolve();
export function prepareMail() {
  if (!game.user.isGM || game.users.activeGM?.isSelf === false) return;
  const job = provisioning.then(async () => {
    const index = {...game.settings.get(M, "mailboxes")};
    for (const user of game.users) {
      if (user.isGM || !game.user.isGM) continue;
      if (index[user.id]) {
        if (mailbox(user)) continue;
        if (game.journal.get(index[user.id])) {
          ui.notifications.warn(game.i18n.format("ART.Mail.check", {name:user.name}));
          continue;
        }
        // The journal was deleted. Without a new one the player can't save anything.
        ui.notifications.warn(game.i18n.format("ART.Mail.recreated", {name:user.name}));
      }
      const previous = Object.fromEntries(["claims","drafts","types"].map(k => [k,user.getFlag(M,k)]).filter(([,v])=>v != null));
      const doc = await JournalEntry.implementation.create({
        name: game.i18n.format("ART.Mail.name", {name:user.name}), ownership:{default:0,[user.id]:3},
        flags:{[M]:{privateFor:user.id,...previous}}
      });
      index[user.id] = doc.id;
      await game.settings.set(M, "mailboxes", {...index});
      if (mailbox(user)?.id !== doc.id) throw Error(game.i18n.localize("ART.Mail.unavailable"));
      // Clear legacy duplicates only after verifying the archived copy.
      const clear = {};
      for (const [k,v] of Object.entries(previous)) {
        if (JSON.stringify(doc.getFlag(M,k)) === JSON.stringify(v) && JSON.stringify(user.getFlag(M,k)) === JSON.stringify(v))
          clear[`flags.${M}.-=${k}`] = null;
      }
      if (Object.keys(clear).length) await user.update(clear);
    }
  });
  provisioning = job.catch(e => { console.error("Artarius | mailbox",e); ui.notifications.error(game.i18n.localize("ART.Mail.failed")); });
  return provisioning;
}
