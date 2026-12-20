import {discover} from './discover.mjs'
import {compose} from './compose.mjs'
import {catalog,api} from './catalog.mjs'
import {appId,validateGuide,webLink,maxBytes,routeFromMilestones} from './guides.mjs'
const $=id=>document.getElementById(id)
function el(tag,text='',cls=''){
  const n=document.createElement(tag)
  n.textContent=text
  if(cls) n.className=cls
  return n
}
const box=()=>el('div','','box')
const actions=(...children)=>{const a=el('div','','actions');a.append(...children);return a}
function note(text,success=false){
  const n=$($('panel').open?'message':'feedback')
  n.hidden=!text
  n.className=success?'good':''
  n.textContent=text
}
async function run(button,fn){
  note('')
  button.disabled=true
  try {await fn()} catch(e){
    note(e instanceof TypeError || e.name==='TimeoutError'?'Нет ответа. Проверьте конфигурацию Worker и подключение.':e.message)
  } finally {button.disabled=false}
}
function bind(id,fn){
  const b=$(id)
  b.onclick=()=>run(b,fn)
}
function button(label,fn,cls=''){
  const b=el('button',label,cls)
  b.onclick=()=>run(b,fn)
  return b
}
function field(name,value,fn,opts={}){
  const label=el('label','','field')
  const input=el(opts.rows?'textarea':'input')
  if(opts.rows) input.rows=opts.rows
  if(opts.password){input.type='password';input.autocomplete='off'}
  input.value=value || ''
  input.placeholder=opts.hint || ''
  input.oninput=()=>fn(input.value)
  label.append(el('span',name),input)
  return label
}
function check(name,value,fn){
  const label=el('label','','check')
  const cb=el('input')
  cb.type='checkbox'
  cb.checked=!!value
  cb.onchange=()=>fn(cb.checked)
  label.append(cb,name)
  return label
}
function select(name,choices,value,fn) {
  const label=el('label','','field')
  const input=el('select')
  for(const [k,v] of choices) input.add(new Option(v,k))
  input.value=value
  input.onchange=()=>fn(input.value)
  label.append(el('span',name),input)
  return label
}
function modal(title,...content){
  $('heading').textContent=title
  $('sheet').replaceChildren(...content)
  $('message').hidden=true
  if(!$('panel').open) $('panel').showModal()
  $('panel').scrollTop=0
}
$('close').onclick=()=>$('panel').close()
$('panel').onclose=()=>$('sheet').replaceChildren()

