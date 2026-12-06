import { createElement, type ComponentType } from 'react'
import { PANEL_ID } from '../shared/contract'
import { VoicePetPanel } from './VoicePetPanel'

interface ClientContext {
  slots: {
    inject(name: string, register: () => unknown): unknown
    register<Props extends object>(slot: Record<string, unknown>, component: ComponentType<Props>): unknown
  }
  layout: {
    selectPanel(id: string): void
  }
}

export const inject = ['slots', 'layout']

export function apply(ctx: ClientContext): void {
  // main 装页面，sidebar.panellist 装入口。两个槽位使用相同的面板 ID。
  ctx.slots.inject('main', () =>
    ctx.slots.register({ name: 'main', key: PANEL_ID }, VoicePetPanel),
  )

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: PANEL_ID,
        label: () => '语音桌宠',
        inject: () => ({ openPanel: () => ctx.layout.selectPanel(PANEL_ID) }),
      },
      PetIcon,
    ),
  )
}

function PetIcon({ openPanel }: { openPanel?: () => void }) {
  return createElement('span', { onClick: openPanel, 'aria-hidden': true }, '🐾')
}
