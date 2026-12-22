'use client';

import { useState, useEffect } from 'react';
import { AREAS, getDoc } from '../lib/docs';
import { saveLocal, loadLocal, clearAll, countForms } from '../lib/store';
import { getMe, clearMe, unskipLogin, maskPhone, maskName } from '../lib/sync';
import DocForm from './DocForm';
import StepPage from './StepPage';
import HomeGuide from './HomeGuide';
import PathGate from './PathGate';
import BasicInfo from './BasicInfo';
import NewDocList from './NewDocList';
import NewDocForm from './NewDocForm';
import CounselWizard from './CounselWizard';
import CommitteeWizard from './CommitteeWizard';
import ProgramWizard from './ProgramWizard';
import SurveyWizard from './SurveyWizard';
import LinkWizard from './LinkWizard';
import VisitWizard from './VisitWizard';
import AllDocs from './AllDocs';
import CommitteeTidy from './CommitteeTidy';
import ProgramTidy from './ProgramTidy';
import SurveyTidy from './SurveyTidy';
import VisitTidy from './VisitTidy';
import LinkTidy from './LinkTidy';
import LocalTidy from './LocalTidy';
import AllTidy from './AllTidy';
import { getNewDoc } from '../lib/newdocs';

const STEP_IDS = ['open', 'join', 'diverse', 'local'];

