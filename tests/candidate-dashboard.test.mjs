// Run with: npm test
// Isolated: in-memory storage and a stubbed fetch. Nothing reaches the real backend.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';

const bundle = join(tmpdir(), `psychometric-api-${process.pid}.mjs`);
buildSync({ entryPoints: ['src/services/apiService.ts'], bundle: true, format: 'esm', platform: 'node', define: { 'import.meta.env': '{}' }, outfile: bundle, logLevel: 'error' });

const browser=()=>{const m=new Map();return{getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),key:i=>[...m.keys()][i]??null,get length(){return m.size}}};
globalThis.fetch=async()=>({ok:true,json:async()=>({success:true,data:[]})});
console.log=()=>{};
let n=0; const load=async ls=>{globalThis.localStorage=ls;globalThis.window={localStorage:ls,location:{pathname:'/'}};return(await import(pathToFileURL(bundle).href+'?t='+(n++))).ApiService};
const t=(name,fn)=>test(name,fn);
const pad=x=>String(x).padStart(2,'0');const d=o=>{const x=new Date(Date.now()+o*864e5);return`${x.getFullYear()}-${pad(x.getMonth()+1)}-${pad(x.getDate())}`};
const ls=browser(); let A=await load(ls);
const mk=e=>A.createCandidate({Full_Name:'T '+e,Primary_Email:e+'@example.test'}).Candidate_ID;
const b=(name,o,extra={})=>A.createBatch({Batch_Name:name,Laboratory_Name:'',Maximum_Capacity:20,Set_Code:'SET_B',Assessment_Date:d(o),Start_Time:'00:00',End_Time:'23:59',Status:'ACTIVE',...extra});
const st=id=>A.getCandidateDashboard(id).assessments.map(a=>a.status);
const none=mk('none'),open=mk('open'),future=mk('future'),past=mk('past'),off=mk('off');
const wait=()=>new Promise(r=>setTimeout(r,5));
const bo=b('Open',0);await wait();const bf=b('Future',3);await wait();const bp=b('Past',-3);await wait();const bx=b('Off',0);
const assign=(batch,id)=>{const all=A.getBatches();return A.assignCandidatesToBatch(batch.Batch_ID,[id])};
let uniq=new Set(A.getBatches().map(x=>x.Batch_ID)).size;
await t('batch IDs are unique in this run',()=>assert.equal(uniq,4));
assign(bo,open);assign(bf,future);assign(bp,past);assign(bx,off);A.updateBatch(bx.Batch_ID,{Status:'INACTIVE'});
await t('order and titles: Communication, Aptitude, Psychometric',()=>assert.deepEqual(A.getCandidateDashboard(open).assessments.map(a=>[a.order,a.id,a.title]),[[1,'ASM_COMPREHENSION','Communication, English & Comprehension'],[2,'ASM_APTITUDE','Aptitude & Reasoning'],[3,'ASM_EI_SITUATIONAL','Basic Psychometric Assessment']]));
await t('titles match question content',()=>{const s=id=>A.getQuestionBank(id,'SET_A')[0];assert.ok(s('ASM_COMPREHENSION').Passage_Text);assert.match(s('ASM_APTITUDE').Section_Name,/Arithmetic/)});
await t('no batch: locked, no set shown',()=>{assert.deepEqual(st(none),['LOCKED','LOCKED','LOCKED']);assert.equal(A.getCandidateDashboard(none).setCode,undefined)});
await t('open window: available',()=>assert.deepEqual(st(open),['AVAILABLE','AVAILABLE','AVAILABLE']));
await t('before window: not started',()=>assert.deepEqual(st(future),['NOT_STARTED','NOT_STARTED','NOT_STARTED']));
await t('after window: locked',()=>assert.deepEqual(st(past),['LOCKED','LOCKED','LOCKED']));
await t('inactive batch: locked',()=>assert.deepEqual(st(off),['LOCKED','LOCKED','LOCKED']));
const at=A.startAssessmentAttempt(open,'ASM_COMPREHENSION',30,'SET_B');
await t('in progress, and reopening resumes the same attempt',()=>{assert.equal(st(open)[0],'IN_PROGRESS');assert.equal(A.startAssessmentAttempt(open,'ASM_COMPREHENSION',30,'SET_B').Attempt_ID,at.Attempt_ID)});
await t('another set is refused',()=>assert.throws(()=>A.startAssessmentAttempt(open,'ASM_APTITUDE',30,'SET_A'),/Unauthorized/));
A.submitAssessmentAttempt(at.Attempt_ID);
await t('completed counts 1/3 and cannot restart',()=>{const x=A.getCandidateDashboard(open);assert.equal(x.completedCount,1);assert.equal(x.assessments[0].status,'COMPLETED');assert.throws(()=>A.startAssessmentAttempt(open,'ASM_COMPREHENSION',30,'SET_B'),/already been completed/)});
await t('dashboard data contains no scores, answers or other sets',()=>assert.doesNotMatch(JSON.stringify(A.getCandidateDashboard(open)),/score|marks|correct|rank|SET_[AC]/i));
await t('outdated titles cached by an earlier release are corrected',()=>{const m=JSON.parse(ls.getItem('tg_db_5_assessments_v5'));m.forEach(x=>x.Assessment_Name='Old');ls.setItem('tg_db_5_assessments_v5',JSON.stringify(m));assert.match(A.getAssessmentMaster()[0].Assessment_Name,/Communication/)});
ls.setItem('tg_old_cache_v3','x');const q=A.getQuestionBank()[0];A.updateQuestion(q.Question_ID,{Explanation:'EDITED'});
A=await load(ls);
await t('F2: batches and question edits survive reload, obsolete cache is still removed',()=>{assert.equal(A.getBatches().length,4);assert.equal(A.getQuestionBank()[0].Explanation,'EDITED');assert.equal(ls.getItem('tg_old_cache_v3'),null);assert.equal(st(open)[0],'COMPLETED')});
