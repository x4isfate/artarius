import { lineFamily } from "../data/library.mjs";
// Словари «Мастерской названий» D20 из прототипа v12–v13.
const profiles = {
  slav:{roots:"Вел Бел Свет Лад Мир Берест Добр Яр Рад Остр Злат Тих Рат Слав Дуб Сив Снеж Гор Руд Стар",city:"оград ослав омир ояр овец инск",hamlet:"овка ино ово ица",fort:"оград обор огорск",realm:"ия авия ора ения",river:"ена ица ава яна ель инка",place:"Белояра Береста Велеграда Лады Златобора Тура Сивого_Леса"},
  north:{roots:"Фьор Хель Скар Тор Рун Эйр Грим Каль Храфн Ульф Соль Бранд Норн Валь Даль Стейн Орм Аск Свен Рагн",city:"вик хейм хольм гард борг",hamlet:"бю дал ль фьель",fort:"гард борг фест хольм",realm:"ланд рия хейм марк",river:"на эльв анна унд а",place:"Тора Фрейи Хельги Бранда Одина Ульфа Гримхольма"},
  empire:{roots:"Аур Вал Касс Вер Тиб Лав Сев Аврел Мар Лук Вит Кор Тар Цел Флор Лат Юл Сильв Альб Ром",city:"ерия иум она иана ея",hamlet:"елла ина ия ея",fort:"иум ара еон ион",realm:"ерия ия алия антия",river:"ис ея ина ара она",place:"Аврелия Короны Марса Весты Кассия Легионов Октавы"},
  elven:{roots:"Эйр Лиан Аэл Тин Силь Лор Элен Таль Фаэл Эйл Ивэн Аран Каэл Эриан Мэл Нар Эль Сиан Вэл Ил",city:"орион эль ирин аралис аэль",hamlet:"эль иль ана эрин",fort:"дор ион арис энар",realm:"ория ания иэль энна",river:"эль ира иэль анна ари",place:"Элары Луны Ивэна Сильваны Туманной_Зари Аэлира"},
};

const terms={
  slav:["Сосновый","Волчий","Янтарный","Тихий","Речной","Старый","Купеческий","Берёзовый","Золотой","Белый"],
  north:["Ледяной","Вороний","Волчий","Северный","Стылый","Стальной","Каменный","Медвежий","Грозовой","Серый"],
  empire:["Сенатский","Триумфальный","Мраморный","Августейший","Лавровый","Имперский","Великий","Орлиный","Бронзовый","Порфирный"],
  elven:["Лунный","Звёздный","Серебряный","Туманный","Вечерний","Певучий","Изумрудный","Тенистый","Рассветный","Хрустальный"]
};
const patterns={
  road:"тракт путь большак",border:"рубеж предел кордон",region:"край кряж дол разлог удел",
  "river-part":"перекат омут плёс порог водопад изгиб",
  "road-part":"спуск подъём перевал поворот мост брод",
  "border-part":"дозор проход заслон участок уступ пост"
};

export const cultures = Object.keys(profiles);

export function nameTarget(kind, type, segment = false) {
  if (kind === "line") {
    const line = lineFamily(type);
    return line + (segment ? "-part" : "");
  }
  if (kind === "area") return type === "realm" ? "realm" : "region";
  return type === "village" ? "hamlet" : type === "fortress" ? "fort" : "city";
}

export function defaultCulture(target) {
  return ({ fort: "north", realm: "empire", border: "north", "border-part": "north" })[target] ?? "slav";
}

function candidates(target, culture) {
  const profile = profiles[culture];
  if (Object.hasOwn(patterns, target)) {
    const places = profile.place.split(" ").map(p => p.replaceAll("_", " "));
    return patterns[target].split(" ").flatMap(noun => [
      ...terms[culture].map(term => term + " " + noun),
      ...places.map(place => noun[0].toUpperCase() + noun.slice(1) + " " + place)
    ]);
  }
  return profile.roots.split(" ").flatMap(root => profile[target].split(" ").map(end =>
    root + (root.at(-1) === end[0] ? end.slice(1) : end)));
}

const normalize = name => name.trim().toLowerCase().replaceAll("ё", "е");

// Исключаем занятые имена и последние варианты. Словарь конечный, бесконечных перебросов нет.
export function suggestNames(target, culture, used = [], recent = [], random = Math.random) {
  const taken = new Set(used.filter(Boolean).map(normalize));
  const history = new Set(recent.map(normalize));
  const pool = [...new Set(candidates(target, culture))].filter(name => !taken.has(normalize(name)));
  const fresh = pool.filter(name => !history.has(normalize(name)));
  const choices = fresh.length >= 5 ? fresh : pool;
  const result = [];
  while (choices.length && result.length < 5) {
    const index = Math.floor(random() * choices.length);
    result.push(choices.splice(index, 1)[0]);
  }
  return result;
}
