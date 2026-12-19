import {useState} from 'react'

export function NumberBox({label,value,min=0,max,change}:{label:string,value?:number,min?:number,max:number,change:(n:number)=>void}){
  const [typing,set]=useState<string>()
  const commit=(raw:string)=>{
    if(raw!==''&&Number.isFinite(+raw)){
      const next=Math.min(max,Math.max(min,Math.trunc(+raw)))
      if(next!==value)change(next)
    }
    set(undefined)
  }
  return <label>{label}<input type="number" placeholder={value===undefined?'未设':undefined} value={typing??value??''} min={min} max={max} onChange={e=>{
    const str=e.target.value
    set(str)
    if(str&&+str!==value&&Number.isInteger(+str)&&+str>=min&&+str<=max) change(+str)
  }} onBlur={e=>commit(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>
}
