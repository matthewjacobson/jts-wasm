import {execFileSync} from 'node:child_process'
import {runtimeVersion} from './upstream-release.mjs'
import {readFileSync} from 'node:fs'

// Keep version-dependent calls statically typed in both consumer suites.
export function smokeFor(version,api){
  const has=owner=>api.some(m=>m.kind==='type'&&m.id==='type '+owner)
  const checker=api.some(m=>m.id.includes('simplify.ComponentJumpChecker'))
  const args='v.lineSegmentIndex(),v.lineSegmentIndex()'+(checker?',v.componentJumpChecker(v.listOfObjects([]))':'')
  const tolerance=api.some(m=>m.id==='instance simplify.TaggedLineStringSimplifier.setDistanceTolerance(double)')
  const cloneXY=JSON.parse(execFileSync('java',['-cp','target/jts-cache/jts-core-'+version+'.jar','bench/upstream/CloneOracle.java']))
  let extra=''
  if(api.some(m=>m.id==='instance shape.CubicBezierCurve.getControlPoints()'&&m.path))
    extra+="\nif(!v.cubicBezierCurve(bend,0.5).getControlPoints()?.getNumPoints())throw Error('Bezier controls')\n"
  if(['RandomPointsBuilder','RandomPointsInGridBuilder'].every(name=>
    api.some(m=>m.id==='instance shape.random.'+name+'.setRandom(java.util.Random)'&&m.path))){
    const seeds=['0','-1','9007199254740993']
    const xy=execFileSync('java',['-cp','target/jts-cache/jts-core-'+version+'.jar','bench/upstream/RandomOracle.java',...seeds],
      {encoding:'utf8'}).trim().split(/\r?\n/).map(line=>JSON.parse(line))
    extra+=`
const expectedRandom=${JSON.stringify(xy)}
for(const seed of [${seeds.map(n=>n+'n')}]){
  for(const builder of [new jts.shape.random.RandomPointsBuilder(),new jts.shape.random.RandomPointsInGridBuilder()]){
    builder.setRandom(v.random(seed))
    builder.setNumPoints(4)
    const xy=builder.getGeometry()?.getCoordinates()?.flatMap(p=>[p?.x,p?.y])
    if(JSON.stringify(xy)!==JSON.stringify(expectedRandom.shift()))throw Error('Seeded Random differs from JVM')
  }
}
`
  }
  return readFileSync('tools/upstream-smoke.mjs','utf8').replace('VERSION_HERE',runtimeVersion(version))
    .replace('CLONE_XY',JSON.stringify(cloneXY))
    .replace('// SIMPLIFIER_CASE','const simplifier=new TaggedLineStringSimplifier('+args+')'+(tolerance?'\nsimplifier.setDistanceTolerance(1)':''))
    .replace('// CURVE_CASE',has('shape.CubicBezierCurve')?`
const bend=read('LINESTRING (0 0,1 1,2 0)')
const curve=v.cubicBezierCurve(bend,0.5).getResult()
const expected=jts.shape.CubicBezierCurve.bezierCurve(bend,0.5)
if(!curve||!expected||curve.getNumPoints()<=3||!curve.equalsExact(expected))throw Error('Bezier result')`:'')+extra
}
