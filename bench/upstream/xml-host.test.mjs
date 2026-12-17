import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

test('the test tokenizer reports markup and parse errors without resolving external content',t=>{
  const root=mkdtempSync(join(tmpdir(),'jts-xml-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  execFileSync('javac',['-d',root,'bench/upstream/XmlHost.java'])
  const parse=input=>execFileSync('java',['-cp',root,'XmlHost'],{input,encoding:'utf8'})
  const plain=parse('<p>text</p>')
  assert.equal(plain,'1:11:p1:01:44:text1:21:p1:8')
  assert.equal(parse('<!DOCTYPE p><p>text</p>'),'2:11'+plain)
  assert.equal(parse('<p>'),'1:0')
  const fixture=join(root,'fixture.txt')
  writeFileSync(fixture,'private fixture')
  const external=parse('<!DOCTYPE p [<!ENTITY example SYSTEM "'+pathToFileURL(fixture)+'">]><p>&example;</p>')
  assert.doesNotMatch(external,/private fixture/)
  assert.match(external,/^(1:0$|2:11.*1:9)/)
})
