export default {
  base: '/survey/',
  build: { target: 'es2022' },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['jts-wasm'] }
}
