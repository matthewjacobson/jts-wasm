import test from 'node:test'
import assert from 'node:assert/strict'
import {review} from './upstream-review.mjs'

const a={id:'static A.run()',path:'A.run',result:'int'}
const b={id:'static B.run()',reason:'Java AWT',result:'int'}
const policy={exclusions:{'Java AWT':[b.id]},adapters:{},transitions:{}}
const release=(version,api)=>({report:{version},api})
function check(next,rules=policy){
  return review([release('old',[a,b]),release('new',next)],rules,{matrix:true})
}

test('supported additions need no policy changes',()=>{
  assert(check([a,b,{id:'type New',path:'New'}]).passed)
})
test('swapping an exclusion at constant coverage fails',()=>{
  const decision=check([{id:a.id,reason:b.reason,result:a.result},{id:b.id,path:'B.run',result:b.result}])
  assert(!decision.passed)
  assert.deepEqual(decision.issues.map(i=>i.problem),['unreviewed exclusion','lost support'])
})
test('a new skipped overload on a reviewed class fails even on a single build',()=>{
  const extra={...b,id:'static B.run(int)'}
  const decision=review([release('one',[a,b,extra])],policy)
  assert.equal(decision.issues[0].id,extra.id)
})
test('review keys include the exclusion reason and adapter identity',()=>{
  assert(!check([a,{...b,reason:'no producer'}]).passed)
  assert(!check([{...a,adapter:'replacement'},b]).passed)
})
test('obsolete exceptions are surfaced by a full matrix',()=>{
  const decision=review([release('one',[a])],policy,{matrix:true})
  assert.equal(decision.issues[0].problem,'stale review entry')
})
test('only exact reviewed removals and alias changes pass',()=>{
  const next=[{...a,path:'A.run0'}]
  assert.deepEqual(check(next).issues.map(i=>i.problem),['removed declaration','changed alias'])
  const rules={...policy,transitions:{'old -> new':{removed:[b.id],aliases:[[a.id,a.path,'A.run0']]}}}
  assert(check(next,rules).passed)
  assert(!check([{...a,path:'A.different'}],rules).passed)
})
test('a stable name cannot hide a changed return type or callback signature',()=>{
  assert(!check([{...a,result:'double'},b]).passed)
  const callback={id:'callback C',path:'C.implement',methods:[['visit',[],'void']]}
  const next={...callback,methods:[['visit',['int'],'void']]}
  const decision=review([release('old',[callback,b]),release('new',[next,b])],policy,{matrix:true})
  assert.equal(decision.issues[0].problem,'changed declaration')
})

test('snapshot pairs check transitions without aging out unrelated legacy policies',()=>{
  const result=review([release('old',[a]),release('new',[{...a,path:'A.run0'}])],policy,{comparePins:true})
  assert.deepEqual(result.issues.map(i=>i.problem),['changed alias'])
  assert.equal(result.transitions.length,1)
})

test('snapshot qualifiers do not authorize an unpinned release',async()=>{
  const {runtimeVersion,release}=await import('./upstream-release.mjs')
  assert.equal(runtimeVersion('1.21.0-SNAPSHOT'),'1.21.0 SNAPSHOT')
  assert.equal(runtimeVersion('1.20.0'),'1.20.0')
  assert.throws(()=>release('0.0.0-SNAPSHOT'),/Unknown JTS release/)
})

test('extra direct aliases are additive, but cannot disappear or move silently',()=>{
  const direct={...a,explicitPath:'A.run0'}
  assert(check([direct,b]).passed)
  const result=review([release('old',[direct]),release('new',[a])],policy,{comparePins:true})
  assert.deepEqual(result.issues.map(i=>i.problem),['changed explicit alias'])
})

test('only a new receiver method can reuse an identical reviewed package factory',()=>{
  const item={kind:'instance',owner:'Curve',id:'instance Curve.controls()',path:'Curve.controls',adapter:'package factory'}
  const id='instance Curve.result()'
  const rules={...policy,adapters:{'package factory':[id]}}
  const contract={name:'curve',type:'Curve',hidden:false,dependency:'package Curve(double)',users:[id]}
  const signatures={'values.curve':'curve(alpha: number): Curve'}
  const approved={signatures,releases:[{version:'1.0.0',contracts:[contract]}]}
  function run(changes={},actual=signatures,baseline=approved,method=item){
    const helpers={signatures:actual,releases:[{version:'1.1.0',contracts:[{...contract,users:[id,item.id],...changes}]}]}
    return review([release('1.1.0',[method])],rules,{helpers,approved:baseline})
  }
  assert.equal(run().verifiedAdapters[0].factory,'values.curve')
  assert(run().passed)
  for(const change of [{hidden:true},{dependency:'package Curve(int)'},{type:'Circle'},{users:[id]}])
    assert(!run(change).passed)
  assert(!run({},{'values.curve':'curve(): Curve'}).passed)
  assert(!run({},signatures,{signatures,releases:[]}).passed)
  assert(!run({},signatures,approved,{...item,kind:'static'}).passed)
  assert(!run({},signatures,approved,{...item,adapter:'package access'}).passed)
})
