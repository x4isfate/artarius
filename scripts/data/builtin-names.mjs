/**
 * Встроенные названия типов, слоёв, папок и базовых статусов на английском.
 *
 * В атласе лежит обычная строка: русская или та, что дал мастер. При показе название переводится, только если
 * оно совпало со встроенным для этого id, русским или английским. Своё название мастера не трогается,
 * и за одним столом каждый видит встроенные названия на языке своего Foundry.
 * Чистый код: язык берётся из game.i18n, без Foundry — русский.
 */

const pairs = text => new Map(text.trim().split(/\s*\n\s*/).map(row => {
  const n = row.indexOf(" ");
  return [row.slice(0, n), row.slice(n + 1)];
}));

/** id типа → английское название. */
export const TYPE_EN = pairs(`
  plains Plains
  forest Forest
  hills Hills
  mountains Mountains
  swamp Swamp
  desert Desert
  snow Snowfields
  water Water
  savanna Savanna
  jungle Rainforest
  taiga Taiga
  tundra Tundra
  mangrove Mangroves
  hurricane Hurricane
  rockfall Loose Cliffs
  wildfire Burning Forest
  flood Flood
  drought Drought
  quake Earthquake
  eruption Eruption
  blight Blight
  realm Realm
  region Province
  city City
  village Village
  fortress Fortress
  temple Sanctuary
  ruins Ruins
  marker Marker
  capital Capital
  army Army
  fleet Fleet
  river River
  road Road
  border Border
  culture People
  area-clan Clan Lands
  area-tribe Tribe
  area-diaspora Diaspora
  area-nomads Nomad Lands
  religion Faith
  area-pantheon Pantheon
  area-cult Cult
  area-order Lands of an Order
  area-shrine Holy Land
  area-tradition Culture
  area-language Language Area
  area-dialect Dialect
  area-guild Craft School
  area-writing Writing System
  area-polar Polar Belt
  area-temperate Temperate Belt
  area-warm Warm Belt
  area-dry Arid Belt
  area-monsoon Monsoon Belt
  area-nexus Nexus of Power
  area-ley Ley Vein
  area-veil Haze
  area-silence Dead Magic Zone
  area-curse Cursed Lands
  area-market Trade Union
  area-customs Customs District
  area-free Free Trade Zone
  area-caravan Caravan Lands
  area-fishery Fishing Waters
  area-sphere Sphere of Influence
  area-vassal Vassal Lands
  area-protectorate Protectorate
  area-claim Territorial Claim
  area-neutral Neutral Land
  area-vow Oath Lands
  area-wild Nature Reserve
  area-taboo Forbidden Land
  area-quarantine Quarantine
  area-unknown Uncharted Lands
  area-patrol Patrol Zone
  area-defense Defense District
  area-occupation Occupation
  area-front War Zone
  area-peace Truce Zone
  area-ore Ore Basin
  area-gold Gold Placers
  area-wood Timberland
  area-pasture Pastures
  area-grain Grain Lands
  site-house Farmstead
  site-hut Hut
  site-hill-fort Hillfort
  site-white-tower Tower
  site-watchtower Watchtower
  site-tower-flag Outpost
  site-throne-king Residence
  site-scales Court
  site-scroll-quill Embassy
  site-bookshelf Library
  site-shop Market
  site-tavern-sign Tavern
  site-caravan Caravan
  site-coins Treasury
  site-barn Farm
  site-windmill Windmill
  site-water-mill Water Mill
  site-mining Mine
  site-hammer-nails Workshop
  site-spinning-wheel Weavers' Quarter
  site-beehive Apiary
  site-harbor-dock Harbor
  site-wooden-pier Pier
  site-lighthouse Lighthouse
  site-stone-bridge Bridge
  site-sailboat Ferryboat
  site-galleon Fleet
  site-pirate-flag Pirate Cove
  site-crossroad Crossroads
  site-direction-signs Signpost
  site-campfire Campsite
  site-scroll-unfurled Event
  site-open-treasure-chest Treasure Vault
  site-guards Patrol
  site-bandit Bandits
  site-crossed-swords Battlefield
  site-skull-crossed-bones Danger
  site-church Church
  site-pagoda Monastery
  site-shinto-shrine Sacred Gate
  site-fire-shrine Eternal Flame
  site-star-altar Altar
  site-obelisk Obelisk
  site-dolmen Dolmen
  site-totem Totem
  site-tombstone Necropolis
  site-crystal-ball Oracle
  site-cauldron Witch's Cauldron
  site-magic-swirl Anomaly
  site-rune-stone Runestone
  site-book-aura Spell Archive
  site-crystal-shrine Crystal Temple
  site-pointy-hat Mage's Abode
  site-ghost Ghosts
  site-kraken-tentacle Kraken
  site-griffin-symbol Griffin Nest
  site-volcano Volcano
  site-peaks Mountain Pass
  site-oak World Tree
  site-mushrooms Mushroom Glade
  site-wolf-howl Wolf Pack
  site-bear-head Bear Den
  site-deer Hunting Grounds
  site-whale-tail Whale Waters
  site-bison Bison Herd
  site-eagle-head Eagle Nest
  site-tornado Tornado
  site-flood High Water
  site-falling-rocks Rockfall
  site-lava Lava Flow
  site-fire-zone Forest Fire
  site-snowflake-1 Glacier
  site-whirlwind Storm
  res-grain Grain
  res-wood Wood
  res-stone Stone
  res-iron Iron
  res-gold Gold
  res-fish Fish
  res-ore Ore
  res-coal-wagon Coal
  res-emerald Gems
  res-crystal-cluster Crystals
  res-cow Cattle
  res-sheep Wool
  res-horse-head Horses
  res-grapes Grapes
  res-wine-bottle Wine
  res-salt-shaker Salt
  res-hot-spices Spices
  res-herbs-bundle Medicinal Herbs
  res-honeycomb Honey
  res-flax Flax
  res-fruit-tree Fruit
  poi-ruins Ancient Ruins
  poi-lair Lair
  poi-cave Cave
  poi-grove Sacred Grove
  poi-stones Stone Circle
  poi-oasis Oasis
  poi-wreck Shipwreck
  poi-swamp Mire
  poi-temple Abandoned Temple
  poi-camp Nomad Camp
  poi-portal Portal
  stream Stream
  tributary Tributary
  great-river Great River
  canal Canal
  dry-river Seasonal River
  trail Trail
  highway Imperial Highway
  caravan-way Caravan Route
  pilgrim-way Pilgrims' Way
  pass Mountain Trail
  tunnel Underground Passage
  searoute Sea Route
  ferry Ferry Crossing
  sail-route Shipping Lane
  current Sea Current
  province-border Provincial Border
  disputed Disputed Border
  frontier-wall Wall
  truce Armistice Line
  ley-line Stream of Power
  rift Rift
  migration Migration Route
  veil Edge of the Haze
  az-marker-volcanoes Volcanoes
  az-marker-hot-springs Hot Springs
  az-marker-hotsprings Hot Springs
  az-marker-mines Mines
  az-marker-bridges Bridges
  az-marker-inns Inns
  az-marker-lighthouses Lighthouses
  az-marker-waterfalls Waterfalls
  az-marker-battlefields Battlefields
  az-marker-dungeons Dungeons
  az-marker-lake-monsters Lake Monsters
  az-marker-sea-monsters Sea Monsters
  az-marker-hill-monsters Hill Monsters
  az-marker-monsters Monsters
  az-marker-sacred-mountains Sacred Mountains
  az-marker-sacred-forests Sacred Forests
  az-marker-sacred-pineries Sacred Pine Woods
  az-marker-sacred-palm-groves Sacred Palm Groves
  az-marker-brigands Brigands
  az-marker-pirates Pirates
  az-marker-statues Statues
  az-marker-ruins Ruins
  az-marker-portals Portals
  az-marker-rifts Rifts
  az-marker-disturbed Disturbed Places
  az-marker-disturbed-burials Disturbed Burials
  az-marker-libraries Libraries
  az-marker-circuses Circuses
  az-marker-jousts Jousts
  az-marker-fairs Fairs
  az-marker-canoes Canoes
  az-marker-migration Migrations
  az-marker-dances Dances
  az-marker-mirage Mirages
  az-marker-caves Caves
  az-marker-encounters Encounters
  az-marker-necropolises Necropolises
  az-marker-sea-wars Sea Battles
  az-marker-marker Marker
`);

