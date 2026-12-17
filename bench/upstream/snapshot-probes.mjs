// Follow-up probes only. No exceptions, aliases or adapters in the generator.
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {verify} from './compile.mjs'
import {releases} from '../../tools/upstream-release.mjs'

const read=file=>JSON.parse(readFileSync(file))
const snapshot=read('target/jts-snapshot/latest.json')
const scratch=mkdtempSync(resolve('target/jts-snapshot/installed-'))
const output={clone:[],examples:{},aliases:{}}
for(const {version,work='.'} of [...releases,snapshot]){
  const dir=resolve(work,'target/jts-build',version)
  const {file,sha256,jar}=read(dir+'/report.json')
  const core=resolve(work,'target/jts-cache','jts-core-'+version+'.jar')
  verify(dir+'/'+file,sha256)
  verify(core,jar)
  const cwd=mkdtempSync(scratch+'/consumer-')
  writeFileSync(cwd+'/package.json','{"private":true,"type":"module"}')
  writeFileSync(cwd+'/main.mjs',"export {init} from 'jts-wasm'\n")
  execFileSync('npm',['install','--offline','--ignore-scripts','--no-audit','--no-fund','--no-save',
    '--cache',resolve('target/npm-cache'),dir+'/'+file],{cwd})
  const {init}=await import(pathToFileURL(cwd+'/main.mjs'))
  const {jts,read:wkt}=await init()
  const {Coordinate,CoordinateList}=jts.geom
  const list=new CoordinateList()
  for(let i=0;i<3;i++)list.add(new Coordinate(i,i+10),false)
  const oracle=(...args)=>JSON.parse(execFileSync('java',['-cp',core,'bench/upstream/CloneOracle.java',...args]))
  const jvmXY=oracle()
  const jvmLength=jvmXY.length/2
  const row={version,sha256,jvmLength,jvmSharedIndices:oracle('--sharing')}
  try{
    const copy=list.clone()
    row.subtype=copy instanceof CoordinateList
    row.wasmLength=jts.values.size(copy)
    row.coordinatesMatch=JSON.stringify(copy.toCoordinateArray().flatMap(p=>[p.x,p.y]))===JSON.stringify(jvmXY)
    copy.getCoordinate(0).x=42
    row.independentFirstCoordinate=list.getCoordinate(0).x===0
    // Wrappers are recreated on access. Observe Java identity by mutation.
    for(let i=0;i<3;i++)list.getCoordinate(i).x=100+i
    row.wasmSharedIndices=copy.toCoordinateArray().flatMap((p,i)=>p.x>=100?[i]:[])
  }
  catch(e){row.error=String(e)}
  output.clone.push(row)
  if(version!=='1.20.0'&&version!==snapshot.version)continue
  const triangle=wkt('POLYGON ((0 0,0 4,4 0,0 0))')
  const {LargestEmptyCircle:Empty,MaximumInscribedCircle:Inscribed}=jts.algorithm.construct
  const {IndexedFacetDistance:Distance}=jts.operation.distance
  const Hausdorff=jts.algorithm.distance.DiscreteHausdorffDistance
  const a=wkt('POINT (0 0)'),b=wkt('POINT (3 4)')
  const index=new Distance(a)
  const Matrix=jts.geom.IntersectionMatrix
  const matrix=new Matrix('012012012')
  const checks={
    orientedDistance:()=>Hausdorff.orientedDistance(new Hausdorff(a,b))===5,
    transpose:()=>Matrix.transpose(matrix).toString()==='000111222',
    distance1:()=>Distance.distance1(index,b)===5,
    distance2:()=>Distance.distance2(a,b)===5,
    emptyConstructor:()=>Empty.newInstance(a,triangle,0.1) instanceof Empty,
    inscribedConstructor:()=>Inscribed.newInstance(triangle,0.1) instanceof Inscribed,
    getCenter2:()=>Empty.getCenter2(triangle,0.1).equalsExact(Empty.getCenter(triangle,0.1)),
    isValid:()=>jts.coverage.CoverageValidator.isValid([triangle])===true
  }
  if(version===snapshot.version)Object.assign(checks,{
    coordinate:()=>Distance.distance1_Coordinate(index,new Coordinate(3,4))===5,
    natural:()=>index.distance(new Coordinate(3,4))===5&&index.distance(b)===5,
    explicit:()=>Hausdorff.orientedDistance0(new Hausdorff(a,b))===5
  })
  const outcomes=output.aliases[version]={}
  for(const [name,test] of Object.entries(checks)){
    try{outcomes[name]=test()}catch(e){outcomes[name]=String(e)}
  }
  if(version!==snapshot.version)continue
  const tests={
    minimumTriangle:()=>new jts.algorithm.MinimumBoundingTriangle(triangle).getTriangle().getArea()===8,
    hausdorff:()=>jts.algorithm.distance.DirectedHausdorffDistance.distance(wkt('POINT (0 0)'),wkt('POINT (3 4)'))===5,
    locator:()=>new jts.algorithm.locate.IndexedPointInPolygonsLocator(triangle).locate(new Coordinate(1,1))===jts.geom.Location.INTERIOR,
    cleaner:()=>jts.coverage.CoverageCleaner.clean([triangle],0,0)[0].getArea()===8,
    location:()=>new jts.operation.distance.CoordinateSequenceLocation(triangle.getExteriorRing().getCoordinateSequence(),1,new Coordinate(0,4)).getIndex()===1,
    bezier:()=>jts.values.cubicBezierCurve(wkt('LINESTRING (0 0,1 1,2 0)'),0.5).getControlPoints().getNumPoints()>0
  }
  for(const [name,test] of Object.entries(tests)){
    try{output.examples[name]=test()}catch(e){output.examples[name]=String(e)}
  }
}
console.log(output)
writeFileSync('target/jts-snapshot/probes.json',JSON.stringify(output,null,2)+'\n')
assert(Object.values(output.examples).every(result=>result===true))
assert(Object.values(output.aliases).every(row=>Object.values(row).every(result=>result===true)))
assert(output.clone.every(r=>!r.error&&r.subtype&&r.jvmLength===r.wasmLength&&r.coordinatesMatch&&r.independentFirstCoordinate))
for(const row of output.clone)assert.deepEqual(row.wasmSharedIndices,row.jvmSharedIndices,row.version)
