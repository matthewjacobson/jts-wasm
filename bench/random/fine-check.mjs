// Validate snapped coordinates, continuous boundaries and area independently
// of the production support candidates. The two historical failures were
// valid geometries with correct component and contact counts.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture} from './expression-cases.mjs'
import {modes,wkt} from './topology-cases.mjs'
import {reference} from './restore-oracle.mjs'
import {boundary} from './boundary-oracle.mjs'
import {compareBoundary} from './boundary-compare.mjs'
import {instrument,originalRings,certifyRings} from './grid-certificate.mjs'
import {polygons} from './topology-checks.mjs'

const seeds=[48309228,48331226]
const report={}
const profiles=process.argv.includes('--profiles')?['native','core','analysis']:['native']
// Use the three separating axes of a segment expanded by a square.
// For diagnostics only. compareBoundary checks whole segments with
// rational clipping, including gaps between adjacent vertices.
function distance(x,y,[a,b]){
  const dx=b.x-a.x,dy=b.y-a.y
  return Math.max(Math.min(a.x,b.x)-x,x-Math.max(a.x,b.x),
    Math.min(a.y,b.y)-y,y-Math.max(a.y,b.y),
    Math.abs(dx*(y-a.y)-dy*(x-a.x))/(Math.abs(dx)+Math.abs(dy)))
}
function evaluate(e,seed,origin=512,scale=1000,reverse=false,mod){
  const {shapes,apply,selected,lattice}=fixture('parity','fine',seed)
  const ref=boundary(shapes,[0],selected),expected=reference(shapes,selected)
  const world=n=>scale<0?n*(-scale):n/scale
  const text=shapes.map(p=>wkt(p.map(r=>(reverse?r.toReversed():r)
    .map(xy=>xy.map(v=>world(origin+v*lattice))))))
  const inputs=text.map(t=>e.read(t)),before=inputs.map(g=>g.toWKB())
  const expr=apply(e.overlaySources(inputs,scale)),g=expr.toGeometry()
  assert(g.isValid())
  assert.deepEqual(expr.toGeometry().toWKB(),g.toWKB())
  assert.deepEqual(inputs.map(v=>v.toWKB()),before)
  const ps=polygons(g)
  assert.deepEqual(ps.map(p=>p.length-1).sort((a,b)=>a-b),expected.holes)
  const local=ps.map(p=>p.map(r=>r.map(x=>{
    const n=Math.round(x*1000)
    assert.equal(world(n),x)
    return (n-origin)/lattice
  })))
  const {missing,extra,lost,gained}=compareBoundary(ref,local,0,lattice)
  assert.equal(missing.count+lost.length+gained.length,0)
  if(mod){
    const rings=local.map(([r])=>Array.from({length:r.length/2-1},(_,k)=>
      [Math.round(r[k*2]*lattice),Math.round(r[k*2+1]*lattice)]))
    certifyRings(originalRings(mod.trace,ref,origin,lattice),rings,mod.trace.result)
  }
  const outside=[]
  for(const rings of local)for(const r of rings)for(let k=0;k<r.length-2;k+=2){
    const cells=Math.min(...ref.edges.map(edge=>distance(r[k],r[k+1],edge)))*lattice
    if(cells>1+1e-9)outside.push({grid:[Math.round(r[k]*lattice)+origin,Math.round(r[k+1]*lattice)+origin],cells})
  }
  return {extra:extra.count,outside,areaError:Math.abs(g.getArea()*1e4-expected.area),vertices:g.getNumPoints()}
}

// Reconstruct the earlier implementation and turn off only the area
// correction in private copies. Keep the timed entries untouched.
for(const [name,dir] of [['previous','projection-fine/target/native'],['current','native']]){
  const src=readFileSync('target/'+dir+'/index.js','utf8').replaceAll('./target/wasm/','./'+dir+'/target/wasm/')
  for(const variant of name==='current'?['off','seven','on']:['off','on']){
    let code=src
    if(variant==='off')code=src.replace('function balanceArea() {','$& return;')
    if(variant==='seven')code=src.replace('const step=merged && edges.some(([v])=>v.from)?1/32:1/8','const step=1/8')
    if(variant!=='on')assert.notEqual(code,src)
    code=code.replace(/function solve\(depth,[^)]*\) \{/,'$& visits++;')
    assert(code.includes('visits++'))
    code+='\nexport let visits=0\n'
    const label=name+'-'+variant
    writeFileSync('target/fine-'+label+'.mjs',code)
    const mod=await import('../../target/fine-'+label+'.mjs')
    const e=await mod.init(undefined,modes.all)
    const rows=report[label]={}
    for(const seed of seeds){
      const start=mod.visits
      const r=rows[seed]=evaluate(e,seed)
      r.visits=mod.visits-start
      const invalid=name==='previous'&&(variant==='on'||seed===48309228)
      assert.equal(r.extra,invalid?2:0,label+' '+seed)
      assert.equal(r.outside.length,invalid?1:0)
    }
  }
}
for(const seed of seeds){
  const error=report['current-on'][seed].areaError
  for(const k of ['previous-on','current-off','current-seven'])assert(error<report[k][seed].areaError)
}
writeFileSync('target/fine-ablation.json',JSON.stringify(report,null,2)+'\n')
for(const profile of profiles){
  const mod=await instrument(profile,'fine')
  for(const options of [modes.stock,modes.all]){
    const e=await mod.init(undefined,options)
    // Moving the pinch detection itself to the pre-merge segment
    // previously lost a component on these two coarser grids.
    for(const frame of ['tenths','offset']){
      const {text,apply,scale,shapes,selected,origin}=fixture('parity',frame,48331980)
      const g=apply(e.overlaySources(text.map(t=>e.read(t)),scale)).toGeometry()
      const ps=polygons(g)
      assert(g.isValid())
      assert.deepEqual(ps.map(p=>p.length-1),reference(shapes,selected).holes)
      const local=ps.map(p=>p.map(r=>r.map(x=>Math.round(x*scale)-origin)))
      const c=compareBoundary(boundary(shapes,[0],selected),local,0,1)
      assert.equal(c.missing.count+c.extra.count+c.lost.length+c.gained.length,0)
    }
    // The sole changed output in the fresh 50,000-case pruning holdout.
    const cases=process.argv.includes('--prune')?[...seeds,54365440]:seeds
    for(const seed of cases)for(const origin of [512,-100000,1e11])
      for(const scale of [1000,-0.001])for(const reverse of [false,true]){
        const r=evaluate(e,seed,origin,scale,reverse,mod)
        assert.equal(r.extra,0,[seed,origin,scale,reverse].join('/'))
        assert.equal(r.outside.length,0)
      }
    console.log(profile,options===modes.all?'robust':'default',12*cases.length,'verified projections and 2 coarse controls')
  }
}
