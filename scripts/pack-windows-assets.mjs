// Only run against the disposable NSIS staging directory.
import { readdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib'
import { join } from 'node:path'
const dir = join(process.argv[2], 'dist', 'assets')
let saved = 0
for (const name of readdirSync(dir)) {
  if (!/^[\w.-]+\.(js|css|wasm)$/.test(name)) continue
  const file = join(dir, name), data = readFileSync(file)
  if (data.length < 4096) continue
  const bytes = brotliCompressSync(data, {params:{[constants.BROTLI_PARAM_QUALITY]:11}})
  if (bytes.length >= data.length) continue
  if (!brotliDecompressSync(bytes).equals(data)) throw Error(name)
  writeFileSync(file + '.br', bytes)
  unlinkSync(file)
  saved += data.length - bytes.length
}
console.log('Frontend bytes saved:', saved)
