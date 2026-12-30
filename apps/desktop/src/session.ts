import { ref, type Ref } from 'vue'
import type { AuthUser, DesktopBridge, DeviceSession, SessionSnapshot, SessionStatus, SyncSummary } from './api'

export type { SessionStatus }

export interface TimerHandle {
  cancel: () => void
}

export interface SessionOptions {
  baseUrl: () => string
  deviceId: string
  autoSync?: boolean
  syncIntervalMs?: number
  scheduleInterval?: (callback: () => void, delayMs: number) => TimerHandle
  watchOnline?: (callback: () => void) => () => void
}

export interface RegisterInput {
  nickname: string
  email: string
  password: string
  confirmPassword: string
  code: string
}

export interface ResetPasswordInput {
  email: string
  password: string
  confirmPassword: string
  code: string
}

export interface ChangePasswordInput {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}

export interface ChangeEmailInput {
  newEmail: string
  currentPassword: string
  code: string
}

export interface SessionStore {
  status: Ref<SessionStatus>
  user: Ref<AuthUser | null>
  cachedAccount: Ref<AuthUser | null>
  busy: Ref<boolean>
  error: Ref<string | null>
  requested: Ref<boolean>
  retryAfter: Ref<number | null>
  lastSync: Ref<SyncSummary | null>
  devices: Ref<DeviceSession[]>
  devicesLoading: Ref<boolean>
  devicesError: Ref<string | null>
  refreshDevices: () => Promise<void>
  revokeDevice: (device: DeviceSession) => Promise<boolean>
  revokeOtherDevices: () => Promise<boolean>
  requestCode: (email: string) => Promise<boolean>
  signIn: (email: string, code: string) => Promise<boolean>
  requestRegisterCode: (email: string) => Promise<boolean>
  register: (input: RegisterInput) => Promise<AuthUser | null>
  requestPasswordResetCode: (email: string) => Promise<boolean>
  resetPassword: (input: ResetPasswordInput) => Promise<AuthUser | null>
  changePassword: (input: ChangePasswordInput) => Promise<boolean>
  requestEmailChangeCode: (newEmail: string, currentPassword: string) => Promise<boolean>
  changeEmail: (input: ChangeEmailInput) => Promise<boolean>
  signInWithPassword: (email: string, password: string) => Promise<boolean>
  restore: () => Promise<boolean>
  signOut: () => Promise<void>
  sync: () => Promise<boolean>
}

function defaultScheduleInterval(callback: () => void, delayMs: number): TimerHandle {
  const handle = setInterval(callback, delayMs)
  return { cancel: () => clearInterval(handle) }
}

function defaultWatchOnline(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener('online', callback)
  return () => window.removeEventListener('online', callback)
}

