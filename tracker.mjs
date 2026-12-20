import {server} from './catalog.mjs'
export const interval = 300_000
export const gameKey = (app, sid) => 'tracker:v2:' + app + ':' + (sid || 'guest')

export function parseProgress(game, result) {
  if (!result?.ok) throw new Error('Проверьте SteamID64 и доступ к информации об играх в Steam.')
  const names = new Map(Object.entries(result.progress ?? {}).map(([n, v]) => [n.trim(), v]))
  const ids = result.progressByNum ?? {}
  const unlocked = []
  for (const item of game.items) {
    const value = Object.hasOwn(ids, item.steamNum) ? ids[item.steamNum] : names.get(item.steam)
    if (typeof value !== 'boolean') throw new Error('Неполный ответ Steam. Сохранены предыдущие данные.')
    if (value) unlocked.push(item.steamNum)
  }
  return unlocked
}

export function createState(game, legacy = {}) {
  const manual = game.items.filter(i => legacy[i.id] === true).map(i => i.steamNum)
  return { manual, steam: [], pinned: null, saves: {}, reload: null, updated: 0 }
}

export function progress(game, state) {
  const known = new Set(game.items.map(i=>i.steamNum))
  const done = new Set([...state.steam, ...state.manual].filter(k=>known.has(k)))
  const remaining = keys => keys.some(k => !done.has(k))
  const complete = branch => !remaining(branch.goals)
  const inferred = game.stages.findLast(s => s.after.some(k => done.has(k)) || (s.afterAll && !remaining(s.afterAll))) || game.stages[0]
  const current = game.stages.find(s => s.id === state.pinned) || inferred
  const rules = game.rules.filter(r => r.at.includes(current.id) && remaining(r.goals))
  const branches = current.fork?.branches.filter(b => !complete(b)) || []
  const reload = game.stages.find(s => s.id === state.reload && s.fork)
  return {done, current, inferred, rules, branches, reload}
}

// Only newly completed branches trigger a reload. Old Steam unlocks may span many runs.
export function update(game, state, changes) {
  const before = progress(game, state)
  const next = {...state, ...changes}
  const after = progress(game, next)
  for (const s of game.stages) {
    if (!s.fork) continue
    const branches = s.fork.branches
    const complete = (b, p) => b.goals.every(k => p.done.has(k))
    const finished = branches.some(b => !b.main && complete(b, after) && !complete(b, before))
    const pending = branches.some(b => !complete(b, after))
    if (finished && pending && (state.updated || !changes.steam || state.saves[s.id])) {
      next.reload = s.id
    }
    if (next.reload === s.id && (!pending || !branches.some(b => !b.main && complete(b, after)))) next.reload = null
  }
  return next
}

export class SteamClient {
  #request
  cancel() {
    this.#request?.abort()
    this.#request = null
  }
  async load(app, sid, game) {
    this.cancel()
    const request = this.#request = new AbortController()
    const timeout = setTimeout(() => request.abort(), 20000)
    try {
      const url = new URL(server)
      url.search = new URLSearchParams({appid:app,steamid:sid})
      const response = await fetch(url, {signal:request.signal, cache:'no-store', referrerPolicy:'no-referrer'})
      if (response.status === 429) {
        const retry = response.headers.get('Retry-After')
        const wait = /^\d+$/.test(retry) ? Number(retry)*1000 : Date.parse(retry)-Date.now()
        const error = new Error('Слишком много запросов. Steam временно на паузе.')
        error.retryMs = Number.isFinite(wait) && wait > 0 ? Math.min(wait,86_400_000) : interval
        throw error
      }
      if (!response.ok) throw new Error('Сервис Steam временно недоступен.')
      const result = await response.json()
      if (request === this.#request) return parseProgress(game,result)
    } catch (e) {
      if (request !== this.#request) return
      if (request.signal.aborted) throw new Error('Steam не ответил за 20 секунд.')
      if (e instanceof TypeError || e instanceof SyntaxError)
        throw new Error('Нет ответа от Worker. Проверьте сеть, SteamID64 и публичность сведений об играх.')
      throw e
    } finally {
      clearTimeout(timeout)
      if (request === this.#request) this.#request = null
    }
  }
}
