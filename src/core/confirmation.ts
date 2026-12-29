export interface ConfirmationOptions { okText?: string; cancelText?: string; danger?: boolean }
export interface ConfirmationRequest extends ConfirmationOptions { title: string; message: string }

export function createConfirmation(state: { confirmReq: ConfirmationRequest | null }) {
  let resolve: ((ok: boolean) => void) | undefined
  return {
    confirm(title: string, message = '', options: ConfirmationOptions = {}) {
      resolve?.(false)
      state.confirmReq = { title, message, ...options }
      return new Promise<boolean>(done => { resolve = done })
    },
    resolveConfirm(ok: boolean) {
      state.confirmReq = null
      const done = resolve
      resolve = undefined
      done?.(ok)
    },
  }
}
