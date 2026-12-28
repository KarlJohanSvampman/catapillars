// node make-lists.js orders.xlsx   checks the spreadsheet and writes orders.json beside this file
import { readFile, writeFile } from 'node:fs/promises'
import { readSpreadsheet } from './spreadsheet.js'
import { PhraseBook } from './phrase-book.js'

const file = await readFile(process.argv[2])
const sheets = await readSpreadsheet(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
const lists = Object.fromEntries(['Commands', 'Quantifiers', 'Phrases', 'Words'].map(n => [n, (sheets[n] ?? []).filter(r => r.some(Boolean))]))
const book = new PhraseBook(sheets)
await writeFile(new URL('orders.json', import.meta.url), '{\n' + Object.entries(lists).map(([n, rows]) => `${JSON.stringify(n)}: [\n${rows.map(r => JSON.stringify(r)).join(',\n')}\n]`).join(',\n') + '\n}\n')
console.log(`${book.phrases.length} phrases, ${book.quantifiers.length} quantifiers, ${[...book.names.values()].flat().length} command names`)
for (const p of book.problems) console.log('Problem: ' + p)
