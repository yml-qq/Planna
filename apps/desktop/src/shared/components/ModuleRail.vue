<script setup lang="ts">
import {
  Check,
  ChevronRight,
  CircleQuestionMark,
  Keyboard,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Search,
  Settings,
  Sun,
  X
} from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, ref, type Component } from 'vue'
import { PRIMARY_MODULES, type ModuleId } from '../../app/navigation'
import { MODULE_ICONS } from '../../app/icons'
import { useWorkspaceStore } from '../../app/workspace'
import type { Theme } from '../../prefs'
import { cn } from '../lib/cn'
import { formatShortcut, SHORTCUT_ACTIONS } from '../shortcuts'
import UserAvatar from './UserAvatar.vue'

const props = defineProps<{
  active: ModuleId
  theme: Theme
  signedIn: boolean
  offline?: boolean
  displayName?: string
  accountEmail?: string
}>()

const emit = defineEmits<{
  select: [id: ModuleId]
  search: []
  setTheme: [theme: Theme]
  account: []
  personalize: []
  shortcutSettings: []
  signOut: []
}>()

const workspace = useWorkspaceStore()

const THEME_OPTIONS: Array<{ value: Theme; label: string; icon: Component }> = [
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
  { value: 'auto', label: '跟随系统', icon: Monitor }
]

const menuOpen = ref(false)
const themeOpen = ref(false)
const dialog = ref<'shortcuts' | 'help' | null>(null)
const dialogShortcuts = computed(() =>
  SHORTCUT_ACTIONS.filter((action) => action.group === '全局').map((action) => {
    const binding = workspace.shortcuts[action.id]
    return {
      id: action.id,
      label: action.label,
      keys: binding ? formatShortcut(binding) : '未设置'
    }
  })
)
const accountMenu = ref<HTMLElement | null>(null)
const menuPanel = ref<HTMLElement | null>(null)
const themeLabel = computed(
  () => THEME_OPTIONS.find((option) => option.value === props.theme)?.label ?? '浅色'
)
const accountLabel = computed(() => props.displayName?.trim() || 'Planna 用户')
const accountSubtitle = computed(() =>
  props.offline ? '离线模式' : props.signedIn ? '已登录同步' : props.accountEmail ? '本地优先' : '本地优先'
)

function onKeydown(event: KeyboardEvent): void {
  if (menuOpen.value || dialog.value) return
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End']
  if (!keys.includes(event.key)) return
  const current = event.currentTarget
  if (!(current instanceof HTMLElement)) return
  const buttons = [...current.querySelectorAll<HTMLButtonElement>('button[data-module]')]
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  if (index < 0) return
  event.preventDefault()
  const next =
    event.key === 'Home' ? 0
    : event.key === 'End' ? buttons.length - 1
    : event.key === 'ArrowDown' ? (index + 1) % buttons.length
    : (index - 1 + buttons.length) % buttons.length
  buttons[next]?.focus()
}

function closeMenu(): void {
  menuOpen.value = false
  themeOpen.value = false
}

async function toggleMenu(): Promise<void> {
  menuOpen.value = !menuOpen.value
  themeOpen.value = false
  if (!menuOpen.value) return
  await nextTick()
  menuPanel.value?.querySelector<HTMLElement>('button[role="menuitem"]')?.focus()
}

function chooseTheme(value: Theme): void {
  emit('setTheme', value)
  closeMenu()
}

function openAccount(): void {
  closeMenu()
  emit('account')
}

function openPersonalize(): void {
  closeMenu()
  emit('personalize')
}

function openSettings(): void {
  closeMenu()
  emit('select', 'settings')
}

function openShortcuts(): void {
  closeMenu()
  dialog.value = 'shortcuts'
}

function openHelp(): void {
  closeMenu()
  dialog.value = 'help'
}

function openShortcutSettings(): void {
  closeMenu()
  dialog.value = null
  emit('shortcutSettings')
}

