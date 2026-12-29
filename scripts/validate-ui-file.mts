import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { importPackage, checkedPackages } from '../src/ui-system/packages.ts'
import { validateScheme } from '../src/ui-system/schema.ts'
import { appearanceCss } from '../src/ui-system/appearance.ts'

const files = process.argv.slice(2)
if (!files.length) throw Error('请提供一个或多个独立 UI 包路径')
for (const path of files) {
  const raw = await importPackage(new File([new Uint8Array(readFileSync(path))], basename(path)))
  const scheme = raw.format === 'yh-ui-scheme' ? validateScheme(raw) : undefined
  const packages = checkedPackages(scheme ? raw.packages : [raw])
  checkedPackages(JSON.parse(JSON.stringify(packages)))
  const design = scheme?.design ?? packages[0]?.design
  const css = design ? appearanceCss(design, '.ui-test') : ''
  console.log('PASS', path, '包数', packages.length, '生成 CSS 字符数', css.length)
}
