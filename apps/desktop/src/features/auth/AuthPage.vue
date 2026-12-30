<script setup lang="ts">
import {
  ArrowLeft,
  CheckCircle2,
  CloudOff,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  ShieldCheck,
  UserRound
} from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useWorkspaceStore } from '../../app/workspace'
import Button from '../../shared/components/ui/Button.vue'
import Input from '../../shared/components/ui/Input.vue'
import WindowControls from '../../shared/components/WindowControls.vue'
import {
  accountErrorText,
  cooldownLabel,
  isValidEmail,
  validatePasswordReset,
  validateRegistration,
  type AuthMode,
  type PasswordResetErrors,
  type RegistrationErrors
} from './auth'

const route = useRoute()
const router = useRouter()
const workspace = useWorkspaceStore()

const requestedMode = String(route.query.mode ?? '')
const mode = ref<AuthMode>(
  requestedMode === 'register' || requestedMode === 'reset' ? requestedMode : 'login'
)
const successMessage = ref<string | null>(null)
const formError = ref<string | null>(null)
const showServer = ref(false)
const showLoginPassword = ref(false)
const showRegisterPassword = ref(false)
const showConfirmPassword = ref(false)
const loginPasswordInput = ref<InstanceType<typeof Input> | null>(null)
const cooldown = ref(0)
let cooldownTimer: number | null = null

const login = ref({
  email: workspace.cachedAccount?.email ?? '',
  password: ''
})

const register = ref({
  nickname: '',
  email: '',
  password: '',
  confirmPassword: '',
  code: ''
})

const reset = ref({
  email: workspace.cachedAccount?.email ?? '',
  password: '',
  confirmPassword: '',
  code: ''
})

const errors = ref<RegistrationErrors>({})
const resetErrors = ref<PasswordResetErrors>({})

const serverError = computed(() => accountErrorText(workspace.accountError))
const activeError = computed(() => formError.value ?? serverError.value)

watch(
  () => workspace.cachedAccount,
  (account) => {
    if (!login.value.email && account) login.value.email = account.email
    if (!reset.value.email && account) reset.value.email = account.email
  }
)

watch(
  () => workspace.status,
  (status) => {
    if (status === 'signed_in') {
      void router.replace('/tasks')
    }
  }
)

function clearCooldown(): void {
  if (cooldownTimer !== null) {
    window.clearInterval(cooldownTimer)
    cooldownTimer = null
  }
}

function startCooldown(seconds: number): void {
  clearCooldown()
  cooldown.value = Math.max(1, Math.ceil(seconds))
  cooldownTimer = window.setInterval(() => {
    cooldown.value = Math.max(0, cooldown.value - 1)
    if (cooldown.value === 0) clearCooldown()
  }, 1000)
}

function switchMode(next: AuthMode): void {
  mode.value = next
  formError.value = null
  successMessage.value = null
  workspace.accountError = null
  errors.value = {}
  resetErrors.value = {}
  if (next !== 'register') {
    clearCooldown()
    cooldown.value = 0
  }
}

function clearFieldError(field: keyof RegistrationErrors): void {
  if (errors.value[field]) {
    const next = { ...errors.value }
    delete next[field]
    errors.value = next
  }
}

function clearResetError(field: keyof PasswordResetErrors): void {
  if (resetErrors.value[field]) {
    const next = { ...resetErrors.value }
    delete next[field]
    resetErrors.value = next
  }
}

async function submitLogin(): Promise<void> {
  formError.value = null
  successMessage.value = null
  workspace.accountError = null
  const email = login.value.email.trim()
  if (!isValidEmail(email)) {
    formError.value = '请输入完整邮箱地址'
    return
  }
  if (login.value.password.length === 0) {
    formError.value = '请输入登录密码'
    return
  }
  const ok = await workspace.signInWithPassword(email, login.value.password)
  if (ok) {
    login.value.password = ''
    await router.replace('/tasks')
  }
}

