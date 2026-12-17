import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {delimiter} from 'node:path'
import {jar,version} from '../../tools/bindings.mjs'
import {init} from '../../target/native/index.js'
import {families,modes,sample,prepare,chain,rounds,operations,wkt} from './topology-cases.mjs'
import {oracle} from './topology-checks.mjs'

const seed=Number(process.env.JTS_SEED??527101),trials=Number(process.env.JTS_TRIALS??100)
assert(Number.isSafeInteger(trials)&&trials>0&&Number.isInteger(seed)&&seed>=0&&seed+trials<=2**32)
const adaptive=process.argv.includes('--adaptive')
const engines={}
for(const [name,options] of Object.entries(modes)) engines[name]=await init(undefined,options)
const report={node:process.version,version:JSON.parse(readFileSync('package.json')).version,
  wasmSHA256:createHash('sha256').update(readFileSync('target/native/target/wasm/jts.wasm')).digest('hex'),
  seed,trials,rounds,modes,adaptive,families:{},jts:version,java:execFileSync('java',['--version'],{encoding:'utf8'}).split('\n')[0]}

execFileSync('javac',['-cp',jar,'-d','target','bench/random/TopologyOracle.java'])
const stages=[...operations,...Array.from({length:rounds},(_,i)=>['cut'+(i+1),'restore'+(i+1)]).flat()]
function replay(fixtures) {
  const input=fixtures.map(f=>[f.scale??0,!!f.strict,wkt(f.a),wkt(f.b)].join('\t')).join('\n')+'\n'
  const lines=execFileSync('java',['-cp','target'+delimiter+jar,'TopologyOracle',String(rounds)],
    {input,encoding:'utf8',maxBuffer:96*1024*1024}).trimEnd().split(/\r?\n/)
  assert.equal(lines.length,fixtures.length)
  return lines.map(line=>{
    const tokens=line.split(' ')
    assert.equal(tokens.length,stages.length)
    return Object.fromEntries(stages.map((stage,i)=>[stage,tokens[i]]))
  })
}

function counters() {
  return {affected:0,errorTypes:{},outputs:0,errors:0,invalid:0,coverageMiss:0,areaMismatch:0,completed:0,empty:0,
    lostSliver:0,changedHoles:0,changedParts:0,
    jvm:{identical:0,normalized:0,different:0,bothThrew:0,bothSkipped:0,statusChanged:0,retries:0,retryEmpty:0},
    firstPass:{errors:0,invalid:0,coverageMiss:0,lostSliver:0},
    changedStructure:0,changedAfterFirst:0,maxRelativeDrift:0,examples:{}}
}

function run(engine,fixture,test,stats,reference,local=false) {
  const results=new Map()
  const pair=prepare(engine,fixture,local),{a,b,overlay}=pair
  assert(a.isValid() && b.isValid(),fixture.family+'/'+fixture.seed+' invalid input')
  assert(test(a,'restore').coverage,'source coverage')
  let first,stage,affected=false
  function issue(kind,detail) {
    stats[kind]++
    if(Object.hasOwn(stats.firstPass,kind)) {
      affected=true
      if(operations.includes(stage)) stats.firstPass[kind]++
    }
    stats.examples[kind]??={seed:fixture.seed,stage,detail}
  }
  function inspect(op,g,round) {
    stage=round?op+round:op
    results.set(stage,g)
    stats.outputs++
    if(g.isEmpty()) {
      stats.empty++
      // The leftmost point of A lies strictly to the left of translated B.
      // Interior probes alone cannot see these strips.
      if(fixture.family==='nearStars' && ['cut','difference','xor'].includes(op)) issue('lostSliver')
    }
    if(!g.isValid()) issue('invalid')
    const {coverage,areaExact,relativeDrift,parts,holes}=test(g,op)
    if(!coverage) issue('coverageMiss',{parts,holes})
    if(!areaExact) issue('areaMismatch')
    if(op==='restore') {
      if(round===1) first=g
      if(round===rounds) {
        stats.completed++
        if(parts!==1 || holes!==fixture.a.length-1) {
          affected=true
          issue('changedStructure',{parts,holes})
          if(parts!==1) stats.changedParts++
          if(holes!==fixture.a.length-1) stats.changedHoles++
        }
        if(!g.equalsNorm(first)) issue('changedAfterFirst')
        if(Math.abs(relativeDrift)>stats.maxRelativeDrift) {
          stats.maxRelativeDrift=Math.abs(relativeDrift)
          stats.examples.maxRelativeDrift={seed:fixture.seed,relativeDrift}
        }
      }
    }
  }
  function attempt(label,fn) {
    stage=label
    try { return fn() } catch(e) {
      const kind=e.message.match(/Robust overlay rejected|TopologyException|Ring edge missing|unable to assign|found null|non-noded intersection|mixed-dimension|side location conflict/i)?.[0]
      if(!kind || e instanceof WebAssembly.RuntimeError) throw e
      stats.errorTypes[kind]=(stats.errorTypes[kind]??0)+1
      results.set(stage,null)
      issue('errors',e.message.slice(0,180))
    }
  }
  let intersection
  for(const [i,op] of operations.entries()) {
    const g=attempt(op,()=>overlay(a,b,i+1))
    if(g===undefined) continue
    inspect(op,g)
    if(i===0) intersection=g
  }
  if(intersection) chain(pair,intersection,inspect,attempt)
  for(const stage of stages) {
    const g=results.get(stage),ref=reference[stage],counts=stats.jvm
    if(ref==='-' && g===undefined) counts.bothSkipped++
    else if(ref.startsWith('!') && g===null) counts.bothThrew++
    else if(!g || ref==='-' || ref.startsWith('!')) counts.statusChanged++
    else {
      if(ref.startsWith('~')) {
        counts.retries++
        if(g.isEmpty()) counts.retryEmpty++
      }
      const bytes=Buffer.from(ref.replace(/^~/,''),'base64')
      if(bytes.equals(g.toWKB())) counts.identical++
      else if(g.equalsNorm(engine.readWKB(bytes))) counts.normalized++
      else counts.different++
    }
  }
  if(affected) stats.affected++
  return affected
}

