import {mkdirSync,renameSync,writeFileSync} from 'node:fs'
import {dirname} from 'node:path'

// Windows can briefly lock the destination while a reader closes it.
// Keep the old file intact until the swap succeeds. Bound the wait to 35 ms.
export function saveMarketFile(file,contents,replace=renameSync){
  mkdirSync(dirname(file),{recursive:true,mode:0o700})
  const temp=file+'.tmp'
  writeFileSync(temp,contents,{mode:0o600})
  for(let delay=5;;delay*=2){
    try{return replace(temp,file)}
    catch(error){
      if(delay>20||!['EPERM','EBUSY','EACCES'].includes(error.code))throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,delay)
    }
  }
}
