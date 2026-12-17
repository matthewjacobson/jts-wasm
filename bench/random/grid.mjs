import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {delimiter,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {jar,version} from '../../tools/bindings.mjs'
import {families,sample} from './grid-cases.mjs'

const root='target/grid', pkg=resolve(process.env.JTS_PACKAGE ?? '.')
const seed=Number(process.env.JTS_SEED ?? 348001), trials=Number(process.env.JTS_TRIALS ?? 100)
assert(Number.isSafeInteger(trials) && trials>0 && Number.isInteger(seed) && seed>=0 && seed+trials<=2**32)
const {init}=await import(pathToFileURL(pkg+(process.env.JTS_PACKAGE?'/index.js':'/target/native/index.js')))
const modes={stock:{},grid:{robustGrid:true},combined:{robustGrid:true,robustIntersection:true,robustOrientation:true}}
const engines={}
for(const [k,options] of Object.entries(modes)) engines[k]=await init(undefined,options)
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
assert.equal(hash(jar),'6a783d8f9dba3d3cf7265435f134402f63c05838aa6cbcc4297ad3a5b2842baf')
mkdirSync(root,{recursive:true})
execFileSync('javac',['-cp',jar,'-d',root,'bench/random/IntersectionOracle.java','bench/random/GridOracle.java'])
const stats={seed,trials,version:JSON.parse(readFileSync(pkg+'/package.json')).version,
  node:process.version,jts:version,wasmSHA256:hash(pkg+'/target/native/target/wasm/jts.wasm'),
  java:execFileSync('java',['--version'],{encoding:'utf8'}).split('\n')[0],modes,families:{},failures:0}
const examples={}
const same=(a,b)=>a===b || (Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>same(v,b[i])))
for(const family of process.env.JTS_FAMILY?.split(',')??families) {
  const values=Array.from({length:trials},(_,i)=>sample(family,seed+i))
  assert(values.every(v=>v.every(Number.isFinite)))
  const output=execFileSync('java',['-cp',root+delimiter+jar,'GridOracle'],{
    input:values.map(v=>v.join(',')).join('\n')+'\n',encoding:'utf8',maxBuffer:32*1024*1024
  }).trimEnd().split(/\r?\n/)
  assert.equal(output.length,trials)
  const counts=stats.families[family]={}
  for(const [mode,{jts}] of Object.entries(engines)) {
    const summary=counts[mode]={}
    const {Coordinate,PrecisionModel,GeometryFactory}=jts.geom, f=new GeometryFactory()
    const {SegmentStringUtil:strings,snapround:{SnapRoundingNoder,HotPixel}}=jts.noding
    for(const [i,row] of output.entries()) {
      const [jvm,left,right,mid,third,hit,jvmHit]=row.split(',').map(Number)
      const [s,x,y,ax,ay,bx,by]=values[i],pm=new PrecisionModel(s)
      const key=family+'/'+(seed+i)
      function test(name,expected,run) {
        let actual
        try { actual=run() } catch(e) {
          if (!(e instanceof Error)||e instanceof WebAssembly.RuntimeError) throw e
          actual=e.message.slice(0,150)
        }
        const ok=same(expected,actual)
        const counts=summary[name]??={exact:0,failed:0}
        counts[ok?'exact':'failed']++
        if (!ok) {
          if (mode!=='stock') stats.failures++
          examples[[family,mode,name].join('/')]??={seed:seed+i,input:values[i],expected,actual}
        }
        return actual
      }
      if (['largeGrid','halfGrid','threshold','extremes'].includes(family)) {
        const actual=test('round',left,()=>pm.makePrecise(x))
        if(mode==='stock') assert.equal(actual,jvm,key+' JVM scalar')
        if(Number.isFinite(actual)) test('repeat',actual,()=>pm.makePrecise(actual))
        continue
      }
      if(family.startsWith('pixel')) {
        const c=new Coordinate(left,0),a=new Coordinate(ax,ay),b=new Coordinate(bx,by)
        const hp=new HotPixel(c,s)
        test('center',true,()=>hp.intersects(c))
        const actual=test('segment',!!hit,()=>hp.intersects(a,b))
        if(mode==='stock') assert.equal(actual,!!jvmHit,key+' JVM pixel')
        test('reverse',!!hit,()=>hp.intersects(b,a))
        continue
      }
      const overlay=(a,b)=>jts.operation.overlayng.OverlayNG.overlay(a,b,1,pm)
      const unit=s<0?-s:1/s, h=32*unit
      if(family==='nearMiss') {
        // No geometric intersection. The vertical endpoint's half-open
        // pixel touches the horizontal edge only below the half-cell tie.
        const a=f.createLineStringFlat(new Float64Array([x-8192,0,x+8192,0]))
        const b=f.createLineStringFlat(new Float64Array([x,y,x,16]))
        const touches=y<0.5
        test('overlay',touches?[x,0]:[],()=>[...overlay(a,b).toFloat64Array()])
        test('noder',true,()=>{
          const n=new SnapRoundingNoder(pm)
          n.computeNodes(strings.extractNodedSegmentStrings(f.createMultiLineString([a,b])))
          const g=strings.toGeometry(n.getNodedSubstrings(),f)
          const pts=g.getCoordinates()
          const nodes=pts.filter(p=>p.getX()===x&&p.getY()===0).length
          return g.getNumGeometries()===(touches?3:2)&&nodes===(touches?3:0)?true:[...g.toFloat64Array()]
        })
        continue
      }
      if(family==='rectangles') {
        const rect=(l,r,t)=>f.createPolygonFlat(new Float64Array([l,-t,r,-t,r,t,l,t,l,-t]))
        const a=rect(x-(y-x),y,h*2), b=rect(x,y+(y-x),h)
        const expected=rect(left,right,h)
        test('polygon',true,()=>{
          const g=overlay(a,b)
          return g.isValid()&&g.equalsNorm(expected)?true:[...g.toFloat64Array()]
        })
        continue
      }
      const crossing=family==='thirds'?third:mid, top=family==='thirds'?2*h:h
      const vertices=[[x,0],[y,0],[x,-h],[y,top]].map(([u,v])=>new Coordinate(u,v))
      const a=f.createLineString(vertices.slice(0,2)), b=f.createLineString(vertices.slice(2))
      test('intersector',[crossing,0],()=>{
        const li=new jts.algorithm.RobustLineIntersector()
        li.setPrecisionModel(pm)
        li.computeIntersection(...vertices)
        if(!li.isProper()) return null
        const p=li.getIntersection(0)
        return [p.getX(),p.getY()]
      })
      test('overlay',[crossing,0],()=>{
        const g=overlay(a,b)
        return g.getGeometryType()==='Point'?[...g.toFloat64Array()]:g.getGeometryType()
      })
      test('noder',true,()=>{
        const n=new SnapRoundingNoder(pm)
        n.computeNodes(strings.extractNodedSegmentStrings(f.createMultiLineString([a,b])))
        const g=strings.toGeometry(n.getNodedSubstrings(),f)
        const ends=[[left,0],[right,0],[left,-h],[right,top]]
        for(let j=0;j<g.getNumGeometries();j++) {
          const [x0,y0,x1,y1]=g.getGeometryN(j).toFloat64Array()
          const k=ends.findIndex(([u,v])=>(u===x0&&v===y0&&x1===crossing&&y1===0)||
            (u===x1&&v===y1&&x0===crossing&&y0===0))
          if(k>=0) ends.splice(k,1)
        }
        return !ends.length&&g.getNumPoints()===8&&g.getNumGeometries()===4?true:[...g.toFloat64Array()]
      })
    }
  }
  console.log(family,JSON.stringify(counts.grid),stats.failures)
}
for(const [file,value] of Object.entries({summary:stats,examples}))
  writeFileSync(root+'/'+file+'.json',JSON.stringify(value,(_,v)=>typeof v==='number'&&!Number.isFinite(v)?String(v):v,2)+'\n')
assert.equal(stats.failures,0,'See target/grid/examples.json')
