// @ts-nocheck
// «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md) — доска из прототипа
// ~/sabtcrm/reports/skhemy-biznesa-prototip-2026-12-18.html, перенесённая как есть.
// Владелец 18.12.2026: «Прототип мне полностью понравился… начни интеграцию в основной сайт».
// Файл собран из скрипта прототипа: вид и поведение не менялись. Отличия от прототипа:
//  • данные — с сервера (opts.data → adapt.ts), месяцы листаются (opts.onMonth → setData);
//  • доска — на сервере (opts.board / opts.saveBoard), вид — в localStorage 'crm-schemes-ui';
//  • задачи — настоящие задачи CRM (opts.createTask, opts.tasks / setTasks);
//  • «Открыть в …» ведёт в раздел CRM (opts.openCrm);
//  • всё живёт в корне root: классы editing / sums-off / lifted и переменные --lift — на нём,
//    слушатели окна и документа, таймеры и кадры снимает destroy();
//  • режим проверки: localStorage 'schemes-debug' = '1' — на сервер ничего не уходит.
// Типы не проверяются (@ts-nocheck): код прототипа — обычный JS.
import {
  adaptData, adaptTasks, buildMet, dueDateFor, goalTone, liveCards, monthTitle, periodsOf, personName,
  relabelMonth, shiftYm, shortOf,
} from './adapt'

const MARKUP = `
  <div class="work" id="work">
    <header class="top">
      <h1>Схемы бизнеса</h1>
      <span class="dbg" id="dbgNote" role="status" hidden>Режим проверки — изменения не сохраняются</span>
      <div class="grow"></div>
      <button type="button" class="btn ghost" id="collapseAll" hidden>Свернуть все</button>
      <button type="button" class="btn sumsbtn" id="sumsBtn" title="Суммы сами скроются через минуту без действий и при уходе со вкладки"></button>
      <div class="month" role="group" aria-label="Месяц">
        <button type="button" data-month="-1" aria-label="Прошлый месяц">‹</button>
        <span></span>
        <button type="button" data-month="1" aria-label="Следующий месяц">›</button>
      </div>
      <button type="button" class="btn" id="editBtn">Править доску</button>
    </header>

    <div class="board" id="board" tabindex="0" role="region" aria-roledescription="доска" aria-label="Все проекты и направления. Стрелки — двигать, плюс и минус — приблизить, ноль — вписать. Нажмите на направление — под ним откроется его схема, на проект — свернуть или показать направления.">
      <div class="world" id="world">
        <svg class="wires" id="wires" aria-hidden="true"><g id="wireLayer"></g></svg>
        <div id="sections"></div>
        <div id="nodes"></div>
        <div class="lks" id="lks"></div>
      </div>
      <div class="mode-line" id="modeLine" role="status" hidden></div>
      <div class="fmt" id="fmt" role="toolbar" aria-label="Оформление выбранного" hidden></div>
    </div>

    <div class="hint" id="hint"><span><b>Нажмите на направление</b> — под ним откроется его схема, <b>на проект</b> — свернуть направления. <b>Править доску</b> — двигать блоки, менять цвет, добавлять и удалять. <b>Тяните фон</b> — двигать доску.</span><button type="button" aria-label="Скрыть подсказку" id="hintX">×</button></div>

    <div class="zoom" role="group" aria-label="Масштаб">
      <button type="button" id="zHome" aria-label="Вернуться к началу доски" title="К началу доски"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/></svg></button>
      <button type="button" id="zOut" aria-label="Отдалить">−</button>
      <output id="zVal" aria-live="off">100%</output>
      <button type="button" id="zIn" aria-label="Приблизить">+</button>
      <button type="button" id="zFit" aria-label="Вписать доску в экран"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
    </div>
    <!-- 18.12.2026: карта доски (на компьютере) и плашка «К схемам», когда ушли далеко -->
    <div class="mmap" id="mmap" hidden>
      <canvas id="mmCanvas" width="210" height="128" aria-hidden="true"></canvas>
      <button type="button" class="mm-h" id="mmToggle" aria-expanded="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/></svg>Карта доски<svg class="mm-c" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg></button>
    </div>
    <button type="button" class="far" id="far" aria-label="К схемам — вернуться к началу доски"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg><span>К схемам</span></button>

    <div class="tools" id="tools" role="toolbar" aria-label="Правка доски" hidden>
      <button type="button" class="btn" data-add="biz">＋ Проект</button>
      <span class="div"></span>
      <div class="tgrp" role="group" aria-labelledby="tCtx">
      <span class="tctx" id="tCtx">На доску:</span>
      <button type="button" class="btn" data-add="metric">＋ Цифра из CRM</button>
      <button type="button" class="btn" id="tFig" aria-haspopup="menu" aria-expanded="false" aria-controls="figMenu">＋ Фигура</button>
      <button type="button" class="btn" data-add="note">＋ Заметка</button>
      </div>
      <span class="div"></span>
      <button type="button" class="btn" id="tLink" aria-pressed="false">Связать</button>
      <span class="div"></span>
      <button type="button" class="btn" id="tReset">Сбросить доску</button>
    </div>
    <div class="figmenu" id="figMenu" role="menu" aria-label="Какую фигуру добавить" hidden></div>
    <p class="sr" id="editKeys">Клавиши: Enter — оформление, стрелки — переставить, F2 — текст, Delete — удалить, Esc — снять выбор.</p>

    <div class="sr" id="live" aria-live="polite"></div>
  </div>
<dialog class="dlg" id="dlg" aria-labelledby="dlgTitle"><div class="dlg-in" id="dlgIn"></div><div class="sr" id="dlgLive" aria-live="polite"></div></dialog>
<div class="toast" id="toast" hidden></div>`

/**
 * Поставить доску в root. opts: { data, board, tasks, onMonth(ym), saveBoard(board), createTask(body) → Promise<SchemeTask>,
 * openCrm(section), debug }. Возвращает { destroy(), setData(data), setTasks(tasks) }.
 */
