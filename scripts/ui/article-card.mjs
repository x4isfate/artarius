import { activity, showBoard } from "./life.mjs";
import { esc, icon } from "./dom.mjs";
import { zoneCells, layerIdOf } from "../data/world.mjs";
import { articlesOf, articleLinks, compileLinks, contentOf, enrichArticle, readableContent, saveArticle, suggestArticle } from "../data/articles.mjs";

function draggable(dialog, handle) {
  handle.onpointerdown = e => {
    if (e.target.closest("button") || e.button !== 0) return;
    const rect = dialog.getBoundingClientRect();
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove = move => {
      Object.assign(dialog.style, {
        margin:"0", right:"auto", bottom:"auto",
        left: Math.max(0, Math.min(innerWidth - rect.width, rect.left + move.clientX - e.clientX)) + "px",
        top: Math.max(0, Math.min(innerHeight - 60, rect.top + move.clientY - e.clientY)) + "px"
      });
    };
    handle.onlostpointercapture = () => { handle.onpointermove = null; };
  };
}

export function openArticle(ui, start) {
  const s = ui.studio, b = ui.backend, atlas = b.atlas;
  const t = key => ui.t("ART.Article." + key);
  if (!s.states.has(start) || ui.readPage?.canLeave?.() === false) return;
  ui.readPage?.close();
  const dialog = document.createElement("dialog");
  ui.readPage = dialog;
  dialog.className = "artarius art-read-page";
  dialog.setAttribute("aria-label", t("title"));
  const history = [];
  let id = start, mode = "view", busy = false, revision = 0, last;
  const button = (cmd, name, glyph = "", primary = false) =>
    `<button type="button" class="art-btn${primary ? " art-accent" : ""}" data-cmd="${cmd}">${glyph ? icon(glyph) : ""} ${esc(name)}</button>`;
  const find = sel => dialog.querySelector(sel);
  const warn = err => b.notify("error", esc(err?.message ?? String(err)));
  const leave = () => !busy && (mode === "view" || confirm(t("discard")));
  dialog.canLeave = leave;
  dialog.addEventListener("close", () => { revision++; dialog.remove(); }, { once:true });
  dialog.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Escape" && !e.defaultPrevented && leave()) dialog.close();
  });
  const related = (target, role = "") => {
    const obj = s.states.get(target);
    if (!obj) return "";
    const type = s.typeById(obj.system.typeId)?.name;
    return `<button type="button" class="art-related" data-article-id="${esc(target)}" title="${esc(ui.objectText(obj).slice(0,220))}">${ui.uFeatureIcon(obj)}
      <span><b>${esc(obj.name)}</b><small>${esc(role || type)}</small></span>›</button>`;
  };
  function render() {
    const st = s.states.get(id);
    if (!st || atlas !== b.atlas) return dialog.close();
    dialog.dataset.id = id;
    const seq = ++revision, sys = st.system, data = articlesOf(atlas);
    const page = data.get(id), canWrite = b.isGM || !!page?.isOwner;
    const text = readableContent(page);
    const out = new Map((sys.links ?? []).map(l => [l.target, l.role]));
    const incoming = new Set();
    if (page) for (const to of articleLinks(text, atlas, s.states)) if (!out.has(to)) out.set(to, "");
    for (const [from, other] of data) {
      if (from !== id && s.states.has(from) && contentOf(other).includes(id) && articleLinks(readableContent(other), atlas, s.states).has(id)) incoming.add(from);
    }
    for (const [from, other] of s.states) if (from !== id && other.system.links?.some(l => l.target === id)) incoming.add(from);
    const g = sys.geometry ?? {}, layer = sys.kind === "area" ? layerIdOf(st, s.layerTypes)
      : sys.layerId || s.layerTypes.find(x => x.id === sys.typeId)?.layerId;
    const size = sys.kind === "area" ? ui.t("ART.Obj.cells") + " · " + zoneCells(st).length
      : sys.kind === "line" ? ui.t("ART.Obj.points") + " · " + (g.points?.length ?? 0) : g.cell?.join(":");
    const facts = [s.typeById(sys.typeId)?.name, s.layers.find(l => l.id === layer)?.name, size, ui.demiurgeNames(st)].filter(Boolean);
    const chips = ui.statusChips(st, { limit:99, nested:true });
    const section = (h, html) => html ? `<section><h4>${esc(h)}</h4>${html}</section>` : "";
    const edit = mode === "edit", suggest = mode === "suggest";
    const ready = !!atlas?.pages?.get(id);
    const article = edit ? `<div class="art-page-editor"></div>
      <input type="search" class="art-link-search" placeholder="${esc(t("search"))}"><div class="art-link-options"></div>`
      : suggest ? `<label>${esc(t("proposal"))}<textarea rows="7" class="art-proposal"></textarea></label>` : '<div class="art-article-text"></div>';
    const actions = mode !== "view"
      ? button("cancel", t("cancel")) + button("save", suggest ? t("send") : ui.t("ART.Save"), "check", true)
      : (page?.parent.sheet ? button("native", t("native"), "book-open") : "")
        + (page && b.isGM && globalThis.foundry?.applications.apps.DocumentOwnershipConfig ? button("access", t("access"), "users") : "")
        + (ready ? button(canWrite ? "edit" : "suggest", canWrite ? t("edit") : t("propose"), "pen", true) : esc(t("draft")));
    const lead = ui.objectText(st);
    const summary = edit && b.isGM ? `<label>${esc(ui.t("VMAP.Feature.name"))}<input class="art-page-name" value="${esc(st.name)}"></label>
      <label>${esc(ui.t("ART.Obj.details"))}<textarea class="art-page-desc" rows="2" ${/<[^>]*>/.test(st.text) ? "readonly" : ""}>${esc(lead)}</textarea></label>`
      : `<h2>${esc(st.name)}</h2><p class="art-page-lead">${esc(lead)}</p>`;
    dialog.innerHTML = `<header>${history.length && mode === "view" ? button("back", t("back"), "arrow-left") : ""}
        <strong>${esc(t("title"))}</strong><button type="button" class="art-icon-btn" data-cmd="close" aria-label="${esc(ui.t("ART.Close"))}">${icon("xmark")}</button></header>
      <div class="art-page-body"><article><div class="art-page-type">${ui.uFeatureIcon(st)} ${facts.map(esc).join(" · ")}</div>
        ${summary}${article}${mode === "view" && !page && !lead && b.isGM ? `<p class="art-page-empty">${esc(t("empty"))}</p>` : ""}</article>
      <aside>${ready&&ui.life?'<div class="al-row">'+button("activity","Дела и хроника")+(page||b.isGM?button("board","Доска"):"")+'</div>':""}${section(ui.t("ART.Obj.levels"), `<div class="art-chiprow">${chips || esc(t("noChips"))}</div>`)}
        ${section(t("links"), [...out].map(([to, role]) => related(to, role)).join(""))}
        ${section(t("backlinks"), [...incoming].map(from => related(from)).join(""))}
        ${edit ? `<p>${esc(t("hint"))}</p>` : ""}
        ${b.isGM && (page || edit) && globalThis.foundry?.applications.apps.DocumentOwnershipConfig ? `<p>${esc(t("private"))}</p>` : ""}
      </aside></div><footer>${actions}</footer>`;
    draggable(dialog, find("header"));
    ui._bind(find(".art-chiprow"));
    if (mode !== "view") find("aside").inert = true;
    if (mode === "view" && page) {
      enrichArticle(text, page, atlas, s.states).then(html => {
        if (seq === revision && dialog.open) find(".art-article-text").innerHTML = html;
      }).catch(warn);
    }
    if (edit) {
      const Editor = globalThis.foundry?.applications.elements?.HTMLProseMirrorElement;
      const editor = Editor ? Editor.create({ name:"text.content", value:contentOf(page), toggled:false, collaborate:false, height:300 })
        : document.createElement("textarea");
      if (!Editor) { editor.value = contentOf(page); editor.rows = 10; }
      find(".art-page-editor").append(editor);
      const search = find(".art-link-search"), choices = find(".art-link-options");
      search.oninput = () => {
        const q = search.value.toLowerCase().trim();
        choices.innerHTML = q ? [...s.states.values()].filter(x => x.id !== id && atlas.pages.get(x.id) && x.name.toLowerCase().includes(q))
          .slice(0,8).map(x => related(x.id, x.system.geometry?.cell?.join(":") || x.id.slice(-5))).join("") : "";
      };
    }
    last = { page, st, raw:contentOf(page), lead, user:b.userId };
  }

  async function save() {
    const st = s.states.get(id), page = articlesOf(atlas).get(id);
    if (!st || atlas !== b.atlas || b.userId !== last.user) throw Error(t("stale"));
    if (mode === "suggest") {
      const text = find(".art-proposal").value.trim();
      if (!text) return;
      await suggestArticle(st, text, t("proposal"));
      b.notify("info", t("sent"));
    } else {
      if (page !== last.page || contentOf(page) !== last.raw || (!b.isGM && !page?.isOwner)) throw Error(t("stale"));
      const raw = find(".art-page-editor").firstElementChild.value;
      if (typeof raw !== "string") throw Error(t("stale"));
      const content = compileLinks(raw, atlas, s.states, t("unknown"));
      const name = find(".art-page-name")?.value.trim() || st.name;
      const desc = find(".art-page-desc")?.value;
      const update = b.isGM && (name !== last.st.name || desc !== last.lead);
      if (update && (last.st.name !== st.name || last.st.text !== st.text)) throw Error(t("stale"));
      const next = update ? { ...st, name, text:desc === last.lead ? st.text : esc(desc) } : st;
      if ((!page && content.trim() && content !== "<p></p>") || (page && (content !== last.raw || (update && page.name !== name))))
        await saveArticle(atlas, next, page, content, t("book") + " · " + atlas.name, t("stale"));
      if (update) {
        await s.flush();
        const current = s.states.get(id);
        if (!current || current.name !== st.name || current.text !== st.text ||
            !await s._commit([{ action:"update", id, state:{ ...current, name, text:next.text } }])) throw Error(t("partial"));
      }
    }
    mode = "view";
    render();
  }

  dialog.onclick = async ev => {
    const el = ev.target.closest("[data-cmd],[data-article-id]");
    if (!el || busy || (el.closest(".art-article-text") && !el.matches("a[data-article-id]"))) return;
    ev.preventDefault();
    const target = el.dataset.articleId;
    if (target && s.states.has(target)) {
      if (mode === "edit" && el.closest(".art-link-options")) {
        const editor = find(".art-page-editor").firstElementChild;
        const ref = `[[#${target}]]`;
        if (editor instanceof HTMLTextAreaElement) editor.setRangeText(ref, editor.selectionStart, editor.selectionEnd, "end");
        else {
          const input = editor.querySelector('[contenteditable="true"]');
          if (!input) return;
          input.focus();
          if (!document.execCommand("insertText", false, ref)) return warn(Error(t("unknown")));
        }
        find(".art-link-options").replaceChildren();
        find(".art-link-search").value = "";
      } else if (mode === "view") { history.push(id); id = target; render(); }
      return;
    }
    try {
      switch (el.dataset.cmd) {
        case "activity": activity(ui,id);break;
        case "board": await showBoard(ui,id);break;
        case "close": if (leave()) dialog.close(); break;
        case "back": id = history.pop(); render(); break;
        case "native": await last.page.parent.sheet.render({force:true, pageId:last.page.id}); break;
        case "access": await new foundry.applications.apps.DocumentOwnershipConfig({document:last.page}).render({force:true}); break;
        case "cancel": mode = "view"; render(); break;
        case "edit": case "suggest": mode = el.dataset.cmd; render(); break;
        case "save": busy = true; el.disabled = true; await save(); break;
      }
    } catch (err) { warn(err); }
    finally { busy = false; el.disabled = false; }
  };
  dialog.refreshArticle = () => {
    if (!dialog.open || busy) return;
    if (atlas !== b.atlas || !s.states.has(id) || last.user !== b.userId) return dialog.close();
    if (mode === "view") render();
    else if (mode === "edit" && !b.isGM && !articlesOf(atlas).get(id)?.isOwner) dialog.close();
  };
  const top = Math.max(101, ...Array.from(document.querySelectorAll(".application"), el => parseInt(getComputedStyle(el).zIndex) || 0));
  dialog.style.zIndex = String(top + 1);
  document.body.append(dialog);
  render();
  dialog.show();
}
