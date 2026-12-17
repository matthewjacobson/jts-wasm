import assert from 'node:assert/strict'
import {writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {init} from '../../target/native/index.js'
import {families,modes,rounds,sample,prepare} from './topology-cases.mjs'
import {oracle,polygons} from './topology-checks.mjs'
import {workload} from './preserve-workload.mjs'

const engine=await init(undefined,modes.all)
const seeds=process.env.JTS_SEED?[Number(process.env.JTS_SEED)]:[527101,781901]
const trials=Number(process.env.JTS_TRIALS??100)
assert(Number.isSafeInteger(trials)&&trials>0)
assert(seeds.every(n=>Number.isInteger(n)&&n>=0&&n+trials<=2**32))
const report={seeds,trials,rounds,options:modes.all,node:process.version,
  version:JSON.parse(readFileSync('package.json')).version,
  wasm:createHash('sha256').update(readFileSync('target/native/target/wasm/jts.wasm')).digest('hex'),
  families:{}}

// Symmetric discrete Hausdorff distance of polygon boundaries. Compare
// vertices to *segments* so merely inserting a collinear point costs zero.
// Use differences rather than projecting back to a huge world coordinate.
function directed(from,to) {
  let max=0
  for(const r of from) for(let i=2;i<r.length;i+=2) {
    let best=Infinity
    for(const s of to) {
      for(let j=2;j<s.length;j+=2) {
        const x=r[i]-s[j-2],y=r[i+1]-s[j-1],u=s[j]-s[j-2],v=s[j+1]-s[j-1]
        const dot=x*u+y*v,sq=u*u+v*v,cross=x*v-y*u
        const d=dot<=0?x*x+y*y:dot>=sq?(x-u)**2+(y-v)**2:cross*cross/sq
        if(d<best) best=d
        if(best===0) break
      }
      if(best===0) break
    }
    max=Math.max(max,best)
  }
  return Math.sqrt(max)
}
function boundaryGap(left,right) {
  const a=polygons(left).flat(),b=polygons(right).flat()
  assert(a.length&&b.length)
  return Math.max(directed(a,b),directed(b,a))
}
function counters() {
  return {outputs:0,invalid:0,coverageMiss:0,areaMismatch:0,lostSliver:0,firstPassDifferences:0,
    structure:Array(rounds).fill(0),everChanged:0,changedAfterFirst:0,changedFromInput:0,
    measuredMovement:0,maxDistanceFromFirst:0,maxDistanceFromInput:0,maxRelativeAreaDrift:0,examples:[]}
}
function run(f,planned,counters,check,reference,source) {
  let first
  const changes=[]
  workload(engine,f,planned)((op,g,i)=>{
    counters.outputs++
    const {parts,holes,coverage,areaExact,relativeDrift}=check(g,op)
    if(!g.isValid()) counters.invalid++
    if(!coverage) counters.coverageMiss++
    if(!areaExact) counters.areaMismatch++
    if(!i) {
      if(!planned) reference[op]=g
      else if(!g.equalsNorm(reference[op])) counters.firstPassDifferences++
    }
    if(f.family==='nearStars' && ['cut','difference','xor'].includes(op) && g.isEmpty()) counters.lostSliver++
    if(op!=='restore') return
    if(parts!==1 || holes!==f.a.length-1) {
      counters.structure[i-1]++
      changes.push({round:i,parts,holes})
    }
    if(i===1) first=g
    if(i!==rounds) return
    if(!first.equalsNorm(g)) {
      counters.changedAfterFirst++
      const distance=boundaryGap(first,g)
      if(distance>0) counters.measuredMovement++
      if(distance>counters.maxDistanceFromFirst) {
        counters.maxDistanceFromFirst=distance
        counters.worstSeed=f.seed
      }
    }
    if(!source.equalsNorm(g)) {
      counters.changedFromInput++
      counters.maxDistanceFromInput=Math.max(counters.maxDistanceFromInput,boundaryGap(source,g))
    }
    counters.maxRelativeAreaDrift=Math.max(counters.maxRelativeAreaDrift,Math.abs(relativeDrift))
  })
  if(changes.length) {
    counters.everChanged++
    counters.examples.push({seed:f.seed,changes})
  }
}

for(const family of process.env.JTS_FAMILY?.split(',')??Object.keys(families)) {
  const counts=report.families[family]={robust:counters(),sources:counters()}
  for(const seed of seeds) for(let i=0;i<trials;i++) {
    const f=sample(family,seed+i),check=oracle(f),reference={},source=prepare(engine,f).a
    run(f,false,counts.robust,check,reference,source)
    run(f,true,counts.sources,check,reference,source)
  }
  console.log(family,...Object.values(counts).map(c=>[c.structure,c.changedAfterFirst,c.maxDistanceFromFirst,c.firstPassDifferences]))
}
writeFileSync('target/preserve.json',JSON.stringify(report,null,2)+'\n')
for(const [family,{sources}] of Object.entries(report.families)) {
  assert.equal(sources.outputs,trials*seeds.length*(4+2*rounds))
  for(const key of ['firstPassDifferences','invalid','coverageMiss','areaMismatch','lostSliver','everChanged','changedAfterFirst',
    'changedFromInput','maxRelativeAreaDrift']) assert.equal(sources[key],0,family+' '+key)
}
