import {execFileSync} from 'node:child_process'
import {delimiter} from 'node:path'
import assert from 'node:assert/strict'
import {jar} from '../../tools/bindings.mjs'

export const names = ['analyze','cleanup','edit']

// Round-trip the JS numbers, bypassing engine-specific WKT formatting.
export function wkt({type,coordinates}) {
  const list = a => Array.isArray(a[0]) ? '('+a.map(list).join(',')+')' : a.join(' ')
  return type + ' ' + list(type==='Point' ? [coordinates] : coordinates)
}

export function verify(data, runs) {
  const input = data.parcels.map(p => ['parcel',p.id,wkt(p.geometry)])
  for (const name of names) data[name].forEach(({seed,center,geometry,line},i) =>
    input.push([name+i,seed ?? '-',wkt(center || geometry || line)]))
  input.push(['results'])
  const cases = new Map()
  for (const [id,run] of runs.entries()) {
    run.failures = []
    run.passed = {}
    for (const name of names) {
      run.passed[name] = 0
      assert.equal(run.result[name].length, data[name].length)
      run.result[name].forEach((row,i) => {
        const key = name+i
        const item = data[name][i]
        const fail = reason => run.failures.push({key,feature:item.id ?? data.parcels[item.seed].id,reason})
        if (row.error) return fail(row.error)
        const fields = [id,key,'']
        if (name==='analyze') {
          fields[2] = row.neighbors.join(',')
          for (const [parcel,g] of row.clips) fields.push(parcel,wkt(g))
        } else if (name==='cleanup') {
          fields[2] = row.valid
          fields.push('repair',wkt(row.repaired),'simplify',wkt(row.simplified),'grid',wkt(row.result))
        } else {
          if (row.pieces.length!==2) return fail('split count '+row.pieces.length)
          fields.push('cut',wkt(row.cut),'small',wkt(row.pieces[0]),'large',wkt(row.pieces[1]),'merged',wkt(row.merged))
        }
        input.push(fields)
        cases.set(id+'-'+key, reason => reason==='ok' ? run.passed[name]++ : fail(reason))
      })
    }
    delete run.result
  }
  const dir = 'target/migration'
  execFileSync('javac',['-cp',jar,'-d',dir,'examples/migration/MigrationOracle.java'])
  const output = execFileSync('java',['-cp',dir+delimiter+jar,'MigrationOracle'],{
    input:input.map(fields=>fields.join('\t')).join('\n')+'\n',encoding:'utf8',maxBuffer:16777216
  })
  for (const line of output.trimEnd().split(/\r?\n/)) {
    const [id,key,reason] = line.split('\t')
    const token = id+'-'+key
    cases.get(token)(reason)
    cases.delete(token)
  }
  assert.equal(cases.size,0)
}
