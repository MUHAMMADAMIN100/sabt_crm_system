/**
 * «Игра» (05.12.2026, владелец): человечек занят своим делом — сцена «рабочее место» под роль.
 *
 * Монтаж — ноутбук с таймлайном, по нему бегут клипы; съёмка — камера на штативе, мигает REC,
 * человечек двигает камеру ручкой; СММ — телефон, вылетают сердечки и лайки; продажи — звонок,
 * облачко «…» и «✓ сделка»; разработка — бегут строки кода, иногда «✓ build»; PM — доска,
 * карточка переезжает в соседнюю колонку; остальные — стол с бумагами.
 * Состояния: working — работает, break — кофе с паром, home — спит, «z z z».
 *
 * Клик или тап по человечку — маленькое меню: помахать, порадоваться, кофе, «сделать дело».
 * Всё чисто игровое: данные CRM не меняются, наружу только onAction (для звука/счётчика).
 * menu + onMenu — свои пункты вместо игровых (v3.1, «Мой город»: «Отметить цель», «Магазин»…):
 * список с иконкой и подписью над сценой, кнопки ≥ 44 px; человечек коротко «делает дело».
 *
 * Рисунок — SVG 200×140, человечек — NpcArt (1:1 в своих координатах, масштаб — у обёртки).
 * Движение — классы из ./roles.css: только transform и opacity, без фильтров;
 * при prefers-reduced-motion всё стоит, а кадр по умолчанию сам по себе понятен.
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { ActivityState, CityHouse, NpcLook } from '@/types/game'
import NpcArt, { DEFAULT_LOOK } from '../art/NpcArt'
import './roles.css'

export type RoleSceneState = 'working' | 'break' | 'home'
export type RoleSceneKind = 'edit' | 'shoot' | 'smm' | 'sales' | 'dev' | 'pm' | 'desk'
export type RoleAction = 'wave' | 'joy' | 'coffee' | 'work'
/** Свой пункт меню человечка: id уходит в onMenu. */
export interface RoleMenuItem { id: string; icon: string; label: string; disabled?: boolean }

export interface RoleSceneProps {
  /** Ключ роли (video_editor, sales_manager_smm…) или подпись роли («Монтажёр»). */
  role: string
  userId: string
  name: string
  look: NpcLook | null | undefined
  gender: 'm' | 'f'
  state: RoleSceneState
  /** Короткое название задачи — пузырь над сценой. */
  task?: string | null
  /** Игровое действие из меню. Данных не меняет. */
  onAction?: (action: RoleAction) => void
  /** Свои пункты меню вместо игровых (список над сценой). */
  menu?: RoleMenuItem[]
  /** Выбран свой пункт меню. */
  onMenu?: (id: string) => void
  /** Ширина в px (высота по пропорции 200×140). По умолчанию 260. */
  size?: number
  className?: string
}

const KEYS: Record<string, RoleSceneKind> = {
  video_editor: 'edit', designer: 'edit', editor_designer: 'edit',
  videographer: 'shoot',
  smm_specialist: 'smm', targetologist: 'smm', stories_checker: 'smm',
  developer: 'dev',
  pm_dev: 'pm', producer: 'pm', smm_director: 'pm', dev_director: 'pm',
}

/** Роль (ключ или подпись по-русски) → вид сцены. */
export function roleSceneKind(role: string | null | undefined): RoleSceneKind {
  const r = (role || '').trim().toLowerCase()
  if (!r) return 'desk'
  if (KEYS[r]) return KEYS[r]
  if (r.startsWith('sales_manager')) return 'sales'
  if (/директор|руковод|продюсер|проджект|проект-менедж|менеджер проект|^pm\b|director|producer/.test(r)) return 'pm'
  if (/монтаж|дизайн|editor|designer/.test(r)) return 'edit'
  if (/видеограф|оператор|videograph/.test(r)) return 'shoot'
  // продажи раньше СММ: «Менеджер продаж (СММ)» — это продажи, а не сцена СММ
  if (/продаж|sales/.test(r)) return 'sales'
  if (/смм|smm|таргет|сторис|stories|target/.test(r)) return 'smm'
  if (/разработ|программист|developer/.test(r)) return 'dev'
  return 'desk'
}

