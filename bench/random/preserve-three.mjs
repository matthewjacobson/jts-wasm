import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {init} from '../../target/native/index.js'
import {generator} from './cases.mjs'
import {sample,wkt,modes} from './topology-cases.mjs'
import {inside,polygons} from './topology-checks.mjs'
import {corridor,corridorRun,verifyCorridor} from './preserve-corridors.mjs'

const engine=await init(undefined,modes.all)
const report={seed:953101,trials:100,rounds:8,families:{},corridors:{}}

// The restored set depends on all three inputs. A point survives if it
// belongs to A and either lies outside B or also belongs to C.
function probes(f,c) {
  const rand=generator(f.seed^151),points=[]
  const threshold=2*Math.max(f.step,f.scale?1/f.scale:0)
  const rings=[f.a,f.b,c].map(rs=>rs.map(r=>[...r,r[0]].flat()))
  for(let i=0;i<1024 && points.length<96;i++) {
    const x=f.origin+16+rand(1280)/4,y=f.origin+16+rand(1088)/4
    const hits=rings.map(r=>inside(r,x,y,threshold))
    if(hits.includes(null)) continue
    const [a,b,c]=hits
    points.push([x,y,a&((1-b)|c)])
  }
  assert.equal(points.length,96)
  return g=>{
    const actual=polygons(g).flat()
    return points.every(([x,y,expected])=>inside(actual,x,y)===expected)
  }
}

function repeat(inputs,scale,planned,check,stats) {
  const [a,b,c]=planned?engine.overlaySources(inputs,scale):inputs
  const op=(x,y,k)=>planned?x[k](y):engine.robustOverlay(x,y,k,scale)
  let state=a,first,firstParts,firstHoles
  const patch=op(op(a,b,'intersection'),c,'intersection')
  for(let j=0;j<report.rounds;j++) {
    state=op(op(state,b,'difference'),patch,'union')
    const g=planned?state.toGeometry():state
    if(!g.isValid()) stats.invalid++
    if(!check(g)) stats.missed++
    const p=polygons(g),holes=p.reduce((sum,r)=>sum+r.length-1,0)
    if(!first) {
      first=g
      firstParts=p.length
      firstHoles=holes
    }
    if(j===report.rounds-1) {
      if(!first.equalsNorm(g)) stats.changed++
      if(firstParts!==p.length || firstHoles!==holes) stats.topologyChanged++
      stats.maxAreaChange=Math.max(stats.maxAreaChange,Math.abs(first.getArea()-g.getArea()))
    }
  }
  return first
}

const counts=()=>({invalid:0,missed:0,changed:0,topologyChanged:0,maxAreaChange:0})
// Each family starts with the same local integer polygons. Use the
// unshifted runs as a finer-resolution comparison, not as a proof.
const signature=g=>polygons(g).map(p=>p.length).sort((a,b)=>a-b).join(',')
const local=[]
for(const family of ['stars','fixedStars','translatedStars']) {
  const row=report.families[family]={robust:counts(),sources:counts(),firstRoundDifferences:0,firstTopologyDifferences:0,maxFirstAreaDifference:0,
    firstComparedWithLocal:{robust:0,sources:0},differences:[]}
  for(let i=0;i<report.trials;i++) {
    const f=sample(family,report.seed+i),c=sample(family,report.seed+i+9173).b
    const inputs=[f.a,f.b,c].map(r=>engine.read(wkt(r)))
    const check=probes(f,c)
    const first=repeat(inputs,f.scale,false,check,row.robust)
    const second=repeat(inputs,f.scale,true,check,row.sources)
    if(!first.equalsNorm(second)) row.firstRoundDifferences++
    const robust=signature(first),sources=signature(second)
    if(family==='stars') {
      assert.equal(robust,sources)
      local.push(robust)
    }
    if(robust!==local[i]) row.firstComparedWithLocal.robust++
    if(sources!==local[i]) row.firstComparedWithLocal.sources++
    if(robust!==sources) {
      row.firstTopologyDifferences++
      row.differences.push({seed:f.seed,robust,sources,local:local[i]})
    }
    row.maxFirstAreaDifference=Math.max(row.maxFirstAreaDifference,Math.abs(first.getArea()-second.getArea()))
  }
  console.log(family,row)
}
for(const mode of ['ulp','fixed','translated']) {
  const row=report.corridors[mode]={bridge:0,gap:0,cycles:16}
  for(const gap of [false,true]) for(let i=0;i<20;i++) {
    const f=corridor(engine,161501+i,mode,gap)
    for(const planned of [false,true]) corridorRun(engine,f,planned,row.cycles,verifyCorridor)
    row[gap?'gap':'bridge']++
  }
}
writeFileSync('target/preserve-three.json',JSON.stringify(report,null,2)+'\n')
for(const row of Object.values(report.families)) assert.deepEqual(row.sources,counts())
