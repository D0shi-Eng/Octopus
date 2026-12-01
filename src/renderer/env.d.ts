/** نوع الجسر المعروض على النافذة. */

import type { OctopusApi } from '../preload'

declare global {
  interface Window {
    octopus: OctopusApi
  }
}

export {}