/** «Смены» (presence дома) или activity.state → состояние сцены: работает / перерыв / всё остальное — дома. */
export function presenceToSceneState(p: CityHouse['presence'] | ActivityState | null | undefined): RoleSceneState {
  return p === 'working' || p === 'work' ? 'working' : p === 'break' ? 'break' : 'home'
}

type Pose = 'stand' | 'break' | 'sleep'

/** Вещь в руках под сцену (undefined — как в look). */
const ACC: Record<RoleSceneKind, NpcLook['acc'] | undefined> = {
  edit: 'headphones', shoot: 'none', smm: 'phone', sales: 'phone', dev: 'none', pm: 'none', desk: undefined,
}
/** Где вспыхивает искорка «сделать дело». */
const FOCUS: Record<RoleSceneKind, [number, number]> = {
  edit: [147, 58], shoot: [120, 40], smm: [106, 66], sales: [152, 30], dev: [147, 52], pm: [128, 50], desk: [150, 62],
}
/** Кнопка-человечек в координатах сцены. */
const HIT: Record<Pose, [number, number, number, number]> = {
  stand: [54, 48, 52, 62], break: [54, 48, 52, 62], sleep: [8, 78, 88, 32],
}
const ACT_MS: Record<RoleAction, number> = { wave: 2200, joy: 1700, coffee: 6000, work: 1600 }
const MENU: { a: RoleAction; icon: string; label: string }[] = [
  { a: 'wave', icon: '👋', label: 'Помахать' },
  { a: 'joy', icon: '🎉', label: 'Порадоваться' },
  { a: 'coffee', icon: '☕', label: 'Перерыв на кофе' },
  { a: 'work', icon: '⚡', label: 'Сделать дело' },
]
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif'
const SKIN = '#E0AC83'

const hash = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h }
const pct = (v: number, of: number) => (v / of * 100) + '%'
/** Кнопка-человечек: по месту в сцене, но не меньше 44×44 px (телефон) — растёт от своей середины. */
const hitBox = (x: number, y: number, w: number, h: number): CSSProperties => {
  const W = `max(44px, ${pct(w, 200)})`, H = `max(44px, ${pct(h, 140)})`
  return { left: `calc(${pct(x + w / 2, 200)} - ${W} / 2)`, top: `calc(${pct(y + h / 2, 140)} - ${H} / 2)`, width: W, height: H }
}
const vars = (o: Record<string, string>) => o as unknown as CSSProperties
const delay = (s: number): CSSProperties => ({ animationDelay: s + 's' })

function Desk() {
  return (
    <g>
      <rect x="100" y="84" width="94" height="4" rx="1.5" fill="#B07A4F" />
      <rect x="104" y="88" width="86" height="3" fill="#8B5E3C" opacity=".55" />
      <rect x="104" y="88" width="4" height="24" fill="#8B5E3C" />
      <rect x="186" y="88" width="4" height="24" fill="#8B5E3C" />
    </g>
  )
}

const CLIPS: [number, number, number, string][] = [
  [63, 0, 12, '#A78BFA'], [63, 14, 8, '#F472B6'], [63, 24, 18, '#A78BFA'], [63, 44, 10, '#60A5FA'],
  [68, 4, 16, '#34D399'], [68, 22, 10, '#FBBF24'], [68, 34, 20, '#34D399'],
  [73, 0, 26, '#38BDF8'], [73, 28, 24, '#38BDF8'],
]

