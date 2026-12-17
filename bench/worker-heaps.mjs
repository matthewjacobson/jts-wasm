// Diagnostic only. Read individual V8 isolates before and after a collection
// while the workers still exist. Never include these runs in timing results.
export async function workerHeaps(browser, size, collect=true) {
  const cdp = await browser.newBrowserCDPSession()
  try {
    const {targetInfos} = await cdp.send('Target.getTargets')
    const targets = targetInfos.filter(t=>t.type==='worker')
    if (targets.length !== size) throw Error('Missing worker targets')
    const heaps = []
    for (const {targetId} of targets) {
      const {sessionId} = await cdp.send('Target.attachToTarget',{targetId})
      let id = 0
      async function send(method) {
        id++
        const response = new Promise((resolve,reject)=>{
          cdp.on('Target.receivedMessageFromTarget',function receive(event){
            const {result,error,id:responseId} = JSON.parse(event.message)
            if (responseId!==id || event.sessionId!==sessionId) return
            cdp.off('Target.receivedMessageFromTarget',receive)
            if (error) reject(Error(error.message))
            else resolve(result)
          })
        })
        await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method})})
        return response
      }
      const before = await send('Runtime.getHeapUsage')
      let after
      if (collect) {
        await send('HeapProfiler.collectGarbage')
        after = await send('Runtime.getHeapUsage')
      }
      heaps.push({before,after})
      await cdp.send('Target.detachFromTarget',{sessionId})
    }
    return heaps
  } finally { await cdp.detach() }
}
