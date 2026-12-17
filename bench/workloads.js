import { cases, polygon, other, points, denseA, denseB, hole } from './cases.js'

function evaluate(api, { op, a, b }) {
  if (op === 'fix' && !api.fix) return { skipped: true }
  try {
    const g = api.read(a)
    switch (op) {
      case 'roundtrip': return api.write(g)
      case 'isValid': return String(g.isValid())
      case 'intersects': return String(g.intersects(api.read(b)))
      case 'area': return String(api.area(g))
      case 'fix': return api.write(api.fix(g))
      case 'buffer': return api.write(g.buffer(b))
      default: return api.write(g[op](api.read(b)))
    }
  } catch (e) {
    return { error: String(e) }
  }
}

export function evaluateCases(api) {
  return cases.map(c => evaluate(api,c))
}

export function workloads(api) {
  const a = api.read(polygon), b = api.read(other)
  const largeA = api.read(denseA), largeB = api.read(denseB), donut = api.read(hole)
  const probes = points.map(p => api.read(p))
  const jobs = {
    'WKT read + area': () => api.area(api.read(polygon)),
    'WKT write': () => api.write(a).length,
    'Intersects × 256': () => {
      let hits = 0
      for (const p of probes) hits += a.intersects(p)
      return hits
    },
    Buffer: () => api.area(a.buffer(2)),
    'Buffer with hole': () => api.area(donut.buffer(-0.25)),
    Intersection: () => api.area(a.intersection(b)),
    Union: () => api.area(a.union(b)),
    'WKT → intersection → WKT': () => api.write(api.read(polygon).intersection(api.read(other))).length,
    'Dense intersection': () => api.area(largeA.intersection(largeB)),
    'Dense WKT → intersection → WKT': () => api.write(api.read(denseA).intersection(api.read(denseB))).length
  }
  return jobs
}

// Keep the output observable. Time batches, not individual calls.
export function measure(fn, duration) {
  let sum = 0, count = 0, elapsed
  const begin = performance.now()
  do {
    sum += fn()
    count++
    elapsed = performance.now() - begin
  } while (elapsed < duration)
  if (!Number.isFinite(sum) || sum <= 0) throw new Error('Unexpected result')
  return { ms: elapsed / count, count }
}

export function expandedCases(api) {
  const { read } = api
  const checks = []
  function record(op, input, args, actual) {
    checks.push([op, input, args.join('|'), String(actual)].join('\t'))
  }

  // Exercise both overlay implementations and all four operation selectors.
  for (const { a, b } of cases.filter(c => c.op === 'intersection' && !c.label.startsWith('dense/'))) {
    const left = read(a), right = read(b)
    for (const suffix of ['NG', 'Robust']) {
      for (const kind of ['intersection', 'union', 'difference', 'symDifference']) {
        const op = kind + suffix
        record(op, a, [b], left[op](right).write())
      }
    }
  }

  const west = 'POLYGON ((0 0,4 0,4.1 2,4 4,0 4,0 0))'
  const east = 'POLYGON ((4 0,8 0,8 4,4 4,4.1 2,4 0))'
  const overlaps = 'POLYGON ((3 0,8 0,8 4,3 4,3 0))'
  const gap = 'POLYGON ((4.2 0,8 0,8 4,4.2 4,4.2 0))'
  const serialize = parts => parts.map(g => g === null ? 'null' : g.write()).join('|')
  for (const b of [east, overlaps, gap]) {
    const pair = [read(west), read(b)]
    record('isValidCoverage', west, [b], api.isValidCoverage(pair))
    record('validateCoverage', west, [b], serialize(api.validateCoverage(pair)))
    record('validateCoverageGaps', west, [b, 0.5], serialize(api.validateCoverageGaps(pair, 0.5)))
  }
  for (const op of ['simplifyCoverage', 'simplifyCoverageInner', 'simplifyCoverageOuter']) {
    const result = api[op]([read(west), read(east)], 1)
    if (!api.isValidCoverage(result)) throw Error('Invalid simplified coverage')
    record(op, west, [east, 1], serialize(result))
  }

  const prepared = read(hole).prepare()
  const searches = ['POINT (0 0)', 'POINT (1 1)', 'POINT (5 5)', 'POINT (30 30)',
    'LINESTRING (-1 1,11 1)', hole, west, east, overlaps]
  const items = [west, east, hole, 'POINT EMPTY', ...searches]
  const index = api.createSTRtree(items.map(read))
  for (const wkt of searches) {
    const g = read(wkt)
    for (const op of ['contains', 'containsProperly', 'coveredBy', 'covers', 'crosses',
      'disjoint', 'intersects', 'overlaps', 'touches', 'within']) {
      record('prepared.' + op, hole, [wkt], prepared[op](g))
    }
    for (const pattern of ['T********', 'FF*FF****', 'F***1****']) {
      record('relateNG', hole, [wkt, pattern], read(hole).relateNG(g, pattern))
    }
    const hits = index.query(g)
    if (!(hits instanceof Int32Array)) throw Error('Invalid query result')
    record('query', wkt, items, '[' + hits.sort().join(', ') + ']')
  }
  for (const wkt of ['LINESTRING (2 3,2 3)', 'MULTIPOLYGON (((0 0,2 0,2 2,0 0)))']) {
    for (const collapse of [false, true]) for (const multi of [false, true]) {
      record('fixWithOptions', wkt, [collapse, multi], read(wkt).fixWithOptions(collapse, multi).write())
    }
  }
  const cloud = 'MULTIPOINT ((0 0),(1 3),(2 1),(2 3),(4 0),(4 4),(0 4),(3 1),(2 0))'
  for (const ratio of [0, 0.5, 1]) for (const holes of [false, true]) {
    record('concaveHull', cloud, [ratio, holes], read(cloud).concaveHull(ratio, holes).write())
  }

  return checks
}
