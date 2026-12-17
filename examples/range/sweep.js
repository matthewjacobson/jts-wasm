export async function sweep(iterations){
  const slider=document.getElementById('slider'),dot=document.getElementById('dot')
  const samples=[]
  for(let i=0;i<iterations;i++){
    const done=new Promise((resolve,reject)=>{
      const deadline=setTimeout(()=>reject(Error('Radius update timed out')),12000)
      const observer=new MutationObserver(()=>{
        if(dot.classList.contains('busy'))return
        clearTimeout(deadline)
        observer.disconnect()
        resolve()
      })
      observer.observe(dot,{attributes:true,attributeFilter:['class']})
    })
    const start=performance.now()
    slider.value=[50,150,250,350,450,550,650,750,850,950][i%10]
    slider.dispatchEvent(new Event('input'))
    await done
    const ms=performance.now()-start
    const workerMs=parseFloat(document.getElementById('status').textContent.split('·')[1])
    if(!Number.isFinite(workerMs))throw Error('Missing worker time')
    samples.push({ms,workerMs,count:document.getElementById('count').textContent,
      area:document.getElementById('area').textContent})
    if(!document.getElementById('toast').hidden)throw Error(document.getElementById('toast').textContent)
  }
  return samples
}
