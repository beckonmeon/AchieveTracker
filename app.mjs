import {catalog} from './catalog.mjs'
import {webLink} from './guides.mjs'
import {SteamClient, createState, gameKey, interval, progress, update} from './tracker.mjs'

const $ = id => document.getElementById(id)
const node = (tag, text, cls) => {
  const el = document.createElement(tag)
  if (text) el.textContent = text
  if (cls) el.className = cls
  return el
}
function button(text, fn, cls) {
  const b = node('button', text, cls)
  b.onclick = fn
  return b
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg')
  const use = document.createElementNS(svg.namespaceURI,'use')
  use.setAttribute('href','#'+name)
  svg.append(use)
  svg.setAttribute('aria-hidden','true')
  return svg
}
function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : JSON.parse(raw)
  } catch { $('storageError').hidden = false; return fallback }
}
function write(key, value) {
  try { localStorage.setItem(key,JSON.stringify(value)) }
  catch { $('storageError').hidden = false }
}
function previousID() {
  try { return localStorage.getItem('last_sid') || '' } catch { return '' }
}
const client = new SteamClient()
const prefs = read('tracker:settings', {sid:'',poll:true,notify:false,app:'1771300'})
const savePrefs = () => write('tracker:settings', prefs)
const labels = {stage:'На этапе', all:'Все', pending:'Осталось', miss:'Пропускаемые', extra:'Дополнения'}
let games, game, state, view, timer, toastTimer, inFlight, error, filter
let session = 0
const unlocked = key => view.done.has(key)
const nameOf = key => game.items.find(i => i.steamNum === key).n
const stageOf = key => game.stages.find(s => s.id === key)
const titleOf = keys => keys.map(nameOf).join(' · ')
const keyForProfile = () => gameKey(prefs.app,prefs.sid)
const canNotify = 'Notification' in window && window.isSecureContext

function videoLink(url) {
  const link=node('a','▶  Видеогайд','videoLink')
  link.href=webLink(url,true)
  link.target='_blank'
  link.rel='noopener noreferrer'
  link.title='Открыть видео · '+new URL(link.href).hostname
  return link
}
function selectGame() {
  ++session
  clearTimeout(timer)
  client.cancel()
  error = ''
  inFlight = false
  game = games[prefs.app]
  $('games').value = prefs.app
  $('game').textContent = game.name
  document.title = game.name + ' · AchieveTracker'
  document.querySelector('.hero').style.backgroundImage = 'url("https://cdn.akamai.steamstatic.com/steam/apps/'+prefs.app+'/library_hero.jpg")'
  $('official').href = 'https://steamcommunity.com/achievements/'+prefs.app
  $('reference').href = game.ref || $('official').href
  $('studio').href = 'studio.html?app='+prefs.app
  const owner = previousID()
  const legacy = !prefs.sid || prefs.sid === owner ? read('manual_'+prefs.app, {}) : {}
  state = read(keyForProfile(),null) || createState(game,legacy)
  filter = 'stage'
  $('search').value = ''
  $('toast').hidden = true
  render()
  if (prefs.sid && prefs.poll) scheduleSync()
}

function alertUser(message, background = false) {
  clearTimeout(toastTimer)
  $('toast').textContent = message
  $('toast').hidden = false
  toastTimer = setTimeout(() => $('toast').hidden = true, 6500)
  if (background && document.hidden && prefs.notify && canNotify && Notification.permission === 'granted') {
    try { new Notification(game.name,{body:message,tag:'achieve-'+prefs.app}) } catch {}
  }
}
function change(changes) {
  const before = view
  state = update(game,state,changes)
  write(keyForProfile(),state)
  render()
  const newKeys = [...view.done].filter(k => !before.done.has(k))
  if (view.reload && view.reload !== before.reload) {
    alertUser('Ветка завершена. '+view.reload.fork.reload,true)
  } else if (view.current !== before.current && (view.current.alert || view.current.fork)) {
    alertUser(view.current.name+' · '+(view.current.fork?.save || view.current.alert),true)
  } else if (changes.steam && newKeys.length) {
    alertUser(newKeys.length > 3 ? 'Из Steam получено достижений — '+newKeys.length : 'Steam · '+titleOf(newKeys))
  }
}

