import type { Engine, Geometry, OverlaySelection } from '../target/native/index.js'

function selection(engine: Engine, shapes: readonly Geometry[]): Geometry {
  const [a,b,c] = engine.overlaySources(shapes, 4)
  const patch: OverlaySelection = a.intersection(b).intersection(c)
  const {geometry,precisionScale,refinements,unresolved}=patch.toAdaptiveGeometry(2)
  const details: [Geometry,number,number,boolean]=[geometry,precisionScale,refinements,unresolved]
  const predicted: Geometry = patch.toAdaptiveGeometry(10, {preferredRefinements: 3}).geometry
  const polished: Geometry = patch.toAdaptiveGeometry(10, {preferredRefinements: 3, relativeAreaTolerance: 1e-7}).geometry
  const measured: Geometry = patch.toAdaptiveGeometry(10, {preferredRefinements: 3, areaScoring: 'output'}).geometry
  // @ts-expect-error Only grid and output area scoring are supported.
  patch.toAdaptiveGeometry(10, {areaScoring: 'rounded'})
  // @ts-expect-error The relative area target is numeric.
  patch.toAdaptiveGeometry(10, {preferredRefinements: 3, relativeAreaTolerance: '1e-7'})
  // @ts-expect-error A preferred depth is a number of halvings.
  patch.toAdaptiveGeometry(10, {preferredRefinements: '3'})
  // @ts-expect-error The limit is a number of halvings.
  patch.toAdaptiveGeometry(true)
  // @ts-expect-error Materialized geometries are not source selections.
  a.union(patch.toGeometry())
  return a.difference(b).union(patch).toGeometry()
}
