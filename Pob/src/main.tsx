import {browserArchive} from './browserArchive'
import {SavePreferences,useCalculationLibrary} from './usePreferences'
import './style.css'
import pkg from '../package.json' with {type:'json'}
import {CampaignPage} from './CampaignPage'
import {MarketFrequency} from './MarketFrequencyControl'
import {SkillPlanner} from './SkillPlanner'
import {Scenario,useBattleState} from './BattlePanel'
import {scenes} from './monster'
import {MonsterPage} from './MonsterPage'
import {EquipmentPage} from './EquipmentPage'
import {RatingPage,type Candidate} from './RatingPage'
import {CraftingPage} from './CraftingPage'
import {FilterPage} from './FilterPage'
import {TradePage} from './TradePage'
import {PurchasePage} from './PurchasePage'
import {RatingButton,RatingProvider} from './GlobalRating'
import {localService} from './runtime'
import {AssistantSync} from './AssistantSync'
import type {Listing} from './valuation'
import {Workshop} from './Workshop'
import {blank,copyDraft,type Draft} from './craft'
import {PlanBar} from './PlanBar'
import {type Library,type Plan} from './plans'
import {restore} from './saveFiles'
import {useSaves} from './SaveBar'
import {Activity,useMemo,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import batch from './batch.txt?raw'
import sample from './gloves.txt?raw'
import {parseItems} from './parser'
import {withGear,restore as restoreGear,giantsBlood,type Item} from './equipment'
import {changeJewel} from './jewels'
import {applyAttributeShift} from './attributePoints'
import {Icon} from './Icon'
import {newPlanId,normalizeSets,switchWeaponSet} from './plans'
import {changeLoadout} from './skillBindings'
import {TreePlanner} from './TreePlanner'
import {ReferencePage} from './ReferencePage'
import {fresh} from './reference'
import './navigation.css'

function initial():Library{
  return {items:[],plans:[{uid:newPlanId(),name:'默认方案',gear:{},weapon2:{}}],active:0}
}
const pages={
  equipment:['装备','装备模拟器'],rating:['装备评估','装备评估'],tree:['天赋树','天赋规划器'],skills:['技能','技能与辅助'],
  panel:['面板','角色面板'],catalogue:['词条库','词条库'],campaign:['剧情','剧情词条库'],monster:['战斗设置','战斗设置'],
  crafting:['装备打造','装备打造'],filter:['过滤器','物品过滤器'],trade:['市集','国服市集']
}
type Page=keyof typeof pages
function currentPage():Page{
  const tab=location.hash.slice(1)
  return Object.hasOwn(pages,tab)?tab as Page:'equipment'
}
const primaryPages:Page[]=['equipment','rating','tree','skills','panel','monster','trade']
const morePages=(Object.keys(pages) as Page[]).filter(p=>!primaryPages.includes(p))

function App(){
  const [session]=useState(()=>restore(initial))
  const [state,set]=useState(session.library)
  const [revision,bump]=useState(0)
  const {items,plans,active}=state
  const plan=plans[active]
  const calculation=useCalculationLibrary(state)
  const [id,choose]=useState(0)
  const [draft,edit]=useState<string|null>(null)
  const [work,start]=useState<{draft:Draft,original?:Item}|null>(null)
  const [query,search]=useState('')
  const [page,go]=useState<Page>(currentPage)
  const positions=useRef(new Map<Page,{scroll:number,list:number}>())
  const [treeQuery,searchTree]=useState('')
  const more=useRef<HTMLDetailsElement>(null)
  const [candidate,inspect]=useState<Candidate>()
  const [craftRaw,craftFrom]=useState('')
  const [visitedTrade,visitTrade]=useState(page==='trade')
  const quotes=state.preferences?.listings??[]
  const setQuotes=(listings:Listing[])=>set(s=>({...s,preferences:{...s.preferences,listings}}))
  const [lookup,browse]=useState(()=>fresh())
  const [destination,focus]=useState<{node?:number,group?:number}>({})
  const importing=draft!==null
  function navigate(next:Page,where:typeof destination={},historyMove=false){
    if(more.current)more.current.open=false
    if(page!==next)positions.current.set(page,{scroll:document.documentElement.scrollTop,list:document.querySelector('.inventory')?.scrollTop??0})
    if(!historyMove&&currentPage()!==next)location.hash=next
    if(next==='trade')visitTrade(true)
    if(where.group!=null||where.node!=null)positions.current.delete(next)
    focus(where)
    go(next)
  }
  useLayoutEffect(()=>{
    const last=positions.current.get(page)
    document.documentElement.scrollTop=last?.scroll??0
    const list=document.querySelector('.inventory')
    if(list&&last)list.scrollTop=last.list
  },[page])
  useEffect(()=>{
    const onHash=()=>{
      if(page===currentPage())return
      if((work||draft?.trim())&&!confirm('当前编辑尚未加入装备库，离开会丢弃草稿。继续吗？')){
        history.replaceState(null,'','#'+page)
        return
      }
      start(null);edit(null)
      navigate(currentPage(),{},true)
    }
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('hashchange',onHash)
    if(work||draft?.trim())window.addEventListener('beforeunload',warn)
    return ()=>{window.removeEventListener('hashchange',onHash);window.removeEventListener('beforeunload',warn)}
  },[page,work,draft])
  const archive=useMemo(()=>browserArchive(state.marketCache),[revision])
  const files=useSaves(session,state,initial,archive,marketCache=>set(s=>({...s,marketCache})),next=>{
    set(next)
    inspect(undefined)
    positions.current.clear();searchTree('')
    choose(0)
    search('')
    focus({})
    bump(v=>v+1)
  })
  const scenario=useBattleState(()=>navigate('monster'),state,files.target?.token??'local',!files.target,update,
    conditions=>set(s=>s.scene==='mapping'?{...s,mappingConditions:conditions}:{...s,conditions}))
  function update(change:Partial<Plan>){
    function updatedPlan(p:Plan){
      const next=normalizeSets({...p,...change})
      for(const [field,mode] of [['gear',1],['weapon2',2],['weapon3',3]] as const){
        const gear=next[field]
        if(gear&&giantsBlood(p,mode)&&!giantsBlood(next,mode))next[field]=restoreGear(items,gear)
      }
      return next
    }
    set(s=>({...s,plans:s.plans.map((p,i)=>i===active?updatedPlan(p):p)}))
  }
  function open(original?:Item){
    start({draft:original?copyDraft(original,parseItems(batch.trim()+'\n'+sample)):blank(),original})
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
  function toggleLock(){
    const original=items[id],item={...original}
    if(item.locked)delete item.locked
    else item.locked=true
    set({...state,items:items.map((it,i)=>i===id?item:it)})
    // Evaluation follows the exact library object, including identical copies.
    if(candidate?.item===original)inspect({...candidate,item})
  }
  function evaluate(next:Candidate){
    inspect(next)
    positions.current.delete('rating')
    navigate('rating')
  }
  const key=revision+'-'+active+'-'+(plan.uid??plan.name)
  function content(){
    switch(page){
      case 'trade':return null
      case 'crafting':return <CraftingPage items={items} raw={craftRaw} change={craftFrom}
        evaluate={item=>evaluate({item,source:'手动粘贴'})}/>
      case 'filter':return <FilterPage key={scenario.planKey} library={calculation}/>
      case 'rating':return <RatingPage key={key} library={state} candidate={candidate} inspect={inspect}
        craft={item=>{craftFrom(item.raw);navigate('crafting')}}
        equipJewel={(items,hole,id,item)=>{
          const trees=changeJewel(plan,items,hole,item)
          set({...state,items,plans:plans.map((p,i)=>i===active?{...p,...trees}:p)})
          search('')
          choose(id)
        }}
        equip={(items,gear,id,shift)=>{
          set({...state,items,plans:plans.map((p,i)=>i===active?applyAttributeShift(withGear(p,gear),shift):p)})
          search('')
          choose(id)
        }} quotes={quotes} setQuotes={setQuotes}/>
      case 'monster':return <MonsterPage key={scenario.scene} library={state} showSkill={group=>navigate('skills',{group})}/>
      case 'campaign':return <CampaignPage plan={plan} update={campaign=>update({campaign})}/>
      case 'catalogue':return <ReferencePage q={lookup} set={browse} actions={{
        plan,work:draft=>{start({draft});document.documentElement.scrollTop=0},
        locate:node=>navigate('tree',{node}),
        equipGem:(skills,group)=>{
          update(changeLoadout(plan,skills))
          navigate('skills',{group})
        }
      }}/>
      case 'panel':
      case 'skills':return <SkillPlanner key={key+page+scenario.scene} library={state} panel={page==='panel'}
        initialGroup={destination.group??plan.skills?.groups.findIndex(g=>g===scenario.group)}
        equip={n=>{set(s=>switchWeaponSet(s,n));navigate('equipment')}}
        update={skills=>update(changeLoadout(plan,skills))}/>
      case 'tree':return <TreePlanner key={key} initialNode={destination.node} query={treeQuery} setQuery={searchTree} library={state} update={update}
        addJewel={()=>{edit('');navigate('equipment')}}
        switchSet={mode=>set(s=>switchWeaponSet(s,mode))}
        saveCopy={next=>{
          focus({})
          set(next)
        }}/>
      case 'equipment':return <EquipmentPage key={'gear-'+revision} state={state} set={set} id={id} choose={choose}
        locate={node=>{searchTree(node==null?'珠宝':String(node));navigate('tree',{node})}}
        draft={draft} edit={edit} query={query} search={search} open={open} toggleLock={toggleLock}
        browse={q=>{browse(q);navigate('catalogue')}}
        evaluate={(item,hole)=>evaluate({item,hole,source:'装备库'})}/>
    }
  }
  return <SavePreferences.Provider value={{archive,shared:state.preferences??{},plan:plan.preferences??{},home:!files.target,
    change:patch=>set(s=>({...s,preferences:{...s.preferences,...patch}})),
    changePlan:patch=>set(s=>({...s,plans:s.plans.map((p,i)=>{
      if(i!==active)return p
      const update=typeof patch==='function'?patch(p.preferences??{}):patch
      return {...p,preferences:{...p.preferences,...update}}
    })}))
  }}><Scenario.Provider value={scenario}><RatingProvider home={!files.target} key={revision} loadout={plan.skills}
    weights={state.weights!} attackSkill={plan.attackSkill} update={(weights,attackSkill)=>set(s=>({...s,weights,
      plans:s.plans.map((p,i)=>i===s.active?{...p,attackSkill:attackSkill||undefined}:p)}))}>
    {localService&&!files.busy&&<AssistantSync library={files.text} state={state} target={files.target}/>}
    {work?<Workshop initial={work.draft} original={work.original} items={items} plan={plan} cancel={()=>start(null)} save={saveItem}/>:
    <main className="treePage">
      <header><div className="brand"><Icon slot="胸甲"/><div><small>POE 2　/　国服 PoB　·　v{pkg.version}</small><h1>{pages[page][1]}</h1></div></div>
      {!importing&&<div className="pageTabs">
        {primaryPages.map(p=><button key={p} aria-pressed={page===p} onClick={()=>navigate(p)}>{pages[p][0]}</button>)}
        <details className="morePages" ref={more} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false}}
          onKeyDown={e=>{if(e.key==='Escape')e.currentTarget.open=false}}>
          <summary className={morePages.includes(page)?'selected':''}>{morePages.includes(page)?pages[page][0]:'更多'}</summary>
          <div>{morePages.map(p=><button key={p} aria-pressed={page===p} onClick={()=>navigate(p)}>{pages[p][0]}</button>)}</div>
        </details>
      </div>}
      {!importing&&<div className="line appTools">
        <div className="sceneSwitch" role="group" aria-label="战斗场景">
          {(['mapping','boss'] as const).map(scene=><button key={scene} aria-pressed={scenario.scene===scene}
            onClick={()=>{if(scene===scenario.scene)return
              if(page==='skills')focus({})
              set(s=>({...s,scene:scene==='mapping'?scene:undefined}))
            }}>{scenes[scene]}</button>)}
        </div>
        <MarketFrequency/><RatingButton/></div>}</header>
      {!importing&&<PlanBar key={revision} state={state} set={set} files={files}/>}
      {visitedTrade&&<Activity mode={page==='trade'?'visible':'hidden'}>
        <TradePage key={key+scenario.planKey+'-'+(plan.skills?.mode??1)} library={calculation} addJewel={saveItem}
          evaluate={(item,slot)=>evaluate({item,slot,source:'国服市集'})}/>
      </Activity>}
      {content()}
    </main>}
  </RatingProvider></Scenario.Provider></SavePreferences.Provider>
}
createRoot(document.getElementById('root')!).render(location.hash.startsWith('#buy=')?<PurchasePage/>:<App/>)
