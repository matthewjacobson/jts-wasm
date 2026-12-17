import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {jar,version,lock} from '../../tools/bindings.mjs'
import {compileSuite,fetchFile,verify} from './compile.mjs'

export const root = resolve('target/upstream')
mkdirSync(root, {recursive:true})
// Always run the oracle against the released Core jar, never the patched graph jar.
verify(jar, lock.jar)
const zip = fetchFile('upstream-jts.zip', 'https://codeload.github.com/locationtech/jts/zip/refs/tags/' + version,
  lock.tests)
const modules = 'jts-' + version + '/modules/'
export const core = resolve(root, modules, 'core/src/test')
export const tests = resolve(root, modules, 'tests/src')

export function dependencies(suite){
  return compileSuite(suite,{root,zip,modules,jar})
}
export { zip as archive }
