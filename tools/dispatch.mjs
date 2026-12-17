// Only types needed by an overload set contribute a runtime instanceof test.
export function dispatcher({ bases, scalars, element, inputs, java, groups, wrapper, check }) {
  const tags = new Map()
  function tag(t) {
    if (scalars[t]) return t
    if (t.endsWith('[]')) return -tag(element(t))
    if (!tags.has(t)) tags.set(t, tags.size + 1)
    return tags.get(t)
  }
  function narrower(a, b) {
    if (a === b) return true
    if (a === 'int' && b === 'double') return true
    if (a.endsWith('[]') !== b.endsWith('[]')) return false
    return bases.get(element(a))?.includes(element(b)) ?? false
  }
  function aliases(tree) {
    for (const [name, group] of Object.entries(groups)) {
      if (group.length < 2 && group[0].path===name) continue
      const {owner, name: key} = group[0]
      const obj = owner.split('.').reduce((node, k) => node[k], tree)
      if (Object.hasOwn(obj, key)) throw Error('Overload collides with ' + name)
      const declarations = []
      const lookup = m => obj[m.path.split('.').at(-1)]
      if(group.length===1){
        obj[key]=lookup(group[0])
        continue
      }
      for (const m of group) {
        const leaf = lookup(m)
        declarations.push({ ...leaf, declaration: leaf.declaration.replaceAll(': Int8Array,', ': Int8Array | Uint8Array,')
          .replaceAll(': Int8Array)', ': Int8Array | Uint8Array)') })
      }
      obj[key] = { declarations, expression: expression(name, group, lookup) }
    }
  }
  function expression(name, group, lookup) {
    const args = group.map(inputs)
    const choices = group.map((m, i) => {
      const raw = m.path.split('.').at(-1)
      const leaf = lookup(m)
      const wins = []
      for (const [j, other] of args.entries()) {
        if (i !== j && args[i].length === other.length &&
            args[i].every((t,k) => narrower(t, other[k]))) wins.push(j)
      }
      return '[exports.' + leaf.sym + ',' + JSON.stringify(raw) + ',' +
        JSON.stringify(args[i].map(tag)) + ',' + JSON.stringify(wins) + ']'
    })
    return 'overload(' + JSON.stringify(name) + ',[' + choices.join(',') + '])'
  }
  function javaChecks(kind, field) {
    const cases = [...tags].filter(([t]) => wrapper(t) === kind)
      .map(([t, n]) => '            case ' + n + ' -> ' + (check?.(t) ?? 'value instanceof ' + java(t)) + ';')
    if (!cases.length) return ''
    return `
    @JSExport public boolean __jtsIs(int tag) {
        Object value = this.${field};
        return switch (tag) {
${cases.join('\n')}
            default -> false;
        };
    }
`
  }
  return { aliases, javaChecks, expression }
}
