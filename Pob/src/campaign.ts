export type Campaign=Record<string,number>
export const stages=['未设置','第一章','第二章','第三章','第四章','第五章','第六章','终局']
export const elementalResists=['火焰抗性','冰霜抗性','闪电抗性']
export const stagePenalty=(stage=0)=>stage>1?-10*(stage-1):0
type Mods=Record<string,number>
type Option={label:string,mods:Mods}
type Reward={act:string,id:string,name:string,options:Option[]}
function effect(label:string,mods:Mods={}):Option{return {label,mods}}
function stat(key:string,value:number){
  return effect(key.endsWith('%')?key.slice(0,-1)+'提高 '+value+'%':'+'+value+' '+key,{[key]:value})
}
function resist(element:string,value:number){
  return effect(element+'抗性 +'+value+'%',{[element+'抗性%']:value})
}
function reward(act:string,id:string,name:string,...options:Option[]):Reward{return {act,id,name,options}}
// A book raises the total and the part of that total usable per weapon set.
// Chapter progress alone never confirms that the player used the reward.
export const pointQuests=[
  ['第一章','crowbell','猎场 · 悬铃巨鸦'],
  ['第一章','lute','欧甘农地 · 乌娜的鲁特琴'],
  ['第二章','kabala','克斯 · 狂蟒女王卡芭菈'],
  ['第二章','letter','德莎尔 · 最后的书信'],
  ['第三章','silverfist','丛林废墟 · 威猛银拳'],
  ['第三章','sacrifice','阿戈拉特 · 奉献之核'],
  ['第四章','hinekora','命运试炼 · 辛格拉的文身'],
  ['第四章','mists','旅途终点 · 迷雾之书'],
  ['第五章','veronica','大竞技场 · 亲爱的薇若妮卡'],
  ['第五章','showman','极乐之巢 · 阿曼多'],
  ['第六章','oriana','奥莉安娜之梦 · 破碎之人'],
  ['第六章','doryani','梦魇枢纽 · 击败邪兽后领奖']
].map(([act,id,name])=>({act,id,name,points:2,weapon:true}))
export const pointRewards=[...pointQuests,
  {act:'探险',id:'olroth',name:'欧罗什的恩典',points:1,weapon:true},
  {act:'赛季',id:'martyr',name:'殉道者奖励（按实际领取）',points:1,weapon:false}
]
export function campaignPoints(selected:Campaign={}){
  let quests=0,weapon=0,ordinary=0
  for(const r of pointRewards)if(selected[r.id]===1){
    if(r.weapon)weapon+=r.points
    else ordinary+=r.points
    if(pointQuests.includes(r))quests+=r.points
  }
  return {quests,weapon,ordinary,total:weapon+ordinary}
}
// PoE2DB /cn/Quest, Quest Choice Passive. Persist stable reward IDs and 1-based options.
export const rewards=[
  reward('第一章','beira','冬狼之首',resist('冰霜',10)),
  reward('第一章','mist','宝石盛放徽记',stat('精魂',30)),
  reward('第一章','candle','烛火精华',stat('生命上限',20)),
  reward('第二章','relic','部族遗物',effect('咒符栏 +1，获得的咒符充能提高 30%'),effect('咒符栏 +1，咒符持续时间延长 30%')),
  reward('第二章','garukhan','格鲁坎的姐妹',resist('闪电',10)),
  reward('第三章','venom','剧毒饮剂',effect('岩石之蛇 · 晕眩阈值提高 25%',{'晕眩阈值%':25}),effect('元素异常状态阈值提高 30%'),effect('魔力再生率提高 25%',{'魔力再生率%':25})),
  reward('第三章','blackjaw','烈焰之核',resist('火焰',10)),
  reward('第三章','bog','宝石枯朽徽记',stat('精魂',30)),
  reward('第四章','karui','卡鲁的训诫',effect('护甲、闪避与能量护盾提高 30%',{'护甲%':30,'闪避值%':30,'能量护盾上限%':30}),
    effect('15% 护甲作用于元素伤害，获得闪避值 12% 的偏转值，能量护盾充能提前 12%',{'闪避获得偏转%':12,'护甲作用于元素%':15})),
  reward('第四章','eye','辛格拉之眼',stat('魔力上限%',5)),
  reward('第四章','tawhoa','塔赫亚的文身',stat('敏捷',5),resist('闪电',5)),
  reward('第四章','tasalio','塔萨里奥的文身',stat('智慧',5),resist('冰霜',5)),
  reward('第四章','ngamahu','努葛玛呼的文身',stat('力量',5),resist('火焰',5)),
  reward('第四章','justice','正义女神',effect('药剂的生命回复提高 30%'),effect('药剂的魔力回复提高 30%')),
  reward('第五章','vial','神秘小瓶',stat('生命上限%',5)),
  reward('第五章','crypt','宝石外壳徽记',stat('精魂',40)),
  reward('探险','vorana','沃拉娜的恩典',effect('所有元素抗性 +5%',{'火焰抗性%':5,'冰霜抗性%':5,'闪电抗性%':5})),
  reward('探险','uhtred','乌崔德的恩典',stat('精魂',10)),
  reward('探险','medved','梅德维德的恩典',effect('生命与魔力上限提高 5%',{'生命上限%':5,'魔力上限%':5}))
]
export function readCampaign(data:unknown):Campaign{
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('剧情设置无效')
  for(const [id,n] of Object.entries(data)){
    if(id==='stage'&&Number.isInteger(n)&&n>=1&&n<stages.length)continue
    if(n===1&&pointRewards.some(r=>r.id===id))continue
    const reward=rewards.find(r=>r.id===id)
    if(!reward||!Number.isInteger(n)||!reward.options[n-1])throw Error('未知剧情奖励或选项')
  }
  return {...data} as Campaign
}
export function campaignBonus(selected:Campaign={}){
  const mods:Mods={},notes:string[]=[]
  for(const r of rewards){
    const option=r.options[selected[r.id]-1]
    if(!option)continue
    if(r.id==='karui'&&selected.karui===2)notes.push(r.name+' · 能量护盾充能提前 12%')
    if(!Object.keys(option.mods).length)notes.push(r.name+' · '+option.label)
    for(const [key,n] of Object.entries(option.mods))mods[key]=(mods[key]??0)+n
  }
  const stage=selected.stage??0
  const penalty=stagePenalty(stage)
  const net={...mods}
  if(penalty)for(const name of elementalResists)net[name+'%']=(mods[name+'%']??0)+penalty
  return {mods,notes,net,stage:stages[stage],penalty}
}
