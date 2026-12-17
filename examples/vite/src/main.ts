import { init } from 'jts-wasm'
import { survey } from './parcels.ts'
import { startPool, wasmURL } from './worker.ts'
import './style.css'

const slider = document.querySelector('input')!
const result = document.querySelector('output')!
const svg = document.querySelector('svg')!
const download = document.querySelector('a')!
const status = document.querySelector('footer')!
const paths = (rings: number[][][]) => rings.map(r => 'M' + r.map(p => p.join(',')).join('L') + 'Z').join(' ')

async function run() {
  const engine = await init(wasmURL)
  const measure = survey(engine)
  const pool = await startPool()
  addEventListener('pagehide', () => pool.terminate(), { once: true })
  let revision = 0
  async function update() {
    const id = ++revision
    const width = slider.valueAsNumber
    const { rows, strip, output, parcels } = measure(width)
    const areas = await pool.batch(rows.map(({ bytes }) => ({
      op: 'intersection', a: bytes, b: strip, format: 'area'
    } as const)))
    if (id !== revision) return
    if (areas.some((area, i) => area !== rows[i].area)) throw Error('Worker and main thread areas differ')
    const total = areas.reduce((sum, area) => sum + area, 0)
    result.textContent = total + ' m²'
    document.querySelector('strong')!.textContent = width + ' m'
    document.querySelector('ul')!.replaceChildren(...rows.map(row => {
      const item = document.createElement('li')
      item.textContent = row.properties.name + ' · ' + row.area + ' m²'
      return item
    }))
    const outlines = parcels.features.map(f => paths(f.geometry.coordinates))
    svg.innerHTML = '<defs><clipPath id="limit"><rect width="' + width + '" height="6"/></clipPath></defs>' +
      outlines.map(d => '<path d="' + d + '"/><path class="hit" clip-path="url(#limit)" d="' + d + '"/>').join('') +
      '<line x1="' + width + '" x2="' + width + '" y2="6"/>'
    if (download.href) URL.revokeObjectURL(download.href)
    download.href = URL.createObjectURL(new Blob([JSON.stringify(output)], {type: 'application/geo+json'}))
    status.textContent = 'JTS ' + engine.jts.JTSVersion.CURRENT_VERSION.toString() + ' · Checked with ' + pool.size + ' workers'
    result.dataset.width = String(width)
  }
  slider.oninput = () => update().catch(fail)
  await update()
  slider.disabled = false
}
function fail(error: Error) {
  status.textContent = error.message
  status.dataset.error = 'true'
}
run().catch(fail)
