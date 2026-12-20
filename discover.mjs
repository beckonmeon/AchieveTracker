// Only text and known ids leave the detached template.
function fragment(html){
  const t=document.createElement('template')
  t.innerHTML=html
  const root=t.content
  root.querySelectorAll('script,style,svg,noscript,template,object,form,iframe').forEach(n=>n.remove())
  return root
}
const clean=s=>s.replace(/\s+/gu,' ').trim()
export const steamGuide=id=>'https://steamcommunity.com/sharedfiles/filedetails/?id='+id
export function candidates(html,app){
  const result=[]
  for(const a of fragment(html).querySelectorAll('a[data-publishedfileid][data-appid]')){
    const id=a.dataset.publishedfileid
    const name=clean(a.querySelector('.workshopItemTitle')?.textContent||'')
    if(a.dataset.appid!==app||!/^\d{1,15}$/.test(id)||!name)continue
    if(/save files?|^сохранени[ея]\s*[-–—]|скачать|перенос сохран|сохранения для|озвучк|not updated|\[ger\]/i.test(name))continue
    const score=(/достижен/i.test(name)?6:0)+(/walkthrough|прохождени|roadmap|маршрут/i.test(name)?8:0)+
      (/достижен|achievement|трофе/i.test(name)?5:0)+(/100\s*%|полно[еы]|всех/i.test(name)?4:0)+
      (/глава|акт\s+\d|chapter|collectibles|концов|ending/i.test(name)?2:0)
    if(score && !/\[pt-br\]|logros|ruta detallada|realizações|errungenschaften/i.test(name))result.push({id,name,score})
  }
  return result.sort((a,b)=>b.score-a.score)
}
function lines(root){
  const parts=[]
  function visit(n){
    if(n.nodeType===3){parts.push(n.data.replace(/\s+/g,' '));return}
    if(n.nodeType!==1)return
    if(n.matches('img,video,.bb_code'))return
    const block=n.matches('div,ul,ol,li,br,p,h1,h2,h3,tr,td')
    if(block)parts.push('\n')
    for(const child of n.childNodes)visit(child)
    if(block)parts.push('\n')
  }
  visit(root)
  return parts.join('').split('\n').map(clean).filter(Boolean)
}
export function readSource(html,app,id){
  const root=fragment(html)
  if(![...root.querySelectorAll('a[data-appid][href*="store.steampowered.com/app/"]')].some(a=>a.dataset.appid===app))
    throw Error('В руководстве не подтверждён AppID этой игры.')
  const sections=[]
  const name=clean(root.querySelector('.workshopItemTitle')?.textContent||'Steam '+id)
  const author=clean(root.querySelector('.guideAuthors')?.textContent||'').replace(/^By /,'')
  for(const s of root.querySelectorAll('.guide.subSections .subSection')){
    const title=clean(s.querySelector('.subSectionTitle')?.textContent||'')
    const body=s.querySelector('.subSectionDesc')
    if(!title||!body)continue
    const rows=[]
    for(const tr of body.querySelectorAll('.bb_table_tr,tr')){
      const cells=[...tr.children].filter(c=>c.matches('.bb_table_td,td')).map(c=>lines(c).join(' ')).filter(Boolean)
      if(cells.length>=2)rows.push(cells)
    }
    const videos=[...body.querySelectorAll('.sharedFilePreviewYouTubeVideo')].map(n=>n.id).filter(v=>/^[\w-]{11}$/.test(v))
    sections.push({title,lines:lines(body),rows,video:videos.length===1?'https://youtu.be/'+videos[0]:'',url:steamGuide(id)+(/^\d+$/.test(s.id)?'#'+s.id:'')})
  }
  if(!sections.length)throw Error('Steam не отдал текст руководства.')
  return {id,name,author,sections,url:steamGuide(id)}
}
export async function discover(app,request,report,chosen=''){
  report('Ищу руководства по игре в Steam Community…')
  const listing=await Promise.allSettled(['ru','all'].map(async page=>candidates((await request(page)).html,app)))
  const [ru,all]=listing.map(r=>r.value||[])
  if(listing.every(r=>r.status==='rejected'))throw listing[0].reason
  const ids=[...new Set([chosen,...ru.slice(0,2).map(x=>x.id),...all.slice(0,3).map(x=>x.id)].filter(Boolean))]
  if(!ids.length)throw Error('Не нашёл публичных руководств по прохождению этой игры.')
  const results=[],skipped=[]
  for(let i=0;i<ids.length;i++){
    const id=ids[i]
    report('Ищу главы, условия и развилки в источнике '+(i+1)+' из '+ids.length+'…')
    try{results.push(readSource((await request(id)).html,app,id))}
    catch(e){if(id===chosen)throw e;skipped.push(id)}
  }
  if(!results.length)throw Error('Источники не отдали доступный текст для выбранной игры.')
  return {results,skipped}
}
