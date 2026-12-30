import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {executeXml} from './xml-runner.mjs'

const [root,trace,trial]=process.argv.slice(2)
const {init}=await import(pathToFileURL(root+'/consumer.mjs'))
const {jts}=trial==='ng'||trace==='ng'?await init({overlay:'ng'}):await init()
process.stdout.write(JSON.stringify(executeXml(JSON.parse(readFileSync(0)),jts,trace,!!trial)))