function status() {
  $('account').querySelector('span').textContent = prefs.sid ? 'Steam · '+prefs.sid.slice(-4) : 'Подключить Steam'
  $('refresh').hidden = !prefs.sid
  $('refresh').disabled = !!inFlight
  const time = state.updated ? new Date(state.updated).toLocaleString('ru-RU',{day:'numeric', month:'short',hour:'2-digit',minute:'2-digit'}) : ''
  const mode = prefs.poll ? 'Автообновление каждые 5 мин' : 'Обновление по кнопке'
  $('status').className = error ? 'error' : state.updated ? 'good' : ''
  $('status').textContent = !prefs.sid ? 'Ручной режим' : inFlight ? 'Запрашиваем Steam…' :
    (error || mode) + (time ? ' · Данные на '+time : '')
  $('reset').hidden = !state.manual.length
}

const throttleKey = () => 'poll:' + keyForProfile()
const mayPoll = () => !document.hidden || (prefs.notify && canNotify && Notification.permission === 'granted')
let gate = {}
function readGate(){
  const key = throttleKey()
  return read(key, gate.key === key ? gate : {})
}
function storeGate(next){
  gate = {key:throttleKey(), ...next}
  write(gate.key,gate)
}
function scheduleSync() {
  clearTimeout(timer)
  if (!game || !prefs.sid || !prefs.poll || inFlight || !mayPoll()) return
  const limit = readGate()
  const due = Math.max((state.updated || 0)+interval,limit.auto || 0,limit.manual || 0)
  timer = setTimeout(()=>sync(false),Math.max(0,due-Date.now()))
}
async function sync(manual = true) {
  if (!prefs.sid || inFlight || (!manual && !mayPoll())) return
  clearTimeout(timer)
  const active = session
  const limit = readGate()
  const now = Date.now()
  if (now < (limit.manual || 0) || (!manual && now < (limit.auto || 0))) {
    if (manual) alertUser('Следующее обновление доступно через '+Math.ceil((limit.manual-now)/1000)+' сек.')
    scheduleSync()
    return
  }
  storeGate({manual:now+30_000,auto:now+30_000})
  inFlight = true
  error = ''
  status()
  try {
    const steam = await client.load(prefs.app,prefs.sid,game)
    if (!steam || active !== session) return
    storeGate({manual:Date.now()+30_000,auto:Date.now()+interval})
    if (JSON.stringify(steam) === JSON.stringify(state.steam)) {
      state.updated = Date.now()
      write(keyForProfile(),state)
    } else change({steam, updated:Date.now()})
  } catch (e) {
    if (active !== session) return
    const failures = Math.min(3,(limit.failures || 0)+1)
    const wait = Math.max(30_000,e.retryMs || 0)
    storeGate({manual:Date.now()+wait,auto:Date.now()+Math.max(wait,interval*2**(failures-1)),failures})
    error = e.message
  } finally {
    if (active === session) {
      inFlight = false
      status()
      scheduleSync()
    }
  }
}

function choose(id) {
  filter = 'stage'
  $('search').value = ''
  change({pinned:id})
  const el = $('content')
  if (el.getBoundingClientRect().top < 0 || innerWidth <= 900) el.scrollIntoView({block:'start'})
}

function route() {
  const {current,inferred} = view
  const nav = $('timeline')
  nav.replaceChildren()
  $('autoStage').setAttribute('aria-pressed',String(!state.pinned))
  $('estimate').textContent = state.pinned ? 'Этап закреплён. Оценка по достижениям — '+inferred.name+'.' :
    'Этап оценён по достижениям. После загрузки старого сохранения выберите этап вручную.'
  let extra = false
  game.stages.forEach((s,i) => {
    if (s.extra && !extra) {
      nav.append(node('div','Дополнения и режимы','divider'))
      extra = true
    }
    const items = game.items.filter(a => a.stage === s.id)
    const n = items.filter(a => unlocked(a.steamNum)).length
    const b = button(s.name,()=>choose(s.id))
    const num = node('span',String(i+1),'num')
    if (n === items.length && current !== s) num.replaceChildren(icon('check'))
    b.prepend(num)
    b.append(node('span',n+'/'+items.length,'small'))
    if (current === s) b.setAttribute('aria-current','step')
    nav.append(b)
  })
  const active = nav.querySelector('[aria-current]')
  if (innerWidth <= 900) nav.scrollLeft += active.getBoundingClientRect().left - nav.getBoundingClientRect().left
}