function EditPlace({ uid }: { uid: string }) {
  return (
    <g>
      <Desk />
      <rect x="116" y="42" width="62" height="38" rx="3" fill="#2B2F3A" />
      <rect x="119" y="45" width="56" height="32" rx="1.5" fill="#0F172A" />
      <path d="M108 84 L186 84 L182 80 L112 80 Z" fill="#94A3B8" />
      <rect x="136" y="47" width="22" height="13" rx="1" fill="#334155" />
      <path d="M145 50.5 L150 53.5 L145 56.5 Z" fill="#E2E8F0" />
      <g clipPath={`url(#${uid}-scr)`}>
        {[63, 68, 73].map((y) => <rect key={y} x="119" y={y} width="56" height="3.4" fill="#1F2937" />)}
        <g className="rs-clips rs-w">
          {[0, 56].map((off) => CLIPS.map(([y, x, w, c], i) => (
            <rect key={off + '-' + i} x={120 + off + x} y={y + 0.3} width={w} height="2.8" rx="1" fill={c} />
          )))}
        </g>
      </g>
      <path d="M145.4 61 h3.2 l-1.6 2 Z" fill="#F43F5E" />
      <line x1="147" y1="62" x2="147" y2="77" stroke="#F43F5E" strokeWidth=".9" />
      <rect className="rs-cut rs-w rs-fx" x="146.1" y="62.4" width="1.8" height="14.4" rx=".9" fill="#FFFFFF" />
    </g>
  )
}

function ShootPlace() {
  return (
    <g>
      <path d="M184 36 V112 M184 108 L176 114 M184 108 L192 114" stroke="#64748B" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      <path d="M172 20 h24 l-4 14 h-16 Z" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
      <path d="M176 34 L170 62 H196 L192 34 Z" fill="#FEF9C3" opacity=".35" />
      <path d="M128 63 L112 112 M128 63 L128 112 M128 63 L144 112" stroke="#4B5563" strokeWidth="2.4" strokeLinecap="round" fill="none" />
      <g transform="translate(128 62)">
        <g className="rs-pan rs-w">
          <path d="M-4 0 L-33 26" stroke="#4B5563" strokeWidth="2.2" strokeLinecap="round" />
          <rect x="-36" y="23.5" width="6" height="5" rx="2" fill="#1F2937" transform="rotate(-42 -33 26)" />
          <rect x="-4" y="-2" width="8" height="3" rx="1" fill="#374151" />
          <rect x="-8" y="-22" width="14" height="4" rx="1.5" fill="#23262E" />
          <rect x="-14" y="-18" width="26" height="16" rx="3" fill="#23262E" />
          <rect x="-22" y="-16" width="8" height="10" rx="1.2" fill="#7DD3FC" />
          <rect x="12" y="-15" width="10" height="10" rx="2" fill="#374151" />
          <circle cx="22" cy="-10" r="4.4" fill="#1E293B" stroke="#64748B" strokeWidth="1" />
          <circle cx="23.2" cy="-11.2" r="1.1" fill="#FFFFFF" opacity=".7" />
          <circle className="rs-rec rs-w" cx="-10" cy="-13.5" r="1.8" fill="#EF4444" />
          <text x="-6.6" y="-11.6" fontSize="4.6" fontWeight="700" fill="#FCA5A5" fontFamily={FONT}>REC</text>
        </g>
      </g>
    </g>
  )
}

const HEART = 'M0 4 C-2 2.5 -5 0.5 -5 -1.8 A2.5 2.5 0 0 1 0 -2.4 A2.5 2.5 0 0 1 5 -1.8 C5 0.5 2 2.5 0 4 Z'
const FLOATS: { x: number; y: number; like: boolean; dx: string; d: number; c: string }[] = [
  { x: 102, y: 70, like: false, dx: '-4px', d: 0, c: '#EC4899' },
  { x: 110, y: 58, like: true, dx: '5px', d: -0.7, c: '#EF4444' },
  { x: 100, y: 48, like: false, dx: '-3px', d: -1.4, c: '#F43F5E' },
  { x: 112, y: 38, like: false, dx: '6px', d: -2.1, c: '#EC4899' },
  { x: 103, y: 28, like: true, dx: '-2px', d: -2.8, c: '#EF4444' },
]

