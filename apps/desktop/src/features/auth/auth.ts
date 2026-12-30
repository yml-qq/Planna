export type AuthMode = 'login' | 'register' | 'reset'

export interface RegistrationInput {
  nickname: string
  email: string
  password: string
  confirmPassword: string
  code: string
}

export type RegistrationField = keyof RegistrationInput
export type RegistrationErrors = Partial<Record<RegistrationField, string>>

export interface PasswordResetInput {
  email: string
  password: string
  confirmPassword: string
  code: string
}

export type PasswordResetField = keyof PasswordResetInput
export type PasswordResetErrors = Partial<Record<PasswordResetField, string>>

export interface PasswordChangeInput {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}

export type PasswordChangeField = keyof PasswordChangeInput
export type PasswordChangeErrors = Partial<Record<PasswordChangeField, string>>

export interface EmailChangeInput {
  newEmail: string
  confirmEmail: string
  currentPassword: string
  code: string
}

export type EmailChangeField = keyof EmailChangeInput
export type EmailChangeErrors = Partial<Record<EmailChangeField, string>>

export function isValidEmail(value: string): boolean {
  const email = value.trim()
  return email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export function validateRegistration(input: RegistrationInput): RegistrationErrors {
  const errors: RegistrationErrors = {}
  const nicknameLength = Array.from(input.nickname.trim()).length
  if (nicknameLength === 0) errors.nickname = '请填写昵称'
  else if (nicknameLength > 30) errors.nickname = '昵称最多 30 个字符'

  if (!isValidEmail(input.email)) errors.email = '请输入完整邮箱地址'

  const passwordLength = Array.from(input.password).length
  if (passwordLength < 12 || passwordLength > 128) {
    errors.password = '密码需为 12–128 个字符'
  }
  if (input.confirmPassword !== input.password) {
    errors.confirmPassword = '两次输入的密码不一致'
  }
  if (!/^\d{6}$/.test(input.code)) errors.code = '请输入 6 位邮箱验证码'
  return errors
}

export function validatePasswordReset(input: PasswordResetInput): PasswordResetErrors {
  const errors: PasswordResetErrors = {}
  if (!isValidEmail(input.email)) errors.email = '请输入完整邮箱地址'
  const passwordLength = Array.from(input.password).length
  if (passwordLength < 12 || passwordLength > 128) {
    errors.password = '密码需为 12–128 个字符'
  }
  if (input.confirmPassword !== input.password) {
    errors.confirmPassword = '两次输入的密码不一致'
  }
  if (!/^\d{6}$/.test(input.code)) errors.code = '请输入 6 位邮箱验证码'
  return errors
}

export function validatePasswordChange(input: PasswordChangeInput): PasswordChangeErrors {
  const errors: PasswordChangeErrors = {}
  if (input.currentPassword.length === 0) errors.currentPassword = '请输入当前登录密码'
  const passwordLength = Array.from(input.newPassword).length
  if (passwordLength < 12 || passwordLength > 128) {
    errors.newPassword = '新密码需为 12–128 个字符'
  } else if (input.newPassword === input.currentPassword) {
    errors.newPassword = '新密码不能与当前密码相同'
  }
  if (input.confirmPassword !== input.newPassword) {
    errors.confirmPassword = '两次输入的新密码不一致'
  }
  return errors
}

export function validateEmailChange(input: EmailChangeInput): EmailChangeErrors {
  const errors: EmailChangeErrors = {}
  if (!isValidEmail(input.newEmail)) errors.newEmail = '请输入完整的新邮箱地址'
  if (input.confirmEmail.trim().toLowerCase() !== input.newEmail.trim().toLowerCase()) {
    errors.confirmEmail = '两次输入的新邮箱不一致'
  }
  if (input.currentPassword.length === 0) errors.currentPassword = '请输入当前登录密码'
  if (!/^\d{6}$/.test(input.code)) errors.code = '请输入 6 位邮箱验证码'
  return errors
}

const ERROR_TEXT: Record<string, string> = {
  INVALID_EMAIL: '请输入有效邮箱',
  CODE_REQUEST_FAILED: '验证码没有发出，请稍后重试',
  INVALID_CREDENTIALS: '邮箱或密码不正确',
  SIGN_IN_FAILED: '登录没有完成，请检查网络后重试',
  RATE_LIMITED: '操作过于频繁，请稍后再试',
  INVALID_REGISTRATION: '请检查注册信息',
  REGISTRATION_FAILED: '注册没有完成，请检查网络后重试',
  INVALID_PASSWORD_RESET: '请检查邮箱、密码和验证码',
  PASSWORD_RESET_FAILED: '密码重置没有完成，请检查网络后重试',
  INVALID_CURRENT_PASSWORD: '当前登录密码不正确',
  INVALID_PASSWORD_CHANGE: '请检查当前密码和新密码',
  PASSWORD_CHANGE_FAILED: '修改密码没有完成，请检查网络后重试',
  EMAIL_UNAVAILABLE: '该邮箱已被其他账号使用或不可用',
  INVALID_EMAIL_CHANGE: '请检查新邮箱、当前密码和验证码',
  EMAIL_CHANGE_FAILED: '修改邮箱没有完成，请检查网络后重试',
  EMAIL_ALREADY_REGISTERED: '该邮箱已注册，请直接登录',
  INVALID_CODE: '验证码无效或已过期，请重新获取',
  ACCOUNT_MISMATCH: '这台电脑已绑定其他账号，不能直接登录该账号',
  OFFLINE: '当前处于离线状态，无法连接服务器',
  NOT_SIGNED_IN: '尚未登录',
  SYNC_FAILED: '同步没有完成',
  DEVICES_FAILED: '设备列表加载失败',
  DEVICE_ACTION_FAILED: '设备操作没有完成',
  DEVICE_NOT_FOUND: '设备会话不存在或已被移除',
  VERSION_CONFLICT: '设备状态已变化，请刷新后重试',
  REVOKE_FAILED: '退出设备没有完成'
}

export function accountErrorText(code: string | null | undefined): string {
  if (!code) return ''
  return ERROR_TEXT[code] ?? '操作没有完成，请稍后重试'
}

export function cooldownLabel(seconds: number): string {
  if (seconds <= 0) return '获取验证码'
  return `重新获取 (${seconds}s)`
}

export function platformLabel(platform: string): string {
  switch (platform) {
    case 'windows':
      return 'Windows'
    case 'macos':
      return 'macOS'
    case 'linux':
      return 'Linux'
    case 'android':
      return 'Android'
    case 'ios':
      return 'iOS'
    default:
      return platform || '未知设备'
  }
}

export function formatDeviceTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}