# Директ: ИИ берёт номер и распределяет лида — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ИИ отвечает новым клиентам webrand.tj в Директе, берёт имя и номер, CRM сама создаёт лида и отдаёт его менеджеру продаж нужного направления, который на смене, по очереди.

**Architecture:** Новый подмодуль `backend/src/modules/direct/ai/` (правила, агент, сервис-оркестратор, контроллер) поверх существующего `DirectService`. `DirectService` получает два «крючка» (входящее сообщение клиента; исходящее сотрудника) и метод отправки от имени ИИ; ИИ-сервис подписывается на крючки при старте — без циклической зависимости. ИИ — `chatStep`/`transcribe` из `voice-assistant/ai` (OpenAI на уже подключённом ключе).

**Tech Stack:** NestJS 10, TypeORM + Postgres (миграции), jest; React + Vite + Tailwind (фронт `pages/direct`).

**Spec:** `docs/superpowers/specs/2026-11-23-direct-ai-leads-design.md`

## Global Constraints

- ИИ включается **только** для аккаунта, у которого в `direct_settings` ключ `ai:<accountId>` = `{ enabled: true }`. Выкладка — с выключенным (на проде записи нет).
- ИИ не называет цен, скидок, сроков, гарантий; пишет от имени WebRand; на прямой «ты бот?» — «автоматический помощник WebRand, менеджер подключится».
- Номер ИИ просит не больше **2** раз; тишина клиента **1 час** → чат менеджеру без лида; контроль **30 минут**.
- Направления: **smm** — соцсети, дизайн, логотип/брендинг, съёмка, реклама/таргет; **development** — сайты, интернет-магазины, приложения, боты, CRM/автоматизация; иначе `unknown`.
- Время — по Душанбе (`Asia/Dushanbe`); `work_shifts.startedAt` — `timestamp` без пояса в UTC (см. грабли проекта).
- Схема прода — только миграцией `backend/src/database/migrations/1838000000000-DirectAi.ts`; сущности — в файлах `*.entity.ts`.
- Тексты интерфейса — по-русски; красный — только ошибки/удаление, зелёный — только завершённое.
- Каждый коммит — в `main`, сообщение по-русски в стиле репозитория (`feat(direct): …`).

## Review Focus

1. **Эхо ИИ-сообщения посчитано «ответом из приложения»** → ИИ сам себя остановил. Ожидание: эхо своего сообщения ИИ не останавливает (тест в Task 4).
2. **Клиент пишет, пока ИИ думает**, или сотрудник ответил в эти секунды → ИИ не отправляет устаревший ответ; новые сообщения клиента получают ответ следующим ходом (тесты в Task 5).
3. **Перезапуск сервера посреди паузы-склейки** → ответ всё равно уходит (поминутный крон подхватывает; тест в Task 5).
4. **Номер в странных форматах** (`988 64 55 43`, `+992988645543`, `8 (988) 64-55-43`, `+7 916 …`, номер внутри фразы, буквы) → нормализуется или честно отвергается (тест в Task 2).
5. **Никого нет в продажах / все в отпуске** → лид без менеджера, чат свободный, сигнал основателю, без падения (тест в Task 2 и Task 5).

---

### Task 1: Схема — сущности и миграция

**Files:**
- Create: `backend/src/modules/direct/ai/direct-ai.entity.ts`
- Create: `backend/src/database/migrations/1838000000000-DirectAi.ts`
- Modify: `backend/src/modules/direct/direct.entity.ts` (DirectMessage: `byAi`, `transcript`)
- Modify: `backend/src/modules/clients/client-lead.entity.ts` (`fromAi`, `previousLeadId`)

**Interfaces — Produces:**
- `DirectMessage.byAi: boolean` (default false), `DirectMessage.transcript: string | null`.
- `ClientLead.fromAi: boolean` (default false), `ClientLead.previousLeadId: string | null` (uuid).
- `DirectAiSession` (`direct_ai_sessions`): `conversationId: uuid` (PK), `state: 'active' | 'done' | 'stopped'`, `name: string | null`, `phone: string | null`, `direction: 'smm' | 'development' | 'unknown' | null`, `phoneAsks: int = 0`, `summary: text | null`, `stopReason: varchar(32) | null`, `busyUntil: timestamptz | null`, `answeredUntil: timestamptz | null` (sentAt последнего сообщения клиента, на которое ИИ ответил), `lastAiAt: timestamptz | null`, `error: text | null`, `createdAt`, `updatedAt`.
- `DirectAiHandover` (`direct_ai_handovers`): `id uuid`, `conversationId uuid`, `leadId uuid | null`, `managerId uuid | null`, `reason: 'phone_received' | 'phone_refused' | 'needs_human' | 'not_sales' | 'silent' | 'ai_failed'`, `direction varchar(16) | null`, `topic varchar(80) | null`, `onShift boolean`, `clockStartAt timestamptz | null`, `contactedAt timestamptz | null`, `alertedAt timestamptz | null`, `createdAt timestamptz`. Индексы: `(managerId, createdAt)`, `(conversationId)`.

