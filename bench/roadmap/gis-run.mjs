// Timings are per dataset. Parsing, index + queries and simplification
// are isolated from JVM fixture loading and correctness checks.
export function measureGIS(engine,data,rounds=7,binary=false) {
  const results={}
  const simplify=engine.jts.simplify.TopologyPreservingSimplifier.simplify
  const from64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
  for(const [name,{wkts,refs}] of Object.entries(data)) {
    const parse=()=>wkts.map(s=>engine.read(s)), shapes=parse()
    const query=()=>{
      const index=engine.createSTRtree(shapes)
      return shapes.map(g=>index.query(g))
    }
    const reduce=()=>shapes.map(g=>simplify(g,g.getEnvelopeInternal().getWidth()/500))
    const hits=query(),reduced=reduce()
    let vertices=0,retained=0
    for(const [i,g] of shapes.entries()){
      const [n,area,ids,encoded]=refs[i], simplified=reduced[i]
      const expected=engine.readWKB(from64(encoded))
      if(g.getNumPoints()!==n||!Number.isFinite(g.getArea())||Math.abs(g.getArea()-area)>1e-9*Math.max(1,area)||
        !g.isValid()||!simplified.isValid()||!simplified.norm().equalsExact(expected.norm(),1e-9)||
        String(hits[i].sort())!==String(ids))throw Error('JVM mismatch in '+name+' feature '+i)
      vertices+=n
      retained+=simplified.getNumPoints()
    }
    const timing={}
    const workloads={parse,query,reduce}
    if(binary) {
      const bytes=shapes.map(g=>g.toWKB())
      workloads.readWKB=()=>bytes.map(b=>engine.readWKB(b))
      workloads.writeWKB=()=>shapes.map(g=>g.toWKB())
      if(!workloads.readWKB().every((g,i)=>g.equalsExact(shapes[i])))throw Error('WKB round trip changed XY')
    }
    for(const [key,run] of Object.entries(workloads)) {
      const samples=[]
      for(let i=0;i<rounds+2;i++) {
        const start=performance.now()
        const out=run()
        const ms=performance.now()-start
        if(out.length!==shapes.length)throw Error('Missing results')
        if(i>=2)samples.push(ms)
      }
      timing[key]={medianMs:[...samples].sort((a,b)=>a-b)[Math.floor(rounds/2)],samples}
    }
    results[name]={features:shapes.length,vertices,retained,timing}
  }
  return results
}
