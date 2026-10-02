import { watch } from 'vue'
import type { Pinia } from 'pinia'
import { useAuthStore } from '@/features/auth/model/authStore'
import { useVacancySearchStore } from '@/features/vacancy-search/model/vacancySearchStore'

export function watchSessionState(pinia: Pinia) {
  const authStore = useAuthStore(pinia)
  const vacancySearchStore = useVacancySearchStore(pinia)

  return watch(
    () => authStore.user?.id,
    () => vacancySearchStore.reset(),
    { flush: 'sync' },
  )
}
