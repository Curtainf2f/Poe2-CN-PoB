import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

// Each checkout and test port has a separate control file in the user's
// profile. Browsers cannot request a restart through any HTTP endpoint.
export function serviceControl(port=18742){
  const root=fileURLToPath(new URL('./',import.meta.url))
  const project=createHash('sha256').update(root).digest('hex')
  return {project,origin:'http://127.0.0.1:'+port,path:join(homedir(),'.poe2-cn-pob',project,'restart-'+port)}
}
