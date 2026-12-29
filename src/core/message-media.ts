import {build, fBytes, fNum, fStr} from './pb'

export interface UploadReceipt {
  key: string
  hash: string
  mime: string
  size: number
  suffix: string
}

export function uploadReceipt(file: File, kind: 'image'|'video', key: string, hash: string): UploadReceipt {
  const suffix = /\.([a-z0-9]{1,12})$/i.exec(key)?.[1]?.toLowerCase() || ''
  const types: Record<string,string> = {jpg:'jpeg',mov:'quicktime',m4v:'mp4',mkv:'x-matroska',avi:'x-msvideo'}
  const mime = file.type.startsWith(kind+'/') ? file.type : suffix ? kind+'/'+(types[suffix] || suffix) : ''
  return {key,hash,mime,size:file.size,suffix}
}

// Outer MsgSendRequest.media_info is independent of Content.image_name (also #9).
export function mediaField(receipt: UploadReceipt, key: string, width?: number, height?: number) {
  if (!key || receipt.key !== key || !Number.isSafeInteger(receipt.size) || receipt.size <= 0)
    throw new Error('附件与上传回执不匹配，请重新上传')
  const dimension = (field:number, n?:number) => n && Number.isSafeInteger(n) && n > 0 ? fNum(field,n) : undefined
  return fBytes(9, build(
    fStr(1,key), receipt.hash && fStr(2,receipt.hash), receipt.mime && fStr(3,receipt.mime),
    dimension(5,height), dimension(6,width), fNum(7,receipt.size), fStr(8,key),
    receipt.suffix && fStr(9,receipt.suffix)
  ))
}
