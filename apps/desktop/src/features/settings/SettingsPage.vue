<script setup lang="ts">
import {
  Check,
  Cloud,
  Keyboard,
  Laptop,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  Sun,
  UserPlus,
  X
} from '@lucide/vue'
import { useMediaQuery } from '@vueuse/core'
import { computed, onMounted, onUnmounted, ref, watch, type Component } from 'vue'
import { useRouter } from 'vue-router'
import { useShellStore } from '../../app/shell-store'
import { useWorkspaceStore } from '../../app/workspace'
import type { Theme } from '../../prefs'
import type { DeviceSession } from '../../api'
import {
  THEME_PALETTES,
  type PaletteId,
  type ThemePalette
} from '../../shared/design/palettes'
import {
  bindingFromKeyboardEvent,
  findShortcutConflict,
  formatShortcut,
  SHORTCUT_ACTIONS,
  SHORTCUT_GROUP_LABELS,
  shortcutTokens,
  type ShortcutActionDefinition,
  type ShortcutActionId,
  type ShortcutGroup
} from '../../shared/shortcuts'
import ConfirmDialog from '../../shared/components/ConfirmDialog.vue'
import UserAvatarView from '../../shared/components/UserAvatar.vue'
import type { UserAvatar } from '../../shared/avatar'
import AvatarDialog from './AvatarDialog.vue'
import ReminderSettingsSection from '../reminders/ReminderSettingsSection.vue'
import WindowBehaviorSection from './WindowBehaviorSection.vue'
import Button from '../../shared/components/ui/Button.vue'
import Kbd from '../../shared/components/ui/Kbd.vue'
import Input from '../../shared/components/ui/Input.vue'
import { cn } from '../../shared/lib/cn'
import {
  accountErrorText,
  cooldownLabel,
  formatDeviceTime,
  platformLabel,
  validateEmailChange,
  validatePasswordChange,
  type EmailChangeErrors,
  type PasswordChangeErrors
} from '../auth/auth'

type SettingsCategory = 'sync' | 'appearance' | 'shortcuts'

const SETTINGS_CATEGORIES: ReadonlyArray<{
  id: SettingsCategory
  label: string
  icon: Component
}> = [
  { id: 'sync', label: '账号与同步', icon: Cloud },
  { id: 'appearance', label: '个性化', icon: Palette },
  { id: 'shortcuts', label: '快捷键', icon: Keyboard }
]

const router = useRouter()
const shell = useShellStore()
const workspace = useWorkspaceStore()
const activeCategory = computed<SettingsCategory>(() => {
  if (shell.pageId === 'sync') return 'sync'
  if (shell.pageId === 'shortcuts') return 'shortcuts'
  return 'appearance'
})
const recordingAction = ref<ShortcutActionId | null>(null)
const shortcutFeedback = ref<string | null>(null)
const shortcutError = ref<string | null>(null)
const shortcutGroups = computed(() => {
  const groups: Array<{
    group: ShortcutGroup
    title: string
    description: string
    actions: ShortcutActionDefinition[]
  }> = []
  for (const action of SHORTCUT_ACTIONS) {
    const existing = groups.find((entry) => entry.group === action.group)
    if (existing) existing.actions.push(action)
    else
      groups.push({
        group: action.group,
        title: SHORTCUT_GROUP_LABELS[action.group].title,
        description: SHORTCUT_GROUP_LABELS[action.group].description,
        actions: [action]
      })
  }
  return groups
})

function shortcutBinding(actionId: ShortcutActionId): string {
  return workspace.shortcuts[actionId]
}

function shortcutTokensFor(actionId: ShortcutActionId): string[] {
  return shortcutTokens(shortcutBinding(actionId))
}
const recordingActionLabel = computed(() => {
  if (!recordingAction.value) return ''
  return SHORTCUT_ACTIONS.find((action) => action.id === recordingAction.value)?.label ?? ''
})
const confirmExit = ref(false)
const avatarDialogOpen = ref(false)
const deviceToRevoke = ref<DeviceSession | null>(null)
const confirmRevokeOthers = ref(false)
const passwordForm = ref({ currentPassword: '', newPassword: '', confirmPassword: '' })
const passwordErrors = ref<PasswordChangeErrors>({})
const passwordSuccess = ref<string | null>(null)
const emailForm = ref({ newEmail: '', confirmEmail: '', currentPassword: '', code: '' })
const emailErrors = ref<EmailChangeErrors>({})
const emailSuccess = ref<string | null>(null)
const emailCooldown = ref(0)
let emailCooldownTimer: number | null = null
const theme = computed(() => workspace.theme)
const palette = computed(() => workspace.palette)
const compact = computed(() => workspace.compact)
const prefersDark = useMediaQuery('(prefers-color-scheme: dark)')
const isDark = computed(
  () => theme.value === 'dark' || (theme.value === 'auto' && prefersDark.value)
)
const accountError = computed(() => accountErrorText(workspace.accountError))
const devicesError = computed(() => accountErrorText(workspace.devicesError))
const accountName = computed(
  () => workspace.user?.nickname || workspace.cachedAccount?.nickname || 'Planna 用户'
)
const accountEmail = computed(
  () => workspace.user?.email || workspace.cachedAccount?.email || ''
)
const otherDeviceCount = computed(
  () => workspace.devices.filter((device) => !device.isCurrent).length
)

