import { getApps, initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore, doc, collection, onSnapshot, getDocs, setDoc, writeBatch, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

// Dedicated finance collection: never put billing data in /projects/{id}.
// Clients only subscribe if the Project opts in. Firestore Rules also enforce that switch.
const config=window.DEEPDESIGN_FIREBASE_CONFIG;
const mode=document.getElementById('adminApp')?'admin':
  document.getElementById('clientApp')?'client':'legacy';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c]));
const thaiMoney=n=>new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB',maximumFractionDigits:2}).format(Number(n)||0);
const reviewText=s=>({pending:'รอตรวจงาน',draft:'รอตรวจงาน',approved:'Approved',changes_requested:'ต้องแก้ไข'})[s]||'รอตรวจงาน';
const paymentText=s=>({unpaid:'ยังไม่ชำระ',partial:'ชำระบางส่วน',paid:'ชำระแล้ว'})[s]||'ยังไม่ชำระ';
let auth,db,user=null,member=null,selected=null,project=null,finances={},reviews={};
let stopProject=null,stopFinances=null,stopReviews=null,stopMember=null;
const migratedProjects=new Set();

function roleAdmin(){return member?.role==='admin' && member?.active!==false;}
function canSeeFinance(){return roleAdmin() || (!!member && member.active!==false && project?.showFinancesToClients===true && project?.status!=='archived');}
function defs(){return Array.isArray(project?.phaseDefinitions)?project.phaseDefinitions:[];}
function reviewStatus(r){return r?.reviewedByRole==='admin'?r.status:'pending';}
function adminMount(){
  if(mode==='admin')return $('adminPhaseFinance');
  if(mode==='legacy'){
    if(!roleAdmin())return null;
    let mount=$('legacyAdminFinance');
    if(!mount){
      const container=$('adminPanel')||$('phaseBuilder')?.parentElement;
      if(!container)return null;
      mount=document.createElement('section');mount.id='legacyAdminFinance';mount.className='card';
      mount.style.marginTop='18px';
      mount.innerHTML='<h2 style="margin-bottom:8px">ตรวจงาน & ค่าใช้จ่ายแต่ละ Phase</h2><p class="muted">DeepDesign เป็นผู้อนุมัติ และกำหนดให้ลูกค้าเห็นค่าใช้จ่ายได้ราย Project</p><div id="legacyFinanceToggleArea"></div><div id="legacyFinanceCards"></div><p id="legacyFinanceMessage" class="muted"></p>';
      container.appendChild(mount);
    }
    return $('legacyFinanceCards');
  }
  return null;
}
function clientMount(){
  if(mode==='client')return $('clientPhaseFinance');
  if(mode==='legacy'&&!roleAdmin()){
    let mount=$('legacyClientFinance');
    if(!mount){
      const roadmap=$('phases')?.parentElement;
      if(!roadmap)return null;
      mount=document.createElement('section');mount.id='legacyClientFinance';mount.className='card';mount.style.marginTop='18px';
      mount.innerHTML='<h3>ค่าใช้จ่ายและการชำระเงิน</h3><p class="muted">ข้อมูลที่ DeepDesign อนุญาตให้แสดงใน Project นี้</p><div id="legacyClientFinanceCards"></div>';
      roadmap.appendChild(mount);
    }
    return $('legacyClientFinanceCards');
  }
  return null;
}
function message(t,error=false){
  const el=$(mode==='admin'?'adminFinanceMessage':'legacyFinanceMessage');
  if(el){el.textContent=t;el.className=error?'error':'ok';}
}
function writeToggle(){
  if(mode!=='legacy'||!roleAdmin())return;
  const area=$('legacyFinanceToggleArea');if(!area)return;
  area.innerHTML='<label style="display:flex;gap:10px;align-items:center;padding:10px;border:1px solid #dae3ef;border-radius:10px;margin:12px 0">'+
    '<input id="legacyFinanceVisible" type="checkbox" style="width:18px;height:18px;margin:0" '+(project?.showFinancesToClients===true?'checked':'')+'>'+
    '<span>แสดงค่าใช้จ่ายและการชำระเงินให้ลูกค้า <small style="display:block;color:#64748b">ตั้งค่าแยกได้ราย Project</small></span></label>';
  $('legacyFinanceVisible').onchange=async e=>{
    const checked=e.target.checked;
    try{
      await setDoc(doc(db,'projects',selected),{showFinancesToClients:checked,updatedAt:serverTimestamp()},{merge:true});
      message(checked?'เปิดการแสดงค่าใช้จ่ายให้ลูกค้าแล้ว':'ซ่อนค่าใช้จ่ายจากลูกค้าแล้ว');
    }catch(err){message('บันทึกการแสดงข้อมูลการเงินไม่สำเร็จ: '+err.message,true);e.target.checked=!checked;}
  };
}
function renderAdmin(){
  const mount=adminMount();if(!mount)return;
  const rows=defs();writeToggle();
  if(!rows.length){mount.innerHTML='<div class="notice">ยังไม่มี Phase กรุณาเพิ่ม Phase ใน Roadmap Builder ก่อน</div>';return;}
  mount.innerHTML=rows.map((phase,i)=>{
    const fin=finances[phase.id]||{},review=reviews[phase.id]||{};
    const status=reviewStatus(review),selectedStatus=fin.paymentStatus||'unpaid';
    return '<article class="card finance-phase-card" data-finance-phase="'+esc(phase.id)+'" style="margin-bottom:15px">'+
      '<div class="row"><div><span class="tag">PHASE '+String(i+1).padStart(2,'0')+'</span> <strong>'+esc(phase.title||'Phase')+'</strong></div><span class="status-pill">'+esc(reviewText(status))+'</span></div>'+
      '<p class="muted">ผู้รับผิดชอบ: '+esc(phase.assignee||'ยังไม่กำหนด')+(phase.assigneeEmail?' · '+esc(phase.assigneeEmail):'')+'</p>'+
      '<div class="divider"></div><h3>สถานะอนุมัติงาน (DeepDesign)</h3>'+
      '<div class="grid2"><label>ผลตรวจ<select data-fin-approval="'+esc(phase.id)+'">'+
         [['pending','รอตรวจงาน'],['approved','Approved'],['changes_requested','ต้องแก้ไข']].map(([v,t])=>'<option value="'+v+'" '+(status===v?'selected':'')+'>'+t+'</option>').join('')+
      '</select></label><label>หมายเหตุการตรวจงาน<input data-fin-approval-note="'+esc(phase.id)+'" maxlength="1000" value="'+esc(review.reviewedByRole==='admin'?(review.feedback||''):'')+'" placeholder="เช่น อนุมัติให้ดำเนินการต่อ"></label></div>'+
      '<button class="secondary compact" type="button" data-fin-save-approval="'+esc(phase.id)+'">บันทึกการอนุมัติ</button>'+
      '<div class="divider"></div><div class="row"><h3>ค่าใช้จ่ายและการชำระเงิน</h3><span class="muted">'+(project?.showFinancesToClients?'ลูกค้าเห็นข้อมูล':'เฉพาะ Admin')+'</span></div>'+
      '<div class="grid3"><label>ค่าใช้จ่าย (บาท)<input type="number" min="0" step="0.01" data-fin-amount="'+esc(phase.id)+'" value="'+esc(fin.amount??0)+'"></label>'+
      '<label>ชำระแล้ว (บาท)<input type="number" min="0" step="0.01" data-fin-paid="'+esc(phase.id)+'" value="'+esc(fin.paidAmount??0)+'"></label>'+
      '<label>สถานะชำระเงิน<select data-fin-payment="'+esc(phase.id)+'">'+
        [['unpaid','ยังไม่ชำระ'],['partial','ชำระบางส่วน'],['paid','ชำระแล้ว']].map(([v,t])=>'<option value="'+v+'" '+(v===selectedStatus?'selected':'')+'>'+t+'</option>').join('')+
      '</select></label></div>'+
      '<label>หมายเหตุการชำระเงิน<input data-fin-note="'+esc(phase.id)+'" maxlength="1000" value="'+esc(fin.paymentNote||'')+'" placeholder="เช่น ชำระมัดจำ หรือวันที่นัดชำระ"></label>'+
      '<div class="row"><button type="button" data-fin-save="'+esc(phase.id)+'">บันทึกข้อมูลการเงิน</button><span class="muted">จำนวนเงินไม่ถูกแสดงใน Roadmap เมื่อปิดการแชร์</span></div>'+
      '</article>';
  }).join('');
  mount.querySelectorAll('[data-fin-save]').forEach(btn=>btn.onclick=()=>saveFinance(btn.dataset.finSave,btn));
  mount.querySelectorAll('[data-fin-save-approval]').forEach(btn=>btn.onclick=()=>saveApproval(btn.dataset.finSaveApproval,btn));
}
function clientPaymentStatus(fin){
  return fin&&['unpaid','partial','paid'].includes(fin.paymentStatus)&&typeof fin.amount==='number'&&Number.isFinite(fin.amount)&&fin.amount>=0
    ?fin:null;
}
function renderInlineClientPayments(){
  if(roleAdmin())return;
  document.querySelectorAll('[data-client-payment-badge]').forEach(el=>el.remove());
  if(!canSeeFinance())return;
  document.querySelectorAll('[data-roadmap-phase-id]').forEach(card=>{
    const fin=clientPaymentStatus(finances[card.dataset.roadmapPhaseId]);
    if(!fin)return;
    const row=document.createElement('div');
    row.setAttribute('data-client-payment-badge','');
    row.className='row';
    row.style.cssText='border-top:1px solid #e3e9f0;margin-top:14px;padding-top:12px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap';
    const left=document.createElement('div');
    const label=document.createElement('strong');label.textContent='การชำระเงิน';
    const amount=document.createElement('div');amount.className='muted';amount.textContent='ยอดเงิน '+thaiMoney(fin.amount);
    left.append(label,amount);
    const status=document.createElement('span');status.className='status-pill';status.textContent=paymentText(fin.paymentStatus);
    row.append(left,status);card.append(row);
  });
}
function renderClient(){
  const mount=clientMount();
  if(mode==='client'){
    const tab=$('financeClientTab'),section=$('client-view-finance');
    if(tab)tab.classList.toggle('hidden',!canSeeFinance());
    if(section){section.classList.toggle('hidden',!canSeeFinance());if(!canSeeFinance())section.classList.remove('active');}
    if(!canSeeFinance()&&document.querySelector('[data-client-view="finance"]')?.classList.contains('active')){
      document.querySelector('[data-client-view="overview"]')?.click();
    }
  }
  if(mode==='legacy'){
    const section=$('legacyClientFinance');if(section)section.classList.toggle('hidden',!canSeeFinance());
  }
  renderInlineClientPayments();
  if(!canSeeFinance()){if(mount)mount.innerHTML='';return;}
  if(!mount)return;
  const rows=defs().map((phase,i)=>({phase,i,fin:clientPaymentStatus(finances[phase.id])})).filter(x=>x.fin);
  mount.innerHTML=rows.length?rows.map(({phase,i,fin})=>
    '<div class="soft-card" style="margin-bottom:12px">'+
      '<div class="row"><strong>PHASE '+String(i+1).padStart(2,'0')+' · '+esc(phase.title||'')+'</strong><span class="status-pill">'+esc(paymentText(fin.paymentStatus))+'</span></div>'+
      '<div style="margin-top:12px"><span class="muted">ยอดเงิน</span><div style="font-size:21px;font-weight:750">'+thaiMoney(fin.amount)+'</div></div>'+
      '</div>'
  ).join(''):'<div class="muted">ยังไม่มีการบันทึกยอดเงินและสถานะชำระเงินใน Project นี้</div>';
}
async function saveFinance(id,btn){
  if(!roleAdmin()||!selected||!defs().some(p=>p.id===id))return;
  const mount=adminMount(),find=attr=>mount.querySelector('['+attr+'="'+id+'"]');
  const amount=Number(find('data-fin-amount')?.value);
  let paidAmount=Number(find('data-fin-paid')?.value);
  const paymentStatus=find('data-fin-payment')?.value||'unpaid';
  const paymentNote=find('data-fin-note')?.value.trim()||'';
  if(!Number.isFinite(amount)||amount<0||amount>1e12||!Number.isFinite(paidAmount)||paidAmount<0||paidAmount>amount){
    return message('ตรวจสอบจำนวนเงิน: ชำระแล้วต้องไม่เกินค่าใช้จ่าย และห้ามติดลบ',true);
  }
  if(paymentStatus==='paid')paidAmount=amount;
  if(paymentStatus==='unpaid')paidAmount=0;
  if(paymentStatus==='partial'&&(amount<=0||paidAmount<=0||paidAmount>=amount)){
    return message('สถานะชำระบางส่วน ต้องกรอกจำนวนที่ชำระมากกว่า 0 และน้อยกว่ายอดค่าใช้จ่าย',true);
  }
  btn.disabled=true;
  try{
    const batch=writeBatch(db);
    batch.set(doc(db,'projects',selected,'phaseFinances',id),{
      phaseId:id,amount,paidAmount,currency:'THB',paymentStatus,paymentNote,
      updatedBy:user.uid,updatedAt:serverTimestamp()
    });
    batch.set(doc(db,'projects',selected,'clientPaymentOverview',id),{
      phaseId:id,amount,paymentStatus,updatedAt:serverTimestamp()
    });
    await batch.commit();
    message('บันทึกยอดเงินและสถานะ พร้อมอัปเดตให้ลูกค้าที่มีสิทธิ์แล้ว');
  }catch(e){message('บันทึกข้อมูลการเงินไม่สำเร็จ: '+e.message,true);}finally{btn.disabled=false;}
}
async function saveApproval(id,btn){
  if(!roleAdmin()||!selected||!defs().some(p=>p.id===id))return;
  if(['completed','archived'].includes(project?.status||'active'))return message('Project ปิดงานแล้ว ต้องเปิดก่อนเปลี่ยนสถานะ',true);
  const mount=adminMount(),find=attr=>mount.querySelector('['+attr+'="'+id+'"]');
  const status=find('data-fin-approval')?.value||'pending';
  const feedback=find('data-fin-approval-note')?.value.trim()||'';
  btn.disabled=true;
  try{
    await setDoc(doc(db,'projects',selected,'phaseReviews',id),{
      phaseId:id,status,feedback,reviewedBy:user.uid,reviewedByEmail:user.email,
      reviewedByRole:'admin',reviewedAt:serverTimestamp(),updatedAt:serverTimestamp()
    },{merge:true});
    message('บันทึกการอนุมัติงานโดย DeepDesign แล้ว');
  }catch(e){message('บันทึกการอนุมัติไม่สำเร็จ: '+e.message,true);}finally{btn.disabled=false;}
}
function render(){if(!project)return;if(roleAdmin())renderAdmin();else renderClient();}
function stop(){
  if(stopProject){stopProject();stopProject=null;}
  if(stopFinances){stopFinances();stopFinances=null;}
  if(stopReviews){stopReviews();stopReviews=null;}
  finances={};reviews={};project=null;
}
async function backfillClientPayments(id,source){
  if(!roleAdmin()||migratedProjects.has(id))return;
  migratedProjects.add(id);
  try{
    const existing=await getDocs(collection(db,'projects',id,'clientPaymentOverview'));
    const published=Object.fromEntries(existing.docs.map(x=>[x.id,x.data()]));
    const batch=writeBatch(db);let writes=0;
    for(const [phaseId,fin] of Object.entries(source)){
      if(!fin||typeof fin.amount!=='number'||!Number.isFinite(fin.amount)||fin.amount<0
         ||!['unpaid','partial','paid'].includes(fin.paymentStatus))continue;
      const saved=published[phaseId];
      if(saved?.amount===fin.amount&&saved?.paymentStatus===fin.paymentStatus)continue;
      batch.set(doc(db,'projects',id,'clientPaymentOverview',phaseId),{
        phaseId,amount:fin.amount,paymentStatus:fin.paymentStatus,updatedAt:serverTimestamp()
      });
      writes++;
    }
    if(writes)await batch.commit();
  }catch(err){
    migratedProjects.delete(id);
    message('ซิงก์ข้อมูลการชำระเงินเดิมให้ลูกค้าไม่ได้: '+err.message,true);
  }
}
function subscribeFinancesIfAllowed(){
  if(stopFinances){stopFinances();stopFinances=null;}
  finances={};
  if(!canSeeFinance()){render();return;}
  const id=selected,internal=roleAdmin();
  const category=internal?'phaseFinances':'clientPaymentOverview';
  stopFinances=onSnapshot(collection(db,'projects',id,category),snap=>{
    if(selected!==id)return;
    finances=Object.fromEntries(snap.docs.map(d=>[d.id,d.data()]));
    render();
    if(internal)void backfillClientPayments(id,finances);
  },err=>{
    finances={};render();
    message('อ่านข้อมูลการชำระเงินไม่สำเร็จ: '+err.message,true);
  });
}
function subscribe(id){
  if(!user||!member||!id||!id.trim())return;
  if(id===selected&&stopProject)return;
  stop();selected=id;
  stopProject=onSnapshot(doc(db,'projects',id),snap=>{
    if(selected!==id)return;
    project=snap.exists()?snap.data():null;
    if(!project){render();return;}
    if(roleAdmin()){
      if(!stopReviews){
        stopReviews=onSnapshot(collection(db,'projects',id,'phaseReviews'),rs=>{
          reviews=Object.fromEntries(rs.docs.map(d=>[d.id,d.data()]));render();
        },e=>message('โหลดสถานะอนุมัติไม่สำเร็จ: '+e.message,true));
      }
    }
    if(canSeeFinance()){
      if(!stopFinances)subscribeFinancesIfAllowed();
    }else{
      if(stopFinances){stopFinances();stopFinances=null;}finances={};
    }
    render();
  },err=>message('เปิด Project ไม่สำเร็จ: '+err.message,true));
}
function projectFromUI(){return $('project')?.value||new URLSearchParams(location.search).get('project')||'';}
if(config?.apiKey&&config?.projectId){
  const app=getApps().find(x=>x.options.projectId===config.projectId)||initializeApp(config);
  auth=getAuth(app);db=getFirestore(app);
  window.addEventListener('deepdesign:roadmap-rendered',renderInlineClientPayments);
  window.addEventListener('deepdesign:project-selected',event=>subscribe(event.detail?.projectId));
  $('project')?.addEventListener('change',event=>subscribe(event.target.value));
  onAuthStateChanged(auth,u=>{
    user=u;
    if(stopMember){stopMember();stopMember=null;}
    if(!u){
      stop();selected=null;member=null;
      if($('clientPhaseFinance'))$('clientPhaseFinance').innerHTML='';
      if($('legacyClientFinanceCards'))$('legacyClientFinanceCards').innerHTML='';
      return;
    }
    stopMember=onSnapshot(doc(db,'members',u.uid),snap=>{
      member=snap.exists()?snap.data():null;
      if(!member||member.active===false){
        stop();selected=null;
        if($('clientPhaseFinance'))$('clientPhaseFinance').innerHTML='';
        if($('legacyClientFinanceCards'))$('legacyClientFinanceCards').innerHTML='';
        if($('financeClientTab'))$('financeClientTab').classList.add('hidden');
        if($('client-view-finance'))$('client-view-finance').classList.add('hidden');
        if($('legacyClientFinance'))$('legacyClientFinance').classList.add('hidden');
        return;
      }
      const current=projectFromUI();
      if(current)subscribe(current);
    },e=>message('ตรวจสอบสิทธิ์ไม่ได้: '+e.message,true));
  });
}
