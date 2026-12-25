import {damageIds,elements,parseStat,type Element} from './affixes.ts'
import {legacyJewel} from './jewelStats.ts'

type Damage={min:number,max:number,augmented:boolean}
// Some unique items have no quotation marks. Keep unknown effects visible
// even when they appear in the last section next to lore.
const unquotedFlavour=new Set([
  '愿骑手能百发百中。','平静与愤怒有时是一体两面。',
  '艾兹麦首批拓荒者中，几位心有所感之人','循微光乘舟而去。在雾霭笼罩的林中岛上，','塔斯的布莉姬正静候他们的到来。'
])
function readDamage(text:string):Damage|null{
  const m=text.match(/^(\d+)\s*[-–—~至]\s*(\d+)\s*(\((?:augmented|已增强)\))?$/i)
  return m?{min:+m[1],max:+m[2],augmented:!!m[3]}:null
}

type Mod = {
  fractured?: boolean
  header: string
  type: 'prefix' | 'suffix' | 'implicit' | 'explicit' | 'unique' | 'rune' | 'enchant' | 'other'
  name: string | null
  tier: number | null
  tags: string[]
  stats: ReturnType<typeof parseStat>[]
}

export function modStatus(mod:Mod,raw:string){
  if(mod.type==='rune'&&/^\s*羁绊\s*[:：]/.test(raw))return 'bonded'
  if(/^\s*\{\s*veiledMods\s*\}\s*$/i.test(mod.header)){
    if(/^Prefix\d+$/i.test(raw.trim()))return 'hiddenPrefix'
    if(/^Suffix\d+$/i.test(raw.trim()))return 'hiddenSuffix'
  }
}

export function parseItems(raw: string) {
  return raw.split(/(?=^[ \t]*物品类别\s*[:：])/m).filter(s=>s.trim()).map(parseItem)
}

type Flask = {
  seconds?:number, life?:number, mana?:number, capacity?:number, cost?:number, charges?:number, description?:string
}

