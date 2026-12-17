import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {distribution} from './distribution.mjs'

const dir=resolve('target/experimental')
const docs=JSON.parse(readFileSync('target/native/documentation.json'))
distribution(dir,'target/native',docs.version,docs.declarations,{experimental:true})
execFileSync('npm',['pack','--offline','--ignore-scripts','--cache',resolve('target/npm-cache')],{cwd:dir,stdio:'inherit'})
