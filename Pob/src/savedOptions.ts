import {z} from 'zod'
import {node} from './passives.ts'
import {slots} from './equipment.ts'

const text=z.string(),num=z.number(),flag=z.boolean(),numbers=z.record(text,num)
const goal=z.enum(['score','output','dps','defence','travel'])
const slot=z.enum(['主手','副手','左戒','右戒','项链','头盔','胸甲','手套','鞋子','腰带'])
const field=z.enum(['dps','pdps','edps','ar','ev','es','block','spirit'])
const floors=z.partialRecord(field,num)
const limits=z.object({minGain:num,minDpsGain:num,minDefenceGain:num,minTravelGain:num,noLethal:flag,minResists:numbers}).partial()
const passive=z.int().refine(id=>!!node(id))
const rank=z.enum(['branch','crossing','single','perPoint'])
export const options=z.object({
  trade:z.object({slot,weaponType:text,standalone:flag,outfit:flag,jewels:flag,sortWeapon:z.enum(['dps','pdps','edps']),
    itemFloors:floors,itemLevel:text,boost:flag,replaceRunes:flag,rune:z.enum(['身躯','沙漠','冰川','风暴','钢铁']),
    metric:goal,limits,extras:flag,customFloors:floors,extraMin:text,customBase:text,customField:field,customFloor:text,
    customLevel:text,price:text,minimum:text,status:z.enum(['securable','any'])}).partial(),
  outfit:z.object({omit:text.array(),selected:slot.array(),price:text,unit:z.enum(['E','D']),equivalent:flag,
    dualLeech:flag,lifeArmour:flag,max:text,weapon:text,speed:text,keep:flag,chaos:flag,deep:flag,fixed:flag,weaponType:text}).partial(),
  jewel:z.object({price:text,base:text,goal,required:numbers}).partial(),
  guide:z.object({live:z.enum(['quick','normal','deep','adaptive']),mode:z.enum(['normal','quick','deep']),limit:z.int().min(2).max(5)}).partial(),
  valuation:z.object({budget:text,order:text,fill:flag,currency:text}).partial(),
  tree:z.object({limit:z.int().min(1).max(80),kind:text,state:text,metric:rank,override:text,core:passive,preferCore:flag,
    keep:passive.array(),goal:z.enum(['weighted','damage','defence','travel','requirements','manual']),
    sort:z.union([rank,z.literal('total')]),targets:passive.array().max(20),attribute:z.literal([0,1,2]),
    choices:z.record(text.refine(k=>!!node(+k)),z.int())}).partial()
}).partial()
export type Options=z.infer<typeof options>
export const comparison=z.object({name:text,at:num,version:text,source:text,id:z.int().optional(),slot:z.enum(slots).optional(),hole:z.int().optional()})
export const listing=z.object({league:text,mode:text,id:text,currency:text,price:num.positive(),at:num,match:z.object({key:text,values:num.array()})})
