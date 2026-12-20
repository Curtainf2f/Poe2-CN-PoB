// Extra trade2 filters for relocating instant listings. These do not enter
// the character's weighted weapon and armour affix tables.
export const consumableCategories:Record<string,string>={
  生命药剂:'flask.life',魔力药剂:'flask.mana',咒符:'flask.charm'
}
const flasks=['flask.life','flask.mana']
export const purchaseStats=[
  {id:'implicit.stat_2427429583',text:'被招架额外持续 +# 秒',categories:['weapon.onesword']},
  {id:'explicit.stat_1873752457',text:'每秒获得 # 次充能',categories:[...flasks,'flask.charm']},
  {id:'explicit.stat_700317374',text:'回复量提高 #%',categories:flasks},
  {id:'explicit.stat_2503377690',text:'立即回复#% 回复量',categories:flasks},
  {id:'explicit.stat_2541588185',text:'持续时间延长 #%',categories:['flask.charm']},
  {id:'explicit.stat_3377888098',text:'技能效果持续时间延长 #%',categories:['weapon.talisman']}
]
