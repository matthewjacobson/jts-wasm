import {generator} from './cases.mjs'

export const modes={stock:{},all:{robustOrientation:true,robustIntersection:true,robustArea:true,robustGrid:true}}
export const families={
  stars:{}, fixedStars:{scale:16}, translatedStars:{large:true},
  alignedStars:{large:true,scale:4,strict:true}, localStars:{scale:4,strict:true},
  nearStars:{near:true}, nearCombs:{comb:true},
  halfCombs:{comb:true,scale:16}, largeCombs:{comb:true,scale:16384,large:true},
  fractionalStars:{fractional:true}
}
export const rounds=4
export const operations=['intersection','union','difference','xor']
const list=(n,fn)=>Array.from({length:n},(_,i)=>fn(i))
const box=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
const close=ring=>[...ring,ring[0]]
export const wkt=rings=>'POLYGON ('+rings.map(r=>'('+close(r).map(p=>p.join(' ')).join(',')+')').join(',')+')'

export function sample(family,seed) {
  if (!Object.hasOwn(families,family)) throw Error('Unknown family '+family)
  const {scale,near,comb,large,strict,fractional}=families[family],rand=generator(seed)
  // Entire range stays inside one binade, including translated copies.
  const origin=large?2**50:512, step=origin*Number.EPSILON
  function star(x,y) {
    function ring(cx,cy,n,lo,hi) {
      const phase=rand(1024)/1024
      return list(n,i=>{
        const t=2*Math.PI*(i+phase)/n, radius=lo+rand(hi-lo)
        return [cx+Math.round(radius*Math.cos(t)),cy+Math.round(radius*Math.sin(t))]
      })
    }
    return [ring(x,y,48+rand(40),72,121),ring(x-28,y,12,10,20),ring(x+23,y-8,14,13,23)]
  }
  function teeth() {
    const shell=[[0,0],[200,0],[200,160]]
    for(let x=190;x>=10;x-=20) {
      const y=88+rand(50), w=4+rand(5)
      shell.push([x,160],[x,y],[x-w,y],[x-w,160])
    }
    shell.push([0,160])
    return [shell,...list(4,i=>box(14+46*i,20+rand(10),18+rand(16),24+rand(20)))]
  }
  // Distinct X and Y magnitudes exercise the floating-first path. Give
  // every Y a low bit which an X-sized cell would discard.
  const originX=fractional?1024:origin
  const shift=(rings,x,y)=>rings.map(r=>r.map(([u,v])=>[originX+u+x,origin+v+y+(fractional?step:0)]))
  const base=comb?teeth():star(140,150)
  const offset=comb?8:0, a=shift(base,offset,offset)
  // Fixed combs straddle or hit a grid tie. Other near pairs differ by
  // just a few representable coordinates in each direction.
  const delta=()=>scale&&!large ? 0.5/scale+(rand(3)-1)*step : (1+rand(4))*step
  const b=comb||near?shift(base,offset+delta(),offset-delta()):shift(star(180+rand(32),128+rand(44)),0,0)
  return {family,seed,a,b,origin,originX,step,scale,comb,strict}
}

export function prepare({read,jts,robustOverlay},fixture,adaptive=false) {
  const {scale}=fixture
  const {OverlayNG,OverlayNGRobust}=jts.operation.overlayng
  const pm=scale && new jts.geom.PrecisionModel(scale)
  function overlay(a,b,op) {
    if(adaptive) return robustOverlay(a,b,op===4?'symDifference':operations[op-1],scale)
    if(!pm) return OverlayNGRobust.overlay(a,b,op)
    if(!fixture.strict) return OverlayNG.overlay(a,b,op,pm)
    const run=new OverlayNG(a,b,pm,op)
    run.setStrictMode(true)
    return run.getResult()
  }
  return {a:read(wkt(fixture.a)),b:read(wkt(fixture.b)),overlay}
}

// The chain consumes its own output. In exact set arithmetic every union
// restores A, including its holes. Keep the original intersection fixed.
export function chain({a,b,overlay},intersection,visit,act=(_stage,fn)=>fn()) {
  let state=a
  for(let i=1;i<=rounds;i++) {
    state=act('cut'+i,()=>overlay(state,b,3))
    if(!state) return
    visit('cut',state,i)
    state=act('restore'+i,()=>overlay(state,intersection,2))
    if(!state) return
    visit('restore',state,i)
  }
  return state
}