function paletteTokens(option: ThemePalette) {
  return isDark.value ? option.dark : option.light
}

const themes: Array<{ value: Theme; label: string; icon: Component }> = [
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
  { value: 'auto', label: '跟随系统', icon: Monitor }
]

function selectCategory(category: SettingsCategory): void {
  stopRecording()
  shortcutFeedback.value = null
  shortcutError.value = null
  shell.pageId = category
}

function saveAvatar(avatar: UserAvatar): void {
  workspace.setAvatar(avatar)
  avatarDialogOpen.value = false
}

function stopRecording(): void {
  recordingAction.value = null
  shortcutFeedback.value = null
  shortcutError.value = null
  window.removeEventListener('keydown', onRecordKeydown, true)
  window.removeEventListener('pointerdown', stopRecording, true)
}

function onRecordKeydown(event: KeyboardEvent): void {
  const actionId = recordingAction.value
  if (!actionId) return
  event.preventDefault()
  event.stopPropagation()
  if (
    event.key === 'Escape' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey
  ) {
    stopRecording()
    return
  }
  const binding = bindingFromKeyboardEvent(event)
  if (!binding) return
  const conflict = findShortcutConflict(workspace.shortcuts, actionId, binding)
  if (conflict) {
    shortcutError.value = `与「${conflict.label}」冲突，请换一个组合键。`
    return
  }
  const action = SHORTCUT_ACTIONS.find((candidate) => candidate.id === actionId)
  workspace.setShortcut(actionId, binding)
  stopRecording()
  shortcutError.value = null
  shortcutFeedback.value = `已将「${action?.label ?? ''}」设置为 ${formatShortcut(binding)}`
}

function startRecording(actionId: ShortcutActionId): void {
  stopRecording()
  shortcutError.value = null
  recordingAction.value = actionId
  window.addEventListener('keydown', onRecordKeydown, true)
  window.addEventListener('pointerdown', stopRecording, true)
}

function clearShortcut(action: ShortcutActionDefinition): void {
  stopRecording()
  workspace.setShortcut(action.id, '')
  shortcutError.value = null
  shortcutFeedback.value = `已清除「${action.label}」的快捷键`
}

function resetShortcut(action: ShortcutActionDefinition): void {
  stopRecording()
  const conflict = findShortcutConflict(workspace.shortcuts, action.id, action.defaultBinding)
  if (conflict) {
    shortcutError.value = `无法恢复默认：默认快捷键与「${conflict.label}」当前设置冲突。`
    return
  }
  workspace.setShortcut(action.id, action.defaultBinding)
  shortcutError.value = null
  shortcutFeedback.value = `已恢复「${action.label}」的默认快捷键`
}

function resetAllShortcuts(): void {
  stopRecording()
  workspace.resetAllShortcuts()
  shortcutError.value = null
  shortcutFeedback.value = '已恢复全部默认快捷键'
}

function setTheme(value: Theme): void {
  workspace.theme = value
}

function setPalette(value: PaletteId): void {
  workspace.palette = value
}

function toggleCompact(): void {
  workspace.compact = !workspace.compact
}

function openAuth(register = false): void {
  void router.push(
    register ? { path: '/auth', query: { mode: 'register' } } : { path: '/auth' }
  )
}

async function retryConnection(): Promise<void> {
  const ok = await workspace.restore()
  if (ok && workspace.status === 'signed_in') await workspace.refreshDevices()
}

function requestRevokeDevice(device: DeviceSession): void {
  deviceToRevoke.value = device
}

async function confirmRevokeDevice(): Promise<void> {
  const target = deviceToRevoke.value
  if (!target) return
  await workspace.revokeDevice(target)
  deviceToRevoke.value = null
}

async function confirmRevokeOthersAction(): Promise<void> {
  confirmRevokeOthers.value = false
  await workspace.revokeOtherDevices()
}

async function confirmSignOut(): Promise<void> {
  confirmExit.value = false
  await workspace.signOut()
}

function clearPasswordError(field: keyof PasswordChangeErrors): void {
  if (passwordErrors.value[field]) {
    const next = { ...passwordErrors.value }
    delete next[field]
    passwordErrors.value = next
  }
}

