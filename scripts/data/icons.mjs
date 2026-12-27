/**
 * Встроенные значки меток: подборка из game-icons.net (CC BY 3.0, авторы в assets/icons/CREDITS.md).
 * Все значки белые, Foundry красит их цветом типа. Свои картинки берутся через FilePicker.
 * Чистый код без Foundry.
 */

import { inRussian } from "./builtin-names.mjs";

export const ICON_ROOT = "modules/artarius/assets/icons";

/** Раздел → [имя файла, подпись для поиска]. */
export const ICON_LIBRARY = {
  resources: [
    ["wheat", "Зерно"], ["wood-pile", "Древесина"], ["log", "Бревно"], ["stone-pile", "Камень"], ["ore", "Руда"],
    ["gold-bar", "Золото"], ["gold-nuggets", "Самородки"], ["anvil", "Железо, кузня"], ["coal-wagon", "Уголь"],
    ["emerald", "Самоцветы"], ["crystal-cluster", "Кристаллы"], ["fishing", "Рыба"], ["cow", "Скот"], ["sheep", "Овцы, шерсть"],
    ["horse-head", "Лошади"], ["grapes", "Виноград"], ["wine-bottle", "Вино"], ["salt-shaker", "Соль"], ["hot-spices", "Пряности"],
    ["herbs-bundle", "Травы"], ["mushroom", "Грибы"], ["honeycomb", "Мёд"]
  ],
  settlements: [
    ["castle", "Замок"], ["capitol", "Столица"], ["village", "Деревня"], ["house", "Дом"], ["hut", "Хижина"],
    ["white-tower", "Башня"], ["watchtower", "Дозорная башня"], ["tower-flag", "Застава"], ["military-fort", "Форт"],
    ["hill-fort", "Городище"], ["castle-ruins", "Руины замка"], ["ancient-ruins", "Древние руины"], ["harbor-dock", "Гавань"],
    ["wooden-pier", "Пристань"], ["sailboat", "Корабль"], ["lighthouse", "Маяк"], ["mining", "Рудник"], ["barn", "Ферма"],
    ["windmill", "Мельница"], ["water-mill", "Водяная мельница"], ["stone-bridge", "Мост"], ["camping-tent", "Лагерь"],
    ["shop", "Рынок, лавка"], ["tavern-sign", "Таверна"]
  ],
  sacred: [
    ["greek-temple", "Храм"], ["church", "Церковь"], ["pagoda", "Пагода"], ["shinto-shrine", "Врата святилища"],
    ["fire-shrine", "Святилище огня"], ["crystal-shrine", "Кристальное святилище"], ["star-altar", "Алтарь"],
    ["obelisk", "Обелиск"], ["menhir", "Менгир"], ["dolmen", "Дольмен"], ["totem", "Тотем"], ["magic-portal", "Портал"],
    ["crystal-ball", "Оракул"], ["holy-symbol", "Святой символ"], ["ankh", "Анх"], ["tombstone", "Могила"]
  ],
  nature: [
    ["mountains", "Горы"], ["peaks", "Пики"], ["volcano", "Вулкан"], ["pine-tree", "Лес"], ["tree-face", "Древний лес"],
    ["swamp", "Болото"], ["cave-entrance", "Пещера"], ["whirlwind", "Буря"]
  ],
  danger: [
    ["dragon-head", "Дракон"], ["crowned-skull", "Король-лич"], ["death-skull", "Смерть, проклятие"], ["crossed-swords", "Битва"],
    ["shield", "Оборона"], ["campfire", "Стоянка"], ["flying-flag", "Флаг"], ["open-treasure-chest", "Сокровище"],
    ["crossroad", "Перекрёсток"], ["direction-signs", "Указатель"], ["scroll-unfurled", "Свиток, событие"],
    ["sword-in-stone", "Реликвия"], ["ship-wreck", "Кораблекрушение"]
  ],
  people: [
    ["knight-banner", "Рыцарь, знамя"], ["mounted-knight", "Конный рыцарь"], ["cavalry", "Конница"], ["archer", "Лучник"],
    ["spears", "Копейщики, войско"], ["crossed-axes", "Топоры, дружина"], ["barbarian", "Варвары"], ["guards", "Стража"],
    ["catapult", "Катапульта"], ["trebuchet", "Требушет, осада"], ["crown", "Корона"], ["throne-king", "Король, трон"],
    ["hooded-figure", "Шпион, разведчик"], ["pointy-hat", "Маг"], ["bandit", "Разбойники"], ["pirate-flag", "Пираты"]
  ],
  trade: [
    ["caravan", "Караван"], ["camel", "Верблюды"], ["two-coins", "Монеты"], ["coins", "Казна"], ["scales", "Весы, суд"],
    ["trade", "Торговля"], ["hammer-nails", "Ремесло"], ["spinning-wheel", "Ткачество"], ["scroll-quill", "Грамота, договор"],
    ["bookshelf", "Библиотека"], ["galleon", "Галеон, флот"], ["beehive", "Пасека"], ["oasis", "Оазис"], ["palm-tree", "Пальмы"],
    ["desert", "Пустыня"], ["sun", "Зной, солнце"], ["snowflake-1", "Холод, снег"]
  ],
  creatures: [
    ["wolf-head", "Волки"], ["bear-head", "Медведь"], ["spider-face", "Пауки"], ["kraken-tentacle", "Кракен"],
    ["troll", "Тролль"], ["orc-head", "Орки"], ["goblin-head", "Гоблины"], ["griffin-symbol", "Грифон"], ["hydra", "Гидра"],
    ["unicorn", "Единорог"], ["ghost", "Призраки"], ["vampire-dracula", "Вампир"], ["skull-crossed-bones", "Опасно"],
    ["plague-doctor-profile", "Чума"], ["cauldron", "Ведьма, котёл"], ["potion-ball", "Зелье"], ["magic-swirl", "Магия"],
    ["rune-stone", "Рунный камень"], ["crystal-wand", "Жезл"], ["book-aura", "Гримуар"], ["fire-ring", "Огненный круг"]
  ],
  animals: [
    ["deer", "Олени"], ["stag-head", "Благородный олень"], ["boar", "Кабаны"], ["rabbit", "Зайцы"], ["fox-head", "Лисы"],
    ["eagle-head", "Орлы"], ["raven", "Вороны"], ["owl", "Совы"], ["bird-twitter", "Птицы"], ["snake", "Змеи"], ["bee", "Пчёлы"],
    ["bison", "Зубры, бизоны"], ["elephant-head", "Слоны"], ["lion", "Львы"], ["tiger-head", "Тигры"], ["shark-fin", "Акулы"],
    ["dolphin", "Дельфины"], ["whale-tail", "Киты"], ["turtle", "Черепахи"], ["frog", "Лягушки"], ["bat-wing", "Летучие мыши"],
    ["butterfly", "Бабочки"], ["crab", "Крабы"], ["goat", "Козы"], ["ram", "Бараны"], ["wolf-howl", "Волчья стая"]
  ],
  plants: [
    ["oak", "Дуб"], ["beech", "Бук"], ["birch-trees", "Берёзы"], ["willow-tree", "Ива"], ["fruit-tree", "Плодовый сад"],
    ["tree-branch", "Ветви"], ["bamboo", "Бамбук"], ["cactus", "Кактус"], ["reed", "Тростник"], ["grass", "Трава"], ["flax", "Лён"],
    ["sprout", "Росток"], ["vine-leaf", "Лоза"], ["thorny-vine", "Терновник"], ["maple-leaf", "Клён"], ["linden-leaf", "Липа"],
    ["acorn", "Жёлуди"], ["cherry", "Вишня"], ["berries-bowl", "Ягоды"], ["mushrooms", "Грибница"], ["mushroom-gills", "Поганки"],
    ["rose", "Роза"], ["sunflower", "Подсолнух"], ["lotus-flower", "Лотос"], ["daisy", "Ромашка"], ["dandelion-flower", "Одуванчик"],
    ["clover", "Клевер"], ["flower-emblem", "Цветы"], ["leaf-swirl", "Листва"], ["carnivorous-plant", "Хищное растение"],
    ["venus-flytrap", "Мухоловка"]
  ],
  disasters: [
    ["tornado", "Ураган, смерч"], ["falling-rocks", "Камнепад, шаткие скалы"], ["flood", "Наводнение"], ["fire-zone", "Пожар"],
    ["lava", "Лава, извержение"]
  ]
};

