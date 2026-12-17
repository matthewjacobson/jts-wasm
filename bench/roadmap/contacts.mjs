import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {delimiter} from 'node:path'
import {init} from '../../target/native/index.js'
import {jar} from '../../tools/bindings.mjs'
import {modes,wkt} from '../random/topology-cases.mjs'
import {restore,prepare,triple} from '../random/restore-cases.mjs'
import {polygons} from '../random/topology-checks.mjs'
import {reference} from '../random/restore-oracle.mjs'
import {boundary} from '../random/boundary-oracle.mjs'
import {compareBoundary} from '../random/boundary-compare.mjs'

const signature=g=>polygons(g).map(p=>p.length-1).sort((a,b)=>a-b)
const cases=[['stars',357386],['translatedStars',357439]]
const lines=[],report=[]
for(const [family,seed] of cases){
  const {rings,origin}=triple(family,seed)
  const expected=reference(rings.map(p=>p.map(r=>r.map(([x,y])=>[x-origin,y-origin]))))
  const points=rings.flat(2),min=i=>Math.min(...points.map(p=>p[i]))
  const x=min(0),y=min(1)
  const add=(control=false)=>{
    lines.push([x,y,...rings.map(wkt)].join('\t'))
    report.push({family,seed,control,expected,outputs:{}})
  }
  add()
  if(seed===357386){
    // Insert the vertex without changing the exact source boundary.
    const shell=rings[2][0]
    const at=shell.findIndex(([u,v])=>u===x+82 && v===y+99)
    assert(at>=0)
    assert.deepEqual(shell[at+1],[x+106,y+102])
    shell.splice(at+1,0,[x+90,y+100])
    add(true)
  }
}
const dir='target/compat'
mkdirSync(dir,{recursive:true})
execFileSync('javac',['-cp',jar,'-d',dir,'tools/RobustOverlay.java','bench/roadmap/ContactTrace.java'])
const trace=execFileSync('java',['-cp',dir+delimiter+jar,'poc.ContactTrace'],{
  input:lines.join('\n')+'\n',encoding:'utf8'}).trim().split(/\r?\n/).map(JSON.parse)
assert.equal(trace.length,report.length)
for(const [i,r] of report.entries())r.jvm=trace[i]
assert.deepEqual(report[1].jvm.fine,report[1].expected.holes)
assert.deepEqual(report[2].jvm.fine,report[2].expected.holes)
// Capture the actual operands after shared nodes have been inserted.
// Replay every projected move, including holes and secondary components.
function stages(e,[cut,fine],line,r,g) {
  if(!cut){
    // Direct construction has no rounded intermediate cut. The explicit
    // contact control and the original have identical exact boundaries.
    const {rings,origin}=triple(r.family,r.seed)
    const ref=boundary(rings.map(p=>p.map(ring=>ring.map(([x,y])=>[x-origin,y-origin]))))
    const ordinary=r.family==='stars'
    const match=compareBoundary(ref,polygons(g),origin,ordinary?2**43:4,ordinary?8:1)
    assert.equal(match.missing.count+match.extra.count+match.lost.length+match.gained.length,0)
    return {direct:true}
  }
  const [x,y]=line.split('\t',2).map(Number)
  const move=e.jts.geom.util.AffineTransformation.translationInstance
  const projection=move(x,y).transform(fine)
  const error=()=>{
    const v=new e.jts.operation.valid.IsValidOp(projection).getValidationError()
    return v?[v.getErrorType(),v.getCoordinate().getX()-x,v.getCoordinate().getY()-y]:null
  }
  const trace={fine:signature(fine),projectionError:error()}
  if(r.seed===357386){
    const nearby=geom=>{
      const xy=geom.toFloat64Array(),points=[]
      for(let i=0;i<xy.length;i+=2)
        if(Math.hypot(xy[i]-90,xy[i+1]-100)<2)points.push([xy[i],xy[i+1]])
      return points
    }
    trace.cutNearContact=nearby(cut)
    trace.fineNearContact=nearby(fine)
  }else{
    trace.moves=[]
    for(let component=0;component<g.getNumGeometries();component++){
      const poly=g.getGeometryN(component)
      for(let index=-1;index<poly.getNumInteriorRing();index++){
        const ring=geom=>{
          const p=geom.getGeometryN(component)
          return index===-1?p.getExteriorRing():p.getInteriorRingN(index)
        }
        const seq=ring(projection).getCoordinateSequence(),source=ring(fine).toFloat64Array()
        const result=ring(g).toFloat64Array()
        assert.equal(source.length,result.length)
        for(let i=0;i<result.length;i+=2){
          const before=[seq.getX(i/2)-x,seq.getY(i/2)-y],after=[result[i]-x,result[i+1]-y]
          if(before.every((n,k)=>n===after[k]))continue
          const local=[source[i],source[i+1]]
          for(let k=0;k<2;k++){
            assert(after[k]===Math.floor(local[k]*4)/4 || after[k]===Math.ceil(local[k]*4)/4)
            seq.setOrdinate(i/2,k,result[i+k])
          }
          projection.geometryChanged()
          trace.moves.push({component,index,local,before,after,error:error()})
        }
      }
    }
    assert(projection.equalsExact(g))
  }
  return trace
}
for(const [name,options] of Object.entries(modes)){
  const e=await init(undefined,options)
  for(const [i,r] of report.entries()){
    // Replay the control with the same explicit node as on the JVM.
    const fixture=r.control?{inputs:lines[i].split('\t').slice(2).map(e.read)}:prepare(e,r.family,r.seed)
    const calls=[],overlay=e.robustOverlay
    e.robustOverlay=(...args)=>{
      const result=overlay(...args)
      calls.push(result)
      return result
    }
    const g=restore(e,fixture)
    e.robustOverlay=overlay
    assert(g.isValid())
    const holes=signature(g)
    assert.deepEqual(holes,r.expected.holes)
    r.outputs[name]={...stages(e,calls,lines[i],r,g),holes,areaError:Math.abs(g.getArea()-r.expected.area)}
  }
  // A real opening one world ULP away must stay open. On the other
  // side of the same exact edge the two holes remain separate.
  for(const sign of [-1,1]){
    const {rings}=triple('stars',357386)
    const vertex=rings[0][1][9]
    assert.deepEqual(vertex,[633,646])
    vertex[0]+=sign*2**-43
    const g=restore(e,{inputs:rings.map(p=>e.read(wkt(p)))})
    assert(g.isValid())
    assert.deepEqual(signature(g),[0,0,0,0,sign>0?4:5])
  }
}
writeFileSync(dir+'/contacts.json',JSON.stringify(report,null,2)+'\n')
console.log('Both contact cases, explicit node and one-ULP controls passed with default and robust settings')