function SmmPlace() {
  return (
    <g>
      <circle className="rs-glow rs-w" cx="152" cy="44" r="22" fill="#FEF9C3" opacity=".5" />
      <path d="M152 59 V108 M152 108 L142 114 M152 108 L162 114 M152 108 V114" stroke="#64748B" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      <circle cx="152" cy="44" r="15" fill="none" stroke="#FDE68A" strokeWidth="5" />
      <circle cx="152" cy="44" r="15" fill="none" stroke="#F59E0B" strokeWidth=".8" />
      <rect x="148" y="40" width="8" height="12" rx="1.5" fill="#23262E" />
      <rect x="176" y="96" width="12" height="12" rx="2" fill="#C2410C" />
      <path d="M182 96 Q176 84 170 82 Q178 84 182 92 Q184 80 190 76 Q186 86 183 96 Z" fill="#22C55E" />
      {FLOATS.map((f, i) => (
        <g key={i} transform={`translate(${f.x} ${f.y})`}>
          <g className="rs-float rs-w rs-fx" style={{ ...vars({ '--dx': f.dx }), ...delay(f.d) }}>
            {f.like ? (
              <>
                <rect x="-9" y="-5" width="18" height="10" rx="5" fill={f.c} />
                <path d={HEART} fill="#FFFFFF" transform="translate(-4 0.3) scale(.55)" />
                <text x="0.6" y="2.6" fontSize="6.5" fontWeight="700" fill="#FFFFFF" fontFamily={FONT}>+1</text>
              </>
            ) : <path d={HEART} fill={f.c} />}
          </g>
        </g>
      ))}
    </g>
  )
}

function SalesPlace() {
  return (
    <g>
      <Desk />
      <rect x="142" y="56" width="42" height="24" rx="2.5" fill="#2B2F3A" />
      <rect x="144.5" y="58.5" width="37" height="19" rx="1" fill="#F8FAFC" />
      <rect x="149" y="70" width="5" height="5" fill="#93C5FD" />
      <rect x="157" y="66" width="5" height="9" fill="#60A5FA" />
      <rect x="165" y="62" width="5" height="13" fill="#2563EB" />
      <rect x="173" y="60.5" width="5" height="14.5" fill="#16A34A" />
      <path d="M136 84 L190 84 L187 80 L139 80 Z" fill="#94A3B8" />
      <rect x="112" y="78" width="20" height="6" rx="1" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth=".6" />
      <path className="rs-ring rs-w rs-fx" d="M100 81 q2.5 4 0 8" fill="none" stroke="#22C55E" strokeWidth="1.3" strokeLinecap="round" />
      <path className="rs-ring rs-w rs-fx" style={delay(-0.35)} d="M103.5 78.5 q4 6.5 0 13" fill="none" stroke="#22C55E" strokeWidth="1.3" strokeLinecap="round" />
      <g className="rs-talk rs-w rs-fx">
        <path d="M102 30 h20 a4 4 0 0 1 4 4 v8 a4 4 0 0 1 -4 4 h-14 l-6 6 l1.5 -6 h-1.5 a4 4 0 0 1 -4 -4 v-8 a4 4 0 0 1 4 -4 Z" fill="#FFFFFF" stroke="#1B1F27" strokeWidth=".8" />
        {[105, 112, 119].map((x, i) => (
          <circle key={x} className="rs-dot rs-w" style={delay(i * 0.2)} cx={x} cy="38" r="1.8" fill="#1B1F27" />
        ))}
      </g>
      <g className="rs-deal rs-w rs-fx">
        <rect x="130" y="31" width="44" height="14" rx="7" fill="#16A34A" />
        <path d="M136 38.2 l2.4 2.6 l4.4 -5.4" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <text x="145.5" y="41.2" fontSize="7.5" fontWeight="700" fill="#FFFFFF" fontFamily={FONT}>сделка</text>
      </g>
    </g>
  )
}

const CODE: [number, number, string][] = [
  [0, 22, '#C4B5FD'], [4, 30, '#7DD3FC'], [8, 18, '#86EFAC'], [8, 26, '#FDE68A'], [4, 12, '#7DD3FC'], [0, 8, '#C4B5FD'],
]

