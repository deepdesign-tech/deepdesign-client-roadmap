import {getApps, initializeApp} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {getAuth,onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
 getFirestore,doc,collection,onSnapshot,getDoc,writeBatch,
 serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

// A share is a sanitized read-only snapshot, not an open /projects read permission.
// No Cloud Functions or paid infrastructure is required. Auto-sync occurs while
// an authenticated admin has this Project open; Admin can force-publish on demand.
const cfg=window.DEEPDESIGN_FIREBASE_CONFIG;
const $=id=>document.getElementById(id);
const isLegacy=!!$('workspace');
let auth,db,user=null,member=null,selected='',project=null,share=null,reviews={},finances={};
let stopProject=null,stopShare=null,stopReviews=null,stopFinances=null,stopMember=null,lastPublished='',publishing=false,queued=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const authorized=()=>!!user&&member?.role==='admin'&&member?.active!==false;
const shareURL=token=>new URL('./public-view.html',location.href).href+'#key='+encodeURIComponent(token);
function randomToken(){
 const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);
 return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function safePhase(p){
 return {
  id:String(p.id||'').slice(0,120),
  title:String(p.title||'').slice(0,160),
  label:String(p.label||'').slice(0,80),
  detail:String(p.detail||'').slice(0,2000),
  assignee:String(p.assignee||'').slice(0,120),
  durationDays:typeof p.durationDays==='number'?p.durationDays:null,
  dueDate:String(p.dueDate||'').slice(0,10),
  tasks:(Array.isArray(p.tasks)?p.tasks:[]).slice(0,100).map(t=>({
   id:String(t.id||'').slice(0,120),label:String(t.label||'').slice(0,300)
  }))
 };
}
function safeProjection(){
 const definitions=(Array.isArray(project?.phaseDefinitions)?project.phaseDefinitions:[]).slice(0,30).map(safePhase);
 const phases={},signoffs={};
 for(let i=0;i<definitions.length;i++){
  const d=definitions[i],raw=project?.phases?.[d.id]||project?.phases?.[String(i)]||{};
  const checked={};
  for(let j=0;j<d.tasks.length;j++){
   const t=d.tasks[j];
   checked[t.id]=Boolean(raw.tasks?.[t.id]??raw.tasks?.[String(j)]);
  }
  phases[d.id]={
   status:['todo','doing','review','done'].includes(raw.status)?raw.status:'todo',
   deliveredDate:String(raw.deliveredDate||'').slice(0,10),
   tasks:checked
  };
  const r=reviews[d.id]||{};
  signoffs[d.id]=(r.reviewedByRole==='admin'&&['approved','changes_requested','pending'].includes(r.status))?r.status:'pending';
 }
 return {
  projectId:selected,enabled:true,name:String(project?.name||selected).slice(0,200),
  status:['active','paused','completed','archived'].includes(project?.status)?project.status:'active',
  phaseDefinitions:definitions,phases,reviews:signoffs,
  showPaymentStatus:project?.showFinancesToClients===true&&project?.status!=='archived'
 };
}
// Only the per-Phase contract amount and payment state are shared; no bank/transfer details.
function safePaymentProjection(){
 const definitions=(Array.isArray(project?.phaseDefinitions)?project.phaseDefinitions:[]).slice(0,30);
 const statuses={};
 if(project?.showFinancesToClients!==true||project?.status==='archived')return {projectId:selected,statuses};
 for(const phase of definitions){
  const id=String(phase.id||'');
  const raw=finances[id];
  if(raw&&['unpaid','partial','paid'].includes(raw.paymentStatus)
     &&typeof raw.amount==='number'&&Number.isFinite(raw.amount)&&raw.amount>=0){
    statuses[id]={amount:raw.amount,paymentStatus:raw.paymentStatus};
  }
 }
 return {projectId:selected,statuses};
}
function note(s,bad=false){
 const el=$('publicShareMessage');if(!el)return;
 el.textContent=s;el.className=bad?'error':'ok';
}
function render(){
 const field=$('publicShareUrl'),badge=$('publicShareStatus');
 if(!field)return;
 const active=!!share?.enabled;
 if(badge)badge.textContent=!selected?'เลือก Project ก่อน':active?'เปิดแชร์ด้วยลิงก์แล้ว':'ยังไม่เปิดแชร์';
 field.value=active?shareURL(share.token):'';
 for(const [id,disabled] of [
  ['publicSharePublish',active||!selected],
  ['publicShareCopy',!active],['publicShareRevoke',!active],
  ['publicShareRegenerate',!active],['publicShareRefresh',!active]
 ])if($(id))$(id).disabled=disabled;
 const old=$('copyClientLink');
 if(old){old.textContent='คัดลอกลิงก์ดูโดยไม่ล็อกอิน';old.title=active?'คัดลอกลิงก์แบบดูอย่างเดียว':'เปิดแชร์ด้วยลิงก์ก่อน';}
}
async function pushPublic(force=false){
 if(!authorized()||!share?.enabled||!project||!selected)return;
 const token=share.token,id=selected,payload=safeProjection(),payments=safePaymentProjection();
 const serialized=JSON.stringify({payload,payments});
 if(!force&&lastPublished===token+':'+serialized)return;
 if(publishing){queued=true;return;}
 publishing=true;
 try{
  const batch=writeBatch(db);
  batch.set(doc(db,'publicRoadmaps',token),{...payload,updatedAt:serverTimestamp()});
  batch.set(doc(db,'publicRoadmapPayments',token),{...payments,updatedAt:serverTimestamp()});
  await batch.commit();
  if(id===selected){lastPublished=token+':'+serialized;if(force)note('อัปเดต Roadmap และสถานะชำระเงินล่าสุดแล้ว');}
 }catch(e){if(id===selected)note('ซิงก์ลิงก์ไม่สำเร็จ: '+e.message,true);}
 finally{publishing=false;if(queued){queued=false;void pushPublic();}}
}
async function activate(){
 if(!authorized()||!selected||!project)return note('กรุณาเลือก Project ก่อน',true);
 const token=randomToken();
 const old=share?.token;
 if(old&&!confirm('เปลี่ยนลิงก์ใหม่จะทำให้ลิงก์เดิมใช้ไม่ได้ ยืนยันหรือไม่?'))return;
 const btn=$('publicSharePublish')||$('publicShareRegenerate');if(btn)btn.disabled=true;
 try{
  const batch=writeBatch(db);
  batch.set(doc(db,'publicRoadmaps',token),{...safeProjection(),updatedAt:serverTimestamp()});
  batch.set(doc(db,'publicRoadmapPayments',token),{...safePaymentProjection(),updatedAt:serverTimestamp()});
  batch.set(doc(db,'projectShares',selected),{
   projectId:selected,token,enabled:true,
   updatedAt:serverTimestamp(),updatedBy:user.uid
  });
  if(old){
   const previous=await getDoc(doc(db,'publicRoadmaps',old));
   if(previous.exists())batch.update(previous.ref,{enabled:false,updatedAt:serverTimestamp()});
   batch.delete(doc(db,'publicRoadmapPayments',old));
  }
  await batch.commit();
  share={projectId:selected,token,enabled:true};
  lastPublished=token+':'+JSON.stringify({payload:safeProjection(),payments:safePaymentProjection()});
  note(old?'สร้างลิงก์ใหม่สำเร็จ ลิงก์เก่าใช้งานไม่ได้แล้ว':'เปิดลิงก์ดูอย่างเดียวแล้ว คัดลอกส่งลูกค้าได้');
  render();
 }catch(e){note('เปิดแชร์ไม่สำเร็จ: '+e.message,true);}
 finally{if(btn)btn.disabled=false;}
}
async function revoke(){
 if(!authorized()||!share?.enabled||!selected)return;
 if(!confirm('ยกเลิกลิงก์นี้? ทุกคนที่ถือ URL นี้จะเปิดข้อมูลใหม่ไม่ได้'))return;
 const id=selected,token=share.token;
 try{
  const existing=await getDoc(doc(db,'publicRoadmaps',token));
  const batch=writeBatch(db);
  batch.update(doc(db,'projectShares',id),{enabled:false,updatedAt:serverTimestamp(),updatedBy:user.uid});
  if(existing.exists())batch.update(existing.ref,{enabled:false,updatedAt:serverTimestamp()});
  batch.delete(doc(db,'publicRoadmapPayments',token));
  await batch.commit();share={...share,enabled:false};lastPublished='';
  note('ปิดลิงก์แล้ว หากต้องการแชร์ใหม่ ระบบจะออกลิงก์ใหม่ให้');
  render();
 }catch(e){note('ปิดแชร์ไม่สำเร็จ: '+e.message,true);}
}
async function copyLink(){
 if(!share?.enabled){note('ต้องกด “เปิดลิงก์ดูอย่างเดียว” ก่อนจึงจะคัดลอกได้',true);return;}
 const url=shareURL(share.token);
 try{await navigator.clipboard.writeText(url);note('คัดลอกลิงก์ไม่ต้องล็อกอินแล้ว');}
 catch(e){if($('publicShareUrl')){$('publicShareUrl').focus();$('publicShareUrl').select();}note('กรุณาคัดลอก URL จากช่องลิงก์',true);}
}
function stopSubscriptions(){
 for(const fn of [stopProject,stopShare,stopReviews,stopFinances])if(fn)fn();
 stopProject=stopShare=stopReviews=stopFinances=null;
 project=share=null;reviews={};finances={};lastPublished='';queued=false;
}
function selectProject(id){
 if(!authorized()||!id||typeof id!=='string')return;
 if(selected===id&&stopProject)return;
 stopSubscriptions();selected=id;render();
 stopProject=onSnapshot(doc(db,'projects',id),snap=>{
  if(selected!==id)return;
  project=snap.exists()?snap.data():null;
  if(project)void pushPublic();
 },e=>note('อ่าน Project ไม่สำเร็จ: '+e.message,true));
 stopShare=onSnapshot(doc(db,'projectShares',id),snap=>{
  if(selected!==id)return;
  share=snap.exists()?snap.data():null;lastPublished='';render();
  if(share?.enabled)void pushPublic();
 },e=>note('ตรวจสอบลิงก์ไม่สำเร็จ: '+e.message,true));
 stopReviews=onSnapshot(collection(db,'projects',id,'phaseReviews'),snap=>{
  if(selected!==id)return;
  reviews=Object.fromEntries(snap.docs.map(d=>[d.id,d.data()]));
  void pushPublic();
 },e=>note('อ่านสถานะตรวจไม่สำเร็จ: '+e.message,true));
 stopFinances=onSnapshot(collection(db,'projects',id,'phaseFinances'),snap=>{
  if(selected!==id)return;
  finances=Object.fromEntries(snap.docs.map(d=>[d.id,d.data()]));
  void pushPublic();
 },e=>note('อ่านสถานะชำระเงินไม่สำเร็จ: '+e.message,true));
}
function currentProject(){return $('project')?.value||new URLSearchParams(location.search).get('project')||'';}
function initControls(){
 $('publicSharePublish')?.addEventListener('click',activate);
 $('publicShareRegenerate')?.addEventListener('click',activate);
 $('publicShareRevoke')?.addEventListener('click',revoke);
 $('publicShareCopy')?.addEventListener('click',copyLink);
 $('publicShareRefresh')?.addEventListener('click',()=>pushPublic(true));
 // Legacy and current copy-link buttons previously copied a login-only URL.
 // Capture prevents their old handlers from running.
 $('copyClientLink')?.addEventListener('click',ev=>{
  ev.preventDefault();ev.stopImmediatePropagation();
  void copyLink();
 },true);
 window.addEventListener('deepdesign:project-selected',e=>selectProject(e.detail?.projectId));
 $('project')?.addEventListener('change',e=>selectProject(e.target.value));
 render();
}
if(cfg?.apiKey&&cfg?.projectId){
 const app=getApps().find(a=>a.options.projectId===cfg.projectId)||initializeApp(cfg);
 auth=getAuth(app);db=getFirestore(app);
 initControls();
 onAuthStateChanged(auth,u=>{
  user=u;
  if(stopMember){stopMember();stopMember=null;}
  if(!u){stopSubscriptions();selected='';member=null;render();return;}
  stopMember=onSnapshot(doc(db,'members',u.uid),snap=>{
   member=snap.exists()?snap.data():null;
   if(!authorized()){stopSubscriptions();selected='';render();return;}
   const id=currentProject();if(id)selectProject(id);
  },e=>note('ตรวจสอบสิทธิ์ Admin ไม่สำเร็จ: '+e.message,true));
 });
}