function notice(title,text,kind='warn') {
  const div = node('section',null,'notice')
  const heading = node('h3',title)
  heading.prepend(icon(kind))
  div.append(heading,node('p',text))
  return div
}
function guide() {
  const {current:s,branches,rules,reload} = view
  const index = game.stages.indexOf(s)
  $('step').textContent = (s.extra ? 'Дополнения' : 'Этап '+String(index+1).padStart(2,'0'))+' · '+(state.pinned ? 'Вручную' : 'Авто')
  $('chapter').textContent = s.name
  const out = $('guide')
  out.replaceChildren()
  const pending = game.items.some(i => i.stage === s.id && !unlocked(i.steamNum))
  if (s.alert && pending) out.append(notice('Перед продолжением',s.alert))
  if (s.fork && branches.length && !(s.fork.branches.some(b => b.main) && branches.length < 2)) {
    const saved = state.saves[s.id]
    const box = notice(s.fork.title,s.fork.save,'save')
    for (const b of branches) {
      const row = node('p',null,'branch')
      row.append(node('strong',titleOf(b.goals.filter(k=>!unlocked(k)))+' — '),b.text)
      box.append(row)
    }
    box.append(button(saved ? '✓ Сохранение отмечено · отменить' : 'Я сохранился',()=>{
      change({saves:{...state.saves,[s.id]:!saved}})
    }))
    out.append(box)
  }
  if (!pending) {
    out.append(node('p','Все достижения этого этапа уже получены.','complete'))
  }
  const steps = node('ol')
  for (const line of s.steps) steps.append(node('li',line))
  out.append(steps)
  if(s.video) out.append(videoLink(s.video))
  if (rules.length) {
    const box = node('div',null,'rules')
    for (const r of rules) {
      const line = node('p',r.message)
      line.prepend(node('strong','Всё прохождение'))
      box.append(line)
    }
    out.append(box)
  }
  const next = game.stages[index+1]
  $('next').hidden = !next
  $('next').onclick = () => choose(next.id)
  $('reload').hidden = !reload
  if (reload) {
    const h = node('h3','Проверьте сохранение · '+reload.fork.title)
    h.prepend(icon('sync'))
    const text = (state.saves[reload.id] ? '' : 'Убедитесь, что у вас есть копия до выбора. ') + reload.fork.reload
    $('reload').replaceChildren(h,node('p',text),button('Понятно',()=>change({reload:null})))
  }
}