function DevPlace({ uid, seed }: { uid: string; seed: number }) {
  const lines = useMemo(() => { const k = seed % CODE.length; return [...CODE.slice(k), ...CODE.slice(0, k)] }, [seed])
  return (
    <g>
      <Desk />
      <rect x="115" y="38" width="64" height="36" rx="3" fill="#2B2F3A" />
      <rect x="118" y="41" width="58" height="30" fill="#0F172A" />
      <rect x="144" y="74" width="6" height="8" fill="#64748B" />
      <rect x="136" y="82" width="22" height="2" rx="1" fill="#64748B" />
      <rect x="108" y="82" width="26" height="2" rx="1" fill="#CBD5E1" />
      <g clipPath={`url(#${uid}-mon)`}>
        <g className="rs-code rs-w">
          {[0, 30].map((off) => lines.map(([ind, w, c], i) => (
            <rect key={off + '-' + i} x={122 + ind} y={44 + off + i * 5} width={w} height="2.2" rx="1.1" fill={c} />
          )))}
        </g>
      </g>
      <g className="rs-build rs-w rs-fx">
        <rect x="147" y="63" width="26" height="7" rx="3.5" fill="#16A34A" />
        <text x="160" y="68.3" fontSize="5" fontWeight="700" fill="#FFFFFF" textAnchor="middle" fontFamily={FONT}>✓ build</text>
      </g>
    </g>
  )
}

const CARD_C = ['#FDE68A', '#BFDBFE', '#FBCFE8']

function PmPlace({ seed }: { seed: number }) {
  const card = (x: number, y: number, c: string, k: string | number) => (
    <g key={k}>
      <rect x={x} y={y} width="20" height="10" rx="2" fill={c} />
      <path d={`M${x + 3} ${y + 3.5} h12 M${x + 3} ${y + 6.5} h8`} stroke="#475569" strokeWidth=".8" strokeLinecap="round" opacity=".6" />
    </g>
  )
  return (
    <g>
      <path d="M114 80 L110 112 M182 80 L186 112" stroke="#94A3B8" strokeWidth="2" strokeLinecap="round" />
      <rect x="106" y="22" width="84" height="58" rx="3" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.4" />
      <path d="M134 26 V76 M162 26 V76" stroke="#E2E8F0" strokeWidth=".8" />
      <rect x="110" y="26" width="20" height="3" rx="1.5" fill="#FCA5A5" />
      <rect x="138" y="26" width="20" height="3" rx="1.5" fill="#FDE68A" />
      <rect x="166" y="26" width="20" height="3" rx="1.5" fill="#86EFAC" />
      {card(110, 33, '#BFDBFE', 'a')}{card(110, 46, '#FBCFE8', 'b')}
      {card(138, 33, '#FDE68A', 'c')}
      {card(166, 33, '#BBF7D0', 'd')}{card(166, 46, '#BBF7D0', 'e')}{card(166, 59, '#BBF7D0', 'f')}
      <g className="rs-card rs-w">{card(110, 59, CARD_C[seed % CARD_C.length], 'm')}</g>
    </g>
  )
}

function DeskPlace() {
  return (
    <g>
      <Desk />
      <path d="M164 56 l10 4 l-4 7 l-9 -4 Z" fill="#F59E0B" />
      <path d="M166 64 L156 84 H180 L170 66 Z" fill="#FEF3C7" opacity=".4" />
      <path d="M184 83 L180 66 L170 61" stroke="#475569" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <ellipse cx="184" cy="83.5" rx="6" ry="1.5" fill="#475569" />
      <rect x="111" y="66" width="16" height="18" rx="1" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth=".6" />
      <rect x="114" y="64" width="16" height="20" rx="1" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth=".6" />
      <path d="M117 68 h10 M117 71 h10 M117 74 h7 M117 77 h9" stroke="#CBD5E1" strokeWidth=".8" />
      <path d="M150 76 h26 l-2 8 h-22 Z" fill="#94A3B8" />
      <rect x="154" y="73" width="18" height="3" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth=".5" />
      <line x1="136" y1="83" x2="144" y2="78" stroke="#2563EB" strokeWidth="1.4" strokeLinecap="round" />
      <g className="rs-sheet rs-w">
        <rect x="116" y="62" width="14" height="18" rx="1" fill="#FFFFFF" stroke="#94A3B8" strokeWidth=".6" />
        <path d="M118.5 66 h9 M118.5 69 h9 M118.5 72 h6" stroke="#94A3B8" strokeWidth=".7" />
      </g>
    </g>
  )
}

