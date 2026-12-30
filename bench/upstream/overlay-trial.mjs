import {basename} from 'node:path'
import {execFileSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {compileSuite} from './compile.mjs'
import {prepareCore} from './stock-core.mjs'
import {measure} from './overlay-run.mjs'

export async function compare(options){
  const {root,cp,classes,target}=options
  execFileSync('javac',['--release','17','-cp',cp,'-d',classes,'bench/upstream/OverlayTrial.java'])
  const {cases,output}=await prepareCore({...options,trial:'old'})
  const xml=compileSuite('xml',options)
  await measure(options,{cases,output,xml},{
    rounds:Number(process.env.JTS_TRIAL_ROUNDS??3),slow:process.env.JTS_TRIAL_SLOW??'both'
  })
  writeFileSync(target+'/latest.json',JSON.stringify({directory:basename(root)}))
}