export const iconPath = name => `${ICON_ROOT}/${name}.svg`;

/** Имя файла английское и уже говорит, что на значке: «hill-fort» → «Hill fort». */
const fromFile = name => { const s = name.replace(/-\d+$/, "").replaceAll("-", " "); return s[0].toUpperCase() + s.slice(1); };

/** Все значки списком: { path, name, label, category }. */
export function allIcons() {
  const ru = inRussian();
  return Object.entries(ICON_LIBRARY).flatMap(([category, list]) =>
    list.map(([name, label]) => ({ path: iconPath(name), name, label: ru ? label : fromFile(name), category })));
}

/** Значок из встроенной библиотеки (его можно красить без потерь). */
export const isLibraryIcon = path => String(path ?? "").includes("/assets/icons/") || String(path ?? "").includes("/assets/res/");

/** Поиск по подписи и имени файла, без учёта регистра. */
export function searchIcons(query) {
  const q = String(query ?? "").trim().toLowerCase();
  const all = allIcons();
  if ( !q ) return all;
  const aliases = { castle: "город", "military-fort": "крепость", "greek-temple": "святилище", "flying-flag": "отметка" };
  const norm = s => s.toLowerCase().replaceAll("ё", "е");
  const normalized = norm(q);
  const matches = all.filter(i => norm(i.label).includes(normalized) || i.name.includes(q.replaceAll(" ", "-")) || aliases[i.name]?.includes(q));
  return matches.sort((a, b) => Number(aliases[b.name] === q) - Number(aliases[a.name] === q));
}
