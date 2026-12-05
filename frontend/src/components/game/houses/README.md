# Разные дома — `HouseVariant`

Задача владельца (05.12.2026): «у них дома разные должны быть, а не одного формата».

`HouseVariants.tsx` — 9 стилей × 5 стадий в изометрии макета (2:1, палитра `cityArt.houseArt` / `BuildingArt` / `ProjectHouse`).

| id | Название (`HOUSE_STYLES`) |
|---|---|
| `cottage` | Домик с черепицей |
| `cube` | Современный куб |
| `tower` | Башенка |
| `studio` | Студия с вывеской |
| `loft` | Лофт |
| `yurt` | Юрта |
| `balcony` | Двухэтажный с балконом |
| `rooftop` | Дом с садом на крыше |
| `aframe` | Домик-шалаш |

Стадии (`HOUSE_STAGE_NAMES`): 1 — фундамент, 2 — стены, 3 — крыша, 4 — готов, 5 — улучшен (флаг, гирлянда, свечение).

```tsx
import { HouseVariant, houseStyleFor } from '@/components/game/houses/HouseVariants'

<HouseVariant
  style={houseStyleFor(user.id, user.role)} // свой стиль у каждого, всегда тот же
  stage={4}                                  // 1…5
  color={look.shirt}                         // крыша и детали; по умолчанию #60A5FA
  lit smoke sleeping={false}                 // свет в окнах, дым, «спит» (со стадии 3)
  night={isDark} size={96}
/>
```

- **Рамка:** viewBox 96×96, «ноги» дома (центр участка) — точка **(48, 76)**, то есть 50% ширины и 79% высоты. Если в рамке размера `size` дом должен стоять ногами в точке (X, Y): `left = X − size/2`, `top = Y − size·76/96`. У башенки флаг и «z z z» выходят выше рамки (`overflow: visible`).
- `houseStyleFor(id, role?)`: хэш id. Роль даёт своему стилю двойной вес (SMM → студия, дизайн и монтаж → лофт, продажи → двухэтажный, разработка → куб, руководство → башенка), но дома всё равно остаются разными. Если человек купил стиль в магазине, передавайте купленный стиль вместо `houseStyleFor`.
- `houseStageForLevel(level)` — стадия дома человека от уровня (ур. 1–2 — дом с крышей в своём стиле, 3–6 — готов, 7+ — улучшен; фундамента у людей нет — сезон с нуля не должен делать город полем плит); одна для «Моего города» и главного города.
- `houseStageFrom(stage, upgraded?)` переводит стадию стройки `ProjectHouse` (`pit | foundation | walls | roof | done`) в 1…5.
- `ground={false}` убирает участок, если сцена рисует свою площадку. `label` даёт `role="img"`; без него рисунок скрыт от экранного диктора (`aria-hidden`), подпись даёт кнопка рядом.
- Анимации: `houses.css`, префикс `hv-`, только transform и opacity, при `prefers-reduced-motion` стоят.

## Главный город — `pages/game/design/city/CityScene.tsx`, `HouseEnt`

Сейчас все дома одинаковые: `houseArt()` из `cityArt.ts`, `<svg 96×80>` с «ногами» в (48, 60). Замена:

```tsx
const style = houseStyleFor(h.userId, h.roleLabel)
// вместо <svg className="gc-hsvg" … viewBox="0 0 96 80">…</svg>:
<span className="gc-hsvg" style={{ position: 'absolute', left: 0, top: -16, opacity: dim }} aria-hidden="true">
  <HouseVariant style={style} stage={4} color={h.look?.shirt} lit={light && !home}
    smoke={heat} sleeping={home} night={night} ground={false} size={96} />
</span>
```

`top: -16`: у нового рисунка «ноги» на 16 px ниже (76 против 60), поэтому рамку поднимаем. Колодец и сад из `houseArt` (вода = Telegram, сад = без переработок) остаются: рисуются отдельным `<svg 96×80>` поверх, слои `well*`, `soil`, `bush`, `bloom*`, `stem`. Стадия 5 — когда у человека есть улучшение (монеты, рекорд недели).

## «Мой город» — `pages/game/TownMap.tsx` (свой дом) и `design/me/MyTownScene.tsx`

Свой дом с коммуналкой (`UtilityHouse`, рамка 132×110, «ноги» в 66, 82.5):

```tsx
<span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 82.5 - 132 * 76 / 96 }}>
  <HouseVariant style={myStyle} stage={myStage} color={me.look.shirt} lit={light}
    smoke={u.shift === true} night={night} size={132} />
</span>
```

Дома-проекты (`ProjectHouse`) показывают прогресс месяца пунктиром и этажами, их не трогаем. Если хочется разнообразия и там: `style={houseStyleFor(h.id)}` и `stage={houseStageFrom(h.stage, h.level >= 3)}`, рамка 110×110 с `top = 128 − 110·76/96`.
