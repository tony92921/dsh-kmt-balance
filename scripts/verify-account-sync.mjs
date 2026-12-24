import fs from 'node:fs'
import assert from 'node:assert/strict'
import ts from 'typescript'
// Execute the actual hook source with a deterministic minimal hook scheduler.
// No credentials, browser or real network calls are involved.
let current
const equal=(a,b)=>a?.length===b?.length&&a.every((v,i)=>Object.is(v,b[i]))
const react={
 useState(initial){const h=current,i=h.cursor++;if(!(i in h.slots))h.slots[i]=initial;return [h.slots[i],v=>{h.slots[i]=typeof v==='function'?v(h.slots[i]):v;h.dirty=true}]},
 useRef(initial){const h=current,i=h.cursor++;return h.slots[i]??(h.slots[i]={current:initial})},
 useCallback(fn,deps){const h=current,i=h.cursor++;const old=h.slots[i];if(!old||!equal(old.deps,deps))h.slots[i]={fn,deps};return h.slots[i].fn},
 useEffect(fn,deps){const h=current,i=h.cursor++;const old=h.slots[i];if(!old||!equal(old.deps,deps)){h.effects.push(()=>{old?.cleanup?.();h.slots[i]={deps,cleanup:fn()}})}}
}
const compile=(file,require)=>{const out={};const js=ts.transpileModule(fs.readFileSync(new URL(file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','exports',js)(require,out);return out}
const reducer=compile('../src/shared/entry-view.ts',()=>{throw Error('Unexpected runtime import')})
const {useBalanceCard}=compile('../src/client/useBalanceCard.ts',id=>id==='react'?react:id==='./useDailyUsage'?{invalidateDailyUsage(){}}:reducer)
let intervalId=0;const timers=new Map()
globalThis.window={setInterval(fn,ms){timers.set(++intervalId,{fn,ms});return intervalId},clearInterval(id){timers.delete(id)}}
const instances=[]
function mount(remote){const h={slots:[],cursor:0,effects:[],dirty:true,remote};instances.push(h);return h}
function render(h){current=h;h.cursor=0;h.effects=[];h.dirty=false;h.value=useBalanceCard(h.remote);for(const effect of h.effects)effect()}
async function settle(){for(let n=0;n<12;n++){for(const h of instances)if(h.dirty)render(h);await Promise.resolve()}}
const snapshot={balanceCny:123,usedCny:4,todayUsedCny:1,sessionValid:true,fetchedAt:new Date().toISOString()}
const success={ok:true,value:{ok:true,value:snapshot}}
let result=success, deferred
const remote={getBalance:async()=>deferred?await deferred:result,refreshBalance:async()=>result,logout:async()=>({ok:true,value:{revoked:true}})}
const settings=mount(remote),dock=mount(remote)
await settle()
assert.equal(settings.value.view.sessionValid,true)
assert.equal(dock.value.snapshot.balanceCny,123)
assert.equal([...timers.values()].filter(x=>x.ms===60000).length,2)
console.log('ok: healthy reads hydrate settings and composer')
let release
deferred=new Promise(resolve=>{release=resolve})
const pending=dock.value.refreshQuietly();await settle()
await settings.value.signOut();await settle()
assert.equal(settings.value.view.note,'state.signedOut')
assert.equal(dock.value.snapshot,undefined)
assert.equal(dock.value.view.sessionValid,false)
assert.equal(timers.size,0)
release(success);await pending;await settle();deferred=undefined
assert.equal(dock.value.snapshot,undefined)
console.log('ok: logout clears both views and timers; late reads cannot restore balance')
result={ok:true,value:{ok:false,error:'login expired',sessionValid:false,recovering:true}}
await settings.value.refresh();await settle()
assert.equal(dock.value.view.note,'state.recovering')
assert.ok([...timers.values()].some(x=>x.ms===2500))
console.log('ok: browser login recovery propagates waiting state')
result=success
await settings.value.refreshQuietly();await settle()
assert.equal(dock.value.view.sessionValid,true)
assert.equal(dock.value.snapshot.balanceCny,123)
assert.ok(![...timers.values()].some(x=>x.ms===2500))
console.log('ok: recovered login updates both views and stops recovery polling')
result={ok:false,error:'transport error'}
await settings.value.refresh();await settle()
assert.equal(settings.value.view.note,'state.error')
assert.equal(settings.value.view.sessionValid,false)
console.log('ok: transport errors do not claim a valid login')
for(const h of instances)for(const slot of h.slots)slot?.cleanup?.()
assert.equal(timers.size,0)
console.log('all account synchronization checks passed')
