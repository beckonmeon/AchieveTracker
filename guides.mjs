// Shared by the editor and Worker. Only plain text and approved links are rendered.
export const maxBytes = 750000
export function appId(value) {
  const match = String(value).trim().match(/^(?:https:\/\/store\.steampowered\.com\/app\/)?([1-9]\d{0,9})(?:\/[^\s]*)?$/)
  if (!match) throw Error('Введите Steam AppID или ссылку на игру в магазине Steam.')
  return match[1]
}
export function webLink(value, video=false) {
  if (!value) return ''
  try {
    const u = new URL(value)
    if (u.protocol !== 'https:' || u.username || u.password || u.port) throw Error()
    if (!video) return u.href
    const host = u.hostname.replace(/^(www|m)\./,'')
    const p = u.pathname
    if ((host==='youtu.be' && /^\/[\w-]{11}$/.test(p)) ||
        (host==='youtube.com' && ((p==='/watch' && /^[\w-]{11}$/.test(u.searchParams.get('v') || '')) || /^\/(shorts|live)\/[\w-]{11}$/.test(p))) ||
        (['vkvideo.ru','vk.com'].includes(host) && /^\/video-?\d+_\d+/.test(p)) ||
        (host==='rutube.ru' && /^\/video\/[\w-]+/.test(p)) ||
        (host==='vimeo.com' && /^\/\d+/.test(p))) return u.href
  } catch {}
  throw Error(video ? 'Укажите HTTPS-ссылку на ролик YouTube, VK Видео, Rutube или Vimeo.' : 'Нужна корректная ссылка HTTPS.')
}

export function validateGuide(g, ready=false) {
  const check=(ok,msg)=>{if(!ok) throw Error(msg)}
  const line=(v,max=3000)=>typeof v==='string' && v.trim().length>0 && v.length<=max
  const optional=(v,max)=>v===undefined || v==='' || line(v,max)
  const array=(xs,max)=>Array.isArray(xs) && xs.length<=max
  const unique=(xs)=>new Set(xs).size===xs.length
  check(g && line(g.name,150),'Заполните название игры.')
  check(array(g.stages,120) && g.stages.length && array(g.items,2500) && g.items.length && array(g.rules,200),'Проверьте этапы, условия и список достижений.')
  const stages=g.stages.map(s=>s.id)
  const ids=g.items.map(i=>i.steamNum)
  const keys=(xs)=>array(xs,ids.length) && unique(xs) && xs.every(x=>ids.includes(x))
  check(unique(stages) && unique(ids),'Найдены повторяющиеся этапы или достижения.')
  if(g.sources!==undefined)check(array(g.sources,8) && g.sources.every(s=>s && line(s.name,500) && optional(s.author,500) && webLink(s.url)), 'Проверьте источники гайда.')
  webLink(g.ref)
  for(const i of g.items) {
    check(line(i.steamNum,256) && line(i.id,256) && line(i.steam,500) && line(i.n,500) && optional(i.d) && optional(i.hint) && optional(i.save) && stages.includes(i.stage),'Проверьте карточку «'+i.n+'».')
    check(!i.icon || /^[a-f0-9]+\.(jpg|png)$/i.test(i.icon),'Некорректная иконка.')
    webLink(i.video,true)
    webLink(i.ref)
  }
  for(const s of g.stages) {
    check(line(s.name,120) && /^[a-z0-9_-]{1,60}$/i.test(s.id) && keys(s.after) && (!s.afterAll || (keys(s.afterAll)&&s.afterAll.length)), 'Проверьте название и условия перехода этапа.')
    check(optional(s.alert) && array(s.steps,100) && s.steps.every(x=>line(x)),'Проверьте текст этапа «'+s.name+'».')
    if (ready) check(s.steps.length && g.items.some(i=>i.stage===s.id),'Добавьте шаги и достижения на этап «'+s.name+'».')
    webLink(s.video,true)
    if(s.fork) {
      const f=s.fork
      check(line(f.title,200) && line(f.save) && line(f.reload) && array(f.branches,12) && f.branches.length>=2 &&
        f.branches.every(b=>line(b.text) && keys(b.goals) && b.goals.length) && unique(f.branches.flatMap(b=>b.goals)),
        'Заполните название, сохранение, откат и разные цели веток на этапе «'+s.name+'».')
    }
  }
  for(const r of g.rules) check(array(r.at,120) && r.at.every(x=>stages.includes(x)) && keys(r.goals) && line(r.message),'Проверьте длительные ограничения.')
  return g
}

export function makeTemplate(id,english,russian) {
  const rows=english?.game?.availableGameStats?.achievements
  if(!rows?.length) throw Error('В Steam нет доступного списка достижений для этой игры.')
  const local=new Map((russian?.game?.availableGameStats?.achievements || []).map(a=>[a.name,a]))
  const items=rows.map(a=>{
    const ru=local.get(a.name)
    const icon=(a.icon || '').split('/').pop()
    return {id:a.name,steamNum:a.name,steam:(a.displayName || a.name).trim(),
      n:(ru?.displayName || a.displayName || a.name).trim(),
      d:(ru?.description || a.description || '').trim(),
      icon:/^[a-f0-9]+\.(jpg|png)$/i.test(icon)?icon:'',stage:'start'}
  })
  return validateGuide({name:english.game.gameName || 'Steam '+id,ref:'https://steamcommunity.com/achievements/'+id,
    stages:[{id:'start',name:'Основная игра',after:[],steps:[],extra:false}],rules:[],items})
}

// Steam has no story ordering. The author supplies the ordered milestones.
export function routeFromMilestones(guide,order) {
  if(!order.length || new Set(order).size!==order.length || order.length>119)
    throw Error('Выберите от 1 до 119 разных сюжетных достижений.')
  const g=structuredClone(guide)
  if(g.stages.length!==1 || g.stages[0].fork || g.rules.length || g.stages[0].steps.length ||
     g.stages[0].alert || g.stages[0].video || g.stages[0].after.length || g.stages[0].afterAll)
    throw Error('Автосборка доступна только для пустого маршрута.')
  const milestones=order.map((key,index)=>{
    const a=g.items.find(i=>i.steamNum===key)
    if(!a)throw Error('Цель не найдена в Steam.')
    const id='part-'+(index+1)
    a.stage=id
    return {id,name:a.n.slice(0,120),after:index?[order[index-1]]:[],extra:false,
      steps:[a.hint || a.d || 'Получите достижение «'+a.n+'».']}
  })
  if(g.items.length>order.length) milestones.push({
    id:g.stages[0].id,name:'Дополнительные цели',extra:false,after:[order.at(-1)],
    steps:['Проверьте оставшиеся достижения. Если пропустили сюжетную цель, выберите нужный этап вручную.']
  })
  milestones[0].alert='Проверьте дополнительные цели заранее. Порядок их получения и точки невозврата зависят от игры.'
  g.stages=milestones
  return validateGuide(g,true)
}
