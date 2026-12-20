import {validateGuide} from './guides.mjs'
export const server = 'https://beckonmeon.nik-van-222.workers.dev'
export async function api(route, key='', data=null) {
  const headers={}
  if(key) headers.Authorization='Bearer '+key
  if(data) headers['Content-Type']='application/json'
  const response=await fetch(server+route,{method:data?'POST':'GET',headers,redirect:'error',
    body:data?JSON.stringify(data):undefined,referrerPolicy:'no-referrer',cache:'no-store',
    signal:AbortSignal.timeout(route==='/guides'?4000:30000)})
  const result=await response.json()
  if(!response.ok || result.ok===false) throw Error(result.error||'Нет ответа от сервера.')
  return result
}
export async function catalog(){
  const [base,cloud]=await Promise.all([
    fetch('./games.json',{cache:'no-cache'}).then(r=>r.json()),
    api('/guides').catch(()=>null)
  ])
  const games={...base}, revisions={}
  if(cloud?.version===2) for(const entry of cloud.published){
    try {
      if(!/^[1-9]\d{0,9}$/.test(entry.app)) continue
      games[entry.app]=validateGuide(entry.guide,true)
      revisions[entry.app]=entry.id
    } catch {console.warn('Пропущен некорректный гайд',entry.app)}
  }
  return {games,revisions,enabled:!!cloud?.enabled,connected:cloud?.version===2}
}