/** id слоя → английское название. */
export const LAYER_EN = pairs(`
  terrain Terrain
  regions Provinces
  politics Realms
  phenomena Natural Phenomena
  cultures Peoples
  religions Religions
  art-lore Culture and Languages
  art-climate Climate Belts
  art-magic Magic
  art-trade Trade
  art-influence Influence
  art-special Special Territories
  art-war Warfare
  art-deposits Industry and Deposits
  overlay Other
`);

/** id папки → английское название. */
export const FOLDER_EN = pairs(`
  art-towns Settlements and Power
  art-craft Crafts and Trade
  art-harbors Harbors and Crossings
  art-roads Roads and Events
  art-faith Faith and Memory
  art-arcane Mysteries and Magic
  art-wilderness Wilderness
  art-hazards Hazards
  art-resources Resources
  art-poi Neutral Places
  art-waters Rivers and Canals
  art-landways Land Routes
  art-seaways Sea Routes
  art-frontiers Frontiers
  art-flows Magic and Nature
`);

/** Папки из импорта и старых миров: id нет, в типе записано само название. */
export const FOLDER_NAMES = new Map([
  ["Маркеры Azgaar", "Azgaar Markers"], ["Войска", "Armies"], ["Нейтральные объекты", "Neutral Places"]
]);