async function sendRegisterCode(): Promise<void> {
  formError.value = null
  workspace.accountError = null
  const email = register.value.email.trim()
  if (!isValidEmail(email)) {
    errors.value = { ...errors.value, email: '请输入完整邮箱地址' }
    return
  }
  errors.value = { ...errors.value, email: undefined }
  successMessage.value = null
  const ok = await workspace.requestRegisterCode(email)
  if (ok) {
    startCooldown(60)
    successMessage.value = '验证码已发送，请查收邮箱'
  } else if (workspace.accountRetryAfter) {
    startCooldown(workspace.accountRetryAfter)
  }
}

async function sendResetCode(): Promise<void> {
  formError.value = null
  workspace.accountError = null
  const email = reset.value.email.trim()
  if (!isValidEmail(email)) {
    resetErrors.value = { ...resetErrors.value, email: '请输入完整邮箱地址' }
    return
  }
  resetErrors.value = { ...resetErrors.value, email: undefined }
  successMessage.value = null
  const ok = await workspace.requestPasswordResetCode(email)
  if (ok) {
    startCooldown(60)
    successMessage.value = '如果该邮箱存在账号，重置验证码已发送'
  } else if (workspace.accountRetryAfter) {
    startCooldown(workspace.accountRetryAfter)
  }
}

async function submitReset(): Promise<void> {
  formError.value = null
  successMessage.value = null
  workspace.accountError = null
  const validation = validatePasswordReset(reset.value)
  resetErrors.value = validation
  if (Object.keys(validation).length > 0) return
  const account = await workspace.resetPassword({
    email: reset.value.email,
    password: reset.value.password,
    confirmPassword: reset.value.confirmPassword,
    code: reset.value.code
  })
  if (!account) {
    if (workspace.accountError === 'RATE_LIMITED' && workspace.accountRetryAfter) {
      startCooldown(workspace.accountRetryAfter)
    }
    return
  }
  login.value.email = account.email
  login.value.password = ''
  reset.value = { email: account.email, password: '', confirmPassword: '', code: '' }
  resetErrors.value = {}
  clearCooldown()
  cooldown.value = 0
  mode.value = 'login'
  successMessage.value = '密码已重置，请使用新密码登录；其他设备已退出登录'
  await nextTick()
  loginPasswordInput.value?.focus()
}

async function submitRegister(): Promise<void> {
  formError.value = null
  successMessage.value = null
  workspace.accountError = null
  const validation = validateRegistration(register.value)
  errors.value = validation
  if (Object.keys(validation).length > 0) return
  const created = await workspace.registerAccount({
    nickname: register.value.nickname,
    email: register.value.email,
    password: register.value.password,
    confirmPassword: register.value.confirmPassword,
    code: register.value.code
  })
  if (!created) {
    if (workspace.accountError === 'RATE_LIMITED' && workspace.accountRetryAfter) {
      startCooldown(workspace.accountRetryAfter)
    }
    return
  }
  login.value.email = created.email
  login.value.password = ''
  register.value = { nickname: '', email: '', password: '', confirmPassword: '', code: '' }
  errors.value = {}
  clearCooldown()
  cooldown.value = 0
  mode.value = 'login'
  successMessage.value = '注册成功，请使用邮箱和密码登录'
  await nextTick()
  loginPasswordInput.value?.focus()
}

function goLocal(): void {
  void router.push('/tasks')
}

onMounted(() => {
  if (workspace.status === 'signed_in') void router.replace('/tasks')
})

onUnmounted(clearCooldown)
</script>

