import {generator} from './cases.mjs'

export const families=['ordinary','nearParallel','translated','cancellation','huge','tiny',
  'mixed','subnormal','halfway','distant','parallel','beyondRange']

// Each sample is two nondegenerate segments AB, CD. The only parallel
// lines generated here are disjoint. Collinear overlaps have separate tests.
export function sample(name,seed) {
  const rand=generator(seed)
  const m=()=>1+rand(2**26)*2**-26+rand(2**26)*2**-52
  const sign=()=>rand(2)?1:-1
  const diagonal=(x,y)=>[0,0,x,y,0,y,x,0]
  switch(name) {
    case 'ordinary': return [-m(),-m(),m(),m(),-m(),m(),m(),-m()]
    case 'nearParallel': {
      const w=m()*2**(rand(181)-90), h=m()*2**(rand(181)-90)
      const step=2**(Math.floor(Math.log2(h))-52)
      return [0,0,w,h,0,step*m(),w,h-step*(1+rand(8))]
    }
    case 'translated': {
      const ex=rand(481)-240, ey=rand(481)-240
      const x=m()*2**ex*sign(), y=m()*2**ey*sign()
      const u=()=>2**(ex-52)*(2+rand(64)), v=()=>2**(ey-52)*(2+rand(64))
      return [x-u(),y-v(),x+u(),y+v(),x-u(),y+v(),x+u(),y-v()]
    }
    case 'cancellation': {
      const h=m()*2**(rand(501)-250), w=m()*2**(rand(501)-250)
      // A tiny offset from the origin compared to the span of the lines.
      return [-w,-h,w,h,-w,h,w,-h+2**(Math.floor(Math.log2(h))-52)]
    }
    case 'huge':
    case 'tiny': {
      const u=2**((name==='huge'?1:-1)*(350+rand(670)))
      return [-u*m(),-u*m(),u*m(),u*m(),-u*m(),u*m(),u*m(),-u*m()]
    }
    case 'mixed': {
      const a=m()*2**(500+rand(524)), b=m()*2**(-500-rand(575))
      return [-a,-b,a,b,-b,a,b,-a/2]
    }
    case 'subnormal': return diagonal((2*rand(4096)+1)*Number.MIN_VALUE,(2*rand(4096)+1)*Number.MIN_VALUE)
    case 'halfway': {
      const e=rand(1601)-800, x=m()*2**e
      return [x,-1,x+2**(e-52),1,x,1,x+2**(e-52),-1]
    }
    case 'distant': {
      const h=m()*2**(rand(241)-120), w=m()*2**(rand(241)-120)
      return [0,0,w,h,0,h,w,2*h+2**(Math.floor(Math.log2(h))-51)]
    }
    case 'parallel': {
      const w=m()*2**(rand(1401)-700), h=m()*2**(rand(1401)-700)
      return [0,0,w,h,0,h,w,2*h]
    }
    case 'beyondRange': {
      const w=m()*2**(980+rand(43))
      return [0,0,w,1,0,1,w,2+2**-51]
    }
    default: throw Error(name)
  }
}
