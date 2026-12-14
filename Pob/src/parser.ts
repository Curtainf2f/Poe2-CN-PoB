import {elements,parseStat,type Element} from './affixes.ts'

type Damage={min:number,max:number,augmented:boolean}
function readDamage(text:string):Damage|null{
  const m=text.match(/^(\d+)\s*[-–—~至]\s*(\d+)\s*(\((?:augmented|已增强)\))?$/i)
  return m?{min:+m[1],max:+m[2],augmented:!!m[3]}:null
}

type Mod = {
  header: string
  type: 'prefix' | 'suffix' | 'implicit' | 'explicit' | 'other'
  name: string | null
  tier: number | null
  tags: string[]
  stats: ReturnType<typeof parseStat>[]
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
    mods: [] as Mod[], unmatched: [] as string[]
  }
  let current: Mod | undefined
  let heading = true
  const names: string[] = []
  for (const original of lines) {
    const line = original.trim().replace(/\\$/, '').replace(/^\\(?=-{4,}$)/,'').trim()
    if (!line) continue
    if (/^-{4,}$/.test(line)) {
      heading = false
      current = undefined
      continue
    }
    if (line.startsWith('{')) {
      heading = false
      const tagText = line.match(/[—–-]\s*([^}]*)}/)?.[1]
      current = {
        header: original,
        type: /^\{\s*前缀/.test(line) ? 'prefix' : /^\{\s*后缀/.test(line) ? 'suffix' :
          /^\{\s*基底词缀/.test(line) ? 'implicit' : /^\{\s*显式词缀\s*\}$/.test(line) ? 'explicit' : 'other',
        name: line.match(/["“]([^"”]+)["”]/)?.[1] ?? null,
        tier: Number(line.match(/等阶\s*[:：]\s*(\d+)/)?.[1]) || null,
        tags: tagText?.split(/[,，、]/).map(s => s.trim()).filter(Boolean) ?? [],
        stats: []
      }
      item.mods.push(current)
      continue
    }
    if (current) {
      current.stats.push({...parseStat(line), raw:original})
      continue
    }
    if (item.category === '生命药剂' || item.category === '魔力药剂' || item.category==='咒符') {
      const flask = item.flask ??= {} as Flask
      const recovery = line.match(/^([\d.]+)\s*秒内回复\s*(\d+)\s*(生命|魔力)$/)
      const usage = line.match(/^每次使用会从\s*(\d+)\s*充能次数中消耗\s*(\d+)\s*次$/)
      const charges = line.match(/^目前有\s*(\d+)\s*充能次数$/)
      if (recovery && recovery[3]+'药剂' === item.category) {
        flask.seconds = +recovery[1]
        flask[recovery[3] === '生命' ? 'life' : 'mana'] = +recovery[2]
        continue
      }
      if (usage) { flask.capacity = +usage[1]; flask.cost = +usage[2]; continue }
      if (charges) { flask.charges = +charges[1]; continue }
      const duration=line.match(/^持续\s*([\d.]+)\s*秒$/)
      if(duration){ flask.seconds=+duration[1]; continue }
      if (line.startsWith('点击右键以喝下药剂')||line.startsWith('满足条件时自动使用')) { flask.description = line; continue }
    }
    if(!heading && !/^获得技能\s*[:：]/.test(line)){
      const stat=parseStat(line)
      if(stat.statId){
        item.mods.push({type:'explicit',name:null,header:'',tier:null,tags:[],stats:[{...stat,raw:original}]})
        continue
      }
    }
    const field = line.match(/^(.+?)\s*[:：]\s*(.*)$/)
    if (!field) {
      if (heading && item.rarity && names.length < 2) names.push(line)
      else item.unmatched.push(original)
      continue
    }
    const [, key, value] = field
    const clean=value.normalize('NFKC').replace(/\s*\((?:augmented|已增强)\)$/i,'').trim()
    const element=elements.find(el=>key===el+'伤害')
    const damage=readDamage(value.normalize('NFKC'))
    const ranges=key==='元素伤害'?value.normalize('NFKC').split(/\s*[,、]\s*/).map(readDamage):[]
    const saveProperty=()=>item.properties.push(original)
    if(element&&damage){
      item.damage[element]=damage
      if(element==='物理') item.physicalDamage=damage
      else saveProperty()
    }
    else if(ranges.length && ranges.every(d=>d!==null)){item.unknownElements.push(...ranges);saveProperty()}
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
