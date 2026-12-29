/** The desktop sidecar must release port 8902 on exit and when its parent pipe closes. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const host = '127.0.0.1'
const port = 8902
async function assertPortAvailable() {
  const listener = net.createServer()
  listener.listen(port, host)
  await once(listener, 'listening')
  listener.close()
  await once(listener, 'close')
}

const temp = await mkdtemp(join(tmpdir(), 'yh-port-'))
try {
  await assertPortAvailable()
  for (const parentExit of [false, true]) {
    const child = spawn(process.execPath, [resolve('src-tauri/resources/server-bundle.mjs')], {
      env: {
        ...process.env, HOST: host, PORT: String(port), HTTPS_PORT: '0',
        YH_ROOT: temp, YH_DATA_DIR: join(temp, 'data'), YH_DESKTOP_WATCH_PARENT: '1',
      },
      stdio: ['pipe', 'ignore', 'ignore'],
    })
    const ended = once(child, 'exit')
    const timer = AbortSignal.timeout(5000)
    try {
      let ready = false
      for (let i = 0; i < 100 && !ready; i++) {
        try { ready = (await fetch(`http://${host}:${port}/data/session`, { signal: timer })).ok }
        catch { await delay(40, undefined, { signal: timer }) }
      }
      assert.ok(ready, 'Sidecar failed to start')
      if (parentExit) child.stdin.end()
      else child.kill()
      await Promise.race([
        ended,
        delay(4500, undefined, { ref: false }).then(() => assert.fail('Sidecar did not exit')),
      ])
    } finally {
      if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await ended }
    }
    await assertPortAvailable()
  }
} finally { await rm(temp, { recursive: true, force: true }) }
console.log('PASS: production sidecar releases 8902 after either process termination or parent pipe EOF')
