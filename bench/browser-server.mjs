import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'

// Only explicitly provided, gzipped benchmark assets are reachable.
export async function startServer(assets,report) {
  const server = createServer((req,res)=>{
    if (report && req.method==='POST' && req.url===report.path) {
      if (req.headers.origin!=='http://127.0.0.1:'+server.address().port) return res.writeHead(403).end()
      let text=''
      req.setEncoding('utf8')
      req.on('data',chunk=>{
        text+=chunk
        if(text.length>256000) req.destroy()
      })
      req.on('end',()=>{
        try { report.receive(JSON.parse(text)); res.writeHead(204).end() }
        catch { res.writeHead(400).end() }
      })
      return
    }
    const asset = assets.get(req.url)
    if (!asset) return res.writeHead(404).end()
    res.writeHead(200,{
      'Content-Type':asset.type, 'Content-Encoding':'gzip', 'Content-Length':asset.data.length,
      'Cache-Control':req.url === '/' ? 'no-store' : 'public, max-age=3600',
      'Cross-Origin-Opener-Policy':'same-origin', 'Cross-Origin-Embedder-Policy':'require-corp'
    })
    res.end(asset.data)
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  const url = 'http://127.0.0.1:' + server.address().port
  return {server,url}
}

export async function rendererPid(browser) {
  const processes = await browser.newBrowserCDPSession()
  try {
    const {processInfo} = await processes.send('SystemInfo.getProcessInfo')
    const renderers = processInfo.filter(p=>p.type==='renderer')
    if (renderers.length !== 1) throw Error('Expected a single renderer for RSS')
    return renderers[0].id
  } finally {
    await processes.detach()
  }
}

export function rendererRSS(pid) {
  const rss = Number(execFileSync('ps',['-o','rss=','-p',String(pid)],{encoding:'utf8'})) * 1024
  if (!(rss>0)) throw Error('Missing renderer RSS')
  return rss
}
