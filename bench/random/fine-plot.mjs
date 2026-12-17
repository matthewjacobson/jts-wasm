// Plot the independent boundary and the union of its segment + square
// neighborhoods in grid coordinates. This figure is outside the runtime.
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,prepareExpression} from './expression-cases.mjs'
import {boundary} from './boundary-oracle.mjs'
import {modes} from './topology-cases.mjs'
import {polygons} from './topology-checks.mjs'
import assert from 'node:assert/strict'
import {init} from '../../target/native/index.js'
const current=await init(undefined,modes.all)
const prev=JSON.parse(readFileSync('target/fine-ablation.json'))['previous-on']
const ink='#162f43',green='#006a62',red='#b5331f',shade='#d6efe5'
let svg='<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="462" viewBox="0 0 1000 462"><rect width="100%" height="100%" fill="#f7f9fa"/><g font-family="Helvetica, Arial, sans-serif">'
const text=(x,y,msg,size=16,color=ink,weight=400)=>svg+='<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+color+'" font-weight="'+weight+'">'+msg+'</text>'
text(28,37,'A one-step move brought each support back inside the allowed band',25,ink,700)
text(28,67,'The shaded region extends one grid cell per axis from the original boundary. Grid spacing is 0.001.',18)
for(const [index,seed] of [48309228,48331226].entries()){
  const {shapes,selected,origin,lattice,scale}=fixture('parity','fine',seed)
  const {edges}=boundary(shapes,[0],selected)
  const {grid:[x,y],cells}=prev[seed].outside[0]
  const g=prepareExpression(current,'parity','fine',seed)()
  assert(polygons(g).flat().some(r=>r.some((v,i)=>i%2===0&&Math.round(v*scale)===x&&Math.round(r[i+1]*scale)===y+1)))
  svg+='<g transform="translate('+(28+index*482)+' 84)">'
  text(0,23,'Seed '+seed,19,ink,700)
  text(180,23,'Previous distance '+cells.toFixed(3)+' cells',16,red)
  svg+='<clipPath id="clip'+index+'"><rect width="460" height="266" y="39"/></clipPath><g clip-path="url(#clip'+index+')"><rect width="460" height="320" fill="white"/>'
  const path=(points,fill,stroke='none',width=1)=>svg+='<path d="M'+points.map(v=>v.join(' ')).join('L')+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+width+'"/>'
  const lines=edges.map(e=>e.map(p=>[230+85*(p.x*lattice+origin-x),214-85*(p.y*lattice+origin-y)]))
  for(const [a,b] of lines){
    const points=[a,b].flatMap(([i,j])=>[[-85,-85],[-85,85],[85,-85],[85,85]].map(([u,v])=>[i+u,j+v]))
    const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
    function half(v){
      const list=[]
      for(const p of v){
        while(list.length>1&&cross(list.at(-2),list.at(-1),p)<=0)list.pop()
        list.push(p)
      }
      list.pop()
      return list
    }
    points.sort((a,b)=>a[0]-b[0]||a[1]-b[1])
    path([...half(points),...half(points.reverse())],shade)
  }
  for(let i=-2;i<=2;i++){
    path([[230+85*i,0],[230+85*i,320]],'none','#b9cecf')
    path([[0,214+85*i],[460,214+85*i]],'none','#b9cecf')
  }
  for(const edge of lines)path(edge,'none',ink,2)
  for(const [j,color,label] of [[214,red,'Previous'],[129,green,'Revised']]){
    svg+='<circle cx="230" cy="'+j+'" r="8" fill="'+color+'" stroke="white" stroke-width="2"/>'
    text(245,j+(j===129?-36:26),label+' ('+x+', '+(j===129?y+1:y)+')',16,color,700)
  }
  svg+='</g></g>'
}
text(28,431,'Dark lines show original edges. Labels give integer grid indices. The two panels use the same scale.',17)
writeFileSync('target/fine.svg',svg+'</g></svg>\n')
