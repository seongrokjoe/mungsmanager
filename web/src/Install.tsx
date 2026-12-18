import { useState } from 'react'
import {
  CheckCircle2,
  Download,
  Info,
  MoreVertical,
  Share,
  Smartphone,
  SquarePlus,
  X,
} from 'lucide-react'
import type { Props } from './types'

const BANNER_DISMISSED_KEY = 'mungs:install-banner-dismissed'

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return Boolean(nav.standalone) || Boolean(window.matchMedia?.('(display-mode: standalone)').matches)
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function isIosSafari(): boolean {
  if (!isIosDevice()) return false
  const ua = navigator.userAgent
  const otherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua)
  return /Safari/i.test(ua) && !otherBrowser
}

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(BANNER_DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

function writeDismissed() {
  try {
    window.localStorage.setItem(BANNER_DISMISSED_KEY, '1')
  } catch {
    // 저장 공간 제한 환경에서는 현재 세션에서만 닫는다.
  }
}

export function InstallBanner({ onOpen }: { onOpen: () => void }) {
  const [dismissed, setDismissed] = useState(() => readDismissed())
  if (dismissed || isStandalone() || !isIosSafari()) return null
  return (
    <div className="install-banner" role="region" aria-label="홈 화면 추가 안내">
      <div className="install-banner-copy">
        <Smartphone size={18} />
        <span>아이폰 홈 화면에 추가하면 앱처럼 한 번에 열 수 있어요.</span>
      </div>
      <div className="install-banner-actions">
        <button type="button" className="btn small" onClick={onOpen}>
          추가 방법
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="설치 안내 닫기"
          onClick={() => {
            writeDismissed()
            setDismissed(true)
          }}
        >
          <X size={17} />
        </button>
      </div>
    </div>
  )
}

const iphoneSteps = [
  {
    num: '01',
    icon: Share,
    title: 'Safari ‘공유’ 버튼 누르기',
    detail: '화면 아래쪽 가운데(또는 주소창 옆)의 네모 위 화살표(공유) 아이콘을 눌러 주세요.',
  },
  {
    num: '02',
    icon: SquarePlus,
    title: '‘홈 화면에 추가’ 선택하기',
    detail: '공유 메뉴를 아래로 조금 내린 뒤 ‘홈 화면에 추가’ 항목을 선택해 주세요.',
  },
  {
    num: '03',
    icon: CheckCircle2,
    title: '오른쪽 위 ‘추가’ 누르기',
    detail: '이름(MungsManager)을 확인하고 오른쪽 위 ‘추가’를 누르면 홈 화면에 아이콘이 생성돼요.',
  },
] as const

export default function Install(_props: Props) {
  const installed = isStandalone()
  const iosOtherBrowser = isIosDevice() && !isIosSafari()

  return (
    <div className="stack">
      <section className="card stack">
        <div className="between wrap">
          <div className="row">
            <Smartphone size={19} />
            <h2>{installed ? '홈 화면 앱으로 실행 중이에요' : '홈 화면에 추가하기'}</h2>
          </div>
          <span className={'pill ' + (installed ? '' : 'demo')}>
            {installed ? '설치됨' : '브라우저 실행 중'}
          </span>
        </div>
        <p className="muted small">
          {installed
            ? '이미 홈 화면 앱(Standalone) 모드로 열려 있어요. 별도 설치 없이 바로 사용하실 수 있습니다.'
            : '앱스토어를 거치지 않고 브라우저에서 바로 홈 화면에 아이콘을 추가해 앱처럼 사용할 수 있어요.'}
        </p>
        {!installed && iosOtherBrowser && (
          <p className="notice">
            아이폰에서는 Safari 브라우저로 열어야 ‘홈 화면에 추가’ 메뉴가 표시돼요. 현재 주소를 복사해 Safari에서 열어 주세요.
          </p>
        )}
      </section>

      <section className="stack" aria-label="아이폰 Safari 추가 순서">
        <div className="between wrap">
          <h2>아이폰 Safari 안내</h2>
          <span className="small muted">3단계 · 약 10초</span>
        </div>
        <div className="install-steps">
          {iphoneSteps.map(({ num, icon: Icon, title, detail }) => (
            <article key={num} className="install-step">
              <div className="install-step-head">
                <span className="install-step-num">STEP {num}</span>
                <span className="install-step-icon" aria-hidden="true">
                  <Icon size={18} />
                </span>
              </div>
              <h3>{title}</h3>
              <p>{detail}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="card stack" aria-label="안드로이드 Chrome 안내">
        <div className="between wrap">
          <h2>안드로이드 Chrome 안내</h2>
          <span className="pill demo">Chrome</span>
        </div>
        <ul className="install-list">
          <li>
            <MoreVertical size={18} />
            <span>Chrome 오른쪽 위 점 세 개(⋮) 메뉴 버튼을 눌러 주세요.</span>
          </li>
          <li>
            <Download size={18} />
            <span>‘앱 설치’ 또는 ‘홈 화면에 추가’를 선택한 뒤 ‘설치’를 눌러 완료합니다.</span>
          </li>
        </ul>
      </section>

      <div className="notice row" role="note">
        <Info size={17} />
        <span className="small">
          공방 PC 서버가 켜져 있는 같은 Wi-Fi(또는 연결된 사설 망)에서 사용할 수 있어요. API 데이터는 보안을 위해 오프라인 캐시에 저장하지 않습니다.
        </span>
      </div>
    </div>
  )
}
