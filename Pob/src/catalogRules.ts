export type Component = {
  statId:string
  scope:string
  unit:string
  label:string
  template:string
  values:{min:number,max:number,step:number}[]
}
export type Tier = {
  id:string
  baseId:string
  group:string
  name:string
  type:string
  tags:string[]
  minLevel:number
  rules:{tag:string,allowed:boolean}[]
  tier:number
  sampleVerified:boolean
  source:string
  components:Component[]
}

export function describe(component:Component){
  return component.template.replace(/\{(\d+)\}/g,(_,index)=>{
    const {min,max}=component.values[Number(index)]
    return min===max ? String(min) : '('+min+'—'+max+')'
  })
}

export function filterTiers(tiers:Tier[],base:{id:string,tags:string[]},level:number){
  const available:Tier[]=[], excluded:{tier:Tier,reasons:string[]}[]=[]
  for(const tier of tiers){
    const reasons:string[]=[]
    if(tier.baseId!==base.id) reasons.push('当前基底未收录此词缀')
    const rule=tier.rules.find(r=>base.tags.includes(r.tag))
    if(!rule?.allowed) reasons.push(rule && rule.tag!=='default'?'排除标签 '+rule.tag:'缺少适用标签')
    if(!Number.isSafeInteger(level)||level<1) reasons.push('物等须为正整数')
    else if(level<tier.minLevel) reasons.push('物等不足，需 '+tier.minLevel+' 级')
    if(reasons.length) excluded.push({tier,reasons})
    else available.push(tier)
  }
  return {available,excluded}
}
