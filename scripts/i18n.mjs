/** Тексты из lang/*.json для кода без студии. Без Foundry (тесты) возвращают сам ключ. */
const i18n = () => globalThis.game?.i18n;

export const L = (key, data) => (!i18n() ? key : data ? i18n().format(key, data) : i18n().localize(key));

/** Дата и время на языке пользователя. */
export const dateTime = ms => new Date(ms).toLocaleString(i18n()?.lang);
export const dateOnly = ms => new Date(ms).toLocaleDateString(i18n()?.lang);
