// Vitruvium 0.3 keeps both views mounted. In 0.2.5 StatsWindow is a separate application.
const SHEETS = ".vitruvium.vitruvium-sheet.actor, .vitruvium.vitruvium-stats";
const KEYS = ["physique", "movement", "attention", "thinking", "influence", "will"];

export function decorateCharacterSheet(sheet, html) {
  if (game.system?.id !== "vitruvium") return;
  const root = sheet.element ?? (html?.matches ? html : html?.[0]);
  if (!root?.matches?.(SHEETS) || (sheet.actor ?? sheet.document)?.type !== "character") return;

  root.classList.add("artarius-actor");
  // In newer versions the system swaps the theme on <body>, including for open windows.
  root.classList.toggle("artarius-legacy", !CONFIG.VITRUVIUM?.themes);
  const axes = root.querySelectorAll(".v-radar-axis[data-tooltip]");
  for (const key of KEYS) {
    const hint = game.i18n.localize(`VMAP.CharacterHint.${key}`);
    const attr = `[data-characteristic="${key}"]`;
    for (const button of root.querySelectorAll(`.v-char${attr} .v-char-roll, .v-brief-card${attr}`)) {
      button.dataset.tooltip = hint;
      button.setAttribute("aria-description", hint);
    }
    // Radar axes have no data-characteristic. Keep the name on these icon-only targets.
    const name = game.i18n.localize(`VITRUVIUM.Char.${key}`);
    for (const axis of axes) {
      if (axis.dataset.tooltip === name) axis.dataset.tooltip = `${name} — ${hint}`;
    }
  }
}
