// Diagnostic only. Release gates and their reviewed baselines stay independent.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {release,releases} from './upstream-release.mjs'
import {overlayReport} from '../bench/upstream/overlay-report.mjs'
import {verify} from '../bench/upstream/compile.mjs'

const {values}=parseArgs({options:{
  version:{type:'string'},offline:{type:'boolean'},rounds:{type:'string',default:'3'},
  slow:{type:'string',default:'both'},'reports-only':{type:'boolean'},strict:{type:'boolean'}
}})
const rounds=Number(values.rounds)
assert(Number.isSafeInteger(rounds)&&rounds>0,'Specify a positive number of paired rounds')
assert(['both','ng','none'].includes(values.slow),'Use --slow=both, --slow=ng or --slow=none')
const read=file=>JSON.parse(readFileSync(file))
for(const pin of values.version?[release(values.version)]:releases){
  const {version}=pin
  const target='target/overlay/'+version
  if(!values['reports-only'])execFileSync(process.execPath,['bench/upstream/stock.mjs',version,'overlay',
    ...values.offline?['--offline']:[]],{stdio:'inherit',env:{...process.env,
      JTS_TRIAL_ROUNDS:String(rounds),JTS_TRIAL_SLOW:values.slow}})
  const run=read(target+'/latest.json')
  const pkg=read('target/jts-build/'+version+'/report.json')
  assert.equal(pkg.version,version)
  assert.equal(pkg.jar,pin.jar)
  verify('target/jts-build/'+version+'/'+pkg.file,pkg.sha256)
  const report=overlayReport(name=>read(target+'/'+run.directory+'/'+name+'.json'),pkg,pin.tests,
    read('results/jts-tests/'+version+'.json'))
  writeFileSync(target+'/comparison.json',JSON.stringify(report,null,2)+'\n')
  console.log(version,report.rounds,'paired rounds',report.transitions,report.timing.regular)
  console.log('  Slow fixture modes',Object.keys(report.slow),'report',target+'/comparison.json')
  for(const d of report.divergences)console.warn('  JVM/Wasm',d.bothThrew?'exception details':'disagreement',d.trial,d.id)
  if(report.controlIssues.length||report.divergences.some(d=>values.strict||!d.bothThrew)){
    console.error(version,'Review the default baseline or cross-engine disagreements',report.controlIssues,report.divergences.length)
    process.exitCode=1
  }
}
