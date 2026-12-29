export interface Widget {
  type: string
  content?: string
  title?: string
  subtitle?: string
  icon?: string
  placeholder?: string
  model?: string
  value?: string | number | boolean
  enabled?: boolean
  children?: Widget[]
  options?: string[]
  callback?: number
  width?: string | number
  height?: string | number
  size?: number
  padding?: number
  paddingH?: number
  paddingV?: number
  align?: string
  color?: string
  background?: string
  scrollable?: boolean | string
  min?: number
  max?: number
  step?: number
}
export interface View {
  page?: Widget
  floating: { id: string; gravity: string; x?: number; y?: number; widget: Widget }[]
}
export interface Interaction { callback?: number; model?: string; value?: string | number | boolean }
export interface Task extends Interaction {
  kind: 'validate' | 'run' | 'interact' | 'close'
  session?: string
  source?: Record<string,string>
  file?: string
  context?: Record<string, any>
}
