import {validateGuide,maxBytes,webLink} from './guides.mjs'

// Join explicit chronology, unlock labels, chapter-indexed tables and choice labels.
// Nothing is inferred from Steam's display order or from the current published route.
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,'')
const ru=s=>/[а-яё]/i.test(s)
const num=s=>{
  if(/^\d+$/.test(s))return Number(s)
  const digits={I:1,V:5,X:10,L:50,C:100}
  let v=0
  for(let i=0;i<s.length;i++)v+=(digits[s[i]]<digits[s[i+1]]?-1:1)*digits[s[i]]
  return v
}
const chapter=/(?:^|\s)(?:chapters?|acts?|глава|главы|акт|акты|часть|part)\s*№?\s*(\d{1,3}|[ivxlc]+)(?:\s*[-–—]\s*(\d{1,3}|[ivxlc]+))?(?=$|[\s.:,()—–-])/i
const phase=/^(?:step|шаг|этап|stage)\s*\d+[\s.):-]/i
const unlock=/^(?:achievement(?: unlocked)?|trophy(?: unlocked)?|достижение(?: получено| открыто)?|получено достижение|трофей)\s*[:—–-]\s*/iu
const branch=/^(?:branch|ветка|вариант|путь|route)\s+(?:\d{1,2}|[a-zа-я])(?:\s|[:.\-—–]|$)/iu
const deadline=/(?:не убив ни|ни разу не|нельзя убивать|до (?:убийства|победы над|начала|конца главы|точки невозврата)|пропад[её]т|можно пропустить|точк[аиу] невозврата|после .{1,45} недоступ|missable|point of no return|before (?:defeating|killing|leaving))/i
const save=/(?:make (?:a )?(?:backup|save)|create (?:a )?(?:backup|save)|back up your save|save (?:here|before)|сохранитесь|сделайте (?:резервную )?копию|создайте (?:сохранение|копию)|^сохранение:)/i
const reload=/(?:restore (?:the |your )?(?:backup|save)|reload (?:the |your )?save|загрузите (?:копию|сохранение)|восстановите (?:копию|сохранение)|^загрузка:)/i
const alert=/^(?:warning|важно|внимание|предупреждение)\s*[:!]/i
const plus=/новая игра\s*\+|н[гg]\s*\+|ng\s*\+|new game plus/i
const extra=/(?:\bdlc\b|дополнение|expansion)/i
const memo=s=>s.replace(alert,'').trim()
function range(t){
  const m=t.toUpperCase().match(chapter)
  if(!m)return []
  const a=num(m[1]),b=m[2]?num(m[2]):a
  return a>0 && b>=a && b-a<25?Array.from({length:b-a+1},(_,i)=>a+i):[]
}
function indexOfItems(items){
  const index=new Map()
  for(const a of items)for(const name of [a.steam,a.n]){
    const k=norm(name)
    if(k.length>=3)index.set(k,index.has(k)&&index.get(k)!==a?null:a)
  }
  return line=>{
    const clean=line.replace(unlock,'').trim()
    const label=clean.match(/^\[([^\]]+)\]/)?.[1]||clean
    return label.length<510?index.get(norm(label)):null
  }
}
function plan(source,lookup){
  const sections=[]
  const matched=new Set()
  let explicit=0
  for(const section of source.sections){
    const nums=range(section.title)
    const marked=phase.test(section.title)||nums.length>0
    const hits=[]
    for(const [pos,line] of section.lines.entries()){
      const item=lookup(line)
      if(!item||matched.has(item.steamNum))continue
      if(!marked&&!unlock.test(line)&&!section.lines.some(l=>branch.test(l)))continue
      hits.push({item,pos});matched.add(item.steamNum)
      if(unlock.test(line))explicit++
    }
    if(hits.length)sections.push({...section,nums,hits,marked})
  }
  return {source,sections,score:sections.filter(s=>s.marked).length*3+matched.size+explicit*2,explicit}
}
// Alternate format: topical sections, e.g. "Name" followed by "Chapter 4. …".
// Group independent facts by the explicit number, never by order in a trophy list.
function numberedFacts(sources,lookup){
  const names=new Map(),best=new Map(),groups=new Map()
  for(const src of sources)for(const s of src.sections){
    if(!/уровни|главы|chapters|levels|оглавление/i.test(s.title))continue
    for(const l of s.lines){
      const m=l.match(/^(\d{1,2})[.)]\s+(.{2,55})$/)
      if(m)names.set(Number(m[1]),m[2])
    }
  }
  for(const src of sources)for(const s of src.sections){
    if(extra.test(s.title)||plus.test(s.title))continue
    const seq=[s.title.replace(/^\d+[.)]\s*/,''),...s.lines]
    for(const [i,l] of seq.entries()){
      const item=lookup(l)
      if(!item)continue
      const options=seq.slice(i+1,i+5)
      let text=''
      for(const line of options){
        if(lookup(line))break
        if(norm(line)===norm(item.d)||/^(?:секретное|сюжетное) достижение\.?$/i.test(line))continue
        text=line;break
      }
      if(!text)continue
      const tag=text.match(/(?:^|\s)(?:акт[еа]?|глав[аеуы]|уровень|уровне|chapter|act|level)\s*№?\s*(\d{1,2}|[IVXL]+)(?=$|[\s.:,()—–-])/i)
      if(/(?:в каждой|каждую главу|за всю игру|в любой главе|на каждом|in every chapter)/i.test(text))continue
      let no=tag?num(tag[1].toUpperCase()):0
      if(!no){
        const byName=[...names].filter(([,n])=>norm(n).length>=5&&norm(text).includes(norm('уровне '+n)))
        if(byName.length===1)no=byName[0][0]
      }
      if(!no||no>99)continue
      const score=(tag?.index===0?6:1)+(ru(text)?2:0)+(/сюжет|story/i.test(s.title)?1:0)
      const prev=best.get(item.steamNum)
      if(!prev||score>prev.score)best.set(item.steamNum,{item,score,no,text,url:s.url,src})
    }
  }
  for(const entry of best.values()){
    const {item,no,text,url}=entry
    if(!groups.has(no))groups.set(no,{nums:[no],title:'Глава '+no+(names.has(no)?' · '+names.get(no):''),lines:[],hits:[],marked:true,url})
    const section=groups.get(no)
    section.hits.push({item,pos:section.lines.length,origin:url})
    section.lines.push(item.n,text)
  }
  if(groups.size<2)return null
  const source=[...best.values()].sort((a,b)=>b.score-a.score)[0].src
  return {source,sections:[...groups.values()].sort((a,b)=>a.nums[0]-b.nums[0]),score:best.size+groups.size*3,numbered:true}
}

