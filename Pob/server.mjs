import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdirSync,readFileSync,watch} from 'node:fs'
import {basename,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isMainThread,parentPort,Worker,workerData} from 'node:worker_threads'
import {serviceControl} from './serviceControl.ts'
import {marketSession} from './marketSession.mjs'
import {frequencyStore,marketLimits} from './marketLimits.mjs'

const entry=process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)
const dev=process.argv.includes('--dev')
const tray=process.argv.includes('--tray')
const trayPort=tray&&process.argv.find(arg=>arg.startsWith('--port='))
const port=dev?5173:trayPort?Number(trayPort.slice(7)):18742
const control=serviceControl(port)
// Keep the existing app() import for embedded servers and tests. The host
// itself never imports the calculation engine, so each restart reloads it.
export const app=entry&&isMainThread&&!dev?undefined:(await import('./service.mjs')).app

async function serve(){
  const {createMarket,filterMarket}=await import('./market.mjs')
  const vite=dev?await (await import('vite')).createServer({server:{middlewareMode:true}}):null
  const store=trayPort&&port!==18742?undefined:marketSession()
  parentPort?.postMessage('prepared')
  const [state]=parentPort?await once(parentPort,'message'):[]
  const limits=marketLimits(undefined,state,frequencyStore(resolve(dirname(control.path),'frequency-'+port+'.txt')))
  const market=createMarket(fetch,undefined,store,limits)
  const background=filterMarket(market,resolve(dirname(control.path),'filter-'+port+'.json'),Date.now,limits.separateTradeQuotas,()=>server.getExchange())
  const server=app(undefined,vite,undefined,undefined,background.handle,resolve(dirname(control.path),'filter-prices-'+port+'.json'))
  if(!dev){
    const timer=setInterval(()=>background.tick().catch(()=>console.error('过滤器后台查价失败')),5000)
    timer.unref()
    server.once('close',()=>{clearInterval(timer);background.stop()})
  }
  if(parentPort){
    server.prependListener('request',(req,res)=>{
      if(req.url==='/health'){
        res.setHeader('X-PoB-Project',control.project)
        res.setHeader('X-PoB-Instance',workerData.instance)
      }
    })
    parentPort.once('message',()=>{
      server.close(()=>parentPort.postMessage(limits.snapshot()))
      server.closeAllConnections()
    })
  }
  server.listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port+'/'))
}

// The launcher keeps ownership of the same process and its stdin pipe.
// Only replace the HTTP worker, after the new modules have loaded successfully.
async function host(){
  let active,instance,busy=false
  async function start(){
    busy=true
    const id=randomUUID()
    const worker=new Worker(new URL(import.meta.url),{argv:process.argv.slice(2),workerData:{instance:id}})
    worker.on('error',e=>console.error(e))
    worker.once('exit',code=>{if(active===worker)process.exit(code||1)})
    try{
      await once(worker,'message')
      let state
      if(active){
        const old=active
        active=undefined
        old.postMessage('stop')
        ;[state]=await once(old,'message')
        await old.terminate()
      }
      active=worker
      instance=id
      worker.postMessage(state)
    }catch(error){
      await worker.terminate()
      if(!active)throw error
      console.error('新版加载失败，保留原服务。',error)
    }finally{busy=false}
  }
  if(tray){
    process.stdin.once('end',()=>process.exit(0))
    process.stdin.resume()
  }
  await start()
  try{
    const folder=dirname(control.path)
    mkdirSync(folder,{recursive:true,mode:0o700})
    watch(folder,(_,name)=>{
      if(busy||name!==basename(control.path))return
      let requested
      try{requested=readFileSync(control.path,'utf8')}catch{return}
      if(requested===instance)void start().catch(e=>{console.error(e);process.exit(1)})
    }).on('error',()=>console.error('无法监听本机重启请求。'))
  }catch{console.error('无法启用本机重启，请检查用户目录权限。')}
}
if(entry){
  if(isMainThread&&!dev)await host()
  else await serve()
}
