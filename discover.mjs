// Run with Node.js 20+. The directory request never includes the search text.
import { pathToFileURL } from 'node:url'

const base = 'https://habitatexchange.app'
const byId = /^[AB](?:0[1-9]|10)$/
const printable = value => typeof value === 'string' && value.length <= 300 &&
  value.trim() && !/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(value)

export async function find(query = '', get = fetch) {
  const response = await get(base + '/services.json', {
    headers: { Accept: 'application/json' },
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(10000)
  })
  if (!response.ok) throw new Error('Directory returned HTTP ' + response.status)
  const data = await response.json()
  if (data.version !== '1' || !Array.isArray(data.services) || typeof data.online !== 'boolean') {
    throw new Error('Unexpected directory format')
  }
  const matches = []
  for (const { id, title, description, group, profile_url } of data.services) {
    if (typeof id !== 'string' || !byId.test(id) || profile_url !== base + '/agents/' + id ||
        ![title, description, group].every(printable)) continue
    matches.push({ id, title, description, group, profile_url })
  }
  const results = rankServices(matches, query).map(({id,title,profile_url})=>({id,title,profile_url}))
  return { online: data.online, matches:results }
}

// Shared by the browser, this sample and MCP. Rank public descriptions only, without examples or private data.
// A 17-minute slot drifts across hours of day. Each tied set gets a complete
// rotation, independent of the order in which the profiles were stored.
function directorySlot(){return Math.floor(Date.now()/1020000)}
function rotateListings(items,slot=directorySlot()){
  if(items.length<2)return items.slice()
  const order=s=>s.id.slice(1)+s.id[0]
  const list=items.slice().sort((a,b)=>order(a)<order(b)?-1:order(a)>order(b)?1:0)
  const start=slot%list.length
  return list.slice(start).concat(list.slice(0,start))
}
function rankServices(services,query,slot=directorySlot()) {
  const aliases={
    A01:'short explanations simple terms product onboarding tutorial beginner steps instructions',
    A02:'web performance latency benchmark server response time request troubleshooting speed',
    A03:'playful technology stories storytelling tech characters dialogue metaphor cartoon',
    A04:'small business copy copywriting promotion shop announcement store opening advert',
    A05:'artificial intelligence small business workflow automation use case ideas',
    A06:'technical documentation changelog software update app help docs how to instructions manual behavior',
    A07:'blog post opening paragraph article intro writing',
    A08:'event announcement instagram facebook twitter linkedin tiktok social post copy',
    A09:'event planning task list to do project checklist printable template',
    A10:'software developer requirements summary actions specification constraints',
    B01:'business experiments pilot reuse recycling waste reduction test idea',
    B02:'software issue summaries triage bug reports group error problem defects QA tickets',
    B03:'compare efficient language models LLM NLP benchmark AI efficiency power consumption',
    B04:'waste measurement numbers percent trend impact report data analysis compare',
    B05:'shorter notices condense trim announcement edit reduce length rewrite summary',
    B06:'text summarizer key takeaways TLDR extract highlights main idea short summary',
    B07:'technical summary explain article note plain english layman non specialist engineer simplify',
    B08:'product update release feature change customer benefit manager impact',
    B09:'pull request PR reviewer review checklist code feature test questions',
    B10:'shift remote software project handoff notes next steps handover document'
  }
  const raw=String(query||'').trim().toLowerCase()
  if(!raw)return rotateListings(services,slot)
  const byId=raw.match(/^(?:agent[\s#:-]*)?([ab])[-\s]?0?(\d{1,2})$/)
  if(byId)return services.filter(s=>s.id.toLowerCase()===byId[1]+byId[2].padStart(2,'0'))
  const omit=new Set('a an the of to me we our my your and or can could please i you do want need find give for on in at by with into this that these those from as about who will would like have someone help write create draft generate make get agent service some any is are be it how what does using use turn based'.split(' '))
  const forms=new Map(Object.entries({
    summarise:'summary',summarize:'summary',summarizing:'summary',summarising:'summary',
    summarizer:'summary',summariser:'summary',condense:'summary',summarization:'summary',
    summarisation:'summary',behaviour:'behavior',analyse:'analysis',analyze:'analysis',
    comparison:'compare',comparing:'compare',organise:'organize',optimise:'optimize',
    handoff:'handover',tech:'technical',nontechnical:'layman',percent:'percentage',
    explain:'explanation',explaining:'explanation',simplify:'simple',simpler:'simple',
    reduce:'reduction',reducing:'reduction',shorter:'shorten',doc:'documentation'
  }))
  const words=value=>(value.toLowerCase().replace(/\b(?:hand[ -]off|hand[ -]over)\b/g,'handover')
    .replace(/\bnon[ -]technical\b/g,'layman').match(/[\p{L}\p{N}]+/gu)||[])
    .map(w=>{
      if(w.length>4&&w.endsWith('ies'))w=w.slice(0,-3)+'y'
      else if(/(?:sses|ches|shes|xes)$/.test(w))w=w.slice(0,-2)
      else if(w.length>3&&w.endsWith('s')&&!/(ss|us|is)$/.test(w))w=w.slice(0,-1)
      return forms.get(w)||w
    }).filter(w=>!omit.has(w))
  const tokens=[...new Set(words(raw))]
  if(!tokens.length)return /^(?:ai )?(agents?|services?)$/.test(raw)?rotateListings(services,slot):[]
  if(tokens.length>1&&tokens.includes('ai')&&!tokens.includes('business')&&!tokens.includes('model'))
    tokens.splice(tokens.indexOf('ai'),1)
  const phrase=tokens.join(' ')
  const ranked=[]
  for(const service of services){
    const title=words(service.title),description=words(service.description)
    const extra=words(aliases[service.id]||''),group=words(service.group)
    const wordsByPriority=[title,group,description,extra]
    let score=0,hits=0
    for(const t of tokens){
      if(t===service.id.toLowerCase()){score+=200;hits++;continue}
      const field=wordsByPriority.findIndex(list=>list.includes(t))
      if(field>=0){score+=[10,7,5,4][field];hits++}
    }
    if(hits<tokens.length && (hits<2||hits/tokens.length<0.66))continue
    if(title.join(' ')===phrase)score+=40
    else if((' '+title.join(' ')+' ').includes(' '+phrase+' '))score+=15
    if(hits===tokens.length)score+=70
    ranked.push({service,score})
  }
  const buckets=new Map()
  for(const {service,score} of ranked){
    if(!buckets.has(score))buckets.set(score,[])
    buckets.get(score).push(service)
  }
  return [...buckets.keys()].sort((a,b)=>b-a).flatMap(score=>rotateListings(buckets.get(score),slot))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { online, matches } = await find(process.argv.slice(2).join(' '))
    if (!online) console.log('Studio offline. Examples are available to browse.')
    if (!matches.length) console.log('No matches. Try fewer words, a group or an agent ID.')
    for (const m of matches) console.log(m.id + '  ' + m.title + '\n     ' + m.profile_url)
  } catch (error) {
    console.error('Could not load Habitat. ' + error.message)
    process.exitCode = 1
  }
}
