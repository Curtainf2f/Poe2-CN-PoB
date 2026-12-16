import './style.css'
import {version} from '../package.json'
import {CampaignPage} from './CampaignPage'
import {SkillPlanner} from './SkillPlanner'
import {Scenario,useBattleState} from './BattlePanel'
import {MonsterPage} from './MonsterPage'
import {EquipmentPage} from './EquipmentPage'
import {RatingPage,type Candidate} from './RatingPage'
import {FilterPage} from './FilterPage'
import {TradePage} from './TradePage'
import {RatingButton,RatingProvider} from './GlobalRating'
import {AssistantSync} from './AssistantSync'
import type {Listing} from './valuation'
import {Workshop} from './Workshop'
import {blank,copyDraft,type Draft} from './craft'
import {PlanBar} from './PlanBar'
import {type Library,type Plan} from './plans'
import {restore} from './saveFiles'
import {useSaves} from './SaveBar'
import {Activity,useState} from 'react'
import {createRoot} from 'react-dom/client'
import batch from './batch.txt?raw'
import sample from './gloves.txt?raw'
import {parseItems} from './parser'
import {withGear,type Item} from './equipment'
import {Icon} from './Icon'
import {normalizeSets,switchWeaponSet} from './plans'
import {TreePlanner} from './TreePlanner'
import {ReferencePage} from './ReferencePage'
import {fresh} from './reference'

function initial():Library{
  return {items:parseItems(batch.trim()+'\n'+sample),plans:[{name:'默认方案',gear:{},weapon2:{}}],active:0}
}
const pages={
  equipment:['装备','装备模拟器'],rating:['装备评估','装备评估'],tree:['天赋树','天赋规划器'],skills:['技能','技能与辅助'],
  panel:['面板','角色面板'],catalogue:['词条库','词条库'],campaign:['剧情','剧情词条库'],monster:['战斗设置','战斗设置'],
  filter:['过滤器','物品过滤器'],trade:['市集','国服市集']
}
type Page=keyof typeof pages