export function parseItem(raw: string) {
  const lines = raw.split(/\r\n?|\n/)
  const item = {
    raw, category: '', rarity: '', name: '', base: '',
    requiredLevel: null as number | null, itemLevel: null as number | null,
    physicalDamage: null as Damage|null,
    damage: {} as Partial<Record<Element,Damage>>, unknownElements: [] as Damage[],
    requirements: {} as Record<string,number>, quality:null as number|null,
    properties: [] as string[], panel:{} as Record<string,string>,
    criticalChance: null as number | null, attacksPerSecond: null as number | null,
    skills: [] as string[], flask: null as Flask | null,
    defences: {} as Record<string, number>,
    mods: [] as Mod[], unmatched: [] as string[], flavour: [] as string[], anointments: [] as number[]
  }
  let current: Mod | undefined
  // Keep the original note verbatim. A historical roll list has no asserted
  // rarity, base or item level and should not be mistaken for a game export.
  const old=legacyJewel(raw.trim())
  if(old){
    item.category='珠宝'
    item.name=old.name
    item.mods.push({header:'备注导入',type:'explicit',name:null,tier:null,tags:[],stats:old.lines.map(parseStat)})
    return item
  }
  let heading = true
  let inQuote = false
  const names: string[] = []
  for (const original of lines) {
    const line = original.trim().replace(/\\$/, '').replace(/^\\(?=-{4,}$)/,'').trim()
    if (!line) continue
    if (/^-{4,}$/.test(line)) {
      heading = false
      current = undefined
      inQuote = false
      continue
    }
    if(item.rarity==='传奇'&&!heading&&!current&&(inQuote||/^“/.test(line)||item.flavour.length&&/^—/.test(line))){
      item.flavour.push(line)
      inQuote=!line.includes('”')&&!line.startsWith('—')
      continue
    }
    if(!heading&&!current&&(
      item.category==='珠宝'&&line==='放置到一个天赋树的珠宝插槽中以产生效果。右键点击以移出插槽。'||
      item.category==='箭袋'&&line==='只能在使用弓时装备。')){
      item.properties.push(original)
      continue
    }
    if(!heading&&!current&&line==='引路石掉落'){
      item.panel.来源=line
      item.properties.push(original)
      continue
    }
    if (!heading && !current && ['分裂之物','被腐化'].includes(line)) {
      item.panel.状态=[item.panel.状态,line].filter(Boolean).join('、')
      if(line==='被腐化')item.properties.push(original)
      continue
    }
    if (line.startsWith('{')) {
      heading = false
      const affix=line.match(/^\{\s*(破碎的\s*)?(?:(?:亵渎的|渎灵的|打造的)\s*)?(前缀|后缀)/)
      const tagText = line.match(/[—–-]\s*([^}]*)}/)?.[1]
      current = {
        header: original,
        ...(affix?.[1]?{fractured:true}:{}),
        type: affix?.[2]==='前缀' ? 'prefix' : affix?.[2]==='后缀' ? 'suffix' :
          /^\{\s*基底词缀/.test(line) ? 'implicit' : /^\{\s*传奇(?:属性|词缀)/.test(line) ? 'unique' :
          /^\{\s*(?:符文|runeMods)/i.test(line) ? 'rune' :
          /^\{\s*(?:强化|附魔属性|附魔词缀|enchantMods)(?:\s*[—–-][^}]*)?\s*\}$/i.test(line) ? 'enchant' :
          /^\{\s*(?:腐化强化|腐化词缀|腐化属性|腐化基底词缀|显式词缀)(?:\s*[—–-][^}]*)?\s*\}$/.test(line) ? (item.rarity==='传奇'?'unique':'explicit') : 'other',
        name: line.match(/["“]([^"”]+)["”]/)?.[1] ?? null,
        tier: Number(line.match(/等阶\s*[:：]\s*(\d+)/)?.[1]) || null,
        tags: tagText?.split(/[,，、]/).map(s => s.trim()).filter(Boolean) ?? [],
        stats: []
      }
      item.mods.push(current)
      continue
    }
    const rune=line.match(/^(.+?)\s*[(（]rune[)）]$/i)
    if(rune){
      const stat={...parseStat(rune[1]),raw:original}
      if(current?.type==='rune')current.stats.push(stat)
      else item.mods.push({type:'rune',name:null,header:'',tier:null,tags:[],stats:[stat]})
      continue
    }
    if (current) {
      current.stats.push({...parseStat(line), raw:original})
      continue
    }
    if (item.category === '生命药剂' || item.category === '魔力药剂' || item.category==='咒符') {
      const flask = item.flask ??= {} as Flask
      // The client annotates individual *finished* numbers, including duration and capacity.
      const panelLine=line.normalize('NFKC').replace(/(?<=\d)\s*\((?:augmented|已增强)\)/gi,'')
      const recovery = panelLine.match(/^(\d+(?:\.\d+)?)\s*秒内回复\s*(\d+)\s*(生命|魔力)$/)
      const usage = panelLine.match(/^每次使用会从\s*(\d+)\s*充能次数中消耗\s*(\d+)\s*次$/)
      const charges = panelLine.match(/^目前有\s*(\d+)\s*充能次数$/)
      if (recovery && recovery[3]+'药剂' === item.category) {
        flask.seconds = +recovery[1]
        flask[recovery[3] === '生命' ? 'life' : 'mana'] = +recovery[2]
        continue
      }
      if (usage) { flask.capacity = +usage[1]; flask.cost = +usage[2]; continue }
      if (charges) { flask.charges = +charges[1]; continue }
      const duration=panelLine.match(/^持续\s*(\d+(?:\.\d+)?)\s*秒$/)
      if(duration){ flask.seconds=+duration[1]; continue }
      if (line.startsWith('点击右键以喝下药剂')||line.startsWith('满足条件时自动使用')) { flask.description = line; continue }
    }
    if(!heading && !/^获得技能\s*[:：]/.test(line)){
      const stat=parseStat(line)
      if(stat.statId||stat.anointments){
        item.mods.push({type:stat.anointments?'enchant':item.rarity==='传奇'?'unique':'explicit',name:null,header:'',tier:null,tags:[],stats:[{...stat,raw:original}]})
        continue
      }
    }
    const field = line.match(/^(.+?)\s*[:：]\s*(.*)$/)
    if (!field) {
      if (heading && item.rarity && names.length < 2) names.push(line)
      else if(!heading&&item.rarity==='传奇'&&unquotedFlavour.has(line))item.flavour.push(line)
      else item.unmatched.push(original)
      continue
    }
    const [, key, value] = field
    const clean=value.normalize('NFKC').replace(/\s*\((?:augmented|已增强)\)/gi,'').trim()
    const element=elements.find(el=>key===el+'伤害')
    const normalized=value.normalize('NFKC')
    const damage=readDamage(element?normalized.replace(new RegExp('\\s*\\('+damageIds[element]+'\\)$','i'),''):normalized)
    const ranges=key==='元素伤害'?normalized.split(/\s*[,、]\s*/).map(part=>{
      const tag=part.match(/\s*\((fire|cold|lightning)\)$/i)
      return {el:elements.find(e=>damageIds[e]===tag?.[1].toLowerCase()),damage:readDamage(tag?part.slice(0,tag.index):part)}
    }):[]
    const saveProperty=()=>item.properties.push(original)
    if(element&&damage){
      item.damage[element]=damage
      if(element==='物理') item.physicalDamage=damage
      else saveProperty()
    }
    else if(ranges.length && ranges.every(r=>r.damage)){
      for(const r of ranges){
        if(r.el&&!item.damage[r.el])item.damage[r.el]=r.damage!
        else item.unknownElements.push(r.damage!)
      }
      saveProperty()
    }
    else if (['暴击率','暴击几率'].includes(key) && /^\d+(?:\.\d+)?%$/.test(clean)) item.criticalChance=parseFloat(clean)
    else if (key === '每秒攻击次数' && /^\d+(?:\.\d+)?$/.test(clean)) item.attacksPerSecond=Number(clean)
    else if (key === '获得技能') item.skills.push(value)
    else if (key === '物品类别') item.category = value
    else if (key === '稀有度') item.rarity = value
    else if (key === '需求' && /^等级\s*\d+$/.test(clean)) item.requiredLevel = Number(clean.slice(2))
    else if (key==='需求' || ['力量','敏捷','智慧','等级'].includes(key)){
      const reqs=(key==='需求'?clean:key+clean).split(/\s*[,、]\s*/).map(s=>s.match(/^(等级|力量|敏捷|智慧)\s*:?\s*(\d+)$/)??s.match(/^(\d+)\s*(力量|敏捷|智慧)$/))
      if(!reqs.every(r=>r!==null)){item.unmatched.push(original);continue}
      for(const m of reqs){
        if(m[1]==='等级')item.requiredLevel=+m[2]
        else if(/^\d+$/.test(m[1]))item.requirements[m[2]]=+m[1]
        else item.requirements[m[1]]=+m[2]
      }
      saveProperty()
    }
    else if(key==='品质'&&/^[+-]?\d+%$/.test(clean)){item.quality=parseFloat(clean);saveProperty()}
    else if(['武器范围','格挡率','格挡几率','精魂','装填时间','每秒施法次数','闪避几率','偏转值','插槽','符文插槽'].includes(key)){
      item.panel[key]=clean;saveProperty()
    }
    else if (key === '物品等级' && /^\d+$/.test(value)) item.itemLevel = Number(value)
    else if (['护甲','能量护盾','闪避值'].includes(key) && /^\d+$/.test(clean)) item.defences[key] = Number(clean)
    else item.unmatched.push(original)
  }
  // WeGame combines elemental ranges into one field without a type. Match by
  // endpoints, never by position. Leave ambiguous ranges visible but unassigned.
  const local=new Map<Element,Damage>()
  for(const mod of item.mods)for(const stat of mod.stats){
    if(stat.anointments&&stat.statId&&mod.type!=='other'&&!/(?:药剂|咒符)$/.test(item.category)&&!modStatus(mod,stat.raw))
      item.anointments.push(stat.anointments[0])
    const el=stat.element
    if(!el||stat.scope!=='weapon'||el==='物理'||el==='混沌'||!stat.low||!stat.high)continue
    const d=local.get(el)??{min:0,max:0,augmented:true}
    d.min+=stat.low.value; d.max+=stat.high.value
    local.set(el,d)
  }
  item.unknownElements=item.unknownElements.filter(d=>{
    const match=[...local].filter(([,v])=>v.min===d.min&&v.max===d.max)
    if(match.length!==1||item.damage[match[0][0]]) return true
    item.damage[match[0][0]]=d
    return false
  })
  item.base = names.pop() ?? ''
  item.name = names.pop() ?? ''
  if (item.rarity === '魔法' && !item.name) {
    item.name = item.base
    for (const mod of item.mods) {
      if (mod.name && item.base.startsWith(mod.name+' ')) item.base = item.base.slice(mod.name.length).trim()
    }
    if (item.base === item.name) item.base = ''
  }
  return item
}
