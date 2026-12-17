import { generator } from './cases.mjs'

export const suites = {
  ordinary:'read', decimal:'read', wide:'read', subnormal:'read',
  longDecimal:'read',
  nearLine:'orientation', extremeLine:'orientation', mixedLine:'orientation',
  subnormalLine:'orientation', translatedLine:'orientation',
  nearEdges:'intersection', largeEdges:'intersection', crossing:'intersection',
  halfGrid:'round', largeGrid:'round', snapped:'fixed', distance:'distance'
}

// Step through adjacent binary64 values without estimating a decimal epsilon.
const bits = new DataView(new ArrayBuffer(8))
function step(x,n) {
  if (!n) return x
  if (x===0) return n*Number.MIN_VALUE
  bits.setFloat64(0,x)
  bits.setBigUint64(0,bits.getBigUint64(0)+BigInt(x<0 ? -n : n))
  return bits.getFloat64(0)
}

// Encode the same coordinates twice, independently of both JTS readers.
function geometry(type,points) {
  const xy = points.flat()
  if (!xy.every(Number.isFinite)) throw Error('Non-finite generator input')
  const names = ['','POINT','LINESTRING','POLYGON']
  const coords = points.map(p=>p.join(' ')).join(',')
  const text = names[type]+' ('+(type===3?'('+coords+')':coords)+')'
  const bytes = Buffer.alloc(5+4*(type-1)+8*xy.length)
  bytes.writeUInt32BE(type,1)
  if (type===3) bytes.writeUInt32BE(1,5)
  if (type!==1) bytes.writeUInt32BE(points.length,type===3?9:5)
  xy.forEach((v,i)=>bytes.writeDoubleBE(v,bytes.length-(xy.length-i)*8))
  return {text,bytes}
}
const point = (x,y)=>geometry(1,[[x,y]])
const line = (...pts)=>geometry(2,pts)
const rect = (x,y,r,t)=>geometry(3,[[x,y],[r,y],[r,t],[x,t],[x,y]])

export function numericSample(family,seed) {
  const rand = generator(seed)
  const pick = a=>a[rand(a.length)]
  const sign = ()=>rand(2)?1:-1
  const mantissa = ()=>1+rand(2**26)*2**-26+rand(2**26)*2**-52
  const wide = ()=>sign()*mantissa()*2**(54+rand(13))
  let a,b,scale=1
  switch(family) {
    case 'ordinary':
      a = point(sign()*mantissa()*2**(rand(56)-23),sign()*mantissa()*2**(rand(56)-23))
      break
    case 'decimal':
    case 'longDecimal': {
      // Keep the original decimal seed sequence and add a denser sample
      // around the fast path boundaries. Preserve the original spelling.
      const token = ()=>{
        const long=family==='longDecimal'
        const n=long ? 16+rand(4) : 1+rand(23)
        let pos=long ? rand(n+1) : undefined
        const digits=Array.from({length:n},()=>rand(10)).join('')
        pos ??= rand(n+1)
        return pick(['','+','-'])+digits.slice(0,pos)+'.'+digits.slice(pos)
      }
      const x=token(), y=token()
      a=point(Number(x),Number(y))
      a.text='POINT ('+x+' '+y+')'
      break
    }
    case 'wide': a = point(wide(),wide()); break
    case 'subnormal':
      a = point(sign()*mantissa()*2**(-1023-rand(51)),sign()*mantissa()*2**-1023)
      break
    case 'mixedLine': {
      const big = sign()*mantissa()*2**(500+rand(524))
      const small = sign()*mantissa()*2**(-500-rand(575))
      // Uniform scaling can erase a coordinate. Include cancellation
      // where the tiny point decides the side of a very long diagonal.
      a = rand(2) ? line([small,0],[big,big],[-big,-big]) :
        line([big,small],[0,0],[small,big])
      break
    }
    case 'subnormalLine': {
      const value=()=>sign()*(1+rand(2**26))*Number.MIN_VALUE
      a=line([value(),value()],[value(),value()],[value(),value()])
      break
    }
    case 'translatedLine': {
      const x=sign()*mantissa()*2**(rand(2001)-1000)
      const y=sign()*mantissa()*2**(rand(2001)-1000)
      const dx=sign()*(1+rand(100)), dy=sign()*(1+rand(100))
      a=line([x,y],[step(x,2*dx),step(y,2*dy)],[step(x,dx),step(y,dy+rand(3)-1)])
      break
    }
    case 'nearLine':
    case 'extremeLine': {
      // Exactly collinear before moving q.y by at most two steps.
      const exponent = family==='nearLine' ? rand(101)-50 : sign()*(470+rand(500))
      const u = 2**exponent, x = (1+rand(100))*u, y = sign()*(1+rand(100))*u
      a = line([0,0],[2*x,2*y],[x,step(y,rand(5)-2)])
      break
    }
    case 'nearEdges':
    case 'largeEdges': {
      const large = family==='largeEdges'
      const x = large ? wide() : sign()*mantissa()*2**(rand(46)-15)
      const width = large ? 2**22 : 0.25+rand(100)
      a = rect(x-width,-4,x,4)
      b = rect(step(x,rand(9)-4),-2,x+width,2)
      break
    }
    case 'crossing': {
      const h = mantissa()*2**(rand(70)-35)
      a = line([0,0],[2*h,2*h])
      b = line([0,h*2**-49],[2*h,step(2*h,-1-rand(6))])
      break
    }
    case 'largeGrid':
    case 'halfGrid':
    case 'snapped': {
      scale = pick([1,2,10,1000,1e6,0.01,-0.1,-2,-100])
      const grid = scale<0 ? -scale : 1/scale
      const center = family==='largeGrid' ? wide()*grid :
        ((rand(2)?rand(20000):0)+0.5)*sign()*grid
      const x = step(center,rand(3)-1)
      if (family==='snapped') {
        a = rect(x-10*grid,-5*grid,x,5*grid)
        b = rect(step(center,rand(3)-1),-3*grid,x+10*grid,3*grid)
      } else a = point(x,1)
      break
    }
    case 'distance': {
      const u = 2**(rand(2041)-1020)
      a = point(mantissa()*u,sign()*mantissa()*u)
      b = point(-mantissa()*u,sign()*mantissa()*u)
      break
    }
    default: throw Error(family)
  }
  return {a,b,scale}
}
