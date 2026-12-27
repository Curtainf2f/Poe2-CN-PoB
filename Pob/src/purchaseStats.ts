// Extra trade2 filters for relocating instant listings. These do not enter
// the character's weighted weapon and armour affix tables.
export const consumableCategories:Record<string,string>={
  生命药剂:'flask.life',魔力药剂:'flask.mana',咒符:'flask.charm'
}
const flasks=['flask.life','flask.mana']
export const purchaseStats=[
  {id:'explicit.stat_1181501418',text:'# 怒火上限',categories:['weapon.onemace']},
  {id:'implicit.stat_2794334449',text:'强化猛击有 #% 的溢出几率造成一次余震',categories:['weapon.onemace']},
  {id:'explicit.stat_1999113824',text:'闪避与能量护盾提高 #%',categories:['armour.helmet']},
  {id:'explicit.stat_2375316951',text:'暴击率提高 #%',categories:['weapon.onesword']},
  {id:'explicit.stat_587431675',text:'暴击率提高 #%',categories:['armour.gloves']},
  {id:'explicit.stat_3362812763',text:'#% 的护甲同样作用于元素伤害',categories:['armour.gloves']},
  {id:'explicit.stat_2916861134',text:'获得狂怒球时有 #% 的几率额外获得一个狂怒球',categories:['weapon.onesword']},
  {id:'explicit.stat_4163415912',text:'每个镶嵌的插槽使精魂 #',categories:['armour.chest']},
  {id:'explicit.stat_2593651571',text:'每个镶嵌的插槽使所有元素抗性 +#%',categories:['armour.chest']},
  {id:'explicit.stat_1123023256',text:'每个镶嵌的插槽使混沌抗性 #%',categories:['armour.chest']},
  {id:'explicit.stat_150391334',text:'每个镶嵌的插槽使生命上限 #',categories:['armour.chest']},
  {id:'explicit.stat_933768533',text:'每个镶嵌的插槽使全局护甲，闪避与能量护盾提高 #%',categories:['armour.chest']},
  {id:'explicit.stat_3474271079',text:'每个镶嵌的插槽使所有属性 #',categories:['armour.chest']},
  {id:'explicit.stat_332337290',text:'每个镶嵌的插槽每秒再生 # 生命',categories:['armour.chest']},
  {id:'explicit.stat_1036267537',text:'每个镶嵌的插槽使魔力上限 #',categories:['armour.chest']},
  {id:'explicit.stat_701923421',text:'每个镶嵌的插槽使对你的击中的暴击伤害加成降低 #%',categories:['armour.chest']},
  {id:'explicit.stat_3679769182',text:'每个镶嵌的插槽使晕眩阈值 #',categories:['armour.chest']},
  {id:'implicit.stat_2427429583',text:'被招架额外持续 +# 秒',categories:['weapon.onesword']},
  {id:'explicit.stat_1873752457',text:'每秒获得 # 次充能',categories:[...flasks,'flask.charm']},
  {id:'explicit.stat_700317374',text:'回复量提高 #%',categories:flasks},
  {id:'explicit.stat_173226756',text:'回复速度提高 #%',categories:flasks},
  {id:'explicit.stat_3196823591',text:'获得的充能提高 #%',categories:flasks},
  {id:'explicit.stat_1366840608',text:'充能上限提高 #%',categories:flasks},
  {id:'explicit.stat_2503377690',text:'立即回复#% 回复量',categories:flasks},
  {id:'explicit.stat_2541588185',text:'持续时间延长 #%',categories:['flask.charm']},
  {id:'explicit.stat_3377888098',text:'技能效果持续时间延长 #%',categories:['weapon.talisman']}
]
