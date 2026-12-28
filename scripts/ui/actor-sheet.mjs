import { mountFrame } from "./gaze-frame.mjs";

// Vitruvium 0.3 keeps both views mounted. In 0.2.5 StatsWindow is a separate application.
const SHEETS = ".vitruvium.vitruvium-sheet, .vitruvium.vitruvium-stats";
const KEYS = ["physique", "movement", "attention", "thinking", "influence", "will"];

export function decorateCharacterSheet(sheet, html) {
  if (game.system?.id !== "vitruvium") return;
  const actor = sheet.actor ?? sheet.document;
  if (!["character","npc"].includes(actor?.type) || (actor.documentName && actor.documentName !== "Actor")) return;
  // V2 can render a part of an already mounted sheet. A form itself is
  // array-like too: only unwrap [0] on a non-element wrapper.
  const element = node => node?.matches ? node : node?.[0];
  const from = node => element(node)?.closest?.(SHEETS) ?? element(node)?.querySelector?.(SHEETS);
  const native = element(sheet.element) ?? element(html);
  const root = from(sheet.element) ?? from(html) ??
    native?.closest?.(".application:has(.v-char-roll,.v-brief-card)");
  if (!root || (!root.matches(".actor,.type-character,.type-npc,.vitruvium-stats") && !root.querySelector(".v-char-roll,.v-brief-card"))) return;

  root.classList.add("artarius-actor");
  // In newer versions the system swaps the theme on <body>, including for open windows.
  root.classList.toggle("artarius-legacy", !CONFIG.VITRUVIUM?.themes);
  if (actor.type === "character" || root.querySelector(".v-char-roll,.v-brief-card")) mountFrame(root,sheet);
  const axes = root.querySelectorAll(".v-radar-axis[data-tooltip]");
  for (const key of KEYS) {
    const hint = game.i18n.localize(`VMAP.CharacterHint.${key}`);
    const attr = `[data-characteristic="${key}"]`;
    for (const button of root.querySelectorAll(`.v-char${attr} .v-char-roll, .v-brief-card${attr}`)) {
      if (button.dataset.tooltip !== hint) button.dataset.tooltip = hint;
      if (button.getAttribute("aria-description") !== hint) button.setAttribute("aria-description", hint);
    }
    // Radar axes have no data-characteristic. Keep the name on these icon-only targets.
    const name = game.i18n.localize(`VITRUVIUM.Char.${key}`);
    for (const axis of axes) {
      if (axis.dataset.tooltip === name) axis.dataset.tooltip = `${name} — ${hint}`;
    }
  }
}
