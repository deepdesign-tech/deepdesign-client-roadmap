import {getApps,initializeApp} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {getFirestore,doc,onSnapshot} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const token=new URLSearchParams(location.hash.replace(/^#/, '')).get('key');
const cfg=window.DEEPDESIGN_FIREBASE_CONFIG;
const statuses={active:'Active',paused:'Paused',completed:'Completed',archived:'Archived'};
const phaseStatuses={todo:'ยังไม่เริ่ม',doing:'กำลังดำเนินการ',review:'รอตรวจงาน',done:'เสร็จสิ้น'};
const reviewStatuses={pending:'รอ DeepDesign ตรวจงาน',approved:'Approved โดย DeepDesign',changes_requested:'ต้องแก้ไขงาน'};
function showError(){
 $('loading').classList.add('hidden');$('view').classList.add('hidden');$('error').classList.remove('hidden');
 $('name').textContent='';$('phases').replaceChildren();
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
  const review=reviewStatuses[data.reviews?.[d.id]]||reviewStatuses.pending;
  const approvalClass=data.reviews?.[d.id]==='approved'?'approved':data.reviews?.[d.id]==='changes_requested'?'needsfix':'';
  return '<article class="card">'+
    '<div class="row"><span class="pill">PHASE '+String(i+1).padStart(2,'0')+'</span><span class="muted">'+esc(d.label||'')+'</span></div>'+
    '<h3 style="margin-top:16px">'+esc(d.title||'Phase')+'</h3>'+
    (d.detail?'<p>'+esc(d.detail)+'</p>':'')+
    '<div class="details">'+
    '<div class="detail">ระยะเวลางาน<strong>'+esc(d.durationDays?d.durationDays+' วัน':'ยังไม่ระบุ')+'</strong></div>'+
    '<div class="detail">กำหนดส่ง<strong>'+esc(formatDate(d.dueDate))+'</strong></div>'+
    '<div class="detail">ผู้รับผิดชอบ<strong>'+esc(d.assignee||'ยังไม่ระบุ')+'</strong></div>'+
    '<div class="detail">สถานะงาน<strong>'+esc(state)+'</strong></div>'+
    '</div>'+
    '<div class="tasks">'+(tasks.length?tasks.map(t=>{
      const isDone=p.tasks?.[t.id]===true;
      return '<div class="task"><span class="mark '+(isDone?'checked':'')+'">'+(isDone?'✓':'–')+'</span><span>'+esc(t.label||'')+'</span></div>';
    }).join(''):'<div class="muted">ยังไม่มี Checklist</div>')+'</div>'+
    '<div class="row" style="border-top:1px solid #e3e9f0;padding-top:16px;margin-top:12px"><strong>สถานะตรวจงาน</strong><span class="status '+approvalClass+'">'+esc(review)+'</span></div>'+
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
    if(!snap.exists())showError();else render(snap.data());
  },()=>showError());
 }catch(_){showError();}
}
