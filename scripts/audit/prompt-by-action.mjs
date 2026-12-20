// Audit du contexte (phase 2) : composition exacte du prompt de chaque action, sur un espace de travail réel, avec un faux client (aucun appel réel).
// Usage : node scripts/audit/prompt-by-action.mjs [dossier-du-projet-livré]
import { cpSync, mkdtempSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const R=new URL('../../', import.meta.url).href
const { createAgentAdapter, listing } = await import(R+'adapters/agent.mjs')
const { authorise } = await import(R+'scripts/ci/core/home.mjs')
const src=process.argv[2] ?? '/mnt/DATAPOCALYPSE/git/MYRMIND-BENCH/results/palier1/runs/palier1-A-hydrosim-base-hive-r1/delivered'
const dir=mkdtempSync(join(tmpdir(),'aud-ws-')); cpSync(src,dir,{recursive:true}); authorise(dir)
const names=listing(dir); console.log('files',names.length,'bytes',names.reduce((n,p)=>n+statSync(join(dir,p)).size,0))
const empty={read:[],files:[],summary:'done',lesson:'',blocked:'',tasks:[]}
const calls={
 organize:{action:'organize',task:null,writeSet:[],brief:'Objective: Build HydroSim ...'},
 decide:{action:'decide',task:null,writeSet:[],brief:'You are peer-1 ... Candidate actions ...\nTasks:\n- goal [ready] Build',vocabulary:'hive vocabulary'},
 steer:{action:'steer',task:null,writeSet:[],brief:'You are the orchestrator.'},
 produce:{action:'produce',task:'goal',writeSet:names,brief:null},
 repair:{action:'repair',task:'goal',writeSet:names,brief:null},
 reply:{action:'reply',task:'goal',writeSet:names,brief:null},
 verify:{action:'verify',task:'goal',writeSet:names,brief:null},
}
for (const [k,c] of Object.entries(calls)) {
  const backend={resume:false,ask:async()=>({text:JSON.stringify(k==='verify'?{read:[],verdict:'pass',reasons:'ok'}:k==='reply'?{read:[],text:'ok'}:empty),raw:'',usage:{source:'measured',input:1,output:1}})}
  const adapter=createAgentAdapter({workspace:dir,sessions:new Map(),backends:{x:backend}})
  adapter.start({activation:'a1',agent:'p',kind:'cognitive',model:'x',prompt:'Objective: o',promptParts:[{name:'objective',chars:12}],revision:1,configuration:{group:'x',modality:'managed'},...c})
  let done=null; while(!done) done=await adapter.next(Date.now()+2000)
  const comp=done.usage?.composition
  console.log(k.padEnd(9),'chars',String(done.usage?.promptChars).padStart(6), JSON.stringify(Object.fromEntries(Object.entries(comp?.chars??{}).filter(([,v])=>v))))
}
