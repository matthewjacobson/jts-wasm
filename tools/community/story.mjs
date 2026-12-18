import {read,json} from '../reference/package.mjs'
import {calculate,preset} from '../../examples/playground/model.js'
import assert from 'node:assert/strict'

const number=n=>n.toLocaleString('en-US')
function benchmarks(report){
  const main=report.runs.filter(row=>row.mode==='main')
  const max=Math.max(...main.map(row=>row.cleanup))
  return ['chromium','webkit','firefox'].map((browser,i)=>{
    const times=['jsts','wasm'].map((engine,j)=>{
      const {cleanup}=main.find(row=>row.browser===browser&&row.engine===engine)
      return `<div class="bar"><span>${j?'jts-wasm':'JSTS'}</span><div><b style="width:${100*cleanup/max}%"></b></div><strong>${cleanup.toFixed(1)} ms</strong></div>`
    })
    return `<h3>${['Chromium','WebKit','Firefox'][i]}</h3>${times.join('')}`
  }).join('')
}

function illustration(engine){
  const input = preset('sliver')
  const path=g=>'M'+g.coordinates[0].map(([x,y])=>[92+x*30,170-y*30]).join('L')+'Z'
  const frames=[0,-1,-2].map((n,i)=>{
    const {inputs,geometry,stats}=calculate(engine,{...input,n})
    const empty=!geometry.coordinates.length
    assert.equal(empty,n===-2)
    return `<g transform="translate(${i*202},0)">
      <path d="${path(inputs[0])}" fill="#e6f2f2" stroke="#52958f" stroke-width="1.6" stroke-dasharray="4 3"/>
      ${empty?'<text x="110" y="100" fill="#914306">EMPTY</text>':`<path d="${path(geometry)}" fill="#52b29d" stroke="#065d53" stroke-width="2"/>`}
      <text x="110" y="196">${n===0?'Original':n+' m'}</text>
      <text x="110" y="217">${stats[1].toFixed(2)} m²</text>
    </g>`
  })
  return `<svg viewBox="0 0 620 232" role="img" aria-label="A small quadrilateral shrinks at minus one metre and vanishes at minus two.">${frames.join('')}</svg>`
}

export function article(engine){
  // Preserve the study's actual test versions when main advances.
  const migration=json('results/migration/report.json')
  const tests=json('results/jts-tests/1.20.0.json')
  const matrix=json('results/jts-build/matrix.json')
  const release=matrix.releases.find(r=>r.version===tests.version)
  const {exposed,total}=release.coverage.callable
  const {turf}=migration
  const id='010010000A0802'
  const diff=turf.rows[0].jvmDifferences.find(x=>x.startsWith(id+' -2 m '))
  assert(diff && turf.differences.includes('-2m '+id+' only in stock'))
  const sliver=Number(diff.split(' ').at(-1))
  assert(sliver>0 && turf.rows[1].jvmDifferences.length===0)
  const values={
    sliver:sliver.toFixed(3),figure:illustration(engine), chart:benchmarks(migration),
    snippet:calculate(engine,preset('sliver')).code,
    calls:number(exposed),total:number(total),excluded:total-exposed,xml:number(tests.standard.wasmPassed),
    junit:number(tests.core.wasmPassed),skip:tests.core.total-tests.core.executed,
    tests:turf.rows[0].inputs*2,turf:turf.buffer,backend:turf.jsts,version:migration.package.packageVersion,
    boundary:turf.differences.filter(d=>d.includes('symmetric difference')).length
  }
  return read('tools/community/article.html').replace(/\{\{(\w+)\}\}/g,(_,name)=>{
    assert(Object.hasOwn(values,name),name)
    return String(values[name])
  })
}
