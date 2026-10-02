import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useVacancySearchStore } from './vacancySearchStore'

vi.mock('../api/vacancySearchGateway', () => ({
  vacancySearchGateway: {
    getCount: vi.fn(),
  },
}))

import { vacancySearchGateway } from '../api/vacancySearchGateway'

describe('useVacancySearchStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.resetAllMocks()
  })

  describe('initial state', () => {
    it('starts with default draft', () => {
      const store = useVacancySearchStore()

      expect(store.draft.positionId).toBe(1)
      expect(store.draft.keywords).toBe('')
      expect(store.draft.inTitle).toBe(true)
      expect(store.draft.inDescription).toBe(false)
      expect(store.draft.industries).toHaveLength(3)
      expect(store.draft.experienceLevel).toBeNull()
    })

    it('starts with no count and no error', () => {
      const store = useVacancySearchStore()

      expect(store.vacanciesCount).toBeNull()
      expect(store.isCounting).toBe(false)
      expect(store.countError).toBeNull()
    })
  })

  describe('updateDraft', () => {
    it('patches draft fields', () => {
      const store = useVacancySearchStore()

      store.updateDraft({ keywords: 'vue,react', inDescription: true })

      expect(store.draft.keywords).toBe('vue,react')
      expect(store.draft.inDescription).toBe(true)
    })
  })

  describe('setIndustries', () => {
    it('replaces industries array', () => {
      const store = useVacancySearchStore()

      store.setIndustries([
        { id: 'backend', name: 'Backend' },
        { id: 'devops', name: 'DevOps' },
      ])

      expect(store.draft.industries).toHaveLength(2)
      expect(store.draft.industries[0]).toEqual({ id: 'backend', name: 'Backend' })
    })
  })

  describe('removeIndustry', () => {
    it('removes industry by id', () => {
      const store = useVacancySearchStore()

      store.removeIndustry('analytics')

      expect(store.draft.industries.find((i) => i.id === 'analytics')).toBeUndefined()
      expect(store.draft.industries).toHaveLength(2)
    })
  })

  describe('clearIndustries', () => {
    it('empties industries array', () => {
      const store = useVacancySearchStore()

      store.clearIndustries()

      expect(store.draft.industries).toEqual([])
    })
  })

  describe('fetchVacanciesCount', () => {
    it('stores count from gateway', async () => {
      vi.mocked(vacancySearchGateway.getCount).mockResolvedValue(42)

      const store = useVacancySearchStore()
      await store.fetchVacanciesCount()

      expect(store.vacanciesCount).toBe(42)
      expect(store.isCounting).toBe(false)
      expect(store.countError).toBeNull()
    })

    it('sets countError on failure', async () => {
      vi.mocked(vacancySearchGateway.getCount).mockRejectedValue(new Error('network'))

      const store = useVacancySearchStore()
      await store.fetchVacanciesCount()

      expect(store.vacanciesCount).toBeNull()
      expect(store.countError).toBe('Не удалось посчитать вакансии. Попробуйте ещё раз.')
    })

    it('ignores abort errors', async () => {
      const controller = new AbortController()
      controller.abort()
      vi.mocked(vacancySearchGateway.getCount).mockRejectedValue(
        new DOMException('aborted', 'AbortError'),
      )

      const store = useVacancySearchStore()
      await store.fetchVacanciesCount(controller.signal)

      expect(store.countError).toBeNull()
    })

    it('ignores a response for criteria edited while the request was pending', async () => {
      let resolveCount!: (value: number) => void
      vi.mocked(vacancySearchGateway.getCount).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveCount = resolve
        }),
      )
      const store = useVacancySearchStore()
      store.updateDraft({ keywords: 'vue' })
      const request = store.fetchVacanciesCount()
      const requestSignal = vi.mocked(vacancySearchGateway.getCount).mock.calls[0]?.[1]

      store.updateDraft({ keywords: 'typescript, react' })

      expect(requestSignal?.aborted).toBe(true)
      expect(store.isCounting).toBe(false)
      resolveCount(920)
      await request
      expect(store.vacanciesCount).toBeNull()

      vi.mocked(vacancySearchGateway.getCount).mockResolvedValueOnce(1032)
      await store.fetchVacanciesCount()
      expect(store.vacanciesCount).toBe(1032)
    })

    it('does not apply errors or clear loading for a newer request after editing', async () => {
      let rejectOldCount!: (reason: Error) => void
      let resolveNewCount!: (value: number) => void
      vi.mocked(vacancySearchGateway.getCount)
        .mockReturnValueOnce(
          new Promise((_, reject) => {
            rejectOldCount = reject
          }),
        )
        .mockReturnValueOnce(
          new Promise((resolve) => {
            resolveNewCount = resolve
          }),
        )
      const store = useVacancySearchStore()
      const oldRequest = store.fetchVacanciesCount()
      store.updateDraft({ keywords: 'new criteria' })
      const newRequest = store.fetchVacanciesCount()

      rejectOldCount(new Error('outdated request failed'))
      await oldRequest

      expect(store.countError).toBeNull()
      expect(store.isCounting).toBe(true)
      resolveNewCount(1032)
      await newRequest
      expect(store.vacanciesCount).toBe(1032)
      expect(store.isCounting).toBe(false)
    })

    it('does not store a successful response after external cancellation', async () => {
      let resolveCount!: (value: number) => void
      vi.mocked(vacancySearchGateway.getCount).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveCount = resolve
        }),
      )
      const controller = new AbortController()
      const store = useVacancySearchStore()
      const request = store.fetchVacanciesCount(controller.signal)

      controller.abort()
      expect(store.isCounting).toBe(false)
      resolveCount(42)
      await request

      expect(store.vacanciesCount).toBeNull()
      expect(store.countError).toBeNull()
    })
  })

  describe('editing criteria', () => {
    const changes: Array<{
      name: string
      edit: (store: ReturnType<typeof useVacancySearchStore>) => void
    }> = [
      { name: 'keywords', edit: (store) => store.updateDraft({ keywords: 'vue' }) },
      {
        name: 'excluded keywords',
        edit: (store) => store.updateDraft({ excludedKeywords: 'senior' }),
      },
      { name: 'title search', edit: (store) => store.updateDraft({ inTitle: false }) },
      { name: 'description search', edit: (store) => store.updateDraft({ inDescription: true }) },
      {
        name: 'experience',
        edit: (store) => store.updateDraft({ experienceLevel: 'one-to-three-years' }),
      },
      { name: 'position', edit: (store) => store.updateDraft({ positionId: 2 }) },
      {
        name: 'selected industries',
        edit: (store) => store.setIndustries([{ id: 'backend', name: 'Backend' }]),
      },
      { name: 'removed industry', edit: (store) => store.removeIndustry('analytics') },
      { name: 'cleared industries', edit: (store) => store.clearIndustries() },
      { name: 'direct draft edits', edit: (store) => (store.draft.keywords = 'vue') },
    ]

    it.each(changes)(
      'clears the previous count and error when changing $name',
      async ({ edit }) => {
        const store = useVacancySearchStore()
        vi.mocked(vacancySearchGateway.getCount).mockResolvedValueOnce(42)
        await store.fetchVacanciesCount()
        expect(store.vacanciesCount).toBe(42)

        edit(store)
        expect(store.vacanciesCount).toBeNull()

        vi.mocked(vacancySearchGateway.getCount).mockRejectedValueOnce(new Error('network'))
        await store.fetchVacanciesCount()
        expect(store.countError).not.toBeNull()

        store.updateDraft({ keywords: 'different criteria' })
        expect(store.countError).toBeNull()
      },
    )
  })
})
