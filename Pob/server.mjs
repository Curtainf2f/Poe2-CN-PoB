import {createServer} from 'node:http'
import {maxBytes,syncSnapshot} from './assistant/snapshot.ts'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {fetchPlan,WeGameError} from './wegame.mjs'
import {createMarket} from './market.mjs'
import {marketSession} from './marketSession.mjs'
import {createExchangeRates,createFilterPrices,readTradeLeagues} from './src/exchangeRates.ts'
import {filterPricePath} from './src/filterPrices.ts'
import {ratePath,hour} from './src/tradeRates.ts'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'

// 免安装包将服务放在 runtime/，供用户双击的两个入口保留在上一级。
const appRoot=new URL(process.argv.includes('--portable')?'../':'./',import.meta.url)

function startWatcher(){
  return spawn(fileURLToPath(new URL('装备解析器.exe',appRoot)),['--watch-gear'],
    {windowsHide:true,stdio:['pipe','pipe','ignore']})
}

function streamItems(res,watch){
  const child=watch()
  const lines=createInterface({input:child.stdout})
  res.writeHead(200,{'Content-Type':'application/x-ndjson', 'X-Content-Type-Options':'nosniff'})
  lines.on('line',line=>{
    if(!line)return res.write('{}\n')
    const item=Buffer.from(line,'base64').toString('utf8')
    if(item.length<=32768&&/^物品类别[ \t]*[:：].+\r?\n[ \t]*稀有度[ \t]*[:：]/.test(item)&&/^-{4,}\s*$/m.test(item))
      res.write(JSON.stringify({item})+'\n')
  })
  child.once('error',()=>res.end())
  child.once('close',()=>res.end())
  res.once('close',()=>{
    lines.close()
    child.kill()
  })
}

export function app(importRole=fetchPlan,vite=null,watch=startWatcher,sync=syncSnapshot,market=createMarket()){
  let leagues,expires=0,pending
  async function getLeagues(){
    if(Date.now()<expires)return leagues
    if(!pending)pending=readTradeLeagues()
      .then(names=>{
        leagues=names
        expires=Date.now()+hour
        return leagues
      }).finally(()=>{pending=undefined})
    return pending
  }
  const exchange=createExchangeRates(getLeagues)
  const filterPrices=createFilterPrices(exchange)
  const service=createServer(async(req,res)=>{
    const host='127.0.0.1:'+req.socket.localPort
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Frame-Options','DENY')
    function send(status,body,type='application/json'){
      const data=type==='application/json'?JSON.stringify(body):body
      res.writeHead(status,{'Content-Type':type,'Content-Length':Buffer.byteLength(data)})
      res.end(data)
    }
    if(req.headers.host!==host)return send(403,{})
    if(req.url==='/health'&&req.method==='GET')return send(200,'poe2-cn-pob','text/plain')
    if(!['/api/context','/api/wegame','/api/gear-stream','/api/trade-leagues','/api/trade',ratePath,filterPricePath].includes(req.url)){
      if(vite)return vite.middlewares(req,res)
      if(req.url!=='/'||req.method!=='GET')return send(404,{})
      try{return send(200,await readFile(new URL('装备解析器.html',appRoot)),'text/html; charset=utf-8')}
      catch{return send(500,'请运行 pnpm build 生成装备解析器。','text/plain; charset=utf-8')}
    }
    if(req.headers.origin!=='http://'+host)return send(403,{})
    if(req.method!=='POST')return send(405,{})
    if(req.headers['content-type']!=='application/json')return send(415,{})
    if(req.url==='/api/trade'){
      if(!(Number(req.headers['content-length'])<=32768))return send(413,{error:'市集请求过长。'})
      const controller=new AbortController()
      res.once('close',()=>controller.abort())
      try{
        const chunks=[]
        for await(const chunk of req)chunks.push(chunk)
        const [status,result]=await market(JSON.parse(Buffer.concat(chunks).toString('utf8')),controller.signal)
        if(!res.destroyed)send(status,result)
      }catch{if(!res.destroyed)send(400,{error:'市集请求格式错误。'})}
      return
    }
    if(req.url==='/api/trade-leagues'||req.url===ratePath||req.url===filterPricePath){
      if(Number(req.headers['content-length'])!==0)return send(400,{})
      try{
        if(req.url===filterPricePath)return send(200,await filterPrices())
        return send(200,req.url===ratePath?await exchange.get():{leagues:await getLeagues()})
      }catch{return send(502,{})}
    }
    if(req.url==='/api/context'){
      if(!(Number(req.headers['content-length'])<=maxBytes))return send(413,{})
      try{
        const chunks=[]
        for await(const chunk of req)chunks.push(chunk)
        sync(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        return send(200,{ok:true})
      }catch{return send(400,{ok:false})}
    }
    if(!(Number(req.headers['content-length'])<=1024))return send(413,{})
    if(req.url==='/api/gear-stream'){
      if(Number(req.headers['content-length'])!==0)return send(400,{})
      return streamItems(res,watch)
    }
    let link
    try{
      let raw=''
      for await(const chunk of req) raw+=chunk
      link=JSON.parse(raw).link
    }catch{return send(400,{error:'请求格式错误'})}
    try{send(200,await importRole(link))}
    catch(e){
      if(e.message==='请输入正确的 WeGame 分享链接')return send(400,{error:e.message})
      if(e instanceof WeGameError)return send(502,{error:e.message+'，请稍后重试。现有方案已保留。'})
      send(502,{error:'无法读取 WeGame 角色，请检查网络、分享链接和角色公开状态。现有方案已保留。'})
    }
  })
  service.once('close',exchange.close)
  return service
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const dev=process.argv.includes('--dev')
  const trayPort=process.argv.includes('--tray')&&process.argv.find(arg=>arg.startsWith('--port='))
  const port=dev?5173:trayPort?Number(trayPort.slice(7)):18742
  const vite=dev?await (await import('vite')).createServer({server:{middlewareMode:true}}):null
  // Package self-checks use a temporary tray port and must stay isolated.
  const store=trayPort&&port!==18742?undefined:marketSession()
  const server=app(fetchPlan,vite,startWatcher,syncSnapshot,createMarket(fetch,2200,store))
  if(process.argv.includes('--tray')){
    // The launcher owns the write end. Also stop if it unexpectedly disappears.
    process.stdin.once('end',()=>{
      server.close()
      server.closeAllConnections()
    })
    process.stdin.resume()
  }
  server.listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port+'/'))
}
