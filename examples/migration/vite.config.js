export default {
  base: '/migration/',
  build: { target: 'es2022', rolldownOptions: { input: ['index.html','test.html'] } },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['jts-wasm'] }
}
