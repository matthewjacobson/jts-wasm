import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { jar, version, lock } from './bindings.mjs'

async function sources() {
  const filename = 'jts-core-' + version + '-sources.jar'
  const local = jar.replace(/\.jar$/, '-sources.jar')
  const path = process.env.JTS_SOURCES_JAR || (existsSync(local) ? local : resolve('target', filename))
  const url = 'https://repo.maven.apache.org/maven2/org/locationtech/jts/jts-core/' + version + '/' + filename
  const cached = existsSync(path)
  if (!cached && process.env.JTS_SOURCES_JAR) throw Error('Missing JTS_SOURCES_JAR: ' + path)
  let bytes
  if (cached) bytes = readFileSync(path)
  else {
    const response = await fetch(url)
    if (!response.ok) throw Error('Cannot fetch ' + url + ' (' + response.status + ')')
    bytes = Buffer.from(await response.arrayBuffer())
  }
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (digest !== lock.sources)
    throw Error('Unexpected JTS source archive checksum at ' + path)
  if (!cached) writeFileSync(path, bytes)
  return path
}

function lower(name) {
  return name.replace(/^[A-Z]+(?=[A-Z][a-z]|\d|$)|^[A-Z]/, s => s.toLowerCase())
}
function typeName(type) {
  const word = type.replace(/\[\]$/, '').split(/[.$]/).at(-1)
  return lower(word) + (type.endsWith('[]') ? 's' : '')
}
const abbreviations = {
  geom: 'geometry', geoms: 'geometries', coord: 'coordinate', coords: 'coordinates',
  pt: 'point', pts: 'points', env: 'envelope', pm: 'precisionModel', seq: 'sequence',
  geomFact: 'geometryFactory', geomFactory: 'geometryFactory', gf: 'geometryFactory',
  seg: 'segment', segs: 'segments', segIndex: 'segmentIndex', segStrings: 'segmentStrings',
  obj: 'object', tol: 'tolerance', is: 'inputStream', os: 'outputStream', srid: 'srid'
}
function parameter(name, type) {
  name = name.replace(/^_+/, '')
  const [,stem,number] = /^(.*?)(\d*)$/.exec(name)
  if (Object.hasOwn(abbreviations, stem)) return abbreviations[stem] + number
  if (/^[a-zA-Z]{1,2}$/.test(stem) && stem !== 'to' && type.includes('.') && type !== 'math.DD') {
    const suffix = /^[aAbB]$/.test(stem) ? stem.toUpperCase() : ''
    return typeName(type) + suffix + number
  }
  if (type === 'int' && stem === 'i') return 'index' + number
  if (type === 'int' && stem === 'n') return 'count' + number
  if (type === 'double' && /^[abdvp]$/.test(stem)) return 'value' + (/^[ab]$/.test(stem) ? stem.toUpperCase() : '') + number
  return lower(name)
}
// Java parameter names and lower-cased class names can be JS keywords.
const reserved=new Set(('arguments eval await break case catch class const continue debugger default delete do else '+
  'enum export extends false finally for function if implements import in instanceof interface let new null '+
  'package private protected public return static super switch this throw true try typeof var void while with yield').split(' '))
function rename(m, names) {
  const used = new Set()
  const fresh = name => {
    if(reserved.has(name))name+='Value'
    let result = name, i = 2
    while (used.has(result)) result = name + i++
    used.add(result)
    return result
  }
  const args = names.map((name,i) => fresh(parameter(name,m.params[i])))
  if (m.kind === 'instance') {
    const receiver = typeName(m.owner)
    args.unshift(fresh(used.has(receiver) ? 'self' : receiver))
  }
  return args
}

const decode = s => Buffer.from(s, 'base64').toString()
const split = s => s ? s.split(',') : []
const signature = m => m.owner + '.' + m.name + '(' + m.params.join(',') + ')'
const link = owner => 'https://locationtech.github.io/jts/javadoc/org/locationtech/jts/' +
  owner.replaceAll('.', '/').replaceAll('$','.') + '.html'

