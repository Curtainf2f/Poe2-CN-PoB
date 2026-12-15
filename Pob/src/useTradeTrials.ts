import {useEffect,useLayoutEffect,useMemo,useState} from 'react'
import type {Input,Output} from './gearCalculations'
import {runCalculation} from './useGearCalculation'
import type {Listing} from './tradeListings'
import {allowedListings} from './tradeWeapons'

type Setup=Omit<Input<'trials'>,'items'>
type Trial=Output<'trials'>[number]

// Both the visible table and the next adaptive round may ask for a batch
// while it is in flight. Share the promise, not just the completed score.
function evaluator(setup:Setup){
  let lifetime=new AbortController()
  let previous=new WeakMap<Listing,Promise<Trial>>()
  function cancel(){
    lifetime.abort()
    lifetime=new AbortController()
    previous=new WeakMap()
  }
  async function evaluate(input:Listing[],probe=false,search?:AbortSignal){
    // Stopping a search retains already fetched items. A different setup
    // or leaving the page also invalidates queued trials for those items.
    const signal=probe&&search?search:lifetime.signal
    const items=probe?input:allowedListings(input,setup.rules)
    const cache=probe?new WeakMap<Listing,Promise<Trial>>():previous
    const fresh=items.filter(l=>!cache.has(l))
    for(let i=0;i<fresh.length;i+=10){
      const batch=fresh.slice(i,i+10)
      const result=runCalculation('trials',{...setup,items:batch,goal:probe?undefined:setup.goal},signal)
      batch.forEach((listing,index)=>{
        // Discovery uses object identity for its probes and top ten. Reattach
        // the original listing after the worker's structured clone.
        cache.set(listing,result.then(rows=>({...rows[index],listing}),e=>{
          cache.delete(listing)
          throw e
        }))
      })
    }
    return Promise.all(items.map(l=>cache.get(l)!))
  }
  return {evaluate,cancel}
}

export function useTradeTrials(setup:Setup,listings:Listing[]){
  const {evaluate,cancel}=useMemo(()=>evaluator(setup),[setup])
  useLayoutEffect(()=>cancel,[cancel])
  const [result,set]=useState<{evaluate:typeof evaluate,list:Listing[],trials:Trial[],failed?:boolean}>()
  useEffect(()=>{
    if(!listings.length){
      if(result)set(undefined)
      return
    }
    if(result?.list===listings&&result.evaluate===evaluate)return
    let current=true
    evaluate(listings).then(trials=>{
      if(current)set({evaluate,list:listings,trials})
    }).catch(()=>{if(current)set({evaluate,list:listings,trials:[],failed:true})})
    return ()=>{current=false}
  },[evaluate,listings,result])
  // Keep the current table visible as more results arrive, but never show
  // scores from a different setup or from a replaced search.
  const same=result?.evaluate===evaluate&&result.list.every((l,i)=>listings[i]===l)
  const pending=!!listings.length&&(!same||result.list!==listings)
  return {evaluate,cancel,pending,failed:same&&result.failed,trials:same?result.trials:[]}
}
