# База клиентов Samad (19.12.2026)

Владелец 19.12.2026: «База клиентов» в меню раскрывается, как «Сотрудники»: «База WeBrand» (нынешняя) и «База Samad». База Samad — клиенты-застройщики проекта Samad; устроена как копия нынешней базы, начинается с нуля. Доступ к ней владелец включает сам одному-двум менеджерам.

**Переименование (19.12.2026, вечер).** Утром база вышла как «База Sabt» (`/clients/sabt`, `/api/sabt-clients`, право `sabt.clients`, `base = 'sabt'`). Владелец: «это уже не база Sabt, а база Samad». Всё переименовано: адреса `/clients/samad`, `/api/samad-clients`, право `samad.clients`, `base = 'samad'`. Миграция `1854000000000-ClientLeadBaseSamad` переносит уже заведённых клиентов и выданные/запрещённые права (`users.extraPermissions` / `deniedPermissions`). Старая ссылка `/clients/sabt` на сайте ведёт на `/clients/samad`.

**Чем форма отличается от WeBrand (19.12.2026):** сфера деятельности — застройщики, поэтому у нового клиента поле «Сфера» сразу «Застройка» (у существующих не подставляется); в «Источнике» кроме списка WeBrand есть «WhatsApp» (рядом с «Instagram»). Справочники — `BASE_FORM` в `components/sales/leadBase.ts`.

## 1. Решения

1. **Одна таблица `client_leads`, новая колонка `base`** — `'webrand'` (по умолчанию, все нынешние клиенты) или `'samad'`. Миграция `1853000000000-ClientLeadBase`: `ADD COLUMN IF NOT EXISTS base varchar(16) NOT NULL DEFAULT 'webrand'` + индекс по `base`; начинается с `hasTable('client_leads')`. Данные не меняются.
2. **Доступ — одно право `samad.clients`** («База Samad — просмотр и работа», раздел «Клиенты» в «Доступах сотрудников»). По умолчанию только у основателя; остальным владелец включает сам. Право даёт всё внутри базы Samad: смотреть, добавлять, править, удалять, звонки, комментарии, встречи.
3. **В базе Samad все с доступом видят всех клиентов Samad.** Ответственным можно поставить основателя или любого человека с правом `samad.clients` (активного, не заблокированного). Правила «менеджер продаж своего направления» к базе Samad не применяются.
4. **Направление (СММ / Разработка) в базе Samad не используется** — `direction` = null, поле в форме скрыто. Этапы воронки, причины отказа, следующее действие, дубли, звонки, встречи — как в базе WeBrand.
5. **Клиенты Samad нигде не считаются как WeBrand:** аналитика и заявки «Продаж», KPI и план продаж менеджеров, поздравления KPI, «Сегодня»/повестка продаж, «Игра», «Схемы бизнеса» (воронки и итоги WeBrand; область Samad «Схем» считает только «Базу Samad» — SCHEMES_SPEC §3.4, 19.12.2026), цели «Компаса», «Директ» (лиды Instagram идут только в базу WeBrand), ИИ-распределение лидов, передача в работу / создание проекта WeBrand (handoff), Telegram-бот продаж. Каждый такой запрос к `client_leads` фильтрует `base = 'webrand'`.
6. **Работает для обеих баз:** личные напоминания ответственному о следующем действии, встречи в календаре ответственного, задачи-встречи.
7. **Нынешние адреса `/api/clients/*` и `/api/samad-clients/...` не пересекаются:** `/api/clients/*` и `/api/sales/leads/:id/*` видят и меняют только `base = 'webrand'` (клиент Samad по id → 404). База Samad — только через `/api/samad-clients/*`.
8. **«Войти как»** — как везде: действует право того, под кем вошли.

## 2. Сервер `/api/samad-clients` (все методы: `JwtAuthGuard, PermissionsGuard`, `@RequirePerm('samad.clients')` на КАЖДОМ методе)

Тела и ответы — те же, что у соответствующих адресов базы WeBrand.

| Метод | Адрес | Как у WeBrand |
|---|---|---|
| GET | `/samad-clients/list` | `/clients/list` |
| GET | `/samad-clients/board` | `/clients/board` |
| GET | `/samad-clients/stats` | `/clients/stats` |
| GET | `/samad-clients/owners` | новый: `[{ id, name, avatar }]` — кого можно сделать ответственным (основатель + у кого право) |
| GET | `/samad-clients/settings` | `/sales/settings` (только чтение) |
| GET | `/samad-clients` | `/clients` |
| POST | `/samad-clients` | `/clients` (base = 'samad', direction = null) |
| POST | `/samad-clients/call-request` | `/clients/call-request` |
| GET | `/samad-clients/:id` | `/clients/:id` |
| POST | `/samad-clients/:id/claim` | `/clients/:id/claim` |
| PATCH | `/samad-clients/:id` | `/clients/:id` |
| DELETE | `/samad-clients/:id` | `/clients/:id` |
| GET/POST… | `/samad-clients/leads/:id/calls` · `comments` · `emails` · `events` · `meeting` | `/sales/leads/:id/…` (те же методы и тела) |

Нет в базе Samad: KPI (`/clients/kpi*`), handoff, `/sales/agenda`, `/sales/analytics`.

## 3. Сайт

- Маршрут `/clients/samad` — та же страница базы (`ClientsPage`) с базой `samad`; `/clients` — база WeBrand как сейчас.
- `canAccessRoute('/clients/samad')` — только с правом `samad.clients` (правило раньше общего `/clients`).
- Меню: у кого обе базы — «База клиентов» раскрывается: «База WeBrand», «База Samad». Только Samad — один пункт «База Samad». Только WeBrand — как сейчас.
- Все запросы страницы, карточки лида и её окон идут на адреса своей базы; ключи React Query включают базу (кэши не смешиваются).
- В базе Samad скрыто: направление, KPI, передача в работу (handoff), всё, чего нет на сервере.
- Заголовок страницы: «База Samad»; пустая база — понятная подсказка, как добавить первого клиента.
