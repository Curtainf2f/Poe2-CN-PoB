import {useEffect,useState} from 'react'
import GearWorker from './gear.worker?worker&inline'
import {calculate,type Job,type Input,type Output} from './gearCalculations'

// One inline worker for the local service, static page and single-file build.
// Keep the queue here so obsolete requests can be skipped before copying data.
let worker:Worker|undefined
let available=typeof Worker!=='undefined'
let queue=Promise.resolve()
function dispatch<K extends Job>(job:K,input:Input<K>){
  return new Promise<Output<K>>((resolve,reject)=>{
    const fallback=()=>{
      worker?.terminate()
      worker=undefined
      available=false
      try{resolve(calculate(job,input))}catch(e){reject(e)}
    }
    if(!available)return fallback()
    try{
      const channel=worker??=new GearWorker()
      channel.onmessage=({data})=>{
        channel.onmessage=channel.onerror=channel.onmessageerror=null
        if(data.failed)reject(Error('试算失败，请检查方案和连招。'))
        else resolve(data.value)
      }
      channel.onerror=channel.onmessageerror=fallback
      channel.postMessage({job,input})
    }catch{fallback()}
  })
}
export function runCalculation<K extends Job>(job:K,input:Input<K>,signal?:AbortSignal){
  const result=queue.then(()=>{
    signal?.throwIfAborted()
    return dispatch(job,input)
  })
  queue=result.then(()=>{},()=>{})
  return result
}

export function useGearCalculation<K extends Job>(job:K,input:Input<K>){
  const [result,set]=useState<{input:Input<K>,value?:Output<K>,error?:string}>()
  useEffect(()=>{
    if(result?.input===input)return
    const controller=new AbortController()
    const {signal}=controller
    runCalculation(job,input,signal).then(value=>{
      if(!signal.aborted)set({input,value})
    }).catch(()=>{if(!signal.aborted)set({input,error:'试算失败，请检查方案和连招。'})})
    return ()=>controller.abort()
  },[job,input,result])
  return result?.input===input?result:undefined
}
