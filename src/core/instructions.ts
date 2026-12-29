export interface Instruction {
  id: string
  botId: string
  botName: string
  name: string
  desc: string
  type: number
  sort: number
  auth: number
  hintText: string
  defaultText: string
  form: string
}

export function normalizeInstruction(value: any): Instruction {
  return {
    id: String(value.id ?? value.commandId ?? ''),
    botId: String(value.botId ?? ''), botName: String(value.botName ?? ''),
    name: String(value.name ?? value.commandName ?? '').trim().replace(/^\//, ''),
    desc: String(value.desc ?? value.commandDescription ?? ''),
    type: Number(value.type ?? value.instructionType) || 1,
    sort: Number(value.sort) || 0, auth: Number(value.auth) || 0,
    hintText: String(value.hintText ?? ''), defaultText: String(value.defaultText ?? ''),
    form: String(value.form ?? value.customJson ?? value.botSettingsJson ?? ''),
  }
}

export function instructionId(value: string): bigint {
  if (!/^[1-9]\d{0,18}$/.test(value)) throw new Error('机器人指令 ID 无效')
  const id = BigInt(value)
  if (id > 9223372036854775807n) throw new Error('机器人指令 ID 无效')
  return id
}

export function typedInstruction(text: string, list: Instruction[]) {
  const match = /^\/([^\s/]+)(?:[ \t\u3000]+|(?=\r?\n)|$)/u.exec(text)
  if (!match) return
  const candidates = list.filter(item => item.name.toLowerCase() === match[1].toLowerCase())
  if (candidates.length > 1) throw new Error('有多个同名指令，请在指令面板选择对应的机器人')
  if (candidates.length === 1) return { item: candidates[0], argument: text.slice(match[0].length) }
}
