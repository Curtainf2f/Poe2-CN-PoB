// In the single-column layout, keep the next tool within reach without
// changing the page hash or pushing history entries for local jumps.
export function SectionLinks({sections}:{sections:[string,string][]}){
  function jump(selector:string){
    const target=document.querySelector<HTMLElement>(selector)
    if(!target)return
    if(!target.hasAttribute('tabindex'))target.tabIndex=-1
    target.focus({preventScroll:true})
    target.scrollIntoView?.({block:'start'})
  }
  return <div className="sectionLinks" role="navigation" aria-label="页内跳转">
    {sections.map(([name,selector])=><button type="button" key={selector} onClick={()=>jump(selector)}>{name}</button>)}
  </div>
}
