import test from 'node:test'
import assert from 'node:assert/strict'
import {history,planAliases} from './upstream-aliases.mjs'
import {dispatcher} from './dispatch.mjs'

const method=(params,name='run',kind='static')=>({kind,owner:'A',name,params})
const row=(m,suffix='')=>({...m,id:m.kind+' A.'+m.name+'('+m.params.join(',')+')',path:'A.'+m.name+suffix})
const saved=(...api)=>history([{api,version:'1.0.0'}])
function plan(methods,lock){
  return planAliases(Object.groupBy(methods,m=>'A.'+m.name),lock,'1.1.0-SNAPSHOT')
}

test('a new same-arity overload cannot take the old direct alias in either order',()=>{
  const a=method(['geom.Geometry']),b=method(['geom.Coordinate'])
  for(const order of [[a,b],[b,a]]){
    const names=plan(order,saved(row(a,'1')))
    assert.equal(names.get(a).key,'run1')
    assert.equal(names.get(b).key,'run1_Coordinate')
  }
})

test('a shrinking group keeps both the explicit and natural names',()=>{
  const a=method(['double'])
  const name=plan([a],saved(row(a,'1'))).get(a)
  assert.equal(name.key,'run1')
  const tree={A:{run1:{sym:'j0'}}}
  dispatcher({groups:{'A.run':[{...a,path:'A.run1'}]}}).aliases(tree)
  assert.equal(tree.A.run,tree.A.run1)
})

test('a former singleton keeps its dispatcher and an additional direct entry',()=>{
  const a=method(['int'],'newInstance','new'),b=method([],'newInstance','new')
  const names=plan([a,b],saved(row(a)))
  assert.deepEqual(names.get(a),{key:'newInstance1',natural:true})
  assert.equal(names.get(b).key,'newInstance0')
  const lock=history([{version:'1.0.0',api:[row(a)]},
    {version:'1.1.0',api:[{...row(a),explicitPath:'A.newInstance1'},row(b,'0')]}])
  const groups={'A.newInstance':[a]}
  assert.equal(planAliases(groups,lock,'1.0.0').get(a).key,'newInstance')
  assert.equal(planAliases(groups,lock,'1.2.0').get(a).key,'newInstance1')
})

test('retired aliases are reserved and method collisions fail explicitly',()=>{
  const lock=saved(row(method(['int']),'1'))
  const replacement=method(['double'])
  assert.equal(plan([replacement,method([])],lock).get(replacement).key,'run1_double')
  assert.throws(()=>plan([method([],'run1')],lock),/reserved alias/)
})

test('matching simple names from different packages have deterministic disambiguators',()=>{
  const a=method(['x.A[]']),b=method(['y.A[]'])
  const first=plan([a,b],saved()),second=plan([b,a],saved())
  assert.notEqual(first.get(a).key,first.get(b).key)
  assert.deepEqual(first,second)
})
