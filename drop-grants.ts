import { randomBytes } from 'node:crypto'
import { execFile } from 'node:child_process'
import { open, realpath, type FileHandle } from 'node:fs/promises'
import { win32 } from 'node:path'

const grants = new Map<string, { account: string; handle: FileHandle; size: number; timer: NodeJS.Timeout }>()
let prompting = false
export function localDrivePath(p: unknown): p is string {
  return typeof p === 'string' && /^[a-z]:\\/i.test(p) && p.length < 1024 &&
    !/[\x00-\x1f/:*?"<>|\u202a-\u202e\u2066-\u2069]/.test(p.slice(2)) &&
    !p.slice(3).split('\\').some(s => /[. ]$|^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(s))
}
export function issue(account: string, handle: FileHandle, size: number) {
  const ticket = randomBytes(32).toString('hex')
  const timer = setTimeout(() => {
    grants.delete(ticket)
    void handle.close().catch(() => {})
  }, 300000).unref()
  grants.set(ticket, { account, handle, size, timer })
  return { ticket, size }
}
export function consume(account: string, ticket: string) {
  const grant = grants.get(ticket)
  if (!grant || grant.account !== account) throw new Error('文件授权已失效，请重新拖入')
  grants.delete(ticket)
  clearTimeout(grant.timer)
  return grant
}
export async function approveDrop(account: string, path: string) {
  if (process.platform !== 'win32' || !localDrivePath(path) || prompting || grants.size >= 64)
    throw new Error('请从本地磁盘选择文件，或稍后重试')
  prompting = true
  try {
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$p=$env:YH_DROP',
      'if ([IO.DriveInfo]::new($p.Substring(0,3)).DriveType -notin @("Fixed","Removable")) {exit 1}',
      '$part=$p.Substring(0,3)',
      'foreach ($s in $p.Substring(3).Split([char]92)) { $part=[IO.Path]::Combine($part,$s); if ([IO.File]::GetAttributes($part) -band [IO.FileAttributes]::ReparsePoint) {exit 1} }',
      'if ([Windows.Forms.MessageBox]::Show($p,"云湖 · 允许读取此附件？","YesNo","Question","Button2") -ne "Yes") {exit 1}'
    ].join(';')
    await new Promise<void>((resolve, reject) => execFile(
      win32.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NonInteractive','-STA','-Command',"$ErrorActionPreference='Stop';"+script],
      { windowsHide: true, timeout: 60000, env: { ...process.env, YH_DROP:path } },
      error => error ? reject(new Error('未授权读取，请重新拖入或使用附件按钮')) : resolve()))
    if ((await realpath(path)).toLowerCase() !== path.toLowerCase()) throw new Error('请直接选择原始文件')
    const handle = await open(path,'r')
    try {
      const info = await handle.stat()
      if (!info.isFile()) throw new Error('请选择普通文件')
      return issue(account, handle, info.size)
    } catch (e) { await handle.close(); throw e }
  } finally { prompting = false }
}
