import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

import { release } from './upstream-release.mjs'
export const upstream = process.argv.find(a=>a.startsWith('--upstream='))?.split('=')[1]
export const version = upstream || readFileSync('pom.xml', 'utf8').match(/<artifactId>jts-core<\/artifactId>\s*<version>([^<]+)/)[1]
export const lock = upstream ? release(version) : JSON.parse(readFileSync('tools/jts-lock.json'))
if (version !== lock.version) throw Error('Review the JTS version and archive checksums in tools/jts-lock.json')
const cached=resolve('target/jts-cache/jts-core-'+version+'.jar')
export const jar = upstream ? cached : process.env.JTS_JAR ?? (existsSync(cached) ? cached :
  resolve(homedir(), '.m2/repository/org/locationtech/jts/jts-core', version, 'jts-core-' + version + '.jar'))

export function generator() {
  if (!existsSync(jar)) {
    // Bootstrap a new checkout from the committed generated sources.
    execFileSync('mvn', ['-B', '-ntp', 'compile'], { stdio: 'inherit' })
  }
  if (!existsSync(jar)) throw new Error('Set JTS_JAR to the JTS Core dependency from pom.xml')
  assert.equal(createHash('sha256').update(readFileSync(jar)).digest('hex'),lock.jar,'Unexpected JTS Core binary')
  const classes=upstream ? resolve('target/jts-build',version,'tools') : 'target/tools'
  mkdirSync(classes, { recursive: true })
  execFileSync('javac', ['-cp', jar, '-d', classes, 'tools/Generate.java'], { stdio: 'inherit' })
  function run(...args) {
    return execFileSync('java', ['-cp', classes + delimiter + jar, 'Generate', ...args], { encoding: 'utf8' })
  }
  const features = run().trim().split(/\r?\n/)
  function write(root, selected = features) {
    run(root, ...selected)
  }
  return { features, write, discover: () => run('--discover') }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { write, discover } = generator()
  if (process.argv.includes('--discover')) {
    const catalog = discover()
    writeFileSync('target/signatures.txt', catalog)
    console.log(catalog.trim().split(/\r?\n/).length, 'candidate signatures in target/signatures.txt')
  } else if (process.argv.includes('--check')) {
    const dir = 'target/check-bindings'
    write(dir)
    const file = 'src/main/java/poc/Bridge.java'
    assert.equal(readFileSync(file, 'utf8'), readFileSync(resolve(dir, file), 'utf8'),
      file + ' is stale. Run npm run build:curated and rebuild.')
  } else {
    write('target/curated')
    copyFileSync('target/curated/src/main/java/poc/Bridge.java','src/main/java/poc/Bridge.java')
  }
}
