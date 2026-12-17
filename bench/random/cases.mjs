// Each sample has its own seed. Reordering families or increasing the trial
// count leaves previously generated inputs unchanged.
export const families = [
  'twoPointHull','cloudHull','pointUnion','pointIntersection','dissolve',
  'polygonize','triangles','polygonUnion','simplifyFan','simplifyTracks','simplifyRings','simplifyCrowded'
]

export function generator(seed) {
  let state = seed
  return (n) => {
    // Mulberry32
    state = state + 0x6d2b79f5 | 0
    let z = Math.imul(state ^ state >>> 15, 1 | state)
    z ^= z + Math.imul(z ^ z >>> 7, 61 | z)
    return Math.floor(((z ^ z >>> 14) >>> 0) / 4294967296 * n)
  }
}
function shuffled(items, rand) {
  const result = items.slice()
  for (let i=result.length-1; i>0; i--) {
    const j = rand(i+1)
    ;[result[i],result[j]] = [result[j],result[i]]
  }
  if (result.every((x,i)=>x===items[i])) result.push(result.shift())
  return result
}

const list = (n,f)=>Array.from({length:n},(_,i)=>f(i))
const segment = pts=>'('+pts.map(p=>p.join(' ')).join(',')+')'
const ring = pts=>'('+segment([...pts,pts[0]])+')'
const box = (x,y,w,h)=>ring([[x,y],[x+w,y],[x+w,y+h],[x,y+h]])

export function sample(family,seed) {
  const rand = generator(seed)
  const int = (min,max)=>min+rand(max-min+1)
  const x = int(-500,500), y = int(-500,500)
  const n = int(2,8)
  const point = ()=>segment([[int(-25,25),int(-25,25)]])
  let type = 'MULTIPOINT', a, b, tolerance = 0
  switch (family) {
    case 'twoPointHull': {
      const p = segment([[x,y]]), q = segment([[x+int(1,50),y+int(-30,30)]])
      a = [p,q,...list(rand(20),()=>rand(2)?p:q)]
      break
    }
    case 'cloudHull':
    case 'triangles':
      a = list(family==='triangles' ? int(5,20) : int(4,90),point)
      break
    case 'pointUnion':
    case 'pointIntersection':
      a = list(int(5,32),point)
      b = [...a.slice(0,Math.ceil(a.length/2)),...list(n,point),a[0]]
      break
    case 'polygonize':
    case 'dissolve': {
      type = 'MULTILINESTRING'
      const w=int(2,5), h=int(2,5), step=int(1,15)
      a = []
      const coord = (i,j)=>[x+i*step,y+j*step]
      for (let i=0;i<=w;i++) for (let j=0;j<=h;j++) {
        if (i<w && (j===0 || j===h || rand(3))) a.push(segment([coord(i,j),coord(i+1,j)]))
        if (j<h && (i===0 || i===w || rand(3))) a.push(segment([coord(i,j),coord(i,j+1)]))
      }
      break
    }
    case 'polygonUnion':
      // A collection may have overlapping members. Each rectangle is valid.
      type = 'GEOMETRYCOLLECTION'
      a = list(n,()=> 'POLYGON '+box(x+rand(30),y+rand(30),int(2,16),int(2,16)))
      break
    case 'simplifyCrowded': {
      // These maxima increment the high word of the double by 16.
      // The hashes coincide in 16 buckets and split when the table grows.
      type = 'MULTILINESTRING'
      const heights = list(4,()=>int(20,65))
      a = list(9,i=>{
        const [u,v,w,z] = heights.map((_,j)=>heights[j]+=int(1,6))
        return segment([[0,0],[10,u],[20,v],[30,128+i/512],[40,w],[50,z],[60,0]])
      })
      tolerance = int(3,35)
      break
    }
    case 'simplifyTies': {
      // A diagonal fan with identical envelopes. Every hash is equal and
      // larger groups can promote a JVM hash chain to a tree.
      type = 'MULTILINESTRING'
      const heights = list(5,j=>int(-12,12)+20*j)
      a = list(int(11,18),()=>segment([[x,y],...heights.map((_,j)=>
        [x+20*(j+1),y+15+(heights[j]+=int(1,4))]),[x+120,y+185]]))
      tolerance = int(8,45)
      break
    }
    case 'simplifyFan': {
      // Ordered heights at each x keep the lines disjoint except at endpoints.
      type = 'MULTILINESTRING'
      const width = int(3,8)
      const heights = list(width,()=>int(-20,20))
      a = list(n,()=>segment([[x,y],...heights.map((_,j)=>
        [x+10*(j+1),y+(heights[j]+=int(1,10))]),[x+10*(width+1),y]]))
      tolerance = int(4,32)
      break
    }
    case 'simplifyTracks': {
      type = 'MULTILINESTRING'
      const base = list(int(3,9),j=>[x+10*j,y+int(-12,12)])
      const step = int(2,8)
      // Exercise default capacity and resize boundaries of Java hash maps.
      const count = rand(4) ? n : [12,13,24,25][rand(4)]
      a = list(count,i=>segment(base.map(([cx,cy])=>[cx,cy+i*step+rand(2)])))
      tolerance = int(3,20)
      break
    }
    case 'simplifyRings': {
      // Nested boundaries of a narrow, jagged annulus.
      type = 'MULTIPOLYGON'
      a = list(n,i=>{
        const cx=x+100*i
        const rim = list(6,j=>[cx+10*j,y+int(12,26)])
        const inner = rim.map(([u,v])=>[u,v-3])
        inner[0][0]+=1
        inner[5][0]-=1
        const outer = [[cx,y],...rim,[cx+50,y]]
        const hole = [[cx+1,y+2],...inner,[cx+49,y+2]]
        return '('+segment([...outer,outer[0]])+','+segment([...hole,hole[0]].reverse())+')'
      })
      tolerance = int(2,12)
      break
    }
    default: throw Error(family)
  }
  const wkt = parts=>parts ? type+' ('+parts.join(',')+')' : ''
  const original = [wkt(a),wkt(b)]
  const permuted = [wkt(shuffled(a,rand)),wkt(b && shuffled(b,rand))]
  if (family==='twoPointHull' && permuted[0].startsWith(type+' ('+a[0])) {
    permuted[0] = wkt([a[1],a[0],...a.slice(2)])
  }
  return {family,seed,tolerance,original,permuted}
}