<template>
  <div class="flex h-screen overflow-hidden bg-[var(--canvas)] text-[var(--text)]">
    <div
      class="fixed top-0 right-0 left-0 z-40 flex h-8 items-stretch"
      data-tauri-drag-region="deep"
    >
      <div class="min-w-0 flex-1" data-tauri-drag-region="deep" />
      <WindowControls />
    </div>

    <main class="flex min-h-0 flex-1 justify-center overflow-y-auto px-5 pt-12 pb-8">
      <div class="w-full max-w-[430px]">
        <div class="mb-5 flex items-center justify-between gap-3">
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[12px] text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            @click="goLocal"
          >
            <ArrowLeft :size="14" aria-hidden="true" />
            暂不登录，继续本地使用
          </button>
          <span class="text-[11px] text-[var(--text-soft)]" data-tauri-drag-region="deep">
            Planna 普拉清单
          </span>
        </div>

        <div class="mb-5 text-center">
          <span
            class="mx-auto grid size-11 place-items-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]"
            aria-hidden="true"
          >
            <ShieldCheck :size="22" />
          </span>
          <h1 class="mt-3 mb-0 text-[20px] font-semibold tracking-[-0.02em]">
            {{
              mode === 'login'
                ? '登录 Planna'
                : mode === 'reset'
                  ? '重置登录密码'
                  : '创建 Planna 账号'
            }}
          </h1>
          <p class="mt-1.5 mb-0 text-[12px] leading-5 text-[var(--text-muted)]">
            {{
              mode === 'login'
                ? '使用邮箱和密码登录，任务会在你的设备间同步。'
                : mode === 'reset'
                  ? '通过邮箱验证码设置新密码；重置后所有设备都需要重新登录。'
                  : '先验证邮箱，再设置昵称和登录密码。注册成功后需要重新登录。'
            }}
          </p>
        </div>

        <div
          v-if="workspace.status === 'offline'"
          class="mb-3 flex items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] px-3 py-2.5 text-[12px] leading-5 text-[var(--text-secondary)]"
          role="status"
        >
          <CloudOff :size="15" class="mt-0.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          当前为离线模式，本地数据仍可使用；重新连接服务器后可以登录或同步。
        </div>

        <div
          class="rounded-2xl border border-[var(--border)] bg-[var(--panel-raised)] p-4 shadow-[var(--shadow-overlay)]"
        >
          <div
            v-if="mode !== 'reset'"
            class="mb-4 grid grid-cols-2 gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-1"
            role="tablist"
            aria-label="账号操作"
          >
            <button
              type="button"
              role="tab"
              :aria-selected="mode === 'login'"
              :class="[
                'h-8 rounded-md text-[12px] font-medium transition-colors',
                mode === 'login'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-[var(--shadow-xs)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
              ]"
              @click="switchMode('login')"
            >
              登录
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="mode === 'register'"
              :class="[
                'h-8 rounded-md text-[12px] font-medium transition-colors',
                mode === 'register'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-[var(--shadow-xs)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
              ]"
              @click="switchMode('register')"
            >
              注册
            </button>
          </div>
          <div v-else class="mb-4 flex items-center">
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[12px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              @click="switchMode('login')"
            >
              <ArrowLeft :size="14" aria-hidden="true" />
              返回登录
            </button>
          </div>

          <p
            v-if="successMessage"
            class="mt-0 mb-3 flex items-start gap-2 rounded-lg border border-[color-mix(in_srgb,var(--success)_25%,transparent)] bg-[var(--accent-soft)] px-3 py-2 text-[12px] leading-5 text-[var(--success)]"
            role="status"
          >
            <CheckCircle2 :size="15" class="mt-0.5 shrink-0" aria-hidden="true" />
            {{ successMessage }}
          </p>

          <form
            v-if="mode === 'login'"
            class="grid gap-3.5"
            novalidate
            @submit.prevent="submitLogin"
          >
            <label class="grid gap-1.5">
              <span class="text-[11px] font-medium text-[var(--text-muted)]">邮箱</span>
              <div class="relative">
                <Mail
                  :size="15"
                  class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-soft)]"
                  aria-hidden="true"
                />
                <Input
                  v-model="login.email"
                  class="pl-8"
                  type="email"
                  autocomplete="email"
                  placeholder="you@example.com"
                  aria-label="邮箱"
                />
              </div>
            </label>

            <div class="grid gap-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-medium text-[var(--text-muted)]">登录密码</span>
                <button
                  type="button"
                  class="rounded px-1 text-[11px] text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
                  @click="switchMode('reset')"
                >
                  忘记密码？
                </button>
              </div>
              <div class="relative">
                <LockKeyhole
                  :size="15"
                  class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-soft)]"
                  aria-hidden="true"
                />
                <Input
                  ref="loginPasswordInput"
                  v-model="login.password"
                  class="pr-10 pl-8"
                  :type="showLoginPassword ? 'text' : 'password'"
                  autocomplete="current-password"
                  placeholder="输入登录密码"
                  aria-label="登录密码"
                />
                <button
                  type="button"
                  class="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                  :aria-label="showLoginPassword ? '隐藏密码' : '显示密码'"
                  @click="showLoginPassword = !showLoginPassword"
                >
                  <EyeOff v-if="showLoginPassword" :size="15" aria-hidden="true" />
                  <Eye v-else :size="15" aria-hidden="true" />
                </button>
              </div>
            </div>

            <p
              v-if="activeError"
              class="m-0 rounded-lg border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-[12px] leading-5 text-[var(--danger)]"
              role="alert"
            >
              {{ activeError }}
            </p>

            <Button type="submit" class="mt-0.5 w-full" :disabled="workspace.busy">
              <LoaderCircle
                v-if="workspace.busy"
                :size="14"
                class="animate-spin"
                aria-hidden="true"
              />
              {{ workspace.busy ? '正在登录…' : '登录' }}
            </Button>
          </form>

          <form
            v-else-if="mode === 'reset'"
            class="grid gap-3.5"
            novalidate
            @submit.prevent="submitReset"
          >
            <label class="grid gap-1.5">
              <span class="text-[11px] font-medium text-[var(--text-muted)]">完整邮箱地址</span>
              <div class="relative">
                <Mail
                  :size="15"
                  class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-soft)]"
                  aria-hidden="true"
                />
                <Input
                  v-model="reset.email"
                  class="pl-8"
                  type="email"
                  autocomplete="email"
                  placeholder="you@example.com"
                  aria-label="完整邮箱地址"
                  @input="clearResetError('email')"
                />
              </div>
              <span v-if="resetErrors.email" class="text-[11px] text-[var(--danger)]" role="alert">
                {{ resetErrors.email }}
              </span>
            </label>

            <div class="grid gap-1.5">
              <span class="text-[11px] font-medium text-[var(--text-muted)]">邮箱验证码</span>
              <div class="flex gap-2">
                <Input
                  v-model="reset.code"
                  class="min-w-0 flex-1"
                  type="text"
                  inputmode="numeric"
                  maxlength="6"
                  autocomplete="one-time-code"
                  placeholder="6 位数字"
                  aria-label="重置密码验证码"
                  @input="clearResetError('code')"
                />
                <Button
                  variant="secondary"
                  :disabled="workspace.busy || cooldown > 0"
                  @click="sendResetCode"
                >
                  {{ cooldownLabel(cooldown) }}
                </Button>
              </div>
              <span v-if="resetErrors.code" class="text-[11px] text-[var(--danger)]" role="alert">
                {{ resetErrors.code }}
              </span>
            </div>

            <label class="grid gap-1.5">
              <span class="text-[11px] font-medium text-[var(--text-muted)]">新登录密码</span>
              <div class="relative">
                <LockKeyhole
                  :size="15"
                  class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-soft)]"
                  aria-hidden="true"
                />
                <Input
                  v-model="reset.password"
                  class="pr-10 pl-8"
                  :type="showRegisterPassword ? 'text' : 'password'"
                  autocomplete="new-password"
                  maxlength="128"
                  placeholder="12–128 个字符"
                  aria-label="新登录密码"
                  @input="clearResetError('password')"
                />
                <button
                  type="button"
                  class="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                  :aria-label="showRegisterPassword ? '隐藏密码' : '显示密码'"
                  @click="showRegisterPassword = !showRegisterPassword"
                >
                  <EyeOff v-if="showRegisterPassword" :size="15" aria-hidden="true" />
                  <Eye v-else :size="15" aria-hidden="true" />
                </button>
              </div>
              <span v-if="resetErrors.password" class="text-[11px] text-[var(--danger)]" role="alert">
                {{ resetErrors.password }}
              </span>
              <span v-else class="text-[10.5px] leading-4 text-[var(--text-soft)]">
                至少 12 个字符；旧验证码账号也可通过这里设置登录密码。
              </span>
            </label>

            <label class="grid gap-1.5">
              <span class="text-[11px] font-medium text-[var(--text-muted)]">确认新密码</span>
              <div class="relative">
                <LockKeyhole
                  :size="15"
                  class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-soft)]"
                  aria-hidden="true"
                />
                <Input
                  v-model="reset.confirmPassword"
                  class="pr-10 pl-8"
                  :type="showConfirmPassword ? 'text' : 'password'"
                  autocomplete="new-password"
                  maxlength="128"
                  placeholder="再次输入新密码"
                  aria-label="确认新密码"
                  @input="clearResetError('confirmPassword')"
                />
                <button
                  type="button"
                  class="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                  :aria-label="showConfirmPassword ? '隐藏密码' : '显示密码'"
                  @click="showConfirmPassword = !showConfirmPassword"
                >
                  <EyeOff v-if="showConfirmPassword" :size="15" aria-hidden="true" />
                  <Eye v-else :size="15" aria-hidden="true" />
                </button>
              </div>
              <span
                v-if="resetErrors.confirmPassword"
                class="text-[11px] text-[var(--danger)]"
                role="alert"
              >
                {{ resetErrors.confirmPassword }}
              </span>
            </label>

            <p
              v-if="activeError"
              class="m-0 rounded-lg border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-[12px] leading-5 text-[var(--danger)]"
              role="alert"
            >
              {{ activeError }}
            </p>

            <Button type="submit" class="mt-0.5 w-full" :disabled="workspace.busy">
              <LoaderCircle
                v-if="workspace.busy"
                :size="14"
                class="animate-spin"
                aria-hidden="true"
              />
              {{ workspace.busy ? '正在重置…' : '重置密码' }}
            </Button>
            <p class="m-0 text-center text-[11px] leading-5 text-[var(--text-muted)]">
              重置成功后所有设备都会退出登录，请使用新密码重新登录。
            </p>
          </form>

          <form
            v-else
            class="grid gap-3.5"
            novalidate
            @submit.prevent="submitRegister"
          >
            <label class="grid gap-1.5">
              <span class="text-[11px] font-medium text-[var(--text-muted)]">昵称</span>
              <div class="relative">
                <UserRound
                  :size="15"
                  class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-soft)]"
                  aria-hidden="true"
                />
                <Input
                  v-model="register.nickname"
                  class="pl-8"
                  type="text"
                  autocomplete="nickname"
                  maxlength="30"
                  placeholder="1–30 个字符"
                  aria-label="昵称"
                  @input="clearFieldError('nickname')"
                />
              </div>
              <span v-if="errors.nickname" class="text-[11px] text-[var(--danger)]" role="alert">
                {{ errors.nickname }}
              </span>
            </label>

            <label class="grid gap-1.5">
              <span class="text-[11px] font-medium text-[var(--text-muted)]">完整邮箱地址</span>
              <div class="relative">
                <Mail
                  :size="15"
                  class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-soft)]"
                  aria-hidden="true"
                />
                <Input
                  v-model="register.email"
                  class="pl-8"
                  type="email"
                  autocomplete="email"
                  placeholder="you@example.com"
                  aria-label="完整邮箱地址"
                  @input="clearFieldError('email')"
                />
              </div>
              <span v-if="errors.email" class="text-[11px] text-[var(--danger)]" role="alert">
                {{ errors.email }}
              </span>
            </label>

            <label class="grid gap-1.5">
              <span class="text-[11px] font-medium text-[var(--text-muted)]">设置登录密码</span>
              <div class="relative">
                <LockKeyhole
                  :size="15"
                  class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-soft)]"
                  aria-hidden="true"
                />
                <Input
                  v-model="register.password"
                  class="pr-10 pl-8"
                  :type="showRegisterPassword ? 'text' : 'password'"
                  autocomplete="new-password"
                  maxlength="128"
                  placeholder="12–128 个字符"
                  aria-label="设置登录密码"
                  @input="clearFieldError('password')"
                />
                <button
                  type="button"
                  class="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                  :aria-label="showRegisterPassword ? '隐藏密码' : '显示密码'"
                  @click="showRegisterPassword = !showRegisterPassword"
                >
                  <EyeOff v-if="showRegisterPassword" :size="15" aria-hidden="true" />
                  <Eye v-else :size="15" aria-hidden="true" />
                </button>
              </div>
              <span v-if="errors.password" class="text-[11px] text-[var(--danger)]" role="alert">
                {{ errors.password }}
              </span>
              <span v-else class="text-[10.5px] leading-4 text-[var(--text-soft)]">
                至少 12 个字符；建议使用容易记住的长密码或口令。
              </span>
            </label>

            <label class="grid gap-1.5">
              <span class="text-[11px] font-medium text-[var(--text-muted)]">确认登录密码</span>
              <div class="relative">
                <LockKeyhole
                  :size="15"
                  class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-soft)]"
                  aria-hidden="true"
                />
                <Input
                  v-model="register.confirmPassword"
                  class="pr-10 pl-8"
                  :type="showConfirmPassword ? 'text' : 'password'"
                  autocomplete="new-password"
                  maxlength="128"
                  placeholder="再次输入登录密码"
                  aria-label="确认登录密码"
                  @input="clearFieldError('confirmPassword')"
                />
                <button
                  type="button"
                  class="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                  :aria-label="showConfirmPassword ? '隐藏密码' : '显示密码'"
                  @click="showConfirmPassword = !showConfirmPassword"
                >
                  <EyeOff v-if="showConfirmPassword" :size="15" aria-hidden="true" />
                  <Eye v-else :size="15" aria-hidden="true" />
                </button>
              </div>
              <span
                v-if="errors.confirmPassword"
                class="text-[11px] text-[var(--danger)]"
                role="alert"
              >
                {{ errors.confirmPassword }}
              </span>
            </label>

            <div class="grid gap-1.5">
              <span class="text-[11px] font-medium text-[var(--text-muted)]">邮箱验证码</span>
              <div class="flex gap-2">
                <Input
                  v-model="register.code"
                  class="min-w-0 flex-1"
                  type="text"
                  inputmode="numeric"
                  maxlength="6"
                  autocomplete="one-time-code"
                  placeholder="6 位数字"
                  aria-label="邮箱验证码"
                  @input="clearFieldError('code')"
                />
                <Button
                  variant="secondary"
                  :disabled="workspace.busy || cooldown > 0"
                  @click="sendRegisterCode"
                >
                  {{ cooldownLabel(cooldown) }}
                </Button>
              </div>
              <span v-if="errors.code" class="text-[11px] text-[var(--danger)]" role="alert">
                {{ errors.code }}
              </span>
            </div>

            <p
              v-if="activeError"
              class="m-0 rounded-lg border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-[12px] leading-5 text-[var(--danger)]"
              role="alert"
            >
              {{ activeError }}
            </p>

            <Button type="submit" class="mt-0.5 w-full" :disabled="workspace.busy">
              <LoaderCircle
                v-if="workspace.busy"
                :size="14"
                class="animate-spin"
                aria-hidden="true"
              />
              {{ workspace.busy ? '正在注册…' : '注册' }}
            </Button>
            <p class="m-0 text-center text-[11px] leading-5 text-[var(--text-muted)]">
              注册成功后只会创建账号，不会自动登录。
            </p>
          </form>
        </div>

        <div class="mt-4">
          <button
            type="button"
            class="mx-auto block rounded-md px-2 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            :aria-expanded="showServer"
            @click="showServer = !showServer"
          >
            服务器地址（高级）
          </button>
          <div v-if="showServer" class="mt-2 grid gap-1.5">
            <Input
              v-model="workspace.baseUrl"
              type="url"
              autocomplete="off"
              spellcheck="false"
              placeholder="http://127.0.0.1:5080"
              aria-label="服务器地址"
            />
            <p class="m-0 text-[10.5px] leading-4 text-[var(--text-soft)]">
              登录或注册时使用该服务器；登录后请不要切换到其他服务器。
            </p>
          </div>
        </div>

        <p class="mt-4 text-center text-[10.5px] leading-4 text-[var(--text-soft)]">
          密码只保存在服务器；本地不会保存密码或 API Key。
        </p>
      </div>
    </main>
  </div>
</template>