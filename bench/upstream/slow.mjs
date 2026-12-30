import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {executeXml} from './xml-runner.mjs'

const {init}=await import(pathToFileURL(process.argv[2]+'/consumer.mjs'))
const {jts}=await init()
process.stdout.write(JSON.stringify(executeXml(JSON.parse(readFileSync(0)),jts,process.argv[3])))
