/** The same interaction checks against minified production assets and serialized sandbox bootstraps. */
import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
await build({configFile:false,plugins:[vue()],define:{__APP_VERSION__:JSON.stringify(JSON.parse(await readFile('package.json','utf8')).version)},build:{target:'es2022',outDir:'.qa-ui-production',emptyOutDir:true,rollupOptions:{input:'scripts/ui-fixture/index.html'}},logLevel:'warn'})
process.env.UI_SYSTEM_ROOT=resolve('.qa-ui-production')
await import('./test-ui-system.mjs')
