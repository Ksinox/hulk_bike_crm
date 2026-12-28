// Снимок вложенного состава хранится отдельно от фактических движений.
// Один товар может понадобиться в нескольких ветках. Списание и округление
// себестоимости выполняются единожды по общему количеству товара.
function combinedKitPlan(q) {
  const { roots, jobs, shortage, partialBatch } = kitPlan(q)
  if (partialBatch) throw Error('Сначала выпустите мерный компонент отдельным документом.')
  if (shortage.size || !jobs.size) throw Error('Остатки изменились. Проверьте комплект заново.')
  const totals = new Map()
  const assembly = []
  function capture({ p, count, used, children }, parent) {
    if (!active().includes(p) || !validQty(p, count) || (used && !validQty(p, used)))
      throw Error('Проверьте компонент «' + p.name + '».')
    if (used) totals.set(p.id, roundQty((totals.get(p.id) || 0) + used))
    const index = assembly.push({ p: p.id, count, used, parent }) - 1
    for (const child of children) capture(child, index)
  }
  for (const root of roots) capture(root, -1)
  return { assembly, inputs: [...totals].map(([p, q]) => ({ p, q })) }
}

function checkCombinedKit(d) {
  try {
    const next = combinedKitPlan(d.lines[0].q)
    return (
      JSON.stringify(next.assembly) === JSON.stringify(d.assembly) &&
      next.inputs.length === d.lines.length - 1 &&
      next.inputs.every(({ p, q }, i) => p === d.lines[i + 1].p && q === d.lines[i + 1].q)
    )
  } catch {
    return false
  }
}

// Плоские строки с индексом родителя позволяют переносить длинную цепочку в копию.
function kitAssemblyTree(rows) {
  const roots = [],
    nodes = []
  for (const row of rows) {
    if (!row || !Number.isInteger(row.parent) || row.parent < -1 || row.parent >= nodes.length) return null
    const node = { p: row.p, count: row.count, used: row.used, children: [] }
    const branch = row.parent === -1 ? roots : nodes[row.parent].children
    branch.push(node)
    nodes.push(node)
  }
  return roots
}

// Проверяем архив независимо от сегодняшнего рецепта товара.
function validAssemblySnapshot(d, items) {
  if (
    d.k !== 'kit' ||
    !Array.isArray(d.assembly) ||
    !Array.isArray(d.recipe) ||
    !d.recipe.length ||
    !d.lines[0]?.output ||
    !d.lines[0].q
  )
    return false
  const totals = new Map()
  function check(nodes, path) {
    if (!Array.isArray(nodes) || path.size > 80) return false
    const peers = new Set()
    for (const node of nodes) {
      if (!node || !Number.isInteger(node.p) || !items[node.p] || path.has(node.p) || peers.has(node.p))
        return false
      peers.add(node.p)
      if (
        !validQty(items[node.p], node.count) ||
        node.used > node.count ||
        (node.used !== 0 && !validQty(items[node.p], node.used)) ||
        !Array.isArray(node.children)
      )
        return false
      const requiresAssembly = node.used < node.count
      if (requiresAssembly !== !!node.children.length) return false
      if (node.used) totals.set(node.p, roundQty((totals.get(node.p) || 0) + node.used))
      if (node.children.length && !check(node.children, new Set([...path, node.p]))) return false
    }
    return true
  }
  const roots = kitAssemblyTree(d.assembly)
  if (
    !check(roots, new Set([d.lines[0].p])) ||
    roots.length !== d.recipe.length ||
    !d.recipe.every(
      (l, i) =>
        l &&
        l.p === roots[i].p &&
        validQty(items[l.p], l.q) &&
        roundQty(l.q * d.lines[0].q) === roots[i].count,
    )
  )
    return false
  for (const l of d.lines.slice(1)) {
    if (l.output || totals.get(l.p) !== l.q) return false
    totals.delete(l.p)
  }
  return !totals.size
}

function kitAssemblyDetails(d) {
  if (!d.assembly || !permit('kit')) return ''
  const hydrate = (n) => ({ ...n, p: product(n.p), children: n.children.map(hydrate) })
  return (
    '<details class="kitSnapshot"><summary>Состав сборки' +
    I('ChevronDown', 19) +
    '</summary><div>' +
    kitBranch(kitAssemblyTree(d.assembly).map(hydrate), 0, true) +
    '</div></details>'
  )
}
