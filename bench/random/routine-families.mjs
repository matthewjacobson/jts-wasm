// Integer shells and holes without duplicated closure vertices. Stay in the
// exact domain of both oracles and one binade in each world frame.
import {generator} from './cases.mjs'
import {wkt} from './topology-cases.mjs'
import {triple} from './restore-cases.mjs'

export const plan={
  stars:[8100000,10000],
  parcels:[8200000,15000],
  combs:[8300000,15000],
  courtyards:[8400000,15000],
  needles:[8500000,15000],
  diamonds:[8600000,15000],
  nearCopies:[8700000,15000]
}
// Each island is a separate polygon with its own hole, contained
// inside the larger polygon's hole. The sweep uses ring parity.
export const ringsPlan={...plan,islands:[8800000,10000]}
export const shellIndices=family=>family==='islands'?[0,2]:[0]
export function sourceWkt(family,rings) {
  if(family!=='islands')return wkt(rings)
  return 'MULTIPOLYGON ('+[rings.slice(0,2),rings.slice(2)].map(p=>wkt(p).slice(8)).join(',')+')'
}
export const frames={
  ordinary:{origin:512,lattice:2**43,steps:8},
  fixed:{origin:512,lattice:16,steps:1,scale:16},
  translated:{origin:2**50,lattice:4,steps:1}
}
const box=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
export function familyShapes(family,seed) {
  if(family==='stars') {
    const {rings,origin}=triple('stars',seed)
    return rings.map(p=>p.map(r=>r.map(([x,y])=>[x-origin,y-origin])))
  }
  const rand=generator(seed)
  const shift=(r,dx,dy)=>r.map(([x,y])=>[x+dx,y+dy])
  const outline=[[0,0],[170+rand(20),rand(4)],[195,110+rand(45)],
    [125+rand(30),180],[86,140+rand(25)],[rand(30),170]]
  return [0,1,2].map(i=>{
    let rings
    const x=50+rand(96),y=50+rand(96)
    switch(family) {
      case 'parcels': {
        // Orthogonal notches with independent cuts and collinear overlaps.
        const w=120+rand(110),h=120+rand(110),a=30+rand(70),b=30+rand(70)
        rings=[[[0,0],[w,0],[w,b],[a,b],[a,h],[0,h]]]
        break
      }
      case 'combs': {
        const shell=[[0,0],[180,0],[180,170]]
        for(let u=165;u>10;u-=30) {
          const v=25+rand(110),w=2+rand(13)
          shell.push([u,170],[u,v],[u-w,v],[u-w,170])
        }
        shell.push([0,170])
        rings=[i===1?shell.map(([u,v])=>[v,u]):shell]
        break
      }
      case 'courtyards': {
        rings=[box(0,0,190+rand(30),190+rand(30))]
        for(const u of [15,106])for(const v of [15,106])
          rings.push(box(u+rand(14),v+rand(14),22+rand(45),22+rand(45)))
        break
      }
      case 'needles': {
        // Long, thin triangles crossing at shallow angles.
        const y0=170+rand(18),y1=y0+rand(23)-11
        rings=[[[20+rand(40),y0],[370+rand(38),y1],[75+rand(115),y0+16+rand(18)]]]
        return rings
      }
      case 'islands': {
        const rhombus=r=>[[100,100-r-rand(8)],[100+r+rand(8),100],
          [100,100+r+rand(8)],[100-r-rand(8),100]]
        rings=[rhombus(96),rhombus(67),rhombus(39),rhombus(10)]
        for(const r of rings)if(rand(2))r.reverse()
        break
      }
      case 'diamonds': {
        const ring=r=>[[95,95-r-rand(10)],[95+r+rand(10),95],[95,95+r+rand(10)],[95-r-rand(10),95]]
        rings=[ring(78+rand(24)),ring(19+rand(21))]
        break
      }
      case 'nearCopies': {
        // Reuse runs exactly, offset others by one integer step.
        const delta=()=>i?rand(3)-1:0
        return [outline.map(([u,v])=>[96+u+delta(),101+v+delta()])]
      }
      default: throw Error('Unknown family '+family)
    }
    return rings.map(r=>shift(r,x,y))
  })
}
