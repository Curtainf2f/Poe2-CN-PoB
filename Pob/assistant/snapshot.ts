import {createHash,randomUUID} from 'node:crypto'
import {mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {z} from 'zod'
import {decode} from '../src/plans.ts'

export const hash=(value:string)=>createHash('sha256').update(value).digest('hex')
const project=fileURLToPath(new URL('../',import.meta.url))
export const snapshotPath=join(homedir(),'.poe2-cn-pob',hash(project),'context.json')
export const maxBytes=32*1024*1024
const snapshot=z.strictObject({
  library:z.string(),file:z.string().nullable(),original:z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  conditions:z.record(z.string(),z.union([z.boolean(),z.number(),z.string(),z.null()])),
  weights:z.object({affixWeights:z.record(z.string(),z.int().min(0).max(200)).optional()})
    .catchall(z.union([z.boolean(),z.number(),z.string()])),
  skill:z.int().positive().nullable(),part:z.int().positive(),combo:z.object({enabled:z.boolean(),steps:z.array(z.unknown()).max(16)})
})
export function replaceFile(path:string,text:string,check:()=>void=()=>{},directory=dirname(path)){
  const staging=join(directory,randomUUID()+'.tmp')
  try{
    writeFileSync(staging,text,{flag:'wx',mode:0o600,flush:true})
    check()
    renameSync(staging,path)
  }finally{rmSync(staging,{force:true})}
}
export function syncSnapshot(input:unknown,path=snapshotPath){
  const data=snapshot.parse(input)
  decode(data.library)
  mkdirSync(dirname(path),{recursive:true,mode:0o700})
  replaceFile(path,JSON.stringify({data,time:new Date().toISOString()}))
}
export function latest(path=snapshotPath){
  let raw
  try{raw=readFileSync(path,'utf8')}catch(e){
    if((e as NodeJS.ErrnoException).code==='ENOENT')return
    throw e
  }
  const {data,time}=JSON.parse(raw)
  return {...snapshot.parse(data),time:String(time)}
}
