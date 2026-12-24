import {addCache} from './portableMarket'
import {usePreferences} from './usePreferences'
import {useEffect,useMemo,useState} from 'react'
import {searchCurrencies} from './tradePrices'
import {localService,staticLabel} from './runtime'
import {rateLeague,readExchange,resolveRates,type Exchange} from './tradeRates'

import type {RateEdit as Edits} from './savePreferences'
const beijing=(iso:string)=>new Date(Date.parse(iso)+8*3600000).toISOString().slice(5,16).replace('T',' ')

// Keep edits above the mode switch so a quote refresh or panel remount cannot
// overwrite them. An empty chaos field deliberately excludes chaos listings.
export function useTradeRates(league:string){
  const {archive,shared:{rates:overrides={}},change:save}=usePreferences()
  const [feed,update]=useState<Exchange>()
  const auto=localService&&league===rateLeague
  useEffect(()=>{
    if(!auto)return
    const controller=new AbortController()
    let timer:number
    async function refresh(){
      const data=await readExchange(controller.signal).catch(()=>undefined)
      if(!data||controller.signal.aborted)return
      addCache(archive,league,{rates:data})
      update(data)
      timer=window.setTimeout(refresh,Math.max(1000,data.nextUpdate-Date.now()))
    }
    void refresh()
    return ()=>{controller.abort();clearTimeout(timer)}
  },[auto,league,archive])
  const edit=overrides[league]??{}
  const change=(key:keyof Edits,value:string)=>save({rates:{...overrides,[league]:{...edit,[key]:value}}})
  const manual=edit.rate!==undefined||edit.chaosRate!==undefined
  const {rates:values,rateTimes,rateWarning}=resolveRates(league,{
    rate:edit.rate===undefined?undefined:+edit.rate,
    chaosRate:edit.chaosRate===undefined?undefined:edit.chaosRate?+edit.chaosRate:null
  },feed??archive[league]?.rates)
  const pending=auto&&!feed&&!rateTimes
  const rate=edit.rate??(pending?'':String(values.rate)),chaos=edit.chaosRate??String(values.chaosRate??'')
  const rates=useMemo(()=>({rate:+rate,chaosRate:chaos?+chaos:undefined}),[rate,chaos])
  const source=(key:keyof Edits,time?:string)=>edit[key]!==undefined?'手动':time?'自动':pending?'获取中':key==='rate'?'参考值':'未计入'
  const fields=<>
    <label>1D 折 E · {source('rate',rateTimes?.divine)}<input aria-label="1D 折 E" type="number" min="0" step="any"
      value={rate} onChange={e=>change('rate',e.target.value)}/></label>
    <label>1C 折 E · {source('chaosRate',rateTimes?.chaos)}<input aria-label="1C 折 E" type="number" min="0" step="any"
      value={chaos} placeholder="留空不计混沌石" onChange={e=>change('chaosRate',e.target.value)}/></label>
    <div className="tradeWide tradeRateNote">
      {pending&&<small>正在读取国服汇率…</small>}
      {rateTimes&&<small>poecurrency.top · OCR 买入价，每小时更新 · 北京时间
        {rateTimes.divine&&'　D '+beijing(rateTimes.divine)}
        {rateTimes.chaos&&'　C '+beijing(rateTimes.chaos)}</small>}
      {!pending&&rateWarning&&<small>{localService?rateWarning:staticLabel+'使用手动汇率'}。{!rateTimes?.divine&&edit.rate===undefined&&'1D 为固定参考值，请核对。'}</small>}
      {manual?<button type="button" onClick={()=>save({rates:{...overrides,[league]:{}}})}>{auto?'恢复自动汇率':'恢复参考值'}</button>:
        auto&&<small>直接改数值可锁定该币种，清空 1C 可跳过混沌石。</small>}
    </div>
  </>
  return {rates,fields}
}
export type TradeRates=ReturnType<typeof useTradeRates>

export function useTradeCurrency(exchange:TradeRates){
  const {shared:{currency='exalted'},change}=usePreferences()
  const rates=currency==='equivalent'?exchange.rates:undefined
  const controls=<>
    <label>通货<select value={currency} onChange={e=>change({currency:e.target.value})}>
      {searchCurrencies.map(v=><option key={v.id} value={v.id}>{v.text}</option>)}
    </select></label>
    {rates&&<>
      {exchange.fields}
      <small className="tradeWide">上限按 E 填写。市集先按站内汇率筛选，再按上方汇率复核，原币结算。未标价或无法折算的挂牌会跳过。</small>
    </>}
  </>
  return {currency,rates,controls}
}
