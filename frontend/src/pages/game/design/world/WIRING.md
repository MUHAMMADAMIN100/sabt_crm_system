# Как подключить WorldDesignView в pages/game/WorldPage.tsx

1. Импорт: `import WorldDesignView, { CAPITAL_ID, parseBuildingKey, type PickKind } from './design/world/WorldDesignView'`.
2. `data` — `q.data` (useQuery `gameKeys.world` → `gameApi.world`, как сейчас). `city` — `city.data ?? null` (`gameKeys.city` → `gameApi.city`): Цитадель на площади (v3.1: ресурсов клана и «Битвы месяца» нет — одна валюта, монеты). Пока city грузится, карта рисуется без неё.
3. Выбор: `const [sel, setSel] = useState<string | null>(null)` → `selectedTownId={sel}`, `onSelectTown={setSel}`. `null` или `CAPITAL_ID` — столица целиком (как в макете). id района (`'smm'`, `'dev'`) — столица с подсвеченным районом. id острова — этот бизнес.
4. Окошко над объектом: `const pop = useGamePopover<{ kind: PickKind; id: string }>()`, `onPick={(kind, id, el) => pop.toggle(el, { kind, id })}`, рядом `<GamePopover anchor={pop.pop?.el ?? null} onClose={pop.close} label=… className="gm">`.
   - `building`: id = `'townId:buildingId'` → `parseBuildingKey(id)`; расчёт здания — `calcWorld(data.team, data.towns)` из `town/townCalc` (тот же compute, что у карты).
   - `npc`: id = `WorldView.team[].id` (статус — `presence`, `statusText`).
   - `town`: id бизнеса или `CAPITAL_ID`. Панель справа уже обновилась; в окошке достаточно кнопки «Войти» (на телефоне двойной тап неудобен), можно и не открывать.
5. Вход: `onOpenTown={id => go(id === CAPITAL_ID ? '/game/city' : `/game/town/${id}`)}`, где `go = useGameNavigate()` из `town/townUi`. Вызывается двойным щелчком по острову/району/зданию и кнопками панели.
6. В `WorldScreen` заменить шапку, карту и сводку справа одним `<WorldDesignView … />`. В макете World нет «Трёх главных ходов» и списков «Нужна помощь / Ближайшие улучшения / Свободны»: если они нужны, класть отдельным блоком над или под WorldDesignView.
7. Обёртку `mx-auto w-full max-w-7xl` оставить. Корень `.gw` занимает ширину контейнера: от 1060 px — карта и панель 396 px рядом, уже — одной колонкой, на телефоне (< 768 px) — карта, карточки бизнесов списком, панель.
8. Проверка доступа (`canSeeCeo`), загрузка и ошибка — как сейчас. Вид карты (зум/сдвиг) запоминается в localStorage под ключом `game:view:world-map`.
9. v3 (05.12.2026): панель «Выбранный бизнес» — `components/game/StageSide` (`id="world"`, кнопка скрыть/показать, `game:panel:world`). В полном экране (GameStage → `useStageFull()`) карта на всё окно, панель слоем поверх; телефон — чипы ресурсов поверх карты и нижний лист (панель + карточки бизнесов), вид карты — `game:view:world-map:m-full`. Странице ничего менять не нужно; колокольчик «Куда смотреть» можно передать в `GameStage actions`.
10. v3.1 (05.12.2026): в полном экране (в оболочке игры — всегда) счётчики — чипами поверх карты; «Бизнесы» открываются форматом «Схема» (обзор всех бизнесов), ключ формата `game:format:world-v31`.
