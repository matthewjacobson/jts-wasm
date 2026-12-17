// One descriptor per exposed JTS type. The same ordered table drives Java
// runtime type identification, JS prototypes and TypeScript inheritance.
export function nativeBindings({ surface, owners: exposed, selected, bases, tree, groups, java, wrapper, dispatch, id, bulk }) {
  const owners = [...exposed]
    .sort((a,b) => bases.get(a).length - bases.get(b).length || a.localeCompare(b,'en'))
  const ids = new Map(owners.map((t,i) => [t,i]))
  const members = Object.groupBy(selected, m => m.owner)
  for(const owner of owners)members[owner]??=[]
  const iface = t => !bases.get(t).includes('java.lang.Object')
  const type = t => t === 'geom.Geometry' ? 'Geometry' :
    t === 'geom.prep.PreparedGeometry' ? 'PreparedGeometry' : 'Jts_' + id(t)
  const prototypes = new Map()
  const constructors = new Map()
  const rows = []
  const definitions = []
  const leaf = m => m.path.split('.').reduce((o,k) => o[k],tree)
  const indent = s => s.split('\n').map(line => '  ' + line).join('\n')

  for (const owner of owners) {
    const ancestors = bases.get(owner).filter(t => ids.has(t) && t !== owner)
      .sort((a,b) => ids.get(b) - ids.get(a))
    const parent = ancestors.find(t => !iface(t))
    const interfaces = ancestors.filter(t => iface(t))
    const own = members[owner].filter(m => m.kind === 'instance')
    const ctors = members[owner].filter(m => m.kind === 'new')
    const names = new Set(own.map(m => m.name))
    // JS has single inheritance. Install any additional interface methods
    // that are not already provided by the superclass.
    for (const t of interfaces) {
      for (const name of prototypes.get(t).keys()) {
        if (!prototypes.get(parent)?.has(name)) names.add(name)
      }
    }
    const methods = new Map(prototypes.get(parent))
    const entries = []
    for (const name of names) {
      const signatures = new Map()
      for (const t of [owner, ...ancestors]) {
        for (const m of groups[t + '.' + name] ?? []) {
          const sig = m.params.join(',')
          if (m.kind === 'instance' && !signatures.has(sig)) signatures.set(sig,m)
        }
      }
      const group = [...signatures.values()]
      methods.set(name,group)
      const path = owner + '.' + name
      // Reuse the static receiver-first dispatcher unless inherited overloads
      // or mixed static/instance names require a different set of candidates.
      if (groups[path]?.length === group.length && group.every(m => m.owner === owner))
        entries.push(JSON.stringify(name))
      else entries.push('[' + JSON.stringify(name) + ',' + (group.length === 1
        ? 'exports.' + leaf(group[0]).sym : dispatch.expression(path, group, leaf)) + ']')
    }
    prototypes.set(owner,methods)
    const single = ctors.length === 1 ? dispatch.expression(owner, ctors, leaf) : 'null'
    rows.push('[' + [JSON.stringify(owner), ids.get(parent) ?? -1, JSON.stringify(interfaces.map(t => ids.get(t))),
      Number(iface(owner)), '[' + entries.join(',') + ']', single].join(',') + ']')

    const signatures = own.map(m => {
      const { docs, declaration } = leaf(m)
      const comment = docs.replace(/^ \* @param \S+ - The \S+ instance\.\n/m,'')
      let args = declaration.replace(/^\([^,)]*(, )?/, '(')
      if (groups[owner + '.' + m.name].length > 1) args = args.replace(/: Int8Array(?=[,)])/g, ': Int8Array | Uint8Array')
      return indent(comment + '\n' + m.name + args)
    })
    const extra=surface?.members.get(owner)
    if(extra)signatures.push(...extra.instance.map(indent))
    const parents = [parent, ...interfaces].filter(Boolean).map(type)
    if (wrapper(owner) === 'Handle') {
      const tags = [owner, ...bases.get(owner).filter(t => t.startsWith('java.') && bases.has(t))]
      parents.push('JtsHandle<' + tags.map(t => JSON.stringify(t)).join(' | ') + '>')
    }
    if (bulk && owner === 'geom.GeometryFactory') parents.push('BulkGeometryFactory')
    const body = '{\n' + signatures.join('\n') + '\n}'
    definitions.push((owner === 'geom.Geometry' || owner === 'geom.prep.PreparedGeometry')
      ? 'export interface ' + type(owner) + ' ' + body
      : 'export type ' + type(owner) + ' = ' + [body,...parents].join(' & '))
    constructors.set(owner, [
      ...(extra?.static??[]),
      'readonly prototype: ' + type(owner),
      '[Symbol.hasInstance](value: unknown): value is ' + type(owner),
      ...ctors.map(m => leaf(m).docs + '\nnew ' + leaf(m).declaration)
    ].join('\n'))
  }

  function javaType(kind, field) {
    // More specific classes precede their bases, including implementations
    // returned through an interface. No reflective class names cross Wasm.
    const checks = owners.toReversed().filter(t => wrapper(t) === kind &&
      (members[t].some(m => m.kind !== 'static') || surface?.members.has(t)))
      .map(t => '        if (v instanceof ' + java(t) + ') return ' + ids.get(t) + ';')
    return `
    @JSExport public int __jtsType() {
        Object v = this.${field};
${checks.join('\n')}
        return -1;
    }
`
  }
  return { javaType, constructors, definitions:definitions.join('\n'), rows:'[\n' + rows.join(',\n') + '\n]' }
}
