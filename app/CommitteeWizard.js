'use client';

import { useState, useEffect, useRef } from 'react';
import { saveForm, loadForm, clearForm } from '../lib/store';
import { fileToResizedDataURL } from '../lib/image';
import {
  MEMBER_ROLES, emptyData, emptyMeeting, suggestMembers,
  whenText, agendaList, meetingHasContent, meetingDone, membersOf, attendText,
  defaultRulesText, defaultOrder, defaultAgenda, defaultMemo, qLabel, isFirstOfYear, yearDocAt,
  buildCommitteeDoc, buildOneMeetingDoc, toHwpxBlocks,
  meetingsOf, yearsOf, applyPicks, DEFAULT_PICKS, savedPicks, minutesKey, minutesStale,
} from '../lib/committeeDoc';
import Block from './NewBlocks';
import PrintSheet from './PrintSheet';
import QuarterPicker from './QuarterPicker';

// 고른 분기에 걸친 해마다 위원 명단 자리를 만들어 둔다
const initMembers = (basic, years) => {
  const base = suggestMembers(basic);
  const out = {};
  years.forEach((y) => { out[y] = base.map((x) => ({ ...x })); });
  return out;
};

const KEY = 'committee-wizard';
const MAX_PHOTOS = 4;

// 한 차수 안에서 지나가는 단계
const STEPS = ['agenda', 'notice', 'minutes', 'result', 'photos', 'done'];
const STEP_TITLE = {
  agenda: '참석자와 안건',
  notice: '개최 공지문 만들기',
  minutes: '회의록 만들기',
  result: '회의결과 공지문 만들기',
  photos: '회의 사진 넣기',
  done: '이 차수 문서 정리본',
};