export function mountSchemes(root, opts) {
  opts = opts || {};
  const DEBUG = !!opts.debug;
  let dead = false;
  /* ── Всё, что надо снять при уходе со страницы ── */
  const W = window, OFF = [], TM = new Set(), IV = new Set(), RAF = new Set();
  function setTimeout(fn, ms, ...a) { if (dead) return 0; const id = W.setTimeout(() => { TM.delete(id); if (!dead) fn(...a); }, ms); TM.add(id); return id; }
  function clearTimeout(id) { if (id) { W.clearTimeout(id); TM.delete(id); } }
  function setInterval(fn, ms) { if (dead) return 0; const id = W.setInterval(() => { if (!dead) fn(); }, ms); IV.add(id); return id; }
  function clearInterval(id) { if (id) { W.clearInterval(id); IV.delete(id); } }
  function requestAnimationFrame(fn) { if (dead) return 0; const id = W.requestAnimationFrame(t => { RAF.delete(id); if (!dead) fn(t); }); RAF.add(id); return id; }
  function cancelAnimationFrame(id) { if (id) { W.cancelAnimationFrame(id); RAF.delete(id); } }
  function addEventListener(type, fn, o) { W.addEventListener(type, fn, o); OFF.push(() => W.removeEventListener(type, fn, o)); }   // окно
  function docOn(type, fn, o) { document.addEventListener(type, fn, o); OFF.push(() => document.removeEventListener(type, fn, o)); }

  root.classList.add('schemes-root');
  root.innerHTML = MARKUP;

/* ═══════════════════ Данные: из CRM (GET /api/schemes/data → adapt.ts) ═══════════════════ */
const fmt = n => Math.round(n).toLocaleString('ru-RU');
// 18.12.2026: суммы скрыты, пока владелец не нажал «Показать суммы» (правило — в «Суммы скрыты» ниже)
let sumsOn = false;
const SUM_RE = /\d[\d \u00a0\u202f]*\s?с\./g;            // «41 500 с.», «+28 500 с.» — в текстах из данных
const hideSums = t => sumsOn ? t : String(t).replace(SUM_RE, '••• с.');
// В разметке — везде, кроме текста задачи в поле (он сохраняется как есть)
function hideSumsHTML(h) { return sumsOn ? h : String(h).split(/(<textarea[\s\S]*?<\/textarea>)/).map((x, i) => i % 2 ? x : hideSums(x)).join(''); }
const money = n => sumsOn ? fmt(n) + ' с.' : '••• с.';
const sumNum = n => sumsOn ? fmt(n) : '•••';             // сумма с планом: «28 500 из 84 500 с.» → «••• из ••• с.»
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 18.12.2026: месяц, люди ({ id, name }) и цифры — из opts.data; при смене месяца их заменяет setData
let LIVE = adaptData(opts.data || null), MONTH = LIVE.month, PEOPLE = LIVE.people, PERIODS = periodsOf(MONTH);
// Шаги — как этапы в «Продажах»: Новый → Контакт → Встреча → КП → Договор → Выиграно
const STEPS = ['Заявки', 'Контакт', 'Встреча', 'КП', 'Договор', 'Клиент'];

// Палитры оформления
const SW = [['#2fc4b2', 'бирюзовый'], ['#a99bf5', 'сиреневый'], ['#f07a9a', 'розовый'], ['#4fb6f0', 'голубой'], ['#e8a94e', 'жёлтый'], ['#4cc38a', 'зелёный'], ['#f07a7a', 'красный'], ['#7c9cf7', 'синий'], ['#8a919d', 'серый']];
const NOTE_SW = [['#f5d76e', 'жёлтая'], ['#f4a6c0', 'розовая'], ['#9fe0b6', 'зелёная'], ['#9cc8f5', 'голубая'], ['#d4c2ff', 'сиреневая']];
const ICON = {
  round: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3.5" y="6" width="17" height="12" rx="7"/></svg>',   // 18.12.2026 (критика п. 13): форма не путается с заливкой
  square: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3.5" y="6" width="17" height="12" rx="0"/></svg>',
  pill: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="2.5" y="7" width="19" height="10" rx="5"/></svg>',
  circle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>',
  diamond: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3l9 9-9 9-9-9z"/></svg>',
  triangle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 4l9 16H3z"/></svg>',
  hexagon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 4.5h9L21 12l-4.5 7.5h-9L3 12z"/></svg>',
  parallelogram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 6H21l-4.5 12H3z"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h10V4.5l8 7.5-8 7.5V15H3z"/></svg>',
  cylinder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><ellipse cx="12" cy="6" rx="8" ry="2.6"/><path d="M4 6v12c0 1.4 3.6 2.6 8 2.6s8-1.2 8-2.6V6"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.2l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.7l-5.4 3 1.2-6-4.5-4.2 6.1-.7z"/></svg>',
  outline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/></svg>',
  tint: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8" fill-opacity=".45" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/></svg>',
  del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
};
const SHAPE_NAME = { round: 'Скруглённая', square: 'Прямоугольник', pill: 'Капсула', circle: 'Круг', diamond: 'Ромб', triangle: 'Треугольник', hexagon: 'Шестиугольник', parallelogram: 'Параллелограмм', arrow: 'Стрелка', cylinder: 'Цилиндр', star: 'Звезда' };
const FIG_SHAPES = ['round', 'square', 'pill', 'circle', 'diamond', 'triangle', 'hexagon', 'parallelogram', 'arrow', 'cylinder', 'star'];   // 18.12.2026: владелец просил больше фигур
const SHAPES_FOR = { biz: ['round', 'square', 'pill', 'circle'], total: ['round', 'square'], fig: FIG_SHAPES, note: [], blk: ['round', 'square'] };
// Контур фигур без рамки: viewBox 0–100, растягивается по размеру фигуры, толщина линии не меняется
const SVG_SH = {
  diamond: '<polygon class="shp" points="50,1 99,50 50,99 1,50" vector-effect="non-scaling-stroke"/>',
  triangle: '<polygon class="shp" points="50,1 99,99 1,99" vector-effect="non-scaling-stroke"/>',
  hexagon: '<polygon class="shp" points="24,1 76,1 99,50 76,99 24,99 1,50" vector-effect="non-scaling-stroke"/>',
  parallelogram: '<polygon class="shp" points="21,1 99,1 79,99 1,99" vector-effect="non-scaling-stroke"/>',
  arrow: '<polygon class="shp" points="1,25 66,25 66,1 99,50 66,99 66,75 1,75" vector-effect="non-scaling-stroke"/>',
  cylinder: '<path class="shp" d="M1,11 C1,-2.3 99,-2.3 99,11 L99,89 C99,102.3 1,102.3 1,89 Z" vector-effect="non-scaling-stroke"/><path class="shp" d="M1,11 C1,24.3 99,24.3 99,11" fill="none" vector-effect="non-scaling-stroke"/>',
  star: '<polygon class="shp" points="50,1 62.7,36 96.6,38.5 70.5,62.6 78.8,99 50,79.1 21.2,99 29.5,62.6 3.4,38.5 37.3,36" vector-effect="non-scaling-stroke"/>',
};
// 18.12.2026 (a11y п. 12): подпись фигуры — чья (бизнес) и какая (форма); скруглённая — просто «Фигура»
const figAria = n => { const sh = n.shape || 'round', p = n.of && byId(n.of) ? labelOf(byId(n.of)) + ' — ' : ''; return `${p}${sh === 'round' ? 'Фигура' : `Фигура «${SHAPE_NAME[sh] || sh}»`}: ${n.text}`; };
const FIG_WH = { circle: [150, 150], diamond: [210, 140], triangle: [220, 170], hexagon: [220, 124], parallelogram: [220, 90], arrow: [240, 110], cylinder: [180, 150], star: [220, 210] };   // размер новой фигуры — для поиска свободного места

const OW = LIVE.owners || {};                             // ответственные по умолчанию — id сотрудников
const BOARD = {
  // Владелец 18.12.2026: у каждого бизнеса своя область, как у WeBrand. id области проекта = id бизнеса.
  // Карточки раздвинуты: между рамками 80 px, и когда схемы под карточками раскрыты (схема шириной с карточку)
  groups: { wb: { title: 'WeBrand', sub: 'приносит деньги', c: '#7c9cf7' }, namo: { title: 'Namo', sub: 'проект', c: '#f07a9a' }, sabt: { title: 'Sabt', sub: 'проект', c: '#4fb6f0' }, samad: { title: 'Samad', sub: 'проект', c: '#e8a94e' } },
  // Владелец 18.12.2026: «укажи в целом, потом под него СММ и разработку, с другими проектами то же самое».
  // Проект (proj: true) — карточка «в целом», без своей схемы; под ним направления (parent: проект) со схемами.
  // Деньги: направление → проект → «Всё вместе». У WeBrand цифра и план — сумма направлений (roll, считает rollup)
  nodes: [
    // 18.12.2026: цифры, подписи под цифрой и тон карточек считаются из CRM при каждой отрисовке (applyLive).
    // План СММ и разработки — из «Финансов» (livePlan), пока владелец не впишет свой
    { id: 'total', type: 'total', x: 1171, y: 0, c: '#7c9cf7', received: LIVE.total.received, spent: LIVE.total.spent, waiting: LIVE.total.waiting },
    { id: 'wb', type: 'biz', proj: true, roll: true, src: 'fin.in', group: 'wb', x: 173, y: 270, c: '#7c9cf7', name: 'WeBrand', full: 'WeBrand', lab: 'Получено за ' + MONTH.nom, fact: null, plan: null, unit: 'money',
      subs: [['2', 'направления']], tone: ['idle', ''], flow: 'money', owner: null },
    { id: 'smm', type: 'biz', parent: 'wb', src: 'fin.in', group: 'wb', x: 22, y: 573, c: '#2fc4b2', name: 'СММ', full: 'WeBrand · СММ', lab: 'Получено за ' + MONTH.nom, fact: null, plan: null, livePlan: true, unit: 'money',
      subs: [], tone: ['idle', ''], flow: 'money', owner: OW.smm || null },
    { id: 'dev', type: 'biz', parent: 'wb', src: 'fin.in', group: 'wb', x: 324, y: 573, c: '#a99bf5', name: 'Разработка', full: 'WeBrand · Разработка', lab: 'Получено за ' + MONTH.nom, fact: null, plan: null, livePlan: true, unit: 'money',
      subs: [], tone: ['idle', ''], flow: 'money', owner: OW.dev || null },
    { id: 'namo', type: 'biz', proj: true, src: 'fin.payers', group: 'namo', x: 861, y: 270, c: '#f07a9a', name: 'Namo', lab: 'Платящие клиенты', fact: null, plan: 3,
      subs: [], tone: ['idle', ''], flow: 'goal', owner: OW.namo || null },
    { id: 'namo_base', type: 'biz', parent: 'namo', src: 'cast.faces', group: 'namo', x: 710, y: 573, c: '#f07a9a', name: 'База лиц', full: 'Namo · База лиц', lab: 'Анкеты в базе', fact: null, plan: 300,
      subs: [], tone: ['idle', ''], flow: 'goal', owner: OW.namo || null },
    { id: 'namo_cl', type: 'biz', parent: 'namo', src: 'fin.payers', group: 'namo', x: 1012, y: 573, c: '#f07a9a', name: 'Клиенты', full: 'Namo · Клиенты', lab: 'Платящие клиенты', fact: null, plan: 3,
      subs: [], tone: ['idle', ''], flow: 'goal', owner: OW.namo || null },
    { id: 'sabt', type: 'biz', proj: true, src: 'cl.tag', group: 'sabt', x: 1549, y: 270, c: '#4fb6f0', name: 'Sabt', lab: 'Клиенты', fact: null, plan: 10,
      subs: [], tone: ['idle', ''], flow: 'still', owner: OW.sabt || null },
    { id: 'sabt_cl', type: 'biz', parent: 'sabt', src: 'cl.tag', group: 'sabt', x: 1398, y: 573, c: '#4fb6f0', name: 'Клиенты', full: 'Sabt · Клиенты', lab: 'Клиенты', fact: null, plan: 10,
      subs: [], tone: ['idle', ''], flow: 'still', owner: OW.sabt || null },
    { id: 'sabt_pay', type: 'biz', parent: 'sabt', src: 'fin.payers', group: 'sabt', x: 1700, y: 573, c: '#4fb6f0', name: 'Оплаты', full: 'Sabt · Оплаты', lab: 'Платящие клиенты', fact: null, plan: 5,
      subs: [], tone: ['idle', ''], flow: 'still', owner: OW.sabt || null },
    { id: 'samad', type: 'biz', proj: true, src: 'sl.deals', group: 'samad', x: 2237, y: 270, c: '#e8a94e', name: 'Samad', lab: 'Договоры', fact: null, plan: 2,
      subs: [], tone: ['idle', ''], flow: 'goal', owner: OW.samad || null },
    { id: 'samad_pilot', type: 'biz', parent: 'samad', src: 'cl.tag', group: 'samad', x: 2086, y: 573, c: '#e8a94e', name: 'Пилот', full: 'Samad · Пилот', lab: 'Пилоты', fact: null, plan: 1,
      subs: [], tone: ['idle', ''], flow: 'goal', owner: OW.samad || null },
    { id: 'samad_deal', type: 'biz', parent: 'samad', src: 'sl.deals', group: 'samad', x: 2388, y: 573, c: '#e8a94e', name: 'Договоры', full: 'Samad · Договоры', lab: 'Договоры', fact: null, plan: 2,
      subs: [], tone: ['idle', ''], flow: 'goal', owner: OW.samad || null },
  ],
  links: [['smm', 'wb'], ['dev', 'wb'], ['wb', 'total'], ['namo_base', 'namo'], ['namo_cl', 'namo'], ['namo', 'total'],
    ['sabt_cl', 'sabt'], ['sabt_pay', 'sabt'], ['sabt', 'total'], ['samad_pilot', 'samad'], ['samad_deal', 'samad'], ['samad', 'total']],
};

// Воронки: шаги — сколько заявок дошли до этапа в «Продажах»; деньги — «Финансы» за месяц (adapt.ts buildFunnels)
let FUNNELS = LIVE.funnels;
// Цифры из разделов CRM за месяц: по карточкам и областям, «_» — по всем. Нет значения — «—» (adapt.ts buildMet).
// Пересчитываются при каждой отрисовке: новые карточки и направления получают цифру своей области
let MET = {};
function refreshMet() { MET = buildMet(LIVE.data, BOARD.nodes, TASK_LIST, MONTH); }
// Разделы CRM по падежам: «из «Финансов»», «в «Финансах»»
const SEC = { 'Финансы': ['Финансов', 'Финансах'], 'Продажи': ['Продаж', 'Продажах'], 'Клиенты': ['Клиентов', 'Клиентах'], 'Задачи': ['Задач', 'Задачах'], 'СММ': ['СММ', 'СММ'], 'Разработка': ['Разработки', 'Разработке'], 'Кастинг': ['Кастинга', 'Кастинге'], 'База Samad': ['Базы Samad', 'Базе Samad'] };
const fromSec = f => `из «${(SEC[f] || [f])[0]}»`, inSec = f => `в «${(SEC[f] || [f, f])[1]}»`;
// 18.12.2026: задачи из схем — настоящие задачи CRM (GET /api/schemes/tasks); TASKS[схема] = [кому, что, срок или итог, закрыта]
let TASK_LIST = Array.isArray(opts.tasks) ? opts.tasks.slice() : [], TASKS = adaptTasks(TASK_LIST, PEOPLE), taskBusy = false;
// Из чего схема собрана сначала. Дальше владелец сам двигает, красит, добавляет и удаляет блоки
const TPL = {
  smm: ['head', 's0', 's1', 's2', 'res', 'money', 'tasks'],
  dev: ['head', 's0', 's1', 's2', 's3', 's4', 's5', 'res', 'money', 'tasks'],
  // 18.12.2026: у проектов своей схемы нет — «Путь к цели» разложен по направлениям
  namo_base: ['head', ['cast.faces', 300], 'tasks'],
  namo_cl: ['head', ['fin.payers', 3], 'tasks'],
  sabt_cl: ['head', ['cl.tag', 10], 'tasks'],
  sabt_pay: ['head', ['fin.payers', 5], 'tasks'],
  samad_pilot: ['head', ['cl.tag'], 'tasks'],
  samad_deal: ['head', ['sl.deals', 2], 'tasks'],
  total: ['head'],
};
const HEAD_TITLE = { namo: 'Путь к цели', sabt: 'Путь к цели', samad: 'Путь к цели' };
// 19.12.2026: меток у заявок в «Клиентах» нет — договоры Samad считаются по «Базе Samad», остальное пока вписывают руками
const HEAD_LINE = { namo: 'Анкеты — из «Кастинга», оплаты — из «Финансов».', sabt: 'Клиентов и оплаты Sabt CRM пока не считает — впишите цифры руками в «Править доску».', samad: 'Договоры — из «Базы Samad», пилоты впишите руками в «Править доску».' };
function tplNodes(of) {                                  // 18.12.2026: новое направление (нет в TPL) — заголовок и задачи
  return (TPL[of] || (BOARD.nodes.some(n => n.id === of && n.parent) ? ['head', 'tasks'] : ['head'])).map((t, j) => Array.isArray(t) ? { id: `${of}~m${j}`, type: 'blk', of, kind: 'metric', src: t[0], ...(t[1] ? { plan: t[1] } : {}) }
    : /^s\d$/.test(t) ? { id: `${of}~${t}`, type: 'blk', of, kind: 'step', i: +t[1] }
    : { id: `${of}~${t}`, type: 'blk', of, kind: t });
}
const tplLinks = (of, ns) => ns.map((b, j) => [j ? ns[j - 1].id : of, b.id]);
for (const id of Object.keys(TPL)) { const ns = tplNodes(id); BOARD.nodes.push(...ns); BOARD.links.push(...tplLinks(id, ns)); }
refreshMet();

/* ═══════════════════ Состояние ═══════════════════ */
// 18.12.2026: доска хранится на сервере (opts.board / opts.saveBoard), в браузере — только вид: открытые схемы,
// свёрнутые направления, карта доски, сдвиг и приближение
const UI_KEY = 'crm-schemes-ui';
const ORIG = JSON.parse(JSON.stringify(BOARD));
// 18.12.2026: главная цифра карточки. Из раздела CRM — число и «с.» оттуда (связь «Деньги» берёт n.fact);
// «Вписывать руками» — src: null, своё число и единицы переживают перезагрузку
function srcFact(n) { const m = MET[n.src]; if (!m) return; n.fact = m.v[n.id] ?? 0; if (m.money) n.unit = 'money'; else delete n.unit; }
function keepFact(m, v) { if (v.src !== null) return srcFact(m); m.fact = v.fact ?? null; if (v.unit) m.unit = v.unit; else delete m.unit; }
let migV2 = false;                                        // 18.12.2026: загружено сохранение до «проект → направления» — после первой отрисовки разложить дерево
try {
  const sv = opts.board ? JSON.parse(JSON.stringify(opts.board)) : null;   // null — доски ещё нет: по умолчанию
  if (sv && Array.isArray(sv.nodes) && sv.nodes.length) {
    // Из сохранённого берём только то, что меняют руками; цифры из CRM — всегда свежие. Блоки схем — целиком: их ставит владелец
    const KEEP = ['x', 'y', 'mx', 'my', 'c', 'sc', 'sgap', 'src', 'shape', 'fill', 'group', 'name', 'full', 'plan', 'owner', 'lab', 'text', 'roll', 'livePlan'];
    const fresh = new Map(BOARD.nodes.map(n => [n.id, n]));
    BOARD.nodes = sv.nodes.filter(v => v && typeof v.id === 'string').map(v => { const f = fresh.get(v.id); if (!f || v.type === 'blk' || v.of) return v; const m = { ...f }; for (const k of KEEP) if (k in v) m[k] = v[k]; keepFact(m, v); return m; });
    BOARD.links = sv.links || []; if (sv.groups) BOARD.groups = sv.groups;
    if (!BOARD.nodes.some(n => n.of)) {                    // сохранено до 18.12, когда блоков схем ещё не было, — схемы по шаблону
      for (const id of Object.keys(TPL)) if (BOARD.nodes.some(n => n.id === id)) { const ns = tplNodes(id); BOARD.nodes.push(...ns); BOARD.links.push(...tplLinks(id, ns)); }
    }
    if (!(sv.v >= 2)) { migrateV2(); migV2 = true; }      // 18.12.2026: доска v2 — проект → направления
  }
} catch {}
// 18.12.2026: доска — на сервер (PUT /api/schemes/board; задержку и повтор делает SchemesPage). В режиме проверки — не сохраняем
const persist = () => { if (DEBUG || dead) return; try { opts.saveBoard(JSON.parse(JSON.stringify({ v: 2, nodes: BOARD.nodes.map(({ _x, _y, _new, _ax, _ay, _push, _h0, ...n }) => n), links: BOARD.links, groups: BOARD.groups }))); } catch (e) { console.error(e); } };
// 18.12.2026: у каждого бизнеса своя область (владелец: «Sabt и Samad почему-то в одной области»).
// Сохранённое раньше: общая область «Проекты» (pr) — раздаём каждому бизнесу свою (id = id бизнеса), места сохраняем.
// Бизнес без области (добавлен до 18.12) тоже получает свою. Порядок областей: WeBrand, затем бывшие «Проекты» слева направо, затем остальные
const bizArea = n => ({ title: n.name || 'Бизнес', sub: 'проект', c: n.c || '#7c9cf7' });
function splitProjects() {
  const G = BOARD.groups && typeof BOARD.groups === 'object' ? BOARD.groups : {}, byX = (a, b) => (a.x || 0) - (b.x || 0);
  const need = BOARD.nodes.filter(n => n.type === 'biz' && (!n.group || n.group === 'pr' || !G[n.group]));
  const hadPr = 'pr' in G || BOARD.nodes.some(n => n.group === 'pr');
  if (!hadPr && !need.length) return false;
  const proj = [...need.filter(n => n.group === 'pr').sort(byX), ...need.filter(n => n.group !== 'pr').sort(byX)];
  const add = proj.map(n => [n.id, G[n.id] || bizArea(n)]), ids = new Set(proj.map(n => n.id)), out = [];
  for (const [k, g] of Object.entries(G)) { if (k === 'pr') out.push(...add); else if (!ids.has(k)) out.push([k, g]); }
  if (!('pr' in G)) out.push(...add);
  BOARD.groups = Object.fromEntries(out);
  for (const n of proj) n.group = n.id;
  for (const n of BOARD.nodes) if (n.group === 'pr') n.group = null;     // не бизнес в старой общей рамке — без рамки
  if (hadPr) spreadAreas();
  return true;
}
// Один раз при переносе: раздвинуть области, которые теперь налезают (стояли вплотную в общей рамке). Только вправо, порядок прежний
function spreadAreas() {
  const W = 262, PAD = 22, M = 80;                        // карточка, поле рамки, зазор между рамками
  const box = gid => { const ns = BOARD.nodes.filter(n => n.group === gid && !n.of && Number.isFinite(n.x) && Number.isFinite(n.y)); if (!ns.length) return null;
    return { ns, x1: Math.min(...ns.map(n => n.x)) - PAD, x2: Math.max(...ns.map(n => n.x)) + W + PAD, y1: Math.min(...ns.map(n => n.y)) - 56, y2: Math.max(...ns.map(n => n.y)) + 240 }; };
  const bs = Object.keys(BOARD.groups).map(box).filter(Boolean).sort((a, b) => a.x1 - b.x1);
  for (let i = 1; i < bs.length; i++) for (let j = 0; j < i; j++) {
    const a = bs[j], b = bs[i]; if (b.y1 >= a.y2 || a.y1 >= b.y2 || b.x1 >= a.x2 + M) continue;
    const d = Math.round(a.x2 + M - b.x1); b.ns.forEach(n => { n.x += d; }); b.x1 += d; b.x2 += d;
  }
  const t = BOARD.nodes.find(n => n.id === 'total'), cards = BOARD.nodes.filter(n => n.type === 'biz' && Number.isFinite(n.x));
  if (t && t.x === 500 && t.y === 0 && cards.length) {     // «Всё вместе» на старом месте — встать по центру над бизнесами
    t.x = Math.round((Math.min(...cards.map(n => n.x)) + Math.max(...cards.map(n => n.x)) + W) / 2 - 165);
  }
}
// 18.12.2026: доска v2 — «проект → направления». Сохранено раньше (без v): у smm, dev и «Всё вместе» всё как было, их схемы —
// с местами блоков; у Namo, Sabt, Samad правки карточки остаются, а старые схемы уходят — у их направлений свои, по шаблону.
// Добавляются WeBrand и направления проектов. Места всех карточек — по новой раскладке (treeLayout после первой отрисовки)
function migrateV2() {
  const O = ORIG.nodes, find = id => BOARD.nodes.find(n => n.id === id), V1 = new Set(['total', 'smm', 'dev', 'namo', 'sabt', 'samad']);
  if (!BOARD.groups || typeof BOARD.groups !== 'object' || Array.isArray(BOARD.groups)) BOARD.groups = {};
  const G = BOARD.groups, projs = new Set(O.filter(n => n.proj).map(n => n.id)), added = new Set();
  const gone = new Set(BOARD.nodes.filter(n => n.of && projs.has(n.of)).map(n => n.id));   // старые схемы Namo, Sabt, Samad
  BOARD.nodes = BOARD.nodes.filter(n => !gone.has(n.id));
  BOARD.links = BOARD.links.filter(l => Array.isArray(l) && !gone.has(l[0]) && !gone.has(l[1]));
  for (const f of O) {                                     // новое в v2: WeBrand и направления (если их проект не удалён)
    if (f.of || V1.has(f.id) || find(f.id) || (f.parent && !find(f.parent))) continue;
    BOARD.nodes.push(JSON.parse(JSON.stringify(f))); added.add(f.id);
    if (f.parent) { const ns = tplNodes(f.id); BOARD.nodes.push(...ns); BOARD.links.push(...tplLinks(f.id, ns)); }
  }
  const has = (a, b) => BOARD.links.some(l => l[0] === a && l[1] === b);
  for (const n of BOARD.nodes) {
    if (n.of || (n.type !== 'biz' && n.type !== 'total')) continue;
    delete n.mx; delete n.my;                              // на телефоне — заново столбиком
    if (n.type !== 'biz') continue;
    const p = n.parent && find(n.parent);
    if (n.proj) n.group = n.id; else if (p) n.group = p.id;
    if (n.group && !G[n.group]) G[n.group] = ORIG.groups[n.group] ? { ...ORIG.groups[n.group] } : { title: n.name || 'Проект', sub: 'проект', c: n.c || '#7c9cf7' };
    if (p) {                                               // направление: связь к проекту вместо связи к «Всё вместе» (оформление — с ней)
      const old = BOARD.links.find(l => l[0] === n.id && l[1] === 'total');
      if (old) BOARD.links = BOARD.links.filter(l => l !== old);
      if (!has(n.id, p.id)) BOARD.links.push(old && old[2] ? [n.id, p.id, old[2]] : [n.id, p.id]);
    }
    if (n.proj && added.has(n.id) && find('total') && !has(n.id, 'total')) BOARD.links.push([n.id, 'total']);
  }
  if ('pr' in G && !BOARD.nodes.some(n => n.group === 'pr')) delete G.pr;
  // порядок (Tab и столбик на телефоне): «Всё вместе», затем проект и его направления — по областям, затем остальное
  const top = BOARD.nodes.filter(n => !n.of), seq = [], put = n => { if (!seq.includes(n)) seq.push(n); };
  top.filter(n => n.type === 'total').forEach(put);
  for (const gid of Object.keys(G)) for (const p of top.filter(n => n.group === gid && n.type === 'biz' && !n.parent)) { put(p); top.filter(d => d.parent === p.id).forEach(put); }
  top.forEach(put);
  BOARD.nodes = seq.concat(BOARD.nodes.filter(n => n.of));
}
try { if (splitProjects()) persist(); } catch {}

let edit = false, linkMode = false, linking = null, selected = null, editingText = null;
let dlgId = null, openedAt = 0;
const view = { x: 0, y: 0, k: 1 };
const $ = s => root.querySelector(s);                     // 18.12.2026: всё ищем внутри своего корня
const lksEl = $('#lks'), work = $('#work'), board = $('#board'), world = $('#world'), nodesEl = $('#nodes'), secEl = $('#sections'), wireLayer = $('#wireLayer'), fmtEl = $('#fmt'), dlg = $('#dlg'), dlgIn = $('#dlgIn');
const rmq = matchMedia('(prefers-reduced-motion: reduce)');
let reduce = rmq.matches; const onRmq = e => { reduce = e.matches; }; rmq.addEventListener('change', onRmq); OFF.push(() => rmq.removeEventListener('change', onRmq));
const byId = id => BOARD.nodes.find(n => n.id === id);
const nodeEl = id => nodesEl.querySelector(`[data-id="${CSS.escape(id)}"]`);
const labelOf = n => n ? (n.type === 'total' ? 'Всё вместе' : n.type === 'blk' ? blkTitle(n) : dirLabel(n) || n.name || n.text || 'Элемент') : '';
const typing = t => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/* ═══════════════════ Доска: отрисовка ═══════════════════ */
const pct = (f, p) => p ? Math.max(0, Math.min(100, Math.round(f / p * 100))) : 0;
const isNarrow = () => board.clientWidth < 600;
const P = n => isNarrow() ? { x: n.mx ?? n._x ?? 0, y: n.my ?? n._y ?? 0 } : { x: n.x, y: n.y };
function setP(n, x, y) { if (isNarrow()) { n.mx = x; n.my = y; } else { n.x = x; n.y = y; } }

function nodeHTML(n) { return hideSumsHTML(nodeHTML0(n)); }   // 18.12.2026: суммы в карточках и схемах — скрыты, пока не открыли
function nodeHTML0(n) {
  if (n.type === 'blk') return blkHTML(n);
  const ofA = n.of ? ` data-of="${esc(n.of)}"` : '';       // фигура или заметка внутри схемы бизнеса
  const shape = n.shape || 'round', fill = n.fill || 'outline';
  const cls = `node ${n.type} shape-${shape} fill-${fill}`, st = `--c:${n.c || '#7c9cf7'}`;
  if (n.type === 'total') {
    const left = n.received - n.spent, op = openSubs.has('total');
    return `<button type="button" class="${cls}" data-id="total" style="${st}" ${edit ? '' : `aria-expanded="${op}" aria-controls="sub-total"`} aria-label="Всё вместе за ${MONTH.nom}: получено ${money(n.received)}, расходы ${money(n.spent)}, осталось ${money(left)}. ${edit ? 'Выбрать для оформления' : 'Схема по деньгам'}"><span class="tog" aria-hidden="true">${op ? '−' : '+'}</span>
      <span class="h">Всё вместе <span class="t tone ok">${MONTH.nom}</span></span>
      <span class="rows">
        <span><span>Получено</span><b class="num">${money(n.received)}</b></span>
        <span><span>Расходы</span><b class="num">${money(n.spent)}</b></span>
        <span><span>Осталось</span><b class="num ${left >= 0 ? 'pos' : ''}">${money(left)}</b></span>
      </span>
      <span class="priv">Ждём ещё ${money(n.waiting)} · суммы видите только вы</span></button>`;
  }
  // 18.12.2026 (a11y п. 8): кнопка — только в правке; в просмотре нажатие ничего не делает: заметка — role="note", фигура — просто текст
  const pick = edit ? ' role="button" tabindex="0"' : '';
  if (n.type === 'note') return `<div class="${cls}" data-id="${esc(n.id)}"${ofA} style="${st}"${pick || ' role="note"'} aria-label="Заметка: ${esc(n.text)}"><span class="txt">${esc(n.text)}</span></div>`;
  if (n.type === 'fig') { const sv = SVG_SH[shape]; return `<div class="${cls}${sv ? ' svgsh' : ''}" data-id="${esc(n.id)}"${ofA} style="${st}"${pick}${edit ? ` aria-label="${esc(figAria(n))}"` : ''}>${sv ? `<svg class="dia" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${sv}</svg>` : ''}${!edit && sv ? `<span class="sr">${SHAPE_NAME[shape]}: </span>` : ''}<span class="txt">${esc(n.text)}</span></div>`; }
  if (n.proj) return projHTML(n);                         // 18.12.2026: карточка проекта — внизу «Направления · N»
  // Главная цифра — из выбранного раздела CRM (окно «Настроить…»); своя, вписанная руками, — как есть
  const M0 = n.src && MET[n.src], isMoney = M0 ? !!M0.money : n.unit === 'money', fact = M0 ? M0.v[n.id] : n.fact;
  const v = x => x == null ? '—' : isMoney ? money(x) : fmt(x);
  // 18.12.2026: деньги без плана — «28 500 с.»; с планом «с.» один раз в конце — «28 500 из 84 500 с.»; расходы и просрочка — «не больше»
  const pw = M0 && M0.less ? 'не больше' : 'из';
  const big = `${fact == null ? '—' : isMoney && n.plan == null ? money(fact) : isMoney ? sumNum(fact) : fmt(fact)}${n.plan != null ? `<small>${pw} ${isMoney ? money(n.plan) : fmt(n.plan)}</small>` : ''}`;
  const aria = `${esc(labelOf(n))}: ${esc(n.lab)} ${v(fact)}${n.plan ? ` ${pw} ` + v(n.plan) : ''}, ${esc(n.tone[1])}${(n.subs || []).map(([a, b]) => `, ${esc(a)} ${esc(b)}`).join('')}. ${edit ? 'Выбрать для оформления' : 'Схема бизнеса'}`;
  const op = openSubs.has(n.id), exp = edit ? '' : `aria-expanded="${op}" aria-controls="sub-${esc(n.id)}"`, tog = `<span class="tog" aria-hidden="true">${op ? '−' : '+'}</span>`;
  const head = `<span class="h"><i class="dot"></i><span class="nm">${esc(n.name)}</span>${shape === 'circle' ? '' : `<span class="t tone ${n.tone[0]}">${esc(n.tone[1])}</span>`}</span>`;
  if (shape === 'pill' || shape === 'circle') {     // компактно: только главная цифра
    return `<button type="button" class="${cls}" data-id="${esc(n.id)}" style="${st}" ${exp} aria-label="${aria}">${tog}${head}<span class="big num">${big}</span>${shape === 'circle' ? `<span class="tone ${n.tone[0]}">${esc(n.tone[1])}</span>` : ''}</button>`;
  }
  const go = op ? 'Свернуть схему' : 'Открыть схему';   // стрелка — CSS: глиф ▾ в Onest выглядит точкой
  return `<button type="button" class="${cls}" data-id="${esc(n.id)}" style="${st}" ${exp} aria-label="${aria}">${tog}${head}
    <span class="lab">${esc(n.lab)}</span>
    <span class="big num">${big}</span>
    ${n.plan ? `<span class="bar"><i style="width:${pct(fact || 0, n.plan)}%"></i></span>` : ''}
    <span class="subs">${(n.subs || []).map(([a, b]) => `<span><b>${esc(a)}</b> ${esc(b)}</span>`).join('')}</span>
    <span class="go">${go}</span></button>`;
}
function columnLayout() {
  const gk = Object.keys(BOARD.groups), last = 2 + gk.length;
  const rank = n => n.type === 'total' ? 0 : n.group && gk.includes(n.group) ? 1 + gk.indexOf(n.group) : n.type === 'biz' ? 1 + gk.length : last;
  const order = BOARD.nodes.filter(n => !isBlk(n)).sort((a, b) => rank(a) - rank(b) || (a.parent ? 1 : 0) - (b.parent ? 1 : 0) || (rank(a) === last ? (a.y || 0) - (b.y || 0) || (a.x || 0) - (b.x || 0) : (a.x || 0) - (b.x || 0)));
  let y = 0, prev;
  for (const n of order) {
    const el = nodeEl(n.id); if (!el) continue;
    if (n.group && n.group !== prev) y += 70;            // 18.12.2026: место под заголовок рамки (у каждого бизнеса своя)
    n._x = 60; n._y = y;
    y += el.offsetHeight + 32; prev = n.group || null;
    if (openSubs.has(n.id)) {                             // телефон: схема столбиком под карточкой, следующие карточки ниже
      const cp = P(n), bs = blocksOf(n.id).filter(b => nodeEl(b.id)); let yy = cp.y + el.offsetHeight + (n.sgap ?? GAP);
      bs.forEach((b, j) => { const be = nodeEl(b.id); b._x = cp.x + Math.round((el.offsetWidth - be.offsetWidth) / 2); b._y = yy; yy += be.offsetHeight + blkGap(n, b, bs[j + 1]); });
      y = Math.max(y, yy + 12);
    }
  }
}
function render() {
  const g = grabFocus(nodesEl);                           // блоки схем живут в #nodes — фокус в форме задачи не теряем
  cleanSubs(); refreshMet(); applyLive(); rollup();                                  // 18.12.2026: цифра WeBrand — сумма направлений; свёрнутые направления не рисуем
  nodesEl.innerHTML = BOARD.nodes.filter(n => !isBlk(n) && !dirHidden(n)).map(n => nodeHTML(n) + (openSubs.has(n.id) ? blocksOf(n.id).map(nodeHTML).join('') : '')).join('');
  updateCollapseAll(); restoreFocus(g); relayout(); markSel();
}
function rectOf(id) {
  const el = nodeEl(id);
  return el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null;
}
const groupRects = {};
function drawSections() {
  secEl.innerHTML = '';
  for (const [gid, g] of Object.entries(BOARD.groups)) {
    const rs = BOARD.nodes.filter(n => n.group === gid).flatMap(n => [rectOf(n.id), subRect(n.id)]).filter(Boolean);
    if (!rs.length) { delete groupRects[gid]; continue; }
    const pad = 22, x1 = Math.min(...rs.map(r => r.x)) - pad, y1 = Math.min(...rs.map(r => r.y)) - pad,
          x2 = Math.max(...rs.map(r => r.x + r.w)) + pad, y2 = Math.max(...rs.map(r => r.y + r.h)) + pad;
    groupRects[gid] = { x: x1, y: y1 - 34, w: x2 - x1, h: y2 - y1 + 34 };
    const d = document.createElement('div');
    d.className = 'section' + (edit && selected && selected.kind === 'group' && selected.id === gid ? ' gsel' : '');
    d.style.cssText = `left:${x1}px;top:${y1}px;width:${x2 - x1}px;height:${y2 - y1}px;--s:${g.c}`;
    const inner = `${esc(g.title)}${g.sub ? `<small>${esc(g.sub)}</small>` : ''}`;
    d.innerHTML = edit ? `<button type="button" class="st-title" data-group="${gid}" aria-label="Рамка «${esc(g.title)}»: выбрать для оформления">${inner}</button>` : `<span class="st-title">${inner}</span>`;
    secEl.appendChild(d);
  }
  navSoon();                                               // 18.12.2026: на карте доски — новые места
}
const bez = (p1, c1, c2, p2) => ({ x: (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8, y: (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8 });
/* Разводка линий (18.12.2026). Владелец: «когда нажимаю и перетаскиваю — стрелки путаются; исправь, оптимизируй эти линии».
   Связи внутри схем и нарисованные вручную — ломаные под прямым углом со скруглёнными углами. Стороны выхода и входа —
   по самой короткой дороге с наименьшим числом углов, без захода под свои и чужие блоки; прежние стороны держатся с запасом,
   чтобы у границы линия не прыгала. Концы на одной стороне — веером в таком порядке, чтобы линии у блока не перекрещивались;
   блоки друг под другом — прямая стрелка. Толстые линии денег к «Всё вместе» и к карточкам проектов — плавные кривые, на телефоне — пучком слева. */
const SIDE = { t: [0, -1], b: [0, 1], l: [-1, 0], r: [1, 0] };   // наружная нормаль стороны
const WR = { r: 12, stub: 16, bend: 36, hyst: 26, lane: 8, obs: 1500, own: 5000 };   // радиус угла; отступ от блока; цена угла и запас смены сторон (в px длины); шаг дорожек; цена захода под чужой и под свой блок
const wireAxes = new Map(), wireSides = new Map(), wireBent = new Set();   // связь «a>b» → что было в прошлый кадр: ось кривой, стороны ломаной; кривые, что сейчас обходят блоки ломаной
// Куда сходятся деньги: «Всё вместе» и проекты (WeBrand, Namo, Sabt, Samad) — к ним толстые кривые, на телефоне — пучок слева
const isMoneyHub = id => id === 'total' || !!(byId(id) || {}).proj;
const wireOpp = (sa, sb) => SIDE[sa][0] === -SIDE[sb][0] && SIDE[sa][1] === -SIDE[sb][1];   // стороны смотрят друг на друга
// Кривая к «Всё вместе»: карточка заметно ниже или выше — вертикально, рядом — сбоку; у границы держится прежняя ось
function wireAxis(key, a, b) {
  const gx = Math.max(b.x - a.x - a.w, a.x - b.x - b.w), gy = Math.max(b.y - a.y - a.h, a.y - b.y - b.h);   // зазоры; меньше нуля — по этой оси блоки перекрываются
  const prev = wireAxes.get(key);
  const ax = gy >= (prev === 'v' ? 0 : 24) ? 'v' : gx >= (prev === 'h' ? -24 : 0) ? 'h' : gy >= 0 ? 'v' : prev || (gx > gy ? 'h' : 'v');
  wireAxes.set(key, ax); return ax;
}
// Точка на стороне: середина ± сдвиг; у круга, ромба и капсулы — у видимого края, а не у рамки
function sidePt(r, s, off, shape) {
  const [nx, ny] = SIDE[s], half = ny ? r.w / 2 : r.h / 2, nrm = ny ? r.h / 2 : r.w / 2, u = Math.min(1, Math.abs(off) / (half || 1));
  let depth = nrm;
  if (shape === 'circle') depth = nrm * Math.sqrt(1 - u * u);
  else if (shape === 'diamond' || shape === 'star') depth = nrm * (1 - u);
  else if (shape === 'pill' && nx && half < nrm) depth = nrm - half + half * Math.sqrt(1 - u * u);   // скруглённый торец капсулы
  else if (shape === 'triangle') {                         // треугольник вершиной вверх: верх сходится к вершине, бока наклонные, низ ровный
    if (s === 't') depth = Math.max(0, nrm * (1 - 2 * u));
    else if (nx) depth = nrm * clamp(.5 + off / (2 * (half || 1)), 0, 1);
  }   // шестиугольник, параллелограмм, стрелка, цилиндр и незнакомые формы — по рамке
  return { x: r.x + r.w / 2 + nx * depth + (ny ? off : 0), y: r.y + r.h / 2 + ny * depth + (nx ? off : 0) };
}
// Где на стороне можно ставить концы — [от, до] вдоль стороны; у круга, ромба и закруглённых торцов — ближе к середине
function sideSpan(r, s, shape) {
  const v = SIDE[s][1] !== 0, half = v ? r.w / 2 : r.h / 2, c = v ? r.x + half : r.y + half;
  let lim = half - Math.min(18, half / 2);
  if (shape === 'triangle') lim = half * (s === 't' ? .3 : .45);
  else if (shape === 'circle' || shape === 'diamond' || shape === 'star' || shape === 'hexagon' || (shape === 'pill' && !v)) lim = half * .45;
  else if (shape === 'pill') lim = Math.max(half * .3, half - r.h / 2);
  return [c - lim, c + lim];
}
// Конец линии: lat — координата вдоль стороны; у входа — отступ, чтобы наконечник стрелки целиком был перед блоком
function portPt(r, s, lat, shape, gap = 0) {
  const v = SIDE[s][1] !== 0, e = sidePt(r, s, lat - (v ? r.x + r.w / 2 : r.y + r.h / 2), shape);
  return { x: e.x + SIDE[s][0] * gap, y: e.y + SIDE[s][1] * gap };
}
// Отрезок по прямой оси заходит внутрь прямоугольника, раздутого на e
const segHit = (p, q, r, e) => Math.max(p.x, q.x) > r.x - e && Math.min(p.x, q.x) < r.x + r.w + e && Math.max(p.y, q.y) > r.y - e && Math.min(p.y, q.y) < r.y + r.h + e;
// Ломаная без лишних точек; косой отрезок или разворот назад (петля по самой себе) — null
function wireSimplify(pts) {
  const q = [{ x: pts[0].x, y: pts[0].y }];
  for (let k = 1; k < pts.length; k++) {
    const l = q[q.length - 1], dx = pts[k].x - l.x, dy = pts[k].y - l.y;
    const sx = Math.abs(dx) < .5 ? 0 : Math.sign(dx), sy = Math.abs(dy) < .5 ? 0 : Math.sign(dy);
    if (!sx && !sy) continue;
    if (sx && sy) return null;
    const p = sx ? { x: pts[k].x, y: l.y } : { x: l.x, y: pts[k].y };
    if (q.length > 1) {
      const m = q[q.length - 2], ux = Math.sign(l.x - m.x), uy = Math.sign(l.y - m.y);
      if (ux === -sx && uy === -sy) return null;
      if (ux === sx && uy === sy) { q[q.length - 1] = p; continue; }
    }
    q.push(p);
  }
  return q.length > 1 ? q : null;
}
// Цена ломаной: длина, углы, заход под свои блоки, мелкие ступеньки, короткий конец под стрелкой.
// null — выходит не по своей стороне, входит не против стороны цели или идёт петлёй
function wireEval(pts, sa, sb, A, B, back) {
  const q = wireSimplify(pts); if (!q) return null;
  const n1 = SIDE[sa], n2 = SIDE[sb], ns = q.length - 1;
  if (Math.sign(q[1].x - q[0].x) !== n1[0] || Math.sign(q[1].y - q[0].y) !== n1[1]) return null;
  if (Math.sign(q[ns].x - q[ns - 1].x) !== -n2[0] || Math.sign(q[ns].y - q[ns - 1].y) !== -n2[1]) return null;
  let len = 0, pen = 0;
  for (let k = 0; k < ns; k++) {
    const a = q[k], b = q[k + 1], l = Math.abs(b.x - a.x) + Math.abs(b.y - a.y); len += l;
    if (k > 0 && segHit(a, b, A, 4)) pen += WR.own;       // первый отрезок начинается у своего блока, последний — у цели
    if (k < ns - 1 && segHit(a, b, B, 4)) pen += WR.own;
    if (k > 0 && k < ns - 1 && l < 12) pen += 24;          // мелкая ступенька
    if (k === 0 && ns > 1 && l < 8) pen += 12;
    if (k === ns - 1 && l < back) pen += 40 + (back - l) * 4;   // наконечнику нужен прямой конец
  }
  return { q, pen, score: len + WR.bend * (ns - 1) + pen };
}
// Кандидаты от p1 (выход по стороне sa) до p2 (вход в сторону sb): прямая, «Г», «Z» и «П» через линейку —
// середину зазора, отступ у стороны или обход снаружи обоих блоков; deep — с тремя-четырьмя углами (блоки наехали, цель позади)
function wireCands(A, B, sa, sb, p1, p2, deep) {
  const m = WR.stub, n1 = SIDE[sa], n2 = SIDE[sb], P = (x, y) => ({ x, y }), out = [], xs = [], ys = [];
  const ax2 = A.x + A.w, ay2 = A.y + A.h, bx2 = B.x + B.w, by2 = B.y + B.h;
  if (B.x > ax2) xs.push([(ax2 + B.x) / 2, -3]); else if (A.x > bx2) xs.push([(bx2 + A.x) / 2, -3]);   // середина зазора — чуть дешевле
  if (B.y > ay2) ys.push([(ay2 + B.y) / 2, -3]); else if (A.y > by2) ys.push([(by2 + A.y) / 2, -3]);
  const sA = n1[0] ? (n1[0] > 0 ? ax2 : A.x) + n1[0] * m : (n1[1] > 0 ? ay2 : A.y) + n1[1] * m;
  const sB = n2[0] ? (n2[0] > 0 ? bx2 : B.x) + n2[0] * (m + 10) : (n2[1] > 0 ? by2 : B.y) + n2[1] * (m + 10);
  (n1[0] ? xs : ys).push([sA, 0]); (n2[0] ? xs : ys).push([sB, 0]);
  xs.push([Math.min(A.x, B.x) - m, 0], [Math.max(ax2, bx2) + m, 0]);
  ys.push([Math.min(A.y, B.y) - m, 0], [Math.max(ay2, by2) + m, 0]);
  if (!deep) {
    out.push([[p1, p2], 0], [[p1, P(p1.x, p2.y), p2], 0], [[p1, P(p2.x, p1.y), p2], 0]);
    for (const [y, w] of ys) out.push([[p1, P(p1.x, y), P(p2.x, y), p2], w]);
    for (const [x, w] of xs) out.push([[p1, P(x, p1.y), P(x, p2.y), p2], w]);
    return out;
  }
  for (const [x, wx] of xs) for (const [y, wy] of ys) out.push([[p1, P(p1.x, y), P(x, y), P(x, p2.y), p2], wx + wy], [[p1, P(x, p1.y), P(x, y), P(p2.x, y), p2], wx + wy]);
  if (n1[1] && n2[1]) for (const [x, w] of xs) out.push([[p1, P(p1.x, sA), P(x, sA), P(x, sB), P(p2.x, sB), p2], w]);
  if (n1[0] && n2[0]) for (const [y, w] of ys) out.push([[p1, P(sA, p1.y), P(sA, y), P(sB, y), P(sB, p2.y), p2], w]);
  return out;
}
// Заход под чужие блоки рядом — очень дорого, но не запрещено: если обойти нельзя, линия всё равно дойдёт
const wireObs = (q, near) => { let p = 0; for (const r of near) for (let k = 0; k < q.length - 1; k++) if (segHit(q[k], q[k + 1], r, 6)) { p += WR.obs; break; } return p; };
// Лучшая ломаная для пары сторон; deep — кандидаты с тремя-четырьмя углами (их смотрим, только если простые не проходят)
function wireBest(it, sa, sb, p1, p2, deep) {
  let best = null;
  for (const [pts, w] of wireCands(it.ra, it.rb, sa, sb, p1, p2, deep)) {
    const e = wireEval(pts, sa, sb, it.ra, it.rb, it.back); if (!e) continue;
    e.obs = e.pen < WR.own ? wireObs(e.q, it.near || []) : 0; e.total = e.score + w + e.obs; e.ok = e.pen < WR.own && !e.obs;
    if (!best || e.total < best.total) best = e;
  }
  return best;
}
// Дорога для уже выбранных сторон и концов: простая или с тремя-четырьмя углами — что дешевле
function wireFinal(it) {
  const sig = wireInSig(it) + it.sa + it.sb + wireRk(it.p1) + wireRk(it.p2), m = wireMemo.get('f' + it.key);
  if (m && m.sig === sig) { it.q = m.q; return; }         // концы и блоки рядом не сдвинулись — дорога та же
  let e = wireBest(it, it.sa, it.sb, it.p1, it.p2, false);
  const low = Math.abs(it.p2.x - it.p1.x) + Math.abs(it.p2.y - it.p1.y) + 3 * WR.bend - 6;
  if (!e || low < e.total) { const d = wireBest(it, it.sa, it.sb, it.p1, it.p2, true); if (d && (!e || d.total < e.total)) e = d; }
  it.q = e ? e.q : [it.p1, it.p2]; wireMemo.set('f' + it.key, { sig, q: it.q });
}
// Перерисовка при перетаскивании: дорогу заново ищем только у тех связей, у которых сдвинулся конец или блок рядом
const wireMemo = new Map(), wireRk = r => `${Math.round(r.x * 10)},${Math.round(r.y * 10)},${Math.round((r.w || 0) * 10)},${Math.round((r.h || 0) * 10)};`;
const wireInSig = it => wireRk(it.ra) + wireRk(it.rb) + it.near.map(wireRk).join('') + it.shA + it.shB + it.gap;
// Чужие блоки, мимо которых может пройти линия (рядом с обоими концами)
function wireNear(obs, it) {
  const m = WR.stub + 14, A = it.ra, B = it.rb, out = [];
  const x1 = Math.min(A.x, B.x) - m, y1 = Math.min(A.y, B.y) - m, x2 = Math.max(A.x + A.w, B.x + B.w) + m, y2 = Math.max(A.y + A.h, B.y + B.h) + m;
  for (const o of obs) if (o.id !== it.a && o.id !== it.b && o.r.x < x2 && o.r.x + o.r.w > x1 && o.r.y < y2 && o.r.y + o.r.h > y1) out.push(o.r);
  return out;
}
// Концы для выбора сторон: середины сторон; стороны друг напротив друга с общим участком — точно напротив (прямая стрелка)
function wireEnds(it, sa, sb) {
  const [a0, a1] = sideSpan(it.ra, sa, it.shA), [b0, b1] = sideSpan(it.rb, sb, it.shB);
  let la = (a0 + a1) / 2, lb = (b0 + b1) / 2;
  if (wireOpp(sa, sb) && Math.min(a1, b1) - Math.max(a0, b0) >= 30) la = lb = clamp((la + lb) / 2, Math.max(a0, b0), Math.min(a1, b1));
  return [portPt(it.ra, sa, la, it.shA), portPt(it.rb, sb, lb, it.shB, it.gap)];
}
// Стороны ломаной: перебор всех 16 пар, самая дешёвая дорога; прежняя пара дешевле на запас — у границы не прыгает.
// Дороги с тремя-четырьмя углами считаем только для пар, где они ещё могут оказаться дешевле найденной
function wirePick(it) {
  const prev = wireSides.get(it.key), sig = wireInSig(it) + prev, m = wireMemo.get('p' + it.key); let best = null;
  if (m && m.sig === sig) { it.sa = m.sa; it.sb = m.sb; it.q = m.q; return; }
  const take = (sa, sb, e) => { if (!e) return; const s = e.total - (sa + sb === prev ? WR.hyst : 0); if (!best || s < best.s) best = { s, sa, sb, q: e.q }; };
  for (const sa of 'tblr') for (const sb of 'tblr') { const [p1, p2] = wireEnds(it, sa, sb); take(sa, sb, wireBest(it, sa, sb, p1, p2, false)); }
  for (const sa of 'tblr') for (const sb of 'tblr') {
    const [p1, p2] = wireEnds(it, sa, sb), low = Math.abs(p2.x - p1.x) + Math.abs(p2.y - p1.y) + 3 * WR.bend - 6 - (sa + sb === prev ? WR.hyst : 0);
    if (!best || low < best.s) take(sa, sb, wireBest(it, sa, sb, p1, p2, true));
  }
  if (!best) { const [p1, p2] = wireEnds(it, 'b', 't'); best = { sa: 'b', sb: 't', q: [p1, p2] }; }
  it.sa = best.sa; it.sb = best.sb; it.q = best.q; wireSides.set(it.key, best.sa + best.sb);
  wireMemo.set('p' + it.key, { sig, sa: it.sa, sb: it.sb, q: it.q });
}
// Как линия уходит от стороны: sg — куда сворачивает вбок (−1, 0, 1), dp — на какой глубине от края блока, ex — где кончается вдоль стороны
function wireKey(e, s, c, r) {
  const [nx, ny] = SIDE[s], lat = p => ny ? p.x : p.y, dep = p => p.x * nx + p.y * ny, it = e.it, d0 = dep(sidePt(r, s, 0));
  const q = it.q ? (e.end ? it.q.slice().reverse() : it.q) : null;
  if (!q) {                                               // кривая: по середине стороны на другом конце
    const o = e.end ? sidePt(it.ra, it.sa, 0) : sidePt(it.rb, it.sb, 0), dl = lat(o) - c;
    e.sg = Math.abs(dl) < 1 ? 0 : Math.sign(dl); e.dp = dep(o) - d0; e.ex = lat(o); return;
  }
  e.sg = 0; e.dp = 0; e.ex = lat(q[q.length - 1]);
  for (let k = 0; k < q.length - 1; k++) { const dl = lat(q[k + 1]) - lat(q[k]); if (Math.abs(dl) >= .5) { e.sg = Math.sign(dl); e.dp = dep(q[k]) - d0; break; } }
}
// Порядок вдоль стороны: свернувшие влево — снаружи слева (кто раньше свернул и дальше ушёл — крайний), прямые — посередине, вправо — справа
const wireRd = v => Math.abs(v) < WR.lane ? 0 : v;   // глубины ближе шага дорожек — одна глубина: порядок по тому, кто дальше уходит вбок
const wireCmp = (p, q) => p.sg - q.sg || (p.sg < 0 ? wireRd(p.dp - q.dp) : p.sg > 0 ? wireRd(q.dp - p.dp) : 0) || p.ex - q.ex || p.it.i - q.it.i || p.end - q.end;
// Концы на одной стороне — веером по этому порядку; одна связь между сторонами напротив — прямой стрелкой
function wirePorts(rs) {
  const groups = new Map();
  for (const it of rs) for (const end of [0, 1]) { const k = end ? it.b + '\n' + it.sb : it.a + '\n' + it.sa; if (!groups.has(k)) groups.set(k, []); groups.get(k).push({ it, end }); }
  for (const g of groups.values()) {
    const f = g[0], r = f.end ? f.it.rb : f.it.ra, s = f.end ? f.it.sb : f.it.sa, [lo, hi] = sideSpan(r, s, f.end ? f.it.shB : f.it.shA), c = (lo + hi) / 2;
    for (const e of g) wireKey(e, s, c, r);
    g.sort(wireCmp);
    const n = g.length, step = n > 1 ? Math.min(g.some(e => e.it.kind === 'curve') ? 46 : 22, (hi - lo) / (n - 1)) : 0;
    g.forEach((e, j) => { e.lat = c + (j - (n - 1) / 2) * step; e.n = n; e.it[e.end ? 'eB' : 'eA'] = e; });
  }
  for (const it of rs) {
    if (it.kind !== 'ortho' || !wireOpp(it.sa, it.sb)) continue;
    const A = it.eA, B = it.eB, [a0, a1] = sideSpan(it.ra, it.sa, it.shA), [b0, b1] = sideSpan(it.rb, it.sb, it.shB), lo = Math.max(a0, b0), hi = Math.min(a1, b1);
    if (A.n === 1 && B.n === 1) { if (hi - lo >= 30) A.lat = B.lat = clamp((a0 + a1 + b0 + b1) / 4, lo, hi); }
    else if (B.n === 1) { if (A.lat >= b0 && A.lat <= b1) B.lat = A.lat; }
    else if (A.n === 1) { if (B.lat >= a0 && B.lat <= a1) A.lat = B.lat; }
  }
  for (const it of rs) wireEndsAt(it);
  return groups;
}
const wireEndsAt = it => { it.p1 = portPt(it.ra, it.sa, it.eA.lat, it.shA); it.p2 = portPt(it.rb, it.sb, it.eB.lat, it.shB, it.gap); };
// Соседние концы на стороне, а линии всё равно пересеклись (например, две встречные связи одних и тех же блоков) — поменять концы местами
function wireUntangle(groups) {
  for (const g of groups.values()) for (let j = 0; j + 1 < g.length; j++) {
    const a = g[j], b = g[j + 1], A = a.it, B = b.it;
    if (A === B || A.kind !== 'ortho' || B.kind !== 'ortho') continue;
    const was = wireCross(A.q, B.q); if (!was) continue;
    const keep = [A.q, B.q, a.lat, b.lat];
    [a.lat, b.lat] = [b.lat, a.lat]; wireEndsAt(A); wireEndsAt(B); wireFinal(A); wireFinal(B);
    if (wireCross(A.q, B.q) < was) { g[j] = b; g[j + 1] = a; continue; }
    [A.q, B.q, a.lat, b.lat] = keep; wireEndsAt(A); wireEndsAt(B);
  }
}
// Средние отрезки двух ломаных легли друг на друга (общая сторона или просто рядом) — развести на 8 px;
// из вариантов сдвига — тот, где эти две линии не пересекаются (внешняя сворачивает ближе к блоку)
function wireLanes(rs) {
  const L = rs.filter(it => it.kind === 'ortho' && it.q.length === 4), h = WR.lane / 2;
  for (let pass = 0; pass < 2; pass++) for (let x = 0; x < L.length; x++) for (let y = x + 1; y < L.length; y++) {
    const a = L[x], b = L[y], A = a.q, B = b.q, v = A[1].x === A[2].x;
    if (v !== (B[1].x === B[2].x)) continue;
    const ca = v ? A[1].x : A[1].y, cb = v ? B[1].x : B[1].y; if (Math.abs(ca - cb) >= WR.lane) continue;
    const ra = v ? [A[1].y, A[2].y] : [A[1].x, A[2].x], rb = v ? [B[1].y, B[2].y] : [B[1].x, B[2].x];
    if (Math.min(Math.max(...ra), Math.max(...rb)) - Math.max(Math.min(...ra), Math.min(...rb)) <= 2) continue;
    const m = (ca + cb) / 2; let best = null;
    for (const [ta, tb] of [[m - h, m + h], [m + h, m - h], [ca, ca + 2 * h], [ca, ca - 2 * h], [cb + 2 * h, cb], [cb - 2 * h, cb]]) {
      const qa = wireMove(a, v, ta), qb = qa && wireMove(b, v, tb); if (!qb) continue;
      const sc = wireCross(qa, qb) * 1000 + Math.abs(ta - ca) + Math.abs(tb - cb);
      if (!best || sc < best.sc) best = { sc, qa, qb };
    }
    if (best) { a.q = best.qa; b.q = best.qb; }
  }
}
function wireMove(it, v, c) {                             // средний отрезок — на координату c; null, если ломаная испортилась
  const q = it.q.map(p => ({ x: p.x, y: p.y }));
  if (v) q[1].x = q[2].x = c; else q[1].y = q[2].y = c;
  const e = wireEval(q, it.sa, it.sb, it.ra, it.rb, it.back);
  return e && e.pen < WR.own && e.q.length === 4 && wireObs(e.q, it.near || []) <= wireObs(it.q, it.near || []) ? e.q : null;
}
function wireCross(p, q) {                                // сколько раз две ломаные пересекаются (идут друг по другу — вдвое хуже)
  let n = 0;
  for (let i = 0; i < p.length - 1; i++) for (let j = 0; j < q.length - 1; j++) {
    const a = p[i], b = p[i + 1], c = q[j], d = q[j + 1], va = a.x === b.x, vc = c.x === d.x;
    if (va !== vc) {
      const [h1, h2, w1, w2] = va ? [c, d, a, b] : [a, b, c, d];   // h — горизонтальный отрезок, w — вертикальный
      if (w1.x > Math.min(h1.x, h2.x) && w1.x < Math.max(h1.x, h2.x) && h1.y > Math.min(w1.y, w2.y) && h1.y < Math.max(w1.y, w2.y)) n++;
    } else if (va ? Math.abs(a.x - c.x) < 1 : Math.abs(a.y - c.y) < 1) {
      const o = va ? Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)) : Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
      if (o > 2) n += 2;
    }
  }
  return n;
}
// Ломаная → путь SVG со скруглёнными углами; угол у стрелки не заходит под наконечник. mid и tan — середина по длине и направление там
function wirePath(q, back) {
  const f = v => Math.round(v * 10) / 10, n = q.length, L = [];
  let total = 0, d = `M${f(q[0].x)},${f(q[0].y)}`;
  for (let k = 0; k < n - 1; k++) { const l = Math.hypot(q[k + 1].x - q[k].x, q[k + 1].y - q[k].y); L.push(l); total += l; }
  for (let k = 1; k < n - 1; k++) {
    const a = q[k - 1], c = q[k], b = q[k + 1];
    const r = Math.max(0, Math.min(WR.r, k === 1 ? L[0] - 2 : L[k - 1] / 2, k === n - 2 ? L[k] - back - 2 : L[k] / 2));
    const ux = Math.sign(c.x - a.x), uy = Math.sign(c.y - a.y), vx = Math.sign(b.x - c.x), vy = Math.sign(b.y - c.y);
    d += r >= 1 ? ` L${f(c.x - ux * r)},${f(c.y - uy * r)} Q${f(c.x)},${f(c.y)} ${f(c.x + vx * r)},${f(c.y + vy * r)}` : ` L${f(c.x)},${f(c.y)}`;
  }
  d += ` L${f(q[n - 1].x)},${f(q[n - 1].y)}`;
  let h = total / 2, mid = q[0], tan = { x: 0, y: 1 };
  for (let k = 0; k < n - 1; k++) {
    if (h <= L[k] || k === n - 2) {
      const t = L[k] ? Math.min(1, h / L[k]) : 0, a = q[k], b = q[k + 1];
      mid = { x: f(a.x + (b.x - a.x) * t), y: f(a.y + (b.y - a.y) * t) }; tan = { x: b.x - a.x, y: b.y - a.y }; break;
    }
    h -= L[k];
  }
  return { d, mid, tan };
}
// Телефон: линии к «Всё вместе» и к проектам — пучком слева. Ближняя карточка — ближняя к блокам дорожка и вход с её стороны
// (у тех, что ниже, — нижний, у тех, что выше, — верхний); шаг дорожек — от толщины линий; занятую на той же высоте дорожку обходим снаружи
function wireBus(list) {
  const hubs = new Map(), sp = (p, q) => (p.st.w + q.st.w) / 2 + 3, done = [];
  for (const it of list) { if (!hubs.has(it.b)) hubs.set(it.b, []); hubs.get(it.b).push(it); }
  const x0 = Math.min(...list.map(it => Math.min(it.ra.x, it.rb.x))) - 14;
  for (const g of hubs.values()) {
    const B = g[0].rb, cy = B.y + B.h / 2;
    for (const it of g) { it.p1 = sidePt(it.ra, 'l', Math.min(0, 34 - it.ra.h / 2), it.shA); it.dist = Math.abs(it.p1.y - cy); }
    const up = g.filter(it => it.p1.y < cy).sort((p, q) => p.dist - q.dist), dn = g.filter(it => it.p1.y >= cy).sort((p, q) => p.dist - q.dist);
    const E = up.concat(dn.slice().reverse());            // входы сверху вниз
    let span = 0; for (let k = 1; k < E.length; k++) span += sp(E[k - 1], E[k]);
    const f = span > B.h - 24 && span > 0 ? Math.max(0, B.h - 24) / span : 1;
    let y = cy - span * f / 2;
    E.forEach((it, k) => { if (k) y += sp(E[k - 1], it) * f; it.ey = y; });
    for (const it of up.concat(dn)) {                     // ближние — первыми, на ближнюю свободную дорожку
      const y1 = Math.min(it.p1.y, it.ey) - 2, y2 = Math.max(it.p1.y, it.ey) + 2;
      let x = x0 - it.st.w / 2;
      for (let moved = true; moved;) { moved = false; for (const o of done) if (o.y1 < y2 && o.y2 > y1 && Math.abs(o.lx - x) < sp(o, it)) { x = o.lx - sp(o, it); moved = true; } }
      it.lx = x; it.y1 = y1; it.y2 = y2; done.push(it);
      const p2 = { x: B.x - it.gap, y: it.ey };
      it.q = wireSimplify([it.p1, { x: x, y: it.p1.y }, { x: x, y: it.ey }, p2]) || [it.p1, p2];
      it.g = wirePath(it.q, it.back);
    }
  }
}
// Все линии кадра: пучок на телефоне, кривые денег, ломаные; стороны → веер концов → дорога → разнос дорожек
function wireRoute(items, obs) {
  const bus = items.filter(it => it.kind === 'bus'), rs = items.filter(it => it.kind !== 'bus');
  if (bus.length) wireBus(bus);
  for (const it of rs) {
    if (it.kind === 'curve') {
      const A = it.ra, B = it.rb, h = wireAxis(it.key, A, B) === 'h';
      const s = (h ? Math.sign(B.x + B.w / 2 - A.x - A.w / 2) : Math.sign(B.y + B.h / 2 - A.y - A.h / 2)) || 1;
      it.sa = h ? (s > 0 ? 'r' : 'l') : (s > 0 ? 'b' : 't'); it.sb = h ? (s > 0 ? 'l' : 'r') : (s > 0 ? 't' : 'b');
      it.near = wireNear(obs, it);
      if (!it.near.length || !wireCurveHits(it)) { wireBent.delete(it.key); continue; }
      wireBent.add(it.key); it.kind = 'ortho';
    }
    it.near = it.near || wireNear(obs, it); wirePick(it);
  }
  wirePorts(rs);
  for (const it of rs) if (it.kind === 'ortho') wireFinal(it);
  const groups = wirePorts(rs);                           // второй раз — порядок концов по настоящим дорогам, а не по прикидке
  for (const it of rs) if (it.kind === 'ortho') wireFinal(it);
  wireUntangle(groups);
  wireLanes(rs);
  for (const it of rs) it.g = it.kind === 'curve' ? wireCurve(it.p1, SIDE[it.sa], it.p2, SIDE[it.sb]) : wirePath(it.q, it.back);
}
// Кривая между сторонами: плечи по нормали, не длиннее зазора (без петель); при большом сдвиге вбок — плавная «S»
function wireBez(p1, n1, p2, n2) {
  const dx = p2.x - p1.x, dy = p2.y - p1.y, along = dx * n1[0] + dy * n1[1], lat = Math.abs(dx * n1[1] - dy * n1[0]);
  const o = clamp(Math.max(along / 2, Math.min(lat / 5, along)), 10, 160);
  return [{ x: p1.x + n1[0] * o, y: p1.y + n1[1] * o }, { x: p2.x + n2[0] * o, y: p2.y + n2[1] * o }];
}
// Кривая денег прошла бы под блоком — в этот раз она ломаная, обходит; кривой станет снова, когда место освободится с запасом
function wireCurveHits(it) {
  const v = SIDE[it.sb][1] !== 0, p1 = sidePt(it.ra, it.sa, 0, it.shA), p2 = portPt(it.rb, it.sb, v ? it.rb.x + it.rb.w / 2 : it.rb.y + it.rb.h / 2, it.shB, it.gap);
  const [c1, c2] = wireBez(p1, SIDE[it.sa], p2, SIDE[it.sb]), e = wireBent.has(it.key) ? 14 : 2;
  let a = p1;
  for (let k = 1; k <= 16; k++) {
    const t = k / 16, u = 1 - t, b = { x: u * u * u * p1.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p2.x, y: u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y };
    for (const r of it.near) if (Math.max(a.x, b.x) > r.x - e && Math.min(a.x, b.x) < r.x + r.w + e && Math.max(a.y, b.y) > r.y - e && Math.min(a.y, b.y) < r.y + r.h + e) return true;
    a = b;
  }
  return false;
}
function wireCurve(p1, n1, p2, n2) {
  const [c1, c2] = wireBez(p1, n1, p2, n2), f = v => Math.round(v * 10) / 10;
  const tan = { x: .75 * (c1.x - p1.x) + 1.5 * (c2.x - c1.x) + .75 * (p2.x - c2.x), y: .75 * (c1.y - p1.y) + 1.5 * (c2.y - c1.y) + .75 * (p2.y - c2.y) };
  const m = bez(p1, c1, c2, p2);
  return { d: `M${f(p1.x)},${f(p1.y)} C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(p2.x)},${f(p2.y)}`, mid: { x: f(m.x), y: f(m.y) }, tan };
}
// Подпись на линии. Доля шагов — маленькой плашкой сбоку от середины, не на стрелке; деньги и «стоит» — на линии, как были
function wireLabel(st, g) {
  const f = v => Math.round(v * 10) / 10;
  if (st.side) {
    const lw = Math.round(st.label.length * 6.6 + 14), m = g.mid, t = g.tan || { x: 0, y: 1 };
    const tr = Math.abs(t.y) >= Math.abs(t.x) ? [m.x + st.w / 2 + 7, m.y] : [m.x - lw / 2, m.y - st.w / 2 - 17];   // вертикальная линия — справа, горизонтальная — над ней
    return { tr: `translate(${f(tr[0])},${f(tr[1])})`, html: `<rect x="0" y="-10" width="${lw}" height="20" rx="10"/><text x="${lw / 2}">${esc(st.label)}</text>` };
  }
  const lw = st.label.length * 7.2 + 18;
  return { tr: `translate(${f(g.mid.x)},${f(g.mid.y)})`, html: `<rect x="${-lw / 2}" y="-12" width="${lw}" height="24" rx="12"/><text>${esc(st.label)}</text>` };
}
// Размеры блоков — один раз за кадр: элементы по id одним проходом, размеры — по запросу, без повторов.
// Уходящие блоки (свёрнутая схема ещё гаснет) — как будто их уже нет: линии к ним не повисают
function wireRects() {
  const els = new Map(), rs = new Map();
  for (const el of nodesEl.children) { const id = el.dataset && el.dataset.id; if (id != null && !els.has(id) && !el.classList.contains('b-out')) els.set(id, el); }
  const R = id => {
    if (rs.has(id)) return rs.get(id);
    const el = els.get(id), r = el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null;
    rs.set(id, r); return r;
  };
  R.all = () => [...els.keys()].map(id => ({ id, r: R(id) })).filter(o => o.r);   // все блоки — чтобы линии их обходили
  return R;
}
// Деньги карточки для линии: главная цифра, если она в деньгах; иначе null (18.12.2026: «+3 с.» у «Платящих клиентов» — ошибка)
function bizMoney(n) {
  const M0 = n && n.src && MET[n.src], isMoney = M0 ? !!M0.money : !!n && n.unit === 'money', v = M0 ? M0.v[n.id] : n && n.fact;
  return isMoney && typeof v === 'number' ? v : null;
}
// Как рисовать связь: деньги — зелёные и толстые, «стоит» — пунктир; своё оформление связи важнее
function wireStyle(na, to, own) {
  let s = { w: 2.5, col: '#7c9cf7', flow: true, label: '' };
  if (na && na.type === 'biz' && isMoneyHub(to)) {        // 18.12.2026: и к «Всё вместе», и к карточке проекта
    if (na.flow === 'money') {
      const fm = bizMoney(na), maxR = Math.max(1, ...BOARD.nodes.filter(n => n.flow === 'money').map(n => bizMoney(n) || 0));
      s = { w: 3 + 7 * ((fm || 0) / maxR), col: '#4cc38a', flow: true, label: fm ? '+' + money(fm) : '', cls: 'money' };
    } else if (na.flow === 'still') s = { w: 2, col: '#5b6475', dash: '6 7', label: 'стоит' };
    else s = { w: 3, col: na.c || '#7c9cf7', flow: true, label: '' };
  }
  const nb = byId(to), sch = (na && na.of) || (nb && nb.of);
  if (sch) {
    s = { w: 2, col: schemeColor(sch), flow: false, label: '', keep: true };
    if (na && nb && na.kind === 'step' && nb.kind === 'step' && na.of === nb.of && stepsOf(na.of)) {
      const va = stepVal(na.of, na.i), vb = stepVal(nb.of, nb.i);
      if (va) { s.label = `${Math.round(vb / va * 100)}%`; s.side = true; if (worstLink(na.of) === na.id + '>' + nb.id) s.cls = 'drop'; }   // 18.12.2026: на линии только доля, «узкое место» — в блоке-шаге
    }
  }
  if (own) {
    if (own.c) s.col = own.c;
    if (own.dash === true) { s.dash = '7 7'; s.flow = false; }
    if (own.dash === false) { s.dash = null; s.flow = true; }
  }
  return s;
}
// Узкое место воронки: связь шаг → шаг, где теряется больше всего заявок (до нулей)
function worstLink(of) {
  let best = null, loss = 0;
  for (const [a, b] of BOARD.links) {
    const na = byId(a), nb = byId(b);
    if (!na || !nb || na.of !== of || nb.of !== of || na.kind !== 'step' || nb.kind !== 'step') continue;
    const va = stepVal(of, na.i), vb = stepVal(of, nb.i);
    if (va > 0 && vb > 0 && va - vb > loss) { loss = va - vb; best = a + '>' + b; }
  }
  return best;
}
const linkMids = [];
let wireSig = '', wireEls = [], lksSig = '';              // что нарисовано: если поменялась только геометрия — двигаем линии, а не пересобираем (18.12.2026)
// 18.12.2026 (ревью): записи о прошлых кадрах линий копились после удалений, «Исходного вида» и сброса — чистим, когда меняется
// число элементов. По самим связям не чистим: у свёрнутой схемы связи временно не рисуются, а запас смены сторон нужен
let wirePruneN = -1;
function wirePrune() {
  if (BOARD.nodes.length === wirePruneN) return; wirePruneN = BOARD.nodes.length;
  const ids = new Set(BOARD.nodes.map(n => n.id)), gone = k => { const j = k.indexOf('>'); return j < 0 || !ids.has(k.slice(0, j)) || !ids.has(k.slice(j + 1)); };
  for (const k of [...wireMemo.keys()]) if (gone(k.slice(1))) wireMemo.delete(k);   // ключ — 'f' или 'p' + «a>b»
  for (const m of [wireAxes, wireSides]) for (const k of [...m.keys()]) if (gone(k)) m.delete(k);
  for (const k of [...wireBent]) if (gone(k)) wireBent.delete(k);
}
function drawWires() {
  wirePrune();
  syncDrops();                                            // «узкое место» в шагах — до замеров: блок может перерисоваться
  const narrow = isNarrow(), R = wireRects(), shapeOf = id => { const n = byId(id); return n && n.shape; };
  const items = [], marks = new Map();
  linkMids.length = 0;
  BOARD.links.forEach(([a, b, own], i) => {
    const ra = R(a), rb = R(b); if (!ra || !rb || a === b) return;   // блок уезжает (сворачивают схему) — его связи не рисуем
    const na = byId(a), st = wireStyle(na, b, own); if (edit || (narrow && !st.keep)) st.label = '';
    if (narrow && st.w > 6) st.w = 6;                    // телефон: пучок узкий — линии не толще 6
    const big = st.w > 6, mk = 'm' + st.col.replace(/[^0-9a-z]/gi, '') + (big ? 'L' : '');
    marks.set(mk, { col: st.col, big });
    // деньги в «Всё вместе» и в проект: на телефоне — пучком слева, иначе от карточки бизнеса — кривой; всё прочее — ломаной
    const kind = isMoneyHub(b) ? (narrow ? 'bus' : na && !na.of && na.type === 'biz' ? 'curve' : 'ortho') : 'ortho';
    items.push({ i, a, b, ra, rb, st, mk, kind, key: a + '>' + b, gap: big ? 11 : 6, back: big ? 14 : 10, shA: shapeOf(a), shB: shapeOf(b) });   // gap — наконечник стрелки целиком перед краем блока
  });
  wireRoute(items, R.all());
  const isSel = i => !!(edit && selected && selected.kind === 'link' && selected.i === i);
  for (const it of items) { linkMids[it.i] = it.g.mid; if (it.st.label) it.lab = wireLabel(it.st, it.g); }
  const sig = (edit ? 'e' : 'v') + items.map(it => [it.i, it.mk, it.st.w, it.st.dash || '', it.st.flow ? 1 : 0, it.st.cls || '', it.lab ? it.lab.html : ''].join('|')).join('\n');
  if (sig === wireSig && wireEls.length === items.length) {
    // перетаскивание: те же линии — меняем только изменившиеся «d» и места подписей; бегущий пунктир не начинается заново
    items.forEach((it, k) => {
      const w = wireEls[k];
      if (w.d !== it.g.d) { w.d = it.g.d; for (const p of w.paths) p.setAttribute('d', it.g.d); }
      if (w.lab && w.tr !== it.lab.tr) { w.tr = it.lab.tr; w.lab.setAttribute('transform', it.lab.tr); }
      if (w.hl) w.hl.classList.toggle('selw', isSel(it.i));
    });
  } else {
    const parts = items.map(({ i, g: { d }, st, mk, lab }) => `<g data-w="${i}">
      ${edit ? `<path class="hit" d="${d}" stroke="transparent" stroke-width="22" fill="none" data-link="${i}"/><path class="hl ${isSel(i) ? 'selw' : ''}" d="${d}" stroke="#7c9cf7" stroke-width="${st.w + 8}" stroke-opacity=".35" fill="none"/>` : ''}
      <path class="wire-base" d="${d}" stroke="${st.col}" stroke-opacity="${st.flow ? .35 : .9}" stroke-width="${st.w}" ${st.dash ? `stroke-dasharray="${st.dash}"` : ''} marker-end="url(#${mk})"/>
      ${st.flow ? `<path class="wire-flow" d="${d}" stroke="${st.col}" stroke-width="${Math.max(2.5, st.w * .55)}"/>` : ''}
      ${lab ? `<g class="wire-label ${st.cls || ''}${st.side ? ' side' : ''}" transform="${lab.tr}">${lab.html}</g>` : ''}
    </g>`);
    const defs = [...marks].map(([id, m]) => `<marker id="${id}" viewBox="0 0 10 10" refX="${m.big ? 6 : 7}" refY="5" markerUnits="userSpaceOnUse" markerWidth="${m.big ? 22 : 13}" markerHeight="${m.big ? 22 : 13}" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${m.col}"/></marker>`).join('');
    wireLayer.innerHTML = `<defs>${defs}</defs>${parts.join('')}`;
    wireSig = sig;
    wireEls = [...wireLayer.children].filter(g => g.tagName === 'g').map((g, k) => ({ paths: [...g.querySelectorAll(':scope > path')], hl: g.querySelector(':scope > .hl'), lab: g.querySelector(':scope > .wire-label'), d: items[k].g.d, tr: items[k].lab ? items[k].lab.tr : '' }));
  }
  // Кружки связей в правке: те же связи — только сдвинуть изменившиеся; пересобрали — фокус возвращается на кружок той же связи
  if (!edit) { if (lksEl.firstChild) lksEl.innerHTML = ''; lksSig = ''; }
  else {
    const ls = items.map(it => `${it.i}|${labelOf(byId(it.a))}|${labelOf(byId(it.b))}`).join('\n');
    if (ls === lksSig && lksEl.childElementCount === items.length) {
      items.forEach((it, k) => {
        const el = lksEl.children[k], x = it.g.mid.x + 'px', y = it.g.mid.y + 'px', pr = String(isSel(it.i));
        if (el.style.left !== x) el.style.left = x;
        if (el.style.top !== y) el.style.top = y;
        if (el.getAttribute('aria-pressed') !== pr) el.setAttribute('aria-pressed', pr);
      });
    } else {
      const fa = document.activeElement, fk = fa && fa.classList && fa.classList.contains('lk') && lksEl.contains(fa) ? fa.dataset.link : null;
      lksEl.innerHTML = items.map(({ i, a, b, g: { mid } }) => `<button type="button" class="lk" data-link="${i}" style="left:${mid.x}px;top:${mid.y}px" aria-pressed="${isSel(i)}" aria-label="Связь: ${esc(labelOf(byId(a)))} → ${esc(labelOf(byId(b)))}"></button>`).join('');
      lksSig = ls;
      const back = fk != null && lksEl.querySelector(`.lk[data-link="${fk}"]`); if (back) back.focus({ preventScroll: true });
    }
  }
}
// «Узкое место» воронки — в блоке-шаге, куда ведёт худшая связь шаг → шаг (18.12.2026)
function isDropStep(n, memo) {
  if (!n || n.kind !== 'step' || !n.of) return false;
  let w = memo ? memo.get(n.of) : undefined;
  if (w === undefined) { w = worstLink(n.of); if (memo) memo.set(n.of, w); }
  return !!w && w.endsWith('>' + n.id);
}
// Связи поменялись (добавили, удалили, вернули) — перерисовать только шаги, где «узкое место» появилось или ушло
function syncDrops() {
  const memo = new Map();
  for (const el of nodesEl.querySelectorAll('.node.blk.k-step:not(.b-out)')) {
    const n = byId(el.dataset.id); if (n && !!el.querySelector('small.drop') !== isDropStep(n, memo)) renderNode(n.id);
  }
}
// Наведение на линию или кружок, фокус на кружке — кружок виден, линия подсвечена (18.12.2026)
function wireHover(i, on) {
  const lk = lksEl.querySelector(`.lk[data-link="${i}"]`), hl = wireLayer.querySelector(`g[data-w="${i}"] > .hl`);
  if (lk) lk.classList.toggle('near', on);
  if (hl) hl.classList.toggle('hov', on);
}
const wireHoverOf = e => { const t = e.target.closest && e.target.closest('.hit, .lk'); return t ? t.dataset.link : null; };
for (const [el, on, off] of [[$('#wires'), 'pointerover', 'pointerout'], [lksEl, 'pointerover', 'pointerout'], [lksEl, 'focusin', 'focusout']]) {
  el.addEventListener(on, e => { const i = wireHoverOf(e); if (i != null) wireHover(i, true); });
  el.addEventListener(off, e => { const i = wireHoverOf(e); if (i != null) wireHover(i, false); });
}

/* ═══════════════════ Масштаб и перемещение ═══════════════════ */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function apply() {
  if (![view.x, view.y, view.k].every(Number.isFinite)) Object.assign(view, { x: 0, y: 0, k: 1 });
  world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`; world.style.setProperty('--k', view.k);
  board.style.setProperty('--gs', 22 * view.k + 'px'); board.style.setProperty('--gx', view.x + 'px'); board.style.setProperty('--gy', view.y + 'px');
  $('#zVal').textContent = Math.round(view.k * 100) + '%';
  placeFmt();
  navSoon();                                               // 18.12.2026: карта доски и плашка «К схемам»
  saveViewSoon();                                         // 18.12.2026 (CRM): вид — в браузере
}
let anim = 0;
function zoomAt(px, py, f) {
  cancelAnimationFrame(anim);
  const k = clamp(view.k * f, .3, 2.2), r = k / view.k;
  view.x = px - (px - view.x) * r; view.y = py - (py - view.y) * r; view.k = k; apply();
}
function bounds(upOnly) {                                // upOnly: карточки и блоки над своей карточкой (схема «Всё вместе»)
  const rs = BOARD.nodes.filter(n => { if (!upOnly || !isBlk(n)) return true; const a = rectOf(n.of), r = rectOf(n.id); return !!(a && r && r.y < a.y); }).map(n => rectOf(n.id)).filter(Boolean);
  if (!rs.length) return { x1: 0, y1: 0, w: 600, h: 300 };
  const x1 = Math.min(...rs.map(r => r.x)) - 40, y1 = Math.min(...rs.map(r => r.y)) - 60, x2 = Math.max(...rs.map(r => r.x + r.w)) + 40, y2 = Math.max(...rs.map(r => r.y + r.h)) + 40;
  return { x1, y1, w: x2 - x1, h: y2 - y1 };
}
function fitTarget() {
  // 18.12: на компьютере вписываем карточки, а не открытые схемы — иначе после перезагрузки масштаб падает до 62%
  const b = isNarrow() ? bounds() : bounds(true), bw = board.clientWidth, bh = board.clientHeight;
  if (isNarrow()) { const k = clamp((bw - 24) / b.w, .55, 1.05); return { k, x: (bw - b.w * k) / 2 - b.x1 * k, y: 12 - b.y1 * k }; }
  const k = clamp(Math.min((bw - 40) / b.w, (bh - 110) / b.h), .2, 1.15), kMin = Math.min(.62, (bw - 40) / b.w);
  if (k < kMin) return { k: kMin, x: (bw - b.w * kMin) / 2 - b.x1 * kMin, y: 24 - b.y1 * kMin };   // высокие схемы: не мельчить, показать сверху
  if ([...openSubs].some(id => { const a = anchorOf(id); return a && !a.up && subEl(id); })) return { k, x: (bw - b.w * k) / 2 - b.x1 * k, y: 24 - b.y1 * k };   // схемы вниз открыты — карточки к верху, чтобы схемам было место
  return { k, x: (bw - b.w * k) / 2 - b.x1 * k, y: (bh - b.h * k) / 2 - b.y1 * k - 10 };
}
function animateTo(t, ms = 320) {
  cancelAnimationFrame(anim);
  if (reduce || ms === 0) { Object.assign(view, t); apply(); return; }
  const s = { ...view }, t0 = performance.now();
  const step = now => {
    const p = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    view.x = s.x + (t.x - s.x) * e; view.y = s.y + (t.y - s.y) * e; view.k = s.k + (t.k - s.k) * e; apply();
    if (p < 1) anim = requestAnimationFrame(step);
  };
  anim = requestAnimationFrame(step);
}
const fit = ms => animateTo(fitTarget(), ms);

board.addEventListener('wheel', e => {
  if (e.target.closest('#fmt')) return;
  e.preventDefault(); cancelAnimationFrame(anim);
  const r = board.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  const mouseWheel = e.deltaMode === 1 || (Math.abs(e.deltaX) < 1 && Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY));
  if (e.ctrlKey || mouseWheel) zoomAt(px, py, Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0018)));
  else { view.x -= e.deltaX; view.y -= e.deltaY; apply(); }
}, { passive: false });

// Указатели. Захват доски — только после сдвига больше порога, иначе клики по связям и карточкам теряются
const ptrs = new Map(); let pan = null, pinch = null, drag = null, rafW = 0, lastDrag = 0;
const redrawSoon = () => { cancelAnimationFrame(rafW); rafW = requestAnimationFrame(() => { placeBlocks(); drawWires(); drawSections(); placeFmt(); }); };
board.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (e.target.closest('.hit, .lk, #fmt, button.st-title')) return;   // связь, панель оформления, заголовок рамки — свои нажатия
  if (editingText && e.target.closest('.txt')) return;           // выделение текста при правке подписи
  if (e.target.closest('.blk input, .blk textarea, .blk select')) return;   // поля формы задачи в схеме
  if (e.pointerType === 'mouse') ptrs.clear();
  cancelAnimationFrame(anim);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2) {                                          // щипок: отменить перетаскивание, вернуть карточку
    if (drag) {
      if (drag.moved) { if (drag.blk) { drag.n.dx = drag.ox; drag.n.dy = drag.oy; } else { setP(drag.n, drag.ox, drag.oy); drag.el.style.left = drag.ox + 'px'; drag.el.style.top = drag.oy + 'px'; } }
      drag.el.classList.remove('dragging'); drag = null; redrawSoon();
    }
    board.classList.remove('panning');
    const [p, q] = [...ptrs.values()]; pinch = { d: Math.hypot(p.x - q.x, p.y - q.y) || 1, k: view.k }; pan = null; lastDrag = performance.now(); return;
  }
  if (ptrs.size > 2) return;
  const ne = e.target.closest('.node'), nn = ne && byId(ne.dataset.id);
  // блок схемы на телефоне стоит в столбике — его не тащим, двигается доска
  if (ne && nn && !ne.classList.contains('b-out') && (e.pointerType !== 'touch' || edit) && !(isBlk(nn) && isNarrow())) {
    moveSnap(nn);                                         // 18.12.2026: отмена перемещения — где элемент стоял
    const p0 = isBlk(nn) ? { x: nn.dx, y: nn.dy } : P(nn);
    // захват указателя — только когда начали тянуть: иначе нажатие на кнопку внутри блока досталось бы самому блоку
    drag = { el: ne, n: nn, blk: isBlk(nn), sx: e.clientX, sy: e.clientY, ox: p0.x, oy: p0.y, moved: false, id: e.pointerId };
  } else {
    pan = { sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y, id: e.pointerId, from: ne, moved: false };
  }
});
board.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && ptrs.size === 2) {
    const [p, q] = [...ptrs.values()], r = board.getBoundingClientRect();
    const d = Math.hypot(p.x - q.x, p.y - q.y), mx = (p.x + q.x) / 2 - r.left, my = (p.y + q.y) / 2 - r.top;
    zoomAt(mx, my, (pinch.k * d / pinch.d) / view.k); return;
  }
  if (drag && drag.id === e.pointerId) {
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) {
      if (drag.blk) {                                     // первое движение блока: вся схема запоминает свои места
        const a = anchorOf(drag.n.of); if (!a) { drag = null; return; }
        materialize(drag.n.of, a); drag.ox = drag.n.dx; drag.oy = drag.n.dy; drag.ax = a.x; drag.ay = a.y;
      }
      try { drag.el.setPointerCapture(e.pointerId); } catch {}
    }
    drag.moved = true; drag.el.classList.add('dragging');
    const [nx, ny] = snapDrag(Math.round(drag.ox + dx / view.k), Math.round(drag.oy + dy / view.k), e);   // 18.12.2026: направляющие, Alt — без них
    if (drag.blk) { drag.n.dx = nx; drag.n.dy = ny; drag.el.style.left = drag.ax + nx + 'px'; drag.el.style.top = drag.ay + ny + 'px'; }
    else { setP(drag.n, nx, ny); drag.el.style.left = nx + 'px'; drag.el.style.top = ny + 'px'; }
    redrawSoon(); autoPan(e);                             // 18.12.2026: у края экрана доска едет следом
  } else if (pan && pan.id === e.pointerId) {
    if (!pan.moved && Math.hypot(e.clientX - pan.sx, e.clientY - pan.sy) < 6) return;
    if (!pan.moved) { pan.moved = true; try { board.setPointerCapture(e.pointerId); } catch {} board.classList.add('panning'); }
    view.x = pan.ox + e.clientX - pan.sx; view.y = pan.oy + e.clientY - pan.sy; apply();
  }
});
function endPtr(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) { if (pinch) lastDrag = performance.now(); pinch = null; }   // после щипка щелчок не раскрывает и не сворачивает схему
  if (drag && drag.id === e.pointerId) {
    drag.el.classList.remove('dragging');
    if (drag.moved) {
      lastDrag = performance.now(); persist(); say(`${labelOf(drag.n)}: перемещено`);
      if (edit && !linkMode) select({ kind: 'node', id: drag.n.id });
      if (isNarrow() && !drag.blk) relayout();               // 18.12.2026: телефон — блоки открытой схемы встают под карточку
      movePush(drag.n);                                     // 18.12.2026: Ctrl/Cmd+Z вернёт на прежнее место
    }
    drag = null; along = null;
  }
  if (pan && pan.id === e.pointerId) {
    if (pan.moved) lastDrag = performance.now();
    else if (!pan.from && e.type === 'pointerup' && board.contains(e.target) && edit && !linkMode && selected) select(null);   // нажатие по пустому месту снимает выбор
    pan = null; board.classList.remove('panning');
  }
}
board.addEventListener('pointerup', endPtr); board.addEventListener('pointercancel', endPtr);
addEventListener('pointerup', endPtr); addEventListener('pointercancel', endPtr);   // отпустили за пределами доски
board.addEventListener('lostpointercapture', e => { if (pan && pan.id === e.pointerId && pan.moved) { pan = null; ptrs.delete(e.pointerId); board.classList.remove('panning'); } });
// 18.12.2026 (логика п. 5): телефон — карточку с открытой схемой тянут, блоки схемы едут вместе с ней.
// Отдельные слушатели после основных: места блоков (_x/_y из columnLayout) сдвигаем на столько же, сколько карточку
let along = null;                                         // { n, ox, oy, b0: [[блок, _x, _y]] }
board.addEventListener('pointermove', e => {
  const d = drag; if (!d || d.blk || !d.moved || d.id !== e.pointerId || !isNarrow() || !openSubs.has(d.n.id)) return;
  if (!along || along.n !== d.n) along = { n: d.n, ox: d.ox, oy: d.oy, b0: blocksOf(d.n.id).filter(b => b._x != null).map(b => [b, b._x, b._y]) };
  const p = P(d.n), dx = p.x - along.ox, dy = p.y - along.oy;
  for (const [b, x, y] of along.b0) { b._x = x + dx; b._y = y + dy; }
});
board.addEventListener('pointerdown', () => {             // щипок отменил перетаскивание — блоки на прежние места
  if (along && !drag) { for (const [b, x, y] of along.b0) { b._x = x; b._y = y; } along = null; }
});

/* 18.12.2026: перетаскивание как в FigJam — направляющие с примагничиванием, автопрокрутка у края, рамка за заголовок */
const SNAP = 6;                                           // порог примагничивания, экранные пиксели
const guideEl = document.createElement('div'); guideEl.className = 'guides'; guideEl.setAttribute('aria-hidden', 'true'); world.appendChild(guideEl);
// Соседи (в мире) — один раз за перетаскивание: пока тянем, они стоят. Блоки своей схемы у карточки не берём — едут вместе с ней
function snapRects(d) {
  if (!d.snapRs) d.snapRs = [...nodesEl.querySelectorAll('.node:not(.b-out)')].filter(el => el !== d.el && el.dataset.of !== d.n.id)
    .map(el => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }));
  return d.snapRs;
}
// Край или середина совпали с краем или серединой видимого соседа (до 6 px на экране) — примагнитить и показать линию
function snapDrag(nx, ny, e) {
  const d = drag; if (!d) return [nx, ny];
  if (e.altKey) { guideEl.textContent = ''; return [nx, ny]; }   // Alt (Option) — без примагничивания
  const k = view.k, thr = SNAP / k, ox = d.blk ? d.ax : 0, oy = d.blk ? d.ay : 0, w = d.el.offsetWidth, h = d.el.offsetHeight;
  const vx = -view.x / k, vy = -view.y / k, vw = board.clientWidth / k, vh = board.clientHeight / k;
  const rs = snapRects(d).filter(r => r.x < vx + vw && r.x + r.w > vx && r.y < vy + vh && r.y + r.h > vy);
  const lines = (p, s) => [p, p + s / 2, p + s];
  const near = (p, s, lo, len) => {                       // сдвиг до ближайшей линии соседа; 0 — рядом ничего
    let best = 0, bd = Infinity;
    for (const r of rs) for (const t of lines(r[lo], r[len])) for (const q of lines(p, s)) { const dd = t - q; if (Math.abs(dd) <= thr && Math.abs(dd) < bd) { bd = Math.abs(dd); best = dd; } }
    return best;
  };
  const sx = Math.round(nx + near(ox + nx, w, 'x', 'w')), sy = Math.round(ny + near(oy + ny, h, 'y', 'h'));
  const X = ox + sx, Y = oy + sy, vl = new Map(), hl = new Map();   // линии: все совпадения после примагничивания
  const add = (m, at, a, b) => { const key = Math.round(at), g = m.get(key) || [Infinity, -Infinity]; m.set(key, [Math.min(g[0], a), Math.max(g[1], b)]); };
  for (const r of rs) {
    for (const t of lines(r.x, r.w)) if (lines(X, w).some(q => Math.abs(t - q) < .75)) add(vl, t, Math.min(r.y, Y), Math.max(r.y + r.h, Y + h));
    for (const t of lines(r.y, r.h)) if (lines(Y, h).some(q => Math.abs(t - q) < .75)) add(hl, t, Math.min(r.x, X), Math.max(r.x + r.w, X + w));
  }
  const pad = 10 / k;
  guideEl.innerHTML = [...vl].map(([x, [a, b]]) => `<i class="v" style="left:${x}px;top:${a - pad}px;height:${b - a + 2 * pad}px"></i>`).join('')
    + [...hl].map(([y, [a, b]]) => `<i class="h" style="top:${y}px;left:${a - pad}px;width:${b - a + 2 * pad}px"></i>`).join('');
  return [sx, sy];
}
// Автопрокрутка: тянут у края доски (или за краем) — доска плавно едет, элемент остаётся под пальцем
let apRaf = 0, apPt = null;
function autoPan(e) {
  const g = gdrag && gdrag.moved ? gdrag : drag;
  if (g && !g.ap0) g.ap0 = { x: e.clientX, y: e.clientY };   // откуда начали: край включается, только если тянут к нему
  apPt = { id: e.pointerId, type: e.pointerType, x: e.clientX, y: e.clientY, alt: e.altKey };
  if (!apRaf) apRaf = requestAnimationFrame(autoPanStep);
}
function autoPanStep() {
  apRaf = 0;
  const g = gdrag && gdrag.moved ? gdrag : drag && drag.moved ? drag : null;
  if (!g || !apPt || g.id !== apPt.id) return;
  const r = board.getBoundingClientRect(), Z = 44, V = 14, o = g.ap0 || apPt, p = apPt;
  const sp = d => d < Z ? V * (1 - Math.max(0, d) / Z) : 0;   // глубже к краю — быстрее, до 14 px за кадр
  const vx = Math.round((p.x < o.x - 4 ? sp(p.x - r.left) : 0) - (p.x > o.x + 4 ? sp(r.right - p.x) : 0));
  const vy = Math.round((p.y < o.y - 4 ? sp(p.y - r.top) : 0) - (p.y > o.y + 4 ? sp(r.bottom - p.y) : 0));
  if (!vx && !vy) return;
  view.x += vx; view.y += vy; apply();
  g.sx += vx; g.sy += vy;                                 // та же точка экрана — теперь другое место доски
  apRaf = requestAnimationFrame(autoPanStep);
  // тот же путь, что и настоящее движение: сдвиг, направляющие, связи
  board.dispatchEvent(new PointerEvent('pointermove', { pointerId: apPt.id, pointerType: apPt.type, clientX: apPt.x, clientY: apPt.y, altKey: apPt.alt, bubbles: true }));
}
function dragUiEnd() { cancelAnimationFrame(apRaf); apRaf = 0; apPt = null; if (guideEl.firstChild) guideEl.textContent = ''; }
// отпустили, щипок или отмена — линии гаснут, прокрутка стоит (слушатели после основных: drag к этому времени уже снят)
const dragUiSync = () => { if (!(drag && drag.moved) && !(gdrag && gdrag.moved)) dragUiEnd(); };
board.addEventListener('pointerdown', dragUiSync); addEventListener('pointerup', dragUiSync); addEventListener('pointercancel', dragUiSync);
// Рамка за заголовок (в правке): едут все её карточки, их схемы привязаны к карточкам и едут сами. Нажатие без сдвига — выбор рамки
let gdrag = null;
const groupCards = gid => BOARD.nodes.filter(n => n.group === gid && !isBlk(n));
const groupFrom = cards => ({ n: cards[0], list: cards.map(n => [n, CARD_KEYS.map(c => [c, n[c]])]) });   // для Ctrl/Cmd+Z (moveSnap — по одной карточке)
secEl.addEventListener('pointerdown', e => {
  const t = e.target.closest('button.st-title[data-group]');
  if (!t || !edit || linkMode || gdrag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const cards = groupCards(t.dataset.group); if (!cards.length) return;
  cancelAnimationFrame(anim);
  gdrag = { gid: t.dataset.group, id: e.pointerId, sx: e.clientX, sy: e.clientY, items: cards.map(n => ({ n, o: P(n) })), moved: false };
  moveFrom = groupFrom(cards);
});
board.addEventListener('pointermove', e => {
  const g = gdrag; if (!g || g.id !== e.pointerId) return;
  const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
  if (!g.moved) { if (Math.hypot(dx, dy) < 5) return; g.moved = true; try { board.setPointerCapture(e.pointerId); } catch {} board.classList.add('panning'); }
  for (const { n, o } of g.items) { setP(n, Math.round(o.x + dx / view.k), Math.round(o.y + dy / view.k)); const el = nodeEl(n.id); if (el) { el.style.left = P(n).x + 'px'; el.style.top = P(n).y + 'px'; } }
  if (isNarrow()) relayout(); else redrawSoon();          // телефон: схемы стоят столбиком по местам из columnLayout — пересчитать
  autoPan(e);
});
function groupUp(e) {
  const g = gdrag; if (!g || g.id !== e.pointerId) return;
  gdrag = null; dragUiEnd(); board.classList.remove('panning');
  if (!g.moved) return;                                   // просто нажатие — рамку выберет click
  lastDrag = performance.now(); persist(); if (isNarrow()) relayout();
  movePush(g.items[0].n);
  select({ kind: 'group', id: g.gid }); refocusSel(selected);
  say(`Рамка «${(BOARD.groups[g.gid] || {}).title || ''}»: перемещена`);
}
board.addEventListener('pointerup', groupUp); board.addEventListener('pointercancel', groupUp);
addEventListener('pointerup', groupUp); addEventListener('pointercancel', groupUp);
board.addEventListener('pointerdown', e => { if (gdrag && e.pointerId !== gdrag.id) groupUp({ pointerId: gdrag.id }); });   // второй палец — рамку отпускаем
secEl.addEventListener('keydown', e => {                  // стрелки на заголовке рамки — сдвинуть рамку (Shift — дальше)
  const t = e.target.closest && e.target.closest('button.st-title[data-group]'), k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!t || !k || !edit || e.altKey || e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  const gid = t.dataset.group, s = e.shiftKey ? 60 : 20, cards = groupCards(gid); if (!cards.length) return;
  moveFrom = groupFrom(cards);
  for (const n of cards) { const p = P(n); setP(n, p.x + k[0] * s, p.y + k[1] * s); }
  movePush(cards[0], true); persist(); relayout();
  const b = secEl.querySelector(`[data-group="${CSS.escape(gid)}"]`); b && b.focus({ preventScroll: true });
  say(`Рамка «${(BOARD.groups[gid] || {}).title || ''}»: перемещена`);
});

board.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;   // не мешать масштабу браузера и вводу текста
  if (e.target.closest('#fmt')) return;
  const k = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  const ne = e.target.closest && e.target.closest('.node');
  if (k && edit && ne) {
    e.preventDefault();
    const n = byId(ne.dataset.id); if (!n) return;
    moveSnap(n);                                           // 18.12.2026: сдвиг стрелками Ctrl/Cmd+Z тоже вернёт
    if (isBlk(n)) {                                        // блок схемы: сдвиг от карточки (на телефоне — столбик, не двигаем)
      const a = anchorOf(n.of); if (!a || isNarrow()) { if (isNarrow()) say('На телефоне блоки схемы стоят столбиком — их не двигают'); return; }   // 18.12.2026 (a11y п. 11)
      materialize(n.of, a); n.dx -= k[0] * 20; n.dy -= k[1] * 20; placeBlocks();
    } else { const p = P(n); setP(n, p.x - k[0] * 20, p.y - k[1] * 20); ne.style.left = P(n).x + 'px'; ne.style.top = P(n).y + 'px'; if (isNarrow()) relayout(); }   // 18.12.2026: телефон — блоки схемы встают под карточку
    movePush(n, true);
    redrawSoon(); persist(); say(`${labelOf(n)}: перемещено`); revealEl(ne); return;   // 18.12.2026 (a11y п. 4б): доска едет за блоком
  }
  if (k && e.target === board) { e.preventDefault(); const s = e.shiftKey ? 120 : 40; view.x += k[0] * s; view.y += k[1] * s; apply(); }
  const c = { x: board.clientWidth / 2, y: board.clientHeight / 2 };
  if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(c.x, c.y, 1.2); }
  if (e.key === '-') { e.preventDefault(); zoomAt(c.x, c.y, 1 / 1.2); }
  if (e.key === '0') { e.preventDefault(); fit(); }
});
// Tab до карточки за краем: подвинуть доску к ней (не прокруткой — она ломает координаты)
board.addEventListener('focusin', e => {
  board.scrollLeft = 0; board.scrollTop = 0;
  const el = e.target.closest && e.target.closest('.node button, .node select, .node textarea, .node input, .node');
  if (!el || !el.matches(':focus-visible') || dlg.open) return;
  const br = board.getBoundingClientRect(), r = el.getBoundingClientRect(), bw = board.clientWidth, bh = board.clientHeight;
  const sx = r.left - br.left, sy = r.top - br.top, sw = r.width, sh = r.height, over = boardInsets(r);
  if (sx >= 8 && sy >= over.top && sx + sw <= bw - 8 && sy + sh <= bh - over.bot) return;
  // 18.12.2026 (a11y п. 4а): в середину свободной полосы между плашками (по всей ширине — элемент едет и вбок); высокий — к её верху
  const ins = boardInsets(), fy = ins.top + Math.max(0, (bh - ins.bot - ins.top - sh) / 2), fx = 8 + Math.max(0, (bw - 16 - sw) / 2);
  animateTo({ k: view.k, x: view.x + (fx - sx), y: view.y + (fy - sy) }, 260);
});
// 18.12.2026 (a11y п. 4а): сколько доски закрыто сверху и снизу плашками — подсказка, нижняя панель, масштаб, тост,
// на телефоне закреплённая панель оформления; сверху — строка режима «Связать» и плашка «Прототип».
// Дан прямоугольник элемента (экранный) — считаем только плашки над ним или под ним
function boardInsets(at) {
  const br = board.getBoundingClientRect(); let top = 8, bot = 8;
  for (const el of [$('#hint'), $('#tools'), $('.zoom'), $('#toast'), fmtEl.classList.contains('dock') ? fmtEl : null, $('#modeLine'), $('.proto')]) {
    if (!el || el.hidden) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || r.bottom <= br.top || r.top >= br.bottom) continue;   // спрятана CSS или вне доски
    if (at && (r.right <= at.left || r.left >= at.right)) continue;
    if (r.top + r.height / 2 > br.top + br.height / 2) bot = Math.max(bot, br.bottom - r.top + 8); else top = Math.max(top, r.bottom - br.top + 8);
  }
  return { top, bot };
}
$('#zIn').onclick = () => zoomAt(board.clientWidth / 2, board.clientHeight / 2, 1.2);
$('#zOut').onclick = () => zoomAt(board.clientWidth / 2, board.clientHeight / 2, 1 / 1.2);
$('#zFit').onclick = () => fit();
// Перевписывать только при заметной смене размера (клавиатура телефона не должна сбивать схему)
let wasNarrow = null, lastW = 0, lastH = 0, rafR = 0;
addEventListener('resize', () => { cancelAnimationFrame(rafR); rafR = requestAnimationFrame(() => {
  const flip = wasNarrow !== isNarrow(), w = board.clientWidth, h = board.clientHeight;
  if (flip) { wasNarrow = isNarrow(); if (editingText) endText(true); render(); }
  // 18.12: при открытых схемах вид не сбрасываем — человек работает внутри схемы; смена только высоты (панель браузера, клавиатура) вид не трогает
  if (flip || (!openSubs.size && Math.abs(w - lastW) > 40)) fit(0);
  lastW = w; lastH = h;
  if (dlg.open) placeDlg(null);
  placeFmt();
}); });

/* ═══════════════════ Карта доски, «Домой» и «К схемам» ═══════════════════ */
// Владелец 18.12.2026: «Область сделай бесконечной, куда ходить. Добавь указатель: когда я далеко ушёл и потерялся —
// нажал и вернулся на главное. Или экранчик маленький, как в играх, где видно, куда двигаешься».
// Доска и так без краёв: вид двигается куда угодно, точки фона повторяются бесконечно (--gx/--gy в apply).
// Карта — только на компьютере (на телефоне столбик). Обновляется после apply() и перерисовки — раз за кадр.
var NAV = null;                                           // var: apply() может прийти раньше этой строки — тогда просто ничего не рисуем
const mmEl = $('#mmap'), mmCv = $('#mmCanvas'), farEl = $('#far'), MM_W = 210, MM_H = 128;
NAV = { raf: 0, t: null, drag: null, open: true, far: false, since: 0, tm: 0 };
try { const u = JSON.parse(localStorage.getItem(UI_KEY) || 'null'); if (u && u.map === false) NAV.open = false; } catch {}
function navSoon() { if (NAV && !NAV.raf) NAV.raf = requestAnimationFrame(navNow); }
function navNow() {
  NAV.raf = 0;
  const bw = board.clientWidth, bh = board.clientHeight, k = view.k;
  if (!bw || !bh) return;
  const vp = { x: -view.x / k, y: -view.y / k, w: bw / k, h: bh / k };      // видимая часть — в координатах доски
  const rs = [...nodesEl.querySelectorAll('.node:not(.b-out)')].map(el => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, el }));
  const gs = Object.entries(groupRects).filter(([gid, r]) => BOARD.groups[gid] && r).map(([gid, r]) => ({ ...r, c: BOARD.groups[gid].c }));
  farCheck(rs.concat(gs), vp, bw, bh);
  drawMini(rs, gs, vp);
}
// Плашка «К схемам»: на экране нет ни карточки, ни блока, ни рамки. Показываем, только если пусто дольше 0,45 с — при обычной прокрутке не мигает
function farCheck(all, vp, bw, bh) {
  const empty = all.length > 0 && !all.some(r => r.x < vp.x + vp.w && r.x + r.w > vp.x && r.y < vp.y + vp.h && r.y + r.h > vp.y);
  if (!empty) {
    NAV.since = 0; clearTimeout(NAV.tm);
    if (NAV.far) { NAV.far = false; if (document.activeElement === farEl) board.focus({ preventScroll: true }); farEl.classList.remove('on'); }
    return;
  }
  const now = performance.now(); if (!NAV.since) NAV.since = now;
  if (!NAV.far) {
    if (now - NAV.since < 450) { clearTimeout(NAV.tm); NAV.tm = setTimeout(navSoon, 470 - (now - NAV.since)); return; }
    NAV.far = true; farEl.classList.add('on'); say('Схем на экране нет. «К схемам» — вернуться к началу доски');
  }
  placeFar(all, bw, bh);
}
function placeFar(all, bw, bh) {                          // у края экрана — в сторону середины всего, что есть на доске
  const k = view.k, x1 = Math.min(...all.map(r => r.x)), y1 = Math.min(...all.map(r => r.y)), x2 = Math.max(...all.map(r => r.x + r.w)), y2 = Math.max(...all.map(r => r.y + r.h));
  const ox = bw / 2, oy = bh / 2, dx = (x1 + x2) / 2 * k + view.x - ox, dy = (y1 + y2) / 2 * k + view.y - oy;
  farEl.style.setProperty('--a', Math.round(Math.atan2(dy, dx) * 180 / Math.PI) + 'deg');
  const pw = farEl.offsetWidth, ph = farEl.offsetHeight;
  const top = $('#modeLine').hidden ? 16 : 60, bottom = isNarrow() ? (edit ? 190 : 70) : 84;   // снизу — подсказка, масштаб, панель правки
  const L = 16 + pw / 2, R = Math.max(L, bw - 16 - pw / 2), T = top + ph / 2, B = Math.max(T, bh - bottom - ph / 2);
  let t = Infinity;
  if (dx) t = Math.min(t, ((dx > 0 ? R : L) - ox) / dx);
  if (dy) t = Math.min(t, ((dy > 0 ? B : T) - oy) / dy);
  if (!Number.isFinite(t) || t < 0) t = 0;
  let px = clamp(ox + dx * t, L, R) - pw / 2, py = clamp(oy + dy * t, T, B) - ph / 2;
  if (!mmEl.hidden) {                                      // на карту доски не наезжаем: вбок или вверх — смотря куда показывает стрелка
    const mx = mmEl.offsetLeft - board.offsetLeft, my = mmEl.offsetTop - board.offsetTop, mw = mmEl.offsetWidth, mh = mmEl.offsetHeight;
    if (px < mx + mw + 8 && px + pw > mx - 8 && py < my + mh + 8 && py + ph > my - 8) { if (Math.abs(dx) > Math.abs(dy)) py = Math.max(top, my - 12 - ph); else px = Math.max(16, mx - 12 - pw); }
  }
  // 18.12.2026 (тест 52): и на панель оформления, нижнюю панель правки и тост — ставим рядом с ними, ближе к прежнему месту
  const br = board.getBoundingClientRect();
  for (const el of [fmtEl, $('#tools'), $('#toast')]) {
    if (!el || el.hidden || !el.offsetWidth) continue;
    const q = el.getBoundingClientRect(), o = { x: q.left - br.left, y: q.top - br.top, w: q.width, h: q.height };
    if (!(px < o.x + o.w + 8 && px + pw > o.x - 8 && py < o.y + o.h + 8 && py + ph > o.y - 8)) continue;
    const opts = [[px, o.y + o.h + 10], [px, o.y - ph - 10], [o.x + o.w + 12, py], [o.x - pw - 12, py]]
      .filter(([x, y]) => x >= 8 && y >= 8 && x + pw <= bw - 8 && y + ph <= bh - 8);
    if (opts.length) [px, py] = opts.sort((a, b) => Math.hypot(a[0] - px, a[1] - py) - Math.hypot(b[0] - px, b[1] - py))[0];
  }
  farEl.style.left = board.offsetLeft + Math.round(px) + 'px'; farEl.style.top = board.offsetTop + Math.round(py) + 'px';
}
// Карта: рамки — цветом области, карточки — своим цветом, блоки схем — бледнее, белая рамка — что сейчас на экране
function drawMini(rs, gs, vp) {
  const show = !isNarrow() && innerWidth > 760 && board.clientHeight >= 460;   // как в CSS: на узком экране карты нет
  mmEl.hidden = !show; if (!show || !NAV.open) return;
  const dpr = Math.min(2, devicePixelRatio || 1), cw = Math.round(MM_W * dpr);   // целые пиксели: при масштабе 125% холст не пересоздаётся каждый кадр
  if (mmCv.width !== cw) { mmCv.width = cw; mmCv.height = Math.round(MM_H * dpr); }
  let t = NAV.drag && NAV.drag.t;                         // пока тянут по карте — масштаб карты не меняется, иначе она «уезжает» из-под пальца
  if (!t) {
    const all = rs.concat(gs, [vp]), pad = 8;
    const x1 = Math.min(...all.map(r => r.x)), y1 = Math.min(...all.map(r => r.y)), x2 = Math.max(...all.map(r => r.x + r.w)), y2 = Math.max(...all.map(r => r.y + r.h));
    const s = Math.min((MM_W - 2 * pad) / Math.max(1, x2 - x1), (MM_H - 2 * pad) / Math.max(1, y2 - y1));
    t = { s, ox: (MM_W - (x2 - x1) * s) / 2 - x1 * s, oy: (MM_H - (y2 - y1) * s) / 2 - y1 * s };
  }
  NAV.t = t;
  const c = mmCv.getContext('2d'); if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, MM_W, MM_H);
  const box = r => [t.ox + r.x * t.s, t.oy + r.y * t.s, Math.max(1.5, r.w * t.s), Math.max(1.5, r.h * t.s)];
  for (const g of gs) {
    const [x, y, w, h] = box(g); c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, Math.min(4, w / 4, h / 4)) : c.rect(x, y, w, h);
    c.globalAlpha = .14; c.fillStyle = g.c; c.fill(); c.globalAlpha = .75; c.strokeStyle = g.c; c.lineWidth = 1; c.stroke();
  }
  for (const r of rs) {
    const blk = r.el.classList.contains('blk'); c.globalAlpha = blk ? .5 : .95;
    c.fillStyle = r.el.style.getPropertyValue('--c').trim() || '#7c9cf7'; c.fillRect(...box(r));
  }
  const [x, y, w, h] = box(vp);
  c.globalAlpha = 1; c.fillStyle = 'rgba(236,238,242,.08)'; c.fillRect(x, y, w, h);
  c.strokeStyle = '#eceef2'; c.lineWidth = 1.5; c.strokeRect(x + .75, y + .75, Math.max(0, w - 1.5), Math.max(0, h - 1.5));
}
// Нажать или тянуть по карте — доска едет туда. Взялись за белую рамку — тянется рамка, не прыгая
const mmPt = e => { const r = mmCv.getBoundingClientRect(), t = NAV.drag ? NAV.drag.t : NAV.t; return { x: (e.clientX - r.left - t.ox) / t.s, y: (e.clientY - r.top - t.oy) / t.s }; };
function mmGo(wx, wy, smooth) {                           // середина экрана — в эту точку доски, масштаб прежний
  const k = view.k, to = { k, x: board.clientWidth / 2 - wx * k, y: board.clientHeight / 2 - wy * k };
  if (smooth) animateTo(to, 220); else { cancelAnimationFrame(anim); Object.assign(view, to); apply(); }
}
mmCv.addEventListener('pointerdown', e => {
  if ((e.pointerType === 'mouse' && e.button !== 0) || !NAV.t) return;
  e.preventDefault();
  const w = mmPt(e), k = view.k, vx = -view.x / k, vy = -view.y / k, vw = board.clientWidth / k, vh = board.clientHeight / k;
  const inside = w.x >= vx && w.x <= vx + vw && w.y >= vy && w.y <= vy + vh;
  NAV.drag = { t: NAV.t, id: e.pointerId, dx: inside ? w.x - (vx + vw / 2) : 0, dy: inside ? w.y - (vy + vh / 2) : 0 };
  try { mmCv.setPointerCapture(e.pointerId); } catch {}
  if (!inside) mmGo(w.x, w.y, true);
});
mmCv.addEventListener('pointermove', e => {
  const d = NAV.drag; if (!d || d.id !== e.pointerId) return;
  const w = mmPt(e); mmGo(w.x - d.dx, w.y - d.dy, false);
});
const mmEnd = e => { if (NAV.drag && NAV.drag.id === e.pointerId) { NAV.drag = null; navSoon(); } };
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => mmCv.addEventListener(t, mmEnd));
mmCv.addEventListener('wheel', e => e.preventDefault(), { passive: false });   // колесо над картой не листает страницу
function mmApply() { mmEl.classList.toggle('off', !NAV.open); $('#mmToggle').setAttribute('aria-expanded', NAV.open); navSoon(); }
$('#mmToggle').onclick = () => {
  NAV.open = !NAV.open; mmApply();
  try { localStorage.setItem(UI_KEY, JSON.stringify({ ...uiKeep(), map: NAV.open })); } catch {}
  say(NAV.open ? 'Карта доски показана' : 'Карта доски свёрнута');
};
// «Домой» и «К схемам»: плавно к началу — как при открытии страницы
function goHome(fromFar) {
  if (fromFar) board.focus({ preventScroll: true });     // плашка сейчас исчезнет — фокус не теряем
  animateTo(fitTarget(), 450); say('Начало доски');
}
$('#zHome').onclick = () => goHome(false);
farEl.onclick = () => goHome(true);
addEventListener('resize', navSoon);
mmApply();
// 18.12.2026 (доступность, п. 5): пальцем при мелком масштабе (меньше 80%) схему не прочитать — при раскрытии приблизить до 100%.
// Мышь и перо — как раньше
let lastPtr = 'mouse';
addEventListener('pointerdown', e => { lastPtr = e.pointerType; }, true);
function touchZoomSub(id) {
  if (lastPtr !== 'touch' || view.k >= .8) return false;
  const r = rectOf(id), s = subRect(id); if (!r || !s) return false;
  const k = 1, bw = board.clientWidth, bh = board.clientHeight, top = 70, bottom = isNarrow() ? 16 : 90, room = bh - top - bottom;
  const y1 = Math.min(r.y, s.y), y2 = Math.max(r.y + r.h, s.y + s.h), a = anchorOf(id);
  // влезает — по центру; не влезает — карточка у края, со стороны которого схема продолжается
  const y = y2 - y1 <= room ? top + (room - (y2 - y1)) / 2 - y1 : a && a.up ? bh - bottom - y2 : top - y1;
  animateTo({ k, x: bw / 2 - (r.x + r.w / 2) * k, y }, 380);
  return true;
}

/* ═══════════════════ Нажатия на карточки ═══════════════════ */
nodesEl.addEventListener('click', e => {
  const el = e.target.closest('.node'); if (!el || el.classList.contains('b-out')) return;
  if (performance.now() - lastDrag < 350) return;          // это было перетаскивание, а не нажатие
  if (editingText) return;
  const id = el.dataset.id, n = byId(id); if (!n) return;
  if (linkMode) return linkClick(id, el);
  if (edit) { select({ kind: 'node', id }); if (e.detail === 0) focusFmt(); return; }
  if (n.proj) { if (e.detail < 2) setDirs(id); return; }   // 18.12.2026: проект (карточка или «Направления · N») — свернуть или показать направления
  if (n.type === 'blk') return blkClick(e, n);            // кнопки внутри блока схемы
  if (hasSub(n) && e.detail < 2) toggleSub(id);           // второй клик двойного нажатия не сворачивает обратно
});
nodesEl.addEventListener('dblclick', e => {
  const el = e.target.closest('.node'); if (!el || !edit || linkMode || editingText) return;
  const n = byId(el.dataset.id); if (!n) return;
  if (n.type === 'fig' || n.type === 'note' || n.type === 'blk') startText(n.id);
  else if (n.type === 'biz') openDlg(n.id, 'edit', el);
});
nodesEl.addEventListener('keydown', e => {
  if (editingText) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!e.isComposing) endText(true, true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endText(false, true); }
    return;
  }
  const el = e.target.closest('.node');
  // Enter/пробел на самом блоке-кнопке; внутри блока (кнопки, поле задачи) — их собственное поведение
  if (el && e.target === el && el.tagName === 'DIV' && el.getAttribute('role') === 'button' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); el.click(); }
  if (el && edit && e.key === 'F2') { const n = byId(el.dataset.id); if (n && (n.type === 'fig' || n.type === 'note' || n.type === 'blk')) { e.preventDefault(); startText(n.id); } }
});
nodesEl.addEventListener('focusout', e => { if (editingText && e.target.classList && e.target.classList.contains('txt')) endText(true); });

/* ═══════════════════ Правка схемы: выбор и оформление ═══════════════════ */
// 18.12.2026 (владелец: «нажимаю схему — почему-то другие выбираются»): раньше нажатие на первый блок схемы молча выбирало
// всю схему и обводило пунктиром все её блоки. Теперь нажатие выбирает только этот блок; всю схему — кнопкой «Вся схема» в панели
let fmtScope = null, scopeFor = null;                     // id схемы, если в панели нажато «Вся схема»; для какого блока
const wholeOf = n => n && n.type === 'blk' && n.of && fmtScope === n.of ? n.of : null;
function markSel() {
  // выбран режим «Вся схема» — пунктиром обведены все её блоки (оформление меняет всю схему)
  const sn = edit && selected && selected.kind === 'node' ? byId(selected.id) : null, of = wholeOf(sn);
  nodesEl.querySelectorAll('.node').forEach(el => {
    const on = !!(edit && selected && selected.kind === 'node' && selected.id === el.dataset.id);
    el.classList.toggle('sel', on);
    el.classList.toggle('in-sel', !!of && !on && el.dataset.of === of);
    if (edit) { el.setAttribute('aria-pressed', on); el.setAttribute('aria-describedby', 'editKeys'); } else { el.removeAttribute('aria-pressed'); el.removeAttribute('aria-describedby'); }   // 18.12.2026 (a11y п. 11): клавиши правки
  });
}
// Панель оформления — одна остановка Tab, внутри — стрелки (как у панели инструментов)
// 18.12.2026 (a11y п. 9): Enter на блоке — на первое поле панели («Показывает» у блока схемы)
function focusFmt() {                                    // 18.12.2026 (a11y п. 8): «Показывает» важнее переключателя «Этот блок / Вся схема»
  const vis = x => !x.closest('[hidden]'), b = [...fmtEl.querySelectorAll('select')].find(vis) || [...fmtEl.querySelectorAll('input, button[tabindex="0"]')].find(vis);
  b && b.focus({ preventScroll: true });
}
function refocusSel(prev) {
  const el = prev && (prev.kind === 'node' ? nodeEl(prev.id) : prev.kind === 'group' ? secEl.querySelector(`[data-group="${CSS.escape(prev.id)}"]`) : prev.kind === 'link' ? lksEl.querySelector(`[data-link="${prev.i}"]`) : null);
  (el || board).focus({ preventScroll: true });
}
function select(s) {
  if (s && s.kind === 'node' && !byId(s.id)) s = null;
  selected = s;
  markSel(); drawWires(); drawSections(); showFmt();
  if (s) say(`Выбрано: ${s.kind === 'node' ? labelOf(byId(s.id)) : s.kind === 'link' ? 'связь' : 'рамка «' + BOARD.groups[s.id].title + '»'}`);
}
// 18.12.2026 (критика п. 8): цвет — один кружок текущего цвета, по нажатию раскрываются все; выбрали — снова один
let swOpen = false, lkOpen = false, shOpen = false;       // раскрыты ли цвета, формы и список связей в панели
const swatches = (pal, cur, label) => {
  const c = String(cur).toLowerCase(), now = pal.find(([v]) => v === c);
  if (!swOpen) return `<div class="grp" role="group" aria-label="${label}"><button type="button" class="sw cur" data-f="colors" style="--s:${esc(cur)}" aria-label="${label}: ${now ? now[1] : 'свой'}. Выбрать другой" title="${label}"></button></div>`;
  return `<div class="grp" role="group" aria-label="${label}">${pal.map(([c, nm]) => `<button type="button" class="sw" data-f="color" data-v="${c}" style="--s:${c}" aria-label="${label}: ${nm}" title="${nm}" aria-pressed="${String(cur).toLowerCase() === c}"></button>`).join('')}</div>`;
};
const SEP = '<span class="sep" role="separator" aria-orientation="vertical"></span>';
let fmtKey = '';
function showFmt() {
  updateTools();
  if (!edit || !selected || editingText) { fmtEl.hidden = true; fmtKey = ''; return; }
  const key = JSON.stringify(selected), sl = key === fmtKey ? fmtEl.scrollLeft : 0;
  if (key !== fmtKey) { swOpen = false; lkOpen = false; shOpen = false; if (fmtScope && !(selected.kind === 'node' && selected.id === scopeFor)) { fmtScope = null; markSel(); } }   // 18.12.2026 (ревью): тот же блок после «Текст» — режим остаётся   // 18.12.2026: выбрали другое — цвета, формы и связи свёрнуты, меняется снова один блок
  fmtKey = key;
  let h = '';
  if (selected.kind === 'node') {
    const n = byId(selected.id); if (!n) { fmtEl.hidden = true; return; }
    const head = wholeOf(n);                                 // нажато «Вся схема» — оформление всей схемы
    // 18.12.2026: у блока схемы первым — что менять: «Этот блок» или «Вся схема»
    if (n.type === 'blk' && n.of) h += `<div class="grp scope" role="group" aria-label="Что менять"><button type="button" class="fb" data-f="scope" data-v="one" aria-pressed="${!head}">Этот блок</button><button type="button" class="fb" data-f="scope" data-v="all" aria-pressed="${!!head}" title="Цвет, заливка, форма и расстояние — сразу для всех блоков схемы «${esc(labelOf(byId(n.of)))}»">Вся схема</button></div>` + SEP;
    // На телефоне панель листается — главное ставим в начало: у всей схемы — расстояние, у блока — что показывает
    // 18.12.2026 (критика п. 3, 7): «Расстояние» — степпер; «Выровнять» вместо «Столбиком»
    if (head) h += `<div class="grp" role="group" aria-label="Расстояние между блоками"><span class="flab" aria-hidden="true">Расстояние</span><span class="stp"><button type="button" class="fb" data-f="gap" data-v="0" aria-label="Сблизить блоки" title="Сблизить блоки">−</button><button type="button" class="fb" data-f="gap" data-v="1" aria-label="Раздвинуть блоки" title="Раздвинуть блоки">＋</button></span></div><button type="button" class="fb" data-f="tidy" title="Выстроить блоки в столбик под карточкой">Выровнять</button>` + SEP;
    else if (n.type === 'blk' && n.kind !== 'head') {
      h += `<label class="fsel"><span class="flab">Показывает</span><select data-f="src">${srcOptions(n)}</select></label>`;
      // 18.12.2026 (a11y п. 7): поле «План» есть всегда, у не-цифры спрятано — смена «Показывает» панель не пересобирает
      h += `<label class="fsel" data-plan${n.kind === 'metric' ? '' : ' hidden'}><span class="flab">План</span><input data-f="plan" type="number" min="0" inputmode="numeric"${(MET[n.src] || {}).money ? ' class="sum-in"' : ''} value="${n.plan ?? ''}" placeholder="нет"></label>`;
      h += SEP;
    }
    if (n.type === 'note') h += swatches(NOTE_SW, n.c, 'Цвет заметки');
    else {
      const cur = n.type !== 'blk' ? n.c : head ? schemeColor(n.of) : n.c || (n.of ? schemeColor(n.of) : '#7c9cf7');
      h += swatches(SW, cur, head ? 'Цвет схемы' : n.type === 'blk' ? 'Цвет блока' : 'Цвет');
      const fl = n.fill || 'outline';
      h += SEP + `<div class="grp" role="group" aria-label="${head ? 'Заливка всех блоков' : 'Заливка'}">${[['outline', 'Только контур'], ['tint', 'Залить цветом']].map(([v, t]) => `<button type="button" class="fb" data-f="fill" data-v="${v}" aria-pressed="${fl === v}" aria-label="${t}" title="${t}">${ICON[v]}</button>`).join('')}</div>`;
      const shapes = SHAPES_FOR[n.type] || [], sh = n.shape || 'round';
      const shLab = head ? 'Форма всех блоков' : 'Форма';
      if (shapes.length > 4 && !shOpen) h += SEP + `<button type="button" class="fb" data-f="shapes" aria-label="${shLab}: ${SHAPE_NAME[sh] || sh}. Выбрать другую" title="${shLab}: ${SHAPE_NAME[sh] || sh}">${ICON[sh] || ICON.round}<span aria-hidden="true">▾</span></button>`;   // (a11y п. 16)
      else if (shapes.length > 1) h += SEP + `<div class="grp" role="group" aria-label="${shLab}">${shapes.map(v => `<button type="button" class="fb" data-f="shape" data-v="${v}" aria-pressed="${sh === v}" aria-label="${SHAPE_NAME[v]}" title="${SHAPE_NAME[v]}">${ICON[v]}</button>`).join('')}</div>`;
    }
    h += SEP;
    if (hasSub(n)) h += `<button type="button" class="fb" data-f="sub">${openSubs.has(n.id) ? 'Свернуть схему' : 'Открыть схему'}</button>`;
    if (n.proj) h += projFmt(n);                            // 18.12.2026: «Свернуть направления» и «＋ Направление»
    if (n.type === 'biz') h += `<button type="button" class="fb" data-f="data">Настроить…</button>`;
    if (n.type === 'fig' || n.type === 'note' || n.type === 'blk') h += `<button type="button" class="fb" data-f="text">Текст</button>`;
    h += linksGrp(n.id);                                    // 18.12.2026 (a11y п. 10): связи — кнопками здесь, а не кружками в Tab
    if (!head && n.type !== 'total' && !(n.type === 'blk' && n.kind === 'head')) h += `<button type="button" class="fb del" data-f="del" aria-label="${n.type === 'biz' ? delWord(n) : 'Удалить'}" title="${n.type === 'biz' ? delWord(n) : 'Удалить'}">${ICON.del}</button>`;
    // 18.12.2026 (критика п. 2): опасное — в конце, красным
    if (head) h += SEP + `<button type="button" class="fb del" data-f="clear" title="Убрать из схемы все блоки, кроме заголовка">Убрать все блоки</button><button type="button" class="fb del" data-f="reset" title="Вернуть схему, как была сначала">Исходный вид</button>`;
  } else if (selected.kind === 'link') {
    const l = BOARD.links[selected.i]; if (!l) { fmtEl.hidden = true; return; }
    const st = wireStyle(byId(l[0]), l[1], l[2]);
    h += swatches(SW, st.col, 'Цвет линии') + SEP
      + `<div class="grp" role="group" aria-label="Линия"><button type="button" class="fb" data-f="dash" data-v="0" aria-pressed="${!st.dash}">Сплошная</button><button type="button" class="fb" data-f="dash" data-v="1" aria-pressed="${!!st.dash}">Пунктир</button></div>`
      + SEP + `<button type="button" class="fb del" data-f="del" aria-label="Удалить связь" title="Удалить связь">${ICON.del}</button>`;
  } else if (selected.kind === 'group') {
    const g = BOARD.groups[selected.id]; if (!g) { fmtEl.hidden = true; return; }
    h += swatches(SW, g.c, 'Цвет рамки') + SEP + `<label><span class="sr">Название рамки</span><input data-f="gtitle" value="${esc(g.title)}" maxlength="30"></label>`;
  }
  fmtEl.innerHTML = h; fmtEl.hidden = false; fmtEl.setAttribute('aria-label', fmtName());   // 18.12.2026 (a11y п. 9): что выбрано
  const btns = [...fmtEl.querySelectorAll('button')];       // 18.12.2026: остановка Tab — первая кнопка (раньше — первая нажатая)
  btns.forEach((b, j) => { b.tabIndex = j ? -1 : 0; });
  placeFmt(); fmtEl.scrollLeft = sl;
}
function fmtName() {
  if (!selected) return 'Оформление';
  if (selected.kind === 'node') { const n = byId(selected.id), w = wholeOf(n); return w ? `Оформление всей схемы «${labelOf(byId(w))}»` : `Оформление: «${labelOf(n)}»`; }   // (a11y п. 9)
  if (selected.kind === 'link') { const l = BOARD.links[selected.i]; return l ? `Оформление связи «${labelOf(byId(l[0]))}» → «${labelOf(byId(l[1]))}»` : 'Оформление связи'; }
  return `Оформление рамки «${(BOARD.groups[selected.id] || {}).title || ''}»`;
}
// Связи выбранного элемента: «Связи · N», по нажатию — «→ Контакт» (выбрать связь) и корзина (удалить)
function linksGrp(id) {
  const ls = BOARD.links.map((l, i) => [l, i]).filter(([l]) => (l[0] === id || l[1] === id) && byId(l[0]) && byId(l[1]));
  if (!ls.length) return '';
  return `<button type="button" class="fb" data-f="links" aria-expanded="${lkOpen}"${lkOpen ? ' aria-controls="fmtLinks"' : ''}>Связи · ${ls.length}</button>`
    + (lkOpen ? `<div class="grp" id="fmtLinks" role="group" aria-label="Связи">${ls.map(([l, i]) => {
      const out = l[0] === id, other = esc(labelOf(byId(out ? l[1] : l[0]))), nm = `${out ? 'к' : 'от'} «${other}»`;
      return `<button type="button" class="fb lnk" data-f="golink" data-v="${i}" aria-label="Связь ${nm}: оформление" title="Связь ${nm}"><span class="ell">${out ? '→' : '←'} ${other}</span></button><button type="button" class="fb del" data-f="unlink" data-v="${i}" aria-label="Удалить связь ${nm}" title="Удалить связь">${ICON.del}</button>`;
    }).join('')}</div>` : '');
}
// Нажатия в панели, которые ничего не красят: раскрыть цвета и связи, перейти к связи, удалить связь
function fmtUi(f, v) {
  if (f === 'colors') { swOpen = true; showFmt(); fmtFocus('.sw[aria-pressed="true"]', '.sw'); return true; }
  if (f === 'shapes') { shOpen = true; showFmt(); fmtFocus('[data-f="shape"][aria-pressed="true"]', '[data-f="shape"]'); return true; }
  if (f === 'scope') {                                    // 18.12.2026: «Этот блок» / «Вся схема»
    const n = selected && selected.kind === 'node' && byId(selected.id); if (!n || !n.of) return true;
    fmtScope = v === 'all' ? n.of : null; scopeFor = n.id; markSel(); showFmt(); fmtEl.setAttribute('aria-label', fmtName()); fmtFocus(`[data-f="scope"][data-v="${v}"]`);
    say(v === 'all' ? `Меняется вся схема «${labelOf(byId(n.of))}»` : 'Меняется только этот блок');
    return true;
  }
  if (f === 'links') { lkOpen = !lkOpen; showFmt(); fmtFocus('[data-f="links"]'); return true; }
  if (f === 'golink') { if (BOARD.links[+v]) { select({ kind: 'link', i: +v }); focusFmt(); } return true; }
  if (f === 'unlink') {
    const id = selected && selected.kind === 'node' && selected.id; if (!id || !BOARD.links[+v]) return true;
    deleteLink(+v); select({ kind: 'node', id }); lkOpen = true; showFmt();
    fmtFocus('[data-f="unlink"]', '[data-f="links"]'); say(`Связь удалена. Вернуть — ${UNDO_KEY}`);
    return true;
  }
  return false;
}
function fmtFocus(...sels) {
  const b = sels.map(s => fmtEl.querySelector(s)).find(Boolean); if (!b) return;
  fmtEl.querySelectorAll('button').forEach(x => { x.tabIndex = x === b ? 0 : -1; }); b.focus({ preventScroll: true });
}
// «Показывает» без пересборки панели (a11y п. 7). Своя подпись и план не пропадают: выбрали прежнее — вернулись; есть «Вернуть»
const srcMemo = new Map();                                // id блока → { значение «Показывает»: { text, plan } }
function srcChange(n, v) {
  const was = { kind: n.kind, src: n.src, i: n.i, text: n.text, plan: n.plan }, from = srcOf(n);
  const memo = srcMemo.get(n.id) || {}; srcMemo.set(n.id, memo);
  if (n.text != null || n.plan != null) memo[from] = { text: n.text, plan: n.plan };
  setSrc(n, v);
  const back = memo[v]; if (back) { if (back.text != null) n.text = back.text; if (back.plan != null && n.kind === 'metric') n.plan = back.plan; }
  persist(); renderNode(n.id); relayout(); syncSrcUi(n);
  const lost = (was.text != null && n.text == null) || (was.plan != null && n.plan == null);
  if (!lost) return say(`Блок показывает: ${blkTitle(n)}`);
  toast(`Блок показывает: ${esc(blkTitle(n))}. Своя подпись и план остались у прежнего`, 'Вернуть', () => {
    const m = byId(n.id); if (!m) return;
    for (const k of Object.keys(was)) { if (was[k] === undefined) delete m[k]; else m[k] = was[k]; }
    if (isOpenBlk(m)) subPick[m.of || '_'] = null;
    persist(); if (nodeEl(m.id)) renderNode(m.id); relayout();
    if (selected && selected.kind === 'node' && selected.id === m.id) syncSrcUi(m);
    return m.id;
  });
}
function syncSrcUi(n) {                                   // панель на месте: выбор, поле «План», название панели
  const s = fmtEl.querySelector('select[data-f="src"]'); if (s && s.value !== srcOf(n)) s.value = srcOf(n);
  const pl = fmtEl.querySelector('[data-plan]');
  if (pl) { pl.hidden = n.kind !== 'metric'; const i = pl.querySelector('input'); if (i && document.activeElement !== i) i.value = n.plan ?? ''; }
  fmtEl.setAttribute('aria-label', fmtName()); placeFmt();
}
// 18.12.2026 (a11y п. 10): кружки связей не остановки Tab (их десятки). Их рисует drawWires — помечаем после каждой перерисовки
{ const mo = new MutationObserver(() => lksEl.querySelectorAll('.lk').forEach(b => { b.tabIndex = -1; })); mo.observe(lksEl, { childList: true }); OFF.push(() => mo.disconnect()); }
function selRect() {
  if (!selected) return null;
  const toS = r => ({ x: r.x * view.k + view.x, y: r.y * view.k + view.y, w: r.w * view.k, h: r.h * view.k });
  if (selected.kind === 'node') { const r = rectOf(selected.id); return r && toS(r); }
  if (selected.kind === 'link') { const m = linkMids[selected.i]; return m && toS({ x: m.x - 10, y: m.y - 10, w: 20, h: 20 }); }
  if (selected.kind === 'group') { const r = groupRects[selected.id]; return r && toS(r); }
  return null;
}
function placeFmt() {
  if (fmtEl.hidden) return;
  if (isNarrow()) { fmtEl.classList.add('dock'); fmtEl.style.left = fmtEl.style.top = ''; return; }
  fmtEl.classList.remove('dock');
  const r = selRect(); if (!r) return;
  const fw = fmtEl.offsetWidth, fh = fmtEl.offsetHeight, bw = board.clientWidth;
  let bh = board.clientHeight, x = r.x + r.w / 2 - fw / 2, y = r.y - fh - 10;
  if (y < 8) y = r.y + r.h + 10;                          // 18.12.2026 (владелец: «панель — сразу над схемой»): всегда у выбранного, наверх доски не прыгает
  { const a = document.activeElement, an = a && a.closest && a.closest('.node');   // 18.12.2026 (a11y п. 14): не закрывать блок в фокусе
    if (an && selected && selected.kind === 'node' && an.dataset.id !== selected.id) { const q = an.getBoundingClientRect(), br = board.getBoundingClientRect(); if (q.bottom - br.top > y && q.top - br.top < y + fh) y = r.y + r.h + 10; } }
  if (x + fw > bw - 240) bh -= parseFloat(root.style.getPropertyValue('--lift')) || 0;   // справа — над поднятым масштабом
  fmtEl.style.left = clamp(x, 8, Math.max(8, bw - fw - 8)) + 'px';
  fmtEl.style.top = clamp(y, 8, Math.max(8, bh - fh - (innerWidth <= 760 ? 124 : 70))) + 'px';
}
fmtEl.addEventListener('click', e => {
  const b = e.target.closest('[data-f]'); if (!b || !selected || b.tagName !== 'BUTTON') return;
  const f = b.dataset.f, v = b.dataset.v;
  if (fmtUi(f, v)) return;                                // 18.12.2026: раскрыть цвета и связи, перейти к связи, удалить связь
  if (selected.kind === 'node') {
    const n = byId(selected.id); if (!n) return;
    const head = wholeOf(n);
    if (head && (f === 'color' || f === 'fill' || f === 'shape')) schemeStyle(n.of, f, v);
    else if (f === 'color') { n.c = v; persist(); render(); }
    else if (f === 'fill') { n.fill = v; persist(); render(); }
    else if (f === 'shape') { n.shape = v; persist(); render(); }
    else if (f === 'data') return openDlg(n.id, 'edit', nodeEl(n.id));
    else if (f === 'text') return startText(n.id);
    else if (f === 'del') return deleteNode(n.id);
    else if (f === 'sub') toggleSub(n.id);
    else if (f === 'dirs') setDirs(n.id);                  // 18.12.2026: свернуть или показать направления проекта
    else if (f === 'adddir') return addDir(n.id);
    else if (f === 'gap') spacing(n.of, v === '1');
    else if (f === 'tidy') tidy(n.of);
    else if (f === 'clear') return clearScheme(n.of);
    else if (f === 'reset') return resetScheme(n.of);
  } else if (selected.kind === 'link') {
    const l = BOARD.links[selected.i]; if (!l) return;
    if (f === 'del') return deleteLink(selected.i);
    l[2] = { ...(l[2] || {}) };
    if (f === 'color') l[2].c = v;
    if (f === 'dash') l[2].dash = v === '1';
    persist(); drawWires();
  } else if (selected.kind === 'group') {
    if (f === 'color') { BOARD.groups[selected.id].c = v; persist(); drawSections(); }
  }
  if (f === 'color') swOpen = false;                       // 18.12.2026: цвет выбран — кружки снова свёрнуты в один
  if (f === 'shape') shOpen = false;                       // и формы — тоже
  showFmt();
  const again = fmtEl.querySelector(v != null ? `[data-f="${f}"][data-v="${CSS.escape(v)}"]` : `[data-f="${f}"]`) || (f === 'color' ? fmtEl.querySelector('[data-f="colors"]') : f === 'shape' ? fmtEl.querySelector('[data-f="shapes"]') : null);   // фокус не теряется
  if (again) { fmtEl.querySelectorAll('button').forEach(x => { x.tabIndex = x === again ? 0 : -1; }); again.focus({ preventScroll: true }); }
});
fmtEl.addEventListener('input', e => {
  if (e.target.dataset.f === 'plan' && selected && selected.kind === 'node') {    // план у цифры: сразу на блоке
    const n = byId(selected.id); if (!n) return;
    const v = e.target.value; if (v === '') delete n.plan; else n.plan = Math.max(0, Math.round(+v) || 0);
    persist(); renderNode(n.id); relayout(); return;
  }
  if (e.target.dataset.f !== 'gtitle' || !selected || selected.kind !== 'group') return;
  BOARD.groups[selected.id].title = e.target.value || '…'; persist(); drawSections();
});
fmtEl.addEventListener('change', e => {                     // что показывает блок: этап «Продаж», деньги, цифра раздела CRM
  if (e.target.dataset.f !== 'src' || !selected || selected.kind !== 'node') return;
  const n = byId(selected.id); if (!n) return;
  srcChange(n, e.target.value);                           // 18.12.2026 (a11y п. 7): панель не пересобираем, подпись и план не теряем
});
fmtEl.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.target.dataset.f === 'gtitle' || e.target.dataset.f === 'plan')) e.target.blur();
  // 18.12.2026: Esc в раскрытых цветах или связях — сначала свернуть их
  if (e.key === 'Escape' && shOpen && e.target.closest('[data-f="shape"]')) { e.stopPropagation(); shOpen = false; showFmt(); fmtFocus('[data-f="shapes"]'); return; }
  if (e.key === 'Escape' && ((swOpen && e.target.closest('.sw')) || (lkOpen && e.target.closest('#fmtLinks')))) { e.stopPropagation(); const t = swOpen && e.target.closest('.sw') ? 'colors' : 'links'; if (t === 'colors') swOpen = false; else lkOpen = false; showFmt(); fmtFocus(`[data-f="${t}"]`); return; }
  if (e.key === 'Escape') { e.stopPropagation(); const prev = selected; select(null); refocusSel(prev); return; }
  if (/^(INPUT|SELECT)$/.test(e.target.tagName)) return;
  const btns = [...fmtEl.querySelectorAll('button')], i = btns.indexOf(e.target); if (i < 0) return;
  const j = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: btns.length - 1 }[e.key];
  if (j === undefined) return;
  e.preventDefault(); const b = btns[(j + btns.length) % btns.length];
  btns.forEach(x => { x.tabIndex = x === b ? 0 : -1; }); b.focus(); b.scrollIntoView({ inline: 'nearest', block: 'nearest' });
});
secEl.addEventListener('click', e => { const b = e.target.closest('[data-group]'); if (b && edit && !linkMode) { select({ kind: 'group', id: b.dataset.group }); e.detail === 0 ? focusFmt() : refocusSel(selected); } });
lksEl.addEventListener('click', e => { const b = e.target.closest('.lk'); if (b && edit && !linkMode) { select({ kind: 'link', i: +b.dataset.link }); if (e.detail === 0) focusFmt(); } });
$('#wires').addEventListener('click', e => { const hit = e.target.closest('.hit'); if (hit && edit && !linkMode) select({ kind: 'link', i: +hit.dataset.link }); });

/* Правка подписи на фигуре и заметке */
function startText(id) {
  const n = byId(id), el = nodeEl(id), t = el && el.querySelector('.txt'); if (!n || !t) return;
  editingText = { id, old: n.text };
  { const real = n.type === 'blk' ? (n.text || blkTitle(n)) : n.text; SUM_RE.lastIndex = 0;   // 18.12.2026: суммы скрыты — править настоящий текст, иначе сохранится «•••»
    if (!sumsOn && real && SUM_RE.test(real)) t.textContent = real; }
  el.removeAttribute('role'); el.removeAttribute('aria-pressed');
  t.setAttribute('role', 'textbox'); t.setAttribute('aria-multiline', 'true');
  t.setAttribute('contenteditable', 'plaintext-only');
  if (!t.isContentEditable) t.setAttribute('contenteditable', 'true');
  t.setAttribute('aria-label', 'Текст');
  t.focus();
  const r = document.createRange(); r.selectNodeContents(t); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  fmtEl.hidden = true;
  say('Правка текста: Enter — сохранить, Esc — отменить');
}
function endText(save, refocus) {
  if (!editingText) return;
  const { id, old } = editingText; editingText = null;
  const n = byId(id); let el = nodeEl(id); const t = el && el.querySelector('.txt');
  if (n && t && n.type === 'blk') {                       // пусто или как было из CRM — снова подпись по умолчанию
    const v = t.innerText.trim();
    if (save) { delete n.text; if (v && v !== blkTitle(n)) n.text = v; } else if (old != null) n.text = old; else delete n.text;
    el = renderNode(id); relayout();
  } else if (n && t) {
    n.text = save ? (t.innerText.trim() || old) : old;
    ['contenteditable', 'aria-label', 'role', 'aria-multiline'].forEach(a => t.removeAttribute(a));
    t.textContent = n.text;
    el.setAttribute('role', 'button'); el.setAttribute('aria-label', n.type === 'note' ? 'Заметка: ' + n.text : figAria(n));   // 18.12.2026 (тест 56в): как в nodeHTML
    if (n.type === 'fig') { fitShape(el); if (n.of) relayout(); }   // 18.12.2026 (ревью): в схеме фигура выросла — нижние блоки ниже
  }
  persist(); markSel(); drawSections(); drawWires(); showFmt();
  if (refocus && el) el.focus({ preventScroll: true });     // из focusout фокус не забираем — он ушёл туда, куда нажали
}

/* Удаление с возвратом */
function deleteNode(id) {
  const n = byId(id); if (!n || n.type === 'total') return;
  if (n.type === 'blk' && n.kind === 'head' && n.of) return toast('Заголовок схемы не удаляется. Остальные блоки: в панели «Вся схема» → «Убрать все блоки»');   // 18.12.2026: кнопка переименована
  const ids = new Set([id, ...blocksOf(id).map(b => b.id)]);   // бизнес уходит вместе со своей схемой
  ids.forEach(x => srcMemo.delete(x));                    // 18.12.2026 (ревью): запомненные подписи «Показывает» удалённых блоков
  if (n.proj) for (const d of dirsOf(id)) [d, ...blocksOf(d.id)].forEach(x => ids.add(x.id));   // 18.12.2026: проект — вместе с направлениями и их схемами
  const openD = [...ids].filter(x => x !== id && openSubs.has(x));   // их раскрытые схемы — вернуть раскрытыми
  const keepN = BOARD.nodes.slice(), goneL = BOARD.links.filter(l => ids.has(l[0]) || ids.has(l[1])), wasOpen = openSubs.has(id);
  const bridged = [];
  if (n.of) {                                             // блок схемы: что входило в него → туда, куда он вёл
    const ins = goneL.filter(l => l[1] === id && !ids.has(l[0])).map(l => l[0]), outs = goneL.filter(l => l[0] === id && !ids.has(l[1])).map(l => l[1]);
    for (const a of ins) for (const b of outs) if (a !== b && !BOARD.links.some(l => l[0] === a && l[1] === b)) bridged.push([a, b]);
  }
  const next = nearOf(n, ids);                            // 18.12.2026 (a11y п. 2): фокус — на соседа, а не на всю доску
  BOARD.nodes = BOARD.nodes.filter(x => !ids.has(x.id)); BOARD.links = BOARD.links.filter(l => !goneL.includes(l)).concat(bridged);
  const area = takeArea(n);                               // 18.12.2026: область бизнеса уходит вместе с ним
  if (wasOpen) { openSubs.delete(id); persistUi(); }
  selected = null; persist(); render(); showFmt(); ((next && nodeEl(next)) || board).focus({ preventScroll: true });
  toast(n.type === 'biz' ? delDone(n) : `«${esc(labelOf(n))}» удалено`, 'Вернуть', () => {
    if (byId(n.id)) return;
    const now = new Set(BOARD.nodes);                     // вернуть на свои места, не теряя того, что добавили после
    BOARD.nodes = keepN.filter(x => ids.has(x.id) || now.has(x)).concat(BOARD.nodes.filter(x => !keepN.includes(x)));
    BOARD.links = BOARD.links.filter(l => !bridged.includes(l)).concat(goneL.filter(l => byId(l[0]) && byId(l[1])));
    putArea(area);
    if (openD.length) { openD.forEach(x => openSubs.add(x)); persistUi(); }
    if (wasOpen) { openSubs.add(id); persistUi(); }
    selected = null; persist(); render(); showFmt();
    return id;
  });
}
// Сосед удаляемого: ближайший блок той же схемы (сначала выше по порядку), иначе карточка схемы; на доске — соседняя карточка
function nearOf(n, ids) {
  const els = [...nodesEl.querySelectorAll('.node:not(.b-out)')], i = els.indexOf(nodeEl(n.id));
  const same = el => !ids.has(el.dataset.id) && (el.dataset.of || '') === (n.of || '');
  const near = (i < 0 ? [] : els.slice(0, i).reverse()).find(same) || els.slice(i + 1).find(same);
  return near ? near.dataset.id : n.of || null;
}
function deleteLink(i) {
  const removed = BOARD.links.splice(i, 1)[0]; if (!removed) return;
  selected = null; persist(); drawWires(); showFmt(); board.focus({ preventScroll: true });
  toast('Связь удалена', 'Вернуть', () => { if (BOARD.links.includes(removed)) return; const j = Math.min(i, BOARD.links.length); BOARD.links.splice(j, 0, removed); selected = null; persist(); drawWires(); showFmt(); return lksEl.querySelector(`.lk[data-link="${j}"]`); });
}

/* Режим правки, связи, новые элементы */
function setEdit(on) {
  if (editingText) endText(true);
  edit = on; work.classList.toggle('editing', on); root.classList.toggle('editing', on);
  for (const k of Object.keys(subPick)) subPick[k] = null; taskFor = null;   // в правке блоки не раскрыты, формы задачи нет
  $('#editBtn').textContent = on ? 'Готово' : 'Править доску'; $('#editBtn').classList.toggle('primary', on);
  $('#tools').hidden = !on; if (!on) { setLink(false); figMenuOpen(false); } liftCorner();   // (a11y п. 4) меню фигур не остаётся после правки
  const h = $('#hint'); if (h) h.hidden = on;
  selected = null; render(); showFmt();
  // 18.12.2026 (a11y п. 11): вход и выход из правки объявляются тостом (он же say); Alt — только там, где есть мышь
  if (on) toast(`Режим правки: нажмите на блок — оформление, тяните — переставить${matchMedia('(pointer:fine)').matches ? '. ⌥/Alt — без примагничивания' : ''}`);
}
// 18.12.2026 (критика п. 9): «Готово» одна — в шапке (в нижней панели убрана); фокус остаётся на ней (a11y п. 14)
/* ═══════════════════ Суммы скрыты (18.12.2026) ═══════════════════ */
// Владелец: «люди проходят и видят, сколько я зарабатываю… по умолчанию пусть будет скрыто… нажимаю открыть — открывается».
// Правило: при каждом входе суммы скрыты (не запоминаем); «Показать суммы» открывает, «Скрыть суммы» — закрывает.
// Сами прячутся: через минуту без действий (мышь, клавиши, касания, колесо) и сразу при уходе со вкладки
// (другая вкладка, свернул окно, заблокировал экран). Скрыто — «••• с.»; количества, проценты и полоски видны — по ним суммы не узнать
const SUMS_IDLE = 60000, sumsBtn = $('#sumsBtn');
const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c6.4 0 10 8 10 8a17.7 17.7 0 0 1-2.16 3.19M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 8 10 8a9.7 9.7 0 0 0 5.4-1.6M14.1 14.1a3 3 0 1 1-4.2-4.2M2 2l20 20"/></svg>';
let sumsAt = 0, sumsTick = 0;
function sumsUi() { sumsBtn.innerHTML = sumsOn ? `${EYE_OFF}<span>Скрыть суммы</span>` : `${EYE}<span>Показать суммы</span>`; sumsBtn.classList.toggle('on', sumsOn); root.classList.toggle('sums-off', !sumsOn); }
function setSums(on, why) {
  on = !!on; if (on === sumsOn) return;
  if (!on && editingText) endText(true);                  // правка текста не теряется — сохраняем, как при нажатии мимо
  const ta = taskFor && root.querySelector('#taskForm [name="what"]'); if (ta) taskFor.text = ta.value;   // набранная задача — тоже
  sumsOn = on; sumsAt = Date.now(); sumsUi();
  clearInterval(sumsTick); if (on) sumsTick = setInterval(() => { if (Date.now() - sumsAt > SUMS_IDLE) setSums(false, 'idle'); }, 5000);
  render(); if (edit) showFmt();
  if (why === 'idle') toast('Суммы скрыты: минуту не было действий');
  else if (why !== 'away') say(on ? 'Суммы показаны. Скроются сами через минуту без действий' : 'Суммы скрыты');
}
sumsUi();
sumsBtn.onclick = () => setSums(!sumsOn);
['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'].forEach(t => addEventListener(t, () => { sumsAt = Date.now(); }, { capture: true, passive: true }));
docOn('visibilitychange', () => { if (document.hidden) setSums(false, 'away'); });

$('#editBtn').onclick = () => { const was = edit; setEdit(!edit); if (was) toast('<span class="ok">✓</span> Изменения сохранены, режим правки выключен'); };
$('#tReset').onclick = () => {
  const keep = JSON.parse(JSON.stringify({ nodes: BOARD.nodes, links: BOARD.links, groups: BOARD.groups }));
  if (linkMode) setLink(false);
  if (editingText) endText(false);
  BOARD.nodes = JSON.parse(JSON.stringify(ORIG.nodes)); BOARD.links = JSON.parse(JSON.stringify(ORIG.links)); BOARD.groups = JSON.parse(JSON.stringify(ORIG.groups));
  for (const k of Object.keys(subPick)) subPick[k] = null; taskFor = null;
  const wasOpen = [...openSubs], freshN = BOARD.nodes.slice(), freshL = BOARD.links.slice();
  selected = null; render(); showFmt(); fit(); persist();
  const lostOpen = wasOpen.filter(id => !openSubs.has(id));   // схемы бизнесов, которых нет в исходной доске
  toast('Доска сброшена', 'Вернуть', () => {
    // 18.12.2026 (логика п. 2): вернуть доску как была, но то, что добавили после сброса (элементы и связи), оставить
    const addN = BOARD.nodes.filter(x => !freshN.includes(x) && !keep.nodes.some(k => k.id === x.id));
    const addL = BOARD.links.filter(l => !freshL.includes(l) && !keep.links.some(k => k[0] === l[0] && k[1] === l[1]));
    BOARD.nodes = keep.nodes.concat(addN); BOARD.groups = keep.groups;
    BOARD.links = keep.links.concat(addL).filter(l => byId(l[0]) && byId(l[1]));
    lostOpen.forEach(id => { if (byId(id)) openSubs.add(id); }); persistUi();
    selected = null; persist(); render(); showFmt(); fit();
    return edit ? $('#tReset') : null;
  });
};
$('#tLink').onclick = () => setLink(!linkMode);
function setLink(on) {
  linkMode = on; linking = null; $('#tLink').setAttribute('aria-pressed', on);
  $('#modeLine').hidden = !on; $('#modeLine').textContent = 'Нажмите на первый элемент, потом на второй. Esc — выйти';
  nodesEl.querySelectorAll('.linking').forEach(x => x.classList.remove('linking'));
  if (on && selected) select(null);
}
function linkClick(id, el) {
  if (!linking) { linking = id; el.classList.add('linking'); $('#modeLine').textContent = 'Теперь нажмите, куда ведёт связь'; return; }
  if (linking === id) return setLink(true);
  const exists = BOARD.links.some(([a, b]) => (a === linking && b === id) || (a === id && b === linking));
  if (exists) { setLink(true); return toast('Такая связь уже есть'); }
  BOARD.links.push([linking, id]); persist(); drawWires(); setLink(true); toast('<span class="ok">✓</span> Связь добавлена');
}
// Ближайшее к центру экрана место, где новый элемент ни на что не налезает
function freeSpot(x, y, w, h) {
  const rs = BOARD.nodes.map(n => rectOf(n.id)).filter(Boolean), gap = 28;
  const busy = (px, py) => rs.some(r => px < r.x + r.w + gap && px + w + gap > r.x && py < r.y + r.h + gap && py + h + gap > r.y);
  for (let i = 0; i <= 30; i++) {
    for (const [px, py] of [[x, y + i * 40], [x + i * 40, y], [x - i * 40, y], [x, y - i * 40]]) if (!busy(px, py)) return [Math.round(px), Math.round(py)];
  }
  return [Math.round(x), Math.round(y)];
}
// Подвинуть доску, если элемент за краем экрана
function showNode(id) {
  const r = rectOf(id); if (!r) return;
  const bw = board.clientWidth, bh = board.clientHeight, sx = r.x * view.k + view.x, sy = r.y * view.k + view.y, sw = r.w * view.k, sh = r.h * view.k;
  if (sx >= 8 && sy >= 60 && sx + sw <= bw - 8 && sy + sh <= bh - 130) return;
  animateTo({ k: view.k, x: view.x + (bw / 2 - (sx + sw / 2)), y: view.y + (bh / 2 - (sy + sh / 2)) }, 260);
}
/* Области бизнесов (18.12.2026): у каждого бизнеса своя рамка — id области = id бизнеса */
function newBizArea(n, cx, cy, row) {                           // новый бизнес: своя область, цвет — ещё не занятый, рамка не налезает на соседние
  const used = new Set([...BOARD.nodes.filter(x => x.type === 'biz' && x !== n).map(x => x.c), ...Object.values(BOARD.groups).map(g => g.c)].map(c => String(c).toLowerCase()));
  const free = SW.find(([c]) => !used.has(c) && c !== '#4cc38a' && c !== '#f07a7a'); if (free) n.c = free[0];   // зелёный — цвет денег на линиях, красный — тревоги: не берём
  n.group = n.id; BOARD.groups[n.id] = bizArea(n);
  if (isNarrow()) return;
  if (row) { [n.x, n.y] = wideSpot(cx - 131, cy - 95, 262, 190); return; }   // место в ряду уже за всеми рамками (≥ 80 px) — только не на заметку
  const m = 100, [x, y] = wideSpot(cx - 131 - m, cy - 95 - m, 262 + 2 * m, 190 + 2 * m); n.x = x + m; n.y = y + m;   // ≥ 128 px до чужих блоков: между рамками ≥ 80; 18.12.2026 (тест 53): учитываем и свёрнутые схемы
}
function renameArea(n, name) {                             // область называется как бизнес, пока её не переименовали вручную
  const g = n && n.group === n.id && BOARD.groups[n.group];
  if (g && g.title === n.name) g.title = name;
}
function takeArea(n) {                                     // бизнес удалён — его область тоже (если в ней больше никого). Возвращает, что вернуть
  const gid = n && n.type === 'biz' && n.group; if (!gid || !BOARD.groups[gid] || BOARD.nodes.some(x => x.group === gid)) return null;
  const a = { id: gid, g: BOARD.groups[gid], i: Object.keys(BOARD.groups).indexOf(gid) };
  delete BOARD.groups[gid]; return a;
}
function putArea(a) {                                      // «Вернуть»: область на прежнее место в порядке (на телефоне порядок столбика — по областям)
  if (!a || BOARD.groups[a.id]) return;
  const e = Object.entries(BOARD.groups); e.splice(Math.min(a.i, e.length), 0, [a.id, a.g]); BOARD.groups = Object.fromEntries(e);
}

/* ═══════════════════ Проект → направления (18.12.2026) ═══════════════════ */
// Владелец: «Ты можешь выбрать указать в целом, потом под него уже СММ и разработку сделать, с другими проектами то же самое».
// Наверху «Всё вместе», под ним карточки проектов (proj: true, своей схемы нет), под каждым — его направления (parent: проект)
// со своими схемами. Область проекта — его рамка: проект и направления. Направления проекта сворачиваются вместе со схемами и связями
function dirsOf(pid) { return BOARD.nodes.filter(n => n.parent === pid && n.type === 'biz'); }
function dirLabel(n) { if (!n || !n.parent || !n.name) return ''; const p = BOARD.nodes.find(x => x.id === n.parent); return p ? `${p.name} · ${n.name}` : ''; }   // «Namo · Клиенты»
function tagName(id) { const p = BOARD.nodes.find(x => x.id === id), q = p && p.parent ? BOARD.nodes.find(x => x.id === p.parent) || p : p; return q ? q.name : ''; }   // метка в «Клиентах» — по проекту
function tagLabel(id) { return `Заявки с меткой «${tagName(id)}»`; }
// Владелец 19.12.2026: «База Samad» (застройщики) питает область Samad — договоры (этап «Выиграно»), в работе, пауза, новые
function projOf(id) { const p = BOARD.nodes.find(x => x.id === id); return p ? (p.parent || p.id) : null; }
function samadBase(src, id) { return !!id && ['sl.deals', 'cl.active', 'cl.pause', 'sl.new'].includes(src) && projOf(id) === 'samad'; }
function metFrom(n) { return samadBase(n.src, n.of) ? 'База Samad' : (MET[n.src] || {}).from || 'CRM'; }
function samadDeals() { return 'Договоры Samad'; }
function KIND(n) { return n && n.proj ? { w: 'проект', nw: 'Новый проект', add: 'добавлен' } : n && n.parent ? { w: 'направление', nw: 'Новое направление', add: 'добавлено' } : { w: 'бизнес', nw: 'Новый бизнес', add: 'добавлен' }; }
const delWord = n => n.proj ? 'Удалить проект с направлениями' : `Удалить ${KIND(n).w}`;
const delDone = n => n.proj ? `Проект «${esc(labelOf(n))}» удалён вместе с направлениями` : n.parent ? `Направление «${esc(labelOf(n))}» удалено вместе со схемой` : `Бизнес «${esc(labelOf(n))}» удалён вместе со схемой`;
const dirWord = k => { const a = k % 10, b = k % 100; return a === 1 && b !== 11 ? 'направление' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'направления' : 'направлений'; };
// Свёрнутые направления — в сохранении вида (UI_KEY, поле shut), остальные поля вида не трогаем. Сначала всё раскрыто
const dirsShut = new Set();
try { const u = JSON.parse(localStorage.getItem(UI_KEY) || 'null'); if (u && Array.isArray(u.shut)) u.shut.forEach(id => { if (typeof id === 'string') dirsShut.add(id); }); } catch {}
const dirHidden = n => !!n && !!n.parent && dirsShut.has(n.parent);
// Цифра проекта WeBrand (roll) — сумма денег направлений: получено и план. Число направлений в подписи карточки — всегда живое
function rollup() {
  for (const p of BOARD.nodes) {
    if (!p.proj) continue;
    const ds = dirsOf(p.id), k = ds.length;
    if ((p.subs || []).some(s => /^направлени/.test(s[1]))) p.subs = p.subs.map(s => /^направлени/.test(s[1]) ? [String(k), dirWord(k)] : s);
    if (!p.roll) continue;
    const mon = ds.filter(d => d.src && MET[d.src] ? MET[d.src].money : d.unit === 'money'), val = d => +(d.src && MET[d.src] ? MET[d.src].v[d.id] : d.fact) || 0;
    p.fact = mon.reduce((s, d) => s + val(d), 0); p.plan = mon.reduce((s, d) => s + (+d.plan || 0), 0) || null;
    if (p.src && MET[p.src]) MET[p.src].v[p.id] = p.fact;   // карточка и окно «Настроить…» берут цифру из раздела
  }
}
// Карточка проекта: как у бизнеса, но внизу — настоящая кнопка «Направления · N» (aria-expanded). В просмотре нажатие на карточку —
// то же, что на кнопку; в правке карточка выбирается, свернуть — в панели оформления
function projHTML(n) {
  const shape = n.shape || 'round', fill = n.fill || 'outline', ds = dirsOf(n.id), shut = dirsShut.has(n.id), compact = shape === 'pill' || shape === 'circle';
  const cls = `node biz proj shape-${shape} fill-${fill}`, st = `--c:${n.c || '#7c9cf7'}`;
  const M0 = n.src && MET[n.src], isMoney = M0 ? !!M0.money : n.unit === 'money', fact = M0 ? M0.v[n.id] : n.fact, pw = M0 && M0.less ? 'не больше' : 'из';
  const v = x => x == null ? '—' : isMoney ? money(x) : fmt(x);
  const big = `${fact == null ? '—' : isMoney && n.plan == null ? money(fact) : isMoney ? sumNum(fact) : fmt(fact)}${n.plan != null ? `<small>${pw} ${isMoney ? money(n.plan) : fmt(n.plan)}</small>` : ''}`;
  const al = `Проект ${esc(labelOf(n))}: ${esc(n.lab)} ${v(fact)}${n.plan ? ` ${pw} ` + v(n.plan) : ''}, ${esc(n.tone[1])}${(n.subs || []).map(([a, b]) => `, ${esc(a)} ${esc(b)}`).join('')}`;
  const dirs = ds.length ? `<button type="button" class="dirs${shut ? ' shut' : ''}" data-dirs="${esc(n.id)}" aria-expanded="${!shut}">Направления · ${ds.length}</button>`
    : '<span class="dirs none">Направлений пока нет</span>';
  const inner = `<span class="h"><i class="dot"></i><span class="nm">${esc(n.name)}</span>${shape === 'circle' ? '' : `<span class="t tone ${n.tone[0]}">${esc(n.tone[1])}</span>`}</span>`
    + (compact ? `<span class="big num">${big}</span>${shape === 'circle' ? `<span class="tone ${n.tone[0]}">${esc(n.tone[1])}</span>` : ''}`
      : `<span class="lab">${esc(n.lab)}</span><span class="big num">${big}</span>${n.plan ? `<span class="bar"><i style="width:${pct(fact || 0, n.plan)}%"></i></span>` : ''}<span class="subs">${(n.subs || []).map(([a, b]) => `<span><b>${esc(a)}</b> ${esc(b)}</span>`).join('')}</span>`)
    + dirs;
  return edit ? `<div class="${cls}" data-id="${esc(n.id)}" style="${st}" role="button" tabindex="0" aria-label="${al}. Выбрать для оформления">${ro(inner)}</div>`
    : `<div class="${cls}" data-id="${esc(n.id)}" style="${st}" role="group" aria-label="${al}">${inner}</div>`;
}
function projFmt(n) {                                      // панель оформления выбранного проекта
  return (dirsOf(n.id).length ? `<button type="button" class="fb" data-f="dirs">${dirsShut.has(n.id) ? 'Показать направления' : 'Свернуть направления'}</button>` : '')
    + '<button type="button" class="fb" data-f="adddir">＋ Направление</button>';
}
// Свернуть или показать направления проекта (show не задан — наоборот). Свёрнутые не рисуются: их схемы, связи и место в рамке уходят
function setDirs(pid, show, quiet) {
  const p = byId(pid); if (!p || !p.proj) return;
  if (show === undefined) show = dirsShut.has(pid);
  if (show === !dirsShut.has(pid)) return;
  if (show) dirsShut.delete(pid); else dirsShut.add(pid);
  try { localStorage.setItem(UI_KEY, JSON.stringify({ ...uiKeep(), shut: [...dirsShut] })); } catch {}
  if (!show) {                                             // выбранное внутри свёрнутого — снять
    const gone = id => { const x = byId(id); return !!x && (dirHidden(x) || (isBlk(x) && dirHidden(byId(x.of)))); };
    const l = selected && selected.kind === 'link' && BOARD.links[selected.i];
    if (selected && ((selected.kind === 'node' && gone(selected.id)) || (l && (gone(l[0]) || gone(l[1]))))) selected = null;
    if (linking && gone(linking)) setLink(true);
  }
  render(); if (edit) showFmt();
  if (!quiet) say(`${labelOf(p)}: направления ${show ? 'показаны' : 'свёрнуты'}`);
}
// Раскладка дерева на компьютере (x/y; на телефоне — столбик columnLayout): «Всё вместе» сверху по центру, проекты в ряд (y 270),
// каждый по центру над своими направлениями (на 70 px ниже проекта). Ширина столбца направления — с его схемой (раскрытой или нет),
// поэтому между рамками проектов ≥ 80 px, даже когда раскрыты все схемы
const TREE = { W: 262, PAD: 22, M: 80, G: 40, Y: 270, DY: 70 };
function cardWH(n) { const el = nodeEl(n.id); return el ? [el.offsetWidth, el.offsetHeight] : [n.type === 'total' ? 330 : n.type === 'note' ? 200 : 262, n.proj ? 214 : n.parent ? 172 : n.type === 'note' ? 120 : 190]; }
// 18.12.2026 (тест 62): у закрытой схемы блоков на странице нет — раньше считали каждый по 90 px, а заголовок бывает 175,
// «Деньги» — 387, и новая карточка вставала туда, куда потом раскрывается схема. Теперь — последний измеренный размер,
// а если блок ещё не видели — верхняя оценка по виду (замерено на прототипе)
const blkWH = new Map(), BLK_H = { head: 175, step: 67, res: 190, money: 387, tasks: 191, metric: 73 };
function blkSize(b) {
  const e = nodeEl(b.id);
  if (e && e.offsetHeight) { const wh = [e.offsetWidth, e.offsetHeight]; blkWH.set(b.id, wh); return wh; }
  return blkWH.get(b.id) || [262, BLK_H[b.kind] || 190];
}
function treeRects(n) {                                    // карточка и её схема — как в wideRects
  const [w, h] = cardWH(n), rs = [{ x: n.x, y: n.y, w, h }];
  if (!hasSub(n)) return rs;
  const up = n.type === 'total', ax = n.x + w / 2, ay = up ? n.y : n.y + h, gap = n.sgap ?? GAP; let yy = gap;
  for (const b of blocksOf(n.id)) {
    const [bw, bh] = blkSize(b);
    if (b.dx != null) rs.push({ x: ax + b.dx, y: ay + b.dy, w: bw, h: bh });
    else { rs.push({ x: ax - bw / 2, y: up ? ay - yy - bh : ay + yy, w: bw, h: bh }); yy += bh + gap; }
  }
  return rs;
}
function colSpan(n) { const rs = treeRects(n); return [Math.min(...rs.map(r => r.x)) - n.x, Math.max(...rs.map(r => r.x + r.w)) - n.x]; }
function topCards() {                                      // проекты (и бизнесы без проекта) — по порядку областей
  const gk = Object.keys(BOARD.groups), gi = n => { const i = gk.indexOf(n.group); return i < 0 ? gk.length : i; };
  return BOARD.nodes.filter(n => n.type === 'biz' && (!n.parent || !byId(n.parent))).sort((a, b) => gi(a) - gi(b) || (a.x || 0) - (b.x || 0));
}
function treeLayout() {
  const T = TREE, tops = topCards(), total = BOARD.nodes.find(n => n.type === 'total');
  const dirY = T.Y + Math.max(190, ...tops.map(p => cardWH(p)[1])) + T.DY;
  let cur = 0;                                             // левый край следующей рамки
  for (const p of tops) {
    const ds = dirsOf(p.id).sort((a, b) => (a.x || 0) - (b.x || 0)), [pw] = cardWH(p);
    let x = cur + T.PAD;
    for (const d of ds) { const [l, r] = colSpan(d); d.x = Math.round(x - l); d.y = dirY; x = d.x + r + T.G; }
    p.y = T.Y;
    if (ds.length) { const z = ds[ds.length - 1]; p.x = Math.round((ds[0].x + z.x + cardWH(z)[0]) / 2 - pw / 2); }
    else p.x = Math.round(cur + T.PAD - colSpan(p)[0]);
    const span = [p, ...ds].map(c => { const [l, r] = colSpan(c); return [c.x + l, c.x + r]; });
    const left = Math.min(...span.map(s => s[0])) - T.PAD;
    if (left < cur) { const dx = Math.round(cur - left); [p, ...ds].forEach(c => { c.x += dx; }); span.forEach(s => { s[0] += dx; s[1] += dx; }); }
    cur = Math.max(...span.map(s => s[1])) + T.PAD + T.M;
  }
  if (total && tops.length) {
    const cs = tops.flatMap(p => [p, ...dirsOf(p.id)]), x1 = Math.min(...cs.map(c => c.x)), x2 = Math.max(...cs.map(c => c.x + cardWH(c)[0]));
    total.x = Math.round((x1 + x2) / 2 - cardWH(total)[0] / 2); total.y = 0;
  }
  freeAside();
}
// Рамки областей на компьютере — с местом под все схемы (и свёрнутые: их могут раскрыть)
function areaBoxes() {
  return Object.keys(BOARD.groups).map(gid => {
    const ns = BOARD.nodes.filter(n => n.group === gid && !isBlk(n) && Number.isFinite(n.x) && Number.isFinite(n.y)); if (!ns.length) return null;
    const rs = ns.flatMap(treeRects), P0 = TREE.PAD;
    return { gid, ns, x1: Math.min(...rs.map(r => r.x)) - P0, x2: Math.max(...rs.map(r => r.x + r.w)) + P0, y1: Math.min(...rs.map(r => r.y)) - P0 - 34, y2: Math.max(...rs.map(r => r.y + r.h)) + P0 };
  }).filter(Boolean).sort((a, b) => a.x1 - b.x1);
}
// Рамки налезают (или ближе 80 px) — правую отодвинуть вправо, по цепочке. Только вправо, порядок прежний
function spreadWide() {
  const bs = areaBoxes(), M = TREE.M;
  for (let i = 1; i < bs.length; i++) for (let j = 0; j < i; j++) {
    const a = bs[j], b = bs[i];
    if (b.y1 >= a.y2 + M || a.y1 >= b.y2 + M || b.x1 >= a.x2 + M || a.x1 >= b.x2 + M) continue;
    const d = Math.round(a.x2 + M - b.x1); b.ns.forEach(n => { n.x += d; }); b.x1 += d; b.x2 += d;
  }
}
// Фигуры и заметки на доске после новой раскладки налезли на дерево — все вместе встают правее, как стояли друг к другу
function freeAside() {
  const free = BOARD.nodes.filter(n => !isBlk(n) && n.type !== 'biz' && n.type !== 'total' && Number.isFinite(n.x) && Number.isFinite(n.y)); if (!free.length) return;
  const bs = areaBoxes(), t = BOARD.nodes.find(n => n.type === 'total');
  if (t) { const rs = treeRects(t); bs.push({ x1: Math.min(...rs.map(r => r.x)), x2: Math.max(...rs.map(r => r.x + r.w)), y1: Math.min(...rs.map(r => r.y)), y2: Math.max(...rs.map(r => r.y + r.h)) }); }
  const rs = free.map(n => { const [w, h] = cardWH(n); return { x: n.x, y: n.y, w, h }; });
  if (!bs.length || !rs.some(r => bs.some(b => r.x < b.x2 && r.x + r.w > b.x1 && r.y < b.y2 && r.y + r.h > b.y1))) return;
  const dx = Math.round(Math.max(...bs.map(b => b.x2)) + 120 - Math.min(...rs.map(r => r.x))), dy = Math.round(TREE.Y - Math.min(...rs.map(r => r.y)));
  free.forEach(n => { n.x += dx; n.y += dy; });
}
// «＋ Направление» (панель выбранного проекта): справа от последнего направления, схема — заголовок и задачи, связь к проекту.
// Область растёт, соседние рамки отодвигаются. Дальше окно «Настроить…», как у нового проекта. «Вернуть» и ⌘Z — после «Сохранить»
let dirAdd = null;                                         // { id, moved: [[карточка, было x, y, стало x, y]] } — для отмены
const backMoved = moved => { for (const [x, px, py, nx, ny] of moved) if (BOARD.nodes.includes(x) && x.x === nx && x.y === ny) { x.x = px; x.y = py; } };
function addDir(pid) {
  const p = byId(pid); if (!p || !p.proj) return;
  if (linkMode) setLink(false);
  if (editingText) endText(true);
  const wasShut = dirsShut.has(pid); if (wasShut) setDirs(pid, true, true);
  const before = BOARD.nodes.filter(x => !isBlk(x)).map(x => [x, x.x, x.y]);
  const ds = dirsOf(pid), last = ds.slice().sort((a, b) => a.x - b.x).pop(), [pw, ph] = cardWH(p);
  const mid = cs => (Math.min(...cs.map(c => c.x)) + Math.max(...cs.map(c => c.x + cardWH(c)[0]))) / 2;
  const centred = ds.length && Math.abs(mid(ds) - (p.x + pw / 2)) < 8;   // проект стоял по центру над направлениями — останется по центру
  const id = 'd' + Date.now().toString(36);
  const n = { id, type: 'biz', parent: pid, group: p.group || pid, c: p.c || '#7c9cf7', name: 'Новое направление', lab: 'Главная цифра', fact: 0, plan: 10, subs: [], tone: ['idle', 'новое'], flow: 'goal', owner: p.owner || null, _new: true };
  if (last) { n.x = Math.round(last.x + colSpan(last)[1] + TREE.G); n.y = last.y; }
  else { n.x = Math.round(p.x + pw / 2 - TREE.W / 2); n.y = Math.round(p.y + ph + TREE.DY); }
  BOARD.nodes.splice(BOARD.nodes.indexOf(ds.length ? ds[ds.length - 1] : p) + 1, 0, n);   // Tab: после направлений проекта
  const ns = tplNodes(id); BOARD.nodes.push(...ns);
  BOARD.links.push([id, pid], ...tplLinks(id, ns));
  if (centred) p.x = Math.round(mid([...ds, n]) - pw / 2);
  render(); spreadWide(); relayout();
  dirAdd = { id, pid, wasShut, moved: before.filter(([x, px, py]) => x.x !== px || x.y !== py).map(([x, px, py]) => [x, px, py, x.x, x.y]) };
  persist(); select({ kind: 'node', id }); showNode(id);
  openDlg(id, 'edit', nodeEl(id));
}
function dropAdd(n) {                                      // новое закрыли без «Сохранить»: его схема уходит, отодвинутое — на места
  const gone = new Set(BOARD.nodes.filter(x => x.of === n.id).map(x => x.id));
  if (gone.size) { BOARD.nodes = BOARD.nodes.filter(x => !gone.has(x.id)); BOARD.links = BOARD.links.filter(l => !gone.has(l[0]) && !gone.has(l[1])); }
  if (dirAdd && dirAdd.id === n.id) { const a = dirAdd; dirAdd = null; backMoved(a.moved); if (a.wasShut) setDirs(a.pid, false, true); }   // 18.12.2026 (тест 61б): были свёрнуты — свернуть обратно
}
function addedToast(n) {                                   // новый проект или направление сохранены: тост с «Вернуть» (и ⌘Z)
  const a = dirAdd && dirAdd.id === n.id ? dirAdd : null; dirAdd = null;
  const txt = n.proj ? `Проект «${esc(n.name)}» добавлен. Направления — в его панели: «＋ Направление»` : `Направление «${esc(labelOf(n))}» добавлено`;
  toast(`<span class="ok">✓</span> ${txt}`, 'Вернуть', () => {
    const m = byId(n.id); if (!m) return;
    const ids = new Set([m.id, ...blocksOf(m.id).map(b => b.id), ...dirsOf(m.id).flatMap(d => [d.id, ...blocksOf(d.id).map(b => b.id)])]);
    BOARD.nodes = BOARD.nodes.filter(x => !ids.has(x.id)); BOARD.links = BOARD.links.filter(l => !ids.has(l[0]) && !ids.has(l[1]));
    takeArea(m); if (openSubs.delete(m.id)) persistUi();
    if (a) backMoved(a.moved);
    selected = null; persist(); render(); showFmt();
    if (a && a.wasShut) setDirs(a.pid, false, true);
    return m.parent || null;                               // фокус — на карточку проекта
  });
}
let addCount = 0;
function addNode(type, shape) {
  if (linkMode) setLink(false);
  if (editingText) endText(true);
  if (type !== 'biz') { const ctx = schemeCtx(); if (ctx) return addToScheme(ctx, type, shape); }   // выбран блок или бизнес — в его схему
  const id = type[0] + Date.now().toString(36);
  const off = (addCount++ % 5) * 28;
  const cx = Math.round((board.clientWidth / 2 - view.x) / view.k) + off, cy = Math.round((board.clientHeight / 2 - view.y) / view.k) + off;
  const maxY = Math.max(0, ...BOARD.nodes.filter(x => !isBlk(x) && Number.isFinite(x.y)).map(x => x.y));
  const base = { id, type, group: null };
  const n = type === 'biz' ? { ...base, proj: true, c: '#7c9cf7', name: 'Новый проект', lab: 'Главная цифра', fact: 0, plan: 10, subs: [], tone: ['idle', 'новый'], flow: 'goal', owner: null, _new: true }   // 18.12.2026: «＋ Проект» — карточка проекта, направления — из его панели
    : type === 'fig' ? { ...base, c: '#7c9cf7', text: 'Новый шаг', shape: shape || 'round' }
    : type === 'metric' ? { ...base, type: 'blk', kind: 'metric', src: 'fin.in', c: '#7c9cf7' }
    : { ...base, c: '#f5d76e', text: 'Заметка' };
  const size = type === 'biz' ? [262, 190] : type === 'fig' ? FIG_WH[shape] || [190, 84] : type === 'metric' ? [262, 70] : [200, 120];
  if (isNarrow()) [n.x, n.y] = wideSpot(40 + off, maxY + 300, size[0], size[1]);   // на телефоне встаёт в конец столбика; 18.12.2026: широкие координаты — в свободное место, не на схему
  else { [n.x, n.y] = freeSpot(cx - size[0] / 2, cy - size[1] / 2, size[0], size[1]); }
  let ax = cx, ay = cy;                                     // 18.12.2026 (тест 62): новый проект — в ряд проектов справа, а не посреди экрана под схемами
  if (type === 'biz' && !isNarrow()) { const bs = areaBoxes(); if (bs.length) { ax = Math.max(...bs.map(b => b.x2)) + TREE.M + TREE.PAD + 131; ay = TREE.Y + 95; } }
  if (type === 'biz') newBizArea(n, ax, ay, ax !== cx);                // у нового бизнеса сразу своя область
  BOARD.nodes.push(n);
  if (type === 'biz') BOARD.links.push([id, 'total']);
  persist(); render(); select({ kind: 'node', id }); showNode(id);
  if (type === 'biz') openDlg(id, 'edit', nodeEl(id));
  else if (type === 'metric') { const sl = fmtEl.querySelector('select[data-f="src"]'); sl && sl.focus({ preventScroll: true }); say('Новая цифра: выберите, что она показывает'); }
  else startText(id);
}
root.querySelectorAll('[data-add]').forEach(b => b.onclick = () => addNode(b.dataset.add));
// 18.12.2026: «＋ Фигура» открывает выбор формы (11 фигур); выбрали — фигура встаёт в схему выбранного или на доску
const figMenu = $('#figMenu'), tFig = $('#tFig');
figMenu.innerHTML = FIG_SHAPES.map(v => `<button type="button" role="menuitem" tabindex="-1" data-shape="${v}">${ICON[v]}<span>${SHAPE_NAME[v]}</span></button>`).join('');
function figMenuOpen(on, focus) {
  figMenu.hidden = !on; tFig.setAttribute('aria-expanded', on);
  if (!on) return;
  const r = tFig.getBoundingClientRect(), w = figMenu.offsetWidth, h = figMenu.offsetHeight;
  figMenu.style.left = clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8) + 'px';
  figMenu.style.top = Math.max(8, r.top - h - 8) + 'px';
  if (focus) figMenu.querySelector('button').focus();
}
tFig.onclick = () => figMenuOpen(figMenu.hidden, true);   // 18.12.2026 (a11y п. 2): фокус в меню при любом открытии; после мыши рамки нет (:focus-visible)
tFig.addEventListener('keydown', e => {                   // ↓ — первая фигура, ↑ — последняя (как у кнопки с меню)
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault(); figMenuOpen(true); const bs = figMenu.querySelectorAll('button'); bs[e.key === 'ArrowUp' ? bs.length - 1 : 0].focus();
});
figMenu.addEventListener('focusout', e => { const t = e.relatedTarget; if (t && !figMenu.contains(t) && t !== tFig) figMenuOpen(false); });   // (a11y п. 4)
figMenu.addEventListener('click', e => { const b = e.target.closest('[data-shape]'); if (!b) return; figMenuOpen(false); addNode('fig', b.dataset.shape); });
figMenu.addEventListener('keydown', e => {
  const bs = [...figMenu.querySelectorAll('button')], i = bs.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); figMenuOpen(false); tFig.focus(); return; }
  if (e.key === 'Tab') {                                   // 18.12.2026 (a11y п. 1): к соседу «＋ Фигура», а не за конец страницы
    e.preventDefault(); figMenuOpen(false);
    const tb = [...$('#tools').querySelectorAll('button:not([hidden])')], k = tb.indexOf(tFig);
    (tb[k + (e.shiftKey ? -1 : 1)] || tFig).focus(); return;
  }
  if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey) {   // (a11y п. 3) поиск по первой букве
    const c = e.key.toLowerCase(), n = bs.length;
    for (let d = 1; d <= n; d++) { const b = bs[(i + d) % n]; if (b.textContent.trim().toLowerCase().startsWith(c)) { b.focus(); break; } }
    return;
  }
  const j = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: bs.length - 1 }[e.key];   // (a11y п. 3) стрелки — по одному, по кругу
  if (j === undefined) return;
  e.preventDefault(); bs[(j + bs.length) % bs.length].focus();
});
docOn('pointerdown', e => { if (!figMenu.hidden && !e.target.closest('#figMenu, #tFig')) figMenuOpen(false); }, true);
// 18.12.2026: на телефоне доска стоит столбиком, а x/y элемента — места на компьютере. Свободное место ищем по широкой
// раскладке: карточки по x/y, под каждой — её схема (даже свёрнутая: на компьютере её могут открыть)
function wideRects() {
  const rs = [];
  for (const n of BOARD.nodes) {
    if (isBlk(n) || !Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
    const el = nodeEl(n.id), w = el ? el.offsetWidth : 262, h = el ? el.offsetHeight : 190, gap = n.sgap ?? GAP;
    rs.push({ x: n.x, y: n.y, w, h });
    const up = n.type === 'total', ax = n.x + w / 2, ay = up ? n.y : n.y + h; let yy = gap;
    for (const b of blocksOf(n.id)) {
      const [bw, bh] = blkSize(b);
      if (b.dx != null) rs.push({ x: ax + b.dx, y: ay + b.dy, w: bw, h: bh });
      else { rs.push({ x: ax - bw / 2, y: up ? ay - yy - bh : ay + yy, w: bw, h: bh }); yy += bh + gap; }
    }
  }
  return rs;
}
function wideSpot(x, y, w, h) {
  const rs = wideRects(), gap = 28;
  const busy = (px, py) => rs.some(r => px < r.x + r.w + gap && px + w + gap > r.x && py < r.y + r.h + gap && py + h + gap > r.y);
  for (let i = 0; i <= 60; i++) for (const [px, py] of [[x, y + i * 40], [x + i * 40, y]]) if (!busy(px, py)) return [Math.round(px), Math.round(py)];
  return [Math.round(x), Math.round(y)];
}

/* ═══════════════════ Окно настройки бизнеса (цифра, план, ответственный) ═══════════════════ */
// Окно только для настройки. Схема бизнеса открывается прямо на доске (ниже).
function placeDlg(fromEl) {
  const vw = innerWidth, vh = innerHeight;
  let l, t, w, h;
  if (vw < 760) { l = 0; t = 0; w = vw; h = vh; }
  else {
    const br = board.getBoundingClientRect();
    w = Math.min(br.width - 40, 640); h = Math.min(br.height - 32, 400);
    l = br.left + (br.width - w) / 2; t = br.top + Math.max(16, (br.height - h) / 2);
  }
  const s = dlg.style;
  s.setProperty('--dl', l + 'px'); s.setProperty('--dt', t + 'px'); s.setProperty('--dw', w + 'px'); s.setProperty('--dh', h + 'px');
  if (fromEl) originTo(fromEl);
}
function originTo(el) {
  if (!el) return;
  const r = el.getBoundingClientRect(), l = parseFloat(dlg.style.getPropertyValue('--dl')) || 0, t = parseFloat(dlg.style.getPropertyValue('--dt')) || 0;
  const w = parseFloat(dlg.style.getPropertyValue('--dw')) || innerWidth, h = parseFloat(dlg.style.getPropertyValue('--dh')) || innerHeight;
  dlg.style.setProperty('--ox', clamp(r.left + r.width / 2 - l, 0, w) + 'px');
  dlg.style.setProperty('--oy', clamp(r.top + r.height / 2 - t, 0, h) + 'px');
}
function openDlg(id, _mode, fromEl) {
  if (editingText) endText(true);
  dlgId = id; renderDlg();
  if (!dlg.open) { placeDlg(fromEl); dlg.showModal(); openedAt = performance.now(); }
  const h = $('#dlgTitle'); h && h.focus({ preventScroll: true });
  setTimeout(() => { const nm = $('#edForm [name=name]'), n = byId(id); if (nm && n && n._new) { nm.focus(); nm.select(); } }, 40);
  say(`${labelOf(byId(id))}: настройка`);
}
function closeDlg() {
  if (!dlg.open) return;
  originTo(nodeEl(dlgId));
  dlg.close();
}
const onDlgClose = () => {
  if (dead) return;
  const id = dlgId, n = id && byId(id);
  dlgId = null;
  if (n && n._new) {                                      // добавили бизнес и закрыли без «Сохранить» — не оставлять пустую карточку
    BOARD.nodes = BOARD.nodes.filter(x => x !== n); BOARD.links = BOARD.links.filter(l => l[0] !== id && l[1] !== id);
    takeArea(n);                                          // 18.12.2026: и его пустую область
    dropAdd(n);                                           // 18.12.2026: новое направление — и его схему; раздвинутые области — на места
    selected = null; persist(); render(); showFmt(); board.focus({ preventScroll: true });
    return toast(`${KIND(n).nw} не ${KIND(n).add}`);
  }
  render(); showFmt();                                    // несохранённое имя на карточке вернуть
  const back = id && nodeEl(id); back ? back.focus({ preventScroll: true }) : board.focus({ preventScroll: true });
};
dlg.addEventListener('close', onDlgClose);
dlg.addEventListener('cancel', () => originTo(nodeEl(dlgId)));
const outsideDlg = e => { const r = dlg.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
let downOnBackdrop = false;
dlg.addEventListener('pointerdown', e => { downOnBackdrop = e.target === dlg && outsideDlg(e); });
dlg.addEventListener('click', e => {
  if (e.target !== dlg || !outsideDlg(e) || !downOnBackdrop) return;
  if (performance.now() - openedAt < 450) return;
  closeDlg();
});
function renderDlg() {
  const n = byId(dlgId);
  dlg.style.setProperty('--c', (n && n.c) || '#7c9cf7');
  const [title, body] = editView(n);
  dlgIn.innerHTML = `<div class="dlg-top"><div class="grow"></div><button type="button" class="x" data-close aria-label="Закрыть окно">×</button></div>
    <div class="dlg-title">${title}</div>
    <div class="dlg-body" id="dlgBody"><div class="sh-in">${body}</div></div>`;
}
function editView(n) {
  const title = `<h2 id="dlgTitle" tabindex="-1"><i></i>${n._new ? KIND(n).nw : 'Настройка: ' + esc(labelOf(n))}</h2>`;
  const body = `<form class="edit-form" id="edForm">
    <label class="fld">Название<input name="name" value="${esc(n.name)}" required maxlength="40"></label>
    <label class="fld">Главная цифра — показывает<select name="src">${srcOptions({ src: n.src, kind: 'metric', of: null, card: n.id })}<optgroup label="Вручную"><option value="manual" ${n.src ? '' : 'selected'}>Вписывать руками</option></optgroup></select></label>
    <label class="fld" id="edFact" ${n.src ? 'hidden' : ''}>Цифра${(n.src && MET[n.src] ? MET[n.src].money : n.unit === 'money') ? ', с.' : ''}<input name="fact" type="number" inputmode="numeric"${(n.src && MET[n.src] ? MET[n.src].money : n.unit === 'money') ? ' class="sum-in"' : ''} value="${(n.src && MET[n.src] ? MET[n.src].v[n.id] : n.fact) ?? ''}" placeholder="нет"></label>
    <label class="fld">План<input name="plan" type="number" min="0" inputmode="numeric"${(n.src && MET[n.src] ? MET[n.src].money : n.unit === 'money') ? ' class="sum-in"' : ''} value="${n.plan ?? ''}"></label>
    <label class="fld">Ответственный<select name="owner"><option value="">Не назначен</option>${PEOPLE.map(p => `<option value="${esc(p.id)}" ${p.id === n.owner || p.name === n.owner ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
    <div class="acts"><button type="submit" class="btn primary">Сохранить</button><button type="button" class="btn ghost" data-del>${delWord(n)}</button></div>
  </form>`;
  return [title, body];
}
dlgIn.addEventListener('click', e => {
  if (e.target.closest('[data-close]')) return closeDlg();
  if (e.target.closest('[data-del]')) { const id = dlgId; closeDlg(); return setTimeout(() => deleteNode(id), reduce ? 0 : 220); }
});
dlgIn.addEventListener('submit', e => { e.preventDefault(); if (e.target.id === 'edForm') saveEdit(); });
dlgIn.addEventListener('input', e => {
  if (e.target.name !== 'name' || !e.target.closest('#edForm')) return;
  const el = nodeEl(dlgId), nm = el && el.querySelector('.nm'); if (nm) nm.textContent = e.target.value || '…';
});
function saveEdit() {
  const f = $('#edForm'); if (!f.reportValidity()) return;
  const n = byId(dlgId), roll0 = n.roll ? [n.src, n.plan] : null;   // 18.12.2026: сумма направлений — пока цифру и план не меняли руками
  renameArea(n, f.elements.name.value.trim() || n.name);   // 18.12.2026: заголовок области — за названием бизнеса
  n.name = f.elements.name.value.trim() || n.name; n.full = labelOf(n);
  const lp0 = n.plan, pl = f.elements.plan.value; n.plan = pl === '' ? null : +pl;
  if (n.livePlan && n.plan !== lp0) n.livePlan = false;   // 18.12.2026: план вписали руками — дальше не берём его из «Финансов»
  n.owner = f.elements.owner.value || null;
  const sv = f.elements.src.value;                       // своя цифра — подпись на карточке остаётся прежней
  if (sv.startsWith('m:') && MET[sv.slice(2)]) { if (sv.slice(2) !== n.src) { n.src = sv.slice(2); n.lab = n.src === 'cl.tag' ? tagLabel(n.id) : MET[n.src].t; } srcFact(n); }
  else {                                                 // 18.12.2026: «Вписывать руками» — src: null (переживает перезагрузку), число из поля «Цифра», единицы — как были
    srcFact(n); n.src = null;
    const fv = f.elements.fact.value; n.fact = fv === '' || !Number.isFinite(+fv) ? null : +fv;
  }
  if (roll0 && (n.src !== roll0[0] || n.plan !== roll0[1])) n.roll = false;
  const isNew = !!n._new;
  delete n._new; persist(); closeDlg();
  if (isNew && (n.proj || n.parent)) addedToast(n); else toast('<span class="ok">✓</span> Сохранено');   // 18.12.2026: новое — с «Вернуть»
}
// 18.12.2026: поле «Цифра» — только когда выбрано «Вписывать руками»
dlgIn.addEventListener('change', e => { if (e.target.name === 'src' && e.target.closest('#edForm')) { const fl = $('#edFact'); if (fl) fl.hidden = e.target.value !== 'manual'; } });

/* ═══════════════════ Схема бизнеса на доске: блоки ═══════════════════ */
// Владелец 18.12.2026: схема открывается на самой доске под карточкой и соединена линией. Открытых может быть
// несколько, каждая сворачивается только по нажатию. Вечером 18.12: схема не связана с «Игрой», цифры берутся
// из разделов CRM. Каждый блок схемы — элемент доски: двигать, менять расстояние, цвет, форму и текст,
// добавлять и удалять.
const openSubs = new Set(), subPer = {}, subPick = {};      // subPick[бизнес] = { id: раскрытый блок, row?: строка денег }
let taskFor = null;                                       // форма задачи: { id: блок, of, key, text, owner, due, from }
try {                                                    // сохранённое проверяем: мусор в localStorage не должен ломать доску
  const u = JSON.parse(localStorage.getItem(UI_KEY) || 'null');
  if (u && Array.isArray(u.open)) u.open.forEach(id => { if (typeof id === 'string') openSubs.add(id); });
  if (u && u.per && typeof u.per === 'object' && !Array.isArray(u.per)) for (const [id, v] of Object.entries(u.per)) if (['m', 'q', 'y'].includes(v)) subPer[id] = v;
} catch {}
const persistUi = () => { try { localStorage.setItem(UI_KEY, JSON.stringify({ ...uiKeep(), open: [...openSubs], per: subPer })); } catch {} };
// 18.12.2026: в UI_KEY хранится ещё «карта доски» (map) — при записи открытых схем другие поля не теряем
function uiKeep() { try { const u = JSON.parse(localStorage.getItem(UI_KEY) || 'null'); return u && typeof u === 'object' && !Array.isArray(u) ? u : {}; } catch { return {}; } }
const subsEl = nodesEl;                                  // блоки схемы живут в #nodes сразу за своей карточкой: Tab идёт в схему
const blocksOf = id => BOARD.nodes.filter(n => n.of === id);
const blkEls = id => [...nodesEl.querySelectorAll(`.node[data-of="${CSS.escape(id)}"]:not(.b-out)`)];
const subEl = id => blkEls(id)[0] || null;
function subRect(id) {                                    // общий прямоугольник открытой схемы
  const rs = blkEls(id).map(el => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }));
  if (!rs.length) return null;
  const x1 = Math.min(...rs.map(r => r.x)), y1 = Math.min(...rs.map(r => r.y)), x2 = Math.max(...rs.map(r => r.x + r.w)), y2 = Math.max(...rs.map(r => r.y + r.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
const perOf = id => subPer[id] || 'q';
const perLabelOf = id => (PERIODS.find(p => p[0] === perOf(id)) || [])[2];
let SHORT = shortOf(MONTH);
const hasSub = n => !!n && ((n.type === 'biz' && !n.proj) || n.type === 'total');   // 18.12.2026: у проекта своей схемы нет — схемы у направлений
const schemeColor = id => { const p = byId(id); return (p && (p.sc || p.c)) || '#7c9cf7'; };
const chev = '<span class="chev" aria-hidden="true"></span>';
// В режиме правки блок — один элемент: кнопки внутри становятся простым текстом (нажатие выбирает блок)
const ro = h => h.replace(/<button\b([^>]*)>/g, (m, a) => `<span${a.replace(/\s(?:type|aria-expanded|aria-controls|aria-label|title)="[^"]*"/g, '').replace(/\saria-pressed="/g, ' data-pressed="')}>`).replace(/<\/button>/g, '</span>');
const isBlk = n => !!n && !!n.of;                        // блок чьей-то схемы (не карточка на доске)
function cleanSubs() {                                   // после правок и загрузки: открыто только то, что есть
  let gone = false;
  for (const id of [...openSubs]) if (!hasSub(byId(id))) { openSubs.delete(id); delete subPer[id]; delete subPick[id]; gone = true; }
  if (gone) persistUi();
  for (const id of openSubs) ensureHead(id);
  for (const k of Object.keys(subPick)) if (subPick[k] && !byId(subPick[k].id)) subPick[k] = null;
  if (taskFor && (!byId(taskFor.id) || (taskFor.of && !openSubs.has(taskFor.of)))) taskFor = null;
}

/* Цифры блока */
const pickOf = n => subPick[n.of || '_'];
const isOpenBlk = n => { const p = pickOf(n); return !!p && p.id === n.id; };
const stepsOf = of => { const F = FUNNELS[of]; return F && F.steps ? F.steps[perOf(of)] : null; };
const stepVal = (of, i) => (stepsOf(of) || [])[i] || 0;
const metKey = n => n.of && n.of !== 'total' ? n.of : '_';   // у «Всё вместе» и на доске — цифра по всем бизнесам
function metVal(n) {                                     // null — в прототипе этой цифры нет
  const m = MET[n.src]; if (!m) return null;
  // 18.12.2026: «Открытые задачи» — с сервера по id схемы или области (adapt.ts buildMet), как остальные цифры
  const v = m.v[metKey(n)]; return v == null ? null : v;
}
const metNum = n => { const m = MET[n.src] || {}, v = metVal(n); return v == null ? '—' : m.money ? money(v) : fmt(v) + (m.unit || ''); };
const planNum = n => (MET[n.src] || {}).money ? money(n.plan) : fmt(n.plan);
const planWord = n => (MET[n.src] || {}).less ? 'не больше' : 'из';   // расходы, просрочка — план «не больше»
const metShow = n => metNum(n) + (n.plan ? ` ${planWord(n)} ${planNum(n)}` : '');
function blkTitle(n) {
  if (n.text) return n.text;
  const p = byId(n.of);
  switch (n.kind) {
    case 'head': return n.of === 'total' ? `По направлениям за ${MONTH.nom}` : stepsOf(n.of) ? `Воронка ${perLabelOf(n.of)}` : HEAD_TITLE[n.of] || HEAD_TITLE[p && p.parent] || (p ? `Схема «${p.name}»` : 'Схема');   // 18.12.2026: у направления — как у проекта
    case 'step': return STEPS[n.i] || 'Шаг';
    case 'metric': { const m = MET[n.src]; if (!m) return 'Цифра'; return n.src === 'cl.tag' && p ? tagLabel(n.of) : n.src === 'sl.deals' && samadBase(n.src, n.of) ? samadDeals() : m.t; }
    case 'money': return `Деньги за ${MONTH.nom}`;
    case 'tasks': return 'Задачи';
    case 'res': return 'Итог воронки';
  }
  return 'Блок';
}
function blkAria(n, inGroup) {
  const t = blkTitle(n), p = n.of ? labelOf(byId(n.of)) : '', b = p ? p + ' — ' : '';   // 18.12.2026: чей блок — первым, в общем списке блоков иначе не понять
  if (n.kind === 'step' && inGroup) return `${b}Этап воронки «${t}»`;   // (a11y п. 7) в просмотре цифру и долю скажет кнопка шага — без повтора
  if (n.kind === 'step') { const c = convText(n); return `${b}Этап воронки «${t}»: ${fmt(stepVal(n.of, n.i))}${c ? ', ' + c : ''}`; }
  if (n.kind === 'metric') return `${b}Цифра «${t}»: ${metShow(n)}`;
  if (n.kind === 'head') return `${b}Начало схемы: ${t}`;
  return b + t;
}

/* Содержимое блоков */
const klist = (title, head, rows, empty) => `<div class="kl" role="table" aria-label="${title}"><div class="klh" role="row"><span role="columnheader">${title}</span><span role="columnheader">${head}</span></div>${rows.length
  ? rows.map(([a, b, c]) => `<div class="klr" role="row"><span role="cell">${a}${c ? `<small>${c}</small>` : ''}</span><span role="cell" class="num">${b}</span></div>`).join('')
  : `<div class="klr empty" role="row"><span role="cell">${empty}</span></div>`}</div>`;
const ZAYAV = v => { const a = v % 10, b = v % 100; return a === 1 && b !== 11 ? 'заявка' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'заявки' : 'заявок'; };
// 18.12.2026 (a11y п. 6): в заголовках блоков — скрытое имя бизнеса, чтобы в списке заголовков чтеца было понятно, чья схема
const srName = of => { const p = byId(of); return p ? `<span class="sr">${esc(labelOf(p))}. </span>` : ''; };
function headInner(n) {
  const of = n.of, p = byId(of), steps = stepsOf(of);
  // 18.12.2026 (критика п. 6): кнопки «−» в заголовке нет — свернуть схему можно карточкой бизнеса и «Свернуть все»
  let body = '';
  if (of === 'total') body = totalBody(p);
  else if (steps) {
    const F = FUNNELS[of], per = perOf(of);
    const nx = per === 'm' ? ['q', 'Показать 3 месяца'] : per === 'q' ? ['y', 'Показать год'] : null;
    // 18.12.2026 (a11y п. 12): имя кнопки периода — видимая надпись (без aria-label); пояснение — нейтральное (критика п. 11)
    body = `<div class="seg" role="group" aria-label="Период воронки">${PERIODS.map(([k]) => `<button type="button" class="sg" data-period="${k}" aria-pressed="${k === per}">${SHORT[k]}</button>`).join('')}</div>`
      + (steps[0] === 0 ? `<div class="note-box sm"><span>${per === 'm' ? 'В ' + MONTH.prep : 'За этот период'} новых заявок нет.</span>${nx ? `<button type="button" class="btn sm" data-period="${nx[0]}">${nx[1]}</button>` : ''}</div>`
        : F.warn ? `<div class="note-box sm info"><span>${esc(F.warn)}</span></div>` : '');
  } else {
    const empty = blocksOf(of).length < 2;
    const line = empty ? 'Схема пока пустая: добавьте цифры из CRM, фигуры и заметки.' : HEAD_LINE[of] || HEAD_LINE[p && p.parent] || '';
    body = (line ? `<p class="ksub">${esc(line)}</p>` : '') + (empty ? '<button type="button" class="btn primary sm" data-setup>Добавить цифру из CRM</button>' : '');
  }
  const own = p && of !== 'total' ? personName(PEOPLE, p.owner) : '';   // 18.12.2026: ответственный хранится по id
  if (own) body += `<p class="ksub own">Ответственный — ${esc(own)}</p>`;
  return `<div class="kh"><h2 class="kh-t">${srName(of)}<span class="txt">${esc(blkTitle(n))}</span></h2></div>${body}`;
}
function periodSay(of) {                                  // 18.12.2026 (a11y п. 12): сменили период — объявить итог воронки
  const s = stepsOf(of); if (!s) return;
  say(`${labelOf(byId(of))}, ${perLabelOf(of)}: заявок ${fmt(s[0])}, стали клиентами ${fmt(s[s.length - 1])}`);
}
// 18.12.2026: «Всё вместе» — получено по направлениям и кого ждём, из «Финансов» за месяц (adapt.ts totalView)
const totalBody = p => {
  const tv = LIVE.totalView, due = tv.due.filter(d => byId(d.goto));
  return `<div class="ksub">Получено</div>
    ${klist('Направление', 'получено', tv.got.map(([a, v]) => [esc(a), money(v)]), 'Пока ничего не получено')}
    <div class="ksub">Ждём ещё ${money(p.waiting)}</div>
    ${due.length ? `<div class="mrows">${due.map(d => `<button type="button" class="mrow ${d.tone}" data-goto="${esc(d.goto)}"><i></i><b>${esc(d.name)}</b><span class="v num">${money(d.amount)}</span><span class="s">${esc(d.sub)} · к схеме ↓</span></button>`).join('')}</div>` : ''}`;
};
// Шаги воронки по связям (18.12.2026): следующий — куда ведёт связь шаг → шаг, иначе следующий по порядку; доля — сколько дошло из прошлого шага
function nextStep(n) {
  const nb = BOARD.links.filter(l => l[0] === n.id).map(l => byId(l[1])).find(b => b && b.kind === 'step' && b.of === n.of);
  if (nb) return { id: nb.id, name: blkTitle(nb), v: stepVal(n.of, nb.i) };
  return n.i < STEPS.length - 1 ? { id: null, name: STEPS[n.i + 1], v: stepVal(n.of, n.i + 1) } : null;
}
function convOf(n) {
  if (!n || n.kind !== 'step' || !stepsOf(n.of)) return null;
  const w = worstLink(n.of), wa = w && w.endsWith('>' + n.id) ? byId(w.split('>')[0]) : null;   // 18.12.2026 (a11y п. 7): узкое место — по той же связи
  const pa = wa || BOARD.links.filter(l => l[1] === n.id).map(l => byId(l[0])).find(a => a && a.kind === 'step' && a.of === n.of);
  const i = pa ? pa.i : n.i - 1; if (i < 0) return null;
  const va = stepVal(n.of, i); return va ? { pct: Math.round(stepVal(n.of, n.i) / va * 100), drop: isDropStep(n), from: pa ? blkTitle(pa) : STEPS[i] } : null;
}
const convText = n => { const c = convOf(n); return c ? `от «${c.from}» дошли ${c.pct}%${c.drop ? ' — узкое место' : ''}` : ''; };
function stepInner(n) {
  const of = n.of, steps = stepsOf(of) || [], v = stepVal(of, n.i), max = Math.max(1, ...steps), open = isOpenBlk(n), did = `kd-${n.id}`, cv = convText(n);
  return `<button type="button" class="kstep" data-step aria-expanded="${open}" aria-controls="${esc(did)}"><span class="nm"><span class="txt">${esc(blkTitle(n))}</span></span><span class="track">${v ? `<i style="--w:${Math.max(4, v / max * 100)}%"></i>` : '<i class="zero"></i>'}</span><span class="n num">${fmt(v)}</span>${chev}${isDropStep(n) ? '<small class="drop" aria-hidden="true">узкое место</small>' : ''}${cv ? `<span class="sr">, ${esc(cv)}</span>` : isDropStep(n) ? '<span class="sr">, узкое место</span>' : ''}</button>
    ${open ? `<div class="kdet" id="${esc(did)}">${stepDetail(n)}</div>` : ''}`;
}
function stepDetail(n) {
  const of = n.of, v = stepVal(of, n.i), nv = n.i < STEPS.length - 1 ? stepVal(of, n.i + 1) : null;
  if (!stepsOf(of)) return `<p class="ksub">Этапы «Продаж» по этому бизнесу пока не отмечают.</p>${kacts(n, 'step', 'Дать задачу', 'Открыть в «Продажах»', 'Продажи')}`;
  const nx = nextStep(n), pc = nx && v ? ` (${Math.round(nx.v / v * 100)}%)` : '', dr = nx && nx.id && isDropStep(byId(nx.id)) ? ' — узкое место' : '';   // 18.12.2026: доля и узкое место
  const line = n.i === STEPS.length - 1 ? `Стали клиентами ${perLabelOf(of)} — ${fmt(v)}`
    : `Этап «${esc(blkTitle(n))}» ${perLabelOf(of)} — ${fmt(v)} ${ZAYAV(v)}${nx ? `, до «${esc(nx.name)}» — ${fmt(nx.v)}${pc}${dr}` : ''}`;
  return `<p class="ksub">${line}.</p>${kacts(n, 'step', 'Дать задачу', 'Открыть в «Продажах»', 'Продажи')}`;
}
function metricInner(n) {
  const m = MET[n.src] || { t: 'Цифра', from: 'CRM', v: {} }, v = metVal(n), open = isOpenBlk(n), did = `kd-${n.id}`, from = metFrom(n);
  const what = n.src === 'sl.deals' && samadBase(n.src, n.of) ? `${samadDeals()} — клиенты «Базы Samad» на этапе «Выиграно», за всё время` : m.t;
  const about = v == null ? `Этой цифры пока нет — она придёт ${fromSec(from)}.` : `${esc(what)} — ${metNum(n)}${n.plan ? `, план — ${planWord(n) === 'из' ? '' : 'не больше '}${planNum(n)}` : ''}. Цифра ${fromSec(from)}.`;
  return `<button type="button" class="kstep met" data-step aria-expanded="${open}" aria-controls="${esc(did)}"><span class="nm"><span class="txt">${esc(blkTitle(n))}</span><small>${fromSec(from)}</small></span><span class="n num">${metNum(n)}${n.plan ? `<small> ${planWord(n)} ${planNum(n)}</small>` : ''}</span>${chev}</button>
    ${n.plan && v != null && !m.less ? `<span class="mbar"><i style="width:${pct(v, n.plan)}%"></i></span>` : ''}
    ${open ? `<div class="kdet" id="${esc(did)}"><p class="ksub">${about}</p>${kacts(n, 'metric', 'Дать задачу', `Открыть ${inSec(from)}`, from)}</div>` : ''}`;
}
function resInner(n) {
  const of = n.of, F = FUNNELS[of], steps = stepsOf(of), title = `<h3 class="kt">${srName(of)}<span class="txt">${esc(blkTitle(n))}</span></h3>`;   // 18.12.2026 (a11y п. 6): чья схема
  if (!steps) return `<div class="rsum">${title}<span>Итог считается по этапам «Продаж»: у этого бизнеса их пока нет.</span></div>`;
  const per = perOf(of), first = steps[0], last = steps[steps.length - 1], open = isOpenBlk(n), rid = `kr-${n.id}`;
  return `<div class="rsum">${title}${F.warn || !first ? '' : `<span>Из заявки в клиента <b>${Math.round(last / first * 100)}%</b></span>`}${F.got[per] ? `<span>Получено ${perLabelOf(of)} <b class="g">${money(F.got[per])}</b></span>` : ''}${F.clients.map(([a, b]) => `<span><b>${esc(a)}</b> ${esc(b)}</span>`).join('')}</div>
    <button type="button" class="rbtn" data-res aria-expanded="${open}" aria-controls="${esc(rid)}">Кто ведёт, откуда, отказы${chev}</button>
    ${open ? `<div class="kdet" id="${esc(rid)}">${resDetail(n)}</div>` : ''}`;
}
function resDetail(n) {
  const of = n.of, F = FUNNELS[of], per = perOf(of);
  const none = !(F.steps[per] || [])[0], emp = none ? `${perLabelOf(of)[0].toUpperCase() + perLabelOf(of).slice(1)} заявок нет` : 'Не указан ни у одной заявки — отметьте в «Продажах»';
  return `${klist('Кто ведёт', 'заявок → клиентов', (F.who[per] || []).map(([nm, l, w, rec]) => [esc(nm), `${fmt(l)} → ${fmt(w)}`, `получено ${money(rec)}`]), emp)}
    ${klist('Откуда', 'заявок → клиентов', (F.from[per] || []).map(([s, l, w]) => [esc(s), `${fmt(l)} → ${fmt(w)}`]), emp)}
    ${klist('Почему отказались', 'заявок', (F.lost[per] || []).map(([s, c]) => [esc(s), fmt(c)]), 'Отказов не отмечено')}
    <div class="kacts"><button type="button" class="btn sm" data-open-crm="Продажи">Открыть в «Продажах»</button></div>`;
}
function moneyInner(n) {
  const of = n.of, F = FUNNELS[of], M = F && F.money, pk = pickOf(n), title = `${srName(of)}<span class="txt">${esc(blkTitle(n))}</span>`;   // 18.12.2026 (a11y п. 6): чья схема
  if (!M) return `<h3 class="kt">${title}</h3><p class="ksub">${byId(of) ? `«${esc(byId(of).name)}»: о` : 'О'}плат в «Финансах» пока нет.</p>`;
  return `<h3 class="kt">${title} <small>из «Финансов»</small></h3>
    <div class="ksub">Приносит</div><div class="kin num">${money(M.in)}<small>из ${money(M.plan)}</small></div>
    <div class="pbar"><i style="width:${pct(M.in, M.plan)}%"></i></div>
    <div class="ksub">Не приносит</div>
    <div class="mrows">${M.rows.map(r => {
      const open = !!(pk && pk.id === n.id && pk.row === r.id), did = `km-${n.id}-${r.id}`;
      return `<button type="button" class="mrow ${r.tone}" data-money="${esc(r.id)}" aria-expanded="${open}" aria-controls="${esc(did)}"><i></i><b>${esc(r.t)}</b><span class="v num">${esc(r.v)}</span><span class="s">${esc(r.s)}</span></button>${open ? `<div class="kdet" id="${esc(did)}">${moneyDetail(n, r)}</div>` : ''}`;
    }).join('')}</div>`;
}
function moneyDetail(n, r) {
  const k = 'money:' + r.id, formHere = taskFor && taskFor.id === n.id && taskFor.key === k;
  const list = r.list ? `<div class="klist">${r.list.map(([nm, v, m], i) => `<div class="kli"><span><b>${esc(nm)}</b><small>${esc(m)}</small></span><span class="v num">${esc(v)}</span>${formHere ? '' : `<button type="button" class="btn sm" data-task-one="${i}" aria-label="Дать задачу: ${esc(nm)}">Дать задачу</button>`}</div>`).join('')}</div>` : '';
  return list + kacts(n, k, r.list ? 'Дать задачу по всем' : 'Дать задачу', 'Открыть в «Финансах»', 'Финансы → Доход');
}
function tasksInner(n) {
  const of = n.of, list = TASKS[of] || [], p = byId(of);
  return `<h3 class="kt">${srName(of)}<span class="txt">${esc(blkTitle(n))}</span></h3>
    ${list.length ? `<div class="klist">${list.slice(-4).reverse().map(([who, what, due, done]) => `<div class="kli"><span><b>${esc(who)}</b><small>${esc(what)}</small></span><span class="v">${done ? esc(due) : `срок — ${esc(due)}`}</span></div>`).join('')}</div>`
      : `<p class="ksub">${p ? `«${esc(p.name)}»: о` : 'О'}тсюда задач ещё не давали. Новая задача появится здесь и в «Задачах».</p>`}
    ${kacts(n, 'tasks', 'Дать задачу', 'Открыть в «Задачах»', 'Задачи')}`;
}
function kacts(n, key, taskLabel, crmLabel, crm) {
  // пока форма открыта, кнопки над ней прячем — не две синие кнопки подряд
  if (taskFor && taskFor.id === n.id && taskFor.key === key) return taskFormHTML();
  return `<div class="kacts"><button type="button" class="btn primary sm" data-task-all="${esc(key)}">${taskLabel}</button><button type="button" class="btn sm" data-open-crm="${esc(crm)}">${crmLabel}</button></div>`;
}
function taskFormHTML() {
  const t = taskFor;
  return `<form class="task" id="taskForm" aria-label="Новая задача">
    <label class="fld">Кому<select name="who" required><option value="" disabled ${t.owner ? '' : 'selected'}>Выберите сотрудника</option>${PEOPLE.map(p => `<option value="${esc(p.id)}" ${p.id === t.owner || p.name === t.owner ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
    <label class="fld">Что сделать<textarea name="what" required rows="3">${esc(t.text)}</textarea></label>
    <fieldset class="chips"><legend>Срок</legend>
      ${[['сегодня', 'Сегодня'], ['завтра', 'Завтра'], ['до пятницы', 'До пятницы']].map(([v, l]) => `<label><input type="radio" name="due" value="${v}" ${(t.due || 'завтра') === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}
    </fieldset>
    <div class="row"><button type="submit" class="btn primary sm"${taskBusy ? ' disabled' : ''}>${taskBusy ? 'Отправляю…' : 'Дать задачу'}</button><button type="button" class="btn ghost sm" data-cancel>Отмена</button></div>
  </form>`;
}
const BLK_INNER = { head: headInner, step: stepInner, metric: metricInner, res: resInner, money: moneyInner, tasks: tasksInner };
function blkHTML(n) {
  const shape = n.shape || 'round', fill = n.fill || 'outline', open = !edit && (isOpenBlk(n) || !!(taskFor && taskFor.id === n.id));
  const cls = `node blk k-${n.kind} shape-${shape} fill-${fill}${open ? ' open' : ''}${n.of === 'total' && n.kind === 'head' ? ' wide' : ''}`;
  const col = n.c || (n.of ? schemeColor(n.of) : '#7c9cf7');
  const attrs = `data-id="${esc(n.id)}"${n.of ? ` data-of="${esc(n.of)}"` : ''}${n.kind === 'head' && n.of ? ` id="sub-${esc(n.of)}"` : ''} style="--c:${col}"`;
  const inner = (BLK_INNER[n.kind] || (() => ''))(n);
  return edit ? `<div class="${cls}" ${attrs} role="button" tabindex="0" aria-label="${esc(blkAria(n))}. Выбрать для оформления">${ro(inner)}</div>`
    : `<div class="${cls}" ${attrs} role="group" aria-label="${esc(blkAria(n, true))}">${inner}</div>`;
}

/* Перерисовка: одна карточка или блок — фокус остаётся на той же кнопке или в том же поле */
const FOCUS_KEYS = ['data-step', 'data-money', 'data-res', 'data-period', 'data-task-all', 'data-task-one', 'data-collapse', 'data-goto', 'data-open-crm', 'data-setup', 'data-dirs'];
function grabFocus(root) {
  const a = document.activeElement; if (!a || !root || !root.contains(a)) return null;
  const nd = a.closest('.node'); if (!nd) return null;
  if (nd === a) return { id: nd.dataset.id, self: true };
  const g = { id: nd.dataset.id, k: FOCUS_KEYS.find(x => a.hasAttribute(x)) };
  if (g.k) g.v = a.getAttribute(g.k);
  if (a.name && a.closest('#taskForm')) { g.name = a.name; g.value = a.value; try { g.s = a.selectionStart; g.e = a.selectionEnd; } catch {} }
  return g.k || g.name ? g : null;
}
function restoreFocus(g) {
  if (!g) return; const el = nodeEl(g.id); if (!el) return;
  if (g.self) return el.focus({ preventScroll: true });
  let x = null;
  if (g.k) x = el.querySelector(`[${g.k}="${CSS.escape(g.v)}"]`);
  else { const f = el.querySelector('#taskForm'); x = f && (g.name === 'due' ? f.querySelector(`input[name="due"][value="${CSS.escape(g.value)}"]`) : f.elements[g.name]); }
  if (x) { x.focus({ preventScroll: true }); if (g.s != null) try { x.setSelectionRange(g.s, g.e); } catch {} }
}
function renderNode(id) {
  const old = nodeEl(id), n = byId(id); if (!old || !n) return null;
  const g = grabFocus(old), tmp = document.createElement('div'); tmp.innerHTML = nodeHTML(n);
  const el = tmp.firstElementChild; el.style.left = old.style.left; el.style.top = old.style.top;
  old.replaceWith(el); restoreFocus(g);
  if (n.type === 'fig') fitShape(el);                     // 18.12.2026 (тест 56б): новая подпись — фигура снова по тексту
  if (edit) markSel();
  return el;
}
const renderScheme = of => blocksOf(of).forEach(b => renderNode(b.id));

/* Места блоков: столбик под карточкой, пока владелец сам не передвинул; потом — где поставил */
const GAP = 28;
const blkGap = (p, a, b) => (p.sgap ?? GAP) + (a && b && a.kind === 'step' && b.kind === 'step' ? 14 : 0);
function anchorOf(of) {
  const r = rectOf(of), p = byId(of); if (!r || !p) return null;
  const up = p.type === 'total' && !isNarrow();            // «Всё вместе» на широком экране раскрывается вверх
  return { x: r.x + r.w / 2, y: up ? r.y : r.y + r.h, up };
}
function materialize(of, a) {                             // первое ручное движение: все блоки схемы запоминают свои места
  if (!a) return;
  for (const b of blocksOf(of)) if (b.dx == null) { b.dx = Math.round((b._ax ?? a.x) - a.x); b.dy = Math.round((b._ay ?? a.y) - (b._push || 0) - a.y); }
}
function placeBlocks() {
  if (isNarrow()) {                                        // телефон: места посчитал columnLayout
    for (const id of openSubs) for (const b of blocksOf(id)) { const el = nodeEl(b.id); if (el) { el.style.left = b._x + 'px'; el.style.top = b._y + 'px'; } }
    return;
  }
  for (const id of openSubs) {
    const p = byId(id), a = anchorOf(id); if (!p || !a) continue;
    const bs = blocksOf(id).map(b => ({ b, el: nodeEl(b.id) })).filter(x => x.el);
    const auto = bs.filter(x => x.b.dx == null);
    if (a.up) { let y = a.y - (p.sgap ?? GAP); auto.forEach((x, j) => { x.bx = a.x - x.el.offsetWidth / 2; x.by = y - x.el.offsetHeight; y = x.by - blkGap(p, x.b, auto[j + 1] && auto[j + 1].b); }); }
    else { let y = a.y + (p.sgap ?? GAP); auto.forEach((x, j) => { x.bx = a.x - x.el.offsetWidth / 2; x.by = y; y += x.el.offsetHeight + blkGap(p, x.b, auto[j + 1] && auto[j + 1].b); }); }
    for (const x of bs) { x.b._push = 0; if (x.b.dx != null) { x.bx = a.x + x.b.dx; x.by = a.y + x.b.dy; } }
    // раскрытый блок (подробности, форма задачи) раздвигает блоки ниже — при ручной расстановке
    const grown = new Set([subPick[id] && subPick[id].id, taskFor && taskFor.of === id && taskFor.id].filter(Boolean));
    for (const e of bs) {
      if (!grown.has(e.b.id) || e.b.dx == null) continue;
      const extra = e.el.offsetHeight - (e.b._h0 || e.el.offsetHeight); if (extra <= 0) continue;
      for (const x of bs) if (x !== e && x.b.dx != null && x.by > e.by + 4 && x.bx < e.bx + e.el.offsetWidth && x.bx + x.el.offsetWidth > e.bx) { x.by += extra; x.b._push += extra; }
    }
    for (const x of bs) {
      if (!grown.has(x.b.id)) x.b._h0 = x.el.offsetHeight;
      x.b._ax = Math.round(x.bx); x.b._ay = Math.round(x.by);
      x.el.style.left = x.b._ax + 'px'; x.el.style.top = x.b._ay + 'px';
    }
  }
}
function ensureHead(id) {                                 // у каждой схемы есть начало — к нему идёт линия от карточки
  if (blocksOf(id).some(b => b.type === 'blk' && b.kind === 'head')) return;
  const h = { id: byId(`${id}~head`) ? `${id}~head${Date.now().toString(36)}` : `${id}~head`, type: 'blk', of: id, kind: 'head' };
  const i = BOARD.nodes.findIndex(n => n.of === id);
  i < 0 ? BOARD.nodes.push(h) : BOARD.nodes.splice(i, 0, h);
  BOARD.links.push([id, h.id]); persist();
}

/* Открыть и свернуть схему */
function markOpen(id) {
  const el = nodeEl(id); if (!el) return;
  const on = openSubs.has(id);
  if (!edit) el.setAttribute('aria-expanded', on);
  const go = el.querySelector('.go'); if (go) go.textContent = on ? 'Свернуть схему' : 'Открыть схему';
  const t = el.querySelector('.tog'); if (t) t.textContent = on ? '−' : '+';
}
function updateCollapseAll() {
  const b = $('#collapseAll'); if (!b) return;
  const seen = [...openSubs].filter(id => !dirHidden(byId(id))).length;   // 18.12.2026: схемы у свёрнутых направлений не считаем — их не видно
  b.hidden = !seen; b.textContent = `Свернуть все (${seen})`;
  // Плашка «Прототип» закрывала карточки, когда доска сдвинута к открытой схеме
  $('.work')?.classList.toggle('has-subs', openSubs.size > 0);
}
function toggleSub(id, on) {
  const n = byId(id); if (!hasSub(n)) return;
  if (on === undefined) on = !openSubs.has(id);
  if (on && dirHidden(n)) setDirs(n.parent, true, true);  // 18.12.2026: направление свёрнуто в проекте — сначала показать направления
  if (on && openSubs.has(id) && subEl(id)) return revealSub(id);
  if (!on && !openSubs.has(id)) return;
  if (on) {
    openSubs.add(id); ensureHead(id);
    nodesEl.querySelectorAll(`.node.b-out[data-of="${CSS.escape(id)}"]`).forEach(x => x.remove());
    const card = nodeEl(id);
    if (card) card.insertAdjacentHTML('afterend', blocksOf(id).map(nodeHTML).join(''));
    blkEls(id).forEach((el, i) => { el.style.setProperty('--d', i); if (!reduce) el.classList.add('b-in'); });
    if (edit) markSel();
    relayout(); revealSub(id);
  } else {
    openSubs.delete(id); subPick[id] = null;
    if (taskFor && taskFor.of === id) taskFor = null;
    if (linking && byId(linking) && byId(linking).of === id) setLink(true);
    if (selected && selected.kind === 'node' && byId(selected.id) && byId(selected.id).of === id) { selected = null; showFmt(); }
    const els = blkEls(id);
    if (els.some(x => x.contains(document.activeElement))) (nodeEl(id) || board).focus({ preventScroll: true });
    els.forEach(x => { if (reduce) x.remove(); else { x.classList.add('b-out'); x.inert = true; } });
    // 18.12.2026 (логика п. 1): уходящие блоки убираем вместе и перерисовываем связи — иначе линии висят в воздухе
    if (!reduce && els.length) setTimeout(() => { els.forEach(x => x.remove()); if (!openSubs.has(id)) drawWires(); }, 200);
    relayout();
  }
  persistUi(); markOpen(id); updateCollapseAll(); if (edit) showFmt();
  say(`${labelOf(n)}: схема ${on ? 'открыта' : 'свёрнута'}`);
}
// Пересчитать места: телефонный столбик, блоки под карточками, рамки, связи
// 18.12.2026 (тест 56б): у ромба, треугольника, шестиугольника, стрелки, цилиндра и звезды текст стоит в узкой части контура —
// длинная подпись выходила за него. Фигура вытягивается по высоте: [наименьшая высота, доля высоты под текст, отступ сверху и снизу — доли высоты]
const SH_FIT = { diamond: [140, .41], triangle: [170, .4, .5, .06], hexagon: [124, .7], arrow: [110, .46], cylinder: [150, .6, .24, .1], star: [210, .36, .38, .22] };
function fitShape(el) {
  const k = [...el.classList].find(c => c.startsWith('shape-')), f = k && SH_FIT[k.slice(6)], t = el.querySelector('.txt'); if (!f || !t) return;
  const [minH, share, pt, pb] = f;
  el.style.height = '';
  const H = Math.max(minH, Math.ceil((t.offsetHeight + 8) / share));
  el.style.height = H > minH ? H + 'px' : '';
  if (pt != null) { el.style.paddingTop = Math.round(pt * H) + 'px'; el.style.paddingBottom = Math.round(pb * H) + 'px'; }
}
const fitShapes = () => nodesEl.querySelectorAll('.node.fig.svgsh').forEach(fitShape);
nodesEl.addEventListener('input', e => {                  // набирают подпись — фигура растёт сразу
  const el = e.target.closest && e.target.closest('.node.fig.svgsh'); if (!el) return;
  fitShape(el);
  if ((byId(el.dataset.id) || {}).of) relayout(); else { drawWires(); placeFmt(); }   // 18.12.2026 (ревью): в схеме — нижние блоки сдвигаются
});
function relayout() {
  fitShapes();
  if (isNarrow()) columnLayout();
  for (const n of BOARD.nodes) { if (isBlk(n)) continue; const el = nodeEl(n.id); if (!el) continue; const p = P(n); el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; }
  placeBlocks(); drawSections(); drawWires(); placeFmt();
}
// Показать открытую схему: доска едет так, чтобы карточка была сверху, а схема — сколько влезет
function revealSub(id) {
  if (touchZoomSub(id)) return;                           // 18.12.2026: пальцем при мелком масштабе — приблизить до 100%
  const r = rectOf(id), s = subRect(id); if (!r || !s) return;
  const k = view.k, bw = board.clientWidth, bh = board.clientHeight, top = 70, bottom = isNarrow() ? 16 : 90;
  const x1 = Math.min(r.x, s.x) * k + view.x, x2 = Math.max(r.x + r.w, s.x + s.w) * k + view.x;
  const y1 = Math.min(r.y, s.y) * k + view.y, y2 = Math.max(r.y + r.h, s.y + s.h) * k + view.y;
  let dx = 0, dy = 0;
  if (x1 < 8) dx = 8 - x1; else if (x2 > bw - 8) dx = -Math.min(x2 - (bw - 8), x1 - 8);
  if (y2 > bh - bottom) dy = -Math.min(y2 - (bh - bottom), y1 - top); else if (y1 < top) dy = top - y1;
  if (dx || dy) animateTo({ k, x: view.x + dx, y: view.y + dy }, 380);
}
function revealEl(el, minK) {
  if (!el) return;
  const br = board.getBoundingClientRect(), r = el.getBoundingClientRect(), top = br.top + 60, bot = br.bottom - (isNarrow() ? 16 : 80);
  if (minK && view.k < minK) {                            // приблизить до minK и поставить элемент в поле зрения
    const k = minK, wx = (r.left - br.left - view.x) / view.k, wy = (r.top - br.top - view.y) / view.k;
    const w = r.width / view.k * k, h = r.height / view.k * k, bh = br.height - (isNarrow() ? 16 : 80);
    const sx = Math.max(8, (br.width - w) / 2), sy = Math.max(60, Math.min((br.height - h) / 2, bh - h));
    return animateTo({ k, x: sx - wx * k, y: sy - wy * k }, 320);
  }
  let dx = 0, dy = 0;
  if (r.bottom > bot) dy = -Math.min(r.bottom - bot, r.top - top); else if (r.top < top) dy = top - r.top;
  if (r.left < br.left + 8) dx = br.left + 8 - r.left; else if (r.right > br.right - 8) dx = -(r.right - br.right + 8);
  if (dx || dy) animateTo({ k: view.k, x: view.x + dx, y: view.y + dy }, 300);
}

/* Задачи из схемы */
function openTaskIn(n, key, text, owner, from) {
  const prev = taskFor;
  taskFor = { id: n.id, of: n.of || null, key, text, owner: owner || null, from: from || null };
  if (prev && prev.id !== n.id && nodeEl(prev.id)) renderNode(prev.id);   // форма одна на всю доску
  const el = renderNode(n.id); relayout();
  const f = el && el.querySelector('#taskForm'); if (!f) return;
  (owner ? f.elements.what : f.elements.who).focus({ preventScroll: true });
  revealEl(f, 1);                                        // при мелком масштабе форму не прочитать — приблизить до 100%
}
function closeTask(refocus) {
  const t = taskFor; if (!t) return;
  taskFor = null; const el = renderNode(t.id); relayout();
  if (refocus && el) { const b = el.querySelector(t.from || `[data-task-all="${CSS.escape(t.key)}"]`); b && b.focus({ preventScroll: true }); }
}
$('#collapseAll').onclick = () => {
  const ids = [...openSubs]; ids.forEach(id => toggleSub(id, false));
  (nodeEl(ids[0]) || board).focus({ preventScroll: true }); say(`Свёрнуто схем: ${ids.length}`);
};
// Нажатия внутри блока (не в режиме правки)
function blkClick(e, n) {
  const t = e.target, of = n.of, key = of || '_', p = byId(of);
  if (t.closest('[data-collapse]')) return toggleSub(of, false);
  const go = t.closest('[data-goto]');
  if (go) {                                               // фокус — на карточку той схемы, куда перешли
    const to = go.dataset.goto, was = openSubs.has(to);
    const c = nodeEl(to); c && c.focus({ preventScroll: true });
    toggleSub(to, true); if (was) say(`${labelOf(byId(to))}: схема уже открыта`);
    return;
  }
  const per = t.closest('[data-period]');
  if (per) {
    subPer[of] = per.dataset.period; subPick[of] = null; if (taskFor && taskFor.of === of) taskFor = null;
    persistUi(); renderScheme(of); relayout();
    const b = nodeEl(n.id) && nodeEl(n.id).querySelector(`.seg [data-period="${subPer[of]}"]`); b && b.focus({ preventScroll: true });
    periodSay(of); return;
  }
  const st = t.closest('[data-step]'), mr = t.closest('[data-money]'), rs = t.closest('[data-res]');
  if (st || mr || rs) {
    const prev = subPick[key], next = { id: n.id, row: mr ? mr.dataset.money : null };
    const same = !!prev && prev.id === next.id && prev.row === next.row;
    subPick[key] = same ? null : next;
    if (taskFor && (taskFor.id === n.id || (prev && taskFor.id === prev.id))) taskFor = null;
    if (prev && prev.id !== n.id && nodeEl(prev.id)) renderNode(prev.id);
    const el = renderNode(n.id); relayout();
    if (!same && el) revealEl(el.querySelector('.kdet'));
    return;
  }
  if (t.closest('[data-setup]')) { setEdit(true); select({ kind: 'node', id: n.id }); return addNode('metric'); }
  const F = FUNNELS[of], pk = subPick[key], row = F && F.money && pk && pk.id === n.id ? F.money.rows.find(x => x.id === pk.row) : null;
  const one = t.closest('[data-task-one]');
  if (one && row && row.list) { const it = row.list[+one.dataset.taskOne]; return openTaskIn(n, 'money:' + row.id, row.task(it[0], it[1]), row.owner, `[data-task-one="${+one.dataset.taskOne}"]`); }
  if (t.closest('[data-task-all]')) {
    if (n.kind === 'money' && row) return openTaskIn(n, 'money:' + row.id, row.all, row.owner);
    if (n.kind === 'step') {                              // следующий шаг — по стрелке схемы, с подписью владельца
      const nb = BOARD.links.filter(l => l[0] === n.id).map(l => byId(l[1])).find(b => b && b.kind === 'step');
      return openTaskIn(n, 'step', nb ? `${blkTitle(n)} → ${blkTitle(nb)}: довести заявки` : `${blkTitle(n)}: проверить ${fmt(stepVal(of, n.i))} ${perLabelOf(of)}`, null);
    }
    if (n.kind === 'metric') { const m = MET[n.src] || {}, has = metVal(n) != null; return openTaskIn(n, 'metric', m.task ? `${m.task}${has ? ': ' + metNum(n) : ''}` : `${blkTitle(n)}${has ? ': ' + metShow(n) : ''} — поднять`, p && p.owner); }
    if (n.kind === 'tasks') return openTaskIn(n, 'tasks', '', p && p.owner);
  }
  if (t.closest('[data-cancel]')) return closeTask(true);
  const oc = t.closest('[data-open-crm]');
  if (oc) { try { if (opts.openCrm) opts.openCrm(oc.dataset.openCrm); } catch (e) { console.error(e); } return; }   // 18.12.2026: переход в раздел CRM
}
nodesEl.addEventListener('input', e => {                  // набранное в форме не теряется при перерисовке
  const f = e.target.closest('#taskForm'); if (!f || !taskFor || f.closest('.node').dataset.id !== taskFor.id) return;
  taskFor.text = f.elements.what.value; taskFor.owner = f.elements.who.value || null; taskFor.due = f.elements.due.value || 'завтра';
});
nodesEl.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target; if (f.id !== 'taskForm' || !f.reportValidity() || !taskFor || taskBusy) return;
  const who = f.elements.who.value, what = f.elements.what.value.trim(), due = f.elements.due.value, of = taskFor.of || '_';
  if (!what) { const t = f.elements.what; t.setCustomValidity('Напишите, что сделать'); t.reportValidity(); t.addEventListener('input', () => t.setCustomValidity(''), { once: true }); return; }
  // 18.12.2026: задача уходит в «Задачи» CRM (POST /api/schemes/tasks). Срок — дата по Душанбе. Не ушла — форма остаётся
  const tf = taskFor, whoName = personName(PEOPLE, who) || who, body = { scheme: of, key: tf.key || 'tasks', title: what, assigneeId: who, dueDate: dueDateFor(due) };
  const sb = f.querySelector('[type="submit"]');
  const busy = on => { taskBusy = on; const b = root.querySelector('#taskForm [type="submit"]'); if (b) { b.disabled = on; b.textContent = on ? 'Отправляю…' : 'Дать задачу'; } };
  const done = t => {
    if (dead) return;
    busy(false);
    TASK_LIST.unshift(t && typeof t === 'object' && t.scheme ? t : { id: 'local-' + Date.now(), scheme: of, key: body.key, title: what, assigneeId: who, assigneeName: whoName, dueDate: body.dueDate, status: 'new', done: false });
    TASKS = adaptTasks(TASK_LIST, PEOPLE); refreshMet();
    if (taskFor === tf) closeTask(true);
    // список задач схемы и все цифры «Открытые задачи» на доске
    BOARD.nodes.filter(b => (b.kind === 'tasks' && b.of === of) || b.src === 'tk.open').forEach(b => { if (nodeEl(b.id)) renderNode(b.id); });
    relayout();
    toast(`<span class="ok">✓</span> Задача выдана: ${esc(whoName)}, срок — ${esc(due)}. Она в «Задачах»`);
  };
  if (DEBUG) return done(null);                            // режим проверки: на сервер не уходит
  if (sb) sb.focus({ preventScroll: true });
  busy(true);
  Promise.resolve().then(() => opts.createTask(body)).then(done, err => {
    if (dead) return;
    console.error(err); busy(false);
    toast(err && err.userMessage ? esc(err.userMessage) : 'Задача не создана. Проверьте интернет и нажмите «Дать задачу» ещё раз');   // 400 — текст сервера
  });
});
nodesEl.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !e.isComposing && taskFor && e.target.closest('#taskForm')) { e.preventDefault(); e.stopPropagation(); closeTask(true); }
});

/* Правка схемы целиком: расстояние, порядок, как было, очистить */
function spacing(of, more) {
  const p = byId(of), bs = blocksOf(of); if (!p || !bs.length) return;
  // 18.12.2026: на телефоне блоки всегда столбиком (ручные места не действуют) — меняем расстояние столбика
  if (isNarrow() || bs.every(b => b.dx == null)) p.sgap = clamp((p.sgap ?? GAP) + (more ? 12 : -8), 10, 120);
  else {                                                  // ручная расстановка: раздвинуть или сдвинуть от края у карточки
    const a = anchorOf(of); if (!a) return; materialize(of, a);
    const f = more ? 1.18 : .85, w = b => (nodeEl(b.id) ? nodeEl(b.id).offsetWidth : 262), h = b => (nodeEl(b.id) ? nodeEl(b.id).offsetHeight : 60);
    if (a.up) { const y0 = Math.max(...bs.map(b => b.dy + h(b))); for (const b of bs) b.dy = Math.round(y0 - (y0 - b.dy - h(b)) * f - h(b)); }
    else { const y0 = Math.min(...bs.map(b => b.dy)); for (const b of bs) b.dy = Math.round(y0 + (b.dy - y0) * f); }
    for (const b of bs) { const cx = b.dx + w(b) / 2; b.dx = Math.round(cx * f - w(b) / 2); }
  }
  persist(); relayout(); say(more ? 'Блоки дальше друг от друга' : 'Блоки ближе друг к другу');
}
function tidy(of) {
  const bs = blocksOf(of); if (!bs.length) return;
  const keep = bs.map(b => [b, b.dx, b.dy]), selId = selected && selected.kind === 'node' ? selected.id : bs[0].id;
  // 18.12.2026 (логика п. 4): порядок — как блоки стоят на экране. «Всё вместе» растёт вверх: первый — нижний;
  // на телефоне блоки и так столбиком по порядку — порядок не трогаем
  const up = !!(anchorOf(of) || {}).up;
  const sorted = isNarrow() ? [...bs] : [...bs].sort((a, b) => (up ? (b._ay ?? 0) - (a._ay ?? 0) : (a._ay ?? 0) - (b._ay ?? 0)) || (a._ax ?? 0) - (b._ax ?? 0));
  const first = BOARD.nodes.indexOf(bs[0]);
  BOARD.nodes = BOARD.nodes.filter(n => n.of !== of); BOARD.nodes.splice(first, 0, ...sorted);
  for (const b of bs) { delete b.dx; delete b.dy; }
  persist(); render(); showFmt();
  // места столбика сразу после выстраивания: блок, который потом не двигали, можно вернуть, а сдвинутый после — нет
  const a0 = anchorOf(of), auto = new Map(a0 ? bs.map(b => [b, [Math.round((b._ax ?? a0.x) - a0.x), Math.round((b._ay ?? a0.y) - a0.y)]]) : []);
  toast('Блоки выстроены столбиком', 'Вернуть', () => {   // 18.12.2026 (логика п. 2): вернуть только своё — порядок и места этих блоков
    const cur = blocksOf(of), list = bs.filter(b => cur.includes(b)).concat(cur.filter(b => !bs.includes(b)));
    let j = 0; BOARD.nodes = BOARD.nodes.map(x => x.of === of ? list[j++] : x);
    keep.forEach(([b, x, y]) => { const t = auto.get(b); if (b.dx == null || (t && b.dx === t[0] && b.dy === t[1])) { b.dx = x; b.dy = y; } });
    persist(); render(); showFmt();
    return selId;
  });
}
function resetScheme(of) {
  const p = byId(of); if (!p) return;
  const keepP = { sc: p.sc, sgap: p.sgap }, keepN = BOARD.nodes.slice();
  const ids = new Set(blocksOf(of).map(b => b.id)), fresh = tplNodes(of), first = BOARD.nodes.findIndex(n => n.of === of);
  const old = new Set(blocksOf(of)), goneL = BOARD.links.filter(l => ids.has(l[0]) || ids.has(l[1])), freshL = tplLinks(of, fresh);
  BOARD.nodes = BOARD.nodes.filter(n => n.of !== of);
  BOARD.nodes.splice(first < 0 ? BOARD.nodes.length : first, 0, ...fresh);
  BOARD.links = BOARD.links.filter(l => !goneL.includes(l)).concat(freshL);
  delete p.sc; delete p.sgap; subPick[of] = null; if (taskFor && taskFor.of === of) taskFor = null;
  selected = null; persist(); render(); showFmt(); focusHead(of);   // 18.12.2026 (a11y п. 2): фокус — на заголовок схемы
  toast(`Схема «${esc(labelOf(p))}» сброшена`, 'Вернуть', () => {
    // 18.12.2026 (логика п. 2): вернуть только своё — старые блоки и связи вместо шаблонных; добавленное после остаётся
    const now = new Set(BOARD.nodes), fs = new Set(fresh);
    BOARD.nodes = keepN.filter(x => old.has(x) || now.has(x)).concat(BOARD.nodes.filter(x => !keepN.includes(x) && !fs.has(x)));
    BOARD.links = BOARD.links.filter(l => !freshL.includes(l)).concat(goneL).filter(l => byId(l[0]) && byId(l[1]));
    for (const k of ['sc', 'sgap']) if (p[k] === undefined && keepP[k] !== undefined) p[k] = keepP[k];   // цвет и расстояние, заданные после, не трогаем
    selected = null; persist(); render(); showFmt();
    const h = [...old].find(b => b.kind === 'head'); return h ? h.id : of;
  });
}
function clearScheme(of) {
  const p = byId(of); if (!p) return;
  const keepN = BOARD.nodes.slice();
  const gone = new Set(blocksOf(of).filter(b => !(b.type === 'blk' && b.kind === 'head')).map(b => b.id));
  if (!gone.size) return toast('Схема уже пустая');
  const goneL = BOARD.links.filter(l => gone.has(l[0]) || gone.has(l[1]));
  BOARD.nodes = BOARD.nodes.filter(n => !gone.has(n.id)); BOARD.links = BOARD.links.filter(l => !goneL.includes(l));
  subPick[of] = null; if (taskFor && taskFor.of === of) taskFor = null;
  selected = null; persist(); render(); showFmt(); focusHead(of);   // 18.12.2026 (a11y п. 2): фокус — на заголовок схемы
  toast(`Схема «${esc(labelOf(p))}» очищена`, 'Вернуть', () => {
    if ([...gone].some(id => byId(id))) return;
    // 18.12.2026 (логика п. 2): вернуть только своё — убранные блоки и их связи; добавленное после остаётся
    const now = new Set(BOARD.nodes);
    BOARD.nodes = keepN.filter(x => gone.has(x.id) || now.has(x)).concat(BOARD.nodes.filter(x => !keepN.includes(x)));
    BOARD.links = BOARD.links.concat(goneL.filter(l => byId(l[0]) && byId(l[1])));
    selected = null; persist(); render(); showFmt();
    const back = keepN.find(x => gone.has(x.id)); return back ? back.id : of;
  });
}
function focusHead(of) {                                  // заголовок схемы, если схема открыта; иначе карточка
  const h = blocksOf(of).find(b => b.type === 'blk' && b.kind === 'head');
  ((h && nodeEl(h.id)) || nodeEl(of) || board).focus({ preventScroll: true });
}
// Куда добавлять: выбран блок схемы — под него; выбран бизнес — в конец его схемы
function schemeCtx() {
  const n = selected && selected.kind === 'node' && byId(selected.id); if (!n) return null;
  if (isBlk(n)) return { of: n.of, after: n };
  if (hasSub(n)) { if (!openSubs.has(n.id)) toggleSub(n.id, true); ensureHead(n.id); const bs = blocksOf(n.id); return { of: n.id, after: bs[bs.length - 1] || null }; }
  return null;
}
function addToScheme({ of, after }, type, shape) {
  ensureHead(of);
  const id = `${of}~${type[0]}${Date.now().toString(36)}`;
  const b = type === 'metric' ? { id, type: 'blk', of, kind: 'metric', src: 'fin.in' }
    : type === 'fig' ? { id, type: 'fig', of, text: 'Новый шаг', shape: shape || 'round', c: schemeColor(of) }
    : { id, type: 'note', of, text: 'Заметка', c: '#f5d76e' };
  const bs = blocksOf(of); if (!after) after = bs[bs.length - 1] || null;
  const manual = bs.some(x => x.dx != null);
  BOARD.nodes.splice(after ? BOARD.nodes.indexOf(after) + 1 : BOARD.nodes.length, 0, b);
  if (after && type !== 'note' && after.type !== 'note') {                         // связи: выбранный → новый → то, что шло после выбранного
    const out = BOARD.links.filter(l => l[0] === after.id && byId(l[1]) && byId(l[1]).of === of);
    if (out.length === 1) { const [, nx, own] = out[0]; BOARD.links = BOARD.links.filter(l => l !== out[0]); BOARD.links.push(own ? [after.id, id, own] : [after.id, id], [id, nx]); }
    else BOARD.links.push([after.id, id]);
  }
  render();
  if (manual && after && after.dx != null) {              // ручная расстановка: встать под выбранным, нижних подвинуть
    const el = nodeEl(id), ae = nodeEl(after.id), p = byId(of), gap = p.sgap ?? GAP;
    const w = el ? el.offsetWidth : 262, h = el ? el.offsetHeight : 70, aw = ae ? ae.offsetWidth : 262, ah = ae ? ae.offsetHeight : 70;
    b.dx = Math.round(after.dx + (aw - w) / 2); b.dy = after.dy + ah + gap;
    for (const x of bs) { const xw = nodeEl(x.id) ? nodeEl(x.id).offsetWidth : 262; if (x !== after && x.dx != null && x.dy > after.dy + 4 && x.dx < b.dx + w && x.dx + xw > b.dx) x.dy += h + gap; }
    relayout();
  }
  persist(); select({ kind: 'node', id }); showNode(id);
  if (type === 'metric') { const s = fmtEl.querySelector('select'); s && s.focus({ preventScroll: true }); say('Новая цифра: выберите, что она показывает'); }
  else startText(id);
}
// Что показывает блок — выбор в панели оформления
const SRC = () => [                                       // 18.12.2026: функция — в подписи месяц, который открыт
  ['Продажи', [...STEPS.map((s, i) => ['st:' + i, `Этап «${s}»`]), ['res', 'Итог: кто ведёт, откуда, отказы'], ['m:sl.new'], ['m:sl.deals']]],
  ['Финансы', [['money', `Деньги за ${MONTH.nom}`], ['m:fin.in'], ['m:fin.wait'], ['m:fin.late'], ['m:fin.spent'], ['m:fin.payers']]],
  ['Клиенты', [['m:cl.active'], ['m:cl.pause'], ['m:cl.tag']]],
  ['Задачи', [['tasks', 'Список задач по бизнесу'], ['m:tk.open']]],
  ['СММ', [['m:smm.content']]], ['Разработка', [['m:dev.proj']]], ['Кастинг', [['m:cast.faces']]],
];
const srcOf = n => n.kind === 'step' ? 'st:' + n.i : n.kind === 'metric' ? 'm:' + n.src : n.kind;
const srcOptions = n => SRC().map(([g, items]) => {         // цифра на самой доске — только цифры, без этапов одной воронки
  const its = n.of ? items : items.filter(([v]) => v.startsWith('m:'));
  const tagFor = n.of && n.of !== 'total' && byId(n.of) ? n.of : n.card && n.card !== 'total' && byId(n.card) ? n.card : null;   // 19.12.2026: у карточки — своя подпись
  const name = v => v === 'm:cl.tag' ? (tagFor ? tagLabel(tagFor) : 'Заявки с меткой бизнеса')
    : v === 'm:sl.deals' && samadBase('sl.deals', tagFor) ? `${samadDeals()} (из «Базы Samad»)` : (MET[v.slice(2)] || {}).t || v;
  return its.length ? `<optgroup label="${g}">${its.map(([v, l]) => `<option value="${v}" ${srcOf(n) === v ? 'selected' : ''}>${esc(l || name(v))}</option>`).join('')}</optgroup>` : '';
}).join('');
function setSrc(n, v) {
  delete n.text; delete n.i; delete n.src;
  if (v.startsWith('st:')) { n.kind = 'step'; n.i = +v.slice(3); delete n.plan; }
  else if (v.startsWith('m:')) { n.kind = 'metric'; n.src = v.slice(2); }
  else { n.kind = v; delete n.plan; }
  if (isOpenBlk(n)) subPick[n.of || '_'] = null;
  if (taskFor && taskFor.id === n.id) taskFor = null;
}

function schemeStyle(of, f, v) {                          // оформление с первого блока — на всю схему сразу
  const p = byId(of); if (!p) return;
  for (const b of blocksOf(of)) {
    if (f === 'color') { if (b.type === 'blk') delete b.c; else if (b.type === 'fig') b.c = v; }
    if (f === 'fill' && b.type !== 'note') b.fill = v;
    if (f === 'shape' && b.type === 'blk') b.shape = v;
  }
  if (f === 'color') p.sc = v;
  persist(); render(); say(f === 'color' ? `Цвет схемы «${labelOf(p)}» изменён` : 'Оформление всех блоков изменено');
}
// Куда встанет новый элемент: в схему выбранного блока или бизнеса, иначе на доску
function ctxOf() { const n = edit && selected && selected.kind === 'node' && byId(selected.id); return !n ? null : isBlk(n) ? n.of : hasSub(n) ? n.id : null; }
function updateTools() { const c = $('#tCtx'), of = ctxOf(); if (c) c.textContent = of ? `В схему «${labelOf(byId(of))}»:` : 'На доску:'; liftCorner(); }
// 18.12.2026 (тест 51): окно уже ~1200 px — нижняя панель правки доходит до масштаба и «Домой» (нажатие попадало в «Сбросить доску»).
// Тогда масштаб и карта доски поднимаются над панелью
function liftCorner() {
  const tl = $('#tools'), z = $('.zoom'); let lift = 0;
  if (tl && z && !tl.hidden) {
    root.style.setProperty('--lift', '0px');
    const a = tl.getBoundingClientRect(), b = z.getBoundingClientRect();
    if (a.right + 8 > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom) lift = Math.ceil(a.height + 10);   // на телефоне панель и так над масштабом
    if (lift) {                                            // 18.12.2026 (тест 51б): тост — посередине между краем доски и масштабом
      const bl = board.getBoundingClientRect().left, rs = root.style;
      rs.setProperty('--toastCx', Math.round((bl + b.left) / 2) + 'px'); rs.setProperty('--toastMax', Math.max(240, Math.round(b.left - bl - 24)) + 'px');
    }
  }
  root.classList.toggle('lifted', lift > 0);
  root.style.setProperty('--lift', lift + 'px');
}
addEventListener('resize', () => requestAnimationFrame(liftCorner));

/* ═══════════════════ Мелочи ═══════════════════ */
let tt = 0, lastUndo = null;
function toast(html, act, fn) {
  const t = $('#toast'); clearTimeout(tt);
  const host = dlg.open ? dlg : root; if (t.parentNode !== host) host.appendChild(t);
  t.innerHTML = `<span>${hideSumsHTML(html)}</span>${act ? `<button type="button">${act}</button>` : ''}`; t.hidden = false;
  say(t.firstElementChild.textContent.replace(/^✓\s*/, '') + (act ? `. ${act} — ${UNDO_KEY}` : ''));   // 18.12.2026 (a11y п. 16)
  // 18.12.2026 (логика п. 2): вернуть можно, только пока видна кнопка — тост без неё или скрытый тост отмену забывает
  lastUndo = act ? fn : null;
  if (act) t.querySelector('button').onclick = runUndo;
  const arm = ms => { clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; lastUndo = null; }, ms); };
  arm(act ? 9000 : 2800);
  t.onmouseenter = t.onfocusin = () => clearTimeout(tt);          // пока навели или в фокусе — не прятать
  t.onmouseleave = t.onfocusout = () => arm(2500);
}
const UNDO_KEY = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent) ? '⌘Z' : 'Ctrl+Z';
// 18.12.2026: «Вернуть» и ⌘Z — одно действие. Функция отмены отдаёт id вернувшегося элемента (или сам элемент) — фокус туда
function runUndo() {
  const f = lastUndo, t = $('#toast'); lastUndo = null; clearTimeout(tt); t.hidden = true;
  if (!f) return;
  const r = f(), n = typeof r === 'string' ? byId(r) : null;
  const el = r instanceof Element ? r : n ? nodeEl(n.id) || (n.of && nodeEl(n.of)) : null;
  if (el && el.isConnected) el.focus({ preventScroll: true });
  else if (!document.activeElement || document.activeElement === document.body || t.contains(document.activeElement)) board.focus({ preventScroll: true });
  say('Возвращено');
}
/* Отмена перемещения */
// 18.12.2026: сдвинули карточку, блок схемы, фигуру или заметку не туда — Ctrl/Cmd+Z ставит обратно. Помним 20 последних
// перемещений. У блока схемы запоминаем места всех блоков этой схемы: первое перетаскивание (materialize) задаёт их всем
const MOVES = [], CARD_KEYS = ['x', 'y', 'mx', 'my'], BLK_KEYS = ['dx', 'dy'];
let moveFrom = null;
function moveSnap(n) {                                    // нажали на элемент: где он стоит сейчас (нет поля — undefined)
  const list = !n ? [] : isBlk(n) ? blocksOf(n.of).map(b => [b, BLK_KEYS]) : [[n, CARD_KEYS]];
  moveFrom = n ? { n, list: list.map(([o, ks]) => [o, ks.map(k => [k, o[k]])]) } : null;
}
function movePush(n, kbd) {                               // перемещение закончено: запомнить, куда вернуть
  const m = moveFrom, top = MOVES[MOVES.length - 1], now = performance.now(); moveFrom = null;
  if (!m || m.n !== n) return;
  if (kbd && top && top.kbd && top.n === n && now - top.t < 2000) { top.t = now; return; }   // серия нажатий стрелок — одно перемещение
  // after: тост с «Вернуть» был на экране до перемещения — перемещение свежее, Ctrl/Cmd+Z сначала вернёт его
  MOVES.push({ ...m, kbd: !!kbd, t: now, after: lastUndo && !$('#toast').hidden ? lastUndo : null });
  if (MOVES.length > 20) MOVES.shift();
}
function undoMove() {
  if (drag && drag.moved) return;                         // посреди перетаскивания не возвращаем
  while (MOVES.length) {
    const m = MOVES.pop(), live = new Set(BOARD.nodes);
    if (!live.has(m.n)) continue;                         // элемент удалён или доска сброшена — к перемещению раньше
    for (const [o, kv] of m.list) if (live.has(o)) for (const [k, v] of kv) { if (v === undefined) delete o[k]; else o[k] = v; }
    persist(); relayout(); showNode(m.n.id);
    say(`${labelOf(m.n)}: на прежнем месте`);
    return;
  }
}
function undoLast() {                                     // Ctrl/Cmd+Z: сначала то, что сделано позже, — «Вернуть» из тоста или перемещение
  const top = MOVES[MOVES.length - 1];
  if (lastUndo && !$('#toast').hidden && !(top && top.after === lastUndo)) return runUndo();
  undoMove();
}
let stt = 0;
function say(s) { const l = dlg.open ? $('#dlgLive') : $('#live'); clearTimeout(stt); l.textContent = s; stt = setTimeout(() => { l.textContent = ''; }, 1500); }
docOn('keydown', e => {
  if (dlg.open || editingText) return;                     // окно и правка текста обрабатывают клавиши сами
  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ' && !e.shiftKey && ((lastUndo && !$('#toast').hidden) || MOVES.length) && !typing(e.target)) {   // ⌘Z / Ctrl+Z — «Вернуть» из тоста или последнее перемещение
    e.preventDefault(); undoLast(); return;
  }
  if (e.key === 'Escape' && !figMenu.hidden) { figMenuOpen(false); tFig.focus(); return; }   // 18.12.2026 (ревью): меню фигур, открытое мышью
  if (e.key === 'Escape') { if (linkMode) return setLink(false); if (selected) { const prev = selected; select(null); refocusSel(prev); } return; }
  const onBoard = (e.target === document.body || board.contains(e.target)) && !e.target.closest('#taskForm');   // не удалять, если фокус на «Готово» или в форме задачи
  if ((e.key === 'Delete' || e.key === 'Backspace') && edit && selected && onBoard && !typing(e.target)) {
    e.preventDefault();
    if (selected.kind === 'node') deleteNode(selected.id); else if (selected.kind === 'link') deleteLink(selected.i);
  }
});
// 18.12.2026: месяцы листаются — SchemesPage грузит цифры за другой месяц и отдаёт их в setData
const monthEl = $('.month span');
let pendingYm = null;
function monthUi() { if (monthEl) monthEl.textContent = monthTitle(pendingYm || LIVE.ym); }
monthUi();
root.querySelectorAll('[data-month]').forEach(b => b.onclick = () => {
  const next = shiftYm(pendingYm || LIVE.ym, +b.dataset.month);
  pendingYm = next; root.classList.add('loading-month'); board.setAttribute('aria-busy', 'true'); monthUi();
  say(`Загружаю ${monthTitle(next)}`);
  try { if (opts.onMonth) opts.onMonth(next); } catch (e) { console.error(e); }
});
$('#hintX').onclick = () => $('#hint').remove();

