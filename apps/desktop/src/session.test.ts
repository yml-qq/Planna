import { describe, expect, it } from 'vitest'
import {
  MemoryBridge,
  type AuthUser,
  type DesktopBridge,
  type DeviceSession,
  type SessionSnapshot,
  type SyncSummary
} from './api'
import { createSessionStore, type TimerHandle } from './session'

interface Scheduled {
  callback: () => void
  delay: number
  cancelled: boolean
}

function fakeInterval(): { callbacks: Scheduled[]; schedule: (callback: () => void, delay: number) => TimerHandle } {
  const callbacks: Scheduled[] = []
  return {
    callbacks,
    schedule: (callback, delay) => {
      const handle: Scheduled = { callback, delay, cancelled: false }
      callbacks.push(handle)
      return { cancel: () => (handle.cancelled = true) }
    }
  }
}

function bridge(overrides: Partial<DesktopBridge> = {}): DesktopBridge {
  const base = new MemoryBridge()
  return new Proxy(base as DesktopBridge, {
    get(target, property, receiver) {
      if (property in overrides) {
        return overrides[property as keyof DesktopBridge]
      }
      return Reflect.get(target, property, receiver)
    }
  }) as DesktopBridge
}

const user: AuthUser = { id: 'user-1', email: 'user@example.test', nickname: 'User' }
const signedIn: SessionSnapshot = { status: 'signed_in', user }
const offline: SessionSnapshot = { status: 'offline', user }

function sessionOptions() {
  return {
    baseUrl: () => 'http://api.test',
    deviceId: 'device-1'
  }
}

