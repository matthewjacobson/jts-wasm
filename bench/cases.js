function box(x, y, width, height) {
  const r = x + width, t = y + height
  return `POLYGON ((${x} ${y}, ${r} ${y}, ${r} ${t}, ${x} ${t}, ${x} ${y}))`
}

// Smooth, nonconvex rings with exact closure and deterministic decimal coordinates.
export function ring(n, x) {
  const points = Array.from({ length: n }, (_, i) => {
    const a = 2 * Math.PI * i / n, r = 100 + 8 * Math.sin(11 * a)
    return (x + r * Math.cos(a)).toFixed(6) + ' ' + (r * Math.sin(a)).toFixed(6)
  })
  return 'POLYGON ((' + [...points, points[0]].join(', ') + '))'
}

export const polygon = ring(512, 0)
export const other = ring(512, 54)
export const denseA = ring(10000, 0)
export const denseB = ring(10000, 54)
export const points = Array.from({ length: 256 }, (_, i) =>
  `POINT (${i - 128} ${i % 13})`)
const square = box(0, 0, 10, 10)
export const hole = 'POLYGON ((0 0,10 0,10 10,0 10,0 0),(2 2,2 8,8 8,8 2,2 2))'
const bow = 'POLYGON ((0 0,4 4,0 4,4 0,0 0))'
const line = 'LINESTRING (-1 3,6 3,6 12)'

export const cases = []
function add(label, op, a, b = '') {
  cases.push({ label: label + '/' + op, op, a, b })
}
for (const [name, a] of Object.entries({
  empty: 'POINT EMPTY', multi: 'MULTIPOINT ((1 2),(5 7))', hole, bow,
  fractional: 'POINT (-123.123456789 42.000000001)', line, square, polygon,
  mixed: 'GEOMETRYCOLLECTION (POINT (2 3), LINESTRING (0 0, 2 2))',
  emptyPoly: 'POLYGON EMPTY', repeat: 'LINESTRING (1 1,1 1,2 2)'
})) {
  for (const op of ['roundtrip', 'isValid', 'area']) add(name, op, a)
}
for (const [name, a, b] of [
  ['identical', square, square], ['disjoint', square, box(11, 2, 3, 4)],
  ['touch', square, box(10, 2, 2, 1)], ['corner', square, box(10, 10, 2, 2)],
  ['sliver', square, box(9.999999999, 0, 1, 1)], ['hole', hole, box(3, 3, 2, 2)],
  ['cross', line, hole], ['empty', square, 'POLYGON EMPTY'],
  ['large', box(1e7, 1e7, 6, 8), box(1e7 + 2, 1e7 + 3, 7, 7)],
  ['lines', 'LINESTRING (0 0, 1 1)', 'LINESTRING (0 1, 1 0)'],
  ['lobes', polygon, other],
  ...Array.from({length: 16}, (_, i) =>
    ['offset' + i, square, box(i * 0.8 - 2, (i * 7) % 11 - 1, 4, 3)])
]) {
  for (const op of ['intersects', 'intersection', 'union']) add(name, op, a, b)
}
for (const [i, point] of points.entries()) add('probe' + i, 'intersects', polygon, point)
for (const [label, a, d] of [
  ['point', 'POINT (0 0)', 1], ['line', line, 0.5], ['hole', hole, -0.25],
  ['collapse', square, -6], ['lobes', polygon, 2], ['zero', bow, 0]
]) add(label, 'buffer', a, d)
for (const [label, a] of Object.entries({ bow, square, hole })) add(label, 'fix', a)

// Vary both tessellation and offset so the overlay suite includes non-axis-aligned edges.
for (let i = 0; i < 24; i++) {
  const a = ring(48 + i * 3, 0), b = ring(61 + i * 2, 5 + 8 * i)
  for (const op of ['union', 'intersection']) add('curves' + i, op, a, b)
}
for (const op of ['roundtrip', 'intersection', 'union']) {
  add('dense', op, denseA, op === 'roundtrip' ? '' : denseB)
}
