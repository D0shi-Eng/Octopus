/** أخطاء الشبكة مع إشارة صريحة لإمكانية إعادة المحاولة. */

export class ProviderRequestError extends Error {
  readonly status: number
  readonly retryable: boolean
  readonly retryAfterMs: number | null

  constructor(message: string, status: number, retryable: boolean, retryAfterMs: number | null = null) {
    super(message)
    this.name = 'ProviderRequestError'
    this.status = status
    this.retryable = retryable
    this.retryAfterMs = retryAfterMs
  }
}

export function isRetryableError(error: unknown): boolean {
  return error instanceof ProviderRequestError && error.retryable
}
