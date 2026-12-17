import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {copyFileSync,cpSync,existsSync,readFileSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'

export function compileSnapshot(work,zip,commit){
  assert.match(commit,/^[0-9a-f]{40}$/)
  const sha=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
  const run=(command,args,opts={})=>execFileSync(command,args,{cwd:work,stdio:'inherit',...opts})
  const cache=work+'/target/jts-cache'
  const prefix='jts-'+commit+'/'
  assert.equal(execFileSync('unzip',['-z',zip],{encoding:'utf8'}).trim().split('\n').at(-1),commit,'ZIP revision mismatch')
  const pom=execFileSync('unzip',['-p',zip,prefix+'pom.xml'],{encoding:'utf8'})
  const version=pom.match(/<artifactId>jts<\/artifactId>\s*<version>(\d+\.\d+\.\d+-SNAPSHOT)<\/version>/)?.[1]
  assert(version,'Expected a JTS development snapshot')
  copyFileSync(zip,cache+'/tests-'+version+'.zip')
  // Compile the exact Java 8 Core sources, without invoking upstream build
  // plugins. Keep source paths and deterministic JAR timestamps for replays.
  const main=prefix+'modules/core/src/main/'
  run('jar',['xf',zip,main])
  const src=work+'/'+main+'java'
  const classes=work+'/classes'
  const files=readdirSync(src,{recursive:true}).filter(f=>f.endsWith('.java')).sort()
  assert(files.length)
  run('javac',['-proc:none','--release','8','-encoding','UTF-8','-nowarn','-d',classes,...files],{cwd:src})
  if(existsSync(work+'/'+main+'resources'))cpSync(work+'/'+main+'resources',classes,{recursive:true})
  const jar=cache+'/jts-core-'+version
  for(const [suffix,dir] of [['',classes],['-sources',src]]){
    const entries=readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile())
      .map(e=>resolve(e.parentPath,e.name).slice(dir.length+1)).sort()
    run('jar',['--create','--file',jar+suffix+'.jar','--date=2000-01-01T00:00:00Z',...entries],{cwd:dir})
  }
  const pin={version,commit,tag:commit,jar:sha(jar+'.jar'),sources:sha(jar+'-sources.jar'),tests:sha(zip)}
  return pin
}