- [ ] **Step 1:** Сущности + миграция (`ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `down` удаляет добавленное). Сущности зарегистрировать в `DirectModule` (`TypeOrmModule.forFeature`).
- [ ] **Step 2:** `cd backend && npx tsc --noEmit -p tsconfig.json` — без ошибок. Локально: запуск бэкенда с `NODE_ENV=production`-подобным `migrationsRun` не нужен — проверить миграцию прогоном `npm run typeorm migration:run` (или как в package.json) на локальной базе `erp_db`; колонки и таблицы появились (`\d direct_ai_sessions`).
- [ ] **Step 3:** Commit `feat(direct): схема ИИ-ассистента — сессии, передачи, пометки лида`.

### Task 2: Чистые правила ИИ (без базы)

**Files:**
- Create: `backend/src/modules/direct/ai/direct-ai.rules.ts`
- Test: `backend/src/modules/direct/ai/direct-ai.rules.spec.ts`

**Interfaces — Produces:**
- `type AiDirection = 'smm' | 'development' | 'unknown'`
- `normalizePhone(raw: string): string | null` — 9 цифр (TJ) или `992`+9 → `'+992 XX XXX XX XX'`; 11 цифр с `8` или `7` в начале → `'+7' + последние 10`; иначе 10–15 цифр, если исходник начинался с `+` → `'+' + цифры`; иначе `null`. Номер ищется внутри фразы (первая последовательность из цифр, пробелов, `-`, `(`, `)`, `+`, где не меньше 9 цифр).
- `mayEngage(c: { aiEnabled: boolean; assigneeId: string | null; leadId: string | null; sessionState: 'active' | 'done' | 'stopped' | null; lastStaffOutAt: Date | null }, now: Date): boolean` — правила входа из спеки (сотрудник писал < 24 ч назад → false).
- `interface Candidate { id: string; name: string; directions: ('smm' | 'development')[]; onShift: boolean; absent: boolean; lastAiAt: Date | null }`
- `pickManager(cands: Candidate[], direction: AiDirection): { manager: Candidate; onShift: boolean } | null` — фильтр по направлению (`unknown` — все), без `absent`; среди `onShift`, если есть, иначе среди всех; минимальный `lastAiAt` (null — раньше всех), при равенстве — по `name` (localeCompare 'ru').
- `chooseReturning(found: { id: string; ownerId: string | null; status: string; direction: string | null; updatedAt: Date }[], direction: AiDirection): { attach: string | null; previous: string | null }` — открытый (не won/lost) того же направления (или любой открытый при `unknown`) → `attach` = самый свежий; иначе `previous` = самый свежий из найденных.
- `clockStart(handoverAt: Date, onShift: boolean, shiftStartedAt: Date | null, scheduleStartAt: Date | null): Date | null` — на смене → `handoverAt`; иначе минимум из известных будущих моментов (`> handoverAt`); ничего нет → `null` (крон пересчитает).

- [ ] **Step 1: Тесты** — `normalizePhone`: `'988 64 55 43'`→`'+992 988 64 55 43'`, `'+992988645543'`→то же, `'992-98-864-55-43'`→то же, `'8 (916) 123-45-67'`→`'+79161234567'`, `'+7 916 123 45 67'`→`'+79161234567'`, `'мой номер 988645543, звоните после 5'`→`'+992 988 64 55 43'`, `'12345'`→null, `'позвоните мне'`→null. `mayEngage`: свободный без лида → true; `assigneeId` → false; `leadId` → false; `state 'done'`/`'stopped'` → false; `aiEnabled=false` → false; сотрудник писал 23 ч назад → false, 25 ч → true. `pickManager`: направление smm берёт только smm-кандидатов; на смене приоритетнее; никто не на смене → среди всех; `absent` исключён; очередь по `lastAiAt` (null первым), равенство — по имени; `unknown` — все; пустой список / все absent → null. `chooseReturning`: открытый того же направления → attach; закрытый (`won`) → previous; другого направления → previous; два открытых → самый свежий.
- [ ] **Step 2:** `cd backend && npx jest src/modules/direct/ai/direct-ai.rules.spec.ts` → FAIL (нет модуля).
- [ ] **Step 3:** Реализация функций.
- [ ] **Step 4:** Тот же jest → PASS.
- [ ] **Step 5:** Commit `feat(direct): правила ИИ — вход в чат, телефон, распределение, повторный клиент`.

### Task 3: Агент — подсказка и инструменты

**Files:**
- Create: `backend/src/modules/direct/ai/direct-ai.agent.ts`
- Create: `backend/src/modules/direct/ai/direct-ai.prompt.ts` (подсказка + `DEFAULT_ABOUT` — описание WebRand без цен, по сайту webrand.tj)
- Test: `backend/src/modules/direct/ai/direct-ai.agent.spec.ts`
- Modify: `backend/src/modules/voice-assistant/ai/speech.ts` — `transcribe(audio, hint, prompt?: string)`: если `prompt` передан, используется вместо `speechPrompt(hint)`.

**Interfaces — Produces:**
- `interface AgentTurn { role: 'client' | 'ai' | 'staff'; text: string; at: Date }`
- `interface AgentInput { about: string; history: AgentTurn[]; known: { name: string | null; phone: string | null; direction: AiDirection | null; phoneAsks: number }; now: Date }`
- `interface AgentResult { reply: string | null; name: string | null; phone: string | null; direction: AiDirection | null; askedPhone: boolean; handover: { reason: 'phone_received' | 'phone_refused' | 'needs_human' | 'not_sales'; topic: string | null; summary: string | null } | null }`
- `runAgent(input: AgentInput, chat: typeof chatStep = chatStep): Promise<AgentResult>` — до 4 шагов; инструменты `save_contact({name?, phone?})` (телефон через `normalizePhone`, при `null` модель получает «номер неполный — переспросите»), `set_direction({direction})`, `ask_phone()` (учёт попыток; ответ инструмента сообщает номер попытки и «это последняя» на 2-й), `handover({reason, topic?, summary})`. `handover('phone_received')` без сохранённого телефона отвергается инструментом. Итоговый текст модели — `reply`. Ответ режется до 600 символов. Ошибка поставщиков — пробрасывается `AllChatFailed`.
- Константа `AI_LABEL = 'ИИ-ассистент'`.

- [ ] **Step 1: Тесты** с поддельным `chat` (очередь заранее заданных `ChatReply`): (а) `save_contact` с `'988645543'` → `result.phone === '+992 988 64 55 43'`, затем `handover('phone_received')` → `result.handover.reason === 'phone_received'`, `reply` — итоговый текст; (б) `save_contact` с `'123'` → `phone === null`, в истории для модели — сообщение инструмента с «неполный»; (в) `handover('phone_received')` без телефона → `handover === null`; (г) `ask_phone` дважды при `known.phoneAsks = 1` → второй вызов отвечает «попытки исчерпаны», `askedPhone === true`; (д) больше 4 шагов инструментов → возвращается последнее, без бесконечного цикла; (е) в системной подсказке есть `about`, запрет цен и правило «на языке клиента».
- [ ] **Step 2:** jest → FAIL. **Step 3:** реализация. **Step 4:** jest → PASS.
- [ ] **Step 5:** Commit `feat(direct): ИИ-агент Директа — подсказка и инструменты`.

### Task 4: Крючки и отправка от имени ИИ в `DirectService`

**Files:**
- Modify: `backend/src/modules/direct/direct.service.ts`
- Test: `backend/src/modules/direct/direct.spec.ts` (дописать)

**Interfaces — Produces (публичные методы `DirectService`):**
- `onClientMessage(fn: (conversationId: string, messageId: string) => void): void` — вызывается в конце `applyIncoming` (после записи).
- `onStaffOutgoing(fn: (conversationId: string, source: 'crm' | 'app') => void): void` — вызывается в `deliver` (до отправки, `source 'crm'`, автор — сотрудник) и в `applyEcho`, когда эхо **не** совпало ни с одним ждущим сообщением CRM/ИИ (`'app'`).
- `sendAiText(conversationId: string, text: string): Promise<{ status: string }>` — как `sendTexts`, но `authorId = null`, `byAi = true`; `answered(...)` сбрасывает ожидание без записи в «Скорость ответа» (новый параметр `record = false`); без закрепления.
- `assignFromAi(conversationId: string, managerId: string | null, eventText: string): Promise<boolean>` — `UPDATE … WHERE "assigneeId" IS NULL`, отметка в ленте (authorId null), пуш менеджеру `NotificationType.DIRECT_MESSAGE` «Вам передан клиент в Директе: …», `audienceCache = null`; false — чат уже закрепили.
- `linkLead(conversationId: string, leadId: string): Promise<void>`; `addSystemEvent(conversationId: string, text: string): Promise<void>` (обёртка над `addEvent(…, null, …)`).
- `lastStaffOutAt(conversationId: string): Promise<Date | null>` — последнее `out` с `byAi = false`.
- Эхо: SQL поиска ждущего сообщения принимает `("authorId" IS NOT NULL OR "byAi" = true)`.
- `messageDto`: `byAi`, `transcript`; `fromApp = direction==='out' && !authorId && !byAi`; у `byAi` — `author: { id: 'ai', name: AI_LABEL }`.
- `decorate`/список: поле `ai: 'active' | 'done' | 'stopped' | null` (LEFT JOIN `direct_ai_sessions`); фильтр `ListFilters.ai?: '1'` — только `state = 'active'`.
- Пуши о новом сообщении: пока сессия `active`, `announce` не вызывается (чат обслуживает ИИ).

- [ ] **Step 1: Тесты** (на моках, как в существующем `direct.spec.ts`): эхо ИИ-сообщения находит ждущую строку `byAi` и **не** вызывает `onStaffOutgoing`; эхо без совпадения вызывает `onStaffOutgoing(id,'app')`; отправка сотрудником вызывает `onStaffOutgoing(id,'crm')`; `sendAiText` пишет `byAi=true, authorId=null` и не закрепляет; `messageDto` ИИ-сообщения: `fromApp=false`, `author.name='ИИ-ассистент'`.
- [ ] **Step 2:** jest → FAIL. **Step 3:** реализация. **Step 4:** `npx jest src/modules/direct` → PASS (старые тесты тоже).
- [ ] **Step 5:** Commit `feat(direct): крючки и отправка от имени ИИ`.

### Task 5: `DirectAiService` — разговор, передача, кроны

**Files:**
- Create: `backend/src/modules/direct/ai/direct-ai.service.ts`
- Create: `backend/src/modules/direct/ai/direct-ai.distribution.ts` (сбор кандидатов и выбор менеджера из базы; смены, отсутствия, отпуска, очередь)
- Test: `backend/src/modules/direct/ai/direct-ai.service.spec.ts`
- Modify: `backend/src/modules/direct/direct.module.ts` (провайдеры; импорт `TelegramModule` — проверить, что он экспортирует `TelegramService`, иначе экспортировать)

**Interfaces — Consumes:** Task 2–4. **Produces:**
- `DirectAiService.onModuleInit()` — подписка на крючки `DirectService`.
- `handleClient(conversationId, messageId)` — проверка аккаунта (`ai:<accountId>.enabled`) и `mayEngage`, создание сессии `active`, таймер склейки `AI_DEBOUNCE_MS = 6000` (перезапуск таймера на каждое новое сообщение).
- `respond(conversationId)` — захват `busyUntil` (`UPDATE … SET "busyUntil" = now() + interval '90 seconds' WHERE … AND state='active' AND ("busyUntil" IS NULL OR "busyUntil" < now()) RETURNING`); расшифровка голосовых клиента без `transcript` (файл через `DirectFiles.open`, ждать до 20 с, пока `storedName` появится; не вышло — «[голосовое не распознано]»), запись `transcript`; история — последние 40 сообщений `in`/`out` (без заметок и отметок; `staff` — `out` с `authorId`); `runAgent`; **после** ответа ИИ перечитать сессию: не `active` или есть новое `out` сотрудника после начала → ответ не отправлять; новое сообщение клиента после начала → отправить и запланировать следующий ход. Затем `sendAiText`, сохранить `name/phone/direction/phoneAsks/summary`, `answeredUntil`, при `handover` — `handover(...)`. Освободить `busyUntil`.
- `handover(conversationId, reason, opts)` — по спеке: `not_sales` → без лида и менеджера, отметка «ИИ: не продажи — <тема>», сигнал основателю; `silent` → менеджер без лида; иначе поиск повторного (телефон/Instagram, все направления, `phoneKey`/`instagramKey` из `lead-duplicates.ts`) → `chooseReturning` → привязка или `ClientsService.create({... fromAi: true, previousLeadId, callRequested: true, callRequestedByName: AI_LABEL, leadSource: 'instagram', channel: 'instagram', status: 'new', problem: summary }, managerId, { id: managerId?, name: AI_LABEL }, { via: 'direct', force: true })`; для привязки к старому лиду — `callRequested=true` на нём. Затем `assignFromAi`, `linkLead`, `DirectAiHandover` (с `clockStartAt` по `clockStart`), сессия `done`, уведомления: CRM (`NotificationType.DIRECT_MESSAGE`, ссылка `/direct?c=…`) + Telegram `sendToUser` с HTML-ссылкой `${FRONTEND_URL || 'https://crm.webrand.tj'}/direct?c=…`.
- `stop(conversationId, reason: 'staff_crm' | 'staff_app' | 'manual')` — сессия `stopped`, таймер снят, отметка «ИИ остановлен: …».
- `@Cron('* * * * *', { timeZone: 'Asia/Dushanbe' }) tick()` — (1) `active`, где есть `in` позже `answeredUntil` старше 20 с и нет `busyUntil` → `respond`; (2) `active`, последнее сообщение клиента > 1 ч назад и последнее сообщение — ИИ → `handover('silent')`; (3) передачи без `contactedAt`, где менеджер «связался» (написал в чат после передачи, или `callRequested=false`, или этап лида ≠ `new`) → `contactedAt`; (4) `clockStartAt` null и менеджер открыл смену/наступило начало графика → пересчёт; (5) `clockStartAt + 30 мин < now`, нет `contactedAt`, нет `alertedAt` → напоминание менеджеру + сигнал основателям (CRM + Telegram), `alertedAt`.
- Сбой ИИ (`AllChatFailed`, тайм-аут) → `handover('ai_failed' как needs_human без номера)` + сигнал основателю не чаще раза в час (`direct_settings` `ai_status` = `{ ok: false, error, at }`); успешный ход → `ai_status.ok = true`.
- Основатели — `users.role = 'founder'`, активные.

- [ ] **Step 1: Тесты** (моки репозиториев/`DirectService`/`runAgent`): (а) сотрудник ответил, пока ИИ думал → `sendAiText` не вызван; (б) клиент дописал, пока ИИ думал → ответ отправлен и назначен следующий ход; (в) `AllChatFailed` → передача менеджеру без телефона + сигнал основателю; (г) `tick` подхватывает сессию с неотвеченным сообщением старше 20 с (перезапуск); (д) `handover('phone_received')`, кандидатов нет → лид создан без менеджера, чат свободен, сигнал основателю; (е) повторный клиент с открытым лидом того же направления → `ClientsService.create` не вызван, чат привязан к старому лиду; (ж) `not_sales` → без лида и без закрепления; (з) 30-минутный контроль: передача 31 мин назад, не связался → один сигнал, повторный `tick` — без второго.
- [ ] **Step 2:** jest → FAIL. **Step 3:** реализация. **Step 4:** jest → PASS.
- [ ] **Step 5:** Commit `feat(direct): ИИ-ассистент ведёт разговор и передаёт клиента менеджеру`.

### Task 6: KPI без лидов от ИИ

**Files:**
- Modify: `backend/src/modules/clients/clients.service.ts` (счёт `newCompanies` в `kpi`: `AND c."fromAi" = false`)
- Modify: `backend/src/modules/kpi/kpi.service.ts` (`case 'sales_new_companies'`: тот же фильтр)
- Test: `backend/src/modules/clients/clients.kpi.spec.ts` (дописать)

- [ ] **Step 1:** Тест: в запросе «Новые компании» есть условие `fromAi`. **Step 2:** FAIL. **Step 3:** правка. **Step 4:** PASS + `npx jest src/modules/clients src/modules/kpi`.
- [ ] **Step 5:** Commit `fix(sales): лиды от ИИ не идут в «Новые компании в базе»`.

### Task 7: API и интерфейс

**Files:**
- Create: `backend/src/modules/direct/ai/direct-ai.controller.ts`
- Modify: `frontend/src/services/direct.api.ts`, `frontend/src/pages/direct/ConnectionPanel.tsx`, `ChatPane.tsx`, `MessageItem.tsx`, `ConversationList.tsx`, `DirectPage.tsx` (фильтр), `frontend/src/components/sales/LeadDrawer.tsx`, `frontend/src/pages/clients/ClientsList.tsx`

**Interfaces — Produces (все под `JwtAuthGuard, PermissionsGuard`, `@RequirePerm('clients.view')` на каждом методе):**
- `GET /direct/ai/settings` (founder, admin) → `{ accounts: { accountId, username, enabled }[], about: string, status: { ok: boolean; error: string | null; at: string | null } }`; `about` по умолчанию `DEFAULT_ABOUT`.
- `PUT /direct/ai/settings` (founder, admin) `{ accountId?: string; enabled?: boolean; about?: string (≤ 4000) }`.
- `GET /direct/ai/handovers?limit=30` (founder, admin) → журнал: время, клиент, менеджер, причина, лид.
- `POST /direct/conversations/:id/ai/stop` — тот, кто `canReply` по чату.
- Фронт: в шестерёнке Директа — блок «ИИ-ассистент»: выключатель по аккаунту, текст «О компании и услугах», состояние, журнал; в шапке чата при `ai === 'active'` — плашка «Отвечает ИИ» + «Остановить ИИ»; сообщения `byAi` подписаны «ИИ-ассистент», у голосового клиента — текст расшифровки под плеером; значок у чатов `ai === 'active'` в списке и фильтр «Ведёт ИИ»; в лиде — значок «от ИИ» и ссылка «Уже был клиентом» при `previousLeadId`.

- [ ] **Step 1:** Бэкенд-эндпоинты + тест прав (`direct-ai.controller` через сервис: admin/founder — да, МП — 403 на настройки).
- [ ] **Step 2:** Фронт. `cd frontend && npx tsc --noEmit && npx vitest run src/pages/direct` — без ошибок.
- [ ] **Step 3:** Commit `feat(direct): настройки ИИ, плашка и подписи в Директе`.

### Task 8: Проверка как реальный пользователь и выкладка

- [ ] **Step 1:** Стенд: локальный бэкенд (TZ=UTC, `DATABASE_URL` на localhost, `DATABASE_SSL=false`, длинный `JWT_SECRET`, `TELEGRAM_BOT_TOKEN=""`, `BREVO_API_KEY=""`, `INSTAGRAM_API_URL=http://localhost:4599/v26.0` — поддельный Graph API, `OPENAI_API_KEY` из `backend/.env`), фронт vite. Включить ИИ для тестового аккаунта.
- [ ] **Step 2:** Сценарии с **настоящим OpenAI** подписанными вебхуками: русский «хочу сайт» → номер → лид у МП разработки на смене; таджикский; «сколько стоит СММ?» → без цены; два отказа от номера → передача без телефона; «ты бот?»; вакансия → не продажи; три сообщения подряд → один ответ; голосовое; менеджер вмешался посреди → ИИ молчит; повторный клиент; никого на смене → очередь среди всех; отпускник пропущен; тишина 1 ч (сдвиг времени в базе) → чат менеджеру; 30 минут без звонка → сигнал; ИИ недоступен (неверный ключ) → передача + сигнал.
- [ ] **Step 3:** Браузер (Python Playwright): плашка, «Остановить ИИ», подписи, расшифровка, фильтр, настройки, лид в «Базе клиентов» с «Позвонить» и «от ИИ», телефонная ширина 390 px.
- [ ] **Step 4:** Полный `npx jest` по затронутым модулям и `tsc` бэка/фронта; сборка фронта `npm run build`.
- [ ] **Step 5:** Commit спеки и плана, push в `main` (с разрешения владельца), дождаться CI и перезапуска; проверить на проде: новые маршруты отвечают 401 без входа, миграция прошла (`GET /direct/ai/settings` у админа — ИИ выключен).
- [ ] **Step 6:** Живой тест с владельцем: включить ИИ на webrand.tj, владелец пишет с личного Instagram, смотрим разговор, лид, распределение, уведомления; при проблеме — выключатель.