function clearEmailCooldown(): void {
  if (emailCooldownTimer !== null) {
    window.clearInterval(emailCooldownTimer)
    emailCooldownTimer = null
  }
}

function startEmailCooldown(seconds: number): void {
  clearEmailCooldown()
  emailCooldown.value = Math.max(1, Math.ceil(seconds))
  emailCooldownTimer = window.setInterval(() => {
    emailCooldown.value = Math.max(0, emailCooldown.value - 1)
    if (emailCooldown.value === 0) clearEmailCooldown()
  }, 1000)
}

function clearEmailError(field: keyof EmailChangeErrors): void {
  if (emailErrors.value[field]) {
    const next = { ...emailErrors.value }
    delete next[field]
    emailErrors.value = next
  }
}

async function sendEmailChangeCode(): Promise<void> {
  emailSuccess.value = null
  workspace.accountError = null
  const validation = validateEmailChange({ ...emailForm.value, code: '123456' })
  emailErrors.value = {
    newEmail: validation.newEmail,
    confirmEmail: validation.confirmEmail,
    currentPassword: validation.currentPassword
  }
  if (validation.newEmail || validation.confirmEmail || validation.currentPassword) return
  const ok = await workspace.requestEmailChangeCode(
    emailForm.value.newEmail,
    emailForm.value.currentPassword
  )
  if (ok) {
    startEmailCooldown(60)
    emailSuccess.value = '验证码已发送到新邮箱'
  } else if (workspace.accountRetryAfter) {
    startEmailCooldown(workspace.accountRetryAfter)
  }
}

async function submitEmailChange(): Promise<void> {
  emailSuccess.value = null
  workspace.accountError = null
  const validation = validateEmailChange(emailForm.value)
  emailErrors.value = validation
  if (Object.keys(validation).length > 0) return
  const ok = await workspace.changeEmail({
    newEmail: emailForm.value.newEmail,
    currentPassword: emailForm.value.currentPassword,
    code: emailForm.value.code
  })
  if (ok) {
    emailForm.value = { newEmail: '', confirmEmail: '', currentPassword: '', code: '' }
    emailErrors.value = {}
    clearEmailCooldown()
    emailCooldown.value = 0
    emailSuccess.value = '邮箱已修改，其他设备已退出登录'
  } else if (workspace.accountError === 'RATE_LIMITED' && workspace.accountRetryAfter) {
    startEmailCooldown(workspace.accountRetryAfter)
  }
}

async function submitPasswordChange(): Promise<void> {
  passwordSuccess.value = null
  workspace.accountError = null
  const validation = validatePasswordChange(passwordForm.value)
  passwordErrors.value = validation
  if (Object.keys(validation).length > 0) return
  const ok = await workspace.changePassword({ ...passwordForm.value })
  if (ok) {
    passwordForm.value = { currentPassword: '', newPassword: '', confirmPassword: '' }
    passwordErrors.value = {}
    passwordSuccess.value = '密码已修改，其他设备已退出登录'
  }
}

onUnmounted(() => {
  clearEmailCooldown()
  stopRecording()
})

onMounted(() => {
  if (shell.pageId === 'sync' && workspace.status === 'signed_in') {
    void workspace.refreshDevices()
  }
})

watch(
  () => shell.pageId,
  (page) => {
    if (page === 'sync' && workspace.status === 'signed_in') {
      void workspace.refreshDevices()
    }
  }
)

watch(
  () => workspace.status,
  (status) => {
    if (status === 'signed_in' && shell.pageId === 'sync') {
      void workspace.refreshDevices()
    }
  }
)
</script>

