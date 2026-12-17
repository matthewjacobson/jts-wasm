import assert from 'node:assert/strict'

const stable=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
export function latestStable(xml,current){
  const versions=[...xml.matchAll(/<version>([^<]+)<\/version>/g)].map(m=>m[1].trim()).filter(v=>stable.test(v))
  assert(versions.includes(current),'Missing or stale Maven Central metadata')
  return versions.sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).at(-1)
}
export function validatePin(pin,current){
  assert.deepEqual(Object.keys(pin).sort(),['jar','sources','tests','version'])
  assert.match(pin.version,stable)
  assert(pin.version.localeCompare(current,'en',{numeric:true})>0,'Expected a newer stable release')
  for(const key of ['jar','sources','tests'])assert.match(pin[key],/^[a-f0-9]{64}$/)
}