/** Ключ базового статуса или аспекта → название и описание. */
export const STATUS_EN = {
  siege: ["Under Siege"], ruined: ["Ruined"], fire: ["On Fire"], plague: ["Plague"], revolt: ["Revolt"], blockade: ["Blockade"],
  abandoned: ["Abandoned"], protected: ["Protected"], building: ["Under Construction"], digging: ["Excavation"],
  famine: ["Famine", "From a shortage of supplies to empty stores."],
  plenty: ["Plenty", "The locals can supply their neighbors."],
  refuge: ["Refuge", "Settlers from other lands look for shelter here."],
  quarantine: ["Quarantine", "Passage is restricted until the quarantine is lifted."],
  resettle: ["Settling", "First homesteads, a permanent village, then the land around it."],
  recovery: ["Recovery", "Repairs after the destruction."],
  autonomy: ["Self-Rule", "The community decides local matters."],
  "tributary-state": ["Pays Tribute", "Name the recipient in the description."],
  succession: ["Succession Dispute", "Several claimants contest the power."],
  accord: ["Alliance", "The parties are bound by mutual obligations."],
  pilgrimage: ["Pilgrimage", "Pilgrims gather here."],
  schism: ["Schism", "Communities disagree on the faith."],
  toll: ["Toll", "Passage or crossing is paid."],
  closed: ["Passage Closed", "The route is unavailable for now."],
  impassable: ["Mud Season", "The ground is washed out, travel is hard."],
  patrol: ["Guarded", "The route is patrolled regularly."],
  fair: ["Fair", "A temporary place of trade."],
  depleted: ["Running Dry", "The last step means the deposit is exhausted."],
  "high-water": ["Spring Flood", "Water spills over the banks."],
  frost: ["Frost", "The cold threatens the crops."],
  ash: ["Ashfall", "Ash settles on land and water."],
  blessing: ["Blessing", "A deity protects this place."],
  curse: ["Curse", "The curse slowly grows stronger."],
  veiled: ["Hidden by the Haze", "Travelers lose their bearings in the haze."],
  hvon: ["Assimilated by the Hvons"], "hvon-learned": ["Studied the Hvons"], "haze-learned": ["Studied the Haze"],
  port: ["Free Harbor", "An open port with the right of free trade."],
  "port-berth": ["Free Berth", "Ships may dock without permission."],
  "port-trade": ["Overseas Trade", "Volume of trade with distant lands."],
  crossroads: ["Trade Hub", "Caravans meet at the crossroads."],
  inns: ["Inns", "How many guests the inns can take."],
  caravans: ["Caravan Traffic", "How often caravans arrive."],
  breadbasket: ["Breadbasket", "A grain region with stores of its own."],
  harvest: ["Harvest", "This season's yield."],
  granary: ["Common Granaries", "Grain stored for the winter."],
  guild: ["Craft Guild", "Masters share their knowledge and take apprentices."],
  workshops: ["Workshops at Work", "Number of working workshops."],
  apprentice: ["Apprenticeship", "Training the next generation of masters."],
  frontier: ["Borderland", "A distant frontier with its own watch."],
  watch: ["Watch Service", "How much of the land the watch covers."],
  checkpoint: ["Checkpoint", "Papers are checked at the crossings."],
  sacred: ["Holy Land", "People come here for answers from the gods."],
  offerings: ["Offerings", "Gifts gathered so far."],
  rites: ["Ritual Ban", "A local rite is required to enter."],
  oracle: ["Oracle", "A place where omens are read."],
  omens: ["Clarity of Omens", "How easy it is to read a prophecy."],
  visions: ["Prophetic Dreams", "Visitors see prophetic dreams."],
  gate: ["Gate of Worlds", "Paths between worlds meet here."],
  resonance: ["Gate Resonance", "Strength of the bond with the other world."],
  seal: ["Gate Seal", "Strength of the magic seal."],
  wild: ["Protected Wilds", "Land where nature is under protection."],
  groves: ["Regrowing Groves", "How far the forest has recovered."],
  herds: ["Return of the Herds", "How often herds are seen."],
  lost: ["Forgotten Civilization", "The finds tell the story of an ancient people."],
  survey: ["Survey of the Ruins", "How much of the complex has been studied."],
  scripts: ["Deciphering the Script", "Progress in reading the ancient texts."],
  waterway: ["Navigable River", "Ferrymen and pilots work on the river."],
  pilots: ["Pilot Service", "Pilots have marked the dangerous places."],
  passage: ["Channel Depth", "From small boats to large ships."]
};
/** Группы базовых статусов: по ним же называются папки предметов. */
export const GROUP_EN = new Map([
  ["Жизнь поселений", "Settlement Life"], ["Власть и вера", "Power and Faith"], ["Пути и обмен", "Routes and Trade"],
  ["Стихии и чары", "Elements and Spells"], ["Аспекты мира", "World Aspects"]
]);