export default function CommitteeWizard({ onBack }) {
  const [data, setData] = useState(emptyData());
  const [basic, setBasic] = useState(null);
  // view: {v:'basic'} | {v:'rules'} | {v:'pick'} | {v:'step', q, s} | {v:'save'}
  const [view, setView] = useState({ v: 'basic' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [saveMsg, setSaveMsg] = useState('');
  const loadedRef = useRef(false);
  const timer = useRef(null);

  // ── 불러오기 / 자동 저장 ──
  useEffect(() => {
    let alive = true;
    Promise.all([loadForm(KEY), loadForm('basic-info')]).then(([saved, b]) => {
      if (!alive) return;
      setBasic(b || {});
      if (saved?.meetings) {
        // picks가 없는 예전 저장분은 그때 기본값(25년 4분기~26년 3분기)으로 — 새 기본값(27년 기준)으로 옮겨 가지 않게
        setData({ ...emptyData(), ...saved, picks: savedPicks(saved) });
        if (saved.view) setView(saved.view);
      } else {
        setData({ ...emptyData(), members: initMembers(b, yearsOf({ picks: DEFAULT_PICKS })) });
      }
      loadedRef.current = true;
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!loadedRef.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { saveForm(KEY, { ...data, view }); }, 600);
    return () => clearTimeout(timer.current);
  }, [data, view]);

  const center = basic?.centerName?.trim() || '';
  const meetings = meetingsOf(data);          // 원장님이 고른 분기 → 차수 목록
  const years = yearsOf(data);
  const q = Math.min(view.q ?? 0, meetings.length - 1);
  const info = meetings[q];
  const meeting = data.meetings[q] || emptyMeeting();
  const members = membersOf(data, q);

  // 정리할 분기 바꾸기 — 이미 적어 둔 내용은 그 분기를 따라간다
  function setPicks(picks) {
    const gone = meetings.filter((mi) => !picks.includes(mi.key) && meetingHasContent(data.meetings[meetings.indexOf(mi)]));
    if (gone.length && !window.confirm(`${gone.map((x) => x.quarter).join(', ')}에 적어 둔 내용이 지워집니다. 그래도 뺄까요?`)) return;
    setData((d) => applyPicks(d, picks, emptyMeeting));
    setView((v) => (v.v === 'step' ? { v: 'pick' } : v));
  }

  const upd = (patch) => setData((d) => ({
    ...d,
    meetings: d.meetings.map((m, i) => (i === q ? { ...m, ...patch } : m)),
  }));
  const updMeeting = (i, patch) => setData((d) => ({
    ...d,
    meetings: d.meetings.map((m, n) => (n === i ? { ...m, ...patch } : m)),
  }));
  const setMembers = (year, list) => setData((d) => ({ ...d, members: { ...d.members, [year]: list } }));
  const setRules = (year, patch) => setData((d) => ({ ...d, rules: { ...d.rules, [year]: { ...d.rules[year], ...patch } } }));

  // 안건·회의 메모 화면에 들어오면 그 분기에 흔한 내용을 미리 채워 준다 (비어 있을 때만)
  useEffect(() => {
    if (!loadedRef.current || view.v !== 'step') return;
    const m = data.meetings[q];
    if (view.s === 'agenda' && !m?.agenda?.trim()) upd({ agenda: defaultAgenda(q, meetings) });
    if (view.s === 'minutes' && !m?.memo?.trim()) upd({ memo: defaultMemo(q, meetings) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.v, view.s, q]);

  const go = (v) => { setErr(''); setView(v); window.scrollTo(0, 0); };
  const stepIdx = STEPS.indexOf(view.s);
  const goStep = (s) => go({ v: 'step', q, s });
  const next = () => goStep(STEPS[Math.min(stepIdx + 1, STEPS.length - 1)]);
  const prev = () => (stepIdx <= 0 ? go({ v: 'pick' }) : goStep(STEPS[stepIdx - 1]));

  // ── AI 부르기 ──
  async function ask(kind, extra = {}) {
    setBusy(true);
    setErr('');
    try {
      const res = await fetch('/api/committee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          center,
          quarter: `${info.no} · ${qLabel(q, meetings)} (회계연도 ${info.year}년도)`,
          when: whenText(meeting),
          place: meeting.place,
          attend: attendText(members, meeting),
          agenda: agendaList(meeting).map((t, i) => `${i + 1}. ${t}`).join('\n'),
          sample: data.samples?.[kind] || '',
          ...extra,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'AI 서버 오류');
      return j;
    } catch (e) {
      setErr(e.message || 'AI를 부르지 못했습니다');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function makeNotice() {
    const j = await ask('notice', meeting.noticeGreeting && meeting.noticeFeedback
      ? { previous: `${meeting.noticeGreeting}\n\n${meeting.noticeClosing}`, feedback: meeting.noticeFeedback } : {});
    if (j?.result) upd({ noticeGreeting: j.result.greeting || '', noticeClosing: j.result.closing || '', noticeFeedback: '' });
  }

  async function makeMinutes() {
    if (!meeting.memo?.trim()) { setErr('회의에서 오간 이야기를 먼저 적어주세요.'); return; }
    const j = await ask('minutes', {
      memo: meeting.memo,
      ...(meeting.discussion && meeting.minutesFeedback
        ? { previous: `[회의순서]\n${meeting.order}\n\n[토의 및 의결사항]\n${meeting.discussion}`, feedback: meeting.minutesFeedback } : {}),
    });
    if (j?.result) upd({ order: j.result.order || defaultOrder(meeting), discussion: j.result.discussion || '', minutesFeedback: '', minutesBasis: minutesKey(meeting) });
  }

  async function makeResult() {
    const prev = (meeting.resultItems || []).map((x) => `${x.title}\n${x.body}`).join('\n\n');
    const j = await ask('result', {
      memo: meeting.memo, decisions: meeting.discussion,
      ...(prev && meeting.resultFeedback ? { previous: prev, feedback: meeting.resultFeedback } : {}),
    });
    if (j?.result) {
      upd({
        resultIntro: j.result.intro || '',
        resultItems: Array.isArray(j.result.items) ? j.result.items : [],
        resultClosing: j.result.closing || '',
        resultFeedback: '',
      });
    }
  }

  async function makeFeature() {
    const j = await ask('feature', {
      memo: meeting.memo, decisions: meeting.discussion,
      ...(meeting.feature && meeting.featureFeedback
        ? { previous: meeting.feature, feedback: meeting.featureFeedback } : {}),
    });
    if (j?.text) upd({ feature: j.text, featureFeedback: '' });
  }

  async function addPhotos(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setBusy(true);
    setErr('');
    try {
      const room = MAX_PHOTOS - (meeting.photos?.length || 0);
      const urls = await Promise.all(files.slice(0, room).map((f) => fileToResizedDataURL(f)));
      upd({ photos: [...(meeting.photos || []), ...urls] });
    } catch {
      setErr('사진을 불러오지 못했습니다. 다른 사진으로 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  const blocks = buildCommitteeDoc(data, basic || {});

  // 한글(hwpx) 저장 — 전체 문서 또는 한 차수만
  async function saveHwpx(only = null) {
    setBusy(true);
    setErr('');
    setSaveMsg('한글 파일을 만드는 중입니다…');
    try {
      const { buildDocHwpx, downloadBlob } = await import('../lib/hwpx');
      const src = only === null ? blocks : buildOneMeetingDoc(data, only, basic || {});
      const name = only === null
        ? `${center || '어린이집'}_운영위원회_운영결과.hwpx`
        : `${center || '어린이집'}_운영위원회_${meetings[only].no}_${meetings[only].quarter}.hwpx`;
      const blob = await buildDocHwpx({ blocks: toHwpxBlocks(src), onProgress: setSaveMsg });
      downloadBlob(blob, name);
      setSaveMsg('한글 파일을 내려받았습니다. (다운로드 폴더를 확인하세요)');
    } catch (e) {
      setErr(e.message || '한글 파일을 만들지 못했습니다');
      setSaveMsg('');
    } finally {
      setBusy(false);
    }
  }

  function restart() {
    if (!window.confirm('운영위원회 서류에 작성한 내용을 모두 지우고 처음부터 다시 할까요?')) return;
    clearForm(KEY);
    setData({ ...emptyData(), members: initMembers(basic, yearsOf({ picks: DEFAULT_PICKS })) });
    go({ v: 'basic' });
  }

  const doneCount = data.meetings.filter(meetingHasContent).length;
  const schedOk = data.meetings.every((m) => m.date);

  return (
    <div className="wrap">
      <button className="back" onClick={onBack}>← 새로 만들 서류 목록으로</button>

      {/* ───────── 1. 기본사항 ───────── */}
      {view.v === 'basic' && (
        <>
          <div className="wiz-head">
            <div className="wiz-count">운영위원회 · 1단계</div>
            <h1>기본사항 작성</h1>
          </div>

          <div className="card wiz-card">
            <p className="wiz-lead">
              <b>{center || '우리 어린이집'}</b>의 운영위원회 서류를 만듭니다.<br />
              아래에서 <b>정리할 분기를 고르시면</b> 고른 순서대로 <b>{meetings.map((mi) => mi.no).join(' · ')}</b>가 만들어집니다.
            </p>
            <ul className="wiz-steps">
              <li><b>기본사항</b> — 정리할 분기 고르기, {years.join('·')}년 운영위원 명단, 회의 일정</li>
              <li><b>회칙</b> — {years.map((y) => `${y}년`).join(' · ')} 회칙 확인</li>
              <li><b>{meetings.map((mi) => mi.no).join(' → ')}</b> — 공지문 · 회의록 · 결과공지문 · 특징정리</li>
            </ul>
            <p className="hint">중간에 창을 닫아도 <b>여기까지 한 내용은 저장</b>됩니다.</p>
            {!center && <p className="error">⚠️ 기본사항에 어린이집 이름이 없습니다. 먼저 등록하시면 문서에 자동으로 들어갑니다.</p>}
          </div>

          <QuarterPicker
            picks={data.picks}
            onChange={setPicks}
            lead="우리 원이 서류로 정리해야 하는 분기를 눌러서 고르세요."
          />

          {years.map((y, n) => (
            <MemberCard key={y} year={y} members={data.members[y] || []}
              onChange={(list) => setMembers(y, list)}
              copyFrom={n > 0 ? years[n - 1] : null}
              onCopy={n > 0 ? () => setMembers(y, (data.members[years[n - 1]] || []).map((x) => ({ ...x }))) : null}
            />
          ))}

          <div className="card wiz-card">
            <h2 className="wiz-sub">운영위원회 회의 일정</h2>
            <p className="hint">고르신 <b>{meetings.length}번</b>의 회의를 <b>언제 열었는지</b> 적어주세요. 분기는 어린이집 회계연도 기준입니다.</p>
            {meetings.map((mi, i) => (
              <div className="sched-row" key={i}>
                <div className="sched-tag">
                  <b>{mi.no}</b>
                  <span>{mi.quarter}</span>
                  <em>{mi.when}</em>
                  {mi.note && <i>※ {mi.note}</i>}
                </div>
                <div className="sched-inputs">
                  <input type="date" value={data.meetings[i].date}
                    onChange={(e) => updMeeting(i, { date: e.target.value })} />
                  <input type="text" value={data.meetings[i].time} placeholder="예) 오전 10:30 ~ 12:30"
                    onChange={(e) => updMeeting(i, { time: e.target.value })} />
                  <input type="text" value={data.meetings[i].place} placeholder="장소"
                    onChange={(e) => updMeeting(i, { place: e.target.value })} />
                </div>
              </div>
            ))}
            {!schedOk && <p className="hint" style={{ color: '#b8860b' }}>※ {meetings.length}번의 날짜를 모두 넣으면 다음으로 넘어갈 수 있습니다.</p>}
            <button className="next-doc" disabled={!schedOk} onClick={() => go({ v: 'rules' })}>
              회칙 확인하기 →
            </button>
          </div>
        </>
      )}

      {/* ───────── 2. 회칙 ───────── */}
      {view.v === 'rules' && (
        <>
          <div className="wiz-head">
            <div className="wiz-count">운영위원회 · 2단계</div>
            <h1>운영위원회 회칙</h1>
          </div>
          <button className="gate-back" onClick={() => go({ v: 'basic' })}>← 기본사항 고치기</button>

          <div className="card wiz-card">
            <p className="wiz-lead">
              원장님 회칙 서식을 <b>{years.map((y) => `${y}년판`).join(' · ')}</b>으로 각각 맞춰 두었습니다.
              위원 정수와 임기 날짜는 <b>등록한 명단·연도에 맞춰 자동</b>으로 들어갑니다.
            </p>
            <p className="hint" style={{ color: '#b3620a' }}>
              ※ 원본 서식의 제14조는 <b>정기회를 상·하반기 각 1회</b>로 정하고 있었습니다.
              열린어린이집은 <b>분기별 1회(연 4회)</b>를 요구하므로, 회칙과 실제 운영이 어긋나지 않도록 <b>분기별 1회로 고쳐</b> 두었습니다.
            </p>
          </div>

          {years.map((y) => (
            <div className="card wiz-card" key={y}>
              <h2 className="wiz-sub">{y}년 회칙</h2>
              <div className="wiz-result">
                <div className="wiz-result-top">회칙 전문 <span>✏️ 직접 고쳐도 됩니다</span></div>
                <textarea rows={16}
                  value={data.rules[y]?.text || defaultRulesText(y, center || '○○어린이집')}
                  onChange={(e) => setRules(y, { text: e.target.value })} />
              </div>
              <button className="ghost sm" onClick={() => setRules(y, { text: defaultRulesText(y, center || '○○어린이집') })}>
                기본 회칙으로 되돌리기
              </button>
            </div>
          ))}

          <div className="card wiz-card">
            <button className="next-doc" onClick={() => go({ v: 'pick' })}>차수별 서류 만들기 →</button>
          </div>
        </>
      )}

      {/* ───────── 3. 차수 고르기 ───────── */}
      {view.v === 'pick' && (
        <>
          <div className="wiz-head">
            <div className="wiz-count">운영위원회 · 3단계</div>
            <h1>차수별 서류 만들기</h1>
          </div>
          <button className="gate-back" onClick={() => go({ v: 'rules' })}>← 회칙 고치기</button>
          <button className="gate-back" onClick={() => go({ v: 'basic' })}>← 정리할 분기 다시 고르기</button>

          <div className="card wiz-card">
            <p className="wiz-lead">차수를 골라 <b>공지문 → 회의록 → 결과공지문</b> 순서로 만듭니다. <b>1차부터</b> 차례로 하시면 됩니다.</p>
            <div className="q-grid">
              {meetings.map((mi, i) => {
                const m = data.meetings[i];
                const done = meetingDone(m);
                const some = meetingHasContent(m);
                return (
                  <button key={i} className={`q-card ${done ? 'done' : ''}`} onClick={() => go({ v: 'step', q: i, s: 'agenda' })}>
                    <div className="q-top">
                      <b>{mi.no}</b>
                      <span className={`q-chip ${done ? 'ok' : ''}`}>{done ? '완성' : some ? '작성 중' : '아직'}</span>
                    </div>
                    <div className="q-when">{mi.quarter}</div>
                    {m.date && <div className="q-date">{whenText(m)}</div>}
                  </button>
                );
              })}
            </div>
            <p className="hint">{doneCount}/{meetings.length} 차수를 작성했습니다.</p>
            <button className="next-doc" onClick={() => go({ v: 'save' })}>
              📄 지금까지 만든 것으로 전체 문서 보기 · 저장하기 →
            </button>
            <div className="wiz-nav">
              <button className="ghost" onClick={restart}>처음부터 다시 하기</button>
            </div>
          </div>
        </>
      )}

      {/* ───────── 차수별 단계 ───────── */}
      {view.v === 'step' && (
        <>
          <div className="wiz-head">
            <div className="wiz-bar"><span style={{ width: `${((stepIdx + 1) / STEPS.length) * 100}%` }} /></div>
            <div className="wiz-count">{stepIdx + 1} / {STEPS.length} 단계 · {info.no} ({info.quarter})</div>
            <h1>{STEP_TITLE[view.s]}</h1>
          </div>
          <button className="gate-back" onClick={() => go({ v: 'pick' })}>← 차수 목록으로</button>

          {/* 참석자·안건 */}
          {view.s === 'agenda' && (
            <div className="card wiz-card">
              <p className="wiz-lead">
                <b>{whenText(meeting) || '일시 미입력'}</b> / {meeting.place || '장소 미입력'}
                <br />참석한 위원을 고르고, 다룬 안건을 한 줄에 하나씩 적어주세요.
              </p>
              <h3 className="wiz-sub">참석한 위원 <span className="wiz-sub-c">{info.year}년 명단</span></h3>
              {members.length === 0 ? (
                <p className="hint">위원 명단이 비어 있습니다. <b>기본사항</b>으로 돌아가 등록해 주세요.</p>
              ) : (
                <div className="chk-list">
                  {members.map((x) => {
                    const on = !(meeting.absent || []).includes(x.name);
                    return (
                      <label key={x.name} className={`chk ${on ? 'on' : ''}`}>
                        <input type="checkbox" checked={on} onChange={() => {
                          const absent = meeting.absent || [];
                          upd({ absent: on ? [...absent, x.name] : absent.filter((n) => n !== x.name) });
                        }} />
                        <span>{x.name} <em>{x.role}</em></span>
                      </label>
                    );
                  })}
                </div>
              )}
              <div className="field-row">
                <div className="field">
                  <label>간사 (회의록 작성자)</label>
                  <input type="text" value={meeting.secretary} placeholder="예) 김교사"
                    onChange={(e) => upd({ secretary: e.target.value })} />
                </div>
                <div className="field">
                  <label>그 밖의 참석자 (선택)</label>
                  <input type="text" value={meeting.guests} placeholder="예) 참관 학부모 1명"
                    onChange={(e) => upd({ guests: e.target.value })} />
                </div>
              </div>
              <div className="field">
                <label>안건 <span className="edit-badge">✏️ 샘플을 넣어두었습니다 · 직접 고치거나 추가해서 작성하세요</span></label>
                <textarea rows={8} value={meeting.agenda} onChange={(e) => upd({ agenda: e.target.value })} />
                <button type="button" className="ghost sm" onClick={() => upd({ agenda: defaultAgenda(q) })}>
                  샘플 안건 다시 넣기
                </button>
              </div>
              <div className="wiz-nav">
                <button className="ghost" onClick={() => go({ v: 'pick' })}>← 차수 목록</button>
                <button className="primary" onClick={next} disabled={!agendaList(meeting).length}>개최 공지문 만들기 →</button>
              </div>
            </div>
          )}

          {/* 개최 공지문 */}
          {view.s === 'notice' && (
            <div className="card wiz-card">
              <p className="wiz-lead">
                회의 <b>전에</b> 부모님께 알리는 <b>개최 공지문</b>을 만들어 드릴게요.<br />
                일시·장소·안건은 <b>표로 자동</b>으로 들어가고, <b>인사말과 맺음말</b>만 AI가 씁니다.
              </p>
              <Sample label="가지고 계신 개최 공지문 서식이 있으면 붙여넣어 주세요 (선택 · 한 번만 넣으면 네 차수 모두 이 틀로 만듭니다)"
                value={data.samples.notice} onChange={(v) => setData((d) => ({ ...d, samples: { ...d.samples, notice: v } }))} />
              <button className="primary" onClick={makeNotice} disabled={busy}>
                {busy ? 'AI가 작성 중입니다…' : `✍️ ${meeting.noticeGreeting ? '다시 ' : ''}개최 공지문 만들기`}
              </button>
              {err && <p className="error">⚠️ {err}</p>}
              {meeting.noticeGreeting && (
                <>
                  <div className="wiz-result">
                    <div className="wiz-result-top">인사말 <span>✏️ 직접 고쳐도 됩니다</span></div>
                    <textarea rows={5} value={meeting.noticeGreeting} onChange={(e) => upd({ noticeGreeting: e.target.value })} />
                  </div>
                  <div className="wiz-result">
                    <div className="wiz-result-top">맺음말 <span>✏️ 직접 고쳐도 됩니다</span></div>
                    <textarea rows={4} value={meeting.noticeClosing} onChange={(e) => upd({ noticeClosing: e.target.value })} />
                  </div>
                  <div className="field">
                    <label>고칠 부분을 알려주시면 다시 만들어 드려요 (선택)</label>
                    <input type="text" value={meeting.noticeFeedback} onChange={(e) => upd({ noticeFeedback: e.target.value })}
                      placeholder="예) 좀 더 짧게, 부모 의견을 꼭 보내달라는 말을 넣어주세요" />
                  </div>
                  {meeting.noticeFeedback?.trim() && (
                    <button className="ghost" onClick={makeNotice} disabled={busy}>🔁 고친 내용으로 다시 만들기</button>
                  )}
                </>
              )}
              <div className="wiz-nav">
                <button className="ghost" onClick={prev}>← 이전</button>
                <button className="primary" onClick={next} disabled={!meeting.noticeGreeting}>회의록 만들기 →</button>
              </div>
            </div>
          )}

          {/* 회의록 */}
          {view.s === 'minutes' && (
            <div className="card wiz-card">
              <p className="wiz-lead">회의에서 <b>오간 이야기와 정해진 것</b>을 편하게 적어주세요. AI가 회의록 문체로 정리해 드립니다.</p>
              <Sample label="가지고 계신 회의록 서식이 있으면 붙여넣어 주세요 (선택)"
                value={data.samples.minutes} onChange={(v) => setData((d) => ({ ...d, samples: { ...d.samples, minutes: v } }))} />
              <div className="field">
                <label>논의·결정 메모 <span className="edit-badge">✏️ 샘플을 넣어두었습니다 · 우리 원 이야기로 고쳐 주세요</span></label>
                <textarea rows={12} value={meeting.memo} onChange={(e) => upd({ memo: e.target.value })} />
                <button type="button" className="ghost sm" onClick={() => upd({ memo: defaultMemo(q) })}>
                  샘플 메모 다시 넣기
                </button>
              </div>
              <button className="primary" onClick={makeMinutes} disabled={busy}>
                {busy ? 'AI가 정리 중입니다…' : `✍️ ${meeting.discussion ? '다시 ' : ''}회의록으로 정리하기`}
              </button>
              {err && <p className="error">⚠️ {err}</p>}

              {minutesStale(meeting) && (
                <div className="stale-warn">
                  <b>⚠️ 회의록을 만든 뒤에 안건이나 메모가 바뀌었어요.</b><br />
                  아래 회의록에는 아직 예전 내용이 들어 있습니다. 바뀐 내용을 넣으려면 다시 정리해 주세요.
                  <span className="stale-sub">(다시 정리하면 아래 「토의 및 의결사항」 칸에 직접 고치신 글도 새 글로 바뀝니다)</span>
                  <div className="stale-btns">
                    <button className="primary" onClick={makeMinutes} disabled={busy}>
                      {busy ? 'AI가 정리 중입니다…' : '🔁 바뀐 안건·메모로 회의록 다시 정리하기'}
                    </button>
                    <button className="ghost sm" onClick={() => upd({ minutesBasis: minutesKey(meeting) })} disabled={busy}>
                      직접 고쳤어요 · 이대로 둘게요
                    </button>
                  </div>
                </div>
              )}

              {meeting.discussion && (
                <>
                  <div className="wiz-result">
                    <div className="wiz-result-top">회의순서 <span>✏️ 직접 고쳐도 됩니다</span></div>
                    <textarea rows={7} value={meeting.order} onChange={(e) => upd({ order: e.target.value })} />
                  </div>
                  <div className="wiz-result">
                    <div className="wiz-result-top">토의 및 의결사항 <span>✏️ 직접 고쳐도 됩니다</span></div>
                    <textarea rows={14} value={meeting.discussion} onChange={(e) => upd({ discussion: e.target.value })} />
                  </div>
                  <div className="field">
                    <label>고칠 부분을 알려주시면 다시 만들어 드려요 (선택)</label>
                    <input type="text" value={meeting.minutesFeedback} onChange={(e) => upd({ minutesFeedback: e.target.value })}
                      placeholder="예) 급식 안건을 더 자세히 써주세요" />
                  </div>
                  {meeting.minutesFeedback?.trim() && (
                    <button className="ghost" onClick={makeMinutes} disabled={busy}>🔁 고친 내용으로 다시 만들기</button>
                  )}
                </>
              )}

              <div className="wiz-nav">
                <button className="ghost" onClick={prev}>← 이전</button>
                <button className="primary" onClick={next} disabled={!meeting.discussion}>결과 공지문 만들기 →</button>
              </div>
            </div>
          )}

          {/* 결과 보고서 */}
          {view.s === 'result' && (
            <div className="card wiz-card">
              <p className="wiz-lead">
                회의 <b>후에</b> 부모님께 알리는 <b>회의결과 보고서</b>를 만들어 드릴게요.
                안건마다 한 줄씩 <b>표</b>로 정리됩니다.
              </p>
              <Sample label="가지고 계신 결과 안내문 서식이 있으면 붙여넣어 주세요 (선택)"
                value={data.samples.result} onChange={(v) => setData((d) => ({ ...d, samples: { ...d.samples, result: v } }))} />
              <button className="primary" onClick={makeResult} disabled={busy}>
                {busy ? 'AI가 작성 중입니다…' : `✍️ ${(meeting.resultItems || []).length ? '다시 ' : ''}결과 보고서 만들기`}
              </button>
              {err && <p className="error">⚠️ {err}</p>}
              {!!(meeting.resultItems || []).length && (
                <>
                  <div className={minutesStale(meeting) ? 'stale-warn' : 'stale-note'}>
                    {minutesStale(meeting)
                      ? <><b>⚠️ 회의록에는 아직 예전 안건·메모가 들어 있어요.</b><br /></>
                      : null}
                    여기서 고친 글은 <b>회의결과 안내문</b>에만 들어갑니다.
                    회의록도 바꾸려면 회의록 화면에서 고쳐 주세요.
                    <div className="stale-btns">
                      <button className="ghost sm" onClick={() => goStep('minutes')}>📝 회의록 고치러 가기</button>
                    </div>
                  </div>
                  <div className="wiz-result">
                    <div className="wiz-result-top">머리말 <span>✏️ 직접 고쳐도 됩니다</span></div>
                    <textarea rows={3} value={meeting.resultIntro} onChange={(e) => upd({ resultIntro: e.target.value })} />
                  </div>
                  {meeting.resultItems.map((it, n) => (
                    <div className="wiz-result" key={n}>
                      <div className="wiz-result-top">{n + 1}번 안건 <span>✏️ 직접 고쳐도 됩니다</span></div>
                      <input className="item-title" type="text" value={it.title}
                        onChange={(e) => upd({ resultItems: meeting.resultItems.map((x, i) => (i === n ? { ...x, title: e.target.value } : x)) })} />
                      <textarea rows={6} value={it.body}
                        onChange={(e) => upd({ resultItems: meeting.resultItems.map((x, i) => (i === n ? { ...x, body: e.target.value } : x)) })} />
                    </div>
                  ))}
                  <div className="wiz-result">
                    <div className="wiz-result-top">맺음말 (★) <span>✏️ 직접 고쳐도 됩니다</span></div>
                    <textarea rows={4} value={meeting.resultClosing} onChange={(e) => upd({ resultClosing: e.target.value })} />
                  </div>
                  <div className="field">
                    <label>고칠 부분을 알려주시면 다시 만들어 드려요 (선택)</label>
                    <input type="text" value={meeting.resultFeedback} onChange={(e) => upd({ resultFeedback: e.target.value })} />
                  </div>
                  {meeting.resultFeedback?.trim() && (
                    <button className="ghost" onClick={makeResult} disabled={busy}>🔁 고친 내용으로 다시 만들기</button>
                  )}
                </>
              )}
              <div className="wiz-nav">
                <button className="ghost" onClick={prev}>← 이전</button>
                <button className="primary" onClick={next} disabled={!(meeting.resultItems || []).length}>사진 넣기 →</button>
              </div>
            </div>
          )}

          {/* 사진 */}
          {view.s === 'photos' && (
            <div className="card wiz-card">
              <p className="wiz-lead">{info.no} <b>회의 사진</b>을 넣어주세요. <b>최대 {MAX_PHOTOS}장</b>까지 넣을 수 있습니다.</p>
              <div className="img-grid">
                {(meeting.photos || []).map((src, i) => (
                  <div className="img-thumb sm" key={i}>
                    <img src={src} alt="" />
                    <button type="button" className="img-del" onClick={() => upd({ photos: meeting.photos.filter((_, x) => x !== i) })}>✕</button>
                  </div>
                ))}
                {(meeting.photos?.length || 0) < MAX_PHOTOS && (
                  <label className={`img-upload sm ${busy ? 'busy' : ''}`}>
                    {busy ? '불러오는 중…' : '＋ 사진 추가'}
                    <input type="file" accept="image/*" multiple hidden disabled={busy}
                      onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} />
                  </label>
                )}
              </div>
              <p className="hint">사진이 없으면 그냥 넘어가셔도 됩니다.</p>
              {err && <p className="error">⚠️ {err}</p>}
              <div className="wiz-nav">
                <button className="ghost" onClick={prev}>← 이전</button>
                <button className="primary" onClick={next}>{info.no} 정리본 보기 →</button>
              </div>
            </div>
          )}

          {/* 이 차수 정리본 */}
          {view.s === 'done' && (
            <>
              <div className="card wiz-card">
                <p className="wiz-lead">
                  <b>{info.no} ({info.quarter}) 문서 정리본</b>입니다.
                  아래에 {isFirstOfYear(q, meetings) && <><b>{info.year}년 구성계획 · 위원 명단 · 회칙</b>과 </>}
                  <b>개최 공지문 · 회의록 · 결과보고서</b>가 한 번에 들어 있습니다.
                  {!isFirstOfYear(q, meetings) && (
                    <><br />※ {info.year}년 구성계획·회칙은 <b>{yearDocAt(q, meetings).no}({yearDocAt(q, meetings).quarter})</b> 문서에 들어 있습니다. (연도별 1회)</>
                  )}
                </p>

                <h3 className="wiz-sub">{info.quarter} 운영의 특징</h3>
                <p className="hint">이 분기 회의가 어떤 점에서 의미 있었는지 한 문단으로 정리합니다.</p>
                <button className="primary" onClick={makeFeature} disabled={busy}>
                  {busy ? 'AI가 작성 중입니다…' : `✍️ ${meeting.feature ? '다시 ' : ''}특징 정리하기`}
                </button>
                {err && <p className="error">⚠️ {err}</p>}
                {meeting.feature && (
                  <>
                    <div className="wiz-result">
                      <div className="wiz-result-top">{info.quarter} 운영의 특징 <span>✏️ 직접 고쳐도 됩니다</span></div>
                      <textarea rows={6} value={meeting.feature} onChange={(e) => upd({ feature: e.target.value })} />
                    </div>
                    <div className="field">
                      <label>고칠 부분을 알려주시면 다시 만들어 드려요 (선택)</label>
                      <input type="text" value={meeting.featureFeedback} onChange={(e) => upd({ featureFeedback: e.target.value })} />
                    </div>
                    {meeting.featureFeedback?.trim() && (
                      <button className="ghost" onClick={makeFeature} disabled={busy}>🔁 고친 내용으로 다시 만들기</button>
                    )}
                  </>
                )}
                <h3 className="wiz-sub">이 차수만 저장하기</h3>
                <p className="hint">아래 정리본을 <b>{info.no}만 따로</b> 저장할 수 있습니다. 고른 차수를 모두 묶은 전체 문서는 차수 목록에서 저장하세요.</p>
                <div className="wiz-saves">
                  <button className="primary" onClick={() => window.print()}>🖨️ {info.no}만 PDF로 저장</button>
                  <button className="ghost" onClick={() => saveHwpx(q)} disabled={busy}>📄 {info.no}만 한글(hwpx)로 저장</button>
                </div>
                {saveMsg && <p className="hint">{saveMsg}</p>}
                <p className="hint">
                  PDF는 인쇄 대화상자가 열리면 <b>대상을 「PDF로 저장」</b>으로 고르고 저장 버튼을 누르시면 됩니다.
                </p>

                {q < meetings.length - 1 ? (
                  <button className="next-doc" onClick={() => go({ v: 'step', q: q + 1, s: 'agenda' })}>
                    ✅ 확인했습니다 · {meetings[q + 1].no} ({meetings[q + 1].quarter}) 이어서 만들기 →
                  </button>
                ) : (
                  <button className="next-doc" onClick={() => go({ v: 'save' })}>
                    ✅ {meetings.length}개 차수 모두 끝 · 전체 문서 저장하기 →
                  </button>
                )}
                <div className="wiz-nav">
                  <button className="ghost" onClick={prev}>← 이전</button>
                  <button className="ghost" onClick={() => go({ v: 'pick' })}>차수 목록으로</button>
                </div>
              </div>
              <div className="page-outer">
                <div className="print-area">
                  <PrintSheet>
                    {buildOneMeetingDoc(data, q, basic || {}).map((b, i) => <Block key={i} b={b} />)}
                  </PrintSheet>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* ───────── 저장 ───────── */}
      {view.v === 'save' && (
        <>
          <div className="wiz-head">
            <div className="wiz-count">운영위원회 · 문서 저장</div>
            <h1>문서 저장하기</h1>
          </div>
          <div className="card wiz-card">
            <p className="wiz-lead">회칙과 {meetings.length}개 차수를 <b>한 문서</b>로 묶었습니다. <b>PDF</b>나 <b>한글(hwpx)</b>로 저장하세요.</p>
            {doneCount < meetings.length && (
              <p className="hint" style={{ color: '#b8860b' }}>
                ※ 지금 {doneCount}개 차수만 작성되어 있습니다. 심사에는 <b>분기별 1회, 연 4회</b>가 필요하니 나머지도 꼭 채워주세요.
              </p>
            )}
            <div className="wiz-saves">
              <button className="primary" onClick={() => window.print()}>🖨️ PDF로 저장 (사진 포함)</button>
              <button className="ghost" onClick={() => saveHwpx()} disabled={busy}>📄 한글(hwpx)로 저장</button>
            </div>
            {saveMsg && <p className="hint">{saveMsg}</p>}
            {err && <p className="error">⚠️ {err}</p>}
            <p className="hint">
              PDF는 인쇄 대화상자에서 <b>대상을 PDF로 저장</b>으로 고르시면 됩니다.<br />
              한글 파일에는 <b>글은 고칠 수 있는 글자로</b>, 표·서식·그래프·사진은 <b>PDF와 같은 모양의 그림</b>으로 들어갑니다. 표 안의 글을 고치려면 여기서 고친 뒤 다시 저장하세요.
            </p>
            <div className="wiz-nav">
              <button className="ghost" onClick={() => go({ v: 'pick' })}>← 차수 목록으로</button>
              <button className="ghost" onClick={restart}>처음부터 다시 하기</button>
            </div>
            <button className="next-doc" onClick={onBack}>📋 목차로 이동 · 다음 문서 만들기 →</button>
            <p className="hint center">저장을 마치셨으면 여기를 눌러 다음 서류를 만드세요.</p>
          </div>
          <div className="page-outer">
            <div className="print-area">
              <PrintSheet>
                {blocks.map((b, i) => <Block key={i} b={b} />)}
              </PrintSheet>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ── 해마다 다른 운영위원 명단 ──
function MemberCard({ year, members, onChange, onCopy, copyFrom }) {
  const set = (i, patch) => onChange(members.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  const add = () => onChange([...members, { name: '', role: '학부모 대표' }]);
  const del = (i) => onChange(members.filter((_, n) => n !== i));
  const filled = members.filter((x) => x.name?.trim()).length;

  return (
    <div className="card wiz-card">
      <h2 className="wiz-sub">{year}년 운영위원 명단 <span className="wiz-sub-c">{filled}명</span></h2>
      <p className="hint">
        {year}년도 임기는 <b>{year}년 3월 1일 ~ {Number(year) + 1}년 2월 28일</b>입니다.
        원장 · 보육교사 대표 · 학부모 대표 · 지역사회 인사로 구성합니다.
      </p>
      <div className="mem-list">
        {members.map((x, i) => (
          <div className="mem-row" key={i}>
            <input type="text" value={x.name} placeholder="성명" onChange={(e) => set(i, { name: e.target.value })} />
            <select value={x.role} onChange={(e) => set(i, { role: e.target.value })}>
              {MEMBER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <button type="button" className="mem-del" onClick={() => del(i)}>✕</button>
          </div>
        ))}
      </div>
      <div className="mem-tools">
        <button type="button" className="ghost sm" onClick={add}>＋ 위원 추가</button>
        {onCopy && <button type="button" className="ghost sm" onClick={onCopy}>{copyFrom}년 명단과 똑같이</button>}
      </div>
    </div>
  );
}

// 원장님이 가진 서식 붙여넣기 (한 번 넣으면 네 차수 모두 그 틀로)
function Sample({ label, value, onChange }) {
  const [open, setOpen] = useState(!!value);
  return (
    <div className="sample-box">
      <button type="button" className="sample-toggle" onClick={() => setOpen(!open)}>
        {open ? '▾' : '▸'} {label}{value ? ' ✔' : ''}
      </button>
      {open && (
        <textarea rows={6} value={value} onChange={(e) => onChange(e.target.value)}
          placeholder="가지고 계신 서식의 글을 그대로 붙여넣어 주세요. AI가 이 틀과 말투를 따라 만듭니다." />
      )}
    </div>
  );
}

// AI가 글을 쓰고 → 보여주고 → 고칠 곳을 받아 다시 쓰는 단계 (공지문 공통)
function AiStep({ lead, sampleLabel, sample, onSample, value, onChange, feedback, onFeedback, onMake, busy, err, makeLabel, nextLabel, onPrev, onNext }) {
  return (
    <div className="card wiz-card">
      <p className="wiz-lead">{lead}</p>
      {sampleLabel && <Sample label={sampleLabel} value={sample} onChange={onSample} />}
      <button className="primary" onClick={onMake} disabled={busy}>
        {busy ? 'AI가 작성 중입니다…' : `✍️ ${value ? '다시 ' : ''}${makeLabel}`}
      </button>
      {err && <p className="error">⚠️ {err}</p>}

      {value && (
        <>
          <div className="wiz-result">
            <div className="wiz-result-top">만들어진 글 <span>✏️ 직접 고쳐도 됩니다</span></div>
            <textarea rows={14} value={value} onChange={(e) => onChange(e.target.value)} />
          </div>
          <div className="field">
            <label>고칠 부분을 알려주시면 다시 만들어 드려요 (선택)</label>
            <input type="text" value={feedback} onChange={(e) => onFeedback(e.target.value)}
              placeholder="예) 좀 더 짧게, 부모 의견을 꼭 보내달라는 말을 넣어주세요" />
          </div>
          {feedback?.trim() && (
            <button className="ghost" onClick={onMake} disabled={busy}>🔁 고친 내용으로 다시 만들기</button>
          )}
        </>
      )}

      <div className="wiz-nav">
        <button className="ghost" onClick={onPrev}>← 이전</button>
        <button className="primary" onClick={onNext} disabled={!value}>{nextLabel}</button>
      </div>
    </div>
  );
}
