import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  CalendarDays,
  ChevronRight,
  Dog as DogIcon,
  FileText,
  Heart,
  Merge,
  Pencil,
  Phone,
  Plus,
  Scale,
  Search,
  Sparkles,
  Split,
  UserPlus,
} from 'lucide-react'
import type { Dog, Owner, Props } from './types'
import type { DogActivity, DogHistoryResponse, DogSex } from './dogProfileTypes'
import {
  activityLabels,
  buildWeightChartPoints,
  calcDogAge,
  checkDuplicateOwnerContact,
  filterMergeTargets,
  formatNeutered,
  getNonAllergyAvoids,
  getOwnerReviewFlags,
  sexLabels,
  validateOwnerSplit,
  type OwnerReviewFlag,
} from './dogProfileMath'
import { DataList, Modal, type ListColumn } from './ui'
import './dogProfile.css'

function field(data: FormData, key: string) {
  return String(data.get(key) ?? '').trim()
}

const sourceLabel: Record<string, string> = {
  consultation: '상담',
  profile: '프로필',
}

const summarySourceLabel: Record<string, string> = {
  rule: '규칙 기반 정리',
  ai: 'AI 정리',
}

function emptyDog(owner?: Owner): Dog {
  return {
    id: '',
    owner: owner?.name ?? '',
    ownerId: owner?.id ?? '',
    name: '',
    breed: '',
    weight: 0,
    avoid: [],
    allergies: [],
    preferred: [],
    note: '',
    birthDate: null,
    sex: null,
    neutered: null,
    targetWeight: null,
    activity: null,
    dietNote: '',
    medicalNote: '',
    feedingNote: '',
  }
}

interface OwnerGroup {
  owner: Owner
  dogs: Dog[]
  reviewFlags: OwnerReviewFlag[]
}

