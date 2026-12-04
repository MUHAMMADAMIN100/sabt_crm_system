# Спрайты «Игры» (`components/game/art`)

Перенос один в один из макета (`Npc.dc.html`, `Building.dc.html`, «Набор движения» из `Buildings.dc.html`). Геометрия сверена с `renderVals()` макета: 14 080 сочетаний зданий и 1 600 сочетаний человечков, расхождений 0.

| Новый | Заменяет | Что в пропсах |
|---|---|---|
| `NpcArt.tsx` | `../Npc.tsx` | Те же пропсы, плюс `style`. Подписей не рисует: имя ставит страница (только имя, без должности). |
| `BuildingArt.tsx` | `../Building.tsx` | Те же пропсы и `BUILDING_NAMES`. Новые пропсы по умолчанию выключены: `lot` (участок), `empty` (пустой участок без здания — бизнес с нуля, 05.12.2026), `warm` (тёплое пятно, в Town `warm={lit}`), `goldGlow` («построено», CeoTown), `crane` (кран рядом, Town и MobileTown), `scaffold` (леса и кран поверх, CeoTown), `craneDelay`, `thick` (толстые линии крана; по умолчанию при размере меньше 100 px), `style`. |
| `art.css` | анимации спрайтов из `lib/game/motion.css` | Те же ключевые кадры с префиксом `ga-`, только transform и opacity, при `prefers-reduced-motion` всё стоит. |

- Заменить можно одной строкой импорта: `import Npc from '@/components/game/art/NpcArt'`, `import Building, { BUILDING_NAMES } from '@/components/game/art/BuildingArt'`.
- Состояния здания: строится — `crane` или `scaffold`; готово — `ready`; стоит без людей — `lit={false}` (окна тёмные, маячок серый); просрочка — `late`; смена открыта — `smoke`.
- Всё, что макет рисует вокруг здания, лежит в том же SVG (viewBox 120): позиция на карте прежняя, отдельных `span` не нужно.
- Тени — отдельные эллипсы, без `filter`. Градиенты (`warm`, `goldGlow`) — в `<defs>` с id из `useId`. Компоненты обёрнуты в `React.memo`.
- `BadgeArt` не нужен: `../Badge.tsx` уже совпадает с `Badge.dc.html`. `Citadel.tsx` и `IsoGround.tsx` тоже совпадают с макетом. Дома (`houseArt`) уже перенесены в `pages/game/ProjectHouse.tsx` и `UtilityHouse.tsx`.