function Room({ night }: { night: boolean }) {
  return (
    <g>
      <rect x="0" y="0" width="200" height="140" rx="14" fill="#EEF0F6" />
      <path d="M0 104 H200 V126 a14 14 0 0 1 -14 14 H14 a14 14 0 0 1 -14 -14 Z" fill="#DCCDB6" />
      <line x1="0" y1="104" x2="200" y2="104" stroke="#CBB79A" strokeWidth="1.5" />
      <rect x="14" y="12" width="40" height="30" rx="3" fill={night ? '#1E293B' : '#BAE6FD'} stroke="#CBD5E1" strokeWidth="2" />
      {night ? (
        <>
          <circle cx="23" cy="20" r="4" fill="#FDE68A" />
          <circle cx="25" cy="18.6" r="3.6" fill="#1E293B" />
          <circle cx="44" cy="18" r=".8" fill="#E0E7FF" /><circle cx="48" cy="34" r=".7" fill="#E0E7FF" /><circle cx="20" cy="36" r=".6" fill="#E0E7FF" />
        </>
      ) : (
        <>
          <circle cx="45" cy="19" r="3.6" fill="#FCD34D" />
          <path d="M18 35 a3 3 0 0 1 5 -2 a3.5 3.5 0 0 1 6 1 a2.5 2.5 0 0 1 0 4 h-10 a1.6 1.6 0 0 1 -1 -3 Z" fill="#FFFFFF" />
        </>
      )}
      <path d="M34 12 V42 M14 27 H54" stroke="#CBD5E1" strokeWidth="1.6" />
    </g>
  )
}

function Bed() {
  return (
    <g>
      <rect x="4" y="82" width="5" height="36" rx="2" fill="#8B5E3C" />
      <rect x="90" y="92" width="5" height="26" rx="2" fill="#8B5E3C" />
      <rect x="6" y="104" width="87" height="8" fill="#A47148" />
      <rect x="8" y="99" width="84" height="7" rx="3" fill="#F8FAFC" />
      <ellipse cx="25" cy="99" rx="14" ry="5" fill="#E0E7FF" />
    </g>
  )
}

function Confetti() {
  const pieces = useMemo(() => {
    const cs = ['#F43F5E', '#FBBF24', '#34D399', '#60A5FA', '#A78BFA', '#F472B6']
    return Array.from({ length: 12 }, (_, i) => {
      const a = (-160 + i * (140 / 11)) * Math.PI / 180, d = 22 + (i % 3) * 7
      return { dx: Math.round(Math.cos(a) * d), dy: Math.round(Math.sin(a) * d), r: (i * 47) % 180, c: cs[i % cs.length] }
    })
  }, [])
  return (
    <g>
      {pieces.map((p, i) => (
        <g key={i} transform={`translate(${80 + p.dx / 2} ${44 + p.dy / 2})`}>
          <rect className="rs-confetti" x="-1.8" y="-1" width="3.6" height="2" rx=".5" fill={p.c}
            style={vars({ '--dx': p.dx + 'px', '--dy': p.dy + 'px', '--r': p.r + 'deg' })} />
        </g>
      ))}
    </g>
  )
}

