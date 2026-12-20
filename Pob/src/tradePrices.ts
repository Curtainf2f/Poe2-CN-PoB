import catalog from '../data/trade.json' with {type:'json'}

// This ID is local. The CN market expects a price limit without an option.
export const searchCurrencies=[{id:'equivalent',text:'崇高石等价物'},...catalog.currencies]
export const defaultRate=380
export type Rates={rate:number,chaosRate?:number}

export function searchRates({currency,rates}:{currency:string,rates?:Rates}){
  if(currency!=='equivalent')return
  const values=rates??{rate:defaultRate}
  if(![values.rate,values.chaosRate??1].every(n=>Number.isFinite(n)&&n>0))throw Error('请填写正数汇率，混沌石折价可留空。')
  return values
}

// A missing price or exchange rate cannot pass a local budget check.
export function priceAmount(price:string){
  const raw=price.trim().split(/[\s×]/,1)[0]
  const match=raw.match(/^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:\/(\d+))?$/)
  if(!match)return Infinity
  const value=Number(match[1].replaceAll(',',''))/Number(match[2]??1)
  return Number.isFinite(value)&&value>0?value:Infinity
}
export function exalted(price:string,rate:number,chaosRate?:number){
  const unit=price.trim().split(/[\s×]+/).slice(1).join('')
  const scale=['崇高石','exalted','E'].includes(unit)?1:['神圣石','divine','D'].includes(unit)?rate:
    ['混沌石','chaos','C'].includes(unit)?chaosRate:undefined
  return scale&&scale>0?priceAmount(price)*scale:Infinity
}
export function checkedCost(price:string,rates?:Rates,max?:number){
  if(!rates)return undefined
  const value=exalted(price,rates.rate,rates.chaosRate)
  return Number.isFinite(value)&&value<=(max??Infinity)?value:null
}
