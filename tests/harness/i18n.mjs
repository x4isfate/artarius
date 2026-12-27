// Тексты из lang/ru.json для тестов кода, который берёт их из game.i18n.
import { readFileSync } from "node:fs";

const lang = JSON.parse(readFileSync(new URL("../../lang/ru.json", import.meta.url), "utf8"));
const localize = key => key.split(".").reduce((o, k) => o?.[k], lang) ?? key;

globalThis.game ??= {};
game.i18n = { lang: "ru", localize, format: (key, data = {}) => localize(key).replace(/\{(\w+)\}/g, (m, k) => data[k] ?? m) };