const prefix='achieve:guide:'
let data,doc,tab='route',stage=0,item=0,search=''
function local(id){
  const raw=localStorage.getItem(prefix+id)
  return raw?JSON.parse(raw):null
}
function menu() {
  const list=$('library')
  list.replaceChildren()
  const ids=new Set(Object.keys(data.games))
  for(let n=0;n<localStorage.length;n++){
    const k=localStorage.key(n)
    if(k.startsWith(prefix)) ids.add(k.slice(prefix.length))
  }
  for(const id of ids){
    const draft=local(id)
    list.add(new Option((draft?.guide.name || data.games[id]?.name || id)+(draft?' · черновик':''),id))
  }
  list.value=doc.app
}
function summary(){
  const g=doc.guide
  $('title').textContent=g.name
  $('state').textContent='AppID '+doc.app+'  ·  Этапов '+g.stages.length+'  ·  Подсказок '+g.items.filter(i=>i.hint?.trim()).length+' из '+g.items.length+
    (local(doc.app)?'  ·  Черновик в браузере':'  ·  Опубликовано')
}
function save(){
  try {
    localStorage.setItem(prefix+doc.app,JSON.stringify(doc))
    summary()
    $('library').selectedOptions[0].textContent=(doc.guide.name||doc.app)+' · черновик'
  } catch {note('Не удалось сохранить в браузере. Скачайте JSON до закрытия страницы.')}
}
function edit(obj,key){return v=>{obj[key]=v;save()}}
function input(obj,key,label,opts){return field(label,obj[key],edit(obj,key),opts)}
function video(obj){return input(obj,'video','Видеогайд · ссылка с таймкодом или без него',{hint:'https://youtu.be/…?t=90'})}
function load(id,fresh=null){
  doc=fresh||local(id)||{app:id,base:data.revisions[id]||0,guide:structuredClone(data.games[id])}
  tab='route';stage=0;item=0;search=''
  if(fresh) localStorage.setItem(prefix+id,JSON.stringify(fresh))
  menu();summary();draw()
  $('workspace').hidden=false
  $('resetDraft').hidden=!data.games[id]
  $('back').href='./?app='+id
  history.replaceState(null,'','?app='+id)
  note(doc.base!==(data.revisions[id]||0)?'Версия в каталоге изменилась. Скачайте черновик и перенесите изменения на актуальную версию.':'')
}
function assemble(){
  const order=[]
  const list=el('div','','choices'),sequence=el('ol')
  const query=field('Поиск по названию','',v=>paint(v))
  function paint(q=''){
    list.replaceChildren()
    const items=doc.guide.items
    items.forEach(a=>{
      if(![a.n,a.steam].join(' ').toLowerCase().includes(q.toLowerCase()))return
      list.append(check(a.n,order.includes(a.steamNum),chosen=>{
        if(chosen)order.push(a.steamNum)
        else order.splice(order.indexOf(a.steamNum),1)
        sequence.replaceChildren(...order.map(k=>el('li',items.find(i=>i.steamNum===k).n)))
      }))
    })
  }
  paint()
  modal('Автосборка маршрута',
    el('p','Отметьте обязательные сюжетные достижения в порядке прохождения. Каждое закроет свой этап и откроет следующий. Остальные попадут в «Дополнительные цели».'),
    el('p','После сборки перенесите пропускаемые цели к нужным главам и укажите места сохранений. Steam не передаёт эти сведения.','warning'),
    query,list,sequence,button('Создать этапы',()=>{
      doc.guide=routeFromMilestones(doc.guide,order)
      stage=0;save();draw();$('panel').close()
      note('Этапы и переходы созданы. Проверьте тексты и распределите дополнительные цели.',true)
    },'primary'))
}
function draw(){
  const g=doc.guide,s=g.stages[stage]
  const sidebar=box(),body=box(),grid=el('div','','grid')
  grid.append(sidebar,body)
  $('editor').replaceChildren(grid)
  document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)))
  const list=el('div','','choices')
  function choice(text,active,fn){
    const b=button(text,fn)
    if(active) b.setAttribute('aria-current','true')
    list.append(b)
  }
  const stages=g.stages.map(x=>[x.id,x.name])
  if(tab==='ach'){
    const a=g.items[item]
    function results(){
      list.replaceChildren()
      g.items.forEach((v,n)=>{
        if([v.n,v.steamNum,v.steam].join(' ').toLowerCase().includes(search.toLowerCase()))
          choice((v.hint?'✓  ':'')+v.n,n===item,()=>{item=n;draw()})
      })
    }
    const query=field('Поиск по названию или API Name',search,v=>{search=v;results()})
    sidebar.append(query,list,el('small','Галочка отмечает заполненные подсказки.'))
    results()
    body.append(el('h2',a.n),el('p',a.d||'В Steam нет описания.'),el('small',a.steamNum),
      select('Этап получения',stages,a.stage,edit(a,'stage')),
      check('Можно пропустить',a.m,edit(a,'m')),
      input(a,'hint','Как получить',{rows:4}),input(a,'save','Когда сохраниться и когда загрузиться',{rows:2}),
      video(a),input(a,'ref','Дополнительный материал · HTTPS'),
      actions(button('Следующая карточка →',()=>{item=(item+1)%g.items.length;search='';draw()})))
  } else {
    g.stages.forEach((v,n)=>choice((n+1)+'. '+v.name,n===stage,()=>{stage=n;draw()}))
    sidebar.append(el('h2','Этапы игры'),list)
    if(tab==='route'){
      if(g.stages.length===1 && !s.steps.length && !s.fork)
        sidebar.append(actions(button('Собрать по вехам',assemble,'primary')))
      sidebar.append(button('+ Добавить этап',()=>{
        g.stages.push({id:'s'+Date.now(),name:'Этап '+(g.stages.length+1),steps:[],after:[],extra:false})
        stage=g.stages.length-1
        save();draw()
      }),input(g,'name','Название игры'),input(g,'ref','Основной гайд · HTTPS'))
      const move=delta=>{
        const to=stage+delta
        if(to<0 || to>=g.stages.length) return
        g.stages.splice(to,0,...g.stages.splice(stage,1));stage=to;save();draw()
      }
      const del=()=>{
        if(g.stages.length===1) throw Error('Нужен хотя бы один этап.')
        if(g.rules.some(r=>r.at.includes(s.id))) throw Error('Этап используется длительным ограничением.')
        if(!confirm('Перенести его карточки в соседний этап и удалить этап вместе с развилкой?'))return
        g.stages.splice(stage,1);stage=Math.max(0,stage-1)
        for(const a of g.items) if(a.stage===s.id) a.stage=g.stages[stage].id
        save();draw()
      }
      body.append(el('h2','Маршрут · '+(stage+1)+' / '+g.stages.length),
        field('Название этапа',s.name,v=>{s.name=v;list.children[stage].textContent=(stage+1)+'. '+v;save()}),
        check('Дополнение или отдельный режим',s.extra,edit(s,'extra')),
        field('Шаги · каждый с новой строки',s.steps.join('\n'),v=>{s.steps=v.split('\n').map(l=>l.trim()).filter(Boolean);save()},{rows:5,hint:'Что сделать до перехода к следующему этапу?'}),
        input(s,'alert','Предупреждение перед продолжением',{rows:2}),video(s),
        picker('Переход на этап после любого из достижений',s.after),
        picker('Достижения этого этапа',g.items.filter(a=>a.stage===s.id).map(a=>a.steamNum),true))
      if (s.afterAll) body.append(picker('Альтернативный переход после всех целей',s.afterAll))
      body.append(actions(button('↑ Выше',()=>move(-1)),button('↓ Ниже',()=>move(1)),button('Удалить этап',del)))
    } else {
      body.append(el('h2',s.name),el('p','Выберите цели каждой ветки. После завершения одной из них трекер напомнит загрузить сохранение для оставшихся.'))
      if(!s.fork) body.append(actions(button('Добавить развилку',()=>{
        s.fork={title:'Выбор пути',save:'',reload:'',branches:[{goals:[],text:''},{goals:[],text:''}]};save();draw()
      })))
      else {
        const f=s.fork
        body.append(input(f,'title','Название развилки'),input(f,'save','Когда создать копию',{rows:2}),input(f,'reload','Как вернуться к выбору',{rows:2}))
        f.branches.forEach((b,n)=>{
          body.append(input(b,'text','Ветка '+(n+1)+' · действия',{rows:2}),picker('Цели ветки '+(n+1),b.goals),
            check('После этой ветки откат не нужен',b.main,edit(b,'main')))
          if(f.branches.length>2)body.append(button('Убрать ветку',()=>{f.branches.splice(n,1);save();draw()}))
        })
        body.append(actions(button('+ Ещё ветка',()=>{f.branches.push({goals:[],text:''});save();draw()}),
          button('Удалить развилку',()=>{if(confirm('Убрать развилку?')){delete s.fork;save();draw()}})))
      }
    }
  }
  const active=list.querySelector('[aria-current]')
  if(active) list.scrollTop=active.offsetTop-list.firstChild.offsetTop-70
}
function picker(label,keys,assign=false){
  const g=doc.guide
  const wrapper=el('div','','field')
  wrapper.append(button(label+' · '+keys.length,()=>{
    const chosen=new Set(keys),list=el('div','','choices')
    function results(query){
      list.replaceChildren()
      g.items.forEach(a=>{
        if(![a.n,a.steamNum,a.steam].join(' ').toLowerCase().includes(query.toLowerCase()))return
        const title=assign?a.n+' · '+g.stages.find(s=>s.id===a.stage).name:a.n
        const row=check(title,chosen.has(a.steamNum),yes=>yes?chosen.add(a.steamNum):chosen.delete(a.steamNum))
        if(assign && chosen.has(a.steamNum)) row.querySelector('input').disabled=true
        list.append(row)
      })
    }
    results('')
    modal(label,el('p',assign?'Отметьте достижения для переноса сюда. Чтобы убрать цель, перенесите её на другой этап.':'Выберите одну или несколько целей.'),
      field('Найти','',results),list,button('Применить',()=>{
        if(assign){for(const i of g.items)if(chosen.has(i.steamNum)) i.stage=g.stages[stage].id}
        else if(!chosen.size && keys===g.stages[stage].afterAll) delete g.stages[stage].afterAll
        else keys.splice(0,keys.length,...chosen)
        save();draw();$('panel').close()
      },'primary'))
  }))
  return wrapper
}

