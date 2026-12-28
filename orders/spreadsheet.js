// Reads the cells of an .xlsx file as text, without any library. An .xlsx file is a zip with one XML file for each sheet.

/** ArrayBuffer to { sheetName: [[cell, ...], ...] }. Blank cells are "". */
export async function readSpreadsheet(buffer) {
  const files = unzip(buffer)
  const open = async name => (files.has(name) ? await files.get(name)() : null)
  const workbook = await open('xl/workbook.xml'), links = await open('xl/_rels/workbook.xml.rels')
  if (!workbook || !links) throw new Error('This is not an .xlsx file.')

  const targets = new Map([...links.matchAll(/<(?:\w+:)?Relationship\b([^>]*)>/g)].map(m => [attribute(m[1], 'Id'), attribute(m[1], 'Target')]))
  const shared = elements((await open('xl/sharedStrings.xml')) ?? '', 'si').map(e => text(e.inner))
  const sheets = {}
  for (const m of workbook.matchAll(/<(?:\w+:)?sheet\b([^>]*)>/g)) {
    const target = targets.get(attribute(m[1], 'r:id') ?? attribute(m[1], '\\w+:id'))
    const xml = target && (await open(target.startsWith('/') ? target.slice(1) : 'xl/' + target))
    if (!xml) continue
    const rows = []
    for (const row of elements(xml, 'row')) {
      const at = Number(attribute(row.attributes, 'r') ?? rows.length + 1) - 1
      while (rows.length < at) rows.push([])
      const cells = []
      for (const cell of elements(row.inner, 'c')) {
        const place = attribute(cell.attributes, 'r')
        const column = place ? columnOf(place) : cells.length
        while (cells.length < column) cells.push('')
        const kind = attribute(cell.attributes, 't')
        const value = elements(cell.inner, 'v')[0]?.inner ?? ''
        cells.push(kind === 's' && value !== '' ? shared[Number(value)] ?? '' : kind === 'inlineStr' ? text(cell.inner) : plain(value))
      }
      rows.push(cells)
    }
    sheets[attribute(m[1], 'name').trim()] = rows
  }
  return sheets
}

const columnOf = place => [...place.match(/^[A-Z]+/i)[0].toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1

function attribute(attributes, name) {
  const m = attributes.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`))
  return m ? plain(m[1] ?? m[2]) : null
}

function elements(xml, name) {
  const pattern = new RegExp(`<(?:\\w+:)?${name}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, 'g')
  return [...xml.matchAll(pattern)].map(m => ({ attributes: m[1], inner: m[2] ?? '' }))
}

const text = xml => elements(xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, ''), 't').map(t => plain(t.inner)).join('')

const plain = s => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (_, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    : { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[e.toLowerCase()])

/** File name to a function that gives the file's text. */
function unzip(buffer) {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer), files = new Map()
  let end = buffer.byteLength - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('This is not an .xlsx file.')
  let at = view.getUint32(end + 16, true)
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true), more = view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    const start = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength))
    files.set(name, async () => {
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true)
      const packed = bytes.subarray(from, from + size)
      if (method === 0) return new TextDecoder().decode(packed)
      if (method !== 8) throw new Error('The .xlsx file is packed in an unknown way.')
      return new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
    })
    at += 46 + nameLength + more
  }
  return files
}