function fact(text,limit=260){
  const cleaned=text.replace(/\s+\d{1,2}\.$/,'').replace(/\s*\((?:подробнее )?(?:на )?видео[^)]*\)/ig,'').replace(/\s+/g,' ').trim()
  if(cleaned.length<=limit)return cleaned
  const sentences=cleaned.match(/[^.!?]+[.!?]+/g)||[]
  let out=''
  for(const s of sentences){if((out+s).length>limit)break;out+=s}
  return out.trim().replace(/\s+\d{1,2}\.$/,'')
}
const localized=s=>s.replace(/^(?:step|шаг|этап|stage)\s*\d+[\s.):-]+/i,'')
  .replace(/\bchapters?\b/i,m=>m.endsWith('s')?'Главы':'Глава').replace(/new game plus/ig,'NG+')
  .replace(/three endings/i,'Три концовки').replace(/postgame letters/i,'письма после титров').replace(/base-game finish/i,'финал основной игры')
  .replace(/\bmake backup ([a-z]) now, before (.+?)\./ig,'Создайте копию $1 до встречи с $2.')
  .replace(/\bmake backup ([a-z]) now\./ig,'Создайте копию $1 сейчас.')
  .replace(/restore backup ([a-z])/ig,'Восстановите копию $1')
  .replace(/\bchoose ([^.,;]+)/ig,'выберите «$1»')
  .replace(/\bdefeat ([^.,;]+?) again/ig,'снова победите $1')
  .replace(/\bdefeat ([^.,;]+)/ig,'победите $1')
  .replace(/\bbackup ([a-z])\b/ig,'копия $1')
  .replace(/\bbranch (\d+)/ig,'Ветка $1')
  .replace(/, and at ([^,]+?) выберите/g,', затем в «$1» выберите')
  .replace(/, and reach (.+?)\./ig,', затем доберитесь до «$1».')
  .replace(/, and (снова|выберите|победите)/ig,', затем $1')
  .replace(/confirm white hair/ig,'проверьте, что волосы побелели')
  .replace(/collect ([^,;.]+)/ig,'заберите «$1»').replace(/learn ([^,;.]+)/ig,'изучите «$1»')
  .replace(/decline the next playthrough(?: at the credits)?\./ig,'После титров откажитесь от начала нового цикла.')
  .replace(/([.?!] |^)(восстановите|выберите|победите|снова)/g,(_,p,w)=>p+w[0].toUpperCase()+w.slice(1))
