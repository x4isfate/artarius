// Keys "culture" and "religion" match Azgaar. The atlas already groups area
// types by layer, including when a GM renames the layer or moves a type.
const groups = [
  ["cultures", "Народы", true, [
    ["culture", "Народ", "#30bda1"], ["clan", "Родовые земли", "#ba744c"], ["tribe", "Племя", "#64a879"],
    ["diaspora", "Диаспора", "#6f9bc5"], ["nomads", "Кочевья", "#c89a56"]
  ]],
  ["religions", "Религии", true, [
    ["religion", "Вера", "#ab79d5"], ["pantheon", "Пантеон", "#d5994d"], ["cult", "Культ", "#b25269"],
    ["order", "Земли ордена", "#6a92c9"], ["shrine", "Священная земля", "#ddb95c"]
  ]],
  ["art-lore", "Культура и языки", false, [
    ["tradition", "Культура", "#4f9cde"], ["language", "Языковая область", "#309d9a"], ["dialect", "Диалект", "#92b15f"],
    ["guild", "Школа ремесла", "#c07843"], ["writing", "Письменность", "#9d81cb"]
  ]],
  ["art-climate", "Климатические пояса", true, [
    ["polar", "Полярный пояс", "#83b3d1"], ["temperate", "Умеренный пояс", "#73ac85"], ["warm", "Тёплый пояс", "#dfb955"],
    ["dry", "Засушливый пояс", "#cd7850"], ["monsoon", "Муссонный пояс", "#419fba"]
  ]],
  ["art-magic", "Магия", false, [
    ["nexus", "Средоточие силы", "#e069aa"], ["ley", "Магическая жила", "#a57bce"], ["veil", "Марево", "#738ecb"],
    ["silence", "Безмагическая зона", "#697a90"], ["curse", "Проклятые земли", "#ae4959"]
  ]],
  ["art-trade", "Торговля", false, [
    ["market", "Торговый союз", "#7a82da"], ["customs", "Таможенный округ", "#bd744a"], ["free", "Зона свободной торговли", "#3da288"],
    ["caravan", "Караванные земли", "#c8963a"], ["fishery", "Рыболовные воды", "#5092b6"]
  ]],
  ["art-influence", "Влияние", false, [
    ["sphere", "Сфера влияния", "#75ac51"], ["vassal", "Вассальные земли", "#9382c5"], ["protectorate", "Протекторат", "#4c8eba"],
    ["claim", "Территориальные претензии", "#cb585e", "hatch"], ["neutral", "Нейтральная земля", "#a39274"]
  ]],
  ["art-special", "Особые территории", false, [
    ["vow", "Земли клятвы", "#39b3ca"], ["wild", "Заповедник", "#529d61"], ["taboo", "Запретная земля", "#bc5566", "cross"],
    ["quarantine", "Карантин", "#ce993c", "dots"], ["unknown", "Неизведанные земли", "#887eac"]
  ]],
  ["art-war", "Военные действия", false, [
    ["patrol", "Зона дозора", "#618db9"], ["defense", "Оборонительный район", "#538d74"], ["occupation", "Оккупация", "#b74950", "hatch"],
    ["front", "Зона боёв", "#dd7545", "crosshatch"], ["peace", "Зона перемирия", "#bea56f"]
  ]],
  ["art-deposits", "Промыслы и недра", false, [
    ["ore", "Рудный бассейн", "#b16e54"], ["gold", "Золотые россыпи", "#ce9f29", "dots"], ["wood", "Лесные угодья", "#438560"],
    ["pasture", "Пастбища", "#8ba742"], ["grain", "Хлебные земли", "#d7ac58"]
  ]]
];

export const ZONE_LAYERS = groups.map(([id, name, exclusive, rows]) =>
  ({ id, name, exclusive, visible: true, color: rows[0][2] }));

export const ZONE_TYPES = groups.flatMap(([layerId, , , rows]) =>
  rows.map(([key, name, color, pattern]) => ({
    id: ["culture", "religion"].includes(key) ? key : "area-" + key,
    kind: "area", name, layerId,
    style: { color, alpha: pattern ? 0.04 : 0.06, borderWidth: 2, labelSize: 0,
      ...(pattern && { pattern, patternColor: color }) }
  })));
