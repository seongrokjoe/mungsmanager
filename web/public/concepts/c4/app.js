'use strict'
const M=window.MUNGS, D=M.data, f=M.fmt, add=M.addDays
const $=s=>document.querySelector(s)
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const join=(list,fn)=>list.map(fn).join('')
const btn=(act,text,cls='',label='')=>`<button type="button" data-act="${act}" class="${cls}" ${label?'aria-label="'+label+'"':''}>${text}</button>`
const link=(id,label,cls='plain')=>`<a class="${cls}" href="#${id}">${label}</a>`
const pages=M.nav.flatMap(g=>g.items)
const visible=x=>!x.ownerOnly||role==='owner'
const fee=s=>role==='owner'?s:''
const today=D.today
let date=today, start=add(date,-1), end='', choosing=false, anchor='', role='owner'
let page, opened='', filter='all', recipe=D.recipes[0].id, picking=false, category=M.categories[0].id
let booking=D.consult.bookingId, ticking=null, toastTimer, memoOpen=false, focusAlerts=false
const cart=new Set(), drafts={}, records={}, dayDraft={}
const summary=()=>M.todaySummary()
const rangeEnd=()=>end||add(date,page==='shopping'?2:5)
const range=()=>f.date(date)+' – '+f.date(rangeEnd())
const status={completed:'완료',planned:'예정',cancelled:'취소'}
const count=n=>`<span class="count">${n}</span>`
const empty=text=>`<p class="empty">${text}</p>`
const title=(name,action='')=>`<div class="line"><h2>${name}</h2>${action}</div>`
function toast(text){
  const t=$('#toast')
  t.textContent=text
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>t.textContent='',2600)
}
function menu(){
  const dialog=$('dialog')
  dialog.innerHTML=`<div class="wrap"><div class="line"><h1>목차</h1>${btn('close',icon('close',26),'plain','목차 닫기')}</div>
    ${join(M.nav,g=>`<nav><h2>${g.label}</h2>${join(g.items.filter(visible),x=>link(x.id,x.label+(x.primary?icon('out'):''),x.id===page?'active':x.primary?'primary':'plain'))}</nav>`)}
    <nav>${link('system','구성 요소 견본')}<a href="../index.html" class="plain">${icon('back')} 시안 비교</a></nav></div>`
  dialog.showModal()
}
function header(){
  const dayButtons=Array.from({length:7},(_,i)=>add(start,i))
  const current=dayButtons.includes(date)?date:start
  const n=summary().unread.length
  const showEnd=end||(['stock','shopping'].includes(page)?rangeEnd():'')
  const selected=s=>anchor?s===anchor:s===date||s===showEnd
  $('header').innerHTML=`<div class="top"><div class="wrap flex">
    <a href="../index.html">${icon('back',15)} 시안 비교</a><span>C4 · 계절 일지</span>
    ${link('system','구성 요소','spec')}
    <div class="switch">${join(Object.values(D.people),p=>btn('role:'+p.role,p.label,p.role===role?'on':''))}</div>
    </div></div>
    <div class="wrap">
      <div class="bar">
        <div class="flex">${btn('menu',icon('menu',21)+' 목차','toc')}${link('home',icon('sprout',27)+'Mungs','logo')}</div>
        <div class="flex month">${btn('shift:-7',icon('left'),'plain','이전 주')}${link('calendar',current.slice(0,4)+'년 '+Number(current.slice(5,7))+'월') }${btn('shift:7',icon('right'),'plain','다음 주')}${btn('today','오늘','today')}</div>
        <div class="flex tools">${btn('range',icon('range')+(choosing?'선택 취소':'기간 선택'),choosing?'active':'plain')}
        ${btn('alerts',icon('bell',22)+(n?'<i></i>':''),'plain bell','읽지 않은 알림 '+n+'건')}
        ${link('consult','수업 진행 '+icon('out',16),'primary')}</div>
      </div>
      <div class="week">${join(dayButtons,(s,i)=>{
        const notes=D.dayNotes.some(x=>x.date===s)
        const run=D.productionRuns.find(r=>s>=r.startDate&&s<=r.endDate)
        const label=M.bookingsOn(s).length+'건'
        return `<button data-act="day:${s}" class="day ${selected(s)?'chosen':!anchor&&s>date&&s<showEnd?'between':''}" aria-label="${f.date(s)} 수업 ${label}${notes?' 메모 있음':''}${run?' '+run.name:''}" aria-pressed="${selected(s)}">
          <span><b>${+s.slice(-2)}</b> ${M.weekday(s)}${notes?'<i></i>':''}</span>
          <small>수업 ${label}</small>
          ${run?`<u class="${s===run.startDate||!i?'first':''} ${s===run.endDate||i===6?'last':''}">${s===run.startDate||!i?'생산':''}</u>`:''}
        </button>`
      })}</div>
      ${choosing?`<div class="hint">${anchor?f.date(anchor)+'부터 · 마지막 날짜':'시작 날짜'}를 선택해 주세요</div>`:''}
    </div>`
}
function notes(){
  const list=D.dayNotes.filter(n=>n.date===date)
  return `<section class="notes">${title(icon('edit')+' '+(today===date?'오늘의 메모':'날짜 메모'),'<small>'+f.date(date)+'</small>')}
    ${join(list,n=>`<p>${esc(n.text)} <small>${n.actor}</small></p>`)}
    <form data-form="note"><input name="text" maxlength="200" required placeholder="메모를 남겨 보세요" aria-label="날짜 메모" value="${esc(dayDraft[date]||'')}"><button class="plain" aria-label="메모 저장">${icon('plus',21)}</button></form></section>`
}
function columns(body,side,cls=''){
  return `<div class="columns ${cls}"><article>${body}</article><aside>
    <button class="fold plain" data-act="fold" aria-expanded="${memoOpen}">메모·관련 ${icon('down')}</button>
    <div class="margin ${memoOpen?'open':''}">${side}</div></aside></div>`
}
function tabs(){
  const group=M.nav.find(g=>g.items.some(x=>x.id===page))
  return group?`<nav class="tabs">${join(group.items.filter(visible),x=>link(x.id,x.label+(x.id==='notifications'?count(summary().unread.length):''),page===x.id?'current':'plain'))}</nav>`:''
}
function heading(name,tool=''){
  return `<div class="heading"><h1>${name}</h1>${tabs()}${tool}</div>`
}
function schedule(rows){
  return join(rows,({booking:b,dog,owner,menus})=>`<div class="appointment">
    <button class="slot" data-act="expand:${b.id}" aria-expanded="${opened===b.id}">
      <time>${b.time}</time>${portrait(dog)}
      <span class="pup"><strong>${dog.name}</strong><small>${owner.name} 보호자</small></span>
      <span class="dish">${join(menus,m=>m.recipe.name+' <small>'+f.scale(m.scale)+'</small>')}</span>
      <span class="state ${b.status}">${icon(b.status==='completed'?'check':'clock',15)} ${status[b.status]}</span>${icon('down',16)}
    </button>
    ${opened===b.id?`<div class="detail">${dog.breed} · ${dog.weight}kg · 담당 ${b.staff} ${fee('· '+f.won(b.price))}<p>${b.note||dog.note}</p>
      ${btn('consult:'+b.id,'수업 진행 '+icon('out'),'primary')}</div>`:''}
    </div>`)||empty('이날은 예약된 수업이 없습니다.')
}
function forecast(){
  const stock=M.stockRows(date,rangeEnd())
  return `<section>${title(icon('box')+' 재고 전망',link('stock','재고 보기 '+icon('right',14)))}
    <small>${range()}</small>
    <div class="figures">${join(['short','risk'],key=>`<a href="#stock" class="${key}"><span class="label">${M.statusLabel[key]}</span><b>${stock.counts[key]}</b> 종</a>`)}</div>
    ${join(['short','risk'],key=>`<p class="legend"><i class="${key}"></i>${stock.rows.filter(x=>x.status===key).map(x=>x.ingredient.name).join(', ')||'없음'}</p>`)}
    ${link('shopping','장보기 목록 '+icon('arrow'),'wide')}</section>`
}
function alerts(){
  const unread=summary().unread
  return `<section id="alerts">${title(icon('bell')+' 읽지 않은 알림 '+count(unread.length))}
    ${join(unread,n=>`<button class="notice" data-act="read:${n.id}"><strong>${n.title}</strong><small>${n.body}</small></button>`)||empty('모두 읽었습니다.')}</section>`
}
function home(){
  const s=summary(), rows=date===today?s.bookings:M.bookingsOn(date)
  const tasks=date===today?s.tasks:D.tasks.filter(t=>t.due>=date&&t.due<=add(date,2))
  const next=D.productionRuns.find(r=>r.status==='planned'&&r.endDate>=date)
  const run=date===today?s.nextRun:next&&M.runPreview(next.id)
  // 공통 dDay는 오늘 기준이므로 다른 날짜를 선택한 경우에만 기준일을 옮긴다.
  const days=run&&(date===today?run.dDay:(Date.parse(run.run.startDate)-Date.parse(date))/86400000)
  return columns(`<div class="hero">
      <div><div class="eyebrow">${f.long(date)}</div><h1>${date===today?'오늘의 일지':'공방 일지'}</h1>${tabs()}</div>${landscape()}
    </div>
    <section>${title('수업 일정 '+count(rows.length),link('calendar',icon('date',16)+' 월간 캘린더 '+icon('right',14)))}
    ${schedule(rows)}
    ${date===today?join(s.pastOpen,v=>btn('consult:'+v.booking.id,icon('clock',17)+' '+(v.booking.date===add(today,-1)?'어제 ':f.date(v.booking.date))+' 미완료 수업 <strong>'+v.booking.time+' · '+v.dog.name+'</strong><span>확인하기 '+icon('right',14)+'</span>','past')):''}</section>
    <section>${title('할 일 '+count(tasks.filter(t=>!t.done).length),'<small>'+f.md(date)+' – '+f.md(add(date,2))+'</small>')}
    ${join(tasks,t=>`<label class="task"><input type="checkbox" data-task="${t.id}" ${t.done?'checked':''}><span>${t.title}</span><small>${f.md(t.due)} · ${t.assignee}</small></label>`)||empty('등록된 할 일이 없습니다.')}</section>
    ${alerts()}`,notes()+forecast()+(run?`<section>${title(icon('tray')+(days>0?' 다음 생산':' 진행 중인 생산'),link('production','생산 보기 '+icon('right',14)))}
    <a href="#production" class="next"><b>${days>0?'D-'+days:'진행 중'}</b><span>${run.run.name}<small>${f.date(run.run.startDate)} – ${f.date(run.run.endDate)}</small></span></a>
    <p>${run.run.note}</p></section>`:''))
}
function calendar(){
  const [year,month]=date.split('-').map(Number)
  const days=M.calendar(year,month).weeks.flat()
  return columns(heading('캘린더')+`<div class="line">${btn('month:-1',icon('left'),'plain','이전 달')}<h2>${year}년 ${month}월</h2>${btn('month:1',icon('right'),'plain','다음 달')}</div>
    <div class="grid7">${join(days.slice(0,7),d=>'<small>'+d.weekday+'</small>')}
    ${join(days,d=>`<button data-act="day:${d.date}" class="cell ${d.inMonth?'':'outside'} ${d.date===date?'selected':''}" aria-label="${f.date(d.date)}">
      <b>${d.day}</b>${join(d.bookings,b=>`<span class="${b.booking.status}">${b.dog.name} <em>${b.owner.name}</em></span>`)}
      ${join(d.notes,n=>`<small>${esc(n.text)}</small>`)}${join(d.runs,r=>`<span class="run">생산 <em>${r.startDate===d.date?r.name:''}</em></span>`)}
    </button>`)}</div>`,`<section>${title(f.date(date)+' 일정')}<div class="compact">${schedule(M.bookingsOn(date))}</div>
      ${join(D.productionRuns.filter(r=>r.startDate<=date&&r.endDate>=date),r=>r.status==='completed'?'<p>'+r.name+' · 완료</p>':link('production',r.name+' '+icon('right'),'wide'))}</section>`+notes(),'calendar')
}
function period(){
  return `<div class="period">${btn('range',icon('date')+range()+icon('down',15))}${btn('reset','기본 기간','plain')}</div>`
}
function stock(){
  const data=M.stockRows(date,rangeEnd())
  return columns(heading('재고',period())+`<div class="filters">${join(['all','short','risk','ok'],k=>btn('filter:'+k,(M.statusLabel[k]||'전체')+' '+(data.counts[k]??data.rows.length),filter===k?'active':''))}</div>
    ${join(data.groups,g=>{
      const rows=g.rows.filter(r=>filter==='all'||filter===r.status)
      if(!rows.length)return ''
      return `<section class="stock"><h3>${g.category.label}</h3>
        <div class="quant heads"><span>재료명</span><span>상태</span><span>재고</span><span>입고 예정</span><span>필요량</span><span>안전재고</span></div>
        ${join(rows,({ingredient:i,status,statusLabel,required})=>`<div class="stripe">
        <button class="quant" data-act="expand:${i.id}" aria-expanded="${opened===i.id}"><strong>${i.name}</strong><span class="${status}">${statusLabel}</span>
        ${join([i.stock,i.incoming,required,i.safety],(n,j)=>`<span><em>${['재고','입고 예정','필요량','안전재고'][j]}</em>${f.g(n)}</span>`)}${icon('edit',15)}</button>
        ${opened===i.id?`<form class="detail flex" data-form="stock"><label>현재 재고 (g) <input required type="number" name="qty" min="0" max="100000000" value="${i.stock}"></label><button class="primary">저장</button>${btn('expand:'+i.id,'취소','plain')}</form>`:''}</div>`)}</section>`
    })}`,`<section>${title(icon('sprout')+' 재고 읽기')}<p>재료를 누르면 보유 수량을 고칠 수 있습니다.</p>
    <p class="short">부족</p>보유 재고가 필요량보다 적습니다.<p class="risk">부족 예상</p>입고 예정량을 더해도 안전재고를 확보하기 어렵습니다.
    ${link('shopping','장보기 '+icon('arrow'),'wide')}</section>`+notes())
}
function shopping(){
  const shop=M.shopping(date,rangeEnd())
  const chosen=shop.rows.filter(r=>cart.has(r.ingredient.id))
  const total=chosen.reduce((sum,r)=>sum+r.amount,0)
  return columns(heading('장보기',period())+
    `<div class="line"><h2>구매처 ${shop.bySupplier.length}곳 · 재료 ${shop.rows.length}종</h2>${btn('allcart',chosen.length&&chosen.length===shop.rows.length?'전체 해제':'전체 선택','plain')}</div>
    ${join(shop.bySupplier,g=>`<section class="supplier">${title(icon('bag')+g.supplier,fee(f.won(g.amount)))}
    ${join(g.rows,r=>`<label class="task purchase"><input type="checkbox" data-cart="${r.ingredient.id}" ${cart.has(r.ingredient.id)?'checked':''}>
      <strong>${r.ingredient.name}<small>추가 필요 ${f.g(r.need)}</small></strong><span>${f.g(r.ingredient.packGrams)} × ${r.packs}팩</span>${fee('<b>'+f.won(r.amount)+'</b>')}</label>`)}</section>`)||empty('구매가 필요한 재료가 없습니다.')}`,
    `<section>${title('장바구니 준비')}<p>선택한 재료 ${chosen.length}종 · ${chosen.reduce((s,r)=>s+r.packs,0)}팩</p>
    ${fee('<div class="amount">'+f.won(total)+'</div><small>목록 전체 '+f.won(shop.amount)+'</small>')}
    <button class="primary wide" data-act="cart" ${chosen.length?'':'disabled'}>${icon('bag')} 담기 준비</button>
    <p id="basket"></p><small>포장 단위로 올림하며 실제 주문은 진행하지 않습니다.</small></section>`+notes())
}
function needs(p){
  return title('재료 계량',p.shortCount?'부족 '+p.shortCount+'종':'재료 충분')+
    join(p.groups,g=>`<h3>${g.category.label}</h3>${join(g.rows,r=>`<div class="measure stripe"><strong>${r.ingredient.name}</strong><span>필요 ${f.g(r.required)}</span>
    ${r.shortage?'<span class="short">부족 '+f.g(r.shortage)+'</span>':'<span class="ok">충분</span>'}</div>`)}`)
}
const estimate=p=>fee(`<p>생산 원가</p><div class="amount">${f.won(p.cost)}</div><p>예상 매출</p><div class="amount">${f.won(p.amount)}</div>`)
const yieldText=x=>`<b>${f.scale(x.scale)}</b>예상 ${x.expectedQuantity}개 · 잔여 ${x.surplus}개`
function production(){
  const p=M.runPreview('run12')
  return columns(heading('생산')+title(p.run.name,`<small>${f.date(p.run.startDate)} – ${f.date(p.run.endDate)} · ${p.days}일</small>`)+
    `<form data-form="run">${join(p.items,(x,j)=>`<div class="product">
      <strong>${x.product.name}<small>1배당 ${x.unitsPerBatch}개</small></strong>
      <label>목표 수량<input name="${x.product.id}" type="number" value="${x.targetQuantity}" min="1" max="100000" required></label>
      <div id="yield${j}">${yieldText(x)}</div></div>`)}
      <div class="line"><small id="feedback">목표 수량에 맞춰 배수를 올림합니다.</small><button class="primary">목표 저장</button></div></form>
      <section id="needs">${needs(p)}</section>`,
      `<section>${title('생산 계획','D-'+p.dDay)}<p>${p.run.note}</p><div id="estimate">${estimate(p)}</div>
      ${link('recipes','레시피 확인 '+icon('arrow'),'wide')}</section>`+notes())
}
// 저장 전에는 임시 목표 수량으로 공통 계산만 실행한다.
function preview(form,save){
  const run=D.productionRuns.find(r=>r.id==='run12')
  const old=run.items
  run.items=old.map(x=>({...x,targetQuantity:+form.elements[x.productId].value}))
  const p=M.runPreview(run.id)
  if(!save)run.items=old
  p.items.forEach((x,j)=>$('#yield'+j).innerHTML=yieldText(x))
  $('#needs').innerHTML=needs(p)
  $('#estimate').innerHTML=estimate(p)
}
function parts(d,scale=1){
  return join(d.groups,g=>`<h3>${g.category.label}</h3>${join(g.rows,r=>`<div class="measure stripe"><span>${r.ingredient.name}</span><strong>${f.g(r.grams*scale)}</strong>${fee('<span>'+f.won(r.cost)+'</span>')}</div>`)}`)
}
function recipes(){
  const d=M.recipeDetail(recipe)
  return columns(heading('레시피')+`<div class="recipe-nav">${join(D.recipes,r=>btn('recipe:'+r.id,r.name,r.id===recipe?'active':''))}</div>
    <section>${title(d.recipe.name,btn('pick',icon('plus')+' 재료 추가'))}
      ${picking?`<form data-form="part" class="detail flex"><label>분류<select name="category">${join(M.categories,c=>`<option value="${c.id}" ${c.id===category?'selected':''}>${c.label}</option>`)}</select></label>
      <label>재료<select name="ingredient" required><option value="">재료 선택</option>${join(D.ingredients.filter(i=>i.category===category),i=>`<option value="${i.id}">${i.name}</option>`)}</select></label>
      <label>중량 (g)<input name="grams" type="number" min="1" max="100000" required></label><button class="primary">추가</button></form>`:''}
      ${parts(d)}</section>`,`<section>${title('배합 정보','v'+d.recipe.version)}
      <p>전체 ${f.g(d.total)} · 완성 ${f.g(d.recipe.yield)}</p>${fee('<p>1배 원가</p><div class="amount">'+f.won(d.cost)+'</div>')}
      <h3>조리법</h3><p>${d.recipe.method}</p><h3>사용 제품</h3><p>${d.usedBy.map(x=>x.name).join(', ')||'연결된 제품 없음'}</p></section>`+notes())
}
const elapsed=()=>f.duration(Math.floor((Date.now()-ticking.start)/1000))
function consult(){
  const c=M.consultView()
  const b=D.bookings.find(x=>x.id===booking), v=M.bookingsOn(b.date).find(x=>x.booking.id===booking)
  const {dog,owner}=v, sample=booking===D.consult.bookingId
  const history=sample?c.history:D.bookings.filter(x=>x.dogId===dog.id&&x.date<b.date&&x.status==='completed').map(x=>({date:x.date,text:M.recipe(x.menus[0].recipeId).name}))
  const rec=records[booking]??(sample?c.recordings:[])
  const meal=sample?c.recipe:M.recipeDetail(b.menus[0].recipeId)
  const scaled=b.menus[0].scale
  return heading('수업 진행')+`<div class="consult">
    <section><div class="profile flex">${portrait(dog)}<div><h2>${dog.name}</h2>${dog.breed} · ${owner.name} 보호자</div></div>
      <p>현재 ${dog.weight}kg · 목표 ${dog.targetWeight}kg</p>
      <p>${dog.note}</p><p class="short">${dog.allergies.length?'알레르기 · '+dog.allergies.join(', '):''} ${dog.medicalNote}</p>
      <h3>이전 기록</h3>${join(history,r=>`<p><small>${r.date}</small><br>${r.text}</p>`)||empty('첫 수업입니다.')}</section>
    <section>${title('상담 메모',f.date(b.date)+' · '+b.time)}<form data-form="consult">
      <textarea name="draft" required maxlength="2000" aria-label="상담 메모" placeholder="상담 내용을 기록하세요">${esc(drafts[booking]??(sample?c.draft:''))}</textarea>
      <div class="line">${btn('record',icon('mic')+(ticking?'녹음 중지 <time id="timer">'+elapsed()+'</time>':'녹음 시작'),ticking?'danger':'')}
      <button class="primary">메모 저장</button></div></form>
      <h3>녹음 목록 · 모의 녹음</h3>${join(rec,r=>`<p class="line"><span>${r.createdAt.slice(0,10)} · ${r.createdAt.slice(11,16)}</span>${f.duration(r.durationSeconds)}</p>`)||empty('녹음 기록이 없습니다.')}
      <button class="primary wide" data-act="complete" ${b.status!=='planned'?'disabled':''}>${icon('check')} ${b.status==='planned'?'수업 완료 처리':status[b.status]}</button>
    </section>
    <section>${title(b.date===today?'오늘 순서':f.date(b.date)+' 순서')}
      ${join(sample?c.queue:M.bookingsOn(b.date),x=>btn('consult:'+x.booking.id,x.booking.time+'　'+x.dog.name+'　'+status[x.booking.status],x.booking.id===booking?'active wide':'plain wide'))}
      <h3>${meal.recipe.name} · ${f.scale(scaled)}</h3>
      ${join(meal.groups,g=>join(g.rows,r=>`<div class="line stripe">${r.ingredient.name}<span>${f.g(r.grams*scaled)}</span></div>`))}
    </section></div>`
}
function system(){
  return columns(heading('구성 요소')+`<section>${title('색상')}
    <div class="swatches">${join(['cream','earth','olive','clay','ochre','linen'],k=>`<span style="--sw:var(--${k})"><i></i>${k}<small>${getComputedStyle(document.documentElement).getPropertyValue('--'+k)}</small></span>`)}</div>
    <h3>버튼</h3><div class="flex">${btn('demo','주 버튼','primary')}${btn('demo','보조 버튼')}${btn('demo','위험','danger')}<button disabled>비활성</button></div>
    <h3>입력</h3><div class="flex fields"><label>텍스트<input placeholder="메모"></label><label>중량 (g)<input type="number" min="0"></label><label>날짜<input type="date" value="${date}"></label><label>선택<select>${join(M.categories,c=>'<option>'+c.label+'</option>')}</select></label><label class="short">오류 상태<input aria-invalid="true" value="-1">0 이상 입력해 주세요.</label></div>
    <h3>표와 상태 표시</h3><table><thead><tr><th>상태</th><th>재료 수</th></tr></thead><tbody>
      ${join(Object.keys(M.statusLabel),k=>`<tr class="stripe"><td class="${k}">${M.statusLabel[k]}</td><td>${M.stockRows(date,rangeEnd()).counts[k]}종</td></tr>`)}
    </tbody></table>
    </section>`,`<section>${title('글자 단계')}<p class="amount">${f.md(date)}</p><h1>화면 제목</h1><h2>구역 제목</h2><p>본문과 <small>보조 정보</small></p><span class="label">기록 라벨</span><h3>빈 화면</h3>${empty('기록이 없습니다.') }${btn('demo','토스트 보기')}</section>`)
}
const views={home,calendar,stock,shopping,production,recipes,consult,system}
function render(){
  page=location.hash.slice(1)||'home'
  if(pages.some(x=>x.id===page&&!visible(x)))page='home'
  header()
  const view=Object.hasOwn(views,page)?views[page]:null
  $('main').innerHTML=view?view():heading(pages.find(x=>x.id===page)?.label||'일지')+empty('시안 범위 밖 화면')+link('home','오늘로 돌아가기')
  document.title=($('h1')?.textContent||'계절 일지')+' · Mungs'
}
function pick(s){
  if(choosing&&!anchor){anchor=s;header();return}
  if(choosing){[date,end]=[anchor,s].sort()}else{date=s;end=''}
  choosing=false;anchor='';opened=''
  if(date<start||date>add(start,6))start=add(date,-1)
  if(page==='calendar')memoOpen=true
  render()
}
function finishRecording(){
  const id=ticking.id
  records[id]??=id===D.consult.bookingId?[...D.consult.recordings]:[]
  const b=D.bookings.find(b=>b.id===id)
  records[id].unshift({createdAt:b.date+'T'+b.time,durationSeconds:Math.max(1,Math.floor((Date.now()-ticking.start)/1000))})
  ticking=null
}
function go(id){
  if(page===id){render();window.scrollTo(0,0)}else location.hash=id
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]')
  if(e.target.closest('a'))$('dialog').close()
  if(!b)return
  const [act,x]=b.dataset.act.split(':')
  switch(act){
    case 'menu':return menu()
    case 'close':return $('dialog').close()
    case 'role':role=x;break
    case 'shift':start=add(start,+x);return header()
    case 'month':{
      const d=new Date(date); d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+Number(x))
      return pick(d.toISOString().slice(0,10))
    }
    case 'today':choosing=false;start=add(today,-1);return pick(today)
    case 'day':
      pick(x)
      if(page==='calendar'&&b.classList.contains('cell')&&!choosing&&innerWidth<=880)
        $('.margin').scrollIntoView({block:'start'})
      return
    case 'range':choosing=!choosing;anchor='';return header()
    case 'reset':end='';choosing=false;anchor='';break
    case 'expand':opened=opened===x?'':x;break
    case 'filter':filter=x;break
    case 'fold':
      memoOpen=!memoOpen
      b.setAttribute('aria-expanded',memoOpen)
      $('.margin').classList.toggle('open',memoOpen)
      return
    case 'alerts':
      if(page==='home')return $('#alerts').scrollIntoView({block:'center'})
      focusAlerts=true;return go('home')
    case 'read':D.notifications.find(n=>n.id===x).read=true;toast('읽음으로 표시했습니다.');break
    case 'cart':$('#basket').textContent='준비한 재료 · '+M.shopping(date,rangeEnd()).rows.filter(r=>cart.has(r.ingredient.id)).map(r=>r.ingredient.name+' '+r.packs+'팩').join(', ');return toast('장바구니 준비를 마쳤습니다.')
    case 'allcart':{
      const ids=M.shopping(date,rangeEnd()).rows.map(r=>r.ingredient.id)
      const all=ids.every(id=>cart.has(id))
      ids.forEach(id=>all?cart.delete(id):cart.add(id));break
    }
    case 'recipe':recipe=x;picking=false;break
    case 'pick':picking=!picking;break
    case 'consult':
      if(ticking&&ticking.id!==x)return toast('먼저 녹음을 중지해 주세요.')
      booking=x;return go('consult')
    case 'record':
      if(ticking){finishRecording();toast('모의 녹음을 저장했습니다.')}
      else ticking={id:booking,start:Date.now()}
      break
    case 'complete':
      if(ticking)finishRecording()
      D.bookings.find(x=>x.id===booking).status='completed';toast('수업을 완료했습니다.');break
    case 'demo':return toast('변경 사항을 저장했습니다.')
  }
  render()
  if(act==='expand'&&opened)$('.detail input')?.focus({preventScroll:true})
})
document.addEventListener('change',({target:t})=>{
  if(t.dataset.task)D.tasks.find(x=>x.id===t.dataset.task).done=t.checked
  else if(t.dataset.cart){
    t.checked?cart.add(t.dataset.cart):cart.delete(t.dataset.cart)
    memoOpen=true
  }
  else if(t.name==='category')category=t.value
  else return
  render()
})
document.addEventListener('input',({target:t})=>{
  if(t.name==='text')dayDraft[date]=t.value
  if(t.name==='draft')drafts[booking]=t.value
  if(t.form?.dataset.form==='run'){
    const valid=t.form.checkValidity()
    $('#feedback').textContent=valid?'변경한 수량으로 계산했습니다.':'1~100,000 사이의 정수를 입력하세요.'
    if(valid)preview(t.form,false)
  }
})
document.addEventListener('submit',e=>{
  e.preventDefault()
  const form=e.target, data=Object.fromEntries(new FormData(form))
  switch(form.dataset.form){
    case 'note':
      if(!data.text.trim())return toast('메모를 입력해 주세요.')
      D.dayNotes.push({date,text:data.text.trim(),actor:D.people[role].name});dayDraft[date]='';break
    case 'stock':M.ingredient(opened).stock=+data.qty;opened='';break
    case 'run':preview(form,true);break
    case 'part':{
      const parts=M.recipe(recipe).parts
      const old=parts.find(p=>p.ingredientId===data.ingredient)
      if(old)old.grams+=+data.grams
      else parts.push({ingredientId:data.ingredient,grams:+data.grams})
      picking=false;break
    }
    case 'consult':
      if(!data.draft.trim())return toast('상담 내용을 입력해 주세요.')
      drafts[booking]=data.draft.trim();break
  }
  render();toast('저장했습니다.')
})
let swipe
document.addEventListener('touchstart',e=>{swipe=e.target.closest('.week')?e.touches[0]:null},{passive:true})
document.addEventListener('touchend',e=>{
  if(!swipe)return
  const dx=e.changedTouches[0].clientX-swipe.clientX
  if(Math.abs(dx)>48&&Math.abs(dx)>Math.abs(e.changedTouches[0].clientY-swipe.clientY)){
    start=add(start,dx<0?7:-7);header()
  }
  swipe=null
})
window.addEventListener('hashchange',()=>{
  $('dialog').close()
  if(ticking&&location.hash!=='#consult'){finishRecording();toast('모의 녹음을 저장했습니다.')}
  opened='';render();window.scrollTo(0,0)
  if(focusAlerts)$('#alerts')?.scrollIntoView({block:'center'})
  focusAlerts=false
})
setInterval(()=>{if(ticking&&$('#timer'))$('#timer').textContent=elapsed()},500)
render()
