import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import RoleScene, { presenceToSceneState, roleSceneKind, type RoleSceneKind, type RoleSceneProps, type RoleSceneState } from './RoleScene'

// «Игра» (05.12.2026): человечек занят своим делом — сцены по ролям и маленькое меню.
const look = { skin: '#E0AC83', hair: '#2F3A4A', hairStyle: 'short', shirt: '#2DD4BF', acc: 'none' } as const

const ROLES: [string, RoleSceneKind][] = [
  ['video_editor', 'edit'], ['designer', 'edit'], ['Монтажёр', 'edit'],
  ['videographer', 'shoot'], ['Видеограф', 'shoot'],
  ['smm_specialist', 'smm'], ['targetologist', 'smm'], ['stories_checker', 'smm'], ['СММ-специалист', 'smm'],
  ['sales_manager_smm', 'sales'], ['sales_manager_dev', 'sales'], ['Менеджер по продажам', 'sales'], ['Менеджер продаж (СММ)', 'sales'],
  ['developer', 'dev'], ['Разработчик', 'dev'],
  ['pm_dev', 'pm'], ['producer', 'pm'], ['smm_director', 'pm'], ['dev_director', 'pm'], ['Руководитель СММ', 'pm'],
  ['accountant', 'desk'], ['', 'desk'],
]
const STATES: RoleSceneState[] = ['working', 'break', 'home']

const scene = (role: string, state: RoleSceneState, extra: Partial<RoleSceneProps> = {}) =>
  render(<RoleScene role={role} userId="u1" name="Аня" look={look} gender="f" state={state} {...extra} />)

afterEach(() => { vi.useRealTimers() })

describe('roleSceneKind', () => {
  it.each(ROLES)('%s → %s', (role, kind) => { expect(roleSceneKind(role)).toBe(kind) })

  it('«Смены» → состояние сцены', () => {
    expect(presenceToSceneState('working')).toBe('working')
    expect(presenceToSceneState('work')).toBe('working')
    expect(presenceToSceneState('break')).toBe('break')
    for (const p of ['away', 'vacation', 'off', 'sleep', null] as const) expect(presenceToSceneState(p)).toBe('home')
  })
})

