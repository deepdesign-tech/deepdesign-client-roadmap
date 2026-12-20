import {getApps,initializeApp} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {getFirestore,doc,onSnapshot} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const token=new URLSearchParams(location.hash.replace(/^#/, '')).get('key');
const cfg=window.DEEPDESIGN_FIREBASE_CONFIG;
const statuses={active:'Active',paused:'Paused',completed:'Completed',archived:'Archived'};
const phaseStatuses={todo:'ยังไม่เริ่ม',doing:'กำลังดำเนินการ',review:'รอตรวจสอบ',done:'เสร็จสิ้น'};
const progressStyle={todo:'',doing:'ongoing',review:'needsfix',done:'approved'};
const paymentLabels={unpaid:'ยังไม่ชำระ',partial:'ชำระบางส่วน',paid:'ชำระแล้ว'};
const paymentClasses={unpaid:'payment-unpaid',partial:'payment-partial',paid:'payment-paid'};
let roadmap=null,paymentStatuses={},paymentUnsub=null;
function clearPayments(){
 if(paymentUnsub){paymentUnsub();paymentUnsub=null;}
 paymentStatuses={};
}
function paymentLabel(phaseId){
 if(roadmap?.showPaymentStatus!==true)return '';
 return paymentLabels[paymentStatuses[phaseId]]||'';
}
function showError(){
 clearPayments();roadmap=null;
 $('loading').classList.add('hidden');$('view').classList.add('hidden');$('error').classList.remove('hidden');
 $('name').textContent='';$('phases').replaceChildren();
 $('paymentSummary').classList.add('hidden');$('paymentSummary').replaceChildren();
}
function formatDate(value){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))return 'ยังไม่ระบุ';
 const [y,m,d]=value.split('-').map(Number);
 const date=new Date(y,m-1,d);
 return Number.isNaN(date.getTime())?'ยังไม่ระบุ':date.toLocaleDateString('th-TH',{day:'numeric',month:'short',year:'numeric'});
}
function render(data){
 if(!data?.enabled){showError();return;}
 const defs=Array.isArray(data.phaseDefinitions)?data.phaseDefinitions:[];
 let done=0,doing=0,checked=0,total=0;
 const cards=defs.map((d,i)=>{
  const p=data.phases?.[d.id]||{};
  const tasks=Array.isArray(d.tasks)?d.tasks:[];
  const state=phaseStatuses[p.status]||phaseStatuses.todo;
  if(p.status==='done')done++;
  if(p.status==='doing')doing++;
  total+=tasks.length;
  for(const t of tasks)if(p.tasks?.[t.id])checked++;
  const taskDone=tasks.reduce((count,t)=>count+(p.tasks?.[t.id]===true?1:0),0);
  const progressClass=progressStyle[p.status]||'';
  const paymentStatus=roadmap?.showPaymentStatus===true?paymentStatuses[d.id]:'';
  const payment=paymentLabels[paymentStatus]||'';
  const paymentClass=paymentClasses[paymentStatus]||'';
  return '<article class="card">'+
    '<div class="row"><span class="pill">PHASE '+String(i+1).padStart(2,'0')+'</span><span class="muted">'+esc(d.label||'')+'</span></div>'+
    '<h3 style="margin-top:16px">'+esc(d.title||'Phase')+'</h3>'+
    (d.detail?'<p>'+esc(d.detail)+'</p>':'')+
    '<div class="details">'+
    '<div class="detail">ระยะเวลางาน<strong>'+esc(d.durationDays?d.durationDays+' วัน':'ยังไม่ระบุ')+'</strong></div>'+
    '<div class="detail">กำหนดส่ง<strong>'+esc(formatDate(d.dueDate))+'</strong></div>'+
    '<div class="detail">ผู้รับผิดชอบ<strong>'+esc(d.assignee||'ยังไม่ระบุ')+'</strong></div>'+
    '<div class="detail">Checklist สำเร็จ<strong>'+taskDone+'/'+tasks.length+' รายการ</strong></div>'+
    '</div>'+
    '<div class="tasks">'+(tasks.length?tasks.map(t=>{
      const isDone=p.tasks?.[t.id]===true;
      return '<div class="task"><span class="mark '+(isDone?'checked':'')+'">'+(isDone?'✓':'–')+'</span><span>'+esc(t.label||'')+'</span></div>';
    }).join(''):'<div class="muted">ยังไม่มี Checklist</div>')+'</div>'+
    '<div class="row" style="border-top:1px solid #e3e9f0;padding-top:16px;margin-top:12px"><strong>สถานะการดำเนินงาน</strong><span class="status '+progressClass+'">'+esc(state)+'</span></div>'+
    (payment?'<div class="row" style="padding-top:12px"><strong>สถานะการชำระเงิน</strong><span class="status '+paymentClass+'">'+esc(payment)+'</span></div>':'')+
    (p.deliveredDate?'<p class="muted">วันที่ส่งงานจริง: '+esc(formatDate(p.deliveredDate))+'</p>':'')+
    '</article>';
 });
 const pct=defs.length?Math.round(100*done/defs.length):0;
 $('name').textContent=data.name||'Roadmap';
 $('projectStatus').textContent=statuses[data.status]||'Active';
 $('percent').textContent=pct+'%';$('progressFill').style.width=pct+'%';
 $('phaseTotal').textContent=String(defs.length);
 $('phaseDone').textContent=String(done);
 $('phaseDoing').textContent=String(doing);
 $('taskProgress').textContent=checked+'/'+total;
 $('phases').innerHTML=cards.join('')||'<div class="card">Project นี้ยังไม่มี Phase</div>';
 const activePayments=defs.map(d=>paymentStatuses[d.id]).filter(s=>paymentLabels[s]);
 const summary=$('paymentSummary');
 if(data.showPaymentStatus===true&&activePayments.length){
   const paid=activePayments.filter(s=>s==='paid').length;
   const partial=activePayments.filter(s=>s==='partial').length;
   const unpaid=activePayments.filter(s=>s==='unpaid').length;
   summary.innerHTML='<div class="row"><div><h2>ภาพรวมการชำระเงิน</h2><div class="muted">ข้อมูลสถานะตาม Phase ที่มีการบันทึกการเงิน (ไม่มีการแสดงยอดเงิน)</div></div><span class="pill">'+activePayments.length+' Phase</span></div>'+
     '<div class="payment-metrics">'+
     '<div class="detail"><span>ชำระแล้ว</span><strong>'+paid+' Phase</strong></div>'+
     '<div class="detail"><span>ชำระบางส่วน</span><strong>'+partial+' Phase</strong></div>'+
     '<div class="detail"><span>ยังไม่ชำระ</span><strong>'+unpaid+' Phase</strong></div>'+
     '</div>';
   summary.classList.remove('hidden');
 }else{summary.innerHTML='';summary.classList.add('hidden');}
 const ts=data.updatedAt?.toDate?.();
 $('synced').textContent='ข้อมูลอัปเดตล่าสุด: '+(ts?ts.toLocaleString('th-TH'):'ยังไม่ระบุ')+' · ดูข้อมูลได้อย่างเดียว';
 $('error').classList.add('hidden');$('loading').classList.add('hidden');$('view').classList.remove('hidden');
}
if(!cfg?.apiKey||!cfg?.projectId||!token||!/^[a-zA-Z0-9_-]{40,60}$/.test(token)){
 showError();
}else{
 try{
  const app=getApps().find(a=>a.options.projectId===cfg.projectId)||initializeApp(cfg);
  const db=getFirestore(app);
  onSnapshot(doc(db,'publicRoadmaps',token),snap=>{
    if(!snap.exists()||snap.data()?.enabled!==true){showError();return;}
    roadmap=snap.data();
    if(roadmap.showPaymentStatus!==true){
      clearPayments();
    }else if(!paymentUnsub){
      paymentUnsub=onSnapshot(doc(db,'publicRoadmapPayments',token),paySnap=>{
        paymentStatuses=paySnap.exists()?(paySnap.data().statuses||{}):{};
        if(roadmap)render(roadmap);
      },()=>{
        // Finance is optional and must never affect access to the Roadmap itself.
        // Permission can be revoked independently by the Admin's Project setting.
        clearPayments();
        if(roadmap)render(roadmap);
      });
    }
    render(roadmap);
  },()=>showError());
 }catch(_){showError();}
}
