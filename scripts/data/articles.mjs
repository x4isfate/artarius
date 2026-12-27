import { MODULE_ID } from "../constants.mjs";
import { esc } from "../ui/dom.mjs";

// A separate journal, never the atlas. Owning a text page must not grant
// write access to map geometry. Create nothing until a GM saves an article.
export function bookOf(atlas) {
  if (!atlas?.id) return null;
  return game.journal.find(j => j.getFlag(MODULE_ID, "articlesFor") === atlas.id);
}

export function articlesOf(atlas) {
  const pages = new Map();
  for (const p of bookOf(atlas)?.pages ?? []) {
    const id = p.getFlag(MODULE_ID, "feature");
    if (id && p.type === "text" && (game.user.isGM || p.testUserPermission?.(game.user, "OBSERVER"))) pages.set(id, p);
  }
  return pages;
}

export const contentOf = page => page?.text?.content ?? "";
const pending = new Map();

async function ensureBook(atlas, title) {
  let book = bookOf(atlas);
  if (book) return book;
  if (!pending.has(atlas.id)) {
    const creation = JournalEntry.implementation.create({
      name: title, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
      flags: { [MODULE_ID]: { articlesFor: atlas.id } }
    });
    pending.set(atlas.id, creation);
  }
  try { return await pending.get(atlas.id); }
  finally { pending.delete(atlas.id); }
}

export async function saveArticle(atlas, st, page, content, title, stale) {
  if (!atlas?.pages?.get(st.id) || articlesOf(atlas).get(st.id) !== page) throw Error(stale);
  if (page) {
    if (!game.user.isGM && !page.isOwner) throw Error(stale);
    return page.update({ "text.content": content, ...(game.user.isGM ? { name: st.name } : {}) });
  }
  if (!game.user.isGM) throw Error(stale);
  const book = await ensureBook(atlas, title);
  if (articlesOf(atlas).has(st.id)) throw Error(stale);
  const [created] = await book.createEmbeddedDocuments("JournalEntryPage", [{
    name: st.name, type: "text", ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    flags: { [MODULE_ID]: { feature: st.id } },
    text: { content, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML }
  }]);
  return created;
}

// Resolve human shorthand only in text nodes. Leave Foundry rolls and
// other enrichers alone. Store stable references, never a copy of the title.
const uuid = (atlas, id) => `@UUID[JournalEntry.${atlas.id}.JournalEntryPage.${id}]`;
const tag = /@UUID\[JournalEntry\.([\w-]+)\.JournalEntryPage\.([\w-]+)\](?:\{[^}]*\})?/g;
export function compileLinks(html, atlas, states, error) {
  if (!html.includes("[[")) return html;
  const doc = document.createElement("template");
  doc.innerHTML = html;
  const walker = document.createTreeWalker(doc.content, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement?.closest("code,pre")) continue;
    node.data = node.data.replace(/\[\[([^\]\n]+)\]\]/g, (original, q) => {
      if (/^\s*(?:\/|[0-9@({+-]|d\d)/i.test(q) && !q.startsWith("#")) return original;
      const match = q.startsWith("#") ? [states.get(q.slice(1))].filter(Boolean)
        : [...states.values()].filter(st => st.name.trim().toLowerCase() === q.trim().toLowerCase());
      if (match.length !== 1 || !atlas.pages.get(match[0].id)) throw Error(error);
      return uuid(atlas, match[0].id);
    });
  }
  return doc.innerHTML;
}

export function articleLinks(html, atlas, states) {
  const ids = new Set();
  for (const [, book, id] of html.matchAll(tag)) if (book === atlas.id && states.has(id)) ids.add(id);
  return ids;
}

export function readableContent(page) {
  const doc = document.createElement("template");
  doc.innerHTML = contentOf(page);
  if (!game.user.isGM && !page?.isOwner)
    for (const el of doc.content.querySelectorAll(".secret:not(.revealed),[data-secret]")) el.remove();
  return doc.innerHTML;
}

export async function enrichArticle(html, page, atlas, states) {
  const doc = document.createElement("template");
  doc.innerHTML = html;
  const walker = document.createTreeWalker(doc.content, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    if (!node.data.includes("@UUID[") || node.parentElement?.closest("code,pre")) continue;
    const frag = document.createDocumentFragment();
    let pos = 0;
    for (const m of node.data.matchAll(tag)) {
      if (m[1] !== atlas.id) continue;
      frag.append(node.data.slice(pos, m.index));
      const target = states.get(m[2]);
      if (target) {
        const a = document.createElement("a");
        a.dataset.articleId = target.id;
        // An href (even "#") is a browser navigation target for Foundry's
        // global link handlers. This link is handled entirely by the card.
        a.setAttribute("role","link");
        a.tabIndex = 0;
        a.textContent = target.name;
        frag.append(a);
      } else frag.append("…");
      pos = m.index + m[0].length;
    }
    frag.append(node.data.slice(pos));
    node.replaceWith(frag);
  }
  return foundry.applications.ux.TextEditor.implementation.enrichHTML(doc.innerHTML, {
    relativeTo: page, secrets: game.user.isGM || page.isOwner
  });
}

export async function suggestArticle(st, text, label) {
  const whisper = game.users.filter(u => u.isGM).map(u => u.id);
  if (!whisper.length) throw Error(label);
  const plain = s => esc(s).replaceAll("@", "＠").replaceAll("[[", "［［");
  return ChatMessage.implementation.create({
    whisper, content: `<p><b>${plain(label)} · ${plain(st.name)}</b></p><p>${plain(text).replaceAll("\n","<br>")}</p>`
  });
}
