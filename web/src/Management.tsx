import { useEffect, useState, type ReactNode } from 'react'
import { ArrowDownToLine, ClipboardCheck, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { Modal, Period, grams, shortDate, won } from './ui'
import type { Props, Dog, Ingredient, Recipe, Batch, Workshop, Menu } from './types'
import Assistant from './Assistant'
import Orders from './Orders'
import './management.css'

export default function Management(p:Props) {
  return <div className="mg stack">{
    p.page==='stock' ? <Inventory {...p}/> :
    p.page==='recipes' ? <Recipes {...p}/> :
    p.page==='dogs' ? <Customers {...p}/> :
    p.page==='production' ? <Production {...p}/> :
    p.page==='orders' ? <Orders revision={p.state.revision}/> :
    p.page==='audit' ? <Audit revision={p.state.revision}/> : <Assistant {...p}/>
  }</div>
}

function SearchBar({filter,setFilter,hint,children}:{filter:string;setFilter:(v:string)=>void;hint:string;children?:ReactNode}){
  return <div className="row wrap">
    <label className="mg-filter"><Search size={18}/><input type="search" aria-label={hint} placeholder={hint} value={filter} onChange={e=>setFilter(e.target.value)}/></label>
    {children}
  </div>
}
function TextField({label,value='',name,optional=false}:{label:string;name:string;value?:string;optional?:boolean}){
  return <label className="field">{label}<input name={name} required={!optional} defaultValue={value} maxLength={60}/></label>
}
function Quantity({label,name,value,min=0,max,step='0.001'}:{label:string;name:string;value?:number;min?:number;max?:number;step?:string}){
  return <label className="field">{label}<input name={name} inputMode={step==='1'?'numeric':'decimal'} step={step} min={min} max={max} required type="number" defaultValue={value}/></label>
}
const toPct = (ratio: number) => Number((ratio * 100).toFixed(2))
const fromPct = (pct: number) => Number((pct / 100).toFixed(4))
function field(data:FormData,key:string){return String(data.get(key)??'').trim()}
function current(w:Workshop){
  return w.recipes.filter(r=>!w.recipes.some(n=>n.id===r.id && n.version>r.version))
}
const empty = <p className="card muted">조건에 맞는 항목이 없어요.</p>
const stockLabels = {receive:'입고',count:'재고 실사',discard:'폐기',incoming:'입고 예정'}
type StockKind = keyof typeof stockLabels

function Inventory(p:Props){
  const [filter,setFilter]=useState('')
  const [edit,setEdit]=useState<Ingredient>()
  const [active,setActive]=useState<Ingredient>()
  const [kind,setKind]=useState<StockKind>('receive')
  const [low,setLow]=useState(false)
  const {ingredients}=p.state.workshop
  const linked = edit && (p.state.workshop.recipes.some(r=>r.parts.some(i=>i.ingredientId===edit.id))
    || p.state.workshop.dogs.some(d=>d.avoid.includes(edit.id)))
  const manager=p.session.role!=='staff'
  const reserved=(i:Ingredient)=>p.state.reserved.find(r=>r.ingredientId===i.id)?.grams??0
  const short=(i:Ingredient)=>p.state.lowStock.includes(i.id)
  const items=ingredients.filter(i=>(i.name+i.supplier).includes(filter.trim()) && (!low||short(i)))
  const open=(i:Ingredient,k:StockKind)=>{setActive(i);setKind(k)}
  return <>
    <SearchBar filter={filter} setFilter={setFilter} hint="재료 또는 구매처 검색">
      {manager&&<button className="btn primary" onClick={()=>setEdit({id:'',name:'',stock:0,safety:0,incoming:0,packGrams:1000,packPrice:0,storage:'냉장',supplier:'',loss:0})}><Plus size={17}/>재료 등록</button>}
    </SearchBar>
    <div className="between wrap">
      <span className="muted small">전체 예정 수업과 생산 기준</span>
      <button type="button" className={'filter-chip'+(low?' active':'')} aria-pressed={low} onClick={()=>setLow(v=>!v)}>부족한 재료만</button>
    </div>
    <div className="grid">{!items.length&&empty}{items.map(i=><section className="card stack" key={i.id}>
      <div className="between">
        <div className="mg-line"><h3>{i.name}</h3><span className="pill demo">{i.storage}</span>{short(i)&&<span className="pill warn">부족 예상</span>}</div>
        {manager&&<button className="icon-btn" aria-label={i.name+' 수정'} onClick={()=>setEdit(i)}><Pencil size={17}/></button>}
      </div>
      <div className="mg-data">
        <div><span>보유</span><b>{grams(i.stock)}</b></div>
        <div><span>사용 예정</span><b className={short(i)?'mg-low':''}>{grams(reserved(i))}</b></div>
        <div><span>입고 예정</span><b>{grams(i.incoming)}</b></div>
      </div>
      <p className="small muted">안전재고 {grams(i.safety)}{(i.loss??0)>0&&` · 손실률 ${toPct(i.loss!)}%`} · {i.supplier}<br/>한 팩 {grams(i.packGrams)}{manager&&' · '+won(i.packPrice)}</p>
      <div className="row">
        <button className="btn block" onClick={()=>open(i,'count')}><ClipboardCheck size={17}/>재고 조정</button>
        <button className="btn primary block" onClick={()=>open(i,'receive')}><ArrowDownToLine size={17}/>입고</button>
      </div>
    </section>)}</div>
    {active&&<Modal title={active.name+' · '+grams(active.stock)+' 보유'} onClose={()=>setActive(undefined)}>
      <form className="stack" onSubmit={async e=>{
        e.preventDefault()
        const f=new FormData(e.currentTarget)
        if(await p.mutate('/api/stock',{ingredientId:active.id,kind,grams:Number(f.get('grams')),note:field(f,'note')},stockLabels[kind]+' 내역을 저장했어요.')) setActive(undefined)
      }}>
        <label className="field">처리 유형<select value={kind} onChange={e=>setKind(e.target.value as StockKind)}>{Object.entries(stockLabels).map(([k,n])=><option key={k} value={k}>{n}</option>)}</select></label>
        <Quantity key={kind} name="grams" label={{receive:'추가 입고량 (g)',discard:'폐기할 양 (g)',incoming:'전체 입고 예정량 (g)',count:'실제 남은 총량 (g)'}[kind]} value={{receive:active.packGrams,discard:undefined,incoming:active.incoming,count:active.stock}[kind]} min={['count','incoming'].includes(kind)?0:0.001}/>
        {kind==='receive'&&<p className="small muted">한 팩 {grams(active.packGrams)}입니다. 입고 예정 {grams(active.incoming)}에서 받은 만큼 줄어들어요.</p>}
        <TextField name="note" label="사유 또는 메모" optional/>
        <button className="btn primary" disabled={p.busy}>{stockLabels[kind]} 저장</button>
      </form>
    </Modal>}
    {edit&&<Modal title={edit.id?'재료 정보 수정':'재료 등록'} onClose={()=>setEdit(undefined)}>
      <form className="stack" onSubmit={async e=>{
        e.preventDefault()
        const f=new FormData(e.currentTarget)
        const ingredient={...edit,name:field(f,'name'),supplier:field(f,'supplier'),storage:field(f,'storage'),
          safety:Number(f.get('safety')),stock:edit.id?edit.stock:Number(f.get('stock')),packPrice:Number(f.get('packPrice')),packGrams:Number(f.get('packGrams')),
          loss:fromPct(Number(f.get('lossPercent')))}
        if(await p.mutate('/api/ingredients',{ingredient},'재료 정보를 저장했어요.')) setEdit(undefined)
      }}>
        {linked?<label className="field">재료명<input name="name" readOnly value={edit.name}/>
          <small className="muted">레시피나 식이 주의에 연결된 이름은 유지해요.</small></label>
          :<TextField label="재료명" name="name" value={edit.name}/>}
        <div className="mg-fields">
          <label className="field">보관 방법<select name="storage" defaultValue={edit.storage}>{['냉장','냉동','실온'].map(s=><option key={s}>{s}</option>)}</select></label>
          <Quantity label="안전재고 (g)" name="safety" value={edit.safety}/>
          <Quantity name="packGrams" label="한 팩 중량 (g)" min={1} value={edit.packGrams}/>
          <Quantity name="packPrice" label="한 팩 가격 (원)" step="1" min={1} value={edit.packPrice||undefined}/>
          <Quantity name="lossPercent" label="손질 손실률 (%)" min={0} max={90} step="0.1" value={toPct(edit.loss??0)}/>
        </div>
        <p className="small muted">손실률은 0~90% 범위로 입력해요. 예: 20%면 순중량 400g 기준 원재료 500g으로 계산해요.</p>
        <TextField label="구매처" name="supplier" value={edit.supplier}/>
        {!edit.id&&<Quantity name="stock" label="현재 보유량 (g)" value={edit.stock}/>}
        <button className="btn primary" disabled={p.busy}>재료 저장</button>
      </form>
    </Modal>}
  </>
}

function Customers(p:Props){
  const [filter,setFilter]=useState('')
  const [edit,setEdit]=useState<Dog>()
  const w=p.state.workshop
  const items=w.dogs.filter(d=>(d.name+d.owner+d.breed).includes(filter.trim()))
  return <>
    <SearchBar filter={filter} setFilter={setFilter} hint="보호자 또는 강아지 검색">
      <button className="btn primary" onClick={()=>setEdit({id:'',name:'',owner:'',weight:0,breed:'',note:'',avoid:[]})}><Plus size={17}/>고객 등록</button>
    </SearchBar>
    <div className="grid">{!items.length&&empty}{items.map(d=>{
      const visits=w.bookings.filter(b=>b.dogId===d.id&&b.status!=='cancelled').sort((a,b)=>b.date.localeCompare(a.date))
      return <section className="card stack" key={d.id}>
        <div className="between"><div className="mg-line"><h3>{d.name}</h3><span className="muted small">{d.breed} · {d.weight}kg</span></div>
          <button className="icon-btn" aria-label={d.name+' 수정'} onClick={()=>setEdit(d)}><Pencil size={17}/></button>
        </div>
        <p>{d.owner} 보호자님</p>
        {d.avoid.length>0&&<p className="warning">주의 재료 · {w.ingredients.filter(i=>d.avoid.includes(i.id)).map(i=>i.name).join(', ')}</p>}
        {d.note&&<p className="mg-preserve small muted">{d.note}</p>}
        <details className="mg-details"><summary>수업 일정과 이력 · {visits.length}건</summary>
          <ul className="mg-list">{visits.map(b=><li key={b.id}><span>{b.date}<br/>{b.status==='completed'?'완료':'예정'}</span><span>{b.menus.map(m=>recipeName(w,m)+' '+m.scale+'배').join(', ')}</span></li>)}</ul>
        </details>
      </section>
    })}</div>
    {edit&&<Modal title={edit.id?'프로필 수정':'고객과 강아지 등록'} onClose={()=>setEdit(undefined)}>
      <form className="stack" onSubmit={async e=>{
        e.preventDefault()
        const f=new FormData(e.currentTarget)
        const dog={...edit,owner:field(f,'owner'),name:field(f,'name'),breed:field(f,'breed'),weight:Number(f.get('weight')),note:field(f,'note'),avoid:f.getAll('avoid')}
        if(await p.mutate('/api/dogs',{dog},'프로필을 저장했어요.')) setEdit(undefined)
      }}>
        <p className="notice">체험 중에는 가상의 정보만 입력해 주세요.</p>
        <div className="mg-fields">
          <TextField label="보호자명" name="owner" value={edit.owner}/>
          <TextField label="강아지 이름" name="name" value={edit.name}/>
          <TextField label="품종" name="breed" value={edit.breed} optional/>
          <Quantity label="체중 (kg)" min={0.001} name="weight" value={edit.weight||undefined}/>
        </div>
        <fieldset className="mg-entry"><legend>주의 재료</legend>
          <div className="mg-fields">{w.ingredients.map(i=><label key={i.id} className="mg-choice"><input type="checkbox" name="avoid" value={i.id} defaultChecked={edit.avoid.includes(i.id)}/>{i.name}</label>)}</div>
        </fieldset>
        <label className="field">특이사항<textarea name="note" maxLength={1000} defaultValue={edit.note}/></label>
        <button className="btn primary" disabled={p.busy}>프로필 저장</button>
      </form>
    </Modal>}
  </>
}

function recipeName(w:Workshop,m:Menu){
  return w.recipes.find(r=>r.id===m.recipeId&&r.version===m.version)?.name
}

function Production(p:Props){
  const w=p.state.workshop
  const [edit,setEdit]=useState<Batch>()
  const [closing,close]=useState<{b:Batch;action:'complete'|'cancel'}>()
  const items=w.batches.filter(b=>b.date>=p.from&&b.date<=p.to).sort((a,b)=>a.date.localeCompare(b.date))
  const count=(status:Batch['status'])=>items.filter(b=>b.status===status).reduce((n,b)=>n+b.quantity,0)
  const latest=current(w)
  const options=w.recipes.filter(r=>latest.includes(r)||edit?.menus.some(m=>m.recipeId===r.id&&m.version===r.version))
  return <>
    <Period from={p.from} to={p.to} today={p.state.today} setRange={p.setRange}/>
    <div className="between wrap">
      <h3>예정 {count('planned')}개 · 완료 {count('completed')}개</h3>
      <button className="btn primary" onClick={()=>setEdit({id:'',date:p.from,name:'',quantity:1,status:'planned',menus:[{recipeId:latest[0].id,version:latest[0].version,scale:1}]})}><Plus size={17}/>생산 등록</button>
    </div>
    <div className="grid">{!items.length&&empty}{items.map(b=>{
      const sheet=p.state.plan.sheets.find(s=>s.id===b.id)
      return <section key={b.id} className="card stack">
        <div className="between"><span className="muted small">{shortDate(b.date)}</span><span className="pill">{{planned:'생산 예정',completed:'생산 완료',cancelled:'취소'}[b.status]}</span></div>
        <div className="between"><h3>{b.name} · {b.quantity}개</h3>{b.status==='planned'&&<button className="icon-btn" aria-label={b.name+' 수정'} onClick={()=>setEdit(b)}><Pencil size={17}/></button>}</div>
        <p className="small muted">개당 {b.menus.map(m=>recipeName(w,m)+' v'+m.version+' × '+m.scale).join(', ')}</p>
        {sheet&&<>
          <ul className="mg-list">{sheet.parts.map(part=><li key={part.ingredientId}><span>{w.ingredients.find(i=>i.id===part.ingredientId)?.name}</span><b>{grams(part.grams)}</b></li>)}</ul>
          {p.session.role!=='staff'&&<div className="between"><span>총 재료비</span><b>{won(sheet.cost)}</b></div>}
        </>}
        {b.status==='planned'&&<div className="row">
          <button className="btn" onClick={()=>close({b,action:'cancel'})}>계획 취소</button>
          <button className="btn primary" onClick={()=>close({b,action:'complete'})}>생산 완료</button>
        </div>}
      </section>
    })}</div>
    {closing&&<Modal title={closing.action==='complete'?'생산을 완료할까요?':'계획을 취소할까요?'} onClose={()=>close(undefined)}>
      <div className="stack">
        <h3>{closing.b.name} · {closing.b.quantity}개</h3>
        <p>{closing.action==='complete'?'필요한 원재료를 보유 재고에서 차감합니다. 완료 후에는 되돌릴 수 없어요.':'예정 사용량과 장보기 목록에서 제외합니다.'}</p>
        <button className={'btn '+(closing.action==='complete'?'primary':'danger')} disabled={p.busy} onClick={async()=>{
          if(await p.mutate('/api/batches/'+closing.b.id+'/'+closing.action,{},'생산 상태를 저장했어요.')) close(undefined)
        }}>{closing.action==='complete'?'완료하고 재고 차감':'생산 계획 취소'}</button>
      </div>
    </Modal>}
    {edit&&<Modal title={edit.id?'생산 계획 수정':'생산 등록'} onClose={()=>setEdit(undefined)}>
      <form className="stack" onSubmit={async e=>{
        e.preventDefault()
        const f=new FormData(e.currentTarget)
        const batch={...edit,date:field(f,'date'),name:field(f,'name'),quantity:Number(f.get('quantity')),menus:edit.menus.map((m,n)=>({...m,scale:Number(f.get('scale'+n))}))}
        if(await p.mutate('/api/batches',{batch},'생산 계획을 저장했어요.')){
          setEdit(undefined)
          if(batch.date<p.from||batch.date>p.to) p.setRange(batch.date)
        }
      }}>
        <TextField label="제품명" name="name" value={edit.name}/>
        <label className="field">생산일<input type="date" required name="date" defaultValue={edit.date}/></label>
        <Quantity name="quantity" label="생산 수량 (개)" step="1" min={1} value={edit.quantity}/>
        <b>한 개에 들어가는 레시피와 배수</b>
        {edit.menus.map((m,n)=><div key={m.recipeId} className="mg-part">
          <select aria-label="생산 레시피" value={m.recipeId+'@'+m.version} onChange={e=>{
            const r=options.find(r=>r.id+'@'+r.version===e.target.value)!
            const scale=Number(new FormData(e.currentTarget.form!).get('scale'+n))
            setEdit({...edit,menus:edit.menus.map(x=>x===m?{recipeId:r.id,version:r.version,scale}:x)})
          }}>
            {options.filter(r=>!edit.menus.some(x=>x!==m&&x.recipeId===r.id)).map(r=><option key={r.id+'@'+r.version} value={r.id+'@'+r.version}>{r.name} v{r.version}</option>)}
          </select>
          <input aria-label="한 개당 배수" type="number" inputMode="decimal" min="0.001" step="0.001" name={'scale'+n} required defaultValue={m.scale}/>
          <button className="icon-btn" type="button" aria-label="레시피 빼기" disabled={edit.menus.length===1} onClick={()=>setEdit({...edit,menus:edit.menus.filter(x=>x!==m)})}><Trash2 size={16}/></button>
        </div>)}
        <button className="btn" type="button" disabled={edit.menus.length>=latest.length} onClick={()=>{
          const next=latest.find(r=>!edit.menus.some(m=>m.recipeId===r.id))
          if(next) setEdit({...edit,menus:[...edit.menus,{recipeId:next.id,version:next.version,scale:1}]})
        }}>레시피 추가</button>
        <button className="btn primary" disabled={p.busy}>계획 저장</button>
      </form>
    </Modal>}
  </>
}

type Entry={revision:number;actor:string;at:string;action:string}
const actions: Record<string,string>={purchases:'구매 요청',bookings:'예약',batches:'생산',ingredients:'재료',recipes:'레시피',stock:'재고',dogs:'강아지 프로필'}
function Audit({revision}:{revision:number}){
  const [rows,set]=useState<Entry[]>()
  const [error,fail]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    fetch('/api/audit',{signal:controller.signal}).then(r=>{if(!r.ok) throw Error();return r.json()}).then(set)
      .catch(()=>{if(!controller.signal.aborted)fail(true)})
    return ()=>controller.abort()
  },[revision])
  return <section className="card stack">
    <h2>최근 변경 내역</h2>
    {error?<p className="warning">변경 내역을 불러오지 못했어요.</p>:!rows?<p>불러오는 중…</p>:!rows.length?<p className="muted">저장한 변경 사항이 아직 없어요.</p>:
    <ul className="mg-list">{rows.map(row=>{
      const [group,,op]=row.action.split('/')
      return <li key={row.revision}>
        <span><b>{actions[group]} {op==='cancel'?'취소':op==='complete'?'완료':op==='approve'?'승인':'저장'}</b><br/><small className="muted">{row.actor} · #{row.revision}</small></span>
        <span className="muted small">{new Date(row.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'})}</span>
      </li>
    })}</ul>}
  </section>
}

function Recipes(p:Props){
  const [filter,setFilter]=useState('')
  const [edit,setEdit]=useState<Recipe>()
  const w=p.state.workshop, manager=p.session.role!=='staff'
  const name=(id:string)=>w.ingredients.find(i=>i.id===id)?.name
  const items=current(w).filter(r=>r.name.includes(filter.trim())||r.parts.some(i=>name(i.ingredientId)?.includes(filter.trim())))
  const expectedWeight=(r:Recipe)=>{
    const key=r.id+'@'+r.version
    if(p.state.recipeWeights && key in p.state.recipeWeights) return p.state.recipeWeights[key]
    return r.parts.reduce((sum,part)=>sum+part.grams,0)*(r.yield??1)
  }
  function content(r:Recipe){
    return <>
      <ul className="mg-list">{r.parts.map(part=><li key={part.ingredientId}><span>{name(part.ingredientId)}</span><b>{grams(part.grams)}</b></li>)}</ul>
      {r.method&&<p className="mg-preserve small muted">{r.method}</p>}
    </>
  }
  return <>
    <SearchBar filter={filter} setFilter={setFilter} hint="레시피 또는 재료 검색">
      {manager&&<button className="btn primary" onClick={()=>setEdit({id:'',name:'',version:1,method:'',yield:1,parts:[{ingredientId:w.ingredients[0].id,grams:100}]})}><Plus size={17}/>레시피 등록</button>}
    </SearchBar>
    <div className="grid">{!items.length&&empty}{items.map(r=><section className="card stack" key={r.id}>
      <div className="between">
        <div className="mg-line"><h3>{r.name}</h3><span className="pill demo">v{r.version}</span>{(r.yield??1)!==1&&<span className="pill demo">수율 {toPct(r.yield!)}%</span>}</div>
        {manager&&<button className="icon-btn" aria-label={r.name+' 수정'} onClick={()=>setEdit(r)}><Pencil size={17}/></button>}
      </div>
      <div className="between wrap small"><span className="muted tabular">1배 기준 · 재료 {r.parts.length}종 · 완성 예상 {grams(expectedWeight(r))}</span>{manager&&<b className="tabular">재료비 {won(p.state.recipeCosts[r.id+'@'+r.version])}</b>}</div>
      {content(r)}
      {r.version>1&&<details className="mg-details"><summary>이전 버전 보기</summary>
        {w.recipes.filter(old=>old.id===r.id&&old.version!==r.version).reverse().map(old=><div className="stack mg-details" key={old.version}><div className="between wrap small"><b>v{old.version} · {old.name}</b><span className="muted tabular">완성 예상 {grams(expectedWeight(old))}{(old.yield??1)!==1?` · 수율 ${toPct(old.yield!)}%`:''}</span></div>{content(old)}</div>)}
      </details>}
    </section>)}</div>
    {edit&&<Modal title={edit.id?'새 버전 만들기':'레시피 등록'} onClose={()=>setEdit(undefined)}>
      <form className="stack" onSubmit={async e=>{
        e.preventDefault()
        const f=new FormData(e.currentTarget)
        const recipe={...edit,name:field(f,'name'),method:field(f,'method'),yield:fromPct(Number(f.get('yieldPercent'))),parts:edit.parts.map((part,n)=>({...part,grams:Number(f.get(part.ingredientId+'-'+n))}))}
        if(await p.mutate('/api/recipes',{recipe},'레시피를 저장했어요.')) setEdit(undefined)
      }}>
        {edit.id&&<p className="notice">기존 수업과 생산 계획은 원래 레시피를 유지해요.</p>}
        <TextField label="레시피명" name="name" value={edit.name}/>
        <Quantity name="yieldPercent" label="조리 수율 (%)" min={10} max={200} step="0.1" value={toPct(edit.yield??1)}/>
        <p className="small muted">10~200% 범위로 입력해요. 기본값 100%이며 완성 예상 중량 계산에만 사용해요.</p>
        <b>1배 기준 재료와 중량 (g)</b>
        {edit.parts.map((part,n)=><div className="mg-part" key={part.ingredientId}>
          <select value={part.ingredientId} aria-label={'재료 '+(n+1)} onChange={e=>{
            const grams=Number(new FormData(e.currentTarget.form!).get(part.ingredientId+'-'+n))
            setEdit({...edit,parts:edit.parts.map(x=>x===part?{grams,ingredientId:e.target.value}:x)})
          }}>
            {w.ingredients.filter(i=>i.id===part.ingredientId||!edit.parts.some(x=>x.ingredientId===i.id)).map(i=><option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <input type="number" inputMode="decimal" step="0.001" min="0.001" name={part.ingredientId+'-'+n} aria-label={name(part.ingredientId)+' 중량'} required defaultValue={part.grams}/>
          <button type="button" className="icon-btn" aria-label="재료 빼기" disabled={edit.parts.length===1} onClick={()=>setEdit({...edit,parts:edit.parts.filter(x=>x!==part)})}><Trash2 size={16}/></button>
        </div>)}
        <button type="button" className="btn" disabled={edit.parts.length>=w.ingredients.length} onClick={()=>{
          const next=w.ingredients.find(i=>!edit.parts.some(x=>x.ingredientId===i.id))
          if(next) setEdit({...edit,parts:[...edit.parts,{ingredientId:next.id,grams:100}]})
        }}><Plus size={16}/>재료 추가</button>
        <label className="field">조리 방법<textarea rows={3} name="method" defaultValue={edit.method} maxLength={1000}/></label>
        <button className="btn primary" disabled={p.busy}>{edit.id?'새 버전 저장':'레시피 저장'}</button>
      </form>
    </Modal>}
  </>
}
