window.addEventListener('message',e=>{
  if(e.origin===location.origin && e.source===window.opener && e.data==='yh-call-close')window.close()
})