/* Старт */
wasNarrow = isNarrow(); lastW = board.clientWidth; lastH = board.clientHeight;
render();
if (migV2) { treeLayout(); relayout(); persist(); }      // 18.12.2026: старое сохранение — карточки по новой раскладке дерева
Object.assign(view, fitTarget());
const view0 = savedView(); if (view0) Object.assign(view, view0);   // 18.12.2026 (CRM): вид — как оставили в прошлый раз
apply();
// 18.12.2026: человек уже двигал или листал доску — шрифт вид не сбрасывает, только пересчитываем места и связи
let viewTouched = !!view0;
['pointerdown', 'wheel', 'keydown'].forEach(t => board.addEventListener(t, () => { viewTouched = true; }, { once: true, passive: true }));
$('.zoom').addEventListener('click', () => { viewTouched = true; }, { once: true });
// Шрифт загрузился — размеры карточек поменялись: перерисовать рамки и связи
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (dead) return; if (viewTouched) return relayout(); if (editingText) endText(true); render(); Object.assign(view, fitTarget()); apply(); });

/* ═══════════════════ CRM: живые цифры, вид, связь со страницей (18.12.2026) ═══════════════════ */
// Подписи, тоны и планы карточек по умолчанию — из CRM при каждой отрисовке (adapt.ts liveCards, goalTone).
// Карточки, которые владелец добавил сам, не трогаем — только их цифру из раздела CRM
function applyLive() {
  const t = byId('total'); if (t) { t.received = LIVE.total.received; t.spent = LIVE.total.spent; t.waiting = LIVE.total.waiting; }
  const plans = {}; for (const n of BOARD.nodes) if (!n.of && n.type === 'biz') plans[n.id] = n.plan;
  const C = liveCards(LIVE.data, plans);
  for (const n of BOARD.nodes) {
    if (n.of || n.type !== 'biz') continue;
    if (typeof n.lab === 'string') n.lab = relabelMonth(n.lab, MONTH);
    if (n.src && MET[n.src]) srcFact(n);
    if (!Array.isArray(n.tone)) n.tone = ['idle', ''];
    const c = C[n.id]; if (!c) continue;
    if (n.livePlan && c.plan !== undefined) n.plan = c.plan;
    if (c.subs) n.subs = c.subs;
    if (c.goal) { n.tone = goalTone(n.id, n.src && MET[n.src] ? MET[n.src].v[n.id] : n.fact, n.plan); n.flow = n.tone[0] === 'idle' ? 'still' : 'goal'; }
    else if (c.tone) n.tone = c.tone;
  }
}
// Вид доски (сдвиг и приближение) — в localStorage, отдельно для компьютера и телефона
function savedView() {
  try {
    const u = JSON.parse(localStorage.getItem(UI_KEY) || 'null'), v = u && u.view;
    if (v && [v.x, v.y, v.k].every(Number.isFinite) && v.k >= .2 && v.k <= 2.2 && v.n === isNarrow()) return { x: v.x, y: v.y, k: v.k };
  } catch {}
  return null;
}
var viewTm = 0;
function writeView() { try { localStorage.setItem(UI_KEY, JSON.stringify({ ...uiKeep(), view: { x: Math.round(view.x), y: Math.round(view.y), k: Math.round(view.k * 1000) / 1000, n: isNarrow() } })); } catch {} }
function saveViewSoon() { if (dead) return; clearTimeout(viewTm); viewTm = setTimeout(() => { viewTm = 0; writeView(); }, 400); }

