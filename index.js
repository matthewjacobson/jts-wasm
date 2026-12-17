export { init } from './target/engine/index.js'

export function isOverloadError(error) {
  return error instanceof TypeError &&
    (error.code === 'AMBIGUOUS_OVERLOAD' || error.code === 'NO_MATCHING_OVERLOAD') &&
    typeof error.method === 'string' && Array.isArray(error.alternatives) &&
    error.alternatives.every(value=>typeof value==='string')
}
