import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { IndustryItem } from '@/entities/industry'
import { vacancySearchGateway } from '../api/vacancySearchGateway'
import { createVacancySearchCriteria, type VacancySearchDraft } from './types'

function createInitialDraft(): VacancySearchDraft {
  return {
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
  }
}

function isAborted(signal?: AbortSignal) {
  return signal?.aborted ?? false
}

export const useVacancySearchStore = defineStore('vacancy-search', () => {
  const draft = ref<VacancySearchDraft>(createInitialDraft())
  const vacanciesCount = ref<number | null>(null)
  const isCounting = ref(false)
  const countError = ref<string | null>(null)

  let countRequestId = 0
  let countController: AbortController | undefined

  function invalidateCount() {
    countRequestId++
    countController?.abort()
    countController = undefined
    vacanciesCount.value = null
    countError.value = null
    isCounting.value = false
  }

  function reset() {
    draft.value = createInitialDraft()
  }

  function updateDraft(patch: Partial<Omit<VacancySearchDraft, 'industries'>>) {
    Object.assign(draft.value, patch)
  }

  function setIndustries(industries: IndustryItem[]) {
    draft.value.industries = [...industries]
  }

  function removeIndustry(industryId: string) {
    draft.value.industries = draft.value.industries.filter((industry) => industry.id !== industryId)
  }

  function clearIndustries() {
    draft.value.industries = []
  }

  async function fetchVacanciesCount(signal?: AbortSignal) {
    invalidateCount()
    const requestId = countRequestId
    const controller = new AbortController()
    countController = controller
    isCounting.value = true

    function abortRequest() {
      controller.abort()
      if (requestId === countRequestId) {
        invalidateCount()
      }
    }

    signal?.addEventListener('abort', abortRequest, { once: true })

    try {
      if (isAborted(signal)) {
        abortRequest()
        return
      }

      const count = await vacancySearchGateway.getCount(
        createVacancySearchCriteria(draft.value),
        controller.signal,
      )
      if (requestId === countRequestId && !controller.signal.aborted) {
        vacanciesCount.value = count
      }
    } catch {
      if (requestId === countRequestId && !controller.signal.aborted) {
        countError.value = 'Не удалось посчитать вакансии. Попробуйте ещё раз.'
      }
    } finally {
      signal?.removeEventListener('abort', abortRequest)
      if (requestId === countRequestId) {
        countController = undefined
        isCounting.value = false
      }
    }
  }

  watch(draft, invalidateCount, { deep: true, flush: 'sync' })

  return {
    draft,
    vacanciesCount,
    isCounting,
    countError,
    reset,
    updateDraft,
    setIndustries,
    removeIndustry,
    clearIndustries,
    fetchVacanciesCount,
  }
})