<template>
  <section
    class="-mt-8 flex h-[calc(100%+2rem)] min-h-0 w-full bg-[var(--panel)]"
    aria-label="设置"
  >
    <aside
      class="flex h-full min-h-0 w-[220px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--list-bg)] pt-4"
      aria-label="设置分类"
    >
      <header class="flex shrink-0 items-center px-4 pt-2 pb-3">
        <h1 class="m-0 text-[16px] font-bold tracking-[-0.01em] text-[var(--text)]">设置</h1>
      </header>
      <nav class="shrink-0 px-2" aria-label="设置分类">
        <ul class="m-0 flex list-none flex-col gap-0.5 p-0">
          <li v-for="item in SETTINGS_CATEGORIES" :key="item.id">
            <button
              type="button"
              :class="
                cn(
                  'flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px] transition-colors',
                  activeCategory === item.id
                    ? 'bg-[var(--fill-strong)] font-medium text-[var(--text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                )
              "
              :aria-current="activeCategory === item.id ? 'page' : undefined"
              @click="selectCategory(item.id)"
            >
              <component
                :is="item.icon"
                :size="15"
                :class="
                  activeCategory === item.id
                    ? 'shrink-0 text-[var(--text)]'
                    : 'shrink-0 text-[var(--text-muted)]'
                "
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
            </button>
          </li>
        </ul>
      </nav>
    </aside>

    <div class="min-h-0 min-w-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-xl px-6 py-6">
        <template v-if="activeCategory === 'sync'">
        <header>
          <h1 class="m-0 text-[17px] font-semibold tracking-[-0.01em]">账号与同步</h1>
          <p class="mt-1 mb-0 text-[12px] leading-5 text-[var(--text-muted)]">
            登录后任务会在设备之间同步；未登录时数据只保存在这台电脑，仍可离线使用。
          </p>
        </header>

        <template v-if="workspace.status === 'signed_in'">
          <div
            class="mt-4 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-4"
          >
            <div class="flex flex-wrap items-center gap-3">
              <UserAvatarView :avatar="workspace.avatar" :name="accountName" size="lg" />
              <div class="min-w-0 flex-1">
                <p class="m-0 truncate text-[13px] font-medium">{{ accountName }}</p>
                <p class="mt-0.5 mb-0 truncate text-[11px] text-[var(--text-muted)]">
                  {{ accountEmail }}
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <span
                  class="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-1 text-[10.5px] font-medium text-[var(--accent)]"
                >
                  <Cloud :size="12" aria-hidden="true" />
                  已登录
                </span>
                <Button variant="secondary" size="sm" @click="avatarDialogOpen = true">
                  更换头像
                </Button>
              </div>
            </div>
            <p class="mt-3 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
              本地任务仍是这台电脑的主副本；你的登录状态会安全保存在本机。
            </p>
            <p
              v-if="workspace.lastSync"
              class="mt-3 mb-0 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-[12px] text-[var(--text-secondary)]"
            >
              已推送 {{ workspace.lastSync.pushed }} 项，已拉取 {{ workspace.lastSync.pulled }} 项
              <template v-if="workspace.lastSync.conflicts.length > 0">
                ，{{ workspace.lastSync.conflicts.length }} 项冲突
              </template>
            </p>
            <div class="mt-4 flex flex-wrap gap-2">
              <Button :disabled="workspace.busy" @click="workspace.sync()">
                <RefreshCw :size="14" aria-hidden="true" />立即同步
              </Button>
              <Button variant="secondary" :disabled="workspace.busy" @click="confirmExit = true">
                <LogOut :size="14" aria-hidden="true" />退出登录
              </Button>
            </div>
          </div>

          <section
            class="mt-3 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-4"
            aria-label="设备会话"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="m-0 text-[13px] font-medium">设备会话</p>
                <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
                  查看当前登录的设备。退出的设备需要重新登录才能继续同步。
                </p>
              </div>
              <button
                type="button"
                class="grid size-7 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                :disabled="workspace.devicesLoading"
                aria-label="刷新设备列表"
                title="刷新设备列表"
                @click="workspace.refreshDevices()"
              >
                <RefreshCw
                  :size="14"
                  :class="workspace.devicesLoading && 'animate-spin'"
                  aria-hidden="true"
                />
              </button>
            </div>

            <p
              v-if="devicesError"
              class="mt-3 mb-0 rounded-lg border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger)]"
              role="alert"
            >
              {{ devicesError }}
            </p>

            <p
              v-if="workspace.devicesLoading && workspace.devices.length === 0"
              class="mt-3 mb-0 text-[12px] text-[var(--text-muted)]"
              role="status"
            >
              正在加载设备…
            </p>
            <p
              v-else-if="workspace.devices.length === 0 && !devicesError"
              class="mt-3 mb-0 text-[12px] text-[var(--text-muted)]"
            >
              暂无其他设备会话。
            </p>
            <ul v-else class="mt-3 m-0 grid list-none gap-2 p-0">
              <li
                v-for="device in workspace.devices"
                :key="device.id"
                class="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2.5"
              >
                <span
                  class="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--fill)] text-[var(--text-secondary)]"
                  aria-hidden="true"
                >
                  <Laptop :size="15" />
                </span>
                <div class="min-w-0 flex-1">
                  <p class="m-0 flex flex-wrap items-center gap-1.5 text-[12px] font-medium">
                    <span class="truncate">{{ device.deviceName || '未命名设备' }}</span>
                    <span
                      v-if="device.isCurrent"
                      class="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]"
                    >
                      当前设备
                    </span>
                  </p>
                  <p class="mt-0.5 mb-0 truncate text-[10.5px] text-[var(--text-muted)]">
                    {{ platformLabel(device.platform) }} · 登录于
                    {{ formatDeviceTime(device.createdAt) }}
                  </p>
                </div>
                <Button
                  v-if="!device.isCurrent"
                  variant="ghost"
                  size="sm"
                  :disabled="workspace.devicesLoading"
                  @click="requestRevokeDevice(device)"
                >
                  退出该设备
                </Button>
                <span
                  v-else
                  class="shrink-0 text-[10.5px] text-[var(--text-soft)]"
                >
                  当前会话
                </span>
              </li>
            </ul>

            <div v-if="otherDeviceCount > 0" class="mt-3 flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                :disabled="workspace.devicesLoading"
                @click="confirmRevokeOthers = true"
              >
                退出其他设备（{{ otherDeviceCount }}）
              </Button>
            </div>
          </section>

          <section
            class="mt-3 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-4"
            aria-label="修改密码"
          >
            <p class="m-0 text-[13px] font-medium">修改密码</p>
            <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
              修改后其他已登录设备会被退出，当前设备保持登录。
            </p>
            <form class="mt-3 grid gap-3" novalidate @submit.prevent="submitPasswordChange">
              <label class="grid gap-1.5">
                <span class="text-[11px] font-medium text-[var(--text-muted)]">当前登录密码</span>
                <Input
                  v-model="passwordForm.currentPassword"
                  type="password"
                  autocomplete="current-password"
                  placeholder="输入当前密码"
                  aria-label="当前登录密码"
                  @input="clearPasswordError('currentPassword')"
                />
                <span
                  v-if="passwordErrors.currentPassword"
                  class="text-[11px] text-[var(--danger)]"
                  role="alert"
                >
                  {{ passwordErrors.currentPassword }}
                </span>
              </label>
              <label class="grid gap-1.5">
                <span class="text-[11px] font-medium text-[var(--text-muted)]">新登录密码</span>
                <Input
                  v-model="passwordForm.newPassword"
                  type="password"
                  autocomplete="new-password"
                  maxlength="128"
                  placeholder="12–128 个字符"
                  aria-label="新登录密码"
                  @input="clearPasswordError('newPassword')"
                />
                <span
                  v-if="passwordErrors.newPassword"
                  class="text-[11px] text-[var(--danger)]"
                  role="alert"
                >
                  {{ passwordErrors.newPassword }}
                </span>
                <span v-else class="text-[10.5px] leading-4 text-[var(--text-soft)]">
                  至少 12 个字符，且不能与当前密码相同。
                </span>
              </label>
              <label class="grid gap-1.5">
                <span class="text-[11px] font-medium text-[var(--text-muted)]">确认新密码</span>
                <Input
                  v-model="passwordForm.confirmPassword"
                  type="password"
                  autocomplete="new-password"
                  maxlength="128"
                  placeholder="再次输入新密码"
                  aria-label="确认新密码"
                  @input="clearPasswordError('confirmPassword')"
                />
                <span
                  v-if="passwordErrors.confirmPassword"
                  class="text-[11px] text-[var(--danger)]"
                  role="alert"
                >
                  {{ passwordErrors.confirmPassword }}
                </span>
              </label>
              <p
                v-if="passwordSuccess"
                class="m-0 rounded-lg border border-[color-mix(in_srgb,var(--success)_25%,transparent)] bg-[var(--accent-soft)] px-3 py-2 text-[12px] text-[var(--success)]"
                role="status"
              >
                {{ passwordSuccess }}
              </p>
              <div>
                <Button type="submit" :disabled="workspace.busy">
                  {{ workspace.busy ? '正在修改…' : '修改密码' }}
                </Button>
              </div>
            </form>
          </section>
          <section
            class="mt-3 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-4"
            aria-label="修改邮箱"
          >
            <p class="m-0 text-[13px] font-medium">修改邮箱</p>
            <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
              需要验证当前密码和新邮箱收到的验证码；修改后其他设备会被退出登录。
            </p>
            <form class="mt-3 grid gap-3" novalidate @submit.prevent="submitEmailChange">
              <label class="grid gap-1.5">
                <span class="text-[11px] font-medium text-[var(--text-muted)]">新邮箱地址</span>
                <Input
                  v-model="emailForm.newEmail"
                  type="email"
                  autocomplete="email"
                  placeholder="new@example.com"
                  aria-label="新邮箱地址"
                  @input="clearEmailError('newEmail')"
                />
                <span v-if="emailErrors.newEmail" class="text-[11px] text-[var(--danger)]" role="alert">
                  {{ emailErrors.newEmail }}
                </span>
              </label>
              <label class="grid gap-1.5">
                <span class="text-[11px] font-medium text-[var(--text-muted)]">确认新邮箱</span>
                <Input
                  v-model="emailForm.confirmEmail"
                  type="email"
                  autocomplete="email"
                  placeholder="再次输入新邮箱"
                  aria-label="确认新邮箱"
                  @input="clearEmailError('confirmEmail')"
                />
                <span
                  v-if="emailErrors.confirmEmail"
                  class="text-[11px] text-[var(--danger)]"
                  role="alert"
                >
                  {{ emailErrors.confirmEmail }}
                </span>
              </label>
              <label class="grid gap-1.5">
                <span class="text-[11px] font-medium text-[var(--text-muted)]">当前登录密码</span>
                <Input
                  v-model="emailForm.currentPassword"
                  type="password"
                  autocomplete="current-password"
                  placeholder="输入当前密码"
                  aria-label="修改邮箱的当前登录密码"
                  @input="clearEmailError('currentPassword')"
                />
                <span
                  v-if="emailErrors.currentPassword"
                  class="text-[11px] text-[var(--danger)]"
                  role="alert"
                >
                  {{ emailErrors.currentPassword }}
                </span>
              </label>
              <div class="grid gap-1.5">
                <span class="text-[11px] font-medium text-[var(--text-muted)]">新邮箱验证码</span>
                <div class="flex gap-2">
                  <Input
                    v-model="emailForm.code"
                    class="min-w-0 flex-1"
                    type="text"
                    inputmode="numeric"
                    maxlength="6"
                    autocomplete="one-time-code"
                    placeholder="6 位数字"
                    aria-label="新邮箱验证码"
                    @input="clearEmailError('code')"
                  />
                  <Button
                    variant="secondary"
                    :disabled="workspace.busy || emailCooldown > 0"
                    @click="sendEmailChangeCode"
                  >
                    {{ emailCooldown > 0 ? cooldownLabel(emailCooldown) : '获取验证码' }}
                  </Button>
                </div>
                <span v-if="emailErrors.code" class="text-[11px] text-[var(--danger)]" role="alert">
                  {{ emailErrors.code }}
                </span>
              </div>
              <p
                v-if="emailSuccess"
                class="m-0 rounded-lg border border-[color-mix(in_srgb,var(--success)_25%,transparent)] bg-[var(--accent-soft)] px-3 py-2 text-[12px] text-[var(--success)]"
                role="status"
              >
                {{ emailSuccess }}
              </p>
              <div>
                <Button type="submit" :disabled="workspace.busy">
                  {{ workspace.busy ? '正在修改…' : '修改邮箱' }}
                </Button>
              </div>
            </form>
          </section>
        </template>

        <template v-else-if="workspace.status === 'offline'">
          <div
            class="mt-4 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-4"
          >
            <div class="flex flex-wrap items-center gap-3">
              <UserAvatarView :avatar="workspace.avatar" :name="accountName" size="lg" />
              <div class="min-w-0 flex-1">
                <p class="m-0 text-[13px] font-medium">离线模式</p>
                <p class="mt-0.5 mb-0 truncate text-[11px] text-[var(--text-muted)]">
                  {{ accountName }} · {{ accountEmail }}
                </p>
              </div>
              <Button variant="secondary" size="sm" @click="avatarDialogOpen = true">
                更换头像
              </Button>
            </div>
            <p class="mt-3 mb-0 text-[12px] leading-5 text-[var(--text-secondary)]">
              已保留登录凭据，但当前无法连接服务器。本地任务、笔记等仍可正常使用，云同步已暂停；网络恢复后会继续尝试连接。
            </p>
            <div class="mt-4 flex flex-wrap gap-2">
              <Button :disabled="workspace.busy" @click="retryConnection">
                <RefreshCw :size="14" aria-hidden="true" />重试连接
              </Button>
              <Button variant="secondary" :disabled="workspace.busy" @click="confirmExit = true">
                <LogOut :size="14" aria-hidden="true" />退出登录
              </Button>
            </div>
          </div>
        </template>

        <template v-else>
          <div
            class="mt-4 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-4"
          >
            <div class="flex flex-wrap items-center gap-3">
              <UserAvatarView :avatar="workspace.avatar" :name="accountName" size="lg" />
              <div class="min-w-0 flex-1">
                <p class="m-0 text-[13px] font-medium">尚未登录</p>
                <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
                  登录后可在多个设备间同步；也可以继续离线使用本地数据。
                </p>
              </div>
              <Button variant="secondary" size="sm" @click="avatarDialogOpen = true">
                更换头像
              </Button>
            </div>
            <p
              v-if="workspace.cachedAccount"
              class="mt-3 mb-0 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-[12px] text-[var(--text-secondary)]"
            >
              上次登录账号：{{ workspace.cachedAccount.email }}
            </p>
            <div class="mt-4 flex flex-wrap gap-2">
              <Button @click="openAuth(false)">
                <LogIn :size="14" aria-hidden="true" />登录
              </Button>
              <Button variant="secondary" @click="openAuth(true)">
                <UserPlus :size="14" aria-hidden="true" />注册账号
              </Button>
            </div>
          </div>

          <label class="mt-3 grid gap-1.5">
            <span class="text-[11px] font-medium text-[var(--text-muted)]">服务器地址</span>
            <Input
              v-model="workspace.baseUrl"
              type="url"
              autocomplete="off"
              spellcheck="false"
              placeholder="http://127.0.0.1:5080"
            />
            <span class="text-[10.5px] leading-4 text-[var(--text-soft)]">
              登录或注册时将使用该地址；已登录后请不要切换到其他服务器。
            </span>
          </label>
        </template>

        <p
          v-if="accountError"
          class="mt-3 mb-0 rounded-lg border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger)]"
          role="alert"
        >
          {{ accountError }}
        </p>

        <ConfirmDialog
          :open="confirmExit"
          title="退出登录"
          message="这台电脑上的任务会保留。下次登录后可以继续同步。"
          confirm-label="退出"
          @confirm="confirmSignOut"
          @cancel="confirmExit = false"
        />
        <ConfirmDialog
          :open="deviceToRevoke !== null"
          :title="`退出「${deviceToRevoke?.deviceName ?? '设备'}」`"
          message="该设备会被立即登出，需要重新输入邮箱和密码才能继续同步。"
          confirm-label="退出设备"
          @confirm="confirmRevokeDevice"
          @cancel="deviceToRevoke = null"
        />
        <ConfirmDialog
          :open="confirmRevokeOthers"
          :title="`退出其他 ${otherDeviceCount} 台设备`"
          message="除当前设备外的所有会话都会失效，需要重新登录才能继续同步。"
          confirm-label="全部退出"
          @confirm="confirmRevokeOthersAction"
          @cancel="confirmRevokeOthers = false"
        />
        <AvatarDialog
          :open="avatarDialogOpen"
          :avatar="workspace.avatar"
          :name="accountName"
          @close="avatarDialogOpen = false"
          @save="saveAvatar"
        />
      </template>
      <template v-else-if="activeCategory === 'appearance'">
        <header>
          <h1 class="m-0 text-[17px] font-semibold tracking-[-0.01em]">个性化</h1>
          <p class="mt-1 mb-0 text-[12px] leading-5 text-[var(--text-muted)]">
            选择颜色模式、主题色、密度，以及窗口与提醒偏好，设置只影响这台电脑。
          </p>
        </header>

        <div class="mt-5 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-4">
          <p class="m-0 text-[13px] font-medium">颜色模式</p>
          <p class="mt-0.5 mb-0 text-[11px] text-[var(--text-muted)]">
            跟随系统时，系统切换深浅色会立即生效。
          </p>
          <div class="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="颜色模式">
            <button
              v-for="option in themes"
              :key="option.value"
              type="button"
              :class="
                [
                  'flex flex-col items-center gap-2 rounded-lg border px-2 py-3 text-[12px] font-medium transition-colors duration-150',
                  theme === option.value
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-secondary)] hover:bg-[var(--fill)]'
                ].join(' ')
              "
              role="radio"
              :aria-checked="theme === option.value"
              @click="setTheme(option.value)"
            >
              <component :is="option.icon" :size="16" aria-hidden="true" />
              {{ option.label }}
            </button>
          </div>
        </div>

        <div class="mt-3 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-4">
          <p class="m-0 text-[13px] font-medium">主题颜色</p>
          <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
            默认还原之前的浅色/深色配色；选择其他色系会把该颜色应用到背景、侧栏和强调色。
          </p>
          <div class="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="主题颜色">
            <button
              v-for="option in THEME_PALETTES"
              :key="option.id"
              type="button"
              class="flex items-center gap-2 rounded-lg border p-2 text-left transition-colors duration-150"
              :class="
                palette === option.id
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--fill)]'
              "
              role="radio"
              :aria-checked="palette === option.id"
              @click="setPalette(option.id)"
            >
              <span class="flex shrink-0 items-center gap-1" aria-hidden="true">
                <span
                  class="size-4 rounded-[4px]"
                  :style="{ backgroundColor: paletteTokens(option).primary }"
                />
                <span
                  class="size-4 rounded-[4px]"
                  :style="{ backgroundColor: paletteTokens(option).secondary }"
                />
                <span
                  class="size-4 rounded-[4px]"
                  :style="{ backgroundColor: paletteTokens(option).ring }"
                />
              </span>
              <span class="min-w-0 flex-1 truncate text-[12px]">{{ option.name }}</span>
              <Check
                v-if="palette === option.id"
                :size="14"
                class="shrink-0 text-[var(--accent)]"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        <div
          class="mt-3 flex items-center justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-4"
        >
          <div class="min-w-0">
            <p class="m-0 text-[13px] font-medium">紧凑密度</p>
            <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
              缩小列表行高，在一屏显示更多任务。
            </p>
          </div>
          <button
            type="button"
            role="switch"
            :aria-checked="compact"
            aria-label="紧凑密度"
            :class="
              [
                'relative h-5 w-9 shrink-0 rounded-full border transition-colors duration-150',
                compact
                  ? 'border-transparent bg-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--fill-strong)]'
              ].join(' ')
            "
            @click="toggleCompact"
          >
            <span
              :class="
                [
                  'absolute top-0.5 left-0.5 size-[14px] rounded-full border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-xs)] transition-transform duration-150',
                  compact ? 'translate-x-4' : ''
                ].join(' ')
              "
              aria-hidden="true"
            />
          </button>
        </div>

        <WindowBehaviorSection />

        <ReminderSettingsSection />
      </template>

      <template v-else>
        <header class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <h1 class="m-0 text-[17px] font-semibold tracking-[-0.01em]">快捷键</h1>
            <p class="mt-1 mb-0 text-[12px] leading-5 text-[var(--text-muted)]">
              点击任意快捷键后按下新的组合键即可修改，按 Esc 取消录制；修改会立即生效并保存在这台电脑。
            </p>
          </div>
          <Button variant="secondary" size="sm" @click="resetAllShortcuts">全部恢复默认</Button>
        </header>

        <p
          v-if="recordingAction"
          class="mt-4 mb-0 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-[12px] text-[var(--accent)]"
          role="status"
        >
          正在录制「{{ recordingActionLabel }}」的快捷键，请按下新的组合键，或按 Esc 取消。
        </p>
        <p
          v-if="shortcutFeedback"
          class="mt-4 mb-0 rounded-lg border border-[color-mix(in_srgb,var(--success)_25%,transparent)] bg-[var(--accent-soft)] px-3 py-2 text-[12px] text-[var(--success)]"
          role="status"
        >
          {{ shortcutFeedback }}
        </p>
        <p
          v-if="shortcutError"
          class="mt-4 mb-0 rounded-lg border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger)]"
          role="alert"
        >
          {{ shortcutError }}
        </p>

        <section
          v-for="(group, index) in shortcutGroups"
          :key="group.group"
          class="rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] p-4"
          :class="index === 0 ? 'mt-5' : 'mt-3'"
          :aria-label="group.title"
        >
          <p class="m-0 text-[13px] font-medium">
            {{ group.title }}
          </p>
          <p class="mt-0.5 mb-0 text-[11px] leading-5 text-[var(--text-muted)]">
            {{ group.description }}
          </p>
          <ul class="mt-3 m-0 flex list-none flex-col gap-1 p-0">
            <li
              v-for="action in group.actions"
              :key="action.id"
              class="flex flex-wrap items-center gap-2 rounded-lg px-1 py-1.5 transition-colors hover:bg-[var(--fill)]"
            >
              <div class="min-w-0 flex-1">
                <p class="m-0 text-[12.5px] font-medium text-[var(--text)]">
                  {{ action.label }}
                </p>
                <p class="mt-0.5 mb-0 text-[10.5px] leading-4 text-[var(--text-muted)]">
                  {{ action.description }}
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  class="inline-flex h-7 min-w-[92px] items-center justify-center gap-1 rounded-md border px-2 text-[11px] transition-colors"
                  :class="
                    recordingAction === action.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text)] hover:border-[var(--border-strong)] hover:bg-[var(--fill)]'
                  "
                  :aria-label="`设置 ${action.label} 快捷键`"
                  :title="`点击修改 ${action.label} 快捷键`"
                  @click="startRecording(action.id)"
                >
                  <template v-if="recordingAction === action.id">按下快捷键…</template>
                  <template v-else-if="shortcutBinding(action.id)">
                    <Kbd v-for="token in shortcutTokensFor(action.id)" :key="token">
                      {{ token }}
                    </Kbd>
                  </template>
                  <span v-else class="text-[10.5px] text-[var(--text-soft)]">未设置</span>
                </button>
                <button
                  v-if="shortcutBinding(action.id)"
                  type="button"
                  class="grid size-7 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill-strong)] hover:text-[var(--text)]"
                  :aria-label="`清除 ${action.label} 快捷键`"
                  title="清除快捷键"
                  @click="clearShortcut(action)"
                >
                  <X :size="12" aria-hidden="true" />
                </button>
                <button
                  v-if="shortcutBinding(action.id) !== action.defaultBinding"
                  type="button"
                  class="grid size-7 shrink-0 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill-strong)] hover:text-[var(--text)]"
                  :aria-label="`恢复 ${action.label} 默认快捷键`"
                  title="恢复默认"
                  @click="resetShortcut(action)"
                >
                  <RotateCcw :size="12" aria-hidden="true" />
                </button>
              </div>
            </li>
          </ul>
        </section>
      </template>
      </div>
    </div>
  </section>
</template>