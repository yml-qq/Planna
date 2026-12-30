export type UserAvatar =
  | { kind: 'initial' }
  | { kind: 'emoji'; emoji: string }
  | { kind: 'image'; dataUrl: string }

export const DEFAULT_AVATAR: UserAvatar = { kind: 'initial' }

export const AVATAR_EMOJIS = [
  '😀',
  '😎',
  '🥳',
  '🐱',
  '🐶',
  '🦊',
  '🐼',
  '🐨',
  '🐯',
  '🦁',
  '🐸',
  '🐧',
  '🦄',
  '🐙',
  '🦋',
  '🌻',
  '🌟',
  '🌈',
  '🍀',
  '⚡',
  '🔥',
  '🎧',
  '🚀',
  '☕'
] as const

const MAX_AVATAR_DATA_URL_LENGTH = 1_800_000
export const MAX_AVATAR_FILE_BYTES = 8 * 1024 * 1024

export function normalizeAvatar(raw: unknown): UserAvatar {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_AVATAR }
  const value = raw as Record<string, unknown>
  if (value.kind === 'emoji' && typeof value.emoji === 'string') {
    const emoji = value.emoji.trim()
    if (emoji.length > 0 && emoji.length <= 32 && Array.from(emoji).length <= 4) {
      return { kind: 'emoji', emoji }
    }
    return { ...DEFAULT_AVATAR }
  }
  if (
    value.kind === 'image' &&
    typeof value.dataUrl === 'string' &&
    value.dataUrl.startsWith('data:image/') &&
    value.dataUrl.length <= MAX_AVATAR_DATA_URL_LENGTH
  ) {
    return { kind: 'image', dataUrl: value.dataUrl }
  }
  return { ...DEFAULT_AVATAR }
}

export function avatarInitial(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? 'P'
}

export function avatarDescription(avatar: UserAvatar): string {
  switch (avatar.kind) {
    case 'emoji':
      return `表情头像 ${avatar.emoji}`
    case 'image':
      return '自定义图片头像'
    default:
      return '默认字母头像'
  }
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('INVALID_IMAGE'))
    }
    image.src = url
  })
}

/** Crops the selected image to a centered square and resizes it for local storage. */
export async function avatarFromFile(file: File): Promise<UserAvatar> {
  if (!file.type.startsWith('image/')) throw new Error('INVALID_IMAGE')
  if (file.size > MAX_AVATAR_FILE_BYTES) throw new Error('IMAGE_TOO_LARGE')
  const image = await loadImageFromFile(file)
  const width = image.naturalWidth || image.width
  const height = image.naturalHeight || image.height
  if (width <= 0 || height <= 0) throw new Error('INVALID_IMAGE')
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) throw new Error('CANVAS_UNAVAILABLE')
  const side = Math.min(width, height)
  const sx = Math.floor((width - side) / 2)
  const sy = Math.floor((height - side) / 2)
  context.drawImage(image, sx, sy, side, side, 0, 0, size, size)
  let dataUrl = canvas.toDataURL('image/webp', 0.9)
  if (!dataUrl.startsWith('data:image/')) throw new Error('INVALID_IMAGE')
  if (dataUrl.length > MAX_AVATAR_DATA_URL_LENGTH) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.8)
  }
  if (dataUrl.length > MAX_AVATAR_DATA_URL_LENGTH) throw new Error('IMAGE_TOO_LARGE')
  return { kind: 'image', dataUrl }
}
