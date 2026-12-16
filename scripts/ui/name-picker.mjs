import { cultures, defaultCulture, nameTarget, suggestNames } from "../gen/names.mjs";
import { esc } from "./dom.mjs";

// One open panel per UI. No document changes until the user picks a suggestion.
export class NamePicker {
  constructor(ui) {
    this.ui = ui;
    this.favorites = new Set();
    this.preferences = new Map();
    const game = globalThis.game;
    this.key = "artarius.names." + (game?.world?.id ?? "local") + "." + (game?.user?.id ?? "local");
    try {
      const names = JSON.parse(localStorage.getItem(this.key));
      if (Array.isArray(names)) this.favorites = new Set(names.filter(n => typeof n === "string"));
    } catch { /* Private window: keep favorites for this session. */ }
  }

  field(label, input, kind, type, id = "new", range = null) {
    const target = nameTarget(kind, type, !!range);
    const key = [globalThis.canvas?.scene?.id, kind, type, id, range].join(":");
    const open = this.active?.key === key;
    const title = esc(this.ui.t("ART.Names.roll"));
    return `<div class="art-field art-names" data-names="${esc(key)}" data-target="${target}">
      <span>${esc(label)}</span><div class="art-name-line">${input}
      <button type="button" class="art-d20" data-action="namesRoll" aria-expanded="${open}" aria-label="${title}" title="${title}">20</button></div>
      ${open ? this.panel() : ""}</div>`;
  }

  panel() {
    const { culture, choices, previous, saved } = this.active;
    const t = key => esc(this.ui.t("ART.Names." + key));
    const list = saved ? [...this.favorites] : choices;
    const row = name => {
      const favorite = this.favorites.has(name);
      return `<div class="art-name-line"><button type="button" class="art-btn" data-action="namesPick" data-name="${esc(name)}">${esc(name)}</button>
        <button type="button" class="art-btn" data-action="namesStar" data-name="${esc(name)}" aria-pressed="${favorite}" aria-label="${t("saved")} · ${esc(name)}">${favorite ? "★" : "☆"}</button></div>`;
    };
    return `<div class="art-name-panel">
      <div class="art-name-line"><select data-change="namesCulture" aria-label="${t("culture")}">
        ${cultures.map(c => `<option value="${c}"${culture === c ? " selected" : ""}>${t(c)}</option>`).join("")}</select>
        <button type="button" class="art-btn" data-action="namesClose" aria-label="${t("close")}">×</button></div>
      <div class="art-name-list">${list.map(row).join("") || t("empty")}</div>
      <div class="art-name-tools">
        <button type="button" class="art-btn" data-action="namesRoll">${t("more")}</button>
        <button type="button" class="art-btn" data-action="namesSaved" aria-pressed="${saved}">★ ${t(saved ? "choices" : "saved")}</button>
        <button type="button" class="art-btn" data-action="namesUndo" ${previous.length ? "" : "disabled"}>↶ ${t("undo")}</button>
      </div></div>`;
  }

  handle(el, action) {
    const field = el.closest("[data-names]");
    const panel = field.closest(".art-panel");
    const { names: key, target } = field.dataset;
    const input = field.querySelector("input");
    const studio = this.ui.studio;
    if (action === "close") {
      this.active = null;
      this.ui.render();
      return;
    }
    if (this.active?.key !== key) {
      this.active = { key, culture: this.preferences.get(target) ?? defaultCulture(target),
        previous: [], recent: [], choices: [], saved: false };
    }
    const p = this.active;
    if (action === "culture" && cultures.includes(el.value)) {
      p.culture = el.value;
      this.preferences.set(target, p.culture);
    }
    if (action === "roll" || action === "culture") {
      const used = [input.value];
      for (const st of studio.states.values()) {
        used.push(st.name);
        for (const part of st.system.geometry?.segments ?? []) used.push(part.name);
      }
      p.saved = false;
      p.choices = suggestNames(target, p.culture, used, p.recent);
      p.recent = [...p.recent, ...p.choices].slice(-20);
    } else if (action === "saved") {
      p.saved = !p.saved;
    } else if (action === "star") {
      const name = el.dataset.name;
      if (!this.favorites.delete(name)) this.favorites.add(name);
      try { localStorage.setItem(this.key, JSON.stringify([...this.favorites])); } catch { /* Session only. */ }
    } else if (action === "pick" || action === "undo") {
      if (action === "undo" && !p.previous.length) return;
      if (action === "pick" && input.value !== el.dataset.name) p.previous.push(input.value);
      input.value = action === "undo" ? p.previous.pop() : el.dataset.name;
      // Use the ordinary manual-input path, including player drafts and segment ranges.
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    this.ui.render();
    // Rerendering a form for a different reason must not roll the die again.
    if (action === "roll" || action === "culture") {
      panel?.querySelector(`[data-names="${CSS.escape(key)}"] .art-d20`)?.classList.add("art-rolling");
    }
  }
}