if (DEBUG) {
  const dn = $('#dbgNote'); if (dn) dn.hidden = false;
  // Режим проверки (localStorage 'schemes-debug' = '1'): состояние доски для проверки из консоли.
  // 18.12.2026: без eval — на crm.webrand.tj он запрещён политикой безопасности (CSP), а в сборке мешает сжатию кода
  W.__schemes = {
    get BOARD() { return BOARD; }, get MET() { return MET; }, get LIVE() { return LIVE; }, get FUNNELS() { return FUNNELS; },
    get TASKS() { return TASKS; }, get view() { return { ...view }; }, get openSubs() { return [...openSubs]; },
    get edit() { return edit; }, get sumsOn() { return sumsOn; }, get selected() { return selected; },
    byId, render, relayout, fit, setEdit, setSums, toast,
  };
}

function setData(d) {
  if (dead) return;
  const ta = taskFor && root.querySelector('#taskForm [name="what"]'); if (ta) taskFor.text = ta.value;   // набранная задача не теряется
  if (editingText) endText(true);
  LIVE = adaptData(d || null); MONTH = LIVE.month; PEOPLE = LIVE.people; FUNNELS = LIVE.funnels; PERIODS = periodsOf(MONTH); SHORT = shortOf(MONTH);
  TASKS = adaptTasks(TASK_LIST, PEOPLE);
  pendingYm = null; root.classList.remove('loading-month'); board.removeAttribute('aria-busy'); monthUi();
  render(); if (edit) showFmt();
}
function setTasks(list) {
  if (dead || !Array.isArray(list)) return;
  const ta = taskFor && root.querySelector('#taskForm [name="what"]'); if (ta) taskFor.text = ta.value;
  TASK_LIST = list.slice(); TASKS = adaptTasks(TASK_LIST, PEOPLE); refreshMet();
  BOARD.nodes.filter(b => b.kind === 'tasks' || b.src === 'tk.open').forEach(b => { if (nodeEl(b.id)) renderNode(b.id); });
  relayout();
}
function destroy() {
  if (dead) return;
  try { if (editingText) endText(true); } catch (e) { console.error(e); }
  try { if (dlg.open) { dlg.close(); onDlgClose(); } } catch (e) { console.error(e); }   // несохранённая новая карточка не остаётся
  if (viewTm) { W.clearTimeout(viewTm); writeView(); }
  dead = true;
  TM.forEach(id => W.clearTimeout(id)); IV.forEach(id => W.clearInterval(id)); RAF.forEach(id => W.cancelAnimationFrame(id));
  TM.clear(); IV.clear(); RAF.clear();
  OFF.splice(0).forEach(f => { try { f(); } catch {} });
  if (DEBUG) { delete W.__schemesEval; delete W.__schemes; }
  root.innerHTML = '';
  root.classList.remove('schemes-root', 'editing', 'sums-off', 'lifted', 'loading-month');
  ['--lift', '--toastCx', '--toastMax'].forEach(p => root.style.removeProperty(p));
}
return { destroy, setData, setTasks };
}
