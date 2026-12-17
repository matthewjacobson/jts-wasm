import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {delimiter,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {jar,version} from '../../tools/bindings.mjs'
import {generator} from './cases.mjs'

const root='target/area', pkg=resolve(process.env.JTS_PACKAGE ?? '.')
const seed=Number(process.env.JTS_SEED ?? 351401), trials=Number(process.env.JTS_TRIALS ?? 200)
assert(Number.isSafeInteger(trials) && trials>0 && Number.isInteger(seed) && seed>=0 && seed+trials<=2**32)
const {init}=await import(pathToFileURL(pkg+(process.env.JTS_PACKAGE?'/index.js':'/target/native/index.js')))
const stock=await init(), robust=await init(undefined,{robustArea:true})
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
assert.equal(hash(jar),'6a783d8f9dba3d3cf7265435f134402f63c05838aa6cbcc4297ad3a5b2842baf')
mkdirSync(root,{recursive:true})
execFileSync('javac',['-cp',jar,'-d',root,'bench/random/AreaOracle.java'])
const families=['ordinary','skinny','wide','overflow','tiny','holes','collections','mixed','range']
function sample(family,id) {
  const rand=generator(id)
  const mantissa=()=>1+rand(2**26)*2**-26+rand(2**26)*2**-52
  const ring=pts=>{
    if (rand(2)) pts.reverse()
    const i=rand(pts.length)
    return '('+pts.slice(i).concat(pts.slice(0,i+1)).map(([x,y])=>{
      assert(Number.isFinite(x)&&Number.isFinite(y))
      return x+' '+y
    }).join(',')+')'
  }
  const box=(x,y,u,v)=>ring([[x,y],[u,y],[u,v],[x,v]])
  const polygon=(...rings)=>'POLYGON ('+rings.join(',')+')'
  switch (family) {
    case 'ordinary': {
      const n=3+rand(28)
      return polygon(ring(Array.from({length:n},(_,i)=>{
        const angle=2*Math.PI*i/n, r=mantissa()*100
        return [r*Math.cos(angle),r*Math.sin(angle)]
      })))
    }
    case 'skinny': {
      // Determinant of (a,a+d) and (a+d,a+2d) is exactly -d^2.
      const e=rand(951)-450, a=mantissa()*2**e, d=(rand(8)+1)*2**(e-52)
      return polygon(ring([[0,0],[a,a+d],[a+d,a+2*d]]))
    }
    case 'wide': {
      const w=mantissa()*2**1023, h=mantissa()*2**(-1022+rand(800))
      return polygon(box(-w,0,w,h))
    }
    case 'overflow': {
      const w=mantissa()*2**511
      return polygon(box(0,0,w,(1+rand(1024)/1024)*2**1023/w))
    }
    case 'tiny': {
      const h=(1+2*rand(256))*Number.MIN_VALUE
      return polygon(ring([[0,0],[1,0],[0,h]]))
    }
    case 'holes': {
      const e=rand(2)?512+rand(21):rand(701)-300
      const s=mantissa()*2**e, inset=(1+rand(8))*2**(e-52)
      return polygon(box(0,0,s,s),box(inset,inset,s-inset,s-inset))
    }
    case 'collections': {
      const a=mantissa()*2**(rand(801)-400), d=2**(Math.floor(Math.log2(a))-54)
      const pieces=[0,1,2].map(i=>polygon(box(0,2*i,d,2*i+1)))
      return 'GEOMETRYCOLLECTION ('+polygon(box(-a,0,0,1))+','+pieces[0]+
        ',GEOMETRYCOLLECTION ('+pieces.slice(1).join(',')+',POINT (0 0)))'
    }
    case 'mixed': {
      const value=()=>(rand(2)?-1:1)*mantissa()*2**(rand(2098)-1074)
      return polygon(ring([[value(),value()],[value(),value()],[value(),value()]]))
    }
    case 'range': {
      const e=rand(2)?512+rand(512):-1074+rand(536)
      return polygon(box(0,0,mantissa()*2**e,mantissa()*2**e))
    }
  }
}
const stats={seed,trials,version:JSON.parse(readFileSync(pkg+'/package.json')).version,
  node:process.version,jts:version,wasmSHA256:hash(pkg+'/target/native/target/wasm/jts.wasm'),
  java:execFileSync('java',['--version'],{encoding:'utf8'}).split('\n')[0],families:{},failures:0}
const examples={}
const bits=new DataView(new ArrayBuffer(8))
const steps=x=>{
  bits.setFloat64(0,x)
  const raw=bits.getBigInt64(0)
  return x<0 ? -(raw+(1n<<63n)) : raw
}
const inc=(obj,k)=>obj[k]=(obj[k]??0)+1
for (const family of families) {
  const texts=Array.from({length:trials},(_,i)=>sample(family,seed+i))
  const rows=execFileSync('java',['-cp',root+delimiter+jar,'AreaOracle'],{
    input:texts.join('\n')+'\n',encoding:'utf8',maxBuffer:32*1024*1024
  }).trimEnd().split(/\r?\n/)
  assert.equal(rows.length,trials)
  const counts=stats.families[family]={reference:{},stock:{},robust:{}}
  for(const [i,row] of rows.entries()) {
    const [jvm,expected,shell,sign]=row.split('\t'), wkt=texts[i], key=family+'/'+(seed+i)
    const ref=Number(expected), orig=Number(jvm)
    assert(!Number.isNaN(ref))
    const a=stock.read(wkt), b=robust.read(wkt)
    assert.equal(a.getArea(),orig,key+' JVM parity')
    const value=b.getArea()
    const kind=ref===Infinity?'overflow':ref===0 && Number(sign)!==0?'underflow':'inRange'
    inc(counts.reference,kind)
    const gap=steps(ref)-steps(orig)
    const status=Object.is(orig,ref)?'exact':!Number.isFinite(ref)?'wrongOverflow':
      !Number.isFinite(orig)?'nonfinite':
      orig===0?'lost':gap===1n||gap===-1n?'oneStep':'larger'
    inc(counts.stock,status)
    const checks={area:value,reverse:b.reverse().getArea(),binary:robust.readWKB(a.toWKB()).getArea()}
    if(shell!=='-') {
      const outer=b.getExteriorRing(), {Area}=robust.jts.algorithm
      checks.sequence=Area.ofRingSigned(outer.getCoordinateSequence())
      checks.array=Area.ofRingSigned(outer.getCoordinates())
    }
    const failed=Object.keys(checks).filter(k=>!Object.is(checks[k],
      k==='array'||k==='sequence'?Number(shell):ref))
    inc(counts.robust,failed.length?'failed':'exact')
    if(failed.length) stats.failures++
    if(status!=='exact'||failed.length) examples[family+'/'+(failed.length?'failed':status)]??={
      seed:seed+i,wkt,jvm,expected,shell,failed,actual:Object.fromEntries(Object.entries(checks).map(([k,x])=>[k,String(x)]))}
  }
  console.log(family,JSON.stringify(counts))
}
// Cross the accumulator's periodic carry boundary with one packed ring.
const n=(1<<20)+8, xy=new Float64Array(2*n+2)
for(let i=0;i<n/2;i++) {
  xy[2*i]=xy[2*(n-1-i)]=i
  xy[2*i+1]=2
  xy[2*(n-1-i)+1]=3
}
xy[2*n+1]=2
const large=new robust.jts.geom.GeometryFactory().createPolygonFlat(xy)
assert.equal(large.getArea(),n/2-1)
stats.carryCheck={vertices:n,area:large.getArea()}
for(const [file,value] of Object.entries({summary:stats,examples}))
  writeFileSync(root+'/'+file+'.json',JSON.stringify(value,null,2)+'\n')
assert.equal(stats.failures,0,'See target/area/examples.json')
