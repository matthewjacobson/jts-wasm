// Static migration inventory. Existence of a path or method name is a lead, never proof of parity.
import ts from 'typescript'
import {readdirSync} from 'node:fs'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {read,json} from '../../tools/reference/package.mjs'

const api = json(fileURLToPath(import.meta.resolve('jts-wasm/api.json')))
const types = new Set(api.filter(x=>x.kind==='type').map(x=>x.path))
const prefix = 'jsts/org/locationtech/jts/'
const dir = fileURLToPath(new URL('./node_modules/'+prefix,import.meta.url))
const pathOf = name => name.replace(/\.js$/,'').replaceAll('/','.')
const guidance = {
  'io.GeoJSONReader':'GeometryFactory.fromGeoJSON',
  'io.GeoJSONWriter':'geometry.toGeoJSON',
  'io.OL3Parser':'ol/format/GeoJSON with explicit projections',
  'index.strtree.STRtree':'engine.createSTRtree for geometry arrays and integer IDs',
  monkey:'remove prototype patch, use generated methods'
}
const modulePaths = readdirSync(dir,{recursive:true}).filter(path=>/(^|\/)[A-Z][^/]*\.js$/.test(path)).map(pathOf)
const unmatched = modulePaths.filter(path=>!types.has(path)).sort()
const methods = new Set(api.filter(x=>x.kind==='instance' && x.owner==='geom.Geometry').map(x=>x.name))
const patches = [...read(dir+'monkey.js').matchAll(/^Geometry\.prototype\.(\w+)\s*=/gm)].map(m=>m[1])
export function audit(files) {
  const imports = [], calls = []
  for (const file of files) {
    const src = ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest,true)
    function visit(node) {
      const line = src.getLineAndCharacterOfPosition(node.getStart()).line+1
      const dynamic = ts.isCallExpression(node) && ['require','import'].includes(node.expression.getText(src))
      const spec = dynamic ? node.arguments[0] : node.moduleSpecifier
      if (spec && ts.isStringLiteral(spec) && /^jsts(\/|$)/.test(spec.text)) {
        const path = spec.text.startsWith(prefix) ? pathOf(spec.text.slice(prefix.length)) : null
        const target = types.has(path) ? 'engine.jts.'+path : null
        const action = guidance[path] ?? target ?? 'review manually'
        imports.push({file,line,specifier:spec.text,target,action})
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const name = node.expression.name.text
        if (patches.includes(name) || methods.has(name)) calls.push({file,line,name,
          arity:node.arguments.length,geometryNameMatch:methods.has(name)})
      }
      ts.forEachChild(node,visit)
    }
    visit(src)
  }
  return {
    modules:{total:modulePaths.length,pathMatches:modulePaths.length-unmatched.length,unmatched},
    geometryPatches:{total:patches.length,unmatched:patches.filter(name=>!methods.has(name))},
    imports,possibleGeometryCalls:calls
  }
}

if (pathToFileURL(process.argv[1]).href===import.meta.url) {
  const files = process.argv.slice(2)
  console.log(JSON.stringify(audit(files.length ? files : ['examples/migration/jsts.js','examples/migration/workloads.js']),null,2))
}