function stageTitle(s){
  const prefix=localized(s.title).split(/\s+—\s+/)[0]
  if(s.nums.length && !ru(s.title))return prefix.replace(/ and /ig,' · ')
  if(s.lines.filter(l=>branch.test(l)).length>1)return 'Развилки и финалы'
  return localized(s.title).replace(/ and /ig,' · ').slice(0,120)
}
function optionalAction(detail){
  return detail.replace(/можно купить только точки невозврата:/ig,'Крайний срок покупки —')
    .replace(/^Требуется /i,'Нужно ').replace(/\s*\(подробнее в достижении [^)]+\)/ig,'')
    .replace(/^Прода[её]т (.+?)(\.|$)/i,'Продавец — $1$2')
    .replace(/^В сундуке/i,'Откройте сундук').replace(/^В сейфе/i,'Откройте сейф')
    .replace(/\s*ЛЕГКО ПРОПУСТИТЬ!/g,'').trim()
}
function collectReferences(sources,lookup){
  const hints=new Map(),restrictions=new Map(),rows=[],choices=[]
  for(const source of sources)for(const s of source.sections){
    const dlc=extra.test(s.title)
    const subject=lookup(s.title.replace(/^\d+[.)]\s*/,''))
    if(subject && s.lines.length){
      const label=s.lines[0].replace(/^(?:(?:секретное|сюжетное) достижение\.\s*)+/i,'').replace(/^Для получения (?:достижения )?необходимо /i,'Нужно ')
      const point=fact(label,250)
      if(point && deadline.test(point))restrictions.set(subject.steamNum,{text:point,url:s.url})
      if(point && ru(point)&& !hints.has(subject.steamNum))hints.set(subject.steamNum,{hint:point,score:1,url:s.url})
    }
    for(const [name,...cols] of s.rows){
      const text=cols.join(' ')
      if(!chapter.test(text)||name.length>110||!ru(text))continue
      const m=text.match(chapter)
      if(m.index>2)continue
      const nums=range(text)
      if(!nums.length)continue
      const body=text.slice(m.index+m[0].length).replace(/^[\s.:,–—-]+/,'')
      const place=body.match(/^["«]([^"»]+)["»]/)?.[1]||''
      const detail=fact(place?body.slice(place.length+2).replace(/^[., ]+/,''):body,340)
      if(!detail)continue
      rows.push({name,nums,place,detail,dlc,plus:plus.test(text),url:s.url})
    }
    for(const [pos,line] of s.lines.entries()){
      const item=lookup(line)
      if(item && !unlock.test(line)){
        let text=s.lines[pos+1]||''
        if(item.d && norm(text)===norm(item.d))text=s.lines[pos+2]||''
        if(lookup(text)||!ru(text)||text.length<16||/^сюжетное достижение/i.test(text))continue
        const caption=text.replace(/^(?:Акт|Глава) [IVX\d]+\.\s*/i,'')
        const hint=fact(caption,235)
        if(!hint||/^[-•]|^\d+[.)]|перечислены|список ниже|по ссылке|см\. видео|ниже в/i.test(hint)||norm(hint)===norm(item.d||'')||/^да[её]тся за убийство/i.test(hint))continue
        const score=(deadline.test(hint)?4:0)+(/(?:перед|если|купите|после|чтобы|поговор|парир|подкрасться|доступно)/i.test(hint)?2:0)+(hint.length>45?1:0)
        if(!hints.has(item.steamNum)||hints.get(item.steamNum).score<score)hints.set(item.steamNum,{hint,score,url:s.url})
      }
      const nums=range(line)
      if(!nums.length||!chapter.test(line)||line.length>120)continue
      const options=s.lines.slice(pos+1,pos+3)
      if(options.length===2 && options.every(l=>/^(?:ложь|правда|вариант [12]|ответ [12])\s*:/i.test(l))){
        const scene=line.replace(/\s*\(подробнее[^)]+\)/i,'').replace(chapter,'').replace(/^[\s.:—-]+/,'').replace(/\.$/,'')
        if(scene&&!choices.some(q=>q.nums[0]===nums[0]&&q.dlc===dlc&&norm(q.scene)===norm(scene)))choices.push({nums,dlc,scene,options,url:s.url})
      }
    }
  }
  return {rows,choices,hints,restrictions}
}
function forkFor(s,previous){
  const heads=s.lines.map((l,i)=>branch.test(l)?i:-1).filter(i=>i>=0)
  if(heads.length<2||heads.length>12)return
  const saves=[...(previous?.lines||[]),...s.lines].filter(l=>save.test(l))
  const restores=s.lines.filter(l=>reload.test(l))
  if(!saves.length||!restores.length)return
  const branches=[]
  for(const [idx,start] of heads.entries()){
    const end=heads[idx+1]??s.lines.length
    const group=s.hits.filter(h=>h.pos>start && h.pos<end)
    if(!group.length)return
    const directions=s.lines.slice(start+1,group[0].pos).filter(l=>!unlock.test(l)).map(l=>localized(memo(l)))
    if(!directions.length || idx>0&&!s.lines.slice(start+1,group[0].pos).some(l=>reload.test(l)))return
    const text=directions.join(' ')
    if(text.length>1000)return
    branches.push({goals:group.map(h=>h.item.steamNum),text,main:idx===heads.length-1})
  }
  const copies=[]
  const prepared=new Set()
  for(const l of [...(previous?.lines||[]),...s.lines]){
    const created=l.match(/make (?:a )?backup ([A-Z])\b/i)
    if(created)prepared.add(created[1].toUpperCase())
    const restored=l.match(/restore (?:the )?backup ([A-Z])\b/i)
    if(restored&&!prepared.has(restored[1].toUpperCase()))return
  }
  for(const l of saves){
    const header=localized(memo(l).split(/(?<=[.!?])\s/)[0])
    const label=header.match(/копию ([A-Z]) сейчас/)
    if(!label)copies.push(header)
    else {
      const n=branches.findIndex(b=>b.text.includes(header))
      if(n<0)return
      copies.push('Копия '+label[1]+' понадобится в ветке '+(n+1)+'. Создайте её только в указанной там точке.')
    }
  }
  const order=branches.map((b,i)=>'Ветка '+(i+1)+' — '+b.text.split(/[.,;]/)[0]).join('. ')
  return {title:'Перед выбором · веток '+branches.length,save:copies.join(' '),
    reload:'Сверьте полученные цели и доступные копии перед возвратом. '+order,branches}
}
function addStep(stage,line){
  if(line && !stage.steps.includes(line))stage.steps.push(line)
}
function goalHint(s,h){
  const line=s.lines[h.pos]
  const step=s.lines[h.pos+(unlock.test(line)?-1:1)]
  if(!step||unlock.test(step)||branch.test(step)||save.test(step)||reload.test(step))return ''
  return fact(step,215)
}
export function compose(base,sources){
  const items=base.items.map(({id,steamNum,n,steam,d,icon})=>({id,steamNum,n,steam,d,icon,stage:''}))
  const lookup=indexOfItems(items)
  const plans=sources.map(s=>plan(s,lookup)).filter(p=>p.sections.filter(s=>s.marked).length>=2).sort((a,b)=>b.score-a.score)
  const alt=numberedFacts(sources,lookup)
  if(alt && (!plans.length || alt.score>plans[0].score))plans.unshift(alt)
  if(!plans.length)throw Error('Не нашёл подтверждённый порядок глав с целями. Существующий маршрут сохранён.')
  const {sections,source}=plans[0]
  const {rows,choices,hints,restrictions}=collectReferences(sources,lookup)
  const guide={name:base.name,ref:source.url,stages:[],items,rules:[]}
  const missing=[],used=new Set([source.url])
  const stats={locations:0,choices:0,branches:0,alerts:0}
  const warnings=[]
  const covered=new Set()
  const chapterMap=new Map()
  const start=source.sections.findIndex(t=>t.url===sections[0].url)
  const intro=plans[0].numbered?[]:source.sections.slice(0,Math.max(0,start)).flatMap(t=>t.lines)
  const globalAlerts=intro.filter(l=>alert.test(l)&&!save.test(l))
  const setup=intro.filter(l=>/^(?:new game|первое прохождение|подготовка)\s*:/i.test(l))
  const explicitDLC=rows.some(r=>r.dlc)
  
  const maxBase=Math.max(...sections.filter(s=>!extra.test(s.title)&&!plus.test(s.title)).flatMap(s=>s.nums),0)
  let inDlc=false,previous=null
  for(const [idx,s] of sections.entries()){
    const prior=guide.stages.at(-1)
    if(extra.test(s.title)||explicitDLC&&plus.test(s.title)&&s.nums[0]===1&&maxBase>1)inDlc=true
    if(inDlc && !extra.test(s.title) && /^chapter|^глава/i.test(s.title) && s.nums[0]>maxBase)inDlc=false
    const stage={id:'auto-'+(idx+1),name:stageTitle(s).slice(0,120),steps:[],after:[],extra:inDlc}
    const alerts=[],fork=forkFor(s,previous)
    if(s.video)stage.video=webLink(s.video,true)
    if(fork){stage.fork=fork;stats.branches+=fork.branches.length}
    if(!idx)for(const l of setup){const goal=fact(l);if(goal)addStep(stage,goal)}
    if(!idx)for(const l of globalAlerts){
      const rule=fact(memo(l),230)
      if(rule)alerts.push(rule)
    }
    if(!fork&&s.lines.some(l=>branch.test(l)))throw Error('Не подтверждены все условия развилки «'+s.title+'». Автоматическую сборку остановили до изменения черновика.')
    const active=s.nums
    const contains=r=>r.dlc===inDlc&&active.includes(r.nums[0])&&!covered.has(inDlc+':'+r.nums[0])
    const relevant=rows.filter(r=>!r.plus && contains(r))
    const late=rows.filter(r=>r.plus&&!r.dlc)
    if(idx===sections.findIndex(t=>plus.test(t.title)))for(const r of late){
      addStep(stage,'NG+ · глава '+r.nums[0]+' · '+r.name+' — '+[r.place,r.detail].filter(Boolean).join('. '));used.add(r.url)
    }
    for(const no of active){
      const tag=active.length>1?'Гл. '+no+' · ':''
      const groups=new Map()
      for(const r of relevant.filter(x=>x.nums[0]===no)){
        const key=r.place+'|'+r.detail
        if(!groups.has(key))groups.set(key,{...r,names:new Set()})
        groups.get(key).names.add(r.name)
        used.add(r.url);stats.locations++
      }
      for(const r of groups.values()){
        const names=[...r.names].join(', ')
        const line=tag+(r.place?r.place+' · ':'')+names+' — '+optionalAction(r.detail)
        const dependency=r.detail.match(/(?:находится|лежит|можно получить|нужно найти)[^.!?]{0,60} в (?:акте|главе)\s+(\d{1,2}|[IVXL]+)(?=[\s.,])/i)
        if(dependency){
          const earlier=num(dependency[1].toUpperCase())
          const before=chapterMap.get(inDlc+':'+earlier)
          if(before && earlier<no){
            const prep='Подготовка в главе '+earlier+' для «'+names+'» в главе '+no+' · '+r.detail.slice(Math.max(0,r.detail.lastIndexOf('. ',dependency.index)+1)).trim()
            addStep(before,prep)
            if(before.steps.length>100)throw Error('Слишком много связанных заданий в одной главе.')
          }
        }
        if(deadline.test(r.detail))alerts.push(line)
        addStep(stage,line)
      }
      for(const q of choices.filter(r=>contains(r)&&r.nums[0]===no)){
        addStep(stage,tag+q.scene+' — '+q.options.join(' / '));used.add(q.url);stats.choices++
      }
      covered.add(inDlc+':'+no)
      if(!chapterMap.has(inDlc+':'+no))chapterMap.set(inDlc+':'+no,stage)
    }
    for(const line of s.lines.filter(l=>save.test(l)||alert.test(l)||deadline.test(l))){
      if(!save.test(line)&&!alert.test(line)&&!ru(line))continue
      if(fork&&save.test(line))continue
      const message=fact(save.test(line)?memo(line).split(/(?<=[.!?])\s/)[0]:memo(line),260)
      if(message)alerts.push(localized(message))
    }
    for(const h of s.hits){
      const a=h.item
      a.stage=stage.id
      const ref=hints.get(a.steamNum)
      const context=goalHint(s,h)
      if(h.origin)used.add(h.origin)
      const numberedHint=plans[0].numbered&&context?context.replace(/^(?:глава|акт|chapter|act|level)\s+[\divxl]+[.: ]+\s*/i,''):''
      const path=fork?.branches.find(b=>b.goals.includes(a.steamNum))
      if(numberedHint.length>14&&!/^(?:то же событие|в предыдущем)/i.test(numberedHint)){a.hint=numberedHint;a.ref=h.origin}
      else if(path){a.hint=path.text;a.ref=s.url}
      else if(ref){a.hint=ref.hint;a.ref=ref.url;used.add(ref.url)}
      else if(context && !lookup(context)){a.hint=localized(context);a.ref=s.url}
      const caution=restrictions.get(a.steamNum)
      if(caution){a.m=true;alerts.push(a.n+' — '+caution.text);used.add(caution.url)}
      else if(a.hint&&deadline.test(a.hint)){a.m=true;alerts.push(a.n+' — '+a.hint)}
      if(path)continue
      if(a.hint) addStep(stage,a.n+' — '+a.hint)
      else if(a.d)addStep(stage,a.d)
      else addStep(stage,'Проверьте получение «'+a.n+'».')
    }
    if(fork)for(const [i,b] of fork.branches.entries()){
      const goals=b.goals.map(k=>items.find(a=>a.steamNum===k).n)
      const details=[]
      for(const k of b.goals){
        const hit=s.hits.find(h=>h.item.steamNum===k),ctx=goalHint(s,hit)
        if(!ctx||b.text.includes(localized(ctx))||lookup(ctx))continue
        const msg=localized(ctx)
        if(!details.includes(msg))details.push(msg)
        hit.item.hint=msg
      }
      addStep(stage,'Ветка '+(i+1)+' · '+b.text+' '+details.join(' ')+' Проверьте цели — '+goals.join(', ')+'.')
    }
    if(!relevant.length&&!fork&&!plans[0].numbered){
      for(const l of s.lines){
        if(!/^(?:до |перед |поговор|найдите |отправляйтесь |откройте |вернитесь |выберите |купите |заберите |пройдите |соберите |получите )/i.test(l))continue
        const step=fact(l,230)
        if(step&&!stage.steps.some(p=>p.includes(step)))addStep(stage,step)
      }
    }
    if(prior && !inDlc){
      const prep=s.hits.filter(({item})=>restrictions.has(item.steamNum))
      for(const {item} of prep){
        guide.rules.push({at:[prior.id],goals:[item.steamNum],message:'Заранее · '+stage.name+' · '+restrictions.get(item.steamNum).text})
      }
    }
    if(alerts.length){
      if(!fork && s.lines.some(l=>save.test(l)) && sections[idx+1]?.lines.some(l=>branch.test(l)))alerts.unshift('Перед решением откройте следующий раздел и проверьте условия доступных веток.')
      stage.alert=[...new Set(alerts)].join(' • ')
      stats.alerts++
      // A late unlock can place the player in this chapter only after its deadline.
      if(prior&&!stage.extra&&!fork&&!plans[0].numbered){
        const upcoming=[...new Set(alerts)].filter(x=>deadline.test(x)||save.test(x))
        if(upcoming.length)guide.rules.push({at:[prior.id],goals:s.hits.map(h=>h.item.steamNum),message:'Заранее · '+stage.name+' · '+upcoming.join(' • ')})
      }
    }
    // A confirmed new unlock places the user in its documented chapter.
    // Don't infer that a random optional goal means the previous chapter is over.
    if(idx && !stage.extra){
      stage.after=s.hits.map(h=>h.item.steamNum)
      if(fork&&prior){
        const first=previous.lines.findIndex(l=>save.test(l))
        const before=previous.hits.filter(h=>h.pos<first).at(-1)
        if(before&&first===before.pos+1)stage.after.unshift(before.item.steamNum,...previous.hits.filter(h=>h.pos>first).map(h=>h.item.steamNum))
      }
    }
    if(stage.steps.length>100||stage.alert?.length>3000)throw Error('Раздел «'+stage.name+'» превышает лимит редактора. Черновик не изменён.')
    guide.stages.push(stage);previous=s
  }
  for(const a of items)if(!a.stage){
    a.stage='unplaced';missing.push(a.n)
    const ref=hints.get(a.steamNum)
    if(ref){a.hint=ref.hint;a.ref=ref.url;used.add(ref.url)}
  }
  for(const a of items){
    const limit=/(?:в каждой главе|в каждой локации|на каждом уровне|менее чем за|за [0-9]+ (?:ч|мин)|every chapter|in under [0-9])/i
    if(limit.test(a.d||'')&&a.stage==='unplaced'){
      guide.rules.push({at:guide.stages.filter(s=>!s.extra).map(s=>s.id),goals:[a.steamNum],message:a.n+' — '+a.d})
    }
  }
  if(missing.length){
    const steps=['В источниках не найдено точное место этих целей. Проверьте их до начала прохождения.']
    for(const a of items.filter(a=>a.stage==='unplaced').slice(0,99))if(a.hint||a.d)steps.push(a.n+' — '+(a.hint||a.d))
    guide.stages.push({id:'unplaced',name:'Цели без подтверждённой главы',steps,after:[],extra:false})
  }
  if(missing.length>items.length*0.65)throw Error('Для большинства целей не подтверждён порядок получения. Старый маршрут не изменён.')
  validateGuide(guide,true)
  const refs=sources.filter(src=>[...used].some(u=>u===src.url||u.startsWith(src.url+'#'))).map(({name,url,author})=>({name,url,author}))
  guide.sources=refs
  if(new TextEncoder().encode(JSON.stringify(guide)).length>maxBytes-1024)throw Error('Черновик не помещается в одну заявку.')
  if(guide.stages.some(s=>s.steps.some(l=>/[a-z]{3,} [a-z]{3,} [a-z]{3,}/i.test(l))))warnings.push('Часть формулировок осталась на языке источника.')
  return {guide,stats,missing,warnings}
}
