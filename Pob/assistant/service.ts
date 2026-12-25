import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {z} from 'zod'
import {serviceControl} from '../serviceControl.ts'
import {replaceFile} from './snapshot.ts'
import {tool} from './common.ts'

type Control=ReturnType<typeof serviceControl>
async function instance({origin,project}:Control,signal:AbortSignal,restarting=false){
  try{
    const response=await fetch(origin+'/health',{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(2000)])})
    if(!response.ok||await response.text()!=='poe2-cn-pob')throw Error('服务端口被其他程序占用，已保留原进程。')
    const id=response.headers.get('x-pob-instance')
    if(!z.uuid().safeParse(id).success)throw Error('当前服务尚未支持助手重启，请先切换到新版服务。')
    if(response.headers.get('x-pob-project')!==project)throw Error('端口由另一份 PoB 占用，未重启。')
    return id!
  }catch(e){
    signal.throwIfAborted()
    const code=e instanceof TypeError?(e.cause as NodeJS.ErrnoException)?.code:undefined
    // The outgoing worker closes active sockets. Retry a lost health probe
    // only after requesting replacement, never treat a reset as a free port.
    if(code==='ECONNREFUSED'||restarting&&(code==='ECONNRESET'||code==='UND_ERR_SOCKET'))return
    throw e
  }
}

async function startLocal(){
  const cwd=fileURLToPath(new URL('../',import.meta.url))
  const launcher=fileURLToPath(new URL('../装备解析器.exe',import.meta.url))
  const tray=process.platform==='win32'&&existsSync(launcher)
  const child=spawn(tray?launcher:process.execPath,tray?['--background']:['server.mjs'],
    {cwd,windowsHide:true,detached:true,stdio:'ignore'})
  await new Promise<void>((resolve,reject)=>{
    child.once('error',reject)
    child.once('spawn',()=>{child.unref();resolve()})
  })
}

// Neither a PID, a URL nor a command can be supplied through the tool.
export async function restartLocal(control:Control,signal:AbortSignal){
  const previous=await instance(control,signal)
  signal.throwIfAborted()
  if(previous)replaceFile(control.path,previous,()=>signal.throwIfAborted())
  else await startLocal()
  const deadline=Date.now()+30000
  while(Date.now()<deadline){
    await delay(200,undefined,{signal})
    const current=await instance(control,signal,!!previous)
    if(current&&current!==previous)return {action:previous?'restarted':'started',healthy:true,url:control.origin+'/'}
  }
  throw Error('30 秒内未确认新版服务就绪，请检查服务日志。')
}
export const restartService=tool('重启本项目 18742 端口的本机服务，未运行时启动。会中断现有请求并清除分页和传送入口，保留存档及已加密的会话。',{},
  (_,signal=new AbortController().signal)=>restartLocal(serviceControl(),signal))
