# Как подключить `TownDesignView` («Город бизнеса» по макету Town / MobileTown)

> **Подключено 04.12.2026** в `pages/game/TownPage.tsx`: обычный просмотр формата «Город» — этот вид; кнопка «Изменить карту» включает режим правки — прежний `town/TownMap.tsx` со всеми инструментами (его **не удалять**, п. 4–5 ниже устарели). Человечки — уже `art/NpcArt`.

1. `pages/game/TownPage.tsx`: `import TownDesignView from './design/town/TownDesignView'`. Блоки `{resources}`, `<section ref={mapBox}>` с `<TownMap …/>` и панели вокруг карты замените одним видом; `{header}` (вкладки, «Все бизнесы», «Город / Схема») передайте в `nav`:
   ```tsx
   <TownDesignView town={T} portfolio={pt} people={world.team} calc={calc} startupPath={world.startupPath}
     nav={header} onPick={pick} editMode={tool !== 'select'} onMoveBuilding={(id, x, y) => editTowns(ts => patchBuilding(ts, T.id, id, { x, y }))}
     onAction={(a, bid, uid) => (a === 'assign' ? openAssign(bid, uid) : upgrade(bid))} />
   ```
   `calc` — уже готовый `calcWorld(world.team, viewTowns)`: очереди людей по всем бизнесам (без него вид считает один город). `town` — из `viewTowns` (черновик), чтобы правки сразу были на карте.
2. `pick` — постоянный (`useCallback`), разбирает `kind`:
   - `'building'` → прежний `onBuilding(id, el)` (`bp.toggle(el, { kind: 'b', id })`);
   - `'npc'` → `id` — это userId; у человека на карте в `el.dataset` есть `jobId` и `buildingId` → `onPerson(buildingId, jobId, el)`; без них (полоса «Команда», идущий, «Свободные рабочие») — окно о самом человеке;
   - `'hall'` → окно с целью месяца (`T.goal`), `id` — id города. В `TownPop` добавьте вид `{ kind: 'hall' }`.
3. Окно над объектом — как сейчас: `<GamePopover anchor={bp.pop?.el ?? null} …>`. Вид сам подвигает карту к зданию, если «ближайшее улучшение», мини-карта или «Главный ход» показывают здание за краем окна, и только потом зовёт `onPick`.
4. Перетаскивание в режиме правки вид пока не делает: у кнопки здания есть `data-gt-b={id}`, `onMoveBuilding(id, x, y)` ждёт координаты земли (шаг 8, `unIso` из `lib/game/iso`). Состояния `scroller / zoom / box / view / mapHandlers` странице больше не нужны.
5. `pages/game/town/TownMap.tsx`: страница его больше не импортирует. `statusOf`, `VIEW_*` и тип `Tool` ещё берёт `TownPage` — перенесите `Tool` в страницу или `townLib`, а `VIEW_*` есть в `design/town/sceneLayout.ts`. После этого файл можно удалить. `TownPage.test.tsx` ждёт карточку выбранного здания (h2 «Заявки», группа «Команды») — переведите тесты на окошко над зданием (кнопка здания: `aria-label` «Почта «Заявки», ур. …»).
6. Телефон (< 768 px) вид переключает сам (`useNarrow(767)`); высоту задаёт `height` (по умолчанию: компьютер — окно карты `clamp(520px, 100dvh − 300px, 820px)`, телефон — `100dvh − 112px`).
7. Вид карты запоминается под ключами `game:view:town-design:<id>:d` и `…:m`. Стили подключаются сами (`town.css`, `motion.css`, `art.css`); обёртка `.gm` не нужна — цвета внутри `.gt`.
8. Здания уже из `components/game/art/BuildingArt` (кран у ближайших строек, на телефоне ещё участок и толстые линии). Человечки — `components/game/Npc`; на `art/NpcArt` меняется одной строкой импорта в `TownScene.tsx` и `TownPanels.tsx`.
9. v3 (05.12.2026): в полном экране (GameStage → `useStageFull()`) вид сам встаёт на всю высоту: без рамки, карта `flex: 1`. Карточка городка — `StageSide` (`game:panel:town-card`), мини-карта сворачивается в значок (`game:panel:town-mini`). Телефон — лист тянется пальцем (`StageSide force="sheet"`), кнопки масштаба над ним, «как было» — «заполнить» с центром на ратуше; в полном экране ресурсы — чипы, вид — `…:m-full`. Режим правки (`town/TownMap` в `TownPage`) в полном экране пока своей высоты — это окно карты страницы (f5).
10. v3.1 (05.12.2026): полосы «Команда» под картой нет (люди — в «Подробнее» карточки городка); карточка городка по умолчанию свёрнута (ключ `game:panel:town-card2`). Путь стартапа — `town/townLib.startupStep` («Разработка» → «MVP»).
