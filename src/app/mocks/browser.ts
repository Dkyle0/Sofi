import { setupWorker } from 'msw/browser'
import { HttpNetworkFrame } from 'msw/experimental'
import { handlers } from '@/app/mocks/handlers'

export const worker = setupWorker(...handlers)

export async function startMockWorker() {
  await worker.start({
    onUnhandledFrame({ frame, defaults }) {
      if (!(frame instanceof HttpNetworkFrame)) {
        return
      }

      const url = new URL(frame.data.request.url)
      const isApplicationApi =
        url.pathname.startsWith('/api') || url.pathname.startsWith('/vacancy-parser')
      const isExternalRequest = url.origin !== window.location.origin

      if (isApplicationApi || isExternalRequest) {
        defaults.error()
        // MSW 3 only logs by default; reject with a network error to stop passthrough.
        throw Response.error()
      }
    },
  })
}
