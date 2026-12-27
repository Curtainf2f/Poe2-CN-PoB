type Condition={id:string,value:{min?:number,max?:number}}
type Check={name:string,label:string,corrupted:boolean,filters:Condition[],matches:(mods:string,enchant:string)=>boolean}
const min=(stat:number,value:number,source='explicit')=>({id:source+'.stat_'+stat,value:{min:value}})
const cold=(mods:string)=>mods.match(/每有一级玩家等级[，,]附加(\d+)-(\d+)的冰霜伤害/)
const bow=(mods:string)=>Number(mods.match(/装备箭袋获得的加成提高(\d+)%/)?.[1])
// CN trade2/data/stats uses a negative count for "fewer" and mean damage for a range.
// Recheck both endpoints and modifier source on the returned item.
export const uniqueChecks:Check[]=[
  ...[4,5].map(n=>({name:'收缩指令',label:(n===4?'未瓦':'已瓦')+' · 包围减少 '+n+' 名',corrupted:n===5,
    filters:[{id:'explicit.stat_2267564181',value:{max:-n}}],
    matches:(mods:string)=>mods.includes('被包围需要的敌人减少'+n+'名')})),
  {name:'收缩指令',label:'瓦词 · 精魂',corrupted:true,filters:[min(3981240776,20,'enchant')],
    matches:(_,ench)=>/\+?(2\d|30)精魂/.test(ench)},
  {name:'阿格纳',label:'未瓦 · 每级冰伤 4–7',corrupted:false,filters:[min(1893592604,5.5)],
    matches:mods=>cold(mods)?.[1]==='4'&&cold(mods)?.[2]==='7'},
  {name:'阿格纳',label:'已瓦 · 每级冰伤下限 ≥4、上限 ≥8',corrupted:true,filters:[min(1893592604,6)],
    matches:mods=>Number(cold(mods)?.[1])>=4&&Number(cold(mods)?.[2])>=8},
  {name:'奇思妙想',label:'未瓦 · 左右戒指均 30%',corrupted:false,filters:[min(513747733,30),min(3885501357,30)],
    matches:mods=>['左','右'].every(side=>mods.includes('装备'+side+'边戒指获得的加成提高30%'))},
  {name:'遗孀之雹',label:'未瓦 · 箭袋加成 250%',corrupted:false,filters:[min(1200678966,250)],matches:mods=>bow(mods)===250},
  {name:'遗孀之雹',label:'已瓦 · 箭袋加成 >250%',corrupted:true,filters:[min(1200678966,251)],matches:mods=>bow(mods)>250},
  {name:'遗孀之雹',label:'瓦词 · 额外箭矢',corrupted:true,filters:[min(3885405204,1,'enchant')],
    matches:(_,ench)=>/弓类攻击发射\+?1支额外箭矢/.test(ench)}
]