describe('session store', () => {
  it('requests a login code only for a plausible email', async () => {
    const calls: string[] = []
    const store = createSessionStore(
      bridge({
        requestLoginCode: async (_baseUrl, email) => {
          calls.push(email)
          return '2026-11-12T00:10:00Z'
        }
      }),
      sessionOptions()
    )
    expect(await store.requestCode('not-an-email')).toBe(false)
    expect(store.error.value).toBe('INVALID_EMAIL')
    expect(calls).toEqual([])
    expect(await store.requestCode(' user@example.test ')).toBe(true)
    expect(calls).toEqual(['user@example.test'])
    expect(store.requested.value).toBe(true)
  })

  it('validates registration and requests a registration code', async () => {
    const calls: string[] = []
    const store = createSessionStore(
      bridge({
        requestRegisterCode: async (_baseUrl, email) => {
          calls.push(email)
          return '2026-11-12T00:10:00Z'
        },
        registerAccount: async (_baseUrl, nickname, email) => ({
          id: 'new-user',
          email,
          nickname
        })
      }),
      sessionOptions()
    )
    expect(await store.requestRegisterCode('bad')).toBe(false)
    expect(await store.requestRegisterCode(' new@example.test ')).toBe(true)
    expect(calls).toEqual(['new@example.test'])

    const valid = {
      nickname: ' 小明 ',
      email: 'new@example.test',
      password: 'strong-password-1',
      confirmPassword: 'strong-password-1',
      code: '123456'
    }
    expect(await store.register({ ...valid, confirmPassword: 'different-password' })).toBeNull()
    expect(store.error.value).toBe('INVALID_REGISTRATION')
    expect(await store.register({ ...valid, password: 'short', confirmPassword: 'short' })).toBeNull()
    const created = await store.register(valid)
    expect(created).toEqual({ id: 'new-user', email: 'new@example.test', nickname: '小明' })
    expect(store.status.value).toBe('signed_out')
  })

  it('signs in with a legacy code without exposing an access token', async () => {
    const interval = fakeInterval()
    const store = createSessionStore(
      bridge({ loginWithCode: async () => signedIn }),
      {
        ...sessionOptions(),
        scheduleInterval: interval.schedule
      }
    )
    expect(await store.signIn('user@example.test', '12ab')).toBe(false)
    expect(store.error.value).toBe('INVALID_CREDENTIALS')
    expect(await store.signIn('user@example.test', '123456')).toBe(true)
    expect(store.status.value).toBe('signed_in')
    expect(store.user.value).toEqual(user)
    expect(interval.callbacks).toHaveLength(1)
    expect(interval.callbacks[0]!.delay).toBe(300_000)
  })

  it('signs in with email and password and keeps only the profile', async () => {
    const calls: Array<[string, string]> = []
    const store = createSessionStore(
      bridge({
        loginWithPassword: async (_baseUrl, email, password) => {
          calls.push([email, password])
          return signedIn
        }
      }),
      sessionOptions()
    )
    expect(await store.signInWithPassword('bad', 'password-123')).toBe(false)
    expect(await store.signInWithPassword(' user@example.test ', 'password-123')).toBe(true)
    expect(calls).toEqual([['user@example.test', 'password-123']])
    expect(store.status.value).toBe('signed_in')
    expect(store.user.value).toEqual(user)
    expect('token' in store).toBe(false)
  })

  it('signs out through the server when online and cancels background sync', async () => {
    const calls: Array<[string, boolean]> = []
    const interval = fakeInterval()
    const store = createSessionStore(
      bridge({
        signOut: async (baseUrl, online) => {
          calls.push([baseUrl, online])
        }
      }),
      { ...sessionOptions(), scheduleInterval: interval.schedule }
    )
    await store.signIn('user@example.test', '123456')
    await store.signOut()
    expect(calls).toEqual([['http://api.test', true]])
    expect(store.status.value).toBe('signed_out')
    expect(store.user.value).toBeNull()
    expect(interval.callbacks[0]!.cancelled).toBe(true)
  })

  it('restores a signed-in session and enters offline mode without scheduling sync', async () => {
    const interval = fakeInterval()
    const restoring = createSessionStore(
      bridge({ restoreSession: async () => signedIn }),
      { ...sessionOptions(), scheduleInterval: interval.schedule }
    )
    expect(await restoring.restore()).toBe(true)
    expect(restoring.status.value).toBe('signed_in')
    expect(restoring.user.value).toEqual(user)
    expect(interval.callbacks).toHaveLength(1)

    const offlineStore = createSessionStore(
      bridge({ restoreSession: async () => offline }),
      { ...sessionOptions(), scheduleInterval: interval.schedule }
    )
    expect(await offlineStore.restore()).toBe(true)
    expect(offlineStore.status.value).toBe('offline')
    expect(offlineStore.user.value).toEqual(user)
    expect(await offlineStore.sync()).toBe(false)
    expect(offlineStore.error.value).toBe('OFFLINE')

    const failing = createSessionStore(
      bridge({
        restoreSession: async () => {
          throw new Error('NO_SESSION')
        }
      }),
      sessionOptions()
    )
    expect(await failing.restore()).toBe(false)
    expect(failing.status.value).toBe('signed_out')
    expect(failing.user.value).toBeNull()
  })

  it('syncs only while signed in and reports summary or failure', async () => {
    const summary: SyncSummary = {
      pushed: 1,
      duplicates: 0,
      conflicts: [],
      rejected: 0,
      pulled: 2,
      skippedStale: 0,
      cursor: 'cursor-1'
    }
    const store = createSessionStore(
      bridge({ runSync: async () => summary }),
      sessionOptions()
    )
    expect(await store.sync()).toBe(false)
    expect(store.error.value).toBe('NOT_SIGNED_IN')
    await store.signIn('user@example.test', '123456')
    expect(await store.sync()).toBe(true)
    expect(store.lastSync.value).toEqual(summary)

    const failing = createSessionStore(
      bridge({
        runSync: async () => {
          throw new Error('offline')
        }
      }),
      sessionOptions()
    )
    await failing.signIn('user@example.test', '123456')
    expect(await failing.sync()).toBe(false)
    expect(failing.error.value).toBe('SYNC_FAILED')
  })

  it('can disable background sync', async () => {
    const interval = fakeInterval()
    const store = createSessionStore(bridge(), {
      ...sessionOptions(),
      scheduleInterval: interval.schedule,
      autoSync: false
    })
    await store.signIn('user@example.test', '123456')
    expect(interval.callbacks).toHaveLength(0)
  })
})