/** Рецепты генератора и зоны местности, которые он создаёт. */
export const RECIPE_EN = {
  pangaea: "One continent", twins: "Two continents", archipelago: "Archipelago", ring: "Ring around an inland sea",
  highlands: "Highlands", broken: "Broken continent"
};
const TERRAIN_ZONES = {
  ru: {
    plains: "Равнины", forest: "Леса", hills: "Холмы", mountains: "Горы", swamp: "Болота", desert: "Пустыни", snow: "Снега", water: "Море",
    savanna: "Саванны", jungle: "Тропические леса", taiga: "Тайга", tundra: "Тундра", mangrove: "Мангры"
  },
  en: {
    plains: "Plains", forest: "Forests", hills: "Hills", mountains: "Mountains", swamp: "Swamps", desert: "Deserts", snow: "Snowfields", water: "Sea",
    savanna: "Savannas", jungle: "Rainforests", taiga: "Taiga", tundra: "Tundra", mangrove: "Mangroves"
  }
};

/** Русский ли интерфейс. Для остальных языков встроенные названия английские. */
export const inRussian = () => String(globalThis.game?.i18n?.lang ?? "ru").toLowerCase().startsWith("ru");

/**
 * Русские встроенные названия по id: собираются из самих наборов при первом обращении.
 * У одного id их может быть два: «Руины» генератора и «Древние руины» библиотеки.
 */
function known(lists) {
  const out = new Map();
  for ( const x of lists.flat() ) {
    if ( !out.has(x.id) ) out.set(x.id, []);
    if ( !out.get(x.id).includes(x.name) ) out.get(x.id).push(x.name);
  }
  return out;
}

/** Названия одного набора: translate(list) переводит встроенные и возвращает новый список. */
export function builtinNames(english, ...lists) {
  const russian = known(lists);
  const nameOf = (id, name) => {
    const en = english.get(id), ru = russian.get(id);
    if ( !en || !(name === en || ru?.includes(name)) ) return name;
    if ( !inRussian() ) return en;
    return ru?.includes(name) ? name : (ru?.[0] ?? name);
  };
  return list => list.map(x => {
    const name = nameOf(x.id, x.name);
    return name === x.name ? x : { ...x, name };
  });
}

/** Название папки, у которой нет id (импорт Azgaar, миры до 1.0). */
export const folderLabel = name => (inRussian() ? name : FOLDER_NAMES.get(name) ?? name);
export const groupLabel = name => (inRussian() ? name : GROUP_EN.get(name) ?? name);
export const recipeLabel = r => (inRussian() ? r.name : RECIPE_EN[r.id] ?? r.name);
export const terrainZone = id => TERRAIN_ZONES[inRussian() ? "ru" : "en"][id] ?? id;

/** Базовый статус или аспект на языке интерфейса, вместе со своими статусами. */
export function baseEntry(b) {
  if ( inRussian() ) return b;
  const [name, description] = STATUS_EN[b.key] ?? [];
  return {
    ...b, name: name ?? b.name, ...(b.description ? { description: description ?? b.description } : {}),
    ...(b.group ? { group: groupLabel(b.group) } : {}), ...(b.statuses ? { statuses: b.statuses.map(baseEntry) } : {})
  };
}