function validEmail(email: string): boolean {
  return email.includes('@')
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function retryAfterFromError(error: unknown): number | null {
  const message = errorMessage(error)
  const match =
    message.match(/(?:^|:)429(?::[^:]+)?:(\d+)/) ??
    message.match(/Retry-After:?\s*(\d+)/i)
  if (!match) return null
  const seconds = Number(match[1])
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : null
}

function authError(error: unknown, fallback: string): string {
  const message = errorMessage(error)
  if (message.includes('INVALID_CREDENTIALS')) return 'INVALID_CREDENTIALS'
  if (message.includes('INVALID_CODE')) return 'INVALID_CREDENTIALS'
  if (message.includes('RATE_LIMITED')) return 'RATE_LIMITED'
  if (message.includes('ACCOUNT_MISMATCH')) return 'ACCOUNT_MISMATCH'
  if (message.includes('OFFLINE')) return 'OFFLINE'
  return fallback
}

function deviceError(error: unknown): string {
  const message = errorMessage(error)
  if (message.includes('409')) return 'VERSION_CONFLICT'
  if (message.includes('404')) return 'DEVICE_NOT_FOUND'
  if (message.includes('OFFLINE')) return 'OFFLINE'
  return 'DEVICE_ACTION_FAILED'
}

export function createSessionStore(bridge: DesktopBridge, options: SessionOptions): SessionStore {
  const status = ref<SessionStatus>('signed_out')
  const user = ref<AuthUser | null>(null)
  const cachedAccount = ref<AuthUser | null>(null)
  const busy = ref(false)
  const error = ref<string | null>(null)
  const requested = ref(false)
  const retryAfter = ref<number | null>(null)
  const lastSync = ref<SyncSummary | null>(null)
  const devices = ref<DeviceSession[]>([])
  const devicesLoading = ref(false)
  const devicesError = ref<string | null>(null)
  const autoSync = options.autoSync ?? true
  const syncIntervalMs = options.syncIntervalMs ?? 5 * 60_000
  const scheduleInterval = options.scheduleInterval ?? defaultScheduleInterval
  const watchOnline = options.watchOnline ?? defaultWatchOnline
  let syncHandle: TimerHandle | null = null
  let unwatchOnline: (() => void) | null = null

  function clearAutoSync(): void {
    syncHandle?.cancel()
    syncHandle = null
    unwatchOnline?.()
    unwatchOnline = null
  }

  function startAutoSync(): void {
    clearAutoSync()
    if (!autoSync) return
    syncHandle = scheduleInterval(() => {
      if (status.value === 'signed_in') void sync()
    }, syncIntervalMs)
    unwatchOnline = watchOnline(() => {
      if (status.value === 'signed_in') void sync()
    })
  }

  function accept(snapshot: SessionSnapshot): void {
    status.value = snapshot.status
    user.value = snapshot.user
    if (snapshot.user) cachedAccount.value = snapshot.user
    error.value = null
    retryAfter.value = null
    if (snapshot.status !== 'signed_in') {
      devices.value = []
      devicesError.value = null
    }
    if (snapshot.status === 'signed_in') startAutoSync()
    else clearAutoSync()
  }

  async function requestCode(email: string): Promise<boolean> {
    const trimmed = email.trim()
    if (!validEmail(trimmed)) {
      error.value = 'INVALID_EMAIL'
      return false
    }
    busy.value = true
    error.value = null
    retryAfter.value = null
    try {
      await bridge.requestLoginCode(options.baseUrl(), trimmed, options.deviceId)
      requested.value = true
      return true
    } catch (failure) {
      retryAfter.value = retryAfterFromError(failure)
      error.value = retryAfter.value !== null ? 'RATE_LIMITED' : 'CODE_REQUEST_FAILED'
      return false
    } finally {
      busy.value = false
    }
  }

  async function signIn(email: string, code: string): Promise<boolean> {
    const trimmed = email.trim()
    if (!validEmail(trimmed) || !/^\d{6}$/.test(code)) {
      error.value = 'INVALID_CREDENTIALS'
      return false
    }
    busy.value = true
    error.value = null
    retryAfter.value = null
    try {
      accept(
        await bridge.loginWithCode(
          options.baseUrl(),
          trimmed,
          code,
          'Planna Desktop',
          options.deviceId
        )
      )
      return true
    } catch (failure) {
      retryAfter.value = retryAfterFromError(failure)
      error.value = authError(failure, 'SIGN_IN_FAILED')
      return false
    } finally {
      busy.value = false
    }
  }

  async function requestRegisterCode(email: string): Promise<boolean> {
    const trimmed = email.trim()
    if (!validEmail(trimmed)) {
      error.value = 'INVALID_EMAIL'
      return false
    }
    busy.value = true
    error.value = null
    retryAfter.value = null
    try {
      await bridge.requestRegisterCode(options.baseUrl(), trimmed, options.deviceId)
      requested.value = true
      return true
    } catch (failure) {
      retryAfter.value = retryAfterFromError(failure)
      error.value = retryAfter.value !== null ? 'RATE_LIMITED' : 'CODE_REQUEST_FAILED'
      return false
    } finally {
      busy.value = false
    }
  }

  async function register(input: RegisterInput): Promise<AuthUser | null> {
    const nickname = input.nickname.trim()
    const email = input.email.trim()
    const passwordLength = Array.from(input.password).length
    if (
      nickname.length < 1 ||
      nickname.length > 30 ||
      !validEmail(email) ||
      passwordLength < 12 ||
      passwordLength > 128 ||
      input.password !== input.confirmPassword ||
      !/^\d{6}$/.test(input.code)
    ) {
      error.value = 'INVALID_REGISTRATION'
      return null
    }
    busy.value = true
    error.value = null
    retryAfter.value = null
    try {
      return await bridge.registerAccount(
        options.baseUrl(),
        nickname,
        email,
        input.password,
        input.code,
        options.deviceId
      )
    } catch (failure) {
      retryAfter.value = retryAfterFromError(failure)
      const message = errorMessage(failure)
      error.value =
        retryAfter.value !== null
          ? 'RATE_LIMITED'
          : message.includes('EMAIL_ALREADY_REGISTERED')
            ? 'EMAIL_ALREADY_REGISTERED'
            : message.includes('INVALID_CODE')
              ? 'INVALID_CODE'
              : 'REGISTRATION_FAILED'
      return null
    } finally {
      busy.value = false
    }
  }

  async function requestPasswordResetCode(email: string): Promise<boolean> {
    const trimmed = email.trim()
    if (!validEmail(trimmed)) {
      error.value = 'INVALID_EMAIL'
      return false
    }
    busy.value = true
    error.value = null
    retryAfter.value = null
    try {
      await bridge.requestPasswordResetCode(options.baseUrl(), trimmed, options.deviceId)
      requested.value = true
      return true
    } catch (failure) {
      retryAfter.value = retryAfterFromError(failure)
      error.value = retryAfter.value !== null ? 'RATE_LIMITED' : 'CODE_REQUEST_FAILED'
      return false
    } finally {
      busy.value = false
    }
  }

  async function resetPassword(input: ResetPasswordInput): Promise<AuthUser | null> {
    const email = input.email.trim()
    const passwordLength = Array.from(input.password).length
    if (
      !validEmail(email) ||
      passwordLength < 12 ||
      passwordLength > 128 ||
      input.password !== input.confirmPassword ||
      !/^\d{6}$/.test(input.code)
    ) {
      error.value = 'INVALID_PASSWORD_RESET'
      return null
    }
    busy.value = true
    error.value = null
    retryAfter.value = null
    try {
      const account = await bridge.resetPassword(
        options.baseUrl(),
        email,
        input.password,
        input.code,
        options.deviceId
      )
      cachedAccount.value = account
      status.value = 'signed_out'
      user.value = null
      lastSync.value = null
      devices.value = []
      devicesError.value = null
      clearAutoSync()
      return account
    } catch (failure) {
      retryAfter.value = retryAfterFromError(failure)
      const message = errorMessage(failure)
      error.value =
        retryAfter.value !== null
          ? 'RATE_LIMITED'
          : message.includes('INVALID_CODE')
            ? 'INVALID_CODE'
            : 'PASSWORD_RESET_FAILED'
      return null
    } finally {
      busy.value = false
    }
  }

  async function changePassword(input: ChangePasswordInput): Promise<boolean> {
    const length = Array.from(input.newPassword).length
    if (
      input.currentPassword.length === 0 ||
      length < 12 ||
      length > 128 ||
      input.newPassword !== input.confirmPassword
    ) {
      error.value = 'INVALID_PASSWORD_CHANGE'
      return false
    }
    busy.value = true
    error.value = null
    retryAfter.value = null
    try {
      const account = await bridge.changePassword(
        options.baseUrl(),
        input.currentPassword,
        input.newPassword,
        options.deviceId
      )
      user.value = account
      cachedAccount.value = account
      devices.value = devices.value.filter((device) => device.isCurrent)
      return true
    } catch (failure) {
      retryAfter.value = retryAfterFromError(failure)
      const message = errorMessage(failure)
      error.value =
        retryAfter.value !== null
          ? 'RATE_LIMITED'
          : message.includes('INVALID_CURRENT_PASSWORD')
            ? 'INVALID_CURRENT_PASSWORD'
            : message.includes('INVALID_PASSWORD_CHANGE')
              ? 'INVALID_PASSWORD_CHANGE'
              : 'PASSWORD_CHANGE_FAILED'
      return false
    } finally {
      busy.value = false
    }
  }

  async function requestEmailChangeCode(
    newEmail: string,
    currentPassword: string
  ): Promise<boolean> {
    const email = newEmail.trim()
    if (!validEmail(email) || currentPassword.length === 0) {
      error.value = 'INVALID_EMAIL_CHANGE'
      return false
    }
    busy.value = true
    error.value = null
    retryAfter.value = null
    try {
      await bridge.requestEmailChangeCode(
        options.baseUrl(),
        email,
        currentPassword,
        options.deviceId
      )
      return true
    } catch (failure) {
      retryAfter.value = retryAfterFromError(failure)
      const message = errorMessage(failure)
      error.value =
        retryAfter.value !== null
          ? 'RATE_LIMITED'
          : message.includes('INVALID_CURRENT_PASSWORD')
            ? 'INVALID_CURRENT_PASSWORD'
            : message.includes('EMAIL_UNAVAILABLE')
              ? 'EMAIL_UNAVAILABLE'
              : 'CODE_REQUEST_FAILED'
      return false
    } finally {
      busy.value = false
    }
  }

  async function changeEmail(input: ChangeEmailInput): Promise<boolean> {
    const email = input.newEmail.trim()
    if (!validEmail(email) || input.currentPassword.length === 0 || !/^\d{6}$/.test(input.code)) {
      error.value = 'INVALID_EMAIL_CHANGE'
      return false
    }
    busy.value = true
    error.value = null
    retryAfter.value = null
    try {
      const account = await bridge.changeEmail(
        options.baseUrl(),
        email,
        input.currentPassword,
        input.code,
        options.deviceId
      )
      user.value = account
      cachedAccount.value = account
      devices.value = devices.value.filter((device) => device.isCurrent)
      return true
    } catch (failure) {
      retryAfter.value = retryAfterFromError(failure)
      const message = errorMessage(failure)
      error.value =
        retryAfter.value !== null
          ? 'RATE_LIMITED'
          : message.includes('INVALID_CURRENT_PASSWORD')
            ? 'INVALID_CURRENT_PASSWORD'
            : message.includes('INVALID_CODE')
              ? 'INVALID_CODE'
              : message.includes('EMAIL_UNAVAILABLE')
                ? 'EMAIL_UNAVAILABLE'
                : message.includes('INVALID_EMAIL_CHANGE')
                  ? 'INVALID_EMAIL_CHANGE'
                  : 'EMAIL_CHANGE_FAILED'
      return false
    } finally {
      busy.value = false
    }
  }

  async function signInWithPassword(email: string, password: string): Promise<boolean> {
    const trimmed = email.trim()
    if (!validEmail(trimmed) || password.length === 0) {
      error.value = 'INVALID_CREDENTIALS'
      return false
    }
    busy.value = true
    error.value = null
    retryAfter.value = null
    try {
      accept(
        await bridge.loginWithPassword(
          options.baseUrl(),
          trimmed,
          password,
          'Planna Desktop',
          options.deviceId
        )
      )
      return true
    } catch (failure) {
      retryAfter.value = retryAfterFromError(failure)
      error.value = authError(failure, 'SIGN_IN_FAILED')
      return false
    } finally {
      busy.value = false
    }
  }

  async function restore(): Promise<boolean> {
    busy.value = true
    try {
      const snapshot = await bridge.restoreSession(options.baseUrl())
      if (snapshot.status === 'signed_out') {
        accept(snapshot)
        return false
      }
      accept(snapshot)
      return true
    } catch {
      clearAutoSync()
      status.value = 'signed_out'
      user.value = null
      devices.value = []
      devicesError.value = null
      try {
        cachedAccount.value = await bridge.accountProfile()
      } catch {
        // Keep the previously cached binding if the shell is unavailable.
      }
      return false
    } finally {
      busy.value = false
    }
  }

  async function signOut(): Promise<void> {
    clearAutoSync()
    busy.value = true
    if (user.value) cachedAccount.value = user.value
    try {
      await bridge.signOut(options.baseUrl(), status.value === 'signed_in')
    } catch {
      // Rust clears local credentials even if the server revocation request cannot be delivered.
    } finally {
      status.value = 'signed_out'
      user.value = null
      devices.value = []
      devicesError.value = null
      lastSync.value = null
      error.value = null
      retryAfter.value = null
      busy.value = false
    }
  }

  async function refreshDevices(): Promise<void> {
    if (status.value !== 'signed_in') {
      devices.value = []
      devicesError.value = status.value === 'offline' ? 'OFFLINE' : null
      return
    }
    devicesLoading.value = true
    devicesError.value = null
    try {
      devices.value = await bridge.listDevices(options.baseUrl())
    } catch (failure) {
      devices.value = []
      devicesError.value = deviceError(failure)
    } finally {
      devicesLoading.value = false
    }
  }

  async function revokeDevice(device: DeviceSession): Promise<boolean> {
    if (status.value !== 'signed_in' || device.isCurrent) return false
    devicesLoading.value = true
    devicesError.value = null
    try {
      await bridge.revokeDevice(options.baseUrl(), device.id, device.version)
      devices.value = devices.value.filter((candidate) => candidate.id !== device.id)
      return true
    } catch (failure) {
      devicesError.value = deviceError(failure)
      return false
    } finally {
      devicesLoading.value = false
    }
  }

  async function revokeOtherDevices(): Promise<boolean> {
    if (status.value !== 'signed_in') return false
    const others = devices.value.filter((device) => !device.isCurrent)
    if (others.length === 0) return true
    devicesLoading.value = true
    devicesError.value = null
    try {
      for (const device of others) {
        await bridge.revokeDevice(options.baseUrl(), device.id, device.version)
        devices.value = devices.value.filter((candidate) => candidate.id !== device.id)
      }
      return true
    } catch (failure) {
      devicesError.value = deviceError(failure)
      await refreshDevices()
      return false
    } finally {
      devicesLoading.value = false
    }
  }

  async function sync(): Promise<boolean> {
    if (status.value === 'signed_out') {
      error.value = 'NOT_SIGNED_IN'
      return false
    }
    if (status.value === 'offline') {
      error.value = 'OFFLINE'
      return false
    }
    if (busy.value) return false
    busy.value = true
    error.value = null
    try {
      lastSync.value = await bridge.runSync({
        baseUrl: options.baseUrl(),
        deviceId: options.deviceId
      })
      return true
    } catch {
      error.value = 'SYNC_FAILED'
      return false
    } finally {
      busy.value = false
    }
  }

  return {
    status,
    user,
    cachedAccount,
    busy,
    error,
    requested,
    retryAfter,
    lastSync,
    devices,
    devicesLoading,
    devicesError,
    refreshDevices,
    revokeDevice,
    revokeOtherDevices,
    requestCode,
    signIn,
    requestRegisterCode,
    register,
    requestPasswordResetCode,
    resetPassword,
    changePassword,
    requestEmailChangeCode,
    changeEmail,
    signInWithPassword,
    restore,
    signOut,
    sync
  }
}