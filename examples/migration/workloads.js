// The same application code runs in a page or module worker with either adapter.
export async function open(engine) {
  const module = engine === 'jsts' ? await import('./jsts.js') : await import('./wasm.js')
  return module.load()
}

export function prepare(api, data) {
  const {GeometrySnapper, Polygonizer, TopologyPreservingSimplifier,
    GeometryPrecisionReducer, PrecisionModel, read, write, array} = api
  const parcels = data.parcels.map(p => read(p.geometry))
  const query = api.index(parcels)
  const grid = new PrecisionModel(10)

  function analyze({seed, center}) {
    const zone = read(center).buffer(150, 8)
    const clips = [], neighbors = []
    for (const i of query(zone)) {
      const part = parcels[i].intersection(zone)
      if (part.getArea() > 0) clips.push([data.parcels[i].id, write(part)])
    }
    for (const i of query(parcels[seed])) {
      if (i !== seed && parcels[i].touches(parcels[seed]) &&
          parcels[i].intersection(parcels[seed]).getLength() > 0) neighbors.push(data.parcels[i].id)
    }
    clips.sort(([a], [b]) => a.localeCompare(b))
    return {clips, neighbors: neighbors.sort()}
  }

  function cleanup({geometry}, trace) {
    const g = read(geometry)
    const valid = g.isValid()
    const repaired = valid ? g : g.buffer(0)
    const simple = TopologyPreservingSimplifier.simplify(repaired, 0.35)
    const stages = trace ? {repaired: write(repaired), simplified: write(simple)} : {}
    return {valid, ...stages, result: write(GeometryPrecisionReducer.reduce(simple, grid))}
  }

  function edit({seed, line}) {
    const parcel = parcels[seed]
    const cut = new GeometrySnapper(read(line)).snapTo(parcel, 0.1)
    const polygonizer = new Polygonizer()
    polygonizer.add(parcel.getBoundary().union(cut))
    const pieces = array(polygonizer.getPolygons()).filter(p => parcel.covers(p.getInteriorPoint()))
    if (!pieces.length) throw Error('No polygon after cutting')
    const merged = pieces.reduce((a, b) => a.union(b))
    return {cut: write(cut), pieces: pieces.map(write), merged: write(merged)}
  }

  const tasks = {analyze, cleanup, edit}
  return (name, cases = data[name], trace = false) => cases.map(item => {
    try { return tasks[name](item, trace) }
    catch (error) { return {error: String(error)} }
  })
}
