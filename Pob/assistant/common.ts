import {z} from 'zod'

export function tool<T extends z.ZodRawShape>(description:string,shape:T,run:(args:z.output<z.ZodObject<T>>,signal?:AbortSignal) => unknown){
  return {description,inputSchema:z.strictObject(shape),run}
}

export const name=z.string().trim().min(1).max(256)
export const numberOrName=z.union([z.int().positive(),name])
export const paging={offset:z.int().nonnegative().optional(),limit:z.int().min(1).max(50).optional()}
export function page<T>(list:T[],{offset=0,limit=10}:{offset?:number,limit?:number}){
  return {total:list.length,offset,next:offset+limit<list.length?offset+limit:null,rows:list.slice(offset,offset+limit)}
}

export function select<T>(list:readonly T[],value:number|string,label:string,keys:(item:T)=>string[]){
  if(typeof value==='number'&&list[value-1]!=null)return value-1
  if(typeof value==='string'){
    const matches=list.map((item,i)=>keys(item).some(k=>k.toLowerCase()===value.toLowerCase())?i:-1).filter(i=>i>=0)
    if(matches.length===1)return matches[0]
    if(matches.length>1)throw Error(label+'同名，请指定编号 '+matches.map(i=>i+1).join('、'))
  }
  throw Error('找不到'+label+'「'+value+'」，可选 '+list.map((item,i)=>(i+1)+' '+keys(item)[0]).join('、'))
}