function signOut(): void {
  closeMenu()
  emit('signOut')
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!menuOpen.value) return
  const target = event.target
  if (accountMenu.value && target instanceof Node && accountMenu.value.contains(target)) return
  closeMenu()
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  if (dialog.value) {
    dialog.value = null
    return
  }
  if (menuOpen.value) closeMenu()
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  window.addEventListener('keydown', onWindowKeydown)
})

onUnmounted(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  window.removeEventListener('keydown', onWindowKeydown)
})
</script>

<template>
  <nav
    class="app-rail flex h-full w-[var(--rail)] shrink-0 flex-col items-center border-r border-[var(--border)] bg-[var(--rail-bg)] py-3"
    aria-label="模块"
    data-tauri-drag-region="deep"
    @keydown="onKeydown"
  >
    <button
      type="button"
      class="group relative grid size-9 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
      aria-label="搜索或跳转"
      @click="emit('search')"
    >
      <Search :size="17" aria-hidden="true" />
      <span class="rail-tip" aria-hidden="true">搜索或跳转</span>
    </button>

    <div class="mt-2 flex w-full flex-1 flex-col items-center gap-2">
      <button
        v-for="item in PRIMARY_MODULES"
        :key="item.id"
        type="button"
        data-module
        :class="
          cn(
            'group relative grid size-9 place-items-center rounded-lg transition-colors duration-150',
            active === item.id
              ? 'bg-[var(--fill-strong)] text-[var(--text)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
          )
        "
        :aria-current="active === item.id ? 'page' : undefined"
        :aria-label="item.label"
        @click="emit('select', item.id)"
      >
        <component
          :is="MODULE_ICONS[item.id]"
          :size="18"
          :stroke-width="active === item.id ? 2 : 1.75"
          aria-hidden="true"
        />
        <span class="rail-tip" aria-hidden="true">{{ item.label }}</span>
      </button>
    </div>

    <div class="mt-auto flex flex-col items-center">
      <div ref="accountMenu" class="relative">
        <button
          type="button"
          class="group relative size-9 rounded-full shadow-[0_2px_8px_rgba(139,92,246,0.3)] transition-transform hover:scale-105"
          aria-label="账户菜单"
          aria-haspopup="menu"
          :aria-expanded="menuOpen"
          @click="toggleMenu"
        >
          <UserAvatar :avatar="workspace.avatar" :name="accountLabel" size="md" />
          <span class="rail-tip bottom-0" aria-hidden="true">账户</span>
        </button>

        <div
          v-if="menuOpen"
          ref="menuPanel"
          class="absolute bottom-0 left-[calc(100%+8px)] z-50 w-[252px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)] py-1.5 shadow-[var(--shadow-overlay)]"
          role="menu"
          aria-label="账户菜单"
        >
          <button
            type="button"
            role="menuitem"
            class="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-[var(--fill)]"
            :title="props.accountEmail || '账户'"
            @click="openAccount"
          >
            <span class="sr-only">账户：</span>
            <UserAvatar :avatar="workspace.avatar" :name="accountLabel" size="md" />
            <div class="min-w-0 flex-1">
              <p class="m-0 truncate text-[13px] font-medium">{{ accountLabel }}</p>
              <p class="mt-0.5 mb-0 truncate text-[11px] text-[var(--text-muted)]">
                {{ accountSubtitle }}
              </p>
            </div>
            <ChevronRight
              :size="14"
              class="shrink-0 text-[var(--text-soft)]"
              aria-hidden="true"
            />
          </button>

          <div class="border-t border-[var(--border)] p-1">
            <button
              type="button"
              role="menuitem"
              class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              :aria-expanded="themeOpen"
              @click="themeOpen = !themeOpen"
            >
              <Sun :size="15" class="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">主题</span>
              <span class="shrink-0 text-[10.5px] text-[var(--text-soft)]">{{ themeLabel }}</span>
              <ChevronRight
                :size="13"
                :class="cn('shrink-0 text-[var(--text-soft)] transition-transform', themeOpen && 'rotate-90')"
                aria-hidden="true"
              />
            </button>

            <div
              v-if="themeOpen"
              class="mb-1 ml-7 grid gap-0.5 border-l border-[var(--border)] pl-2"
              role="group"
              aria-label="主题"
            >
              <button
                v-for="option in THEME_OPTIONS"
                :key="option.value"
                type="button"
                role="menuitem"
                class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[12px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                :aria-pressed="theme === option.value"
                @click="chooseTheme(option.value)"
              >
                <component :is="option.icon" :size="13" class="shrink-0" aria-hidden="true" />
                <span class="min-w-0 flex-1">{{ option.label }}</span>
                <Check
                  v-if="theme === option.value"
                  :size="13"
                  class="shrink-0 text-[var(--accent)]"
                  aria-hidden="true"
                />
              </button>
            </div>

            <button
              type="button"
              role="menuitem"
              class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              @click="openPersonalize"
            >
              <Palette :size="15" class="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">个性化</span>
            </button>

            <button
              type="button"
              role="menuitem"
              class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              @click="openSettings"
            >
              <Settings :size="15" class="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">设置</span>
            </button>

            <button
              type="button"
              role="menuitem"
              class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              @click="openShortcuts"
            >
              <Keyboard :size="15" class="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">快捷键</span>
            </button>

            <div class="my-1 border-t border-[var(--border)]" />

            <button
              type="button"
              role="menuitem"
              class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              @click="openHelp"
            >
              <CircleQuestionMark
                :size="15"
                class="shrink-0 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 truncate">帮助</span>
              <ChevronRight
                :size="13"
                class="shrink-0 text-[var(--text-soft)]"
                aria-hidden="true"
              />
            </button>

            <button
              v-if="props.signedIn || props.offline"
              type="button"
              role="menuitem"
              class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              @click="signOut"
            >
              <LogOut :size="15" class="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate">退出登录</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </nav>

  <Teleport to="body">
    <div
      v-if="dialog"
      class="fixed inset-0 z-[60] grid place-items-center bg-black/35 p-4 backdrop-blur-[2px]"
      @click.self="dialog = null"
    >
      <div
        class="w-[min(420px,100%)] rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 text-[var(--text)] shadow-[var(--shadow-overlay)]"
        role="dialog"
        aria-modal="true"
        :aria-label="dialog === 'help' ? '帮助' : '快捷键'"
      >
        <div class="flex items-start justify-between gap-3">
          <h2 class="m-0 text-[15px] font-semibold tracking-[-0.01em]">
            {{ dialog === 'help' ? '帮助' : '快捷键' }}
          </h2>
          <button
            type="button"
            class="grid size-7 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label="关闭"
            @click="dialog = null"
          >
            <X :size="15" aria-hidden="true" />
          </button>
        </div>

        <template v-if="dialog === 'shortcuts'">
          <dl class="mt-4 grid gap-2">
            <div
              v-for="shortcut in dialogShortcuts"
              :key="shortcut.id"
              class="flex items-center justify-between gap-3 text-[12px]"
            >
              <dt class="text-[var(--text-secondary)]">{{ shortcut.label }}</dt>
              <dd class="m-0">
                <kbd
                  class="rounded-md border border-[var(--border)] bg-[var(--fill)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text)]"
                >
                  {{ shortcut.keys }}
                </kbd>
              </dd>
            </div>
          </dl>
        </template>
        <template v-else>
          <p class="mt-3 mb-0 text-[12px] leading-5 text-[var(--text-secondary)]">
            Planna 是本地优先的任务与时间助手。任务先保存在本机，登录后可同步到其他设备。
          </p>
          <p class="mt-2 mb-0 text-[12px] leading-5 text-[var(--text-muted)]">
            如果遇到问题，可以查看项目文档或联系维护者。
          </p>
        </template>

        <div class="mt-5 flex justify-end gap-2">
          <button
            v-if="dialog === 'shortcuts'"
            type="button"
            class="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-[12px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
            @click="openShortcutSettings"
          >
            自定义快捷键
          </button>
          <button
            type="button"
            class="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-[12px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
            @click="dialog = null"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