describe('RoleScene: каждая роль в каждом состоянии', () => {
  for (const [role, kind] of ROLES.filter(([r]) => /^[a-z_]+$/.test(r))) {
    for (const state of STATES) {
      it(`${role} / ${state}`, () => {
        const { container } = scene(role, state)
        const root = screen.getByRole('group', { name: /^Аня:/ })
        expect(root).toHaveAttribute('data-kind', kind)
        expect(root).toHaveAttribute('data-state', state)
        expect(root).toHaveAttribute('data-pose', state === 'working' ? 'stand' : state === 'break' ? 'break' : 'sleep')
        expect(root.className).toContain(state === 'working' ? 'rs-busy' : 'rs-idle')
        expect(container.querySelector('svg.rs-svg')).toBeInTheDocument()
        // человечек нарисован, кнопка по нему одна
        expect(container.querySelector('svg.rs-svg svg[role="img"]')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Аня: действия' })).toBeInTheDocument()
        expect(container.querySelectorAll('.rs-steam').length).toBe(state === 'break' ? 3 : 0)
        expect(container.querySelectorAll('.rs-z').length).toBe(state === 'home' ? 3 : 0)
      })
    }
  }

  it('у каждой роли — своё рабочее место', () => {
    expect(scene('videographer', 'working').container.textContent).toContain('REC')
    expect(scene('developer', 'working').container.textContent).toContain('✓ build')
    expect(scene('sales_manager_smm', 'working').container.textContent).toContain('сделка')
    expect(scene('smm_specialist', 'working').container.querySelectorAll('.rs-float').length).toBe(5)
    expect(scene('video_editor', 'working').container.querySelector('.rs-clips')).toBeInTheDocument()
    expect(scene('pm_dev', 'working').container.querySelector('.rs-card')).toBeInTheDocument()
    expect(scene('accountant', 'working').container.querySelector('.rs-sheet')).toBeInTheDocument()
  })

  it('пузырь задачи — только если она передана', () => {
    const { container, unmount } = scene('developer', 'working', { task: 'Лендинг для Namo' })
    const bubble = container.querySelector('.rs-task')
    expect(bubble).toHaveTextContent('Лендинг для Namo')
    expect(bubble).toHaveAttribute('title', 'Лендинг для Namo')
    unmount()
    expect(scene('developer', 'working').container.querySelector('.rs-task')).toBeNull()
  })
})

describe('RoleScene: управление', () => {
  it('клик по человечку открывает меню из четырёх кнопок, Esc закрывает', () => {
    scene('developer', 'working')
    const hit = screen.getByRole('button', { name: 'Аня: действия' })
    expect(hit).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(hit)
    expect(hit).toHaveAttribute('aria-expanded', 'true')
    const menu = screen.getByRole('group', { name: 'Действия' })
    for (const label of ['Помахать', 'Порадоваться', 'Перерыв на кофе', 'Сделать дело']) {
      const b = screen.getByRole('button', { name: label })
      expect(menu).toContainElement(b)
      expect(b).toHaveAttribute('title', label)
    }
    expect(screen.getByRole('button', { name: 'Помахать' })).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('group', { name: 'Действия' })).toBeNull()
    expect(hit).toHaveFocus()
  })

  it('клик мимо сцены закрывает меню', () => {
    scene('developer', 'working')
    fireEvent.click(screen.getByRole('button', { name: 'Аня: действия' }))
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('group', { name: 'Действия' })).toBeNull()
  })

  it('действие — только игра: onAction, временная поза и возврат', () => {
    vi.useFakeTimers()
    const onAction = vi.fn()
    scene('video_editor', 'home', { onAction })
    const root = screen.getByRole('group', { name: 'Аня: спит' })
    fireEvent.click(screen.getByRole('button', { name: 'Аня: действия' }))
    fireEvent.click(screen.getByRole('button', { name: 'Перерыв на кофе' }))
    expect(onAction).toHaveBeenCalledWith('coffee')
    expect(screen.queryByRole('group', { name: 'Действия' })).toBeNull()
    expect(root).toHaveAttribute('data-pose', 'break')
    expect(root).toHaveAttribute('data-state', 'home')
    act(() => { vi.advanceTimersByTime(6000) })
    expect(root).toHaveAttribute('data-pose', 'sleep')
  })

  it('«Порадоваться» — конфетти, «Сделать дело» — рывок работы', () => {
    vi.useFakeTimers()
    const { container } = scene('developer', 'break')
    const hit = screen.getByRole('button', { name: 'Аня: действия' })
    fireEvent.click(hit)
    fireEvent.click(screen.getByRole('button', { name: 'Порадоваться' }))
    expect(container.querySelectorAll('.rs-confetti').length).toBeGreaterThan(0)
    act(() => { vi.advanceTimersByTime(1700) })
    expect(container.querySelector('.rs-confetti')).toBeNull()
    fireEvent.click(hit)
    fireEvent.click(screen.getByRole('button', { name: 'Сделать дело' }))
    const root = screen.getByRole('group', { name: /^Аня:/ })
    expect(root.className).toContain('rs-a-work')
    expect(root.className).toContain('rs-busy')
    expect(container.querySelector('.rs-spark')).toBeInTheDocument()
  })

  it('свои пункты меню: подписи словами, выбор — onMenu(id), меню закрывается', () => {
    const onMenu = vi.fn()
    scene('smm_specialist', 'working', {
      menu: [{ id: 'goal', icon: '🌱', label: 'Отметить цель' }, { id: 'shop', icon: '🛒', label: 'Магазин' }],
      onMenu,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Аня: действия' }))
    expect(screen.queryByRole('button', { name: 'Помахать' })).toBeNull()
    expect(screen.getByRole('button', { name: /Отметить цель/ })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: /Магазин/ }))
    expect(onMenu).toHaveBeenCalledWith('shop')
    expect(screen.queryByRole('group', { name: 'Действия' })).toBeNull()
  })
})