for(const family of process.env.JTS_FAMILY?.split(',')??Object.keys(families)) {
  const counts=report.families[family]={stock:counters(),all:counters()}
  if(adaptive) counts.adaptive=counters()
  const recovered=[],regressed=[]
  const allOnlySeeds=[]
  const paired={both:0,stockOnly:0,allOnly:0,neither:0}
  const fixtures=Array.from({length:trials},(_,i)=>sample(family,seed+i))
  const refs=replay(fixtures)
  for(const [i,fixture] of fixtures.entries()) {
    const test=oracle(fixture)
    const stock=run(engines.stock,fixture,test,counts.stock,refs[i])
    const all=run(engines.all,fixture,test,counts.all,refs[i])
    if(adaptive) {
      const problem=run(engines.all,fixture,test,counts.adaptive,refs[i],true)
      if(all && !problem) recovered.push(fixture.seed)
      if(!all && problem) regressed.push(fixture.seed)
    }
    if(!stock && all) allOnlySeeds.push(fixture.seed)
    paired[stock?(all?'both':'stockOnly'):(all?'allOnly':'neither')]++
  }
  for(const [mode,{examples,...stats}] of Object.entries(counts)) console.log(family,mode,JSON.stringify(stats))
  counts.affectedPairs=paired
  counts.allOnlySeeds=allOnlySeeds
  if(adaptive) counts.vsAll={recovered,regressed}
}
writeFileSync(adaptive?'target/adaptive.json':'target/topology.json',JSON.stringify(report,null,2)+'\n')

// A flagged chain is a diagnostic, including known behavior shared with
// upstream. Fail on new discrepancies in the pinned runs and enforce the
// independent exact checks for every seed.
const baseline=trials===100 && ({527101:'main',781901:'holdout'})[seed]
const pinned=adaptive && baseline && JSON.parse(readFileSync('results/adaptive/adaptive-'+baseline+'.json'))
const previous=baseline && JSON.parse(readFileSync('results/topology/topology-'+baseline+'.json'))
for(const [family,{stock,all,allOnlySeeds}] of Object.entries(report.families)) {
  assert.equal(all.areaMismatch,0,family+' exact areas')
  if(families[family].comb) {
    assert.equal(all.affected,0,family+' cell coverage and topology')
    assert.equal(all.maxRelativeDrift,0,family+' restored area')
    assert.equal(all.outputs,trials*stages.length)
  }
  if(adaptive) {
    const current=report.families[family].adaptive
    assert.equal(current.areaMismatch,0,family+' adaptive areas')
    assert.equal(current.invalid,0,family+' adaptive validity')
    if(families[family].comb) assert.equal(current.affected,0,family+' adaptive cells')
    if(pinned) {
      const before=pinned.families[family]
      assert.equal(current.outputs,trials*stages.length,family+' adaptive outputs')
      for(const key of ['errors','coverageMiss','lostSliver','changedStructure','changedHoles','changedParts'])
        assert(current[key]<=before.adaptive[key],family+' adaptive regression in '+key)
      for(const value of report.families[family].vsAll.regressed)
        assert(before.vsAll.regressed.includes(value),family+' new adaptive issue '+value)
    }
  }
  if(!previous?.families[family]) continue
  const before=previous.families[family]
  for(const [mode,now] of Object.entries({stock,all})) {
    for(const metric of ['affected','errors','invalid','coverageMiss','lostSliver','changedStructure','changedHoles']) {
      assert(now[metric]<=before[mode][metric],family+' '+mode+' regression in '+metric)
    }
    for(const metric of Object.keys(now.firstPass))
      assert(now.firstPass[metric]<=before[mode].firstPass[metric],family+' '+mode+' first pass '+metric)
  }
  assert(stock.jvm.statusChanged<=before.stock.jvm.statusChanged && stock.jvm.different<=before.stock.jvm.different,
    family+' JVM parity')
  for(const value of allOnlySeeds) assert(before.allOnlySeeds.includes(value),family+' new all-only issue '+value)
}