export default function DogProfile(p: Props) {
  const w = p.state.workshop
  const owners = w.owners ?? []
  const manager = p.session.role !== 'staff'
  const [view, setView] = useState<'owners' | 'dogs'>('owners')
  const [filter, setFilter] = useState('')
  const [onlyReview, setOnlyReview] = useState(false)
  const [ownerEdit, setOwnerEdit] = useState<Owner>()
  const [detailOwnerId, setDetailOwnerId] = useState<string>()
  const [splitOwnerId, setSplitOwnerId] = useState<string>()
  const [mergeOwnerId, setMergeOwnerId] = useState<string>()
  const [dogEdit, setDogEdit] = useState<Dog>()
  const [detailDogId, setDetailDogId] = useState<string>()

  const ingName = (id: string) => w.ingredients.find((i) => i.id === id)?.name ?? id
  const q = filter.trim().toLowerCase()

  const filteredDogs = useMemo(
    () =>
      w.dogs.filter((d) => {
        if (!q) return true
        const owner = owners.find((o) => o.id === d.ownerId || o.name === d.owner)
        const hay = [d.name, d.owner, d.breed, owner?.contact ?? '', owner?.note ?? '']
          .join(' ')
          .toLowerCase()
        return hay.includes(q)
      }),
    [w.dogs, owners, q],
  )

  const allOwnerGroups = useMemo<OwnerGroup[]>(() => {
    return owners.map((owner) => {
      const dogs = w.dogs.filter(
        (d) => d.ownerId === owner.id || (!d.ownerId && d.owner === owner.name),
      )
      const reviewFlags = getOwnerReviewFlags(owner, dogs, owners)
      return { owner, dogs, reviewFlags }
    })
  }, [owners, w.dogs])

  const reviewCount = useMemo(
    () => allOwnerGroups.filter((g) => g.reviewFlags.length > 0).length,
    [allOwnerGroups],
  )

  const ownerGroups = useMemo(() => {
    return allOwnerGroups.filter(({ owner, dogs, reviewFlags }) => {
      if (onlyReview && reviewFlags.length === 0) return false
      if (!q) return true
      const ownerMatch = [owner.name, owner.contact ?? '', owner.note ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q)
      const dogMatch = dogs.some((d) =>
        [d.name, d.breed, d.note].join(' ').toLowerCase().includes(q),
      )
      return ownerMatch || dogMatch
    })
  }, [allOwnerGroups, onlyReview, q])

  const detailDog = detailDogId ? w.dogs.find((d) => d.id === detailDogId) : undefined
  const detailOwner = detailDog
    ? owners.find((o) => o.id === detailDog.ownerId || o.name === detailDog.owner)
    : undefined
  const activeOwnerGroup = detailOwnerId
    ? allOwnerGroups.find((g) => g.owner.id === detailOwnerId)
    : undefined
  const splitOwnerGroup = splitOwnerId
    ? allOwnerGroups.find((g) => g.owner.id === splitOwnerId)
    : undefined
  const mergeOwnerGroup = mergeOwnerId
    ? allOwnerGroups.find((g) => g.owner.id === mergeOwnerId)
    : undefined

  const ownerColumns: ListColumn<OwnerGroup>[] = useMemo(() => [
    {
      key: 'name',
      label: '보호자',
      width: 'minmax(0, 1.3fr)',
      mobileRole: 'primary',
      sortValue: g => g.owner.name,
      render: g => (
        <span className="dp-owner-cell">
          <span className="dl-title">{g.owner.name} 보호자님</span>
        </span>
      ),
    },
    {
      key: 'contact',
      label: '연락처',
      width: '132px',
      mobileRole: 'secondary',
      render: g => <span className="dl-sub">{g.owner.contact || '연락처 미등록'}</span>,
    },
    {
      key: 'dogs',
      label: '강아지',
      width: 'minmax(0, 1.5fr)',
      mobileRole: 'meta',
      render: g => (
        <span className="dl-sub">
          {g.dogs.length ? g.dogs.map(d => d.name).join(', ') : '등록된 강아지 없음'}
        </span>
      ),
    },
    {
      key: 'count',
      label: '마리 수',
      width: '74px',
      align: 'right',
      mobileRole: 'right',
      sortValue: g => g.dogs.length,
      render: g => <b>{g.dogs.length}마리</b>,
    },
    {
      key: 'review',
      label: '상태',
      width: '92px',
      align: 'center',
      mobileRole: 'rightSub',
      sortValue: g => (g.reviewFlags.length > 0 ? 0 : 1),
      render: g => (
        g.reviewFlags.length > 0
          ? <span className="dl-status warn">확인 필요</span>
          : <span className="dl-sub">정상</span>
      ),
    },
  ], [])

  const dogColumns: ListColumn<Dog>[] = useMemo(() => [
    {
      key: 'name',
      label: '강아지',
      width: 'minmax(0, 1.4fr)',
      mobileRole: 'primary',
      sortValue: d => d.name,
      render: d => {
        const age = calcDogAge(d.birthDate, p.state.today)
        return (
          <>
            <span className="dl-title">{d.name}</span>
            <span className="dl-sub"> · {d.breed || '품종 미입력'}{age ? ` · ${age}` : ''}</span>
          </>
        )
      },
    },
    {
      key: 'owner',
      label: '보호자',
      width: 'minmax(0, 1.1fr)',
      mobileRole: 'secondary',
      sortValue: d => d.owner,
      render: d => {
        const owner = owners.find(o => o.id === d.ownerId || o.name === d.owner)
        return <span className="dl-sub">{d.owner}님{owner?.contact ? ` · ${owner.contact}` : ''}</span>
      },
    },
    {
      key: 'weight',
      label: '체중',
      width: '96px',
      align: 'right',
      mobileRole: 'right',
      sortValue: d => d.weight,
      render: d => (
        <b>
          {d.weight}kg
          {d.targetWeight ? <span className="dl-sub"> / {d.targetWeight}</span> : null}
        </b>
      ),
    },
    {
      key: 'diet',
      label: '식이·질환',
      width: 'minmax(0, 1.3fr)',
      mobileRole: 'rightSub',
      render: d => {
        const allergies = d.allergies ?? []
        const avoids = getNonAllergyAvoids(d.avoid, allergies)
        if (allergies.length > 0) {
          return <span className="dl-status danger">알레르기 {allergies.map(ingName).join(', ')}</span>
        }
        if (avoids.length > 0) {
          return <span className="dl-status warn">주의 {avoids.map(ingName).join(', ')}</span>
        }
        if (d.medicalNote?.trim()) {
          return <span className="dl-status muted">질환 메모</span>
        }
        return <span className="dl-sub">특이 없음</span>
      },
    },
  ], [owners, p.state.today, w.ingredients])

  return (
    <div className="dp stack">
      {/* 검색 & 주요 액션 */}
      <div className="row wrap">
        <label className="mg-filter">
          <Search size={18} />
          <input
            type="search"
            aria-label="보호자 또는 강아지 검색"
            placeholder="보호자, 강아지, 품종 검색"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <div className="row wrap dp-head-btns">
          {manager && (
            <button
              type="button"
              className="btn"
              onClick={() => setOwnerEdit({ id: '', name: '', contact: '', note: '' })}
            >
              <UserPlus size={17} />보호자 등록
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            onClick={() => setDogEdit(emptyDog(owners[0]))}
          >
            <Plus size={17} />강아지 등록
          </button>
        </div>
      </div>

      {/* 보기 전환 */}
      <div className="between wrap">
        <div className="segments">
          <button
            type="button"
            className={view === 'owners' ? 'selected' : ''}
            onClick={() => setView('owners')}
          >
            보호자별 ({owners.length})
          </button>
          <button
            type="button"
            className={view === 'dogs' ? 'selected' : ''}
            onClick={() => setView('dogs')}
          >
            강아지 전체 ({w.dogs.length})
          </button>
        </div>
        <div className="row wrap">
          {view === 'owners' && reviewCount > 0 && (
            <button
              type="button"
              className={'filter-chip' + (onlyReview ? ' active' : '')}
              aria-pressed={onlyReview}
              onClick={() => setOnlyReview((v) => !v)}
            >
              확인 필요만 ({reviewCount})
            </button>
          )}
          <span className="small muted">
            {manager ? '보호자 연락처는 가상 정보만 입력해 주세요' : '직원 계정에서는 연락처 일부가 가려집니다'}
          </span>
        </div>
      </div>

      {/* 보호자별 목록 */}
      {view === 'owners' ? (
        <DataList
          ariaLabel="보호자 목록"
          columns={ownerColumns}
          items={ownerGroups}
          rowKey={(g) => g.owner.id}
          rowClassName={(g) => (g.reviewFlags.length > 0 ? 'dl-tone-warn' : undefined)}
          onRowClick={(g) => setDetailOwnerId(g.owner.id)}
          empty="조건에 맞는 보호자가 없어요."
          footer={
            <>
              <span>보호자 합계</span>
              <span className="tabular">{ownerGroups.length}명 · 강아지 {ownerGroups.reduce((s, g) => s + g.dogs.length, 0)}마리</span>
            </>
          }
          renderMobile={(g) => (
            <div className="dl-mobile">
              <div className="dl-m-left">
                <div className="dl-m-primary">{g.owner.name} 보호자님</div>
                <div className="dl-m-secondary">
                  <span>{g.owner.contact || '연락처 미등록'}</span>
                  <span className="dl-m-sep">·</span>
                  <span>{g.dogs.length ? g.dogs.map((d) => d.name).join(', ') : '강아지 없음'}</span>
                </div>
              </div>
              <div className="dl-m-right">
                <div className="dl-m-right-main">{g.dogs.length}마리</div>
                {g.reviewFlags.length > 0 && (
                  <div className="dl-m-right-sub">
                    <span className="dl-status warn">확인 필요</span>
                  </div>
                )}
              </div>
              <ChevronRight className="dl-m-chevron" aria-hidden="true" />
            </div>
          )}
        />
      ) : (
        /* 강아지 전체 목록 */
        <DataList
          ariaLabel="강아지 전체 목록"
          columns={dogColumns}
          items={filteredDogs}
          rowKey={(d) => d.id}
          rowClassName={(d) => (d.allergies?.length ? 'dl-tone-danger' : undefined)}
          onRowClick={(d) => setDetailDogId(d.id)}
          empty="조건에 맞는 강아지가 없어요."
          footer={
            <>
              <span>등록 강아지 합계</span>
              <span className="tabular">{filteredDogs.length}마리</span>
            </>
          }
          renderMobile={(d) => {
            const age = calcDogAge(d.birthDate, p.state.today)
            const allergies = d.allergies ?? []
            const avoids = getNonAllergyAvoids(d.avoid, allergies)
            return (
              <div className="dl-mobile">
                <div className="dl-m-left">
                  <div className="dl-m-primary">
                    {d.name}
                    <span className="dl-sub"> · {d.breed || '품종 미입력'}{age ? ` · ${age}` : ''}</span>
                  </div>
                  <div className="dl-m-secondary">
                    <span>{d.owner} 보호자님</span>
                    {allergies.length > 0 && (
                      <>
                        <span className="dl-m-sep">·</span>
                        <span className="dl-danger-text">알레르기 {allergies.length}종</span>
                      </>
                    )}
                    {allergies.length === 0 && avoids.length > 0 && (
                      <>
                        <span className="dl-m-sep">·</span>
                        <span className="dl-warn-text">주의 {avoids.length}종</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="dl-m-right">
                  <div className="dl-m-right-main">{d.weight}kg</div>
                  {d.targetWeight ? (
                    <div className="dl-m-right-sub">목표 {d.targetWeight}kg</div>
                  ) : d.medicalNote?.trim() ? (
                    <div className="dl-m-right-sub">질환 메모</div>
                  ) : null}
                </div>
                <ChevronRight className="dl-m-chevron" aria-hidden="true" />
              </div>
            )
          }}
        />
      )}

      {/* 보호자 상세 모달 */}
      {activeOwnerGroup && (
        <Modal
          title={`${activeOwnerGroup.owner.name} 보호자님`}
          onClose={() => setDetailOwnerId(undefined)}
        >
          <div className="stack">
            <div className="between wrap">
              <span className="row small muted tabular">
                <Phone size={14} />
                {activeOwnerGroup.owner.contact || '연락처 미등록'}
              </span>
              {manager && (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    const target = activeOwnerGroup.owner
                    setDetailOwnerId(undefined)
                    setOwnerEdit(target)
                  }}
                >
                  <Pencil size={15} />보호자 수정
                </button>
              )}
            </div>
            {activeOwnerGroup.reviewFlags.length > 0 && (
              <div className="caution stack" role="note" aria-label="보호자 확인 필요 안내">
                <div className="row" style={{ gap: '6px' }}>
                  <AlertTriangle size={16} />
                  <strong>확인 필요</strong>
                </div>
                {activeOwnerGroup.reviewFlags.map((flag) => (
                  <p key={flag.kind} className="small">
                    {flag.detail}
                  </p>
                ))}
              </div>
            )}
            {activeOwnerGroup.owner.note && (
              <p className="notice small mg-preserve">{activeOwnerGroup.owner.note}</p>
            )}

            <div className="dp-dog-sublist">
              {activeOwnerGroup.dogs.map((d) => {
                const age = calcDogAge(d.birthDate, p.state.today)
                const allergies = d.allergies ?? []
                const avoids = getNonAllergyAvoids(d.avoid, allergies)
                return (
                  <div key={d.id} className="dp-dog-row">
                    <button
                      type="button"
                      className="dp-dog-row-main"
                      onClick={() => {
                        setDetailOwnerId(undefined)
                        setDetailDogId(d.id)
                      }}
                    >
                      <div className="dp-dog-row-head">
                        <strong>{d.name}</strong>
                        <span className="small muted tabular">
                          {d.breed || '품종 미입력'}
                          {age ? ` · ${age}` : ''} · {d.weight}kg
                          {d.targetWeight ? ` (목표 ${d.targetWeight}kg)` : ''}
                        </span>
                      </div>
                      <div className="dp-tag-row">
                        {allergies.length > 0 && (
                          <span className="pill warn">
                            알레르기 · {allergies.map(ingName).join(', ')}
                          </span>
                        )}
                        {avoids.length > 0 && (
                          <span className="dp-caution-pill">
                            주의 · {avoids.map(ingName).join(', ')}
                          </span>
                        )}
                        {d.medicalNote?.trim() && <span className="pill demo">질환 메모</span>}
                      </div>
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`${d.name} 프로필 수정`}
                      onClick={() => {
                        setDetailOwnerId(undefined)
                        setDogEdit(d)
                      }}
                    >
                      <Pencil size={16} />
                    </button>
                  </div>
                )
              })}
              {!activeOwnerGroup.dogs.length && (
                <p className="small muted">등록된 강아지가 없어요.</p>
              )}
            </div>

            <button
              type="button"
              className="btn"
              onClick={() => {
                const targetOwner = activeOwnerGroup.owner
                setDetailOwnerId(undefined)
                setDogEdit(emptyDog(targetOwner))
              }}
            >
              <Plus size={16} />이 보호자에 강아지 추가
            </button>

            {manager && (
              <div className="dp-owner-manage stack">
                <span className="small muted">보호자 정리 (대표·관리자 전용)</span>
                <div className="dp-owner-manage-btns">
                  <button
                    type="button"
                    className="btn block"
                    disabled={activeOwnerGroup.dogs.length < 2}
                    onClick={() => {
                      const id = activeOwnerGroup.owner.id
                      setDetailOwnerId(undefined)
                      setSplitOwnerId(id)
                    }}
                  >
                    <Split size={16} />보호자 나누기
                  </button>
                  <button
                    type="button"
                    className="btn block"
                    disabled={owners.length < 2}
                    onClick={() => {
                      const id = activeOwnerGroup.owner.id
                      setDetailOwnerId(undefined)
                      setMergeOwnerId(id)
                    }}
                  >
                    <Merge size={16} />다른 보호자와 합치기
                  </button>
                </div>
                {activeOwnerGroup.dogs.length < 2 && (
                  <p className="small muted">
                    보호자 나누기는 원래 보호자에게 최소 1마리가 남아야 하므로 강아지가 2마리 이상일 때 사용할 수 있어요.
                  </p>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* 보호자 나누기 모달 (대표·관리자 전용) */}
      {splitOwnerGroup && manager && (
        <OwnerSplitModal
          props={p}
          group={splitOwnerGroup}
          allOwners={owners}
          onClose={() => setSplitOwnerId(undefined)}
        />
      )}

      {/* 보호자 합치기 모달 (대표·관리자 전용) */}
      {mergeOwnerGroup && manager && (
        <OwnerMergeModal
          props={p}
          source={mergeOwnerGroup}
          allGroups={allOwnerGroups}
          onClose={() => setMergeOwnerId(undefined)}
        />
      )}

      {/* 보호자 등록/수정 모달 (대표·관리자 전용) */}
      {ownerEdit && manager && (
        <OwnerEditorModal
          props={p}
          owner={ownerEdit}
          allOwners={owners}
          onClose={() => setOwnerEdit(undefined)}
        />
      )}

      {/* 강아지 프로필 등록/수정 모달 */}
      {dogEdit && (
        <DogEditorModal
          props={p}
          dog={dogEdit}
          owners={owners}
          onClose={() => setDogEdit(undefined)}
        />
      )}

      {/* 강아지 상세 프로필 & 이력 모달 */}
      {detailDog && (
        <DogDetailModal
          props={p}
          dog={detailDog}
          owner={detailOwner}
          onClose={() => setDetailDogId(undefined)}
          onEdit={() => {
            const target = detailDog
            setDetailDogId(undefined)
            setDogEdit(target)
          }}
        />
      )}
    </div>
  )
}

function OwnerEditorModal({
  props: p,
  owner,
  allOwners,
  onClose,
}: {
  props: Props
  owner: Owner
  allOwners: Owner[]
  onClose: () => void
}) {
  const [name, setName] = useState(owner.name)
  const [contact, setContact] = useState(owner.contact ?? '')
  const [note, setNote] = useState(owner.note ?? '')

  const dupCheck = checkDuplicateOwnerContact(name, contact, allOwners, {
    excludeOwnerId: owner.id,
    mode: 'edit',
  })
  const canSubmit = Boolean(name.trim()) && dupCheck.ok && !p.busy

  return (
    <Modal
      title={owner.id ? '보호자 정보 수정' : '보호자 등록'}
      onClose={onClose}
    >
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!canSubmit) return
          const payload = {
            id: owner.id,
            name: name.trim(),
            contact: contact.trim() || null,
            note: note.trim(),
          }
          if (await p.mutate('/api/owners', { owner: payload }, '보호자 정보를 저장했어요.')) {
            onClose()
          }
        }}
      >
        <p className="notice">체험 중에는 가상의 보호자 정보와 연락처만 입력해 주세요.</p>
        <label className="field">
          보호자명
          <input
            name="name"
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {dupCheck.hasSameName && dupCheck.message && (
          <p className={dupCheck.ok ? 'notice small' : 'caution small'} role="status">
            {dupCheck.message}
          </p>
        )}
        <label className="field">
          {dupCheck.hasSameName ? '연락처 (필수 · 동명이인 구분)' : '연락처 (선택)'}
          <input
            name="contact"
            required={dupCheck.hasSameName}
            maxLength={100}
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            placeholder="예: 010-0000-1234"
          />
        </label>
        <p className="small muted">
          직원 계정에서는 연락처 끝 4자리만 표시됩니다. 연락처는 아래 메모에 적지 마세요.
        </p>
        <label className="field">
          보호자 메모 (선택)
          <textarea
            name="note"
            rows={3}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="방문 선호 시간이나 안내 시 참고할 내용을 남겨 주세요."
          />
        </label>
        <button type="submit" className="btn primary" disabled={!canSubmit}>
          보호자 저장
        </button>
      </form>
    </Modal>
  )
}

function OwnerSplitModal({
  props: p,
  group,
  allOwners,
  onClose,
}: {
  props: Props
  group: OwnerGroup
  allOwners: Owner[]
  onClose: () => void
}) {
  const [selectedDogIds, setSelectedDogIds] = useState<string[]>([])
  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
  const [note, setNote] = useState('')

  const toggleDog = (dogId: string) => {
    setSelectedDogIds((prev) =>
      prev.includes(dogId) ? prev.filter((id) => id !== dogId) : [...prev, dogId],
    )
  }

  const validation = validateOwnerSplit(group.dogs.length, selectedDogIds, name)
  const dupCheck = checkDuplicateOwnerContact(name, contact, allOwners, { mode: 'split' })
  const allSelected = group.dogs.length > 0 && selectedDogIds.length >= group.dogs.length
  const canSubmit = validation.ok && dupCheck.ok && !p.busy

  return (
    <Modal title={`${group.owner.name} 보호자 나누기`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!canSubmit) return
          const payload = {
            dogIds: selectedDogIds,
            owner: {
              name: name.trim(),
              contact: contact.trim() || null,
              note: note.trim(),
            },
          }
          const ok = await p.mutate(
            `/api/owners/${encodeURIComponent(group.owner.id)}/split`,
            payload,
            '보호자를 나누고 선택한 강아지를 옮겼어요.',
          )
          if (ok) onClose()
        }}
      >
        <p className={allSelected ? 'warning small' : 'notice small'}>
          {allSelected
            ? '원래 보호자에게 최소 1마리는 남아야 해요. 모두 옮기려면 보호자 정보 수정을 이용해 주세요.'
            : '새 보호자로 옮길 강아지를 골라 주세요. 원래 보호자에게 최소 1마리는 남아야 하며, 예약·상담·체중 기록은 그대로 유지돼요.'}
        </p>

        <fieldset className="mg-entry">
          <legend>
            옮길 강아지 선택 ({selectedDogIds.length}마리 선택 · {validation.remainingCount}마리 남음)
          </legend>
          <div className="dp-check-list">
            {group.dogs.map((d) => {
              const checked = selectedDogIds.includes(d.id)
              return (
                <label
                  key={d.id}
                  className={'dp-check-row' + (checked ? ' checked' : '')}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDog(d.id)}
                  />
                  <span className="dp-check-main">
                    <strong>{d.name}</strong>
                    <span className="small muted tabular">
                      {d.breed || '품종 미입력'} · {d.weight}kg
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>

        <label className="field">
          새 보호자명
          <input
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="새 보호자 이름 입력"
          />
        </label>

        {dupCheck.hasSameName && dupCheck.message && (
          <p className={dupCheck.ok ? 'notice small' : 'caution small'} role="status">
            {dupCheck.message}
          </p>
        )}

        <label className="field">
          {dupCheck.hasSameName ? '연락처 (필수 · 동명이인 구분)' : '연락처 (선택)'}
          <input
            required={dupCheck.hasSameName}
            maxLength={100}
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            placeholder="예: 010-0000-1234"
          />
        </label>

        <label className="field">
          보호자 메모 (선택)
          <textarea
            rows={2}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="안내 시 참고할 내용을 남겨 주세요."
          />
        </label>

        {!validation.ok && validation.reason && selectedDogIds.length > 0 && !allSelected && (
          <p className="small muted">{validation.reason}</p>
        )}

        <button type="submit" className="btn primary" disabled={!canSubmit}>
          <Split size={16} />보호자 나누기 저장
        </button>
      </form>
    </Modal>
  )
}

function OwnerMergeModal({
  props: p,
  source,
  allGroups,
  onClose,
}: {
  props: Props
  source: OwnerGroup
  allGroups: OwnerGroup[]
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [targetId, setTargetId] = useState('')

  const allOwners = useMemo(() => allGroups.map((g) => g.owner), [allGroups])
  const groupById = useMemo(
    () => new Map(allGroups.map((g) => [g.owner.id, g])),
    [allGroups],
  )
  const candidates = useMemo(
    () => filterMergeTargets(source.owner, allOwners, query),
    [source.owner, allOwners, query],
  )
  const selectedTarget = targetId ? groupById.get(targetId) : undefined

  return (
    <Modal title={`${source.owner.name} 보호자 합치기`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!selectedTarget) return
          const ok = await p.mutate(
            `/api/owners/${encodeURIComponent(source.owner.id)}/merge`,
            { targetId: selectedTarget.owner.id },
            `${source.owner.name} 보호자를 ${selectedTarget.owner.name} 보호자로 합쳤어요.`,
          )
          if (ok) onClose()
        }}
      >
        <div className="dp-section-box">
          <span className="dp-box-label">
            이동할 강아지 ({source.dogs.length}마리)
          </span>
          {source.dogs.length > 0 ? (
            <div className="dp-tag-row">
              {source.dogs.map((d) => (
                <span key={d.id} className="pill">
                  {d.name} ({d.breed || '품종 미입력'})
                </span>
              ))}
            </div>
          ) : (
            <p className="small muted">등록된 강아지가 없어 기존 보호자 정보만 정리돼요.</p>
          )}
        </div>

        <label className="mg-filter">
          <Search size={18} />
          <input
            type="search"
            aria-label="합칠 대상 보호자 검색"
            placeholder="대상 보호자 이름 또는 연락처 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>

        <div className="dp-merge-list" role="radiogroup" aria-label="합칠 대상 보호자 선택">
          {candidates.length === 0 ? (
            <p className="small muted" style={{ padding: '12px', textAlign: 'center' }}>
              조건에 맞는 대상 보호자가 없어요.
            </p>
          ) : (
            candidates.map((owner) => {
              const targetGroup = groupById.get(owner.id)
              const selected = targetId === owner.id
              const sameName = owner.name.trim() === source.owner.name.trim()
              return (
                <button
                  key={owner.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={'dp-merge-option' + (selected ? ' selected' : '')}
                  onClick={() => setTargetId(owner.id)}
                >
                  <div className="dp-merge-option-top">
                    <strong>{owner.name} 보호자님</strong>
                    <div className="row" style={{ gap: '6px' }}>
                      {sameName && <span className="pill caution">같은 이름</span>}
                      <span className="small muted tabular">
                        강아지 {targetGroup?.dogs.length ?? 0}마리
                      </span>
                    </div>
                  </div>
                  <div className="small muted tabular">
                    {owner.contact || '연락처 미등록'}
                    {targetGroup?.dogs.length
                      ? ` · ${targetGroup.dogs.map((d) => d.name).join(', ')}`
                      : ''}
                  </div>
                </button>
              )
            })
          )}
        </div>

        {selectedTarget ? (
          <div className="caution small">
            <strong>{source.owner.name}</strong> 보호자의 강아지 {source.dogs.length}마리
            {source.dogs.length > 0 ? `(${source.dogs.map((d) => d.name).join(', ')})` : ''}를{' '}
            <strong>{selectedTarget.owner.name}</strong> 보호자로 옮기고 기존{' '}
            <strong>{source.owner.name}</strong> 보호자를 삭제해요. 예약·상담·체중 기록은 그대로 유지되며 합친 뒤에는 되돌릴 수 없어요.
          </div>
        ) : (
          <p className="notice small">
            합칠 대상 보호자를 선택해 주세요. 원래 보호자의 모든 강아지가 대상 보호자로 옮겨지고 기존 보호자는 삭제돼요.
          </p>
        )}

        <button type="submit" className="btn primary" disabled={!selectedTarget || p.busy}>
          <Merge size={16} />보호자 합치기 확정
        </button>
      </form>
    </Modal>
  )
}

function DogEditorModal({
  props: p,
  dog,
  owners,
  onClose,
}: {
  props: Props
  dog: Dog
  owners: Owner[]
  onClose: () => void
}) {
  const w = p.state.workshop
  const matchedOwner = owners.find((o) => o.id === dog.ownerId || o.name === dog.owner)
  const [ownerId, setOwnerId] = useState<string>(matchedOwner?.id ?? (owners[0]?.id ?? ''))
  const [newOwnerName, setNewOwnerName] = useState<string>(matchedOwner ? '' : dog.owner)
  const [birthDate, setBirthDate] = useState<string>(dog.birthDate ?? '')
  const [allergies, setAllergies] = useState<string[]>(() => [...(dog.allergies ?? [])])
  const [avoids, setAvoids] = useState<string[]>(() =>
    getNonAllergyAvoids(dog.avoid, dog.allergies),
  )
  const [preferred, setPreferred] = useState<string[]>(() => [...(dog.preferred ?? [])])

  const liveAge = calcDogAge(birthDate, p.state.today)

  const toggleAllergy = (id: string) => {
    setAllergies((prev) => {
      const has = prev.includes(id)
      if (!has) {
        setAvoids((a) => a.filter((x) => x !== id))
        return [...prev, id]
      }
      return prev.filter((x) => x !== id)
    })
  }

  const toggleAvoid = (id: string) => {
    setAvoids((prev) => {
      const has = prev.includes(id)
      if (!has) {
        setAllergies((a) => a.filter((x) => x !== id))
        return [...prev, id]
      }
      return prev.filter((x) => x !== id)
    })
  }

  const togglePreferred = (id: string) => {
    setPreferred((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  return (
    <Modal title={dog.id ? '강아지 프로필 수정' : '강아지 프로필 등록'} onClose={onClose}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          const selectedOwner = owners.find((o) => o.id === ownerId)
          const ownerName = selectedOwner ? selectedOwner.name : newOwnerName.trim()
          const sexRaw = field(f, 'sex')
          const neuteredRaw = field(f, 'neutered')
          const activityRaw = field(f, 'activity')
          const targetWeightRaw = field(f, 'targetWeight')

          const payload = {
            id: dog.id,
            ownerId: selectedOwner ? selectedOwner.id : null,
            owner: ownerName,
            name: field(f, 'name'),
            breed: field(f, 'breed'),
            weight: Number(f.get('weight')),
            avoid: avoids,
            allergies,
            preferred,
            note: field(f, 'note'),
            birthDate: birthDate || null,
            sex: (sexRaw || null) as DogSex | null,
            neutered: neuteredRaw === '' ? null : neuteredRaw === 'true',
            targetWeight: targetWeightRaw ? Number(targetWeightRaw) : null,
            activity: (activityRaw || null) as DogActivity | null,
            dietNote: field(f, 'dietNote'),
            medicalNote: field(f, 'medicalNote'),
            feedingNote: field(f, 'feedingNote'),
          }
          if (await p.mutate('/api/dogs', { dog: payload }, '강아지 프로필을 저장했어요.')) {
            onClose()
          }
        }}
      >
        <p className="notice">체험 중에는 가상의 프로필 정보만 입력해 주세요.</p>

        {/* 보호자 선택 */}
        <label className="field">
          보호자
          <select
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
            aria-label="보호자 선택"
          >
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} 보호자님{o.contact ? ` (${o.contact})` : ''}
              </option>
            ))}
            <option value="">새 보호자 직접 입력</option>
          </select>
        </label>
        {!ownerId && (
          <label className="field">
            새 보호자명
            <input
              required
              maxLength={100}
              value={newOwnerName}
              onChange={(e) => setNewOwnerName(e.target.value)}
              placeholder="보호자 이름 입력"
            />
          </label>
        )}

        {/* 기본 정보 */}
        <div className="mg-fields">
          <label className="field">
            강아지 이름
            <input name="name" required maxLength={60} defaultValue={dog.name} />
          </label>
          <label className="field">
            품종
            <input name="breed" maxLength={60} defaultValue={dog.breed} />
          </label>
          <label className="field">
            생년월일 (선택)
            <input
              type="date"
              name="birthDate"
              max={p.state.today}
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
            />
          </label>
          <label className="field">
            성별
            <select name="sex" defaultValue={dog.sex ?? ''}>
              <option value="">미입력</option>
              <option value="male">남아</option>
              <option value="female">여아</option>
              <option value="unknown">미확인</option>
            </select>
          </label>
          <label className="field">
            중성화 여부
            <select
              name="neutered"
              defaultValue={dog.neutered == null ? '' : String(dog.neutered)}
            >
              <option value="">미입력</option>
              <option value="true">완료</option>
              <option value="false">미완료</option>
            </select>
          </label>
          <label className="field">
            활동량
            <select name="activity" defaultValue={dog.activity ?? ''}>
              <option value="">미입력</option>
              <option value="low">낮음</option>
              <option value="normal">보통</option>
              <option value="high">높음</option>
            </select>
          </label>
          <label className="field">
            현재 체중 (kg)
            <input
              name="weight"
              type="number"
              inputMode="decimal"
              step="0.001"
              min="0.001"
              max="150"
              required
              defaultValue={dog.weight || undefined}
            />
          </label>
          <label className="field">
            목표 체중 (kg, 선택)
            <input
              name="targetWeight"
              type="number"
              inputMode="decimal"
              step="0.001"
              min="0.1"
              max="150"
              defaultValue={dog.targetWeight ?? undefined}
            />
          </label>
        </div>
        {liveAge && <p className="small muted tabular">예상 나이 · {liveAge}</p>}

        {/* 알레르기 재료 칩 */}
        <fieldset className="mg-entry">
          <legend>알레르기 재료</legend>
          <div className="dp-chip-picker">
            {w.ingredients.map((i) => {
              const on = allergies.includes(i.id)
              return (
                <button
                  key={i.id}
                  type="button"
                  className={'dp-ing-chip allergy' + (on ? ' active' : '')}
                  aria-pressed={on}
                  onClick={() => toggleAllergy(i.id)}
                >
                  {i.name}
                </button>
              )
            })}
          </div>
        </fieldset>

        {/* 피해야 할 주의 재료 칩 (avoid - allergies) */}
        <fieldset className="mg-entry">
          <legend>피해야 할 주의 재료</legend>
          <div className="dp-chip-picker">
            {w.ingredients.map((i) => {
              const on = avoids.includes(i.id)
              const isAllergy = allergies.includes(i.id)
              return (
                <button
                  key={i.id}
                  type="button"
                  className={'dp-ing-chip avoid' + (on ? ' active' : '')}
                  aria-pressed={on}
                  disabled={isAllergy}
                  title={isAllergy ? '알레르기 재료로 이미 선택됨' : undefined}
                  onClick={() => toggleAvoid(i.id)}
                >
                  {i.name}
                </button>
              )
            })}
          </div>
          <p className="small muted dp-chip-hint">
            알레르기와 별개로 기피·제한할 재료를 선택해요. 알레르기를 해제하면 주의 목록에서도 함께 제외됩니다.
          </p>
        </fieldset>

        {/* 선호 재료 칩 */}
        <fieldset className="mg-entry">
          <legend>선호 재료</legend>
          <div className="dp-chip-picker">
            {w.ingredients.map((i) => {
              const on = preferred.includes(i.id)
              return (
                <button
                  key={i.id}
                  type="button"
                  className={'dp-ing-chip preferred' + (on ? ' active' : '')}
                  aria-pressed={on}
                  onClick={() => togglePreferred(i.id)}
                >
                  {i.name}
                </button>
              )
            })}
          </div>
        </fieldset>

        {/* 메모 항목 */}
        <label className="field">
          식이 제한 메모
          <textarea
            name="dietNote"
            rows={2}
            maxLength={2000}
            defaultValue={dog.dietNote ?? ''}
            placeholder="예: 저지방 식단 위주, 곡물 소량만 급여"
          />
        </label>
        <label className="field">
          질환 · 병력 메모
          <textarea
            name="medicalNote"
            rows={2}
            maxLength={2000}
            defaultValue={dog.medicalNote ?? ''}
            placeholder="예: 췌장염 이력, 슬개골 관리 중"
          />
          <span className="small muted">
            참고용 메모로만 표시되며 질환별 식단 적합성은 자동 판정하지 않아요.
          </span>
        </label>
        <label className="field">
          급여량 메모
          <textarea
            name="feedingNote"
            rows={2}
            maxLength={2000}
            defaultValue={dog.feedingNote ?? ''}
            placeholder="예: 하루 2회, 1회 110g 급여"
          />
        </label>
        <label className="field">
          기타 특이사항
          <textarea name="note" rows={2} maxLength={1000} defaultValue={dog.note} />
        </label>

        <button className="btn primary" disabled={p.busy}>
          프로필 저장
        </button>
      </form>
    </Modal>
  )
}

function DogDetailModal({
  props: p,
  dog,
  owner,
  onClose,
  onEdit,
}: {
  props: Props
  dog: Dog
  owner?: Owner
  onClose: () => void
  onEdit: () => void
}) {
  const w = p.state.workshop
  const [tab, setTab] = useState<'profile' | 'history'>('profile')
  const [history, setHistory] = useState<DogHistoryResponse>()
  const [histErr, setHistErr] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    setHistErr(false)
    fetch('/api/dogs/' + encodeURIComponent(dog.id) + '/history', { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then(setHistory)
      .catch(() => {
        if (!controller.signal.aborted) setHistErr(true)
      })
    return () => controller.abort()
  }, [dog.id, p.state.revision])

  const ingName = (id: string) => w.ingredients.find((i) => i.id === id)?.name ?? id
  const age = calcDogAge(dog.birthDate, p.state.today)
  const allergies = dog.allergies ?? []
  const avoids = getNonAllergyAvoids(dog.avoid, allergies)
  const preferred = dog.preferred ?? []
  const chart = useMemo(
    () => buildWeightChartPoints(history?.weightLogs ?? [], dog.targetWeight),
    [history?.weightLogs, dog.targetWeight],
  )
  const maxFreq = Math.max(1, ...(history?.recipeFrequency.map((r) => r.count) ?? [1]))

  return (
    <Modal title={`${dog.name} · ${dog.owner} 보호자님`} onClose={onClose}>
      <div className="stack dp-detail">
        <div className="between wrap">
          <div className="segments">
            <button
              type="button"
              className={tab === 'profile' ? 'selected' : ''}
              onClick={() => setTab('profile')}
            >
              상세 프로필
            </button>
            <button
              type="button"
              className={tab === 'history' ? 'selected' : ''}
              onClick={() => setTab('history')}
            >
              이력 · 체중 그래프
            </button>
          </div>
          <button type="button" className="btn small" onClick={onEdit}>
            <Pencil size={15} />수정
          </button>
        </div>

        {tab === 'profile' ? (
          <div className="stack">
            <div className="dp-kv-grid">
              <div className="dp-kv">
                <span>품종</span>
                <b>{dog.breed || '미입력'}</b>
              </div>
              <div className="dp-kv">
                <span>생년월일 · 나이</span>
                <b className="tabular">
                  {dog.birthDate ? `${dog.birthDate}${age ? ` (${age})` : ''}` : '미입력'}
                </b>
              </div>
              <div className="dp-kv">
                <span>성별 · 중성화</span>
                <b>
                  {dog.sex ? sexLabels[dog.sex] : '미입력'} · {formatNeutered(dog.neutered)}
                </b>
              </div>
              <div className="dp-kv">
                <span>현재 / 목표 체중</span>
                <b className="tabular">
                  {dog.weight}kg / {dog.targetWeight ? `${dog.targetWeight}kg` : '미설정'}
                </b>
              </div>
              <div className="dp-kv">
                <span>활동량</span>
                <b>{dog.activity ? activityLabels[dog.activity] : '미입력'}</b>
              </div>
              <div className="dp-kv">
                <span>보호자 연락처</span>
                <b className="tabular">{owner?.contact || '미등록'}</b>
              </div>
            </div>

            <div className="dp-section-box allergy-box">
              <span className="dp-box-label danger">
                <AlertTriangle size={14} />알레르기 재료
              </span>
              <div className="dp-tag-row">
                {allergies.length ? (
                  allergies.map((id) => (
                    <span key={id} className="pill warn">
                      {ingName(id)}
                    </span>
                  ))
                ) : (
                  <span className="small muted">등록된 알레르기 재료 없음</span>
                )}
              </div>
            </div>

            <div className="dp-section-box">
              <span className="dp-box-label">피해야 할 주의 재료</span>
              <div className="dp-tag-row">
                {avoids.length ? (
                  avoids.map((id) => (
                    <span key={id} className="dp-caution-pill">
                      {ingName(id)}
                    </span>
                  ))
                ) : (
                  <span className="small muted">등록된 일반 주의 재료 없음</span>
                )}
              </div>
            </div>

            <div className="dp-section-box">
              <span className="dp-box-label">
                <Heart size={14} />선호 재료
              </span>
              <div className="dp-tag-row">
                {preferred.length ? (
                  preferred.map((id) => (
                    <span key={id} className="pill">
                      {ingName(id)}
                    </span>
                  ))
                ) : (
                  <span className="small muted">등록된 선호 재료 없음</span>
                )}
              </div>
            </div>

            {dog.medicalNote?.trim() && (
              <div className="dp-section-box">
                <span className="dp-box-label">
                  <Activity size={14} />질환 · 병력 메모
                </span>
                <p className="mg-preserve small">{dog.medicalNote}</p>
                <p className="small muted">
                  참고용 기록이며 질환별 식단 적합성은 자동으로 판정하지 않아요.
                </p>
              </div>
            )}

            {dog.dietNote?.trim() && (
              <div className="dp-section-box">
                <span className="dp-box-label">식이 제한</span>
                <p className="mg-preserve small">{dog.dietNote}</p>
              </div>
            )}

            {dog.feedingNote?.trim() && (
              <div className="dp-section-box">
                <span className="dp-box-label">급여량 메모</span>
                <p className="mg-preserve small">{dog.feedingNote}</p>
              </div>
            )}

            {dog.note?.trim() && (
              <div className="dp-section-box">
                <span className="dp-box-label">
                  <FileText size={14} />기타 특이사항
                </span>
                <p className="mg-preserve small">{dog.note}</p>
              </div>
            )}
          </div>
        ) : (
          <div className="stack">
            {histErr ? (
              <p className="warning">강아지 이력을 불러오지 못했어요.</p>
            ) : !history ? (
              <p className="muted">이력을 불러오는 중…</p>
            ) : (
              <>
                {/* 1. 체중 변화 SVG 꺾은선 차트 */}
                <section className="dp-section-box stack">
                  <div className="between wrap">
                    <span className="dp-box-label">
                      <Scale size={14} />체중 변화
                    </span>
                    <span className="small muted tabular">
                      현재 {dog.weight}kg
                      {dog.targetWeight ? ` · 목표 ${dog.targetWeight}kg` : ''}
                    </span>
                  </div>
                  {chart.points.length > 0 ? (
                    <div className="dp-chart-wrap">
                      <svg
                        className="dp-chart-svg"
                        viewBox="0 0 320 148"
                        role="img"
                        aria-label={`${dog.name} 체중 변화 꺾은선 그래프`}
                      >
                        {/* Y축 기준선 */}
                        <line x1="36" y1="18" x2="302" y2="18" className="dp-grid-line" />
                        <line x1="36" y1="122" x2="302" y2="122" className="dp-grid-line" />
                        <text x="32" y="22" textAnchor="end" className="dp-axis-text">
                          {chart.maxKg}
                        </text>
                        <text x="32" y="125" textAnchor="end" className="dp-axis-text">
                          {chart.minKg}
                        </text>

                        {/* 목표 체중 점선 */}
                        {chart.targetY != null && chart.targetKg != null && (
                          <>
                            <line
                              x1="36"
                              y1={chart.targetY}
                              x2="302"
                              y2={chart.targetY}
                              className="dp-target-line"
                            />
                            <text
                              x="300"
                              y={Math.max(12, chart.targetY - 4)}
                              textAnchor="end"
                              className="dp-target-label"
                            >
                              목표 {chart.targetKg}kg
                            </text>
                          </>
                        )}

                        {/* 꺾은선 */}
                        {chart.points.length > 1 && (
                          <polyline points={chart.polyline} className="dp-weight-line" />
                        )}

                        {/* 데이터 점 */}
                        {chart.points.map((pt, idx) => (
                          <g key={`${pt.date}-${idx}`}>
                            <circle cx={pt.x} cy={pt.y} r="4" className="dp-weight-dot" />
                            <text
                              x={pt.x}
                              y={Math.max(12, pt.y - 8)}
                              textAnchor="middle"
                              className="dp-point-label"
                            >
                              {pt.kg}
                            </text>
                          </g>
                        ))}

                        {/* X축 날짜 */}
                        <text x="36" y="140" textAnchor="start" className="dp-axis-text">
                          {chart.points[0].date.slice(5)}
                        </text>
                        {chart.points.length > 1 && (
                          <text x="302" y="140" textAnchor="end" className="dp-axis-text">
                            {chart.points[chart.points.length - 1].date.slice(5)}
                          </text>
                        )}
                      </svg>
                    </div>
                  ) : (
                    <p className="small muted">아직 기록된 체중 변화 이력이 없어요.</p>
                  )}

                  {history.weightLogs.length > 0 && (
                    <ul className="mg-list">
                      {history.weightLogs.slice(0, 6).map((log, i) => (
                        <li key={`${log.date}-${log.kg}-${i}`}>
                          <span className="muted tabular">
                            {log.date} · {sourceLabel[log.source] ?? log.source}
                          </span>
                          <b className="tabular">{log.kg}kg</b>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* 2. 자주 만든 레시피 */}
                <section className="dp-section-box stack">
                  <span className="dp-box-label">
                    <DogIcon size={14} />자주 만든 레시피 (완료 수업 기준)
                  </span>
                  {history.recipeFrequency.length ? (
                    <div className="dp-freq-list">
                      {history.recipeFrequency.map((item) => (
                        <div key={item.recipeId} className="dp-freq-row">
                          <div className="between small">
                            <b>{item.name}</b>
                            <span className="muted tabular">{item.count}회</span>
                          </div>
                          <div className="dp-freq-track" aria-hidden="true">
                            <div
                              className="dp-freq-fill"
                              style={{ width: `${Math.round((item.count / maxFreq) * 100)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="small muted">완료한 수업 레시피 이력이 아직 없어요.</p>
                  )}
                </section>

                {/* 3. 상담 요약 */}
                <section className="dp-section-box stack">
                  <span className="dp-box-label">
                    <Sparkles size={14} />상담 요약 ({history.consultations.length}건)
                  </span>
                  {history.consultations.length ? (
                    <div className="stack">
                      {history.consultations.map((c) => (
                        <div key={c.bookingId} className="dp-consult-item">
                          <div className="between wrap">
                            <span className="small muted tabular">{c.date}</span>
                            <span className="pill demo">
                              {summarySourceLabel[c.summarySource] ?? '상담 기록'}
                            </span>
                          </div>
                          <p className="small mg-preserve">
                            {c.summary || '정리된 상담 요약이 아직 없어요.'}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="small muted">기록된 상담 이력이 없어요.</p>
                  )}
                </section>

                {/* 4. 수업 이력 */}
                <section className="dp-section-box stack">
                  <span className="dp-box-label">
                    <CalendarDays size={14} />수업 이력 ({history.classes.length}건)
                  </span>
                  {history.classes.length ? (
                    <ul className="mg-list">
                      {history.classes.map((cls) => (
                        <li key={cls.bookingId}>
                          <div>
                            <div className="mg-line">
                              <b className="tabular">
                                {cls.date} {cls.time}
                              </b>
                              <span className={'pill ' + (cls.completed ? '' : 'demo')}>
                                {cls.completed ? '완료' : '예정'}
                              </span>
                            </div>
                            <small className="muted">
                              {cls.menus
                                .map((m) => `${m.name} v${m.version} · ${m.scale}배`)
                                .join(' / ')}
                            </small>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="small muted">수업 이력이 없어요.</p>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