// JTS uses HTML and inline Java references. Normalize those to editor-friendly
// Markdown and convert block tags separately so parameter names stay aligned.
function markdown(text) {
  return text.replace(/\{@code\}/g,'the input').replace(/\{@(?:linkplain|link|line|code|literal|value)\s+([^{}]+)\}/gi, (_,s) => '`' + s.trim() + '`')
    .replace(/\{@inheritDoc\}/gi, '')
    .replace(/<a\s+href=["'](https?:[^"']+)["'][^>]*>(.*?)<\/a>/gis, '[$2]($1)')
    .replace(/<\/?(?:code|tt)>/gi, '`')
    .replace(/<\/?(?:b|strong)>/gi, '**').replace(/<\/?(?:i|em)>/gi, '*')
    .replace(/<\/?(?:p|br|hr|ul|ol|pre|h[1-6]|tr)\s*\/?>/gi, '\n\n')
    .replace(/<li>/gi, '\n\n- ').replace(/<\/?(?:li|a|td|table|th|sup|sub|blockquote|div)\b[^>]*>/gi, ' ')
    .replace(/&(?:lt|gt|amp|nbsp|quot);/g, s => ({'&lt;':'<','&gt;':'>','&amp;':'&','&nbsp;':' ','&quot;':'"'})[s])
    .replace(/\*\//g,'*\\/').replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim()
}

function comment(text, names, args, receiver, ref) {
  const [body, ...blocks] = ('\n' + text).split(/\n\s*@(?=[a-zA-Z])/)
  const lines = [markdown(body)]
  if (receiver) lines.push('@param ' + args[0] + ' - The ' + receiver + ' instance.')
  for (const block of blocks) {
    const [,tag, content] = /^(\w+)\s*([\s\S]*)$/.exec(block.trim()) ?? []
    if (!content) continue
    if (tag === 'param') {
      const [,key, description] = /^(\S+)\s*([\s\S]*)$/.exec(content)
      const i = names.indexOf(key)
      if (i >= 0 && description) lines.push('@param ' + args[i + Number(Boolean(receiver))] + ' - ' + markdown(description))
    } else if (tag === 'return' || tag === 'throws' || tag === 'throw' || tag === 'since') {
      lines.push('@' + ({return:'returns', throw:'throws'}[tag] ?? tag) + ' ' + markdown(content))
    }
  }
  lines.push('@see [JTS ' + version + '](' + ref + ')')
  return '/**\n' + lines.filter(Boolean).join('\n').split('\n').map(s => ' *' + (s ? ' ' + s : '')).join('\n') + '\n */'
}

export async function documentation(methods, root) {
  const archive = await sources()
  const data = execFileSync('java', ['-cp',jar,'tools/SourceDocs.java',archive],
    {encoding:'utf8',maxBuffer:16*1024*1024})
  const records = new Map(), classDocs = new Map(), notices = []
  for (const line of data.split(/\r?\n/)) {
    const [kind,key,names,body,origin,original] = line.split('\t')
    if (kind === 'notice') notices.push(key)
    if (kind === 'class') classDocs.set(key, decode(names))
    if (kind === 'method') records.set(key, { names:split(names), body:decode(body), origin, original:split(original) })
  }
  const declarations = new Map()
  let direct = 0, inherited = 0, parameters = 0
  for (const m of methods) {
    const record = records.get(signature(m))
    if (!record || record.names.length !== m.params.length) throw Error('Source mismatch: ' + signature(m))
    const { names, body, origin, original } = record
    const args = rename(m,names)
    if (body) origin ? inherited++ : direct++
    parameters += names.length
    m.sourceNames = names
    m.parameterNames = args
    m.documentation = body ? origin || m.owner : null
    const className = m.owner.split(/[.$]/).at(-1)
    const method = m.kind === 'new' ? className : m.name
    const anchor = method + '-' + m.params.map(t => {
      const qualified = t.includes('.') && !t.startsWith('java.') ? 'org.locationtech.jts.' + t : t
      return qualified.replaceAll('$','.').replaceAll('[]',':A')
    }).join('-') + '-'
    declarations.set(m, comment(body, original, args, m.kind === 'instance' ? className : null, link(m.owner) + '#' + anchor))
  }
  const classes = new Map()
  for (const owner of new Set(methods.map(m=>m.owner))) {
    const body = classDocs.get(owner)
    if (body) classes.set(owner, comment(body,[],[],null,link(owner)))
  }
  const report = { version, declarations: methods.length, parameters, direct, inherited,
    withoutMethodDoc: methods.length-direct-inherited, classDocs:classes.size }
  writeFileSync(resolve(root,'JTS-NOTICES.txt'), [
    'JTS Core binary and adapted Javadocs from JTS Core ' + version + ', including inherited comments.',
    'https://github.com/locationtech/jts', '', ...notices, '',
    readFileSync('tools/LICENSE_EDLv1.txt','utf8')
  ].join('\n'))
  return { declarations, classes, report, archive }
}
