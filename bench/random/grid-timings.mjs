import {polygon,other,denseA,denseB} from '../cases.js'

function fixture({read,jts},name) {
  const {PrecisionModel,GeometryFactory}=jts.geom
  const pm=new PrecisionModel(1000)
  if (name==='round'||name==='boundary'||name==='largeIndex') {
    const input=Array.from({length:256},(_,i)=>name==='round'?i/273:
      name==='boundary'?(i+0.5)/1000:1e16+2*i)
    return i=>pm.makePrecise(input[i%input.length])
  }
  const lines=vertical=>'MULTILINESTRING ('+Array.from({length:20},(_,i)=>vertical?
    '('+i+' -1,'+(i+0.25)+' 21)':'(-1 '+i+',21 '+(i+0.375)+')').join(',')+')'
  const shifted=name==='translated'
  const shift=shifted?1e12:0
  const offset=text=>shifted?text.replace(/-?\d+\.\d+/g,x=>String(Number(x)+shift)):text
  const [a,b]=(name==='dense'?[denseA,denseB]:name==='grid'||name==='noder'?
    [lines(false),lines(true)]:[polygon,other]).map(text=>read(offset(text)))
  if (name==='noder') {
    const {SegmentStringUtil:strings,snapround:{SnapRoundingNoder}}=jts.noding
    const g=new GeometryFactory().createGeometryCollection([a,b])
    return ()=>{
      const n=new SnapRoundingNoder(pm)
      n.computeNodes(strings.extractNodedSegmentStrings(g))
      return strings.toGeometry(n.getNodedSubstrings(),g.getFactory()).getNumGeometries()
    }
  }
  return ()=>{
    const g=jts.operation.overlayng.OverlayNG.overlay(a,b,1,pm)
    return name==='grid'?g.getNumPoints():g.getArea()
  }
}

export function measure(engines) {
  const timings={}
  for (const [name,n] of [['round',8192],['boundary',4096],['largeIndex',8192],['polygon',6],
      ['translated',6],['dense',1],['grid',2],['noder',3]]) {
    const runs=engines.map(e=>fixture(e,name))
    const samples=runs.map(()=>[]), sums=[]
    for(let r=0;r<19;r++) {
      for(let k=0;k<runs.length;k++) {
        const j=(r+k)%runs.length,fn=runs[j]
        let sum=0
        const start=performance.now()
        for(let i=0;i<n;i++) sum+=fn(i)
        const ms=(performance.now()-start)/n
        if(r===0) sums[j]=sum
        if(!Number.isFinite(sum)||sum!==sums[j]||sum<=0) throw Error('Unstable '+name)
        if(r>=4) samples[j].push(ms)
      }
    }
    if(sums[0]!==sums[1] || sums[2]!==sums[3]) throw Error('Inconsistent '+name)
    if(name==='grid' && sums.some(s=>s!==400*n)) throw Error('Missing crossing')
    if(name==='noder' && sums.some(s=>s!==840*n)) throw Error('Missing edge')
    const medianMs=samples.map(s=>s.toSorted((a,b)=>a-b)[7])
    timings[name]={n,sums,medianMs,samples}
  }
  return timings
}
