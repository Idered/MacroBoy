import type { AppApi } from '../shared/contracts'

declare global {
  interface Window {
    switch2: AppApi
  }
}
