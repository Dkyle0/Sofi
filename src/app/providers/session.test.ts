import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { WatchStopHandle } from 'vue'
import type { User } from '@/entities/user'
import { authGateway } from '@/features/auth/api/authGateway'
import { useAuthStore } from '@/features/auth/model/authStore'
import { vacancySearchGateway } from '@/features/vacancy-search/api/vacancySearchGateway'
import { useVacancySearchStore } from '@/features/vacancy-search/model/vacancySearchStore'
import { watchSessionState } from './session'

vi.mock('@/features/auth/api/authGateway', () => ({
  authGateway: {
    login: vi.fn(),
    restoreSession: vi.fn(),
    logout: vi.fn(),
  },
}))

vi.mock('@/features/vacancy-search/api/vacancySearchGateway', () => ({
  vacancySearchGateway: { getCount: vi.fn() },
}))

function createUser(id: string): User {
  return {
    id,
    email: `${id}@example.test`,
    name: id,
    gender: 'female',
    firstName: id,
    lastName: null,
    phone: null,
    telegram: null,
    portfolioLink: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: null,
    lastLogin: null,
    plan: { id: 1, name: 'trial', price: 0, durationDays: 14, features: [] },
    trialEnd: '2025-01-15T00:00:00.000Z',
    subscriptionExpiry: '2025-02-01T00:00:00.000Z',
    paymentStatus: 'trial',
    subscriptionProductCode: null,
    isCancelled: false,
    promoDiscountPercent: null,
  }
}

describe('session state', () => {
  let auth: ReturnType<typeof useAuthStore>
  let search: ReturnType<typeof useVacancySearchStore>
  let stopWatching: WatchStopHandle

  beforeEach(() => {
    vi.resetAllMocks()
    const pinia = createPinia()
    setActivePinia(pinia)
    auth = useAuthStore(pinia)
    search = useVacancySearchStore(pinia)
    stopWatching = watchSessionState(pinia)
    auth.user = createUser('alice')
  })

  afterEach(() => stopWatching())

  async function fillAliceSearch() {
    search.updateDraft({
      keywords: 'alice-private-search',
      excludedKeywords: 'senior',
      inTitle: false,
      inDescription: true,
      experienceLevel: 'six-plus-years',
      positionId: 2,
    })
    search.setIndustries([{ id: 'backend', name: 'Backend' }])
    vi.mocked(vacancySearchGateway.getCount).mockResolvedValueOnce(42)
    await search.fetchVacanciesCount()
  }

  function expectDefaultSearch() {
    expect(search.draft).toEqual({
      positionId: 1,
      keywords: '',
      excludedKeywords: '',
      inTitle: true,
      inDescription: false,
      industries: [
        { id: 'analytics', name: 'Аналитик' },
        { id: 'game-design', name: 'Гейм-дизайнер' },
        { id: 'product', name: 'Менеджер продукта' },
      ],
      experienceLevel: null,
    })
    expect(search.vacanciesCount).toBeNull()
    expect(search.countError).toBeNull()
    expect(search.isCounting).toBe(false)
  }

  it.each([false, true])(
    'clears all search criteria on logout and next login (logout fails: %s)',
    async (logoutFails) => {
      await fillAliceSearch()
      if (logoutFails) {
        vi.mocked(authGateway.logout).mockRejectedValueOnce(new Error('offline'))
      } else {
        vi.mocked(authGateway.logout).mockResolvedValueOnce(undefined)
      }

      await auth.logout()
      expectDefaultSearch()

      vi.mocked(authGateway.login).mockResolvedValueOnce(createUser('bob'))
      await auth.login({ username: 'bob@example.test', password: 'password' })

      expect(auth.user?.id).toBe('bob')
      expectDefaultSearch()
    },
  )

  it('cancels the old session request and ignores its late response after a new login', async () => {
    let resolveOldCount!: (value: number) => void
    vi.mocked(vacancySearchGateway.getCount).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOldCount = resolve
      }),
    )
    search.updateDraft({ keywords: 'alice-private-search' })
    const oldRequest = search.fetchVacanciesCount()
    const oldSignal = vi.mocked(vacancySearchGateway.getCount).mock.calls[0]?.[1]

    auth.clearSession()
    expect(oldSignal?.aborted).toBe(true)
    expectDefaultSearch()

    vi.mocked(authGateway.login).mockResolvedValueOnce(createUser('bob'))
    await auth.login({ username: 'bob@example.test', password: 'password' })
    search.updateDraft({ keywords: 'bob-search' })
    vi.mocked(vacancySearchGateway.getCount).mockResolvedValueOnce(11)
    await search.fetchVacanciesCount()

    resolveOldCount(42)
    await oldRequest

    expect(search.draft.keywords).toBe('bob-search')
    expect(search.vacanciesCount).toBe(11)
    expect(search.countError).toBeNull()
  })

  it('resets search when login switches to another user without an explicit logout', async () => {
    await fillAliceSearch()
    vi.mocked(authGateway.login).mockResolvedValueOnce(createUser('bob'))

    await auth.login({ username: 'bob@example.test', password: 'password' })

    expectDefaultSearch()
  })

  it.each([null, createUser('bob')])(
    'resets search when restoring a different session (%s)',
    async (restoredUser) => {
      await fillAliceSearch()
      vi.mocked(authGateway.restoreSession).mockResolvedValueOnce(restoredUser)

      await auth.restoreSession()

      expectDefaultSearch()
    },
  )

  it('preserves search when refreshing the same user', async () => {
    await fillAliceSearch()
    vi.mocked(authGateway.restoreSession).mockResolvedValueOnce({
      ...createUser('alice'),
      name: 'Updated name',
    })

    await auth.restoreSession()

    expect(search.draft.keywords).toBe('alice-private-search')
    expect(search.vacanciesCount).toBe(42)
  })
})
