import { iconPath } from "./icons.mjs";
import { baseEntry } from "./builtin-names.mjs";

/**
 * Базовые статусы меток и базовые аспекты. Свои статусы (с уровнем и без) остаются как были.
 * key связывает статус с базовым: по нему берётся значок. Чистый код без Foundry.
 */

// A status is a condition. An aspect combines conditions that can coexist.
function condition(key, name, image, description, max = 0) {
  return { key, name, icon: iconPath(image), description, ...(max ? { value: 1, max } : {}) };
}
function set(group, color, list) {
  return list.map(entry => ({ ...entry, group, color }));
}
function aspect(key, name, icon, description, first, second) {
  return { key, name, icon: iconPath(icon), description, group: "Аспекты мира", statuses: [first, second] };
}
export const BASE_STATUSES = [
  { key: "siege", name: "Осаждён", icon: "shield-halved" },
  { key: "ruined", name: "Разрушен", icon: "house-crack" },
  { key: "fire", name: "Горит", icon: "fire" },
  { key: "plague", name: "Чума", icon: "biohazard" },
  { key: "revolt", name: "Восстание", icon: "hand-fist" },
  { key: "blockade", name: "Блокада", icon: "ban" },
  { key: "abandoned", name: "Заброшен", icon: "ghost" },
  { key: "protected", name: "Под защитой", icon: "shield" },
  { key: "building", name: "Строится", icon: "trowel-bricks", level: true },
  { key: "digging", name: "Раскопки", icon: "person-digging", level: true },
  ...set("Жизнь поселений", "#cbab62", [
    condition("famine", "Голод", "wheat", "От нехватки припасов до полного истощения запасов.", 4),
    condition("plenty", "Изобилие", "fruit-tree", "Местные жители могут снабжать соседей.", 3),
    condition("refuge", "Приток беженцев", "camping-tent", "Здесь ищут кров переселенцы из других земель.", 3),
    condition("quarantine", "Карантин", "plague-doctor-profile", "Проход ограничен до снятия карантина."),
    condition("resettle", "Заселение", "house", "Первые дворы, постоянный посёлок, освоенные окрестности.", 3),
    condition("recovery", "Восстановление", "hammer-nails", "Идёт ремонт после разрушений.", 5)
  ]),
  ...set("Власть и вера", "#ca8279", [
    condition("autonomy", "Самоуправление", "scales", "Местные решения принимает община."),
    condition("tributary-state", "Платит дань", "two-coins", "Укажите получателя дани в описании."),
    condition("succession", "Спор о наследстве", "crown", "Несколько претендентов оспаривают власть.", 3),
    condition("accord", "Союзный договор", "scroll-quill", "Действуют взаимные обязательства сторон."),
    condition("pilgrimage", "Паломничество", "star-altar", "Сюда стекаются паломники.", 3),
    condition("schism", "Раскол", "holy-symbol", "Общины расходятся в толковании веры.", 4)
  ]),
  ...set("Пути и обмен", "#72b7cd", [
    condition("toll", "Взимается пошлина", "coins", "За проход или переправу взимают плату."),
    condition("closed", "Проход закрыт", "tower-flag", "Путь временно недоступен."),
    condition("impassable", "Распутица", "swamp", "Грунт размыт, проезд затруднён.", 3),
    condition("patrol", "Под охраной", "guards", "Путь регулярно патрулируют."),
    condition("fair", "Ярмарка", "shop", "Временное место обмена товарами."),
    condition("depleted", "Истощение запасов", "mining", "Последняя ступень означает исчерпание месторождения.", 5)
  ]),
  ...set("Стихии и чары", "#9d98da", [
    condition("high-water", "Половодье", "flood", "Вода выходит из берегов.", 3),
    condition("frost", "Заморозки", "snowflake-1", "Мороз угрожает посевам.", 3),
    condition("ash", "Пеплопад", "volcano", "Пепел оседает на земле и воде.", 4),
    condition("blessing", "Благословение", "ankh", "Здесь действует покровительство божества."),
    condition("curse", "Проклятие", "death-skull", "Влияние проклятия постепенно усиливается.", 5),
    condition("veiled", "Скрыто маревом", "magic-swirl", "Путники теряют ориентиры в мареве.")
  ])
];

