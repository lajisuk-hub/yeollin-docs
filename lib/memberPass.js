'use client';

// 영아전문가 회원 입장권 (2026-12-25)
// 회원 사이트에서 「열린」을 누르면 주소 끝에 #m=입장권 이 붙어 온다. 이름·번호는 암호로 잠겨 있고 2분만 쓸 수 있다.
// 회원 사이트에 되물어 이름·번호로 바꾼 뒤, 연결 화면을 건너뛴다. 안 되면 원래대로 연결 화면이 나온다.
const MEMBER = process.env.NEXT_PUBLIC_MEMBER_ORIGIN || 'https://infant-expert-course.vercel.app';

/** 주소에서 입장권을 꺼내고, 주소에서는 바로 지운다 */
export function takePass() {
  const m = window.location.hash.match(/^#m=([\w-]{40,2000})$/);
  if (!m) return '';
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return m[1];
}

export async function readPass(code) {
  const stop = new AbortController();
  const t = setTimeout(() => stop.abort(), 8000);
  try {
    const res = await fetch(`${MEMBER}/api/pass`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'open', code }), cache: 'no-store', signal: stop.signal,
    });
    return res.ok ? await res.json() : null;
  } catch { return null; } finally { clearTimeout(t); }
}
