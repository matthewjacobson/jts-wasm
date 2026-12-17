import { init } from 'jts-wasm'
import { createGeoJSON, type FeatureCollection } from 'jts-wasm/geojson'
const codec=createGeoJSON(await init())
const feature=codec.read({type:'Feature',id:0,properties:{name:'A'},geometry:{type:'Point',coordinates:[1,2]}})
const size:number=feature.geometry.getArea()
const label:string=codec.write(feature).properties.name
declare const data: FeatureCollection<{code:number}>
const row=codec.read(data).features[0]
row.properties.code.toFixed()
row.geometry?.getLength()
// @ts-expect-error Null geometry is possible.
row.geometry.getLength()
// @ts-expect-error A geometry from the engine is needed for output.
codec.write({type:'Point',coordinates:[1,2]})

import { isOverloadError } from 'jts-wasm'
declare const failure: unknown
if (isOverloadError(failure)) failure.alternatives.map(name=>name.toUpperCase())
