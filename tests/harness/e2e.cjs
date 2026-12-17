// Сквозная проверка интерфейса на стенде: каждый инструмент и каждая кнопка панели.
// Запуск: npm run e2e (поднимает свой статический сервер).
const { chromium } = require("playwright");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..", "..");
const TYPES = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };

function serve() {
  const server = http.createServer((req, res) => {
    // Foundry отдаёт модуль по modules/artarius/…: здесь это корень репозитория.
    const raw = decodeURIComponent(new URL(req.url, "http://x").pathname);
    // Путь, посчитанный от файла стилей (…/styles/modules/artarius/…), в Foundry даёт 404: здесь тоже.
    if ( /\/styles\/.*modules\/artarius\//.test(raw) ) { res.writeHead(404); return res.end(); }
    const pathname = raw.replace(/^.*\/modules\/artarius\//, "/");
    // Значков Foundry на стенде нет: отдаём простой кружок.
    if ( pathname.includes("/icons/") && !pathname.startsWith("/assets/") ) {
      res.writeHead(200, { "content-type": "image/svg+xml" });
      return res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#fff"/></svg>');
    }
    const file = path.join(root, pathname);
    if ( !file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory() ) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(r => server.listen(0, () => r(server)));
}

const shots = process.env.ART_SHOTS;
let step = 0;
async function shot(page, name) {
  if ( shots ) await page.screenshot({ path: path.join(shots, `${String(++step).padStart(2, "0")}-${name}.png`) });
}

(async () => {
  const server = await serve();
  const url = `http://localhost:${server.address().port}/tests/harness/index.html`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: shots ? 2 : 1 });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if ( m.type() === "error" ) errors.push(m.text() + " " + m.location().url); });
  await page.goto(url);
  await page.waitForFunction(() => window.art);

  const ev = (fn, arg) => page.evaluate(fn, arg);
  const atlas = () => ev(() => [...window.art.backend.atlas.values()].map(s => ({
    id: s.id, name: s.name, kind: s.system.kind, typeId: s.system.typeId, cells: s.system.geometry.cells?.length ?? 0,
    statuses: s.system.statuses, aspects: s.system.aspects, demiurge: s.system.demiurge, demiurges: s.system.demiurges
  })));
  /** Экранная точка центра гекса [i, j]. */
  const at = async cell => ev(([i, j]) => {
    const { backend } = window.art;
    const c = backend.grid.center([i, j]);
    const svg = document.getElementById("map");
    const p = svg.createSVGPoint(); p.x = c.x; p.y = c.y;
    const r = p.matrixTransform(svg.getScreenCTM());
    return { x: r.x, y: r.y };
  }, cell);
  const click = async (cell, mods = []) => {
    const p = await at(cell);
    for ( const m of mods ) await page.keyboard.down(m);
    await page.mouse.click(p.x, p.y);
    for ( const m of mods ) await page.keyboard.up(m);
  };
  const drag = async (a, b) => {
    const pa = await at(a), pb = await at(b);
    await page.mouse.move(pa.x, pa.y);
    await page.mouse.down();
    await page.mouse.move(pb.x, pb.y, { steps: 12 });
    await page.mouse.up();
  };
  const act = async (action, extra = "") => {
    const sel = `#artarius-ui [data-action="${action}"]${extra}`;
    await page.locator(sel).first().click();
  };
  const hud = async (action, extra = "") => {
    await page.locator(`#artarius-hud [data-action="${action}"]${extra}`).first().click();
  };
  const user = async id => { await page.click(`#who button[data-u="${id}"]`); };
  /** 0.9.9: «Новая зона» есть только когда кисть смотрит в готовую зону. */
  const newZone = async () => {
    const b = page.locator('#artarius-ui [data-action="zoneTarget"][data-id="new"]');
    if ( await b.count() ) await b.first().click();
  };
  const check = (cond, msg) => { assert.ok(cond, msg); console.log("✓", msg); };

  /* 1. Меню и зона ------------------------------------------------- */
  await page.click(".art-wheel-hub");
  check(await page.locator(".art-left").isVisible(), "центр меню открывает инструменты");
  await act("tool", '[data-tool="zone"]');
  await act("pickType", '[data-id="forest"]');
  await drag([3, 3], [3, 8]);
  check((await ev(() => window.art.studio.selection.size)) === 6, "протяжка выбирает 6 гексов");
  await click([3, 4], ["Shift"]);
  check((await ev(() => window.art.studio.selection.size)) === 5, "Shift-щелчок снимает гекс");
  await act("attach");
  let a = await atlas();
  check(a.length === 1 && a[0].cells === 5 && a[0].typeId === "forest", "мастер создал зону «Лес» из 5 гексов");
  await shot(page, "zone");

  /* 2. Держава поверх леса: другой слой ---------------------------- */
  await newZone();
  await act("pickType", '[data-id="realm"]');
  await page.fill('#artarius-ui [data-key="zone-name"]', "Огненное царство");
  await drag([2, 3], [4, 5]);
  await act("attach");
  a = await atlas();
  const realm = a.find(z => z.typeId === "realm");
  check(realm?.name === "Огненное царство" && a.find(z => z.typeId === "forest").cells === 5, "держава легла поверх леса, лес цел");

  /* 3. Горы забирают гексы у леса ---------------------------------- */
  await newZone();
  await act("pickType", '[data-id="mountains"]');
  await click([3, 7]);
  await click([3, 8]);
  await act("attach");
  a = await atlas();
  check(a.find(z => z.typeId === "forest").cells === 3 && a.find(z => z.typeId === "mountains").cells === 2, "горы забрали у леса 2 гекса");

  /* 4. Рисовать сразу в выбранную зону ----------------------------- */
  const forestId = a.find(z => z.typeId === "forest").id;
  await act("pickType", '[data-id="forest"]');
  await act("toolTab", '[data-view="list"]');
  await act("zoneTarget", `[data-id="${forestId}"]`);
  await page.locator('#artarius-brushbar [data-action="brushMode"][data-mode="paint"]').click();
  await drag([6, 10], [6, 14]);
  a = await atlas();
  check(a.find(z => z.id === forestId).cells === 8, "в режиме «рисовать сразу» протяжка ушла в лес");
  await page.locator('#artarius-brushbar [data-action="brushMode"][data-mode="pick"]').click();

  /* 5. Убрать гексы из слоя --------------------------------------- */
  await click([6, 10]); await click([6, 11]);
  await page.click('#artarius-ui details[data-fold="detach"] > summary');
  await page.selectOption('#artarius-ui select[data-model="zone.detachLayer"]', "terrain");
  await act("detach");
  a = await atlas();
  check(a.find(z => z.id === forestId).cells === 6, "кнопка «Убрать» сняла 2 гекса со слоя местности");
  await click([1, 12]);
  await act("clearSelection");
  check((await ev(() => window.art.studio.selection.size)) === 0, "«снять выбор» очищает выделение");
  await page.fill('#artarius-ui [data-key="zone.filter"]', "огнен");
  check((await page.locator("#artarius-ui .art-ucol-left .art-ut").count()) === 1, "поиск по названию зоны оставляет её тип");
  await page.fill('#artarius-ui [data-key="zone.filter"]', "");

  /* 6. Метки ------------------------------------------------------- */
  await act("tool", '[data-tool="mark"]');
  await act("pickType", '[data-id="fortress"]');
  await click([3, 5]); await click([8, 10]);
  await page.fill('#artarius-ui [data-key="mark-name"]', "Винтерфол");
  await act("placeMarks");
  a = await atlas();
  check(a.filter(x => x.kind === "object" && x.name === "Винтерфол").length === 2, "на 2 гекса встали 2 метки");
  await shot(page, "marks");
  await page.locator('#artarius-ui input[data-model="mark.paint"]').check();
  await click([10, 3]);
  a = await atlas();
  check(a.filter(x => x.kind === "object").length === 3, "«ставить сразу» ставит метку щелчком");
  await page.locator('#artarius-ui input[data-model="mark.paint"]').uncheck();

  /* 7. Новый тип метки: создать, изменить, удалить ------------------ */
  await act("newType", '[data-kind="object"]');
  await page.fill('#artarius-ui [data-key="tf-name"]', "Маяк хранителей");
  await act("pickIcon", '[data-icon$="/lighthouse.svg"]');
  await act("browseIcon");
  await act("saveType");
  let types = await ev(() => window.art.backend.atlasTypes);
  const beacon = types.find(t => t.name === "Маяк хранителей");
  check(beacon && beacon.style.icon === "icons/svg/tower.svg" && beacon.style.tint === false && (await ev(() => window.art.studio.mark.typeId)) === beacon.id, "новый тип «Маяк хранителей» сохранён и выбран");
  await act("editType", `[data-id="${beacon.id}"]`);
  await page.fill('#artarius-ui [data-key="tf-name"]', "Большой маяк");
  await act("saveType");
  types = await ev(() => window.art.backend.atlasTypes);
  check(types.some(t => t.name === "Большой маяк"), "тип переименован");
  await act("editType", `[data-id="${beacon.id}"]`);
  await act("cancelType");
  await act("editType", `[data-id="${beacon.id}"]`);
  await act("deleteType", `[data-id="${beacon.id}"]`);
  types = await ev(() => window.art.backend.atlasTypes);
  check(!types.some(t => t.id === beacon.id), "тип удалён");

  /* 8. Линия ------------------------------------------------------- */
  await act("tool", '[data-tool="line"]');
  await act("pickType", '[data-id="river"]');
  await click([3, 5]); await click([5, 10]); await click([9, 12]); await click([11, 17]);
  await act("undoPoint");
  check((await ev(() => window.art.studio.line.points.length)) === 3, "кнопка отмены точки убирает последнюю");
  await page.fill('#artarius-ui [data-key="line-name"]', "Быстрая");
  await act("finishLine");
  a = await atlas();
  check(a.some(x => x.kind === "line" && x.name === "Быстрая"), "линия «Быстрая» создана");
  await click([2, 12]); await click([3, 13]);
  await act("clearLine");
  check((await ev(() => window.art.studio.line.points.length)) === 0, "сброс линии работает");
  await shot(page, "line");

  /* 9. Карточка гекса ---------------------------------------------- */
  await act("tool", '[data-tool="select"]');
  await page.click('#artarius-layerbar [data-action="setMode"][data-mode="layers"]');
  const LW = "#artarius-ui > .art-layerwin";
  check(await page.locator(`${LW} .art-lrow`).first().isVisible(), "кнопка «Слои» внизу открывает окно слоёв");
  await page.click(`${LW} [data-action="toggleLayer"][data-id="politics"]`);
  check((await ev(() => window.art.backend.atlasLayers.find(l => l.id === "politics").visible)) === false, "кнопка слоя скрывает слой");
  check((await page.locator(`${LW} [data-action="toggleLayer"][data-id="politics"]`).getAttribute("aria-pressed")) === "false", "выключенный слой виден на кнопке");
  await page.click(`${LW} [data-action="folderFold"][data-kind="view"][data-id="data"]`).catch(() => {});
  if ( await page.locator(`${LW} [data-action="toggleLayer"][data-id="@temp"]`).count() ) {
    check(await page.locator(`${LW} [data-action="toggleLayer"][data-id="@temp"]`).isDisabled(), "слой без данных (температура) недоступен");
  }
  await page.click(`${LW} [data-action="toggleLayer"][data-id="politics"]`);
  await act("pickLayer", '[data-id="politics"]');
  await shot(page, "layers");
  await page.keyboard.press("Escape");
  check(!(await page.locator(LW).isVisible()), "Esc закрывает окно слоёв");
  await click([3, 5]);
  await page.mouse.move(5, 300);
  await page.waitForTimeout(400);
  check(await page.locator("#artarius-hud .art-qi-bar").isVisible() && !(await page.locator(".art-right").isVisible()),
    "щелчок осмотром ставит плашку на гекс, большое окно не открывается");
  {
    const hb = await page.locator("#artarius-hud .art-qi-bar").boundingBox();
    const c = await at([3, 5]);
    check(hb && hb.y + hb.height <= c.y && Math.abs(hb.x + (hb.width / 2) - c.x) < 6, "плашка стоит над гексом по центру");
    const plate = await page.locator("#artarius-hud .art-qi-bar").textContent();
    check(plate.includes("3:5"), `сводка гекса на плашке: ${plate.trim().replace(/\s+/g, " ")}`);
    check(await page.locator('#artarius-hud .art-qi-bar [data-action="hudLine"]').count() === 1, "на плашке все три инструмента");
  }
  await shot(page, "hud");
  await hud("hudDetails");
  check(await page.locator(".art-right").isVisible(), "кнопка «Подробно» открывает карточку гекса");
  const sections = await page.locator(".art-right .art-csec > .art-lab").allTextContents();
  check(sections.length === 3, `в карточке зоны, метки и линии: ${sections.join(" | ")}`);
  const markId = await ev(() => window.art.studio.contents().marks[0].id);
  await act("openItem", `[data-id="${markId}"]`);
  check(!(await page.locator(`#artarius-ui [data-key="${markId}:name"]`).count()), "раскрытая строка только показывает, без полей");
  await act("editItem", `[data-id="${markId}"]`);
  await page.fill(`#artarius-ui [data-key="${markId}:name"]`, "Винтерфол-на-Скале");
  // 0.9.2: демиургов отмечают галочками, можно нескольких или никого.
  await page.locator(`#artarius-ui [data-change="toggleDemiurge"][data-id="${markId}"][data-actor="a-ice"]`).check();
  await shot(page, "demiurges");
  // 1.2.1: свой значок метки поверх значка типа: «Сменить» раскрывает выбор, «Как у типа» снимает.
  {
    const style = () => ev(id => window.art.backend.atlas.get(id).system.style ?? {}, markId);
    await act("markIconToggle", `[data-id="${markId}"]`);
    check(await page.locator("#artarius-ui .art-right .art-icons .art-icon-pick").count() > 5, "«Сменить» раскрывает выбор значка метки");
    const pick = page.locator('#artarius-ui .art-right [data-action="markIconPick"]').nth(3);
    const want = await pick.getAttribute("data-icon");
    await pick.click();
    await page.waitForTimeout(100);
    check((await style()).icon === want, `значок записан в метку: ${want}`);
    check(await page.locator(`#artarius-ui [data-action="markIconReset"][data-id="${markId}"]`).count() === 1, "у своего значка есть «Как у типа»");
    await shot(page, "mark-icon");
    await act("markIconReset", `[data-id="${markId}"]`);
    await page.waitForTimeout(100);
    check((await style()).icon === undefined, "«Как у типа» возвращает значок типа");
    await act("markIconToggle", `[data-id="${markId}"]`);
    check(!(await page.locator('#artarius-ui .art-right [data-action="markIconPick"]').count()), "«Свернуть» прячет выбор");
  }
  // 1.0: статусы и аспекты метки берутся из общего списка; новое название заводится в нём же.
  const ENT = `#artarius-ui .art-entries[data-drop-feature="${markId}"]`;
  check(await page.locator(ENT).count() === 1, "в правке метки блок «Статусы и аспекты»");
  const pickNew = async (q, kind, extra = "") => {
    await page.locator(`${ENT} [data-action="aspectPickOpen"][data-id="${markId}"]${extra}`).first().click();
    await page.fill('#artarius-ui [data-key="apick-q"]', q);
    await act("aspectPickCreate", `[data-kind="${kind}"]`);
    await page.waitForTimeout(60);
  };
  await pickNew("Голод", "status", ":not([data-n])");
  await page.fill(`#artarius-ui [data-key="${markId}:statuses.0.max"]`, "10");
  await page.locator(`#artarius-ui [data-key="${markId}:statuses.0.max"]`).blur();
  await ev(() => window.art.studio.flush());
  await act("stepLevel", `[data-id="${markId}"][data-path="statuses"][data-delta="1"]`);
  await act("stepLevel", `[data-id="${markId}"][data-path="statuses"][data-delta="1"]`);
  await act("stepLevel", `[data-id="${markId}"][data-path="statuses"][data-delta="-1"]`);
  await ev(() => window.art.studio.flush());
  a = await atlas();
  let m = a.find(x => x.id === markId);
  const famine = await ev(() => window.art.studio.aspects().find(i => i.name === "Голод"));
  check(m.name === "Винтерфол-на-Скале" && m.demiurge === "a-ice" && m.demiurges.join() === "a-ice" && m.statuses[0].name === "Голод" && m.statuses[0].value === 1 && m.statuses[0].max === 10, "имя, демиург и статус «Голод (1/10)» сохранены");
  check(famine?.system.kind === "status" && m.statuses[0].itemId === famine.id, "новый статус попал в общий список «Статусы и аспекты»");
  // Готовый статус выбирается по названию: второй «Голод» не заводится.
  await page.locator(`${ENT} [data-action="aspectPickOpen"]:not([data-n])`).first().click();
  await page.fill('#artarius-ui [data-key="apick-q"]', "голо");
  check(!(await page.locator('#artarius-ui [data-action="aspectPickRow"]').allTextContents()).some(t => t.includes("Голод")), "уже висящий на метке «Голод» в списке не предлагается");
  await page.fill('#artarius-ui [data-key="apick-q"]', "голод");
  check(!(await page.locator('#artarius-ui [data-action="aspectPickCreate"][data-kind="status"]').count()), "«Голод» уже есть: нового такого не предлагается");
  await page.locator('#artarius-ui [data-action="aspectPickOpen"][data-id="' + markId + '"]:not([data-n])').first().click();
  await pickNew("Защищённая крепость", "aspect", ":not([data-n])");
  await pickNew("Осада", "status", '[data-n="0"]');
  a = await atlas();
  m = a.find(x => x.id === markId);
  check(m.aspects[0]?.name === "Защищённая крепость" && m.aspects[0].statuses[0]?.name === "Осада", "статус лёг внутрь аспекта кнопкой «Статус в аспект»");
  await page.fill(`#artarius-ui [data-key="${markId}:aspects.0.max"]`, "3");
  await page.locator(`#artarius-ui [data-key="${markId}:aspects.0.max"]`).blur();
  await ev(() => window.art.studio.flush());
  await act("stepLevel", `[data-id="${markId}"][data-path="aspects"][data-n="0"][data-delta="1"]`);
  await act("removeStatus", `[data-id="${markId}"][data-path="aspects.0.statuses"]`);
  await ev(() => window.art.studio.flush());
  a = await atlas();
  m = a.find(x => x.id === markId);
  check(m.statuses.length === 1 && m.aspects.length === 1 && m.aspects[0].value === 1 && !m.aspects[0].statuses.length, "ступени аспекта и снятие статуса из аспекта работают");
  check(await page.locator(`${ENT} .art-erow`).count() === 2, "в блоке строки статуса и аспекта");
  await act("removeStatus", `[data-id="${markId}"][data-path="statuses"]`);
  // Снятый статус находится по началу названия и ложится тот же предмет, без копии.
  await page.locator(`${ENT} [data-action="aspectPickOpen"]:not([data-n])`).first().click();
  await page.fill('#artarius-ui [data-key="apick-q"]', "голо");
  await page.locator('#artarius-ui [data-action="aspectPickRow"]', { hasText: "Голод" }).first().click();
  await ev(() => window.art.studio.flush());
  a = await atlas();
  m = a.find(x => x.id === markId);
  const famines = await ev(() => window.art.studio.aspects().filter(i => i.name === "Голод").length);
  check(m.statuses[0]?.itemId === famine.id && famines === 1, "поиск по началу названия выбирает готовый «Голод», второй не заводится");
  await act("removeStatus", `[data-id="${markId}"][data-path="statuses"]`);
  await page.fill(`#artarius-ui textarea[data-key="${markId}:text"]`, "Северная твердыня.");
  await page.locator(`#artarius-ui textarea[data-key="${markId}:text"]`).blur();
  await act("pan", `[data-id="${markId}"]`);
  check((await ev(() => window.art.backend.log.some(l => l[0] === "pan"))), "«Показать» наводит камеру");
  await shot(page, "card");
  const zoneId = await ev(() => window.art.studio.contents().zones[0].id);
  const before = (await atlas()).find(x => x.id === zoneId).cells;
  await act("editItem", `[data-id="${zoneId}"]`);
  if ( await page.locator(`#artarius-ui input[type="color"][data-key="${zoneId}:color"]`).count() ) {
    await page.locator(`#artarius-ui input[type="color"][data-key="${zoneId}:color"]`).fill("#3355aa");
  }
  // 1.0.1: «+ Добавить» сразу показывает «Новый статус»; плашки базовых статусов под блоком.
  const ZENT = `#artarius-ui .art-entries[data-drop-feature="${zoneId}"]`;
  await page.locator(`${ZENT} [data-action="aspectPickOpen"]:not([data-n])`).first().click();
  check(await page.locator(`${ZENT} [data-action="aspectPickNew"][data-kind="status"]`).count() === 1, "в «Добавить» строка «Новый статус» видна без поиска");
  await page.locator(`${ZENT} [data-action="aspectPickNew"][data-kind="status"]`).click();
  await page.fill('#artarius-ui [data-key="apick-q"]', "Засуха");
  await page.press('#artarius-ui [data-key="apick-q"]', "Enter");
  await page.waitForTimeout(80);
  await ev(() => window.art.studio.flush());
  let zs = (await atlas()).find(x => x.id === zoneId);
  const drought = await ev(() => window.art.studio.aspects().find(i => i.name === "Засуха"));
  check(drought?.system.kind === "status" && zs.statuses.some(x => x.itemId === drought.id), "«Новый статус» + Enter заводит статус в списке и вешает на зону");
  await page.locator(`${ZENT} [data-action="baseQuick"][data-key="plague"]`).click();
  await page.waitForTimeout(80);
  await ev(() => window.art.studio.flush());
  zs = (await atlas()).find(x => x.id === zoneId);
  check(zs.statuses.some(x => x.name === "Чума" && x.itemId), "плашка «Чума» кладёт статус из общего списка");
  check(!(await page.locator(`${ZENT} [data-action="baseQuick"][data-key="plague"]`).count()), "плашка висящего статуса пропадает");
  // Быстрый осмотр показывает статусы зоны, а не только меток.
  check(await page.locator("#artarius-hud .art-qi-asp", { hasText: "Чума" }).count() === 1, "статус зоны виден в быстром осмотре гекса");
  await act("removeCell", `[data-id="${zoneId}"]`);
  a = await atlas();
  check(a.find(x => x.id === zoneId).cells === before - 1, "«Убрать гекс из зоны» убирает осматриваемый гекс");
  await act("editItem", `[data-id="${markId}"]`);
  await act("deleteFeature", `[data-id="${markId}"]`);
  a = await atlas();
  check(!a.some(x => x.id === markId), "метка удалена из карточки");
  await act("closeRight");
  check(!(await page.locator(".art-right").isVisible()), "крестик закрывает карточку");

  /* 9б. Панель на гексе и метки как в Civ 5 ------------------------ */
  await act("tool", '[data-tool="mark"]');
  await act("tool", '[data-tool="select"]');
  await click([6, 6]);
  const marksAt = async cell => ev(([i, j]) => window.art.studio.markSlots().cells.get(`${i},${j}`)?.count ?? 0, cell);
  const before6 = await marksAt([6, 6]);
  await hud("hudMark");
  check(await page.locator("#artarius-hud .art-hud-menu").isVisible(), "кнопка метки на панели открывает выбор типа");
  const secondType = await ev(() => window.art.studio.typesOf("object")[1].id);
  await hud("quickMark", `[data-id="${secondType}"]`);
  check(!(await page.locator("#artarius-hud .art-hud-menu").count()), "после выбора типа меню закрывается");
  check((await ev(() => window.art.studio.markTypesForMenu()[0].id)) === secondType, "недавний тип встаёт первым в меню");
  await hud("hudMark");
  await hud("quickMark");
  await hud("hudMark");
  await hud("quickMark");
  check((await marksAt([6, 6])) === before6 + 3, "кнопка метки на панели ставит метку на этот гекс");
  check(await page.locator('#map [data-count="6,6"]').count() === 1, "на гексе со многими метками виден счётчик");
  {
    const slots = await ev(() => window.art.studio.markSlots().slots.filter(s => s.key === "6,6"));
    const r = await ev(() => window.art.backend.grid.radius);
    const c = await ev(() => window.art.backend.grid.center([6, 6]));
    const apart = slots.every((a1, n) => slots.every((b1, k) => k === n || Math.hypot(a1.x - b1.x, a1.y - b1.y) >= Math.min(a1.d, b1.d) * 0.95));
    const inside = slots.every(s1 => Math.hypot(s1.x - c.x, s1.y - c.y) + (s1.d / 2) <= r * 0.95);
    const big = slots.every(s1 => s1.d >= r * 0.6);
    check(apart && inside && big, "метки в гексе не налезают друг на друга, остаются в клетке и не мельчают");
  }
  await shot(page, "civ-marks");
  // Тащим одну метку из группы на соседний гекс.
  {
    const slot = await ev(() => window.art.studio.markSlots().slots.find(s => s.key === "6,6" && s.id));
    const from = await ev(pt => window.art.view.project(pt), { x: slot.x, y: slot.y });
    const to = await at([8, 7]);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
    check(await page.locator("#map .drop").count() === 1, "при перетаскивании подсвечен гекс, куда ляжет метка");
    await page.mouse.up();
    const moved = await ev(id => window.art.backend.atlas.get(id).system.geometry, slot.id);
    check(moved.cell.join() === "8,7" && (await marksAt([6, 6])) === before6 + 2, "метка перетащена зажатой кнопкой на другой гекс");
    const inspected = await ev(() => window.art.studio.inspected?.join());
    check(inspected === "6,6", "перетаскивание не переключает осматриваемый гекс");
  }
  await hud("hudDetails");
  check(await page.locator(".art-right .art-citem").count() === (await ev(() => { const c = window.art.studio.contents(); return c.zones.length + c.marks.length + c.lines.length; })), "«Подробно» открывает сжатую карточку со всем, что на гексе");
  await act("closeRight");
  await act("tool", '[data-tool="zone"]');
  await act("tool", '[data-tool="select"]');
  await click([6, 6]);
  const zonesBefore = await ev(() => window.art.studio.contents().zones.length);
  await hud("hudZone");
  check(await page.locator("#artarius-hud .art-hud-zones").isVisible(), "«Добавить в зону» открывает список зон");
  check(await page.locator('#artarius-hud .art-hud-zones [data-action="hudZoneAdd"]').count() > 0, "в списке уже созданные зоны");
  await shot(page, "hud-zones");
  {
    const far = await ev(() => {
      const s = window.art.studio, here = new Set(s.contents().zones.map(z => z.id));
      return s.zones().find(z => !here.has(z.id) && z.system.geometry.cells?.length)?.id ?? null;
    });
    if ( far ) {
      await page.click(`#artarius-hud [data-action="hudZoneAdd"][data-id="${far}"]`);
      await ev(() => window.art.studio.flush?.());
      check(await ev(id => window.art.studio.contents().zones.some(z => z.id === id), far), "гекс лёг в выбранную зону");
    } else {
      await page.click('#artarius-hud [data-action="hudZoneNew"]');
      check((await ev(() => window.art.studio.contents().zones.length)) >= Math.max(1, zonesBefore), "кнопка зоны на панели добавляет гекс в зону");
    }
  }
  {
    // Щелчок по метке выбирает её и панель не трогает, поэтому щёлкаем по краю гекса, мимо меток.
    const edge = await ev(() => { const { backend, view } = window.art; const c = backend.grid.center([6, 6]); return view.project({ x: c.x, y: c.y + backend.grid.radius * 0.82 }); });
    await page.mouse.click(edge.x, edge.y);
  }
  check(!(await page.locator("#artarius-hud .art-qi-bar").isVisible()), "повторный щелчок по гексу убирает плашку");
  await click([6, 6]);
  await hud("hudMark");
  await hud("toolHere");
  check((await ev(() => window.art.studio.tool)) === "mark" && (await ev(() => [...window.art.studio.selection.keys()].join("|"))) === "6,6", "«+» в меню плашки открывает окно меток с этим гексом");
  await act("tool", '[data-tool="select"]');

  /* 11. Игрок рисует и отправляет заявку --------------------------- */
  await user("fire");
  await act("tool", '[data-tool="zone"]');
  await newZone();
  await act("pickType", '[data-id="realm"]');
  await page.fill('#artarius-ui [data-key="zone-name"]', "Пепельный край");
  await drag([9, 12], [9, 15]);
  await act("attach");
  check((await ev(() => window.art.backend.flags.fire.draft && Object.keys(window.art.backend.flags.fire.draft).length)) === 1, "правка игрока ушла в черновик");
  check((await atlas()).every(x => x.name !== "Пепельный край"), "атлас без одобрения не меняется");
  await newZone();
  await act("newType", '[data-kind="area"]');
  await page.fill('#artarius-ui [data-key="tf-name"]', "Пепел");
  await page.selectOption('#artarius-ui select[data-model="typeForm.layerId"]', "terrain");
  await act("saveType");
  await click([10, 12]);
  await act("attach");
  await act("openQueue");
  const ashOp = await ev(() => Object.values(window.art.backend.flags.fire.draft).find(op => op.state?.name === "Пепел").id);
  await act("undoOp", `[data-id="${ashOp}"]`);
  check((await ev(() => Object.keys(window.art.backend.flags.fire.draft).length)) === 1, "отмена правки в черновике");
  await click([10, 12]);
  await act("attach");
  await page.fill('#artarius-ui [data-key="claim-title"]', "Огонь занимает пустоши");
  await act("submit");
  check((await ev(() => window.art.backend.flags.fire.claims.length)) === 1, "игрок отправил заявку");
  await shot(page, "player");

  await user("ice");
  await act("tool", '[data-tool="mark"]');
  await click([12, 12]);
  await act("placeMarks");
  await act("openQueue");
  check(!(await page.locator('#artarius-ui [data-action="submit"]').isDisabled()), "кнопка отправки доступна без очереди ходов");

  /* 12. Мастер решает --------------------------------------------- */
  await user("gm");
  await act("openQueue");
  const claimId = await ev(() => window.art.backend.claims()[0].claim.id);
  await act("preview", `[data-id="${claimId}"]`);
  check((await ev(() => window.art.studio.ghosts().length)) >= 2, "предпросмотр показывает правки на карте");
  const pans = await ev(() => window.art.backend.log.filter(([k]) => k === "pan").length);
  await act("claimGoTo", `[data-id="${claimId}"]`);
  check((await ev(() => window.art.backend.log.filter(([k]) => k === "pan").length)) === pans + 1, "«Перейти» ведёт камеру к заявке");
  await page.locator("#artarius-ui .art-diff summary").first().click();
  check(await page.locator("#artarius-ui .art-diff[open] table").count() === 1, "«было/стало» раскрывается под стрелкой");
  await shot(page, "queue");
  await act("checkAll");
  await act("applyChecked");
  a = await atlas();
  check(a.some(x => x.name === "Пепельный край") && (await ev(() => window.art.backend.atlasTypes.some(t => t.name === "Пепел"))), "пакетное принятие внесло заявку и личный тип игрока");
  await user("ice");
  await act("openQueue");
  await page.fill('#artarius-ui [data-key="claim-title"]', "Лёд");
  await act("submit");
  await user("gm");
  await act("openQueue");
  const iceClaim = await ev(() => window.art.backend.claims()[0].claim.id);
  await act("requestCheck", `[data-id="${iceClaim}"]`);
  await ev(() => { window.art.backend.promptAnswer = "Рано"; });
  await act("check", `[data-id="${iceClaim}"]`);
  await act("rejectChecked");
  check((await ev(() => window.art.backend.flags.ice.claims[0].status)) === "rejected", "отклонение с причиной");
  await user("ice");
  await act("openQueue");
  await act("returnToDraft");
  check((await ev(() => window.art.backend.flags.ice.claims.length)) === 0 && (await ev(() => Object.keys(window.art.backend.flags.ice.draft).length)) === 1, "отклонённая заявка вернулась в черновик");
  await user("fire");
  await act("openQueue");
  await act("dropClaim");
  check((await ev(() => window.art.backend.flags.fire.claims.length)) === 0, "принятую заявку можно убрать из списка");

  /* 13. Прочие кнопки меню ---------------------------------------- */
  await user("gm");
  await act("tool", '[data-tool="select"]');
  await act("help");

  /* 14. Свои слои в окне «Слои», мир в настройках (0.7.0, 0.9.9) --- */
  await act("openSettings");
  check(await page.locator("#artarius-ui .art-settings").isVisible(), "кнопка «Настройки» открывает окно настроек");
  check(!(await page.locator('#artarius-ui .art-settings [data-section="layers"], #artarius-ui .art-settings [data-section="area"]').count()), "в настройках нет слоёв и типов, только мир и права");
  await page.click('#artarius-layerbar [data-action="setMode"][data-mode="layers"]');
  await act("newLayer");
  await page.fill('#artarius-ui [data-key="lf-name"]', "Магия");
  await page.locator('#artarius-ui input[data-model="layerForm.exclusive"]').uncheck();
  await act("saveLayer");
  let layers = await ev(() => window.art.backend.layers());
  const magic = layers.findLast(l => l.name === "Магия");
  check(magic && magic.exclusive === false && layers.at(-1).id === magic.id, "новый слой «Магия» добавлен в конец, зоны накладываются");
  await act("layerUp", `[data-id="${magic.id}"]`);
  layers = await ev(() => window.art.backend.layers());
  check(layers.at(-2).id === magic.id, "слой поднимается выше");
  await page.fill('#artarius-ui [data-key="lf-name"]', "Чары");
  await page.press('#artarius-ui [data-key="lf-name"]', "Enter");
  check((await ev(() => window.art.backend.layers())).some(l => l.name === "Чары"), "слой переименован");
  await page.locator('#artarius-ui [data-change="layerLook"][data-look="opacity"]').fill("0.5");
  await page.locator('#artarius-ui [data-change="layerLook"][data-look="opacity"]').dispatchEvent("change");
  check((await ev(id => window.art.studio.layers.find(l => l.id === id)?.opacity, magic.id)) === 0.5, "прозрачность слоя задаётся ползунком");
  await act("layerLookReset", `[data-look="opacity"]`);
  await act("tool", '[data-tool="zone"]');
  await act("newType", '[data-kind="area"]');
  await page.fill('#artarius-ui [data-key="tf-name"]', "Аура");
  await page.selectOption('#artarius-ui select[data-model="typeForm.layerId"]', magic.id);
  await act("saveType");
  check((await ev(id => window.art.backend.atlasTypes.find(t => t.name === "Аура")?.layerId === id, magic.id)), "тип зоны лёг в свой слой");
  await act("tool", '[data-tool="select"]');
  if ( !(await page.locator("#artarius-ui > .art-layerwin").isVisible()) ) await page.click('#artarius-layerbar [data-action="setMode"][data-mode="layers"]');
  await act("pickLayer", `[data-id="${magic.id}"]`);
  await act("deleteLayer", `[data-id="${magic.id}"]`);
  layers = await ev(() => window.art.backend.layers());
  check(!layers.some(l => l.id === magic.id) && (await ev(() => window.art.backend.atlasTypes.find(t => t.name === "Аура")?.layerId)) === "overlay", "слой удалён, его типы переехали в «Прочее»");
  await act("pickLayer", '[data-id="terrain"]');
  check(!(await page.locator('#artarius-ui [data-action="deleteLayer"][data-id="terrain"]').count()), "местность удалить нельзя");
  await act("pickLayer", '[data-id="@coast"]').catch(async () => {
    await page.click('#artarius-ui [data-action="folderFold"][data-kind="view"][data-id="map"]');
    await act("pickLayer", '[data-id="@coast"]');
  });
  check(await page.locator('#artarius-ui [data-action="coastSet"]').count() > 0, "у береговой линии свой редактор вида");
  await shot(page, "coast");
  await page.keyboard.press("Escape");
  await act("openSettings");
  await act("settingsSection", '[data-section="world"]');
  check(await page.locator('#artarius-ui details[data-fold="settings"][open]').count() === 1, "во вкладке «Мир» настройки раскрыты, остальное свёрнуто");
  await page.fill('#artarius-ui [data-wf="settings.cols"]', "40");
  await ev(() => window.art.studio.changed("ui"));
  check((await page.inputValue('#artarius-ui [data-wf="settings.cols"]')) === "40", "набранное в полях «Мира» не стирается перерисовкой");
  await act("wfSettings");
  const saved = await ev(() => JSON.parse(window.art.backend.log.find(l => l[0] === "applyWorldSettings")[1]));
  check(saved.dims.cols === 40 && saved.world.baseColor === "#1f3b57", "«Сохранить» пишет размер поля и цвета");
  await page.click('#artarius-ui details[data-fold="azgaar"] > summary');
  await page.setInputFiles('#artarius-ui [data-wf-file="azgaar"]', { name: "map.json", mimeType: "application/json", buffer: Buffer.from('{"info":{}}') });
  await page.waitForTimeout(150);
  check(await page.locator('#artarius-ui details[data-fold="azgaar"][open]').count() === 1, "раскрытый раздел остаётся раскрытым");
  await page.click('#artarius-ui details[data-fold="azgaar"] [data-wf="azgaar.part.provinces"]');
  await act("wfImport");
  const imp = await ev(() => JSON.parse(window.art.backend.log.find(l => l[0] === "importAzgaar")[1]));
  check(imp.name === "map.json" && imp.options.parts.provinces === true && imp.options.parts.cultures === true, "импорт Azgaar берёт файл и галочки частей прямо из вкладки");
  await page.click('#artarius-ui details[data-fold="gen"] > summary');
  await act("wfQuickWorld");
  const q = await ev(() => JSON.parse(window.art.backend.log.find(l => l[0] === "generateWorld")[1]));
  check(q.clear === true && q.recipe === "" && q.seed && q.neutral === 0.5, "«Новый мир» одной кнопкой: случайное зерно, очистка, нейтральные объекты");
  await ev(() => { window.art.backend.log = window.art.backend.log.filter(l => l[0] !== "generateWorld"); });
  await page.click('#artarius-ui details[data-fold="gen-more"] > summary');
  await page.fill('#artarius-ui [data-wf="gen.seed"]', "abc");
  await act("wfGenerate");
  const g = await ev(() => JSON.parse(window.art.backend.log.find(l => l[0] === "generateWorld")[1]));
  check(g.seed === "abc" && g.water === 0.35 && g.realmCount === 2, "генератор запускается из вкладки с набранным зерном");
  await act("azgaar");
  check((await ev(() => ["azgaar", "guide"].every(k => window.art.backend.log.some(l => l[0] === k)))), "Azgaar открывается и отдельным окном, справка — своим");
  await act("closeSettings");
  check(!(await page.locator("#artarius-ui .art-settings").isVisible()), "крестик закрывает настройки");
  await act("rightTab", '[data-tab="tile"]');
  await act("tool", '[data-tool="select"]');
  check(await page.locator(".art-left").isVisible(), "повторный щелчок по инструменту его не выключает");
  await act("toggleMenu", ".art-icon-btn");
  check(!(await page.locator(".art-left").isVisible()), "крестик в шапке убирает панель инструмента");
  await shot(page, "end");

  // 0.6.2: значки-маски (палитра, панель на гексе, карточки) грузятся по полному адресу.
  await ev(() => window.art.studio.setTool("mark", { toggle: false }));
  await page.waitForTimeout(100);
  const masks = await ev(async () => {
    const urls = [...document.querySelectorAll(".art-mask")]
      .map(el => (getComputedStyle(el).webkitMaskImage || getComputedStyle(el).maskImage || "").match(/url\("?(.*?)"?\)/)?.[1])
      .filter(Boolean);
    const bad = [];
    for ( const u of new Set(urls) ) if ( !(await fetch(u)).ok ) bad.push(u);
    return { n: urls.length, bad };
  });
  check(masks.n > 0 && !masks.bad.length, `значки-маски загружаются (${masks.n}, битых: ${masks.bad.join(", ")})`);

  // 0.6.3: палитра цвета не закрывается на каждом шаге, значок перекрашивается сразу, код цвета рядом.
  await act("newType", '[data-kind="object"]');
  const live = await ev(() => {
    const el = document.querySelector('#artarius-ui input[type="color"][data-model="typeForm.color"]');
    el.value = "#ff0000";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    // 1.0.1: образец значка типа метки — в рамке её формы (.art-mplate).
    const big = document.querySelector("#artarius-ui .art-icon-current .art-mplate");
    return { same: el.isConnected, c: big?.style.getPropertyValue("--c"), hex: el.nextElementSibling?.value };
  });
  check(live.same && live.c === "#ff0000" && live.hex === "#ff0000", "палитра остаётся открытой, значок и код меняются сразу");
  await ev(() => {
    const el = document.querySelector('#artarius-ui input[type="color"][data-model="typeForm.color"]');
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  check((await ev(() => window.art.studio.typeForm.color)) === "#ff0000", "цвет записан, когда палитру закрыли");
  await page.fill('#artarius-ui .art-color-hex[data-model="typeForm.color"]', "00ff00");
  await page.press('#artarius-ui .art-color-hex[data-model="typeForm.color"]', "Tab");
  check((await ev(() => window.art.studio.typeForm.color)) === "#00ff00", "код цвета вводится руками");
  await act("cancelType");

  /* 15. 0.8.0: осмотр нескольких гексов, порядок и форма меток ---- */
  await act("tool", '[data-tool="select"]');
  if ( await page.locator(".art-right").isVisible() ) await act("closeRight");
  await click([2, 12]);
  // Плашка 7А стоит над гексом: соседей ниже она не закрывает.
  await click([2, 13], ["Shift"]);
  await click([2, 14], ["Shift"]);
  check((await ev(() => window.art.studio.inspectCells().length)) === 3, "Shift-щелчки осматривают три гекса");
  check((await page.locator("#artarius-hud .art-qi-bar").innerText()).includes("Гексов: 3"), "плашка пишет, сколько гексов в осмотре");
  await click([2, 12]);
  check((await ev(() => window.art.studio.multi)) === false, "простой щелчок возвращает осмотр одного гекса");
  await ev(async () => {
    const s = window.art.studio;
    const types = s.typesOf("object");
    for ( const t of types.slice(0, 2) ) { s.mark.typeId = t.id; s.mark.name = t.name; await s.placeMarks([[2, 12]]); }
  });
  await click([2, 12]);
  await click([2, 12]);
  const ids = await ev(() => window.art.studio.contents().marks.map(m => m.id));
  check(ids.length === 2, "на гексе две метки");
  await hud("hudDetails");
  // 1.1: стрелки и ручка прямо в строке метки, без правки.
  await act("markEarlier", `[data-id="${ids[1]}"]`);
  check((await ev(() => window.art.studio.contents().marks.map(m => m.id).join())) === [ids[1], ids[0]].join(), "стрелка «Раньше» в строке меняет порядок меток");
  await page.locator(`#artarius-ui [data-drag-mark="${ids[0]}"] .art-grip`).dragTo(page.locator(`#artarius-ui [data-drag-mark="${ids[1]}"] .art-citem-main`));
  await page.waitForTimeout(100);
  check((await ev(() => window.art.studio.contents().marks.map(m => m.id).join())) === [ids[0], ids[1]].join(), "строку метки перетащили выше другой");
  await act("markLater", `[data-id="${ids[0]}"]`);
  check((await ev(() => window.art.studio.contents().marks.map(m => m.id).join())) === [ids[1], ids[0]].join(), "стрелка «Позже» в строке");
  await act("editItem", `[data-id="${ids[1]}"]`);
  await act("setShape", `[data-id="${ids[1]}"][data-shape="shield"]`);
  for (const [field, value] of [["color","#e9ce66"], ["iconColor","#ffddae"], ["bgColor","#551c28"]]) {
    const input = page.locator(`#artarius-ui input[data-id="${ids[1]}"][data-field="${field}"][data-hex]`).first();
    await input.fill(value);
    await input.blur();
    await page.waitForFunction(([id,key,v]) => window.art.studio.states.get(id)?.system.style[key] === v, [ids[1], field, value]);
    check(await input.inputValue() === value, `карточка сохранила цвет метки ${field}`);
  }
  check((await page.locator(`#map [data-mark="${ids[1]}"] [data-shape="shield"]`).count()) === 1, "форма метки «щит» видна на карте");

  /* 16. 0.9.0: линии соединяются, подсказка, края гексов, вид ------ */
  await act("closeRight");
  await act("tool", '[data-tool="line"]');
  await act("pickType", '[data-id="road"]');
  await act("lineMode", '[data-mode="hex"]');
  await click([10, 2]); await click([10, 5]);
  await page.fill('#artarius-ui [data-key="line-name"]', "Тракт");
  await act("finishLine");
  await click([10, 5]); await click([12, 8]);
  await act("finishLine");
  const roads = await ev(() => [...window.art.backend.atlas.values()].filter(s => s.system.typeId === "road"));
  check(roads.length === 1 && roads[0].name === "Тракт", "вторая дорога от конца первой стала её продолжением");
  // Между центрами гексов: на линии, но мимо меток (метка под курсором показала бы свою карточку).
  const m3 = await at([10, 3]), m4 = await at([10, 4]);
  const mid = { x: (m3.x + m4.x) / 2, y: (m3.y + m4.y) / 2 };
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.move(mid.x + 1, mid.y);
  check((await page.locator("#artarius-tip").isVisible()) && (await page.locator("#artarius-tip .art-hc-title").innerText()) === "Тракт", "наведение на линию показывает её название");
  check((await page.locator("#artarius-tip .art-hc-sub").innerText()).includes("Дорога"), "в карточке при наведении виден тип");
  await page.mouse.move(m3.x, m3.y);
  await page.mouse.move(m3.x + 1, m3.y);
  check((await page.locator("#artarius-tip .art-hc-sub").innerText()).length > 0 && (await page.locator("#artarius-tip .art-hc-title").innerText()) !== "Тракт", "наведение на метку показывает её карточку, а не линию под ней");
  await act("lineMode", '[data-mode="edge"]');
  await click([6, 12]); await click([6, 15]);
  check((await ev(() => window.art.studio.line.points.length)) > 4, "по краям гексов линия идёт по рёбрам клеток");
  await act("clearLine");
  await act("editType", '[data-id="road"]');
  await act("lineShape", '[data-v="rounded"]');
  await act("linePattern", '[data-v="dot"]');
  check((await page.locator("#artarius-ui .art-line-preview path[stroke-dasharray]").count()) === 1, "образец линии показывает точки");
  await act("saveType");
  check((await ev(() => window.art.backend.atlasTypes.find(t => t.id === "road").style.shape)) === "rounded", "вид типа линии сохранён");
  check((await page.locator('#map [data-line][data-shape="rounded"]').count()) >= 1, "линия на карте перерисована по новому виду");

  // 0.5.0: щелчок выбирает метку, Delete удаляет, Ctrl+Z возвращает, Ctrl+Shift+Z снова удаляет. Правая кнопка не удаляет.
  await act("closeRight").catch(() => {});
  await ev(() => { const s = window.art.studio; s.setTool("mark", { toggle: false }); s.mark.typeId = s.typesOf("object")[0].id; return s.placeMarks([[9, 9]]); });
  await ev(() => window.art.studio.setTool("select", { toggle: false }));
  const marksN = () => ev(() => [...window.art.backend.atlas.values()].filter(s => s.system.kind === "object").length);
  const marksBefore = await marksN();
  const mk = await ev(() => { const s = window.art.studio; const sl = s.markSlots().slots.find(x => x.cell[0] === 9 && x.cell[1] === 9); return { x: sl.x, y: sl.y }; });
  const scr = await ev(p => { const svg = document.querySelector("#map svg") ?? document.querySelector("svg"); const q = svg.createSVGPoint(); q.x = p.x; q.y = p.y; const r = q.matrixTransform(svg.getScreenCTM()); return { x: r.x, y: r.y }; }, mk);
  await page.mouse.click(scr.x, scr.y, { button: "right" });
  await page.waitForTimeout(100);
  check((await marksN()) === marksBefore, "правая кнопка метку не удаляет");
  await page.mouse.click(scr.x, scr.y);
  await page.waitForTimeout(100);
  check((await ev(() => window.art.studio.markSel.size)) === 1, "щелчок по метке выбирает её");
  check(await page.locator("#artarius-bar:not([hidden]) .art-bar-count").isVisible(), "внизу видна панель выбранных меток");
  await page.keyboard.press("Delete");
  await page.waitForTimeout(100);
  check((await marksN()) === marksBefore - 1, "Delete удаляет выбранную метку");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(150);
  check((await marksN()) === marksBefore, "Ctrl+Z возвращает удалённую метку");
  await page.keyboard.press("Control+Shift+z");
  await page.waitForTimeout(150);
  check((await marksN()) === marksBefore - 1, "Ctrl+Shift+Z снова удаляет");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(150);
  await page.keyboard.press("Shift+Space");
  await page.waitForTimeout(100);
  check(await page.locator("#art-goto-field").isVisible(), "Shift+Пробел открывает «Перейти к гексу»");
  await page.fill("#art-goto-field", "9 9");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  check((await ev(() => window.art.studio.inspected?.join(":"))) === "9:9", "переход по «9 9» открывает гекс 9:9");
  await ev(() => {
    const st = document.createElement("style");
    st.id = "foundry-like-buttons";
    st.textContent = "#artarius-ui button{display:flex;align-items:center;justify-content:center;flex:1 1 auto}";
    document.head.appendChild(st);
    const s = window.art.studio; s.setTool("mark", { toggle: false }); s.openTypeForm("object");
  });
  await page.waitForTimeout(200);
  const iw = await ev(() => document.querySelector(".art-icon-pick .art-icon-img")?.getBoundingClientRect().width ?? 0);
  check(iw >= 30, `значок в выборе виден под кнопками в стиле Foundry (${iw}px)`);
  const ac = await ev(() => { const b = document.querySelector(".art-icon-cats .art-btn.active"); const c = getComputedStyle(b); return [c.color, c.borderColor]; });
  check(ac[0] !== ac[1], "текст выбранной кнопки не красится в цвет рамки");
  // Стиль с id сильнее стилей модуля, чем стили Foundry: дальше снимки без него.
  await ev(() => document.getElementById("foundry-like-buttons")?.remove());

  /* 17. Игра с игроками: права и видимость -------------------------- */
  await ev(() => window.art.studio.openSettings("rights"));
  await page.waitForTimeout(150);
  await page.locator('#artarius-ui [data-change="permRole"][data-role="1"][data-perm="draw"]').uncheck();
  check((await ev(() => window.art.backend.permConfig?.roles?.[1]?.draw)) === false, "галочка права у роли пишет настройку");
  await shot(page, "rights");
  await ev(async () => {
    const s = window.art.studio; s.closeSettings?.();
    s.setTool("mark", { toggle: false }); await s.placeMarks([[3, 9]]); s.setTool("select", { toggle: false });
    s.inspect([3, 9], { toggle: false }); s.openDetails();
    s.editItem(s.contents().marks.at(-1).id);
  });
  await page.waitForTimeout(150);
  const vis = page.locator('#artarius-ui [data-change="visMode"]').first();
  check(await vis.count() === 1, "в карточке метки есть «Кто видит»");
  await vis.selectOption("gm");
  await page.waitForTimeout(150);
  check((await ev(() => [...window.art.backend.atlas.values()].some(x => x.system.visibility?.mode === "gm"))), "метку можно спрятать");
  await shot(page, "visibility");

  /* 18. Содержимое мира: папки типов, эмодзи, подписи, «Новый мир» --- */
  await ev(async () => {
    const s = window.art.studio;
    s.closeSettings?.();
    s.setTool("mark", { toggle: false });
    s.openTypeForm("object");
    Object.assign(s.typeForm, { name: "Дракон", emoji: "🐉", folder: "Чудовища" });
    await s.saveTypeForm();
  });
  await page.waitForTimeout(150);
  check((await page.locator("#artarius-ui .art-ucol-left .art-fh-name").allTextContents()).some(t => t.includes("Чудовища")), "типы меток лежат в папках");
  check(await page.locator("#artarius-ui .art-emoji").count() >= 1, "эмодзи вместо значка в списке типов");
  await shot(page, "folders");
  await ev(() => { const s = window.art.studio; s.setTool("zone", { toggle: false }); s.openTypeForm("area", "realm"); });
  await page.waitForTimeout(150);
  check(await page.locator('#artarius-ui [data-model="typeForm.labelMode"]').count() >= 1, "у типа зоны выбор подписи");
  await ev(() => { const s = window.art.studio; s.openSettings("world"); });
  await page.waitForTimeout(150);
  check(await page.locator('#artarius-ui [data-action="wfQuickWorld"]').count() === 1, "кнопка «Новый мир» во вкладке «Мир»");
  await shot(page, "world");

  /* 19. 0.9.3: режимы сверху, кисть внизу, пипетка, справочник, «Отменить» --- */
  await ev(() => { const s = window.art.studio; s.closeSettings?.(); s.setTool("select", { toggle: false }); s.closeRight?.(); });
  await page.waitForTimeout(100);
  check(await page.locator('#artarius-layerbar .art-mode[data-mode]').count() === 6, "внизу шесть режимов: Осмотр, Зоны, Метки, Линии, Заявки, Слои");
  check((await page.locator('#artarius-layerbar .art-mode[data-mode="layers"] .art-preset').count()) === 1, "у «Слоёв» видно название набора");
  await page.locator('#artarius-layerbar .art-mode[data-mode="zones"]').click();
  await page.waitForTimeout(120);
  check((await ev(() => window.art.studio.tool)) === "zone", "кнопка «Зоны» включает кисть зон");
  check(await page.locator('#artarius-layerbar .art-mode[data-mode="zones"].active').count() === 1, "режим подсвечен");
  check(await page.locator("#artarius-brushbar:not([hidden])").isVisible(), "внизу полоса кисти");
  const boxes = await ev(() => { const r = id => document.getElementById(id).getBoundingClientRect(); const m = r("artarius-layerbar").width ? document.querySelector("#artarius-layerbar .art-modes").getBoundingClientRect() : null; return { modes: m && { top: m.top, bottom: m.bottom, cx: (m.left + m.right) / 2 }, brush: r("artarius-brushbar"), w: innerWidth }; });
  check(boxes.modes && boxes.modes.bottom <= boxes.brush.top && boxes.brush.top - boxes.modes.bottom < 20 && Math.abs(boxes.modes.cx - boxes.w / 2) < 4, "режимы внизу по центру, прямо над кистью");
  await shot(page, "mode-zones");
  await page.mouse.click(5, 300);
  await page.keyboard.press("1");
  await page.waitForTimeout(120);
  check((await ev(() => window.art.studio.tool)) === "select", "клавиша 1 включает «Осмотр»");
  await page.keyboard.press("2");
  await page.waitForTimeout(120);
  check((await ev(() => window.art.studio.tool)) === "zone", "клавиша 2 включает «Зоны»");
  await page.locator('#artarius-brushbar [data-action="brushMode"][data-mode="erase"]').click();
  await page.waitForTimeout(80);
  check((await ev(() => window.art.studio.zone.erase)) === true, "ластик на полосе кисти");
  const realmCell = await ev(() => { const s = window.art.studio; const z = s.zones().find(z => s.typeById(z.system.typeId)?.layerId !== "terrain" && z.system.geometry.cells.length); return z ? { id: z.id, cell: z.system.geometry.cells[0] } : null; });
  if ( realmCell ) {
    await ev(c => { const s = window.art.studio; s.zone.target = "new"; s.eyedrop(c.cell); }, realmCell);
    await page.waitForTimeout(80);
    check((await ev(() => window.art.studio.zone.target)) === realmCell.id, "пипетка берёт зону с гекса");
  }
  await shot(page, "brush-bar");
  await page.locator('#artarius-brushbar [data-action="brushDone"]').click();
  await page.waitForTimeout(80);
  check((await ev(() => window.art.studio.tool)) === "select" && !(await page.locator("#artarius-brushbar").isVisible()), "«Готово» убирает кисть");
  await page.keyboard.press("6");
  await page.waitForTimeout(120);
  check(await page.locator("#artarius-ui > .art-layerwin").isVisible(), "клавиша 6 открывает окно слоёв");
  await page.keyboard.press("6");
  await page.waitForTimeout(120);
  check(!(await page.locator("#artarius-ui > .art-layerwin").isVisible()), "вторая 6 его закрывает");
  await page.keyboard.press("5");
  await page.waitForTimeout(120);
  check((await ev(() => window.art.studio.rightTab)) === "queue", "клавиша 5 открывает заявки");
  await page.locator('#artarius-ui [data-action="rightTab"][data-tab="catalog"]').click();
  await page.waitForTimeout(120);
  check(await page.locator("#artarius-ui .art-catalog .art-cat-item").count() > 0, "справочник показывает зоны, метки и линии");
  await page.locator("#artarius-ui .art-catalog .art-cat-item").first().click();
  await page.waitForTimeout(120);
  check(!!(await ev(() => window.art.studio.openId)) && (await ev(() => window.art.studio.rightTab)) === "tile", "щелчок в справочнике открывает карточку");
  await page.locator('#artarius-ui [data-action="rightTab"][data-tab="catalog"]').click();
  await page.waitForTimeout(100);
  await shot(page, "catalog");
  // Удаление метки: внизу «Удалено · Отменить», кнопка возвращает метку.
  await ev(() => { const s = window.art.studio; s.closeRight?.(); s.setTool("select", { toggle: false }); });
  const nMarks = await marksN();
  await ev(() => { const s = window.art.studio; const id = [...s.states.values()].find(x => x.system.kind === "object").id; return s.deleteMarks([id]); });
  await page.waitForTimeout(120);
  check(await page.locator("#artarius-toast:not([hidden])").isVisible(), "после удаления внизу «Отменить»");
  await shot(page, "toast");
  await page.locator('#artarius-toast [data-action="undo"]').click();
  await page.waitForTimeout(150);
  check((await marksN()) === nMarks && !(await page.locator("#artarius-toast").isVisible()), "«Отменить» возвращает метку");
  // Подсказки абзацами спрятаны под «?».
  await ev(() => window.art.studio.setMode("marks"));
  await page.waitForTimeout(100);
  const hintsOff = await page.locator("#artarius-ui .art-intro").count();
  await page.locator('#artarius-ui [data-action="toggleHints"]').first().click();
  await page.waitForTimeout(100);
  check(hintsOff === 0 && (await page.locator("#artarius-ui .art-intro").count()) > 0, "подсказки показываются по «?»");
  await page.locator('#artarius-ui [data-action="toggleHints"]').first().click();
  await ev(() => window.art.studio.setTool("select", { toggle: false }));

  /* 20. 0.9.9: папки, аспекты из окна на карточку ------------------- */
  await ev(() => { window.art.backend.prompt = async () => "Крепости"; });
  await act("tool", '[data-tool="mark"]');
  await act("newFolder", '[data-kind="object"]');
  await page.waitForTimeout(120);
  const fid = await ev(() => window.art.backend.folders().find(f => f.name === "Крепости")?.id);
  check(!!fid, "кнопка «Папка» заводит папку меток");
  await act("folderMenu", `[data-kind="object"][data-id="${fid}"]`);
  check(await page.locator('#artarius-ui .art-fmenu [data-action="folderRename"]').count() === 1, "у папки меню ⋮: переименовать, цвет, удалить");
  await act("folderColor", '[data-color]');
  check(!!(await ev(id => window.art.backend.folders().find(f => f.id === id)?.color, fid)), "цвет папки меняется из меню");
  await act("tool", '[data-tool="select"]');
  await ev(() => window.art.studio.toggleAspects(true));
  await page.waitForTimeout(150);
  const AW = "#artarius-ui > .art-aspectwin";
  // Пара предметов уже заведена из правки метки, базовый набор досыпаем через студию.
  if ( !(await ev(() => window.art.studio.aspects().some(i => i.system?.key === "haze-learned"))) ) await ev(() => window.art.studio.seedAspects());
  await page.waitForTimeout(200);
  check(await page.locator(`${AW} [data-drag-aspect]`).count() >= 4, "в окне «Статусы и аспекты» базовые аспекты и статусы");
  await shot(page, "aspects");
  // Поиск в окне: по названию статуса находится и сам статус, и аспект, в который он входит.
  await page.fill(`${AW} [data-key="aspectQ"]`, "марев");
  const found = await page.locator(`${AW} [data-drag-aspect] .art-ut-name`).allTextContents();
  check(found.length === 3 && ["Изучившие марево", "Скрыто маревом", "Ассимилированный Хвонами"].every(name => found.includes(name)), `поиск в окне «Статусы и аспекты»: ${found.join(", ")}`);
  await page.fill(`${AW} [data-key="aspectQ"]`, "");
  // 1.0.1: значок статуса выбирается как у метки — библиотека сразу на виду, эмодзи её прячет.
  await page.locator(`${AW} [data-action="newAspect"][data-kind="status"]`).click();
  await page.waitForTimeout(80);
  check(await page.locator(`${AW} .art-icons [data-action="aspectIcon"]`).count() > 5 && !(await page.locator(`${AW} details[data-fold="aicon-more"]`).count()),
    "в форме статуса значки видны сразу, без раскрывашки");
  await page.locator(`${AW} [data-action="aspectIconCat"][data-cat="danger"]`).click();
  check(await page.locator(`${AW} .art-icons [data-action="aspectIconPick"]`).count() > 0, "раздел библиотеки картинок открывается кнопкой, как у меток");
  await page.fill(`${AW} [data-key="af-emoji"]`, "🔥");
  await page.waitForTimeout(80);
  check(!(await page.locator(`${AW} .art-icons`).count()) && (await page.locator(`${AW} .art-thead .art-emoji`).textContent()) === "🔥",
    "эмодзи прячет библиотеку и сразу виден в образце");
  await page.fill(`${AW} [data-key="af-emoji"]`, "");
  await page.waitForTimeout(80);
  check(await page.locator(`${AW} .art-icons`).count() === 1, "без эмодзи библиотека возвращается");
  // «+ Статус» в форме аспекта: новый статус вписывается прямо там.
  await page.locator(`${AW} [data-action="aspectKind"][data-v="aspect"]`).click();
  await page.fill(`${AW} [data-key="af-name"]`, "Проклятие");
  await page.locator(`${AW} [data-action="aspectPickOpen"][data-form="1"]`).click();
  await page.locator(`${AW} [data-action="aspectPickNew"][data-kind="status"]`).click();
  await page.fill(`${AW} [data-key="apick-q"]`, "Порча");
  await page.press(`${AW} [data-key="apick-q"]`, "Enter");
  await page.waitForTimeout(120);
  const curse = await ev(() => { const s = window.art.studio; const it = s.aspects().find(i => i.name === "Порча"); return { it: it?.system.kind, inForm: !!it && (s.aspectForm?.statusIds ?? []).includes(it.id), name: s.aspectForm?.name }; });
  check(curse.it === "status" && curse.inForm && curse.name === "Проклятие", "в форме аспекта «Новый статус» заводит статус и кладёт его в аспект");
  await ev(() => { window.art.studio.aspectForm = null; window.art.studio.aspectPick = null; window.art.studio.changed("ui"); });
  const zoneHere = await ev(() => {
    const s = window.art.studio;
    s.setTool("select", { toggle: false });
    for ( const z of s.zones() ) {
      for ( const c of z.system.geometry.cells ?? [] ) {
        s.inspect(c, { toggle: false });
        const id = s.contents().zones[0]?.id;
        if ( id ) { s.openDetails(); return id; }
      }
    }
    return null;
  });
  await page.waitForTimeout(150);
  const tile = page.locator(`${AW} [data-drag-aspect]`).first();
  const aspId = await tile.getAttribute("data-drag-aspect");
  await tile.dragTo(page.locator(`#artarius-ui .art-right [data-drop-feature="${zoneHere}"]`));
  await page.waitForTimeout(200);
  check((await ev(([z, a]) => window.art.studio.aspectHosts(a).some(h => h.state.id === z), [zoneHere, aspId])), "аспект перетащен из окна на зону в карточке");
  await act("openItem", `[data-id="${zoneHere}"]`);
  check(await page.locator(`#artarius-ui .art-citem.open .art-chip`).count() >= 1, "в сжатой карточке аспект виден значком");
  await shot(page, "card-aspect");
  await ev(() => window.art.studio.toggleAspects(false));

  const pageErrors = await ev(() => window.artErrors);
  assert.deepEqual([...errors, ...pageErrors], [], "ошибок в консоли нет");
  console.log("✓ ошибок в консоли нет");
  await browser.close();
  server.close();
})().catch(err => { console.error("✗", err.message); process.exit(1); });