function App(){
  const [session]=useState(()=>restore(initial))
  const [state,set]=useState(session.library)
  const [revision,bump]=useState(0)
  const {items,plans,active}=state
  const plan=plans[active]
  const [id,choose]=useState(0)
  const [draft,edit]=useState<string|null>(null)
  const [work,start]=useState<{draft:Draft,original?:Item}|null>(null)
  const [query,search]=useState('')
  const [page,go]=useState<Page>(location.hash==='#trade'?'trade':location.hash==='#monster'?'monster':location.hash==='#filter'?'filter':location.hash==='#rating'?'rating':location.hash==='#panel'?'panel':'equipment')
  const [candidate,inspect]=useState<Candidate>()
  const [visitedTrade,visitTrade]=useState(page==='trade')
  const [quotes,setQuotes]=useState<Listing[]>([])
  const [lookup,browse]=useState(()=>fresh())
  const [destination,focus]=useState<{node?:number,group?:number}>({})
  const importing=draft!==null
  function navigate(page:Page,where:typeof destination={}){
    if(page==='trade')visitTrade(true)
    focus(where)
    go(page)
    document.documentElement.scrollTop=0
  }
  const files=useSaves(session,state,initial,next=>{
    set(next)
    inspect(undefined)
    choose(0)
    search('')
    focus({})
    bump(v=>v+1)
  })
  const scenario=useBattleState(()=>navigate('monster'),plan,files.target?.token??'local',!files.target,
    state.conditions!,conditions=>set(s=>({...s,conditions})))
  function update(change:Partial<Plan>){
    set(s=>({...s,plans:s.plans.map((p,i)=>i===active?normalizeSets({...p,...change}):p)}))
  }
  function open(original?:Item){
    start({draft:original?copyDraft(original,initial().items):blank(),original})
    document.documentElement.scrollTop=0
  }
  function saveItem(item:Item){
    set({...state,items:[...items,item]})
    search('')
    choose(items.length)
    if(page==='catalogue')navigate('equipment')
    start(null)
    window.requestAnimationFrame?.(()=>document.querySelector('.inventory .row[aria-pressed=true]')?.scrollIntoView?.({block:'nearest'}))
  }
  const key=revision+'-'+active+'-'+plan.name
  function content(){
    switch(page){
      case 'trade':return null
      case 'filter':return <FilterPage key={scenario.planKey} library={state}/>
      case 'rating':return <RatingPage library={state} candidate={candidate} inspect={inspect}
        equip={(items,gear,id)=>{
          set({...state,items,plans:plans.map((p,i)=>i===active?withGear(p,gear):p)})
          search('')
          choose(id)
        }} quotes={quotes} setQuotes={setQuotes}/>
      case 'monster':return <MonsterPage library={state} showSkill={group=>navigate('skills',{group})}/>
      case 'campaign':return <CampaignPage selected={plan.campaign} update={campaign=>update({campaign})}/>
      case 'catalogue':return <ReferencePage q={lookup} set={browse} actions={{
        plan,work:draft=>{start({draft});document.documentElement.scrollTop=0},
        locate:node=>navigate('tree',{node}),
        equipGem:(skills,group)=>{
          update({skills})
          scenario.select(skills.groups[group],0,skills.groups)
          navigate('skills',{group})
        }
      }}/>
      case 'panel':
      case 'skills':return <SkillPlanner key={key+page} library={state} panel={page==='panel'}
        initialGroup={destination.group??plan.skills?.groups.findIndex(g=>g===scenario.group)}
        equip={n=>{set(s=>switchWeaponSet(s,n));navigate('equipment')}}
        update={skills=>update({skills})}/>
      case 'tree':return <TreePlanner key={key+'-'+(plan.skills?.mode??1)} initialNode={destination.node} library={state} update={update}
        switchSet={mode=>set(s=>switchWeaponSet(s,mode))}
        saveCopy={next=>{
          const copy=next.plans[next.active]
          scenario.select(scenario.group,scenario.choice,plan.skills?.groups,copy)
          focus({})
          set(next)
        }}/>
      case 'equipment':return <EquipmentPage key={'gear-'+revision} state={state} set={set} id={id} choose={choose}
        draft={draft} edit={edit} query={query} search={search} open={open}
        browse={q=>{browse(q);navigate('catalogue')}}
        evaluate={item=>{inspect({item,source:'装备库'});navigate('rating')}}/>
    }
  }
  return <Scenario.Provider value={scenario}><RatingProvider home={!files.target} key={revision} loadout={plan.skills}
    weights={state.weights!} attackSkill={plan.attackSkill} update={(weights,attackSkill)=>set(s=>({...s,weights,
      plans:s.plans.map((p,i)=>i===s.active?{...p,attackSkill:attackSkill||undefined}:p)}))}>
    {!files.busy&&<AssistantSync state={state} target={files.target}/>}
    {work?<Workshop initial={work.draft} original={work.original} items={items} plan={plan} cancel={()=>start(null)} save={saveItem}/>:
    <main className="treePage">
      <header><div className="brand"><Icon slot="胸甲"/><div><small>POE 2　/　国服 PoB　·　v{version}</small><h1>{pages[page][1]}</h1></div></div>
      {!importing&&<div className="pageTabs">
        {(Object.keys(pages) as Page[]).map(p=><button key={p} aria-pressed={page===p} onClick={()=>navigate(p)}>{pages[p][0]}</button>)}
      </div>}
      {!importing&&<div className="line appTools"><RatingButton/></div>}</header>
      {!importing&&<PlanBar key={revision} state={state} set={set} files={files}/>}
      {visitedTrade&&<Activity mode={page==='trade'?'visible':'hidden'}>
        <TradePage key={key+scenario.planKey+'-'+(plan.skills?.mode??1)} library={state} evaluate={(item,slot)=>{
          inspect({item,slot,source:'国服市集'})
          navigate('rating')
        }}/>
      </Activity>}
      {content()}
    </main>}
  </RatingProvider></Scenario.Provider>
}
createRoot(document.getElementById('root')!).render(<App/>)
