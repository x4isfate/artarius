import { mountFrame } from "./gaze-frame.mjs";
import { activity } from "./life.mjs";
import { instanceFields } from "./review.mjs";
import { mountNotes } from "./notes.mjs";
import { esc, icon } from "./dom.mjs";
import { L } from "../i18n.mjs";
import { raise } from "./layering.mjs";
import { events } from "../data/chronicle.mjs";
import { canSee } from "../data/access.mjs";
import { diffOf } from "../review/describe.mjs";
import { activityCell, zoneCells, layerIdOf } from "../data/world.mjs";
import { articlesOf, articleLinks, compileLinks, contentOf, enrichArticle, readableContent, saveArticle } from "../data/articles.mjs";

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

export function openArticle(ui, start, cell = null) {
  const s = ui.studio, b = ui.backend, atlas = b.atlas;
  const plan=b.plans?.active;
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
    if(e.key==="Enter" && e.target.matches("a[data-article-id]")){
      e.preventDefault();
      if(!e.repeat)e.target.click();
      return;
    }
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
    if (plan!==b.plans?.active || !st || atlas !== b.atlas) return dialog.close();
    dialog.dataset.id = id;
    const seq = ++revision, sys = st.system, data = articlesOf(atlas);
    const page = data.get(id), canWrite = !plan && (b.isGM || !!page?.isOwner);
    if(mode==="edit"&&!canWrite)return dialog.close();
    const origin=id===start?cell:null;
    const pin=b.isGM && sys.kind!=="object" && activityCell(st,origin,s.grid);
    const recent=ui.life?events(atlas).filter(e=>e.id===id).slice(0,3):[];
    const tools=mode==="view"&&ui.life;
    const glyph=(key,label,g)=>`<button type="button" class="art-btn" title="${esc(label)}" aria-label="${esc(label)}" data-cmd="${key}">${icon(g)}</button>`;
    const pending=tools&&!b.isGM&&[...b.draftOps(),...b.myClaims().filter(c=>c.sceneId===b.sceneId&&["pending","check","rolled"].includes(c.status)).flatMap(c=>c.ops)].find(o=>o.id===id);
    const base=pending&&b.atlasStates().get(id);
    const compare=base && canSee(base,b.userId,false,b.myActorIds(),s.layerTypes) ? diffOf(pending,new Map([[id,base]]),ui._describeCtx()) : [];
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
      : suggest ? `<label>Название<input class="art-page-name" value="${esc(st.name)}"></label>
        <label>Описание<textarea rows="5" class="art-proposal">${esc(ui.objectText(st))}</textarea></label>` : '<div class="art-article-text"></div>';
    const actions = mode !== "view"
      ? button("cancel", t("cancel")) + button("save", plan ? "Сохранить в плане" : suggest && !b.isGM ? t("send") : ui.t("ART.Save"), "check", true)
      : (!plan && b.isGM && page?.parent.sheet ? button("native", t("native"), "book-open") : "")
        + (!plan && page && b.isGM && globalThis.foundry?.applications.apps.DocumentOwnershipConfig ? button("access", t("access"), "users") : "")
        + (!ready ? esc(t("draft")) : tools ? "" : button(canWrite?"edit":"suggest",canWrite?t("edit"):t("propose"),"pen"));
    const lead = ui.objectText(st);
    const summary = edit && canWrite ? `<label>${esc(ui.t("VMAP.Feature.name"))}<input class="art-page-name" value="${esc(st.name)}"></label>
      <label>${esc(ui.t("ART.Obj.details"))}<textarea class="art-page-desc" rows="2" ${/<[^>]*>/.test(st.text) ? "readonly" : ""}>${esc(lead)}</textarea></label>`
      : `<h2>${esc(st.name)}</h2><p class="art-page-lead">${esc(lead)}</p>`;
    dialog.innerHTML = `<header>${history.length && mode === "view" ? button("back", t("back"), "arrow-left") : ""}
        ${tools?`<button type="button" data-cmd="star" class="art-btn ax-star" title="${esc(L("ART.Life.favorites"))}" aria-pressed="${ui.life.favorites().has(id)}">${ui.life.favorites().has(id)?"★":"☆"}</button>`:""}<strong>${esc(t("title"))}</strong>
        ${tools?glyph("gear",L("ART.Life.gear"),"gear")+(ready?glyph(canWrite?"edit":"suggest",L(canWrite?"ART.Life.editArticle":"ART.Life.suggest"),"feather-pointed"):""):""}<button type="button" class="art-icon-btn" data-cmd="close" aria-label="${esc(ui.t("ART.Close"))}">${icon("xmark")}</button></header>
      <div class="art-page-body"><article><div class="art-page-type">
        <button type="button" class="ar-emblem" aria-label="Изменить значок объекта" data-cmd="emblem" ${mode!=="view"?"disabled":""}>${ui.uFeatureIcon(st)}</button>
        ${facts.map(esc).join(" · ")} ${mode==="view"?button("fields","Изменить объект","pen"):""}</div>
        ${suggest?"":summary}${!plan&&ready&&mode==="view"?'<section class="ar-notes"></section>':""}${article}${suggest||edit?'<div class="ar-instance"></div>':""}${mode === "view" && !page && !lead && b.isGM ? `<p class="art-page-empty">${esc(t("empty"))}</p>` : ""}</article>
      <aside>${ready&&ui.life?'<div class="al-row">'+button("activity",L("ART.Life.historyShort"))+(pin&&!plan?button("pin",L("ART.Life.mapPoint")):"")+'</div>':""}${section(ui.t("ART.Obj.levels"), `${tools?button("add","+ "+L("ART.Aspect.add")):""}<div class="art-chiprow">${chips || esc(t("noChips"))}</div>`)}
        ${section(t("links"), [...out].map(([to, role]) => related(to, role)).join(""))}
        ${section(L("ART.Life.recent"),recent.map(e=>`<p>${e.round} · ${esc(e.what)}</p>`).join(""))}
        ${section(t("backlinks"), [...incoming].map(from => related(from)).join(""))}
        ${edit ? `<p>${esc(t("hint"))}</p>` : ""}
        ${b.isGM && (page || edit) && globalThis.foundry?.applications.apps.DocumentOwnershipConfig ? `<p>${esc(t("private"))}</p>` : ""}
      </aside></div><footer>${actions}${compare.length?`<label class="ax-compare">${esc(L("ART.Life.myClaim"))}<input type="range" min="0" max="100" value="0" aria-label="${esc(L("ART.Life.compare"))}">${esc(L("ART.Life.worldNow"))}</label>`:""}</footer>`;
    dialog.classList.toggle("ax-proposal",!!compare.length);
    if(compare.length){
      const range=find(".ax-compare input");
      const values=(before,after)=>`<span>${esc(before)||"—"}</span><span class="ax-diff">${esc(after)||"—"}</span>`;
      const extra=[];
      for(const row of compare){
        const el=row.key==="name"?find("article h2"):row.key==="text"?find(".art-page-lead"):null;
        if(!el||!pending.state){extra.push(row);continue}
        el.classList.add("ax-values");
        el.innerHTML=row.key==="name"?values(base.name,pending.state.name):values(ui.objectText(base),ui.objectText(pending.state));
      }
      if(extra.length){
        const pane=document.createElement("section");
        pane.className="ax-changes";
        pane.innerHTML=extra.map(r=>`<div><b>${esc(r.label)}</b><div class="ax-values">${values(r.before,r.after)}</div></div>`).join("");
        find(".art-page-lead").after(pane);
      }
      const differences=dialog.querySelectorAll(".ax-diff");
      range.oninput=()=>{
        const world=Number(range.value);
        dialog.style.setProperty("--ax-world",world+"%");
        dialog.style.setProperty("--ax-glass",String(1-world/100));
        range.setAttribute("aria-valuetext",world===100?L("ART.Life.worldNow"):world===0?L("ART.Life.myClaim"):`${L("ART.Life.worldNow")} ${world}%`);
        for(const el of differences){
          el.setAttribute("aria-hidden",String(world===100));
          el.previousElementSibling.setAttribute("aria-hidden",String(world===0));
        }
      };
      range.oninput();
    }
    if(dialog.open)mountFrame(dialog);
    draggable(dialog, find("header"));
    dialog.refreshNotes=find(".ar-notes")?mountNotes(find(".ar-notes"),b.sceneId,id):null;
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
    last = { page, st, raw:contentOf(page), lead, user:b.userId,
      appearance:suggest||edit?instanceFields(ui,find(".ar-instance"),st):null };
  }

  async function save() {
    const st = s.states.get(id), page = articlesOf(atlas).get(id);
    if (plan!==b.plans?.active || !st || atlas !== b.atlas || b.userId !== last.user) throw Error(t("stale"));
    if (mode === "suggest") {
      const text = find(".art-proposal").value.trim();
      const name=find(".art-page-name").value.trim();
      if(!name)throw Error("Укажите название.");
      await s.flush();
      const current=s.states.get(id);
      if(atlas!==b.atlas||last.user!==b.userId||JSON.stringify(last.st)!==JSON.stringify(current))throw Error(t("stale"));
      const next={...current,name,text:text===last.lead?current.text:esc(text).replaceAll("\n","<br>"),
        system:{...current.system,style:last.appearance}};
      if(JSON.stringify(next)===JSON.stringify(current)){mode="view";return render()}
      if(!await s._commit([{id,action:"update",state:next}]))return;
      if(plan){mode="view";return render()}
      const ops=b.draftOps();
      if(!b.isGM){
        if(ops.length===1&&ops[0].id===id)await b.submitDraft({title:"Правка · "+name});
        b.notify("info",L(ops.some(o=>o.id!==id)?"ART.Life.draftKept":"ART.Life.claimSaved"));
      }
    } else {
      if (page !== last.page || contentOf(page) !== last.raw || (!b.isGM && !page?.isOwner)) throw Error(t("stale"));
      const raw = find(".art-page-editor").firstElementChild.value;
      if (typeof raw !== "string") throw Error(t("stale"));
      const content = compileLinks(raw, atlas, s.states, t("unknown"));
      const name = find(".art-page-name")?.value.trim() || st.name;
      const desc = find(".art-page-desc")?.value;
      const update = name !== last.st.name || desc !== last.lead || JSON.stringify(last.appearance)!==JSON.stringify(last.st.system.style??{});
      if (update && JSON.stringify(last.st)!==JSON.stringify(st)) throw Error(t("stale"));
      const next = update ? { ...st, name, text:desc === last.lead ? st.text : esc(desc) } : st;
      if ((!page && content.trim() && content !== "<p></p>") || (page && (content !== last.raw || (b.isGM && update && page.name !== name))))
        {
          await saveArticle(atlas, next, page, content, t("book") + " · " + atlas.name, t("stale"));
        }
      if (update) {
        await s.flush();
        const current = s.states.get(id);
        if (!current || JSON.stringify(current)!==JSON.stringify(st) || (!b.isGM&&!articlesOf(atlas).get(id)?.isOwner) ||
            !await s._commit([{ action:"update", id, state:{ ...current, name, text:next.text,system:{...current.system,style:last.appearance} } }])) throw Error(t("partial"));
        if(!b.isGM){
          const ops=b.draftOps();
          if(ops.length===1&&ops[0].id===id)await b.submitDraft({title:"Правка · "+name});
          b.notify("info",L(ops.some(o=>o.id!==id)?"ART.Life.draftKept":"ART.Life.claimSaved"));
        }
      }
    }
    mode = "view";
    render();
  }

  dialog.onclick = async ev => {
    const el = ev.target.closest("[data-cmd],[data-article-id]");
    if (el?.matches("a[data-article-id]")) {
      ev.preventDefault();
      ev.stopPropagation();
    }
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
      } else if (mode === "view") { history.push(id); id = target; render(); ui.life?.markRead(id); }
      return;
    }
    try {
      switch (el.dataset.cmd) {
        case "star": ui.life.star(id);render();break;
        case "pin": if(plan)return;ui.life.pins(last.st,id===start?cell:null);break;
        case "gear": {
          const pos=s.pointOf(last.st),at=id===start&&cell?cell:pos?s.grid.cellAt(pos):null;
          dialog.close();
          // Зона без гексов на карте не лежит: её правка открывается в списке окна «Зоны».
          if(at){s.openMarkCard(id,at);s.editItem(id)}else ui.editInList(id);
          break;
        }
        case "add": ui.life.addStatus(id);break;
        case "activity": activity(ui,id,id===start?cell:null);break;
        case "close": if (leave()) dialog.close(); break;
        case "back": id = history.pop(); render(); ui.life?.markRead(id); break;
        case "native": await last.page.parent.sheet.render({force:true, pageId:last.page.id}); break;
        case "access": await new foundry.applications.apps.DocumentOwnershipConfig({document:last.page}).render({force:true}); break;
        case "cancel": mode = "view"; render(); break;
        case "fields": case "emblem":
          mode=!plan&&(articlesOf(atlas).get(id)?.isOwner||b.isGM)?"edit":"suggest";render();
          if(el.dataset.cmd==="emblem")find(".ar-instance details").open=true;
          break;
        case "edit": case "suggest": mode = plan?"suggest":el.dataset.cmd; render(); break;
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
  document.body.append(dialog);
  raise(dialog);
  // Как у окон Foundry: щелчок или фокус поднимает страницу над остальными окнами.
  for (const type of ["pointerdown", "focusin"]) dialog.addEventListener(type, () => raise(dialog), true);
  render();
  dialog.show();mountFrame(dialog);
  ui.life?.markRead(id);
}