function list() {
  const q = $('search').value.toLowerCase().trim()
  const matches = {
    all:()=>true, stage:i=>i.stage === view.current.id, pending:i=>!unlocked(i.steamNum),
    miss:i=>i.m, extra:i=>stageOf(i.stage).extra
  }
  $('filters').replaceChildren()
  for (const [id,label] of Object.entries(labels)) {
    if (id === 'extra' && !game.stages.some(s => s.extra)) continue
    const b = button(label,()=>{filter = id; list()})
    b.setAttribute('aria-pressed',String(filter === id))
    $('filters').append(b)
  }
  const container = $('cards')
  const open = new Set([...container.querySelectorAll('details[open]')].map(e=>e.dataset.key))
  container.replaceChildren()
  const items = game.items.filter(matches[filter]).filter(i=>[i.n,i.d,i.steam,i.hint].join(' ').toLowerCase().includes(q))
  $('total').textContent = items.length
  if (!items.length) container.append(node('p',q ? 'Ничего не найдено.' : 'Нет достижений для этого фильтра.','empty'))
  for (const item of items) {
    const k = item.steamNum
    const steam = state.steam.includes(k)
    const card = node('div',null,'card'+(unlocked(k)?' done':''))
    const img = node('img')
    img.alt = ''
    img.loading = 'lazy'
    if(item.icon) img.src = 'https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/'+prefs.app+'/'+item.icon
    img.onerror = () => {img.hidden = true}
    const body = node('div')
    body.append(node('strong',item.n))
    if (unlocked(k)) body.append(node('span',steam?'Steam':'Вручную','source'))
    else if (item.m) body.append(node('span','Пропускаемое'))
    body.append(node('p',item.d))
    if (filter !== 'stage') body.append(button(stageOf(item.stage).name+' ↗',()=>choose(item.stage),'jump'))
    if (item.hint || item.save) {
      const details = node('details')
      details.dataset.key = k
      details.open = open.has(k)
      details.append(node('summary','Как получить'))
      if (item.hint) details.append(node('p',item.hint))
      if (item.save) details.append(node('p','Сохранение · '+item.save,'save'))
      if (item.ref) {
        const link = node('a','Подробнее · '+new URL(item.ref).hostname.replace(/^www\./,''))
        link.href = item.ref
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        details.append(link)
      }
      body.append(details)
    }
    const cb = node('input')
    cb.type = 'checkbox'
    cb.checked = unlocked(k)
    cb.disabled = steam
    cb.setAttribute('aria-label',item.n)
    cb.title = steam ? 'Подтверждено в Steam' : 'Отметить вручную'
    cb.onchange = () => change({manual: cb.checked ? [...state.manual,k] : state.manual.filter(v=>v!==k)})
    if (item.video) body.append(videoLink(item.video))
    if (item.icon) card.append(img)
    card.append(body,cb)
    container.append(card)
  }
}
function render() {
  view = progress(game,state)
  const n = view.done.size
  const percent = Math.floor(n*100/game.items.length)
  $('percent').textContent = percent+'%'
  document.querySelector('progress').value = percent
  $('counts').textContent = n+' из '+game.items.length+' достижений'
  const seen = state.steam.filter(unlocked).length
  $('sources').textContent = (n === game.items.length ? 'Платина · ' : '') + 'Steam '+seen+'   ·   Вручную '+(n-seen)+'   ·   Осталось '+(game.items.length-n)
  route()
  guide()
  list()
  status()
}
$('account').onclick = () => {
  $('sid').value = prefs.sid || previousID()
  $('poll').checked = prefs.poll
  $('notifRow').hidden = !canNotify
  $('notify').checked = prefs.notify
  $('disconnect').hidden = !prefs.sid
  $('settings').showModal()
}
$('connect').onsubmit = async e => {
  e.preventDefault()
  const sid = $('sid').value.trim()
  if (!/^\d{17}$/.test(sid)) return
  const notify = canNotify && $('notify').checked && await Notification.requestPermission() === 'granted'
  if (!$('settings').open) return
  if (canNotify && $('notify').checked && !notify) alertUser('Уведомления отключены в браузере.')
  Object.assign(prefs,{sid,poll:$('poll').checked,notify})
  savePrefs()
  $('settings').close()
  selectGame()
  if (!prefs.poll) sync()
}
$('disconnect').onclick = () => {
  prefs.sid = ''
  savePrefs()
  $('settings').close()
  selectGame()
}
$('close').onclick = ()=>$('settings').close()
$('refresh').onclick = () => sync()
$('games').onchange = e => {
  prefs.app = e.target.value
  history.replaceState(null,'','?app='+prefs.app)
  savePrefs()
  selectGame()
}
$('autoStage').onclick = ()=>choose(null)
$('reset').onclick = () => {
  if (confirm('Сбросить ручные отметки только для «'+game.name+'» в этом профиле? Данные Steam сохранятся.')) change({manual:[]})
}
$('search').oninput = () => {
  if ($('search').value && filter === 'stage') filter = 'all'
  list()
}
document.addEventListener('visibilitychange',scheduleSync)
window.addEventListener('storage',e=>{
  if (!game || !prefs.sid) return
  if (e.key === keyForProfile() && e.newValue) {
    const saved = read(e.key,null)
    if (saved && saved.updated >= state.updated) {
      state = saved
      render()
    }
  }
  if (e.key === throttleKey() || e.key === keyForProfile()) scheduleSync()
})
try {
  const data = await catalog()
  games = data.games
  const order = new Set(['1771300','379430','377160','1245620',...Object.keys(games)])
  for (const id of order) if (games[id]) $('games').add(new Option(games[id].name,id))
  const wanted=new URLSearchParams(location.search).get('app')
  if (Object.hasOwn(games,wanted)) prefs.app=wanted
  if (!games[prefs.app]) prefs.app='1771300'
  $('loading').hidden = true
  document.querySelector('main').hidden = false
  selectGame()
} catch (e) {
  $('loading').hidden = false
  $('loading').textContent = 'Не удалось открыть список игр. Проверьте games.json и запустите сайт через HTTP.'
  console.error(e)
}
