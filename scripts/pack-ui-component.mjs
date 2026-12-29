#!/usr/bin/env node
/** node scripts/pack-ui-component.mjs examples/ui/quick-note output.zip */
import { readdir, readFile, writeFile, stat } from 'node:fs/promises'
import { resolve, join, relative } from 'node:path'
import { zipSync } from 'fflate'
import { build } from 'esbuild'
const [input, output] = process.argv.slice(2)
if (!input || !output)
  throw new Error('用法：node scripts/pack-ui-component.mjs 组件目录 输出.zip')
const directory = resolve(input),
  entries = {}
async function visit(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (
      entry.name.startsWith('.') ||
      ['node_modules', 'target'].includes(entry.name)
    )
      continue
    const path = join(folder, entry.name)
    if (entry.isSymbolicLink()) throw new Error('不接受符号链接')
    if (entry.isDirectory()) {
      await visit(path)
      continue
    }
    const key = relative(directory, path).replaceAll('\\', '/')
    if ((await stat(path)).size > 4 * 1024 * 1024)
      throw new Error('资源超过 4MiB：' + key)
    const bytes = await readFile(path)
    entries[key] = new Uint8Array(bytes)
  }
}
await visit(directory)
if (!entries['manifest.json']) throw Error('缺少 manifest.json')
const compiled = await build({
  stdin: {
    contents: "export {importPackage} from './src/ui-system/packages.ts'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
})
const { importPackage } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(compiled.outputFiles[0].text).toString('base64')
)

const bytes = zipSync(entries, { level: 9 })
if (bytes.length > 8 * 1024 * 1024) throw new Error('ZIP 超过 8MiB')
await importPackage(new File([bytes], 'component.zip'))
await writeFile(resolve(output), bytes)
console.log(
  'PASS: ' +
    output +
    ' (' +
    Object.keys(entries).length +
    ' resources, ' +
    bytes.length +
    ' bytes)',
)
