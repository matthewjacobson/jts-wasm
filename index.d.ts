export * from './target/engine/index.js'

/** Discriminated fields on TypeErrors raised during overload selection. */
export interface OverloadError extends TypeError {
  code: 'AMBIGUOUS_OVERLOAD' | 'NO_MATCHING_OVERLOAD'
  method: string
  alternatives: string[]
}
export function isOverloadError(error: unknown): error is OverloadError
