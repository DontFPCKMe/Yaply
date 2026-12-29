const key='yh.attachments.parallel'
export function uploadLimit(){
  const n=Number(localStorage.getItem(key))
  return Number.isInteger(n)&&n>=1&&n<=6?n:2
}
export function saveUploadLimit(n:number){
  if(Number.isInteger(n)&&n>=1&&n<=6)localStorage.setItem(key,String(n))
}