function download(name,obj){
  const url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}))
  const a=el('a')
  a.href=url;a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),2000)
}
function incoming(packet) {
  const id=appId(packet.app)
  if(id!==packet.app || !Number.isSafeInteger(packet.base) || packet.base<0) throw Error('Нужен файл из редактора AchieveTracker.')
  validateGuide(packet.guide)
  if(local(id) && !confirm('Заменить ваш черновик этой игры?'))return
  load(id,{app:id,base:packet.base,guide:packet.guide})
}
function external(url,label){
  const a=el('a',label+' · '+url)
  a.href=webLink(url);a.target='_blank';a.rel='noopener noreferrer'
  return a
}
function preview(packet){
  const g=validateGuide(packet.guide,true)
  const pane=el('div','','preview')
  pane.append(el('h3',g.name+' · '+g.items.length+' достижений'),el('p','Steam AppID '+packet.app+' · версия '+packet.base))
  if(g.sources?.length){
    const refs=el('details')
    refs.append(el('summary','Использованные руководства · '+g.sources.length))
    for(const src of g.sources)refs.append(external(src.url,[src.name,src.author].filter(Boolean).join(' · ')))
    pane.append(refs)
  }else if(g.ref)pane.append(external(g.ref,'Источник'))
  const prev=data.games[packet.app]
  if(prev){
    const delta=el('details'),rows=[]
    const compare=(name,old,next)=>{
      if(JSON.stringify(old)===JSON.stringify(next))return
      rows.push(el('strong',name),el('pre','Было: '+JSON.stringify(old,null,2)+'\nПредложено: '+JSON.stringify(next,null,2)))
    }
    compare('Игра, источник и ограничения',[prev.name,prev.ref,prev.rules],[g.name,g.ref,g.rules])
    compare('Порядок этапов',prev.stages.map(s=>s.id),g.stages.map(s=>s.id))
    for(const [group,key] of [['stages','id'],['items','steamNum']]){
      const old=new Map(prev[group].map(i=>[i[key],i]))
      for(const row of g[group]){compare(row.name||row.n,old.get(row[key]),row);old.delete(row[key])}
      for(const row of old.values()) compare('Удалено · '+(row.name||row.n),row,null)
    }
    delta.append(el('summary','Изменения относительно каталога · '+rows.length/2),...rows)
    pane.append(delta)
  }
  const names=keys=>keys.map(k=>g.items.find(i=>i.steamNum===k).n).join(', ')
  for(const r of g.rules) pane.append(el('p',r.message,'warning'))
  for(const s of g.stages){
    const d=el('details')
    const items=g.items.filter(i=>i.stage===s.id)
    d.append(el('summary',s.name+' · '+items.length))
    if(s.alert)d.append(el('p',s.alert,'warning'))
    if(s.after.length)d.append(el('p','Автопереход по любой цели — '+names(s.after)))
    if(s.afterAll)d.append(el('p','Автопереход по всем целям — '+names(s.afterAll)))
    const steps=el('ol')
    for(const step of s.steps)steps.append(el('li',step))
    d.append(steps)
    if(s.video)d.append(external(s.video,'Видео'))
    if(s.fork){
      d.append(el('strong',s.fork.title),el('p',s.fork.save))
      for(const b of s.fork.branches)d.append(el('p',names(b.goals)+' — '+b.text))
      d.append(el('p',s.fork.reload,'warning'))
    }
    for(const i of items){
      const card=el('div','','item')
      card.append(el('strong',(i.m?'⚠ ':'')+i.n),el('small',i.steamNum),el('p',i.d),el('p',i.hint||'Нет подсказки'))
      if(i.save)card.append(el('p',i.save,'warning'))
      if(i.video)card.append(external(i.video,'Видео'))
      if(i.ref)card.append(external(i.ref,'Материал'))
      d.append(card)
    }
    pane.append(d)
  }
  return pane
}
function publish(){
  let author='',key=''
  const pane=preview(doc)
  const bottom=el('div')
  const stale=(data.revisions[doc.app]||0)!==doc.base
  if(stale)bottom.append(el('p','Уже опубликована другая версия. Перенесите правки в актуальный гайд.','warning'))
  else if(data.enabled)bottom.append(field('Подпись автора для модератора','',v=>author=v),field('Код приглашения','',v=>key=v,{password:true}),
    button('Отправить на проверку',async()=>{
      if(!author.trim() || !key)throw Error('Заполните подпись и код приглашения.')
      const result=await api('/submit',key,{...doc,author})
      $('panel').close()
      note('Заявка №'+result.id+' отправлена. Публикация возможна после одобрения.',true)
    },'primary'))
  else bottom.append(el('p','Очередь отключена. Передайте JSON владельцу сайта для проверки.'))
  bottom.append(actions(button('Скачать гайд',()=>download('guide-'+doc.app+'.json',doc)),
    button('Скачать games.json с этой версией',()=>{
      if(confirm('Это локальная копия каталога. Публиковать её может только владелец сайта после проверки. Скачать?'))
        download('games.json',{...data.games,[doc.app]:doc.guide})
    })))
  modal('Проверка гайда',pane,bottom)
}
function review(){
  let key=''
  const pending=async()=>{
    const {pending:rows}=await api('/review',key)
    const list=el('div')
    for(const r of rows){
      list.append(actions(button('#'+r.id+' · '+r.title+' · '+r.author+' · '+r.created+' UTC',async()=>{
        const row=await api('/review?id='+r.id,key)
        const decide=async action=>{
          if(!confirm(action==='approve'?'Опубликовать этот гайд для всех?':'Отклонить заявку?'))return
          await api('/decision',key,{id:r.id,action})
          if(action==='approve'){location.reload();return}
          await pending()
        }
        modal('Заявка №'+r.id+' · '+row.author,preview(row),actions(
          button('К очереди',pending),button('Отклонить',()=>decide('reject')),
          button('Опубликовать',()=>decide('approve'),'primary')))
      })))
    }
    if(!rows.length)list.append(el('p','Нет заявок.'))
    modal('На проверке',list)
  }
  modal('Модерация',field('Код модератора','',v=>key=v,{password:true}),button('Открыть очередь',pending,'primary'))
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;draw()})
$('library').onchange=e=>load(e.target.value)
bind('autoGuide',()=>{
  let id=appId($('appid').value.trim()||doc.app)
  let key='',url=''
  const status=el('p')
  status.setAttribute('role','status')
  const launch=button('Найти данные и собрать',async()=>{
    id=appId(id)
    if(!key.trim())throw Error('Введите код автора, чтобы запустить поиск через Worker.')
    let source=''
    if(url.trim()){
      const u=new URL(webLink(url.trim()))
      source=u.searchParams.get('id')
      if(u.hostname!=='steamcommunity.com'||!/^\/sharedfiles\/filedetails\/?$/.test(u.pathname)||!/^\d{1,15}$/.test(source))throw Error('Подойдёт ссылка на руководство Steam Community.')
    }
    const selected=id
    const active=()=>status.isConnected && $('panel').open
    const report=t=>{if(!active())throw Error('Поиск отменён.');status.textContent=t}
    report('Проверяю игру…')
    const original=local(selected)?.guide||data.games[selected]||(await api('/template?appid='+selected)).guide
    const request=page=>api('/sources?appid='+selected+'&page='+page,key.trim())
    try{
      const {results,skipped}=await discover(selected,request,report,source)
      if(!active())return
      const {guide,stats,missing,warnings}=compose(original,results)
      const packet={app:selected,base:data.revisions[selected]||0,guide}
      const count=guide.stages.reduce((n,s)=>n+s.steps.length,0)
      const summary=el('p','Этапов '+guide.stages.length+' · шагов '+count+' · записей по главам '+stats.locations+' · диалогов '+stats.choices+' · веток '+stats.branches)
      const outcomes=el('div')
      if(missing.length)outcomes.append(el('p','Не определена глава для '+missing.length+' целей. Они вынесены в отдельный раздел.','warning'))
      if(skipped.length)outcomes.append(el('p','Недоступно источников — '+skipped.length+'.'))
      for(const comment of warnings)outcomes.append(el('p',comment,'warning'))
      const apply=button('Открыть в редакторе',()=>{
        if(local(selected)&&!confirm('Заменить местный черновик? Опубликованный маршрут сохранится.'))return
        load(selected,packet)
        $('panel').close()
        $('appid').value=''
        note('Маршрут собран. Сверьте развилки и сроки с источниками. Для модерации нажмите «Проверить гайд».',true)
      },'primary')
      modal('Автоматический черновик · '+guide.name,summary,outcomes,preview(packet),
        el('p','Проверьте порядок глав, условия и право на публикацию. Старый маршрут пока сохранён.'),
        actions(apply,button('Скачать черновик',()=>download('auto-'+selected+'.json',packet))))
    }catch(e){
      if(!active())return
      status.textContent=''
      if(/неизвестный адрес|GET only|Проверьте AppID/i.test(e.message))throw Error('Для поиска руководств обновите Worker до версии с /sources.')
      throw e
    }
  },'primary')
  const optional=el('details')
  optional.append(el('summary','Дополнительный источник · необязательно'),field('Руководство Steam Community','',v=>url=v))
  modal('Автоматическая сборка',el('p','Выберите игру. Мастерская найдёт открытые руководства, сопоставит действия с главами и покажет черновик с условиями и развилками.'),
    field('Steam AppID или адрес игры',id,v=>id=v),field('Код автора','',v=>key=v,{password:true}),
    optional,status,launch)
})
bind('review',review)
bind('resetDraft',()=>{
  if(confirm('Заменить локальные правки версией из каталога?')){
    localStorage.removeItem(prefix+doc.app);load(doc.app)
  }
})
bind('import',async()=>{
  const id=appId($('appid').value)
  if(data.games[id] || local(id)){load(id);note('Игра уже добавлена. Открыта текущая версия.',true);return}
  const packet=await api('/template?appid='+id)
  incoming({...packet,base:0})
  note('Список получен из Steam. Нажмите «Собрать по вехам» или заполните этапы вручную.',true)
})
bind('download',()=>download('guide-'+doc.app+'.json',doc))
bind('preview',publish)
bind('open',()=>$('file').click())
$('file').onchange=()=>run($('open'),async()=>{
  const file=$('file').files[0]
  $('file').value=''
  if(!file)return
  if(file.size>maxBytes)throw Error('Размер файла превышает 750 КБ.')
  incoming(JSON.parse(await file.text()))
})
try {
  data=await catalog()
  $('connection').textContent=data.enabled?'Черновики сохраняются в браузере. Гайды публикует модератор после проверки.':
    (data.connected?'Импорт Steam доступен. Для общей очереди подключите D1 и коды доступа.':'Worker v2 недоступен. Можно править каталог и обмениваться JSON-файлами.')
  $('review').hidden=!data.enabled
  const id=new URLSearchParams(location.search).get('app')
  load(id && /^\d+$/.test(id) && (data.games[id]||local(id))?id:'1771300')
} catch {note('Проверьте доступ к games.json и локальному хранилищу браузера.')}
