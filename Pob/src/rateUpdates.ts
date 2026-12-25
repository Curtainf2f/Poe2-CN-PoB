import {hour,retryDelay} from './tradeRates.ts'

// Share one pending read between the timer, returning to the tab and export.
// A sleeping tab may wake long after its deadline, so check the clock again.
export function followFeed<T extends {nextUpdate:number}>(signal:AbortSignal,read:(signal:AbortSignal)=>Promise<T>,
  publish:(data:T)=>void,onError?:()=>void){
  let value:T|undefined,pending:Promise<T|undefined>|undefined,timer:number|undefined,due=0
  function get():T|undefined|Promise<T|undefined>{
    if(pending)return pending
    if(signal.aborted||Date.now()<due)return value
    window.clearTimeout(timer)
    pending=read(signal).then(data=>{
      if(signal.aborted)return
      value=data
      publish(data)
      return data
    }).catch(()=>{
      if(!signal.aborted)onError?.()
      return undefined
    }).finally(()=>{
      pending=undefined
      if(signal.aborted)return
      const now=Date.now()
      due=value&&value.nextUpdate>now?Math.min(value.nextUpdate,now+hour):now+retryDelay
      timer=window.setTimeout(()=>{due=0;return get()},Math.max(1000,due-now))
    })
    return pending
  }
  const wake=()=>{if(!document.hidden)void get()}
  window.addEventListener('focus',wake)
  window.addEventListener('pageshow',wake)
  document.addEventListener('visibilitychange',wake)
  signal.addEventListener('abort',()=>{
    window.clearTimeout(timer)
    window.removeEventListener('focus',wake)
    window.removeEventListener('pageshow',wake)
    document.removeEventListener('visibilitychange',wake)
  },{once:true})
  void get()
  return get
}
