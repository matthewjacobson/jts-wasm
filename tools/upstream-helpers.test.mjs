import test from 'node:test'
import assert from 'node:assert/strict'
import {factoryPlan} from './upstream-access.mjs'
import {helperCatalog,reviewHelpers} from './upstream-helpers.mjs'

test('new library classes do not grant new package access',()=>{
  const type='other.Hidden'
  assert.deepEqual(factoryPlan({bases:new Map(),methods:[{params:[type]}],
    access:new Map([[type,{visibility:'package'}]])}),[])
})

test('a public constructor or a widened argument invalidates a package factory',()=>{
  const type='operation.distance.ConnectedElementPointFilter'
  const ctor={visibility:'package',signature:'java.util.List'}
  const input={bases:new Map([[type,[type]]]),methods:[],
    access:new Map([[type,{visibility:'public',constructors:[ctor]}]])}
  assert.equal(factoryPlan(input)[0].name,'connectedElementPointFilter')
  ctor.signature='java.util.Collection'
  assert.throws(()=>factoryPlan(input),/expected package/)
  ctor.visibility='public'
  assert.throws(()=>factoryPlan(input),/public constructor/)
})

test('an erased collection type cannot mask a new element type or exposed class',()=>{
  const type='simplify.ComponentJumpChecker'
  const ctor={visibility:'public',signature:'java.util.Collection<simplify.TaggedLineString>'}
  const found={visibility:'package',constructors:[ctor]}
  const input={methods:[{params:[type]}],bases:new Map(),access:new Map([[type,found]])}
  assert.deepEqual(factoryPlan(input)[0].params,{lines:'java.util.Collection'})
  ctor.signature='java.util.Collection<geom.Geometry>'
  assert.throws(()=>factoryPlan(input),/expected public/)
  found.visibility='public'
  assert.throws(()=>factoryPlan(input),/visibility/)
})

test('the STRtree root must still have the reviewed base type',()=>{
  const type='index.strtree.STRtree$STRtreeNode'
  const input={methods:[{params:[type]}],bases:new Map(),
    access:new Map([[type,{visibility:'package',bases:[type]}]])}
  assert.throws(()=>factoryPlan(input),/getRoot/)
})

test('helper inventory subtracts reflected methods and checks the installed runtime',()=>{
  const src='export interface Geometry { getArea(): number; area(): number }'
  const api=[{owner:'geom.Geometry',kind:'instance',path:'geom.Geometry.getArea',name:'getArea'}]
  const inventory=names=>helperCatalog(src,api,{Geometry:names})
  assert.deepEqual(inventory(['getArea','area']),{'Geometry.area':'area(): number'})
  assert.throws(()=>inventory(['getArea']),/disagree/)
  assert.throws(()=>inventory(['getArea','area','extra']),/disagree/)
})

test('new helpers are additive, removals or shared generator changes require review',()=>{
  const pin=(version,helpers)=>({report:{version},helpers,access:[],api:[]})
  const old=pin('1',{a:'a(): void'}),next=pin('2',{...old.helpers,b:'b(): void'})
  const snapshot=reviewHelpers([old,next])
  assert.deepEqual(snapshot.issues,[])
  assert.deepEqual(reviewHelpers([old],snapshot).issues,[])
  assert.equal(reviewHelpers([old,pin('2',{})]).issues[0].path,'a')
  assert.equal(reviewHelpers([pin('2',old.helpers)],snapshot).issues[0].path,'b')
  const bad={a:'a(): string'}
  assert.equal(reviewHelpers([pin('1',bad),pin('2',bad)],snapshot).issues[0].path,'a')
})
