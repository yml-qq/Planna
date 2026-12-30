import { describe, expect, it } from 'vitest'
import { avatarDescription, avatarInitial, normalizeAvatar } from './avatar'

describe('user avatar', () => {
  it('normalizes valid emoji and image avatars', () => {
    expect(normalizeAvatar({ kind: 'emoji', emoji: '🐱' })).toEqual({ kind: 'emoji', emoji: '🐱' })
    const dataUrl = 'data:image/png;base64,AAAA'
    expect(normalizeAvatar({ kind: 'image', dataUrl })).toEqual({ kind: 'image', dataUrl })
  })

  it('falls back to the default initial avatar for invalid values', () => {
    expect(normalizeAvatar(null)).toEqual({ kind: 'initial' })
    expect(normalizeAvatar({ kind: 'emoji', emoji: '' })).toEqual({ kind: 'initial' })
    expect(normalizeAvatar({ kind: 'image', dataUrl: 'https://example.com/a.png' })).toEqual({
      kind: 'initial'
    })
    expect(normalizeAvatar({ kind: 'image', dataUrl: 'data:text/html;base64,AAAA' })).toEqual({
      kind: 'initial'
    })
  })

  it('derives initials and descriptions', () => {
    expect(avatarInitial('  planna user')).toBe('P')
    expect(avatarInitial('')).toBe('P')
    expect(avatarDescription({ kind: 'initial' })).toBe('默认字母头像')
    expect(avatarDescription({ kind: 'emoji', emoji: '🐱' })).toBe('表情头像 🐱')
    expect(avatarDescription({ kind: 'image', dataUrl: 'data:image/png;base64,AAAA' })).toBe(
      '自定义图片头像'
    )
  })
})