/** Базовые аспекты со своими статусами. */
export const BASE_ASPECTS = [
  {
    key: "hvon", name: "Ассимилированный Хвонами", icon: "eye",
    statuses: [
      { key: "hvon-learned", name: "Изучившие Хвонов", icon: "book-open", value: 0, max: 3 },
      { key: "haze-learned", name: "Изучившие марево", icon: "smog" }
    ]
  },
  aspect("port", "Вольная гавань", "harbor-dock", "Открытый порт с правом свободного обмена.",
    condition("port-berth", "Свободный причал", "wooden-pier", "Суда могут причаливать без разрешения."),
    condition("port-trade", "Заморский обмен", "galleon", "Объём торговли с дальними землями.", 5)),
  aspect("crossroads", "Торговый узел", "trade", "На перекрёстке сходятся караваны.",
    condition("inns", "Постоялые дворы", "tavern-sign", "Вместимость дворов.", 3),
    condition("caravans", "Караванное сообщение", "caravan", "Частота прибытия караванов.", 4)),
  aspect("breadbasket", "Житница", "barn", "Зерновой район с собственными хранилищами.",
    condition("harvest", "Урожайность", "wheat", "Объём урожая в этом сезоне.", 5),
    condition("granary", "Общинные амбары", "barn", "Запас зерна на зиму.", 4)),
  aspect("guild", "Ремесленная гильдия", "hammer-nails", "Мастера делятся знаниями и берут учеников.",
    condition("workshops", "Работа мастерских", "spinning-wheel", "Число действующих мастерских.", 4),
    condition("apprentice", "Обучение подмастерьев", "bookshelf", "Подготовка нового поколения мастеров.", 3)),
  aspect("frontier", "Пограничная земля", "watchtower", "Удалённый рубеж со своими дозорами.",
    condition("watch", "Дозорная служба", "watchtower", "Охват территории дозорами.", 3),
    condition("checkpoint", "Проверка путников", "guards", "На переходах проверяют документы.")),
  aspect("sacred", "Священная земля", "greek-temple", "Сюда приходят за ответами богов.",
    condition("offerings", "Подношения", "star-altar", "Накопленные дары.", 5),
    condition("rites", "Обрядовый запрет", "totem", "Для входа нужен местный обряд.")),
  aspect("oracle", "Оракул", "crystal-ball", "Место, где толкуют знамения.",
    condition("omens", "Ясность знамений", "rune-stone", "Насколько легко прочесть предсказание.", 3),
    condition("visions", "Вещие сны", "book-aura", "Посетители видят пророческие сны.")),
  aspect("gate", "Врата миров", "magic-portal", "Здесь сходятся пути между мирами.",
    condition("resonance", "Резонанс врат", "magic-swirl", "Сила связи с другим миром.", 5),
    condition("seal", "Печать врат", "rune-stone", "Прочность магической печати.", 3)),
  aspect("wild", "Заповедный край", "tree-face", "Земля, где природа взята под защиту.",
    condition("groves", "Возрождение рощ", "sprout", "Стадия восстановления леса.", 4),
    condition("herds", "Возвращение стад", "deer", "Насколько часто встречаются стада.", 3)),
  aspect("lost", "Забытая цивилизация", "ancient-ruins", "Находки раскрывают историю древнего народа.",
    condition("survey", "Обследование руин", "ancient-ruins", "Доля изученного комплекса.", 5),
    condition("scripts", "Расшифровка письмен", "scroll-unfurled", "Прогресс чтения древних текстов.", 4)),
  aspect("waterway", "Судоходная река", "sailboat", "На реке работают перевозчики и лоцманы.",
    condition("pilots", "Лоцманская служба", "lighthouse", "Опасные места отмечены лоцманами."),
    condition("passage", "Глубина фарватера", "sailboat", "От мелких лодок до больших судов.", 3))
];

const ALL = [...BASE_STATUSES, ...BASE_ASPECTS, ...BASE_ASPECTS.flatMap(a => a.statuses)];

/** Значок статуса: у базового — свой, у своего — по словам в названии, иначе кружок. */
export function statusIcon(status) {
  const s = typeof status === "string" ? { name: status } : (status ?? {});
  const base = s.key ? ALL.find(x => x.key === s.key) : ALL.find(x => x.name.toLowerCase() === String(s.name ?? "").trim().toLowerCase());
  if ( base?.icon ) return base.icon;
  const n = String(s.name ?? "").toLowerCase();
  const words = [["осад", "shield-halved"], ["разруш", "house-crack"], ["гор", "fire"], ["пожар", "fire"], ["чум", "biohazard"],
    ["восстан", "hand-fist"], ["бунт", "hand-fist"], ["блокад", "ban"], ["заброш", "ghost"], ["защит", "shield"],
    ["стро", "trowel-bricks"], ["раскоп", "person-digging"], ["изуч", "book-open"], ["марев", "smog"], ["голод", "wheat-awn-circle-exclamation"]];
  return words.find(([k]) => n.includes(k))?.[1] ?? "circle-dot";
}

/** Новый статус по базовому: уровень 1 у статусов с уровнем. */
export function baseStatus(key, newId) {
  const found = [...BASE_STATUSES, ...BASE_ASPECTS.flatMap(a => a.statuses)].find(x => x.key === key);
  if ( !found ) return null;
  const b = baseEntry(found);
  return { id: newId(), key: b.key, name: b.name, icon: b.icon, value: b.level ? 1 : (b.value ?? null), max: b.max ?? null };
}

/** Новый аспект по базовому вместе с его статусами. */
export function baseAspect(key, newId) {
  const found = BASE_ASPECTS.find(x => x.key === key);
  if ( !found ) return null;
  const b = baseEntry(found);
  return {
    id: newId(), key: b.key, name: b.name, description: b.description ?? "", icon: b.icon, value: null, max: null,
    statuses: b.statuses.map(s => ({ id: newId(), key: s.key, name: s.name, icon: s.icon, value: s.value ?? null, max: s.max ?? null }))
  };
}
