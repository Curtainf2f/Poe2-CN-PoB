import {addCache,readArchive,type MarketArchive} from './portableMarket'
import {localService} from './runtime'
import {tradeRequest} from './tradeAuto'
import catalog from '../data/trade.json' with {type:'json'}

export function browserArchive(saved?:MarketArchive){
  const archive=readArchive(saved)
  try{
    for(const key of Object.keys(localStorage)){
      const match=/^pob\.cn\.(white|unique)\.1\.(.+)$/.exec(key)
      if(!match)continue
      try{addCache(archive,match[2],{[match[1]==='white'?'white':'quotes']:JSON.parse(localStorage.getItem(key)!)})}catch{}
    }
  }catch{}
  return archive
}

// Read the local service's background samples even if the filter page was
// never visited. No plan is submitted and no trade search is started.
export async function collectArchive(current:MarketArchive,league=catalog.leagues[0]){
  const archive=browserArchive(current)
  if(localService&&typeof window.fetch==='function')try{
    const data=await tradeRequest<{league:string}>({action:'filterCache',league},AbortSignal.timeout(1800))
    if(data.league===league){
      addCache(archive,league,data)
      addCache(current,league,data)
    }
  }catch{} // A stopped service must not block saving.
  return archive
}
