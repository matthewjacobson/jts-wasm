import {generator} from './cases.mjs'
import {numericSample} from './numeric-cases.mjs'

export const families=['halfGrid','largeGrid','threshold','extremes','pixel','pixelLarge',
  'ordinary','midpoint','translated','beyondLong','thirds','nearMiss','rectangles']
const bits=new DataView(new ArrayBuffer(8))
function step(x,k) {
  bits.setFloat64(0,x)
  bits.setBigUint64(0,bits.getBigUint64(0)+BigInt(x<0?-k:k))
  return bits.getFloat64(0)
}

export function sample(family,id) {
  const rand=generator(id)
  const m=()=>1+rand(2**26)*2**-26+rand(2**26)*2**-52
  const sign=()=>rand(2)?1:-1
  const pick=a=>a[rand(a.length)]
  if (family==='halfGrid'||family==='largeGrid') {
    const {a,scale}=numericSample(family,id)
    return [scale,a.bytes.readDoubleBE(5),0]
  }
  if (family==='extremes') return [sign()*m()*2**(rand(2098)-1074),sign()*m()*2**(rand(2098)-1074),0]
  const s=pick([1,2,10,1000,1e6,0.01,-0.1,-2,-100])
  const unit=s<0?-s:1/s
  const index=()=>sign()*m()*2**(50+rand(6))
  switch(family) {
    case 'threshold': return [s,index()*unit,0]
    case 'pixel':
    case 'pixelLarge': {
      const scale=pick([1,2,10,100,1000])
      const x=(family==='pixelLarge'?index():sign()*rand(1024))/scale
      const dx=()=>x+(rand(17)-8)*0.25/scale
      const dy=()=>(rand(9)-4)*0.25/scale
      return [scale,x,0,dx(),dy(),dx(),dy()]
    }
    case 'nearMiss': {
      const x=sign()*m()*2**(53+rand(9))
      return [1,x,pick([0.125,0.375,0.5,0.625,0.875])]
    }
    case 'midpoint': {
      // The exact midpoint lies just to one side of a rounding boundary.
      // A binary64 midpoint alone cannot retain that distinction.
      const mid=sign()*(2**(34+rand(17))+rand(1000)+0.5)
      return [1,mid-16,step(mid+16,sign())]
    }
    case 'ordinary':
    case 'thirds':
    case 'translated':
    case 'beyondLong':
    case 'rectangles': {
      const base=family==='ordinary' ? sign()*m()*1000 :
        family==='beyondLong' || (family==='rectangles'&&rand(2)) ? sign()*m()*2**(64+rand(8)) : index()
      const width=Math.max(1,Math.abs(base)*Number.EPSILON)*64
      return [s,(base-width*m())*unit,(base+width*m())*unit]
    }
    default: throw Error(family)
  }
}