describe('account recovery, retry hints and devices', () => {
  it('requests a reset code and resets the password without signing in', async () => {
    const resetCalls: string[] = []
    const store = createSessionStore(
      bridge({
        requestPasswordResetCode: async () => {
          resetCalls.push('code')
          return '2026-12-26T00:10:00Z'
        },
        resetPassword: async (_baseUrl, email, password, code) => {
          resetCalls.push(email + ':' + password + ':' + code)
          return user
        }
      }),
      sessionOptions()
    )
    expect(await store.requestPasswordResetCode('user@example.test')).toBe(true)
    expect(
      await store.resetPassword({
        email: 'user@example.test',
        password: 'new-password-123',
        confirmPassword: 'different-password',
        code: '123456'
      })
    ).toBeNull()
    expect(store.error.value).toBe('INVALID_PASSWORD_RESET')
    expect(
      await store.resetPassword({
        email: ' user@example.test ',
        password: 'new-password-123',
        confirmPassword: 'new-password-123',
        code: '123456'
      })
    ).toEqual(user)
    expect(store.status.value).toBe('signed_out')
    expect(store.cachedAccount.value).toEqual(user)
    expect(resetCalls).toEqual(['code', 'user@example.test:new-password-123:123456'])
  })

  it('changes password while keeping the current session profile', async () => {
    const calls: string[] = []
    const store = createSessionStore(
      bridge({
        restoreSession: async () => signedIn,
        changePassword: async (_baseUrl, currentPassword, newPassword) => {
          calls.push(currentPassword + '->' + newPassword)
          return user
        }
      }),
      sessionOptions()
    )
    await store.restore()
    await store.refreshDevices()
    expect(
      await store.changePassword({
        currentPassword: '',
        newPassword: 'short',
        confirmPassword: 'other'
      })
    ).toBe(false)
    expect(store.error.value).toBe('INVALID_PASSWORD_CHANGE')
    expect(
      await store.changePassword({
        currentPassword: 'old-password-123',
        newPassword: 'new-password-123',
        confirmPassword: 'new-password-123'
      })
    ).toBe(true)
    expect(calls).toEqual(['old-password-123->new-password-123'])
    expect(store.status.value).toBe('signed_in')
    expect(store.user.value).toEqual(user)
  })

  it('maps a wrong current password from the bridge', async () => {
    const store = createSessionStore(
      bridge({
        restoreSession: async () => signedIn,
        changePassword: async () => {
          throw new Error('401:INVALID_CURRENT_PASSWORD')
        }
      }),
      sessionOptions()
    )
    await store.restore()
    expect(
      await store.changePassword({
        currentPassword: 'wrong-password-123',
        newPassword: 'new-password-123',
        confirmPassword: 'new-password-123'
      })
    ).toBe(false)
    expect(store.error.value).toBe('INVALID_CURRENT_PASSWORD')
  })

  it('changes email while preserving the signed-in session and current device', async () => {
    const calls: string[] = []
    const store = createSessionStore(
      bridge({
        restoreSession: async () => signedIn,
        listDevices: async () => [
          {
            id: 'current',
            deviceName: 'This PC',
            platform: 'windows',
            version: 1,
            createdAt: '2026-12-26T00:00:00Z',
            isCurrent: true
          },
          {
            id: 'other',
            deviceName: 'Other',
            platform: 'macos',
            version: 1,
            createdAt: '2026-12-25T00:00:00Z',
            isCurrent: false
          }
        ],
        requestEmailChangeCode: async (_baseUrl, newEmail, currentPassword) => {
          calls.push('code:' + newEmail + ':' + currentPassword)
          return '2026-12-26T00:10:00Z'
        },
        changeEmail: async (_baseUrl, newEmail, currentPassword, code) => {
          calls.push('change:' + newEmail + ':' + currentPassword + ':' + code)
          return { ...user, email: newEmail.trim().toLowerCase() }
        }
      }),
      sessionOptions()
    )
    await store.restore()
    await store.refreshDevices()
    expect(store.devices.value).toHaveLength(2)
    expect(await store.requestEmailChangeCode('new@example.test', 'current-password')).toBe(true)
    expect(
      await store.changeEmail({
        newEmail: 'bad',
        currentPassword: 'current-password',
        code: '123456'
      })
    ).toBe(false)
    expect(store.error.value).toBe('INVALID_EMAIL_CHANGE')
    expect(
      await store.changeEmail({
        newEmail: 'new@example.test',
        currentPassword: 'current-password',
        code: '123456'
      })
    ).toBe(true)
    expect(calls).toEqual([
      'code:new@example.test:current-password',
      'change:new@example.test:current-password:123456'
    ])
    expect(store.status.value).toBe('signed_in')
    expect(store.user.value?.email).toBe('new@example.test')
    expect(store.cachedAccount.value?.email).toBe('new@example.test')
    expect(store.devices.value.map((device) => device.id)).toEqual(['current'])
  })

  it('surfaces Retry-After from a rate-limited registration code request', async () => {
    const store = createSessionStore(
      bridge({
        requestRegisterCode: async () => {
          throw new Error('429:RATE_LIMITED:42')
        }
      }),
      sessionOptions()
    )
    expect(await store.requestRegisterCode('user@example.test')).toBe(false)
    expect(store.error.value).toBe('RATE_LIMITED')
    expect(store.retryAfter.value).toBe(42)
  })

  it('loads the cached SQLite account profile when restore fails', async () => {
    const store = createSessionStore(
      bridge({
        restoreSession: async () => {
          throw new Error('NO_SESSION')
        },
        accountProfile: async () => user
      }),
      sessionOptions()
    )
    expect(await store.restore()).toBe(false)
    expect(store.status.value).toBe('signed_out')
    expect(store.cachedAccount.value).toEqual(user)
  })

  it('lists and revokes other device sessions but never revokes the current one', async () => {
    const devices: DeviceSession[] = [
      {
        id: 'current',
        deviceName: 'This PC',
        platform: 'windows',
        version: 1,
        createdAt: '2026-12-26T00:00:00Z',
        isCurrent: true
      },
      {
        id: 'other-1',
        deviceName: 'Laptop',
        platform: 'macos',
        version: 2,
        createdAt: '2026-12-25T00:00:00Z',
        isCurrent: false
      },
      {
        id: 'other-2',
        deviceName: 'Linux box',
        platform: 'linux',
        version: 1,
        createdAt: '2026-12-24T00:00:00Z',
        isCurrent: false
      }
    ]
    const revoked: string[] = []
    const store = createSessionStore(
      bridge({
        restoreSession: async () => signedIn,
        listDevices: async () => devices.map((device) => ({ ...device })),
        revokeDevice: async (_baseUrl, deviceId) => {
          revoked.push(deviceId)
        }
      }),
      sessionOptions()
    )
    await store.restore()
    await store.refreshDevices()
    expect(store.devices.value).toHaveLength(3)
    expect(await store.revokeDevice(store.devices.value[0]!)).toBe(false)
    expect(await store.revokeDevice(store.devices.value[1]!)).toBe(true)
    expect(revoked).toEqual(['other-1'])
    expect(store.devices.value.map((device) => device.id)).toEqual(['current', 'other-2'])
    expect(await store.revokeOtherDevices()).toBe(true)
    expect(revoked).toEqual(['other-1', 'other-2'])
    expect(store.devices.value.map((device) => device.id)).toEqual(['current'])
  })

  it('maps device version conflicts without removing the session', async () => {
    const store = createSessionStore(
      bridge({
        restoreSession: async () => signedIn,
        listDevices: async () => [
          {
            id: 'other',
            deviceName: 'Laptop',
            platform: 'macos',
            version: 1,
            createdAt: '2026-12-25T00:00:00Z',
            isCurrent: false
          }
        ],
        revokeDevice: async () => {
          throw new Error('409:VERSION_CONFLICT')
        }
      }),
      sessionOptions()
    )
    await store.restore()
    await store.refreshDevices()
    expect(await store.revokeDevice(store.devices.value[0]!)).toBe(false)
    expect(store.devicesError.value).toBe('VERSION_CONFLICT')
    expect(store.status.value).toBe('signed_in')
  })
})

describe('network recovery', () => {
  it('syncs when connectivity returns and unsubscribes on sign-out', async () => {
    let syncs = 0
    const onlineCallbacks: Array<() => void> = []
    let unsubscribed = false
    const store = createSessionStore(
      bridge({
        runSync: async () => {
          syncs += 1
          return {
            pushed: 0,
            duplicates: 0,
            conflicts: [],
            rejected: 0,
            pulled: 0,
            skippedStale: 0,
            cursor: null
          }
        }
      }),
      {
        ...sessionOptions(),
        scheduleInterval: fakeInterval().schedule,
        watchOnline: (callback) => {
          onlineCallbacks.push(callback)
          return () => {
            unsubscribed = true
          }
        }
      }
    )
    await store.signIn('user@example.test', '123456')
    onlineCallbacks[0]!()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(syncs).toBe(1)
    await store.signOut()
    expect(unsubscribed).toBe(true)
  })
})