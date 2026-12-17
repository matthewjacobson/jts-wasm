import {wkt} from './topology-cases.mjs'
import {polygons} from './topology-checks.mjs'
import {generator} from './cases.mjs'

const rect=(x,y,u,v)=>[[x,y],[u,y],[u,v],[x,v]]
// A dumbbell containing two holes. Cut across the middle and restore a
// narrower bridge using a third polygon. The gap control touches the edge
// of the cut but has no area inside it.
export function corridor(engine,seed,mode,gap) {
  const rand=generator(seed)
  const origin=mode==='translated'?2**50:512
  const scale=mode==='fixed'?16:undefined
  const step=scale?1/scale:origin*Number.EPSILON
  const height=4+rand(4),width=(1+rand(3))*step,top=height+2*width
  const l=9+rand(3),r=13+rand(3)
  const geom=(...rings)=>engine.read(wkt(rings.map(ring=>ring.map(([x,y])=>[origin+x,origin+y]))))
  const a=geom([[0,0],[8,0],[8,height],[16,height],[16,0],[24,0],[24,12],[16,12],
    [16,top],[8,top],[8,12],[0,12]],rect(2,2,5,4),rect(18,6,22,9))
  const b=geom(rect(l,-1,r,13))
  const c=geom(rect(l-1,height-1,r+1,height+(gap?0:width)))
  const cutArea=174+(8-r+l)*2*width
  const restoredArea=cutArea+(gap?0:(r-l)*width)
  return {inputs:[a,b,c],scale,cutArea,restoredArea,gap}
}

export function corridorRun(engine,f,planned,cycles,visit) {
  const [a,b,c]=planned?engine.overlaySources(f.inputs,f.scale):f.inputs
  const op=(left,right,key)=>planned?left[key](right):engine.robustOverlay(left,right,key,f.scale)
  const show=g=>planned?g.toGeometry():g
  const patch=op(op(a,b,'intersection'),c,'intersection')
  let state=a
  for(let i=0;i<cycles;i++) {
    const cut=op(state,b,'difference')
    visit(show(cut),f.cutArea,2)
    state=op(cut,patch,'union')
    visit(show(state),f.restoredArea,f.gap?2:1)
  }
}

export function verifyCorridor(g,area,count) {
  const p=polygons(g)
  if(!g.isValid() || p.length!==count || g.getArea()!==area ||
    p.reduce((sum,r)=>sum+r.length-1,0)!==2)
    throw Error('Unexpected corridor '+[g.getArea(),area,p.length,count])
}
