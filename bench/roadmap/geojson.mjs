import assert from 'node:assert/strict'
import { init,isOverloadError } from 'jts-wasm'
import { createGeoJSON, GeoJSONError } from 'jts-wasm/geojson'
const engine=await init(), codec=createGeoJSON(engine)
const f={type:'Feature',properties:{name:'A'},id:0,geometry:{type:'Point',coordinates:[1,2,3]}}
const data={type:'FeatureCollection',features:[f,{type:'Feature',properties:null,id:'',geometry:null}]}
const result=codec.read(data)
assert.deepEqual(codec.write(result,'XYZ'),data)
assert.equal(result.features[0].properties,f.properties)
assert.equal(result.features[0].geometry.getX(),1)
assert.deepEqual(codec.write(codec.read(f.geometry)),{type:'Point',coordinates:[1,2]})
assert(!('bbox' in codec.write(codec.read({...f,bbox:[1,2,1,2]}))))
assert.deepEqual(codec.write(codec.read({type:'FeatureCollection',features:[]})),{type:'FeatureCollection',features:[]})
const invalid=(code,path)=>e=>e instanceof GeoJSONError && e.code===code && e.path===path && e.cause!==undefined
assert.throws(()=>codec.read({...data,features:[f,{...f,geometry:{type:'Point',coordinates:[1,Infinity]}}]}),
  invalid('READ_GEOMETRY','$.features[1].geometry'))
assert.throws(()=>codec.read({...f,id:true}),invalid('INVALID_FEATURE','$.id'))
assert.throws(()=>codec.read({...f,properties:[]}),invalid('INVALID_FEATURE','$.properties'))
const other=await init()
assert.throws(()=>codec.write(other.read('POINT EMPTY')),invalid('WRITE_GEOMETRY','$'))
console.log('GeoJSON round trips, metadata, error paths and engine ownership passed')
const factory=new engine.jts.geom.GeometryFactory()
assert.throws(()=>factory.createMultiPoint([]),err=>isOverloadError(err) &&
  err.code==='AMBIGUOUS_OVERLOAD' && err.method.endsWith('.createMultiPoint') &&
  err.alternatives.some(path=>path.includes('PointArray')))
assert.throws(()=>factory.createPoint(42),err=>err.code==='NO_MATCHING_OVERLOAD')