function RoleScene({ role, userId, name, look, gender, state, task, onAction, menu, onMenu, size = 260, className }: RoleSceneProps) {
  const uid = 'rs' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const kind = roleSceneKind(role)
  const seed = useMemo(() => hash(userId || name || ''), [userId, name])
  const [open, setOpen] = useState(false)
  const [act, setAct] = useState<RoleAction | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const hitRef = useRef<HTMLButtonElement>(null)
  const firstRef = useRef<HTMLButtonElement>(null)

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const close = useCallback((refocus: boolean) => {
    setOpen(false)
    if (refocus) hitRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    firstRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(true) } }
    const onDown = (e: PointerEvent) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) close(false) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown) }
  }, [open, close])

  const run = useCallback((a: RoleAction) => {
    if (timer.current) clearTimeout(timer.current)
    setAct(a)
    timer.current = setTimeout(() => { timer.current = null; setAct(null) }, ACT_MS[a])
    close(true)
    onAction?.(a)
  }, [close, onAction])

  const pickItem = useCallback((id: string) => {
    if (timer.current) clearTimeout(timer.current)
    setAct('work')
    timer.current = setTimeout(() => { timer.current = null; setAct(null) }, ACT_MS.work)
    close(true)
    onMenu?.(id)
  }, [close, onMenu])

  const pose: Pose = act ? (act === 'coffee' ? 'break' : 'stand') : state === 'working' ? 'stand' : state === 'break' ? 'break' : 'sleep'
  const busy = act === 'work' || (state === 'working' && !act)
  const typing = busy && (kind === 'edit' || kind === 'dev' || kind === 'desk' || kind === 'sales')

  const lk = useMemo(() => {
    const base = look || DEFAULT_LOOK
    const acc = pose !== 'stand' ? 'none' : (ACC[kind] ?? base.acc)
    return { ...base, acc, name }
  }, [look, pose, kind, name])

  const humanCls = act === 'wave' ? 'rs-tilt' : act === 'joy' ? 'rs-jump' : act === 'work' ? 'rs-dash'
    : pose === 'sleep' || typing || (busy && kind === 'shoot') ? '' : 'rs-bob'

  const busyWord = gender === 'f' ? 'занята делом' : 'занят делом'
  const stateWord = state === 'working' ? busyWord : state === 'break' ? 'пьёт кофе' : 'спит'
  const [hx, hy, hw, hh] = HIT[pose]
  const [fx, fy] = FOCUS[kind]
  const menuId = uid + '-menu'

  const rootCls = ['rs-root', 'rs-k-' + kind, 'rs-p-' + pose, busy ? 'rs-busy' : 'rs-idle', act ? 'rs-a-' + act : '', className]
    .filter(Boolean).join(' ')

  return (
    <div ref={rootRef} className={rootCls} style={{ width: size }} role="group" aria-label={`${name}: ${stateWord}`}
      data-kind={kind} data-state={state} data-pose={pose} data-user-id={userId}>
      {task ? <div className="rs-task" title={task}><span className="rs-task-t">{task}</span></div> : null}
      <div className="rs-stage">
        <svg className="rs-svg" viewBox="0 0 200 140" aria-hidden="true" focusable="false">
          <defs>
            <clipPath id={uid + '-scr'}><rect x="119" y="45" width="56" height="32" rx="1.5" /></clipPath>
            <clipPath id={uid + '-mon'}><rect x="118" y="41" width="58" height="30" /></clipPath>
          </defs>
          <Room night={pose === 'sleep'} />
          {pose === 'sleep' && <Bed />}
          {kind === 'edit' && <EditPlace uid={uid} />}
          {kind === 'shoot' && <ShootPlace />}
          {kind === 'smm' && <SmmPlace />}
          {kind === 'sales' && <SalesPlace />}
          {kind === 'dev' && <DevPlace uid={uid} seed={seed} />}
          {kind === 'pm' && <PmPlace seed={seed} />}
          {kind === 'desk' && <DeskPlace />}

          <g transform={pose === 'sleep' ? 'translate(10 114) rotate(-90)' : 'translate(56 46) scale(1.2)'}>
            <g className={humanCls || undefined}>
              <NpcArt look={lk} size={52} work={typing && pose === 'stand'} label={name} />
              {pose === 'break' && (
                <g>
                  <rect x="27.4" y="30.4" width="7.4" height="8.4" rx="1.6" fill="#FFFFFF" stroke="#8B5E3C" strokeWidth=".8" />
                  <path d="M34.8 32.4 h1 a1.8 1.8 0 0 1 0 3.6 h-1" fill="none" stroke="#8B5E3C" strokeWidth=".8" />
                  <rect x="28.2" y="31.2" width="5.8" height="1.6" rx=".6" fill="#6B4226" />
                  <circle cx="30.1" cy="38" r="2.4" fill={lk.skin || SKIN} />
                  {[29.4, 31.1, 32.8].map((x, i) => (
                    <path key={x} className="rs-steam" style={delay(i * -0.7)} d={`M${x} 29 q-1 -2 0 -4 q1 -2 0 -4`}
                      fill="none" stroke="#94A3B8" strokeWidth=".7" strokeLinecap="round" opacity=".8" />
                  ))}
                </g>
              )}
              {pose === 'sleep' && (
                <g>
                  <circle cx="16.2" cy="19.6" r="2" fill={lk.skin || SKIN} />
                  <circle cx="23.8" cy="19.6" r="2" fill={lk.skin || SKIN} />
                  <path d="M14.6 19.4 Q16.2 21 17.8 19.4 M22.2 19.4 Q23.8 21 25.4 19.4" fill="none" stroke="#1B1F27" strokeWidth=".9" strokeLinecap="round" />
                </g>
              )}
            </g>
          </g>

          {pose === 'sleep' && (
            <>
              <path className="rs-breathe" d="M38 106 L38 92 Q40 84 50 84 L86 86 Q93 87 93 94 L93 106 Z" fill="#818CF8" />
              <path d="M40 92 Q60 88 92 92" stroke="#6366F1" strokeWidth="1" fill="none" opacity=".6" />
              <rect x="0" y="0" width="200" height="140" rx="14" fill="#0B1026" opacity=".32" />
              {[[44, 76, 7, 0], [52, 67, 8.5, -1], [61, 57, 10, -2]].map(([x, y, fs, d]) => (
                <text key={x} className="rs-z" style={delay(d)} x={x} y={y} fontSize={fs} fontWeight="800" fill="#E0E7FF" fontFamily={FONT}>z</text>
              ))}
            </>
          )}
          {act === 'joy' && <Confetti />}
          {act === 'work' && (
            <g transform={`translate(${fx} ${fy})`}>
              <path className="rs-spark" d="M0 -7 L1.6 -1.6 L7 0 L1.6 1.6 L0 7 L-1.6 1.6 L-7 0 L-1.6 -1.6 Z" fill="#FDE047" stroke="#CA8A04" strokeWidth=".6" />
            </g>
          )}
        </svg>

        <button ref={hitRef} type="button" className="rs-hit" aria-label={`${name}: действия`} title={`${name} — ${stateWord}`}
          aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen((v) => !v)}
          style={hitBox(hx, hy, hw, hh)} />

        {open && menu && menu.length > 0 && (
          <div id={menuId} className="rs-menu rs-menu--list" role="group" aria-label="Действия">
            {menu.map((m, i) => (
              <button key={m.id} ref={i === 0 ? firstRef : undefined} type="button" className="rs-lbtn" disabled={m.disabled}
                onClick={() => pickItem(m.id)}>
                <span aria-hidden="true" className="rs-lico">{m.icon}</span>{m.label}
              </button>
            ))}
          </div>
        )}
        {open && !(menu && menu.length > 0) && (
          <div id={menuId} className="rs-menu" role="group" aria-label="Действия">
            {MENU.map((m, i) => (
              <button key={m.a} ref={i === 0 ? firstRef : undefined} type="button" className="rs-mbtn"
                aria-label={m.label} title={m.label} onClick={() => run(m.a)}>
                <span aria-hidden="true">{m.icon}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default memo(RoleScene)