export default function Home() {
  // view: {type:'home'} | {type:'step', areaId} | {type:'gate'} | {type:'basic'} | {type:'doc', doc}
  const [view, setView] = useState({ type: 'home' });
  // 참여성에 처음 들어갈 때 한 번 '서류 만드는 방식'을 고르게 한다
  const [pathChosen, setPathChosen] = useState(false);
  const [ready, setReady] = useState(false);
  // 이 브라우저에 저장된 서류 수 (null = 아직 모름)
  const [savedCount, setSavedCount] = useState(null);
  // 카카오톡·밴드 등 앱 안에서 열린 창인지 (저장이 쉽게 사라짐)
  const [inApp, setInApp] = useState(false);
  // 서버 저장에 연결된 전화번호·이름 (없으면 이 브라우저에만 저장)
  const [me, setMe] = useState(null);
  useEffect(() => { setMe(getMe()); }, []);

  useEffect(() => {
    try { setInApp(/KAKAOTALK|NAVER\(inapp|; ?BAND\/|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp|; wv\)/i.test(navigator.userAgent)); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (view.type === 'home') countForms().then(setSavedCount);
  }, [view.type]);

  // ── 마지막으로 보던 화면을 그대로 이어서 (같은 브라우저) ──
  useEffect(() => {
    const ui = loadLocal('ui');
    if (ui) {
      if (ui.pathChosen) setPathChosen(true);
      const v = ui.view;
      if (v?.type === 'doc' && v.docId) {
        const d = getDoc(v.docId);
        // 목록에서 감춘(예전 방식) 문서를 보고 있었으면 그 영역 목록으로 돌린다
        if (d?.hidden) setView({ type: 'step', areaId: d.area });
        else if (d) setView({ type: 'doc', doc: d });
      } else if (v?.type === 'step' && v.areaId) {
        setView({ type: 'step', areaId: v.areaId });
      } else if (v?.type === 'newdoc' && v.docId) {
        const d = getNewDoc(v.docId);
        if (d) setView({ type: 'newdoc', doc: d });
      } else if (['gate', 'basic', 'newlist', 'alldocs', 'localtidy', 'alltidy'].includes(v?.type)) {
        setView({ type: v.type });
      }
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const v = (view.type === 'doc' || view.type === 'newdoc') ? { type: view.type, docId: view.doc.id } : view;
    saveLocal('ui', { view: v, pathChosen });
  }, [view, pathChosen, ready]);

  // 테스트하거나 처음부터 다시 할 때: 이 브라우저에 저장된 내용 전부 삭제
  const resetEverything = async () => {
    const msg = me
      ? '저장된 작성 내용(문서 입력값·첨부한 사진·기본사항·체크 표시)을 이 브라우저와 서버 보관함에서 모두 지울까요?\n\n다른 컴퓨터에서도 더는 볼 수 없게 됩니다. (서버에는 예전 것이 한동안 백업으로 남아 문의하시면 되살릴 수 있어요)'
      : '이 브라우저에 저장된 작성 내용(문서 입력값·첨부한 사진·기본사항·체크 표시)을 모두 지울까요?\n\n지우면 되돌릴 수 없습니다.';
    if (!window.confirm(msg)) return;
    await clearAll({ server: !!me });
    window.location.reload();
  };

  // 다른 번호로 바꾸기: 서버 자료는 그대로 두고, 이 브라우저만 비운 뒤 연결 화면으로
  const switchAccount = async () => {
    if (!window.confirm('다른 전화번호로 바꿀까요?\n\n지금 번호의 자료는 서버에 그대로 남고, 이 브라우저에서만 비워집니다. 다음 화면에서 번호와 이름을 다시 넣게 됩니다.')) return;
    await clearAll({ server: false });
    clearMe();
    unskipLogin();
    window.location.reload();
  };
  const connectAccount = () => { unskipLogin(); window.location.reload(); };

  const go = (next) => { setView(next); window.scrollTo(0, 0); };
  const goHome = () => go({ type: 'home' });
  const goGate = () => go({ type: 'gate' });
  // 참여성부터는 서류 단계 → 방식을 아직 안 골랐으면 갈림길 화면부터
  // 지자체는 서류 카드가 없고 전용 화면 하나로 바로 간다
  const goStep = (areaId) => {
    if (areaId === 'join' && !pathChosen) return goGate();
    if (areaId === 'local') return go({ type: 'localtidy' });
    go({ type: 'step', areaId });
  };
  const goAll = () => go({ type: 'alltidy' });

  // 저장된 화면을 불러오는 아주 짧은 순간 (깜빡임 방지)
  if (!ready) return <div className="wrap" />;

  if (view.type === 'doc') {
    // 가지고 있는 자료를 올려 한 흐름으로 정리하는 서류 (기존 서류 분석·정리)
    if (view.doc.tidy === 'committee') {
      return <CommitteeTidy onBack={() => go({ type: 'step', areaId: view.doc.area })} />;
    }
    if (view.doc.tidy === 'program') {
      return <ProgramTidy onBack={() => go({ type: 'step', areaId: view.doc.area })} />;
    }
    if (view.doc.tidy === 'survey') {
      return <SurveyTidy onBack={() => go({ type: 'step', areaId: view.doc.area })} />;
    }
    if (view.doc.tidy === 'visit') {
      return <VisitTidy onBack={() => go({ type: 'step', areaId: view.doc.area })} />;
    }
    if (view.doc.tidy === 'link') {
      return (
        <LinkTidy
          onBack={() => go({ type: 'step', areaId: view.doc.area })}
          onNextArea={() => goStep('local')}
        />
      );
    }
    // 문서 작성 후 뒤로가면 그 문서가 속한 단계로 돌아감
    return (
      <DocForm
        doc={view.doc}
        onBack={() => go({ type: 'step', areaId: view.doc.area })}
        onNextDoc={(d) => go({ type: 'doc', doc: d })}
      />
    );
  }

  if (view.type === 'gate') {
    return (
      <PathGate
        onNew={() => { setPathChosen(true); go({ type: 'basic' }); }}
        onExisting={() => { setPathChosen(true); go({ type: 'step', areaId: 'join' }); }}
        onHome={goHome}
      />
    );
  }

  if (view.type === 'basic') {
    return (
      <BasicInfo
        onBack={goGate}
        onHome={goHome}
        onGoDocs={() => go({ type: 'newlist' })}
      />
    );
  }

  // ── 서류 새로 만들기 (기존 분석·정리와 별개 흐름) ──
  if (view.type === 'newlist') {
    return (
      <NewDocList
        onSelect={(d) => go({ type: 'newdoc', doc: d })}
        onBasic={() => go({ type: 'basic' })}
        onGate={goGate}
        onHome={goHome}
        onAll={() => go({ type: 'alldocs' })}
      />
    );
  }

  // 만든 서류를 한 권으로 묶기
  if (view.type === 'alldocs') {
    // 묶음 화면에서 '고치러 가기'를 누르면 그 서류로 바로 이동
    const DOC_OF = {
      counsel: 'counsel-new', committee: 'committee-new', program: 'program-new',
      survey: 'survey-new', visit: 'visit-new', link: 'link-new', local: 'local-new',
    };
    return (
      <AllDocs
        onBack={() => go({ type: 'newlist' })}
        onOpenDoc={(key) => {
          const d = getNewDoc(DOC_OF[key]);
          if (d) go({ type: 'newdoc', doc: d });
        }}
      />
    );
  }

  if (view.type === 'newdoc') {
    const back = () => go({ type: 'newlist' });
    // 서류에 따라 한 단계씩 물어보며 만드는 방식 (wizard 값으로 갈라짐)
    if (view.doc.wizard === 'committee') return <CommitteeWizard onBack={back} />;
    if (view.doc.wizard === 'program') return <ProgramWizard onBack={back} />;
    if (view.doc.wizard === 'survey') return <SurveyWizard onBack={back} />;
    if (view.doc.wizard === 'link') return <LinkWizard onBack={back} />;
    if (view.doc.wizard === 'visit') return <VisitWizard onBack={back} />;
    // 지자체는 두 길이 같은 화면을 쓰되 저장 자리를 나눈다
    if (view.doc.wizard === 'local') return <LocalTidy onBack={back} storeKey="local-new" docId="local-new" />;
    if (view.doc.wizard) return <CounselWizard onBack={back} />;
    return <NewDocForm doc={view.doc} onBack={back} />;
  }

  // 지자체 자체기준 (4단계) — 서류 카드 없이 전용 화면
  if (view.type === 'localtidy') {
    return (
      <LocalTidy
        onBack={() => go({ type: 'step', areaId: 'diverse' })}
        onNextArea={goAll}
      />
    );
  }

  // ②번 길 전체 문서 묶기
  if (view.type === 'alltidy') {
    return (
      <AllTidy
        onBack={() => go({ type: 'localtidy' })}
        onOpenDoc={(docId) => {
          if (docId === 'local-tidy') return go({ type: 'localtidy' });
          const d = getDoc(docId);
          if (d) go({ type: 'doc', doc: d });
        }}
      />
    );
  }

  if (view.type === 'step') {
    return (
      <StepPage
        areaId={view.areaId}
        onSelectDoc={(doc) => go({ type: 'doc', doc })}
        onGo={goStep}
        onHome={goHome}
        onGate={goGate}
        onAll={goAll}
      />
    );
  }

  // ── 첫 페이지: 심사기준 안내 ──
  return (
    <div className="wrap">
      <header className="hero">
        <h1>열린어린이집 문서 도우미</h1>
        <p>먼저 <b>심사기준</b>을 확인하고, <b>개방성 → 참여성 → 다양성</b> 순서로<br />단계별로 필요한 서류를 만들어 <b>PDF로 저장</b>하세요.</p>
      </header>

      {/* 가장 먼저 읽어야 할 안내 */}
      <section className="notice">
        <div className="notice-head">
          <span className="notice-badge">필독</span>
          <h2>시작하기 전에 꼭 읽어주세요</h2>
        </div>

        <div className="notice-body">
          <p className="notice-maker"><b>영유아교육디자인연구소</b>가 제작한 시스템입니다.</p>
          <p className="notice-use">
            우리 원의 <b>열린어린이집 준비를 위한 문서 정리</b>와,<br />
            <b>기존에 부족했던 문서를 미리 만들어 두기</b> 위한 시스템입니다.
          </p>
        </div>

        <div className="notice-alert">
          <span className="notice-ico">⚠️</span>
          <p><b>유료로 제공되는 시스템입니다.</b> 주위에 <b>무단으로 배포할 경우 500만원의 벌금</b>이 부과될 수 있습니다.</p>
        </div>

        <div className="notice-alert period">
          <span className="notice-ico">🗓️</span>
          <p>열린어린이집 준비를 위해 <b>2026년 12월까지</b> 사용하세요. <b>2027년부터는 사용할 수 없습니다.</b></p>
        </div>
      </section>

      <div className="save-band">
        <p>💾 <b>작성한 내용은 이 컴퓨터(브라우저)에 자동으로 저장됩니다.</b> 새로고침하거나 창을 닫았다 열어도 <b>마지막에 보던 화면과 입력한 내용·사진이 그대로</b> 이어집니다.</p>
        {savedCount !== null && (
          <p className="save-count">
            {savedCount > 0
              ? <>📂 이 브라우저에 <b>저장된 서류 {savedCount}건</b>이 있어요.</>
              : <>📂 이 브라우저에는 <b>아직 저장된 서류가 없어요.</b> 전에 만든 자료가 안 보이면, <b>그때 쓰던 컴퓨터·브라우저(크롬/엣지 등)</b>로 들어오셨는지 확인해 주세요.</>}
          </p>
        )}
        {me ? (
          <p className="save-account">
            <span>☁ <b>{maskPhone(me.phone)} ({maskName(me.name)})</b>로 <b>서버에도 함께 저장</b>됩니다. 다른 컴퓨터·휴대폰에서 같은 번호·이름으로 들어오면 그대로 이어져요.</span>
            <button type="button" onClick={switchAccount}>다른 번호로 바꾸기</button>
          </p>
        ) : (
          <p className="save-account">
            <span>⚠️ 지금은 <b>이 브라우저에만</b> 저장되고 있어요. 다른 컴퓨터·휴대폰, 다른 브라우저, 시크릿 창에서는 보이지 않아요.</span>
            <button type="button" onClick={connectAccount}>전화번호로 서버 저장 연결하기</button>
          </p>
        )}
        <p className="save-tip">※ 완성한 서류는 <b>PDF·한글 파일로도 꼭 저장</b>해 두세요.</p>
        {inApp && (
          <p className="save-warn">⚠️ 지금 <b>카카오톡·밴드 같은 앱 안의 창</b>에서 열려 있어요. 이 창에서 쓴 내용은 <b>쉽게 사라질 수 있어요.</b> 오른쪽 위 ⋮(또는 ···) 단추 → <b>「다른 브라우저로 열기」</b>를 눌러 크롬이나 사파리에서 써 주세요.</p>
        )}
        <button className="save-band-reset" onClick={resetEverything}>저장된 내용 전체 지우기</button>
      </div>

      <div className="intro">
        <p>📌 아래 <b>1 → 2 → 3</b> 순서로 확인하세요. ① 무엇을 몇 번 만들어야 하는지, ② 우리 지역 기준은 어떤지, ③ 최소 선정기준을 넘는지 검토한 뒤, <b>개방성부터 순서대로</b> 문서를 만들면 됩니다.</p>
        <p className="intro-src">※ 교육부 「열린어린이집 선정·운영 기준」 기반</p>
      </div>

      <HomeGuide />

      {/* 시작하기 */}
      <div className="start-box">
        <h3>이제 문서를 만들어 볼까요?</h3>
        <p>1단계 개방성부터 차례로 진행합니다.</p>
        <button className="start-btn" onClick={() => go({ type: 'step', areaId: 'open' })}>
          1단계 · 개방성부터 시작하기 →
        </button>
        <div className="start-jump">
          바로 이동:
          {STEP_IDS.map((id, i) => {
            const a = AREAS.find((x) => x.id === id);
            return (
              <button key={id} className="jump-chip" onClick={() => goStep(id)} style={{ '--c': a.color }}>
                {i + 1}. {a.label}
              </button>
            );
          })}
        </div>
      </div>

      <footer className="foot">
        <p>2027년 기준 견본 (2026 열린어린이집 선정·운영 기준(교육부) 내용 기반 — 2027 공식 기준 발표 후 다시 확인 예정) · 만든 서류는 어린이집에서 보관·제출용으로 사용하세요.</p>
      </footer>
    </div>
  );
}
