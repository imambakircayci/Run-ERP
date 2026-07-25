'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { login } from '@/features/auth/services/authApi';
import { useAuthStore } from '@/features/auth/store/authStore';
import type { AxiosError } from 'axios';
import type { APIResponse } from '@/types';

const LOGIN_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Geist:wght@300;400;500;600;700&family=Geist+Mono:wght@400;500;600&display=swap');

.login-root {
  --primary:#0066cc; --primary-hover:#0052a3; --primary-soft:#e8f4ff;
  --primary-strong:#002d62; --primary-glow:#00a8e8;
  --ink:#0a1628; --ink-2:#334155; --ink-3:#64748b; --ink-4:#94a3b8;
  --border:#e2e8f0; --border-soft:#eef2f7;
  --success:#16a34a; --warning:#d97706; --error:#dc2626;
  color:var(--ink);
  font-family:"Geist",system-ui,-apple-system,sans-serif;
  font-size:14px;
  line-height:1.5;
  -webkit-font-smoothing:antialiased;
  min-height:100vh;
  background:#f5f7fb;
  overflow-x:hidden;
}
.login-root *{box-sizing:border-box}
.login-root .mono{font-family:"Geist Mono",ui-monospace,Menlo,monospace; font-variant-numeric:tabular-nums;}

.login-root .page{display:grid; grid-template-columns: 1.15fr 1fr; min-height:100vh;}
@media (max-width: 1080px){ .login-root .page{grid-template-columns:1fr} .login-root .showcase{display:none;} }

/* SHOWCASE */
.login-root .showcase{
  position:relative; overflow:hidden;
  background:
    radial-gradient(800px 500px at 78% -10%, rgba(0,168,232,0.45), transparent 50%),
    radial-gradient(900px 600px at 10% 110%, rgba(16,53,150,0.55), transparent 55%),
    linear-gradient(155deg, #001a44 0%, #002d62 40%, #0a3f8e 100%);
  padding:48px 56px 56px; display:flex; flex-direction:column; color:#fff;
}
.login-root .showcase::before{
  content:""; position:absolute; inset:0; pointer-events:none;
  background-image:
    radial-gradient(2px 2px at 20% 30%, rgba(255,255,255,.35), transparent 50%),
    radial-gradient(1.5px 1.5px at 75% 22%, rgba(255,255,255,.30), transparent 50%),
    radial-gradient(1px 1px at 45% 70%, rgba(255,255,255,.25), transparent 50%),
    radial-gradient(2px 2px at 88% 60%, rgba(255,255,255,.20), transparent 50%),
    radial-gradient(1.5px 1.5px at 12% 88%, rgba(255,255,255,.30), transparent 50%),
    radial-gradient(1px 1px at 55% 12%, rgba(255,255,255,.25), transparent 50%);
  animation: loginDrift 20s ease-in-out infinite alternate;
}
@keyframes loginDrift{ from{transform:translateY(0)} to{transform:translateY(-12px)} }
.login-root .showcase::after{
  content:""; position:absolute; inset:0; pointer-events:none;
  background-image:
    linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px);
  background-size:44px 44px;
  -webkit-mask-image:radial-gradient(circle at 60% 40%, black 0%, transparent 75%);
          mask-image:radial-gradient(circle at 60% 40%, black 0%, transparent 75%);
}

.login-root .brand{display:flex; align-items:center; gap:13px; position:relative; z-index:2;}
.login-root .brand-mark{
  width:42px; height:42px; border-radius:11px;
  background:linear-gradient(135deg,#fff,#cce0ff);
  color:#0a3f8e; font-weight:800; font-size:16px;
  display:grid; place-items:center;
  box-shadow: 0 8px 20px rgba(0,0,0,.25), inset 0 -2px 0 rgba(0,45,98,.10);
}
.login-root .brand-name{font-weight:700; letter-spacing:.32em; font-size:13.5px;}
.login-root .brand-sub{font-size:10.5px; color:rgba(255,255,255,0.55); margin-top:4px; letter-spacing:.06em; text-transform:uppercase;}

.login-root .hero{flex:1; display:flex; flex-direction:column; justify-content:center; position:relative; z-index:2; padding:32px 0 12px;}

.login-root .pill{display:inline-flex; align-items:center; gap:8px; padding:7px 14px; background:rgba(255,255,255,0.10); border:1px solid rgba(255,255,255,0.18); border-radius:999px; font-size:11.5px; font-weight:600; color:#cce0ff; letter-spacing:.04em; backdrop-filter:blur(8px); width:fit-content;}
.login-root .pill .new{background:#00a8e8; color:#001a44; padding:3px 8px; border-radius:999px; font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:.08em;}

.login-root .hero-title{margin:18px 0 12px; font-size:42px; line-height:1.1; font-weight:600; letter-spacing:-.6px; max-width:520px;}
.login-root .hero-title .accent{
  background: linear-gradient(120deg, #00a8e8 0%, #7ec5ff 50%, #00a8e8 100%);
  background-size: 200% 200%;
  -webkit-background-clip: text; background-clip:text; color:transparent;
  animation: loginShimmer 4s ease-in-out infinite;
}
@keyframes loginShimmer{ 0%,100%{background-position:0% 50%} 50%{background-position:100% 50%} }
.login-root .hero-desc{margin:0; font-size:15px; color:rgba(255,255,255,0.78); line-height:1.65; max-width:480px;}

/* Preview */
.login-root .preview{
  position:relative; margin-top:36px; max-width:560px;
  transform: perspective(1400px) rotateY(-8deg) rotateX(4deg);
  transform-style:preserve-3d;
}
.login-root .preview-frame{
  background:#fff; border-radius:14px; overflow:hidden;
  box-shadow:
    0 1px 0 rgba(255,255,255,0.12) inset,
    0 30px 80px rgba(0,0,0,0.45),
    0 8px 16px rgba(0,0,0,0.25);
  border:1px solid rgba(255,255,255,0.18);
}
.login-root .preview-toolbar{display:flex; align-items:center; gap:7px; padding:9px 12px; background:#f1f5f9; border-bottom:1px solid #e2e8f0;}
.login-root .preview-toolbar .dot{width:10px; height:10px; border-radius:50%;}
.login-root .preview-toolbar .dot.r{background:#fc544b;}
.login-root .preview-toolbar .dot.y{background:#fdb83a;}
.login-root .preview-toolbar .dot.g{background:#27c93f;}
.login-root .preview-toolbar .url{margin-left:14px; padding:4px 10px; background:#fff; border:1px solid #e2e8f0; border-radius:6px; font-size:11px; color:#64748b; font-family:"Geist Mono", monospace;}
.login-root .preview-body{padding:18px; background:#fff;}
.login-root .preview-row{display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin-bottom:12px;}
.login-root .kpi{padding:10px 12px; border-radius:10px; border:1px solid #eef2f7; position:relative; overflow:hidden;}
.login-root .kpi::before{content:""; position:absolute; left:0; top:0; bottom:0; width:3px;}
.login-root .kpi.b::before{background:linear-gradient(180deg,#00a8e8,#0066cc);}
.login-root .kpi.g::before{background:linear-gradient(180deg,#34d399,#16a34a);}
.login-root .kpi.o::before{background:linear-gradient(180deg,#fbbf24,#d97706);}
.login-root .kpi.r::before{background:linear-gradient(180deg,#fca5a5,#dc2626);}
.login-root .kpi-lbl{font-size:9.5px; color:#64748b; text-transform:uppercase; letter-spacing:.06em; font-weight:600;}
.login-root .kpi-val{font-family:"Geist Mono", monospace; font-size:16px; font-weight:600; color:#0a1628; margin-top:2px;}
.login-root .kpi-sub{font-size:9.5px; color:#16a34a; margin-top:2px; font-weight:500;}
.login-root .preview-chart{height:96px; background:linear-gradient(180deg,#f8fbff,#eef4fb); border:1px solid #eef2f7; border-radius:10px; padding:10px; position:relative;}
.login-root .preview-chart svg{width:100%; height:100%;}

.login-root .float-card{
  position:absolute; background:#fff; padding:10px 12px; border-radius:11px;
  box-shadow: 0 14px 30px rgba(0,0,0,.18), 0 4px 8px rgba(0,0,0,.10);
  display:flex; align-items:center; gap:10px;
  border:1px solid #eef2f7;
  transform: perspective(1400px) rotateY(8deg) rotateX(-4deg);
  animation: loginFloat 4s ease-in-out infinite;
}
@keyframes loginFloat{ 0%,100%{transform: perspective(1400px) rotateY(8deg) rotateX(-4deg) translateY(0)} 50%{transform: perspective(1400px) rotateY(8deg) rotateX(-4deg) translateY(-8px)} }
.login-root .float-card.a{ top:-18px; right:-28px; animation-delay:0s; }
.login-root .float-card.b{ bottom:-22px; left:-22px; animation-delay:1.2s; }
.login-root .fc-icon{width:30px; height:30px; border-radius:8px; display:grid; place-items:center; flex-shrink:0;}
.login-root .fc-icon.ok{background:#dcfce7; color:#15803d;}
.login-root .fc-icon.info{background:#dbeafe; color:#1d4ed8;}
.login-root .fc-title{font-size:11.5px; font-weight:600; color:#0a1628;}
.login-root .fc-sub{font-size:10.5px; color:#64748b; margin-top:1px;}

.login-root .show-foot{display:flex; justify-content:space-between; align-items:center; padding-top:24px; margin-top:auto; font-size:11px; color:rgba(255,255,255,0.55); position:relative; z-index:2;}
.login-root .show-stats{display:flex; gap:30px;}
.login-root .stat-num{font-size:20px; font-weight:600; color:#fff; font-family:"Geist Mono", monospace;}
.login-root .stat-lbl{font-size:10.5px; color:rgba(255,255,255,0.55); margin-top:2px; letter-spacing:.04em; text-transform:uppercase;}

/* FORM SIDE */
.login-root .form-side{
  display:flex; flex-direction:column;
  background:
    radial-gradient(circle at 100% 0%, rgba(0,168,232,0.08), transparent 40%),
    #fff;
}
.login-root .top-strip{height:60px; display:flex; align-items:center; justify-content:flex-end; padding:0 36px; gap:8px;}
.login-root .top-link{font-size:13px; color:var(--ink-2); text-decoration:none; padding:8px 12px; border-radius:8px; background:none; border:none; font-family:inherit; cursor:pointer;}
.login-root .top-link:hover{background:var(--primary-soft); color:var(--primary);}
.login-root .top-link.muted{color:var(--ink-3);}
.login-root .top-cta{font-size:13px; color:#fff; background:var(--ink); padding:8px 14px; border-radius:8px; text-decoration:none; font-weight:500; transition:background .15s;}
.login-root .top-cta:hover{background:#1a2540;}

.login-root .form-main{flex:1; display:flex; align-items:center; justify-content:center; padding:8px 40px 40px;}
.login-root .form-wrap{width:100%; max-width:400px; animation: loginFadeUp .4s ease;}

.login-root .greet{display:inline-flex; align-items:center; gap:8px; padding:5px 11px; background:#dcfce7; color:#15803d; border-radius:999px; font-size:11.5px; font-weight:600;}
.login-root .greet .pip{width:6px; height:6px; border-radius:999px; background:#16a34a; box-shadow:0 0 0 3px rgba(34,197,94,.20);}

.login-root .form-title{margin:14px 0 6px; font-size:30px; font-weight:600; letter-spacing:-.4px; color:var(--ink);}
.login-root .form-title .wave{display:inline-block; transform-origin: 70% 70%; animation: loginWave 2.5s ease-in-out infinite;}
@keyframes loginWave{ 0%,60%,100%{transform:rotate(0)} 15%{transform:rotate(20deg)} 30%{transform:rotate(-10deg)} 45%{transform:rotate(15deg)} }
.login-root .form-sub{margin:0 0 26px; font-size:13.5px; color:var(--ink-3); line-height:1.6;}

.login-root .sso-row{display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:18px;}
.login-root .sso-btn{
  height:46px; border:1.5px solid var(--border); background:#fff; border-radius:11px; cursor:pointer;
  display:inline-flex; align-items:center; justify-content:center; gap:9px;
  font-family:inherit; font-size:13.5px; color:var(--ink-2); font-weight:500;
  transition:all .15s;
}
.login-root .sso-btn:hover{border-color:#cbd5e1; transform:translateY(-1px); box-shadow:0 6px 14px rgba(8,20,45,.05);}
.login-root .sso-btn:disabled{opacity:.6; cursor:not-allowed;}
.login-root .sso-btn:disabled:hover{transform:none; box-shadow:none; border-color:var(--border);}

.login-root .divider{display:flex; align-items:center; gap:12px; margin:18px 0; font-size:11px; color:var(--ink-4); text-transform:uppercase; letter-spacing:.12em; font-weight:600;}
.login-root .divider::before, .login-root .divider::after{content:""; height:1px; flex:1; background:var(--border-soft);}

.login-root .info-banner{
  margin-bottom:18px; padding:11px 14px; border-radius:11px;
  font-size:12.5px; line-height:1.55;
  border:1px solid; display:flex; gap:9px; align-items:flex-start;
}
.login-root .info-banner.success{background:#f0fdf4; border-color:rgba(22,163,74,.25); color:#14532d;}
.login-root .info-banner.error{background:#fef2f2; border-color:rgba(220,38,38,.25); color:#7f1d1d;}
.login-root .info-banner .icon{flex-shrink:0; margin-top:1px;}

.login-root .field{margin-bottom:13px;}
.login-root .field-label{display:block; font-size:12.5px; color:var(--ink-2); font-weight:600; margin-bottom:6px;}
.login-root .field-wrap{position:relative;}
.login-root .field-input{
  width:100%; height:48px; padding:0 14px 0 44px;
  background:#f8fafc; border:1.5px solid var(--border); border-radius:11px;
  font-family:inherit; font-size:14.5px; color:var(--ink); outline:none;
  transition:all .15s;
}
.login-root .field-input:focus{border-color:var(--primary); background:#fff; box-shadow:0 0 0 4px rgba(0,102,204,.12);}
.login-root .field-input::placeholder{color:var(--ink-4);}
.login-root .field-input.pw{padding-right:48px;}
.login-root .field-icon{position:absolute; left:14px; top:50%; transform:translateY(-50%); color:var(--ink-3); pointer-events:none; display:grid; place-items:center; transition:color .15s;}
.login-root .field-wrap:focus-within .field-icon{color:var(--primary);}
.login-root .field-toggle{position:absolute; right:6px; top:50%; transform:translateY(-50%); height:36px; width:36px; border-radius:8px; border:none; background:transparent; color:var(--ink-3); cursor:pointer; display:grid; place-items:center;}
.login-root .field-toggle:hover{background:var(--primary-soft); color:var(--primary);}

.login-root .form-row{display:flex; justify-content:space-between; align-items:center; margin:10px 0 22px;}
.login-root .remember{display:inline-flex; align-items:center; gap:9px; font-size:13px; color:var(--ink-2); cursor:pointer; user-select:none; background:none; border:none; padding:0; font-family:inherit;}
.login-root .checkbox{width:18px; height:18px; border:1.5px solid var(--border); border-radius:5px; background:#fff; display:inline-grid; place-items:center; flex-shrink:0; transition:all .15s;}
.login-root .checkbox.checked{background:var(--primary); border-color:var(--primary);}
.login-root .checkbox.checked::after{content:""; width:9px; height:5px; border-left:2px solid #fff; border-bottom:2px solid #fff; transform:rotate(-45deg) translate(1px,-1px);}
.login-root .link{font-size:13px; color:var(--primary); font-weight:600; text-decoration:none; background:none; border:none; padding:0; font-family:inherit; cursor:pointer;}
.login-root .link:hover{color:var(--primary-hover); text-decoration:underline; text-underline-offset:3px;}

.login-root .btn-primary{
  width:100%; height:50px; border:none; border-radius:12px;
  background:linear-gradient(135deg, #0066cc 0%, #0a3f8e 50%, #002d62 100%);
  background-size:200% 200%; background-position: 0% 50%;
  color:#fff; font-family:inherit; font-size:14.5px; font-weight:600; cursor:pointer;
  display:inline-flex; align-items:center; justify-content:center; gap:9px;
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.18),
    0 14px 30px rgba(0,102,204,.32);
  transition: all .25s;
  position:relative; overflow:hidden;
}
.login-root .btn-primary::before{
  content:""; position:absolute; inset:0;
  background:linear-gradient(120deg, transparent 30%, rgba(255,255,255,0.18) 50%, transparent 70%);
  transform:translateX(-100%); transition:transform .6s;
}
.login-root .btn-primary:hover:not(:disabled){transform:translateY(-1px); background-position:100% 50%; box-shadow: inset 0 1px 0 rgba(255,255,255,.18), 0 18px 38px rgba(0,102,204,.42);}
.login-root .btn-primary:hover:not(:disabled)::before{transform:translateX(100%);}
.login-root .btn-primary:active:not(:disabled){transform:translateY(0);}
.login-root .btn-primary:disabled{cursor:wait; opacity:.85;}
.login-root .btn-primary > *{position:relative; z-index:1;}
.login-root .spinner{display:inline-block; width:16px; height:16px; border:2px solid rgba(255,255,255,0.35); border-top-color:#fff; border-radius:50%; animation: loginSpin 0.6s linear infinite;}

.login-root .reg-block{
  margin-top:22px; padding:14px 16px;
  background:linear-gradient(135deg, rgba(0,168,232,0.06), rgba(0,102,204,0.06));
  border:1px solid rgba(0,102,204,0.14);
  border-radius:12px;
  display:flex; gap:12px; align-items:center;
}
.login-root .reg-icon{width:34px; height:34px; border-radius:9px; background:linear-gradient(135deg,#00a8e8,#0066cc); color:#fff; display:grid; place-items:center; flex-shrink:0; box-shadow:0 6px 14px rgba(0,102,204,.30);}
.login-root .reg-text{flex:1; line-height:1.45;}
.login-root .reg-title{font-size:13px; font-weight:600; color:var(--ink);}
.login-root .reg-sub{font-size:11.5px; color:var(--ink-3); margin-top:2px;}
.login-root .reg-arrow{color:var(--primary); white-space:nowrap;}

.login-root .form-foot{margin-top:24px; padding-top:18px; border-top:1px solid var(--border-soft); display:flex; justify-content:space-between; align-items:center; font-size:11.5px; color:var(--ink-4);}
.login-root .trust-mini{display:inline-flex; align-items:center; gap:5px;}
.login-root .trust-mini svg{color:var(--success);}

@media (max-width: 520px){
  .login-root .top-strip{padding:0 18px; gap:4px;}
  .login-root .form-main{padding:12px 18px 32px;}
  .login-root .top-link:not(.top-cta){display:none;}
}

@keyframes loginFadeUp{from{opacity:0; transform:translateY(10px)} to{opacity:1; transform:translateY(0)}}
@keyframes loginSpin{to{transform:rotate(360deg)}}
`;

const TR_MONTHS = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

function formatTrDate(d: Date): string {
  return `${d.getDate()} ${TR_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const justRegistered = searchParams.get('registered') === '1';
  const setAuth = useAuthStore((s) => s.setAuth);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retryAfter, setRetryAfter] = useState<number | null>(null);

  // Geri sayım efekti
  useEffect(() => {
    if (retryAfter === null || retryAfter <= 0) return;
    const timer = setInterval(() => {
      setRetryAfter((prev) => {
        if (prev === null || prev <= 1) {
          clearInterval(timer);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAfter]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (!email.trim() || !password) {
      setError('Lütfen e-posta ve şifrenizi girin.');
      return;
    }

    setLoading(true);
    try {
      const tokens = await login({
        email: email.trim(),
        password,
      });
      const forcePw = Boolean(tokens.must_change_password);
      const emailVerified = Boolean(tokens.email_verified);
      setAuth(tokens.access_token, tokens.refresh_token, forcePw, emailVerified);
      /** Yetki kataloğu yalnızca dashboard layout'ta getMe() sonrası yüklenir; giriş anında loadCatalog 403 ile yarışmasın. */
      router.push(forcePw ? '/dashboard/change-password' : emailVerified ? '/dashboard' : '/dashboard/security');
    } catch (err) {
      const axErr = err as AxiosError<APIResponse<{ retry_after?: number | null }>>;
      const status = axErr.response?.status;
      const responseData = axErr.response?.data;
      const message = responseData?.message ?? 'Giriş başarısız. Bilgilerinizi kontrol edin.';
      const retrySeconds = (responseData?.data as { retry_after?: number | null } | undefined)?.retry_after;

      if ((status === 423 || status === 429) && retrySeconds) {
        setRetryAfter(retrySeconds);
      }
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  const today = formatTrDate(new Date());

  return (
    <div className="login-root">
      <style dangerouslySetInnerHTML={{ __html: LOGIN_CSS }} />

      <div className="page">
        {/* ============== LEFT — SHOWCASE ============== */}
        <aside className="showcase">
          <div className="brand">
            <div className="brand-mark">R</div>
            <div>
              <div className="brand-name">RUN ERP</div>
              <div className="brand-sub">KOBİ operasyon merkezi</div>
            </div>
          </div>

          <div className="hero">
            <span className="pill"><span className="new">Yeni</span> Çek modülü v2.4 yayında</span>
            <h1 className="hero-title">Tüm operasyonunuz <span className="accent">tek panelde</span>, anlık görünür.</h1>
            <p className="hero-desc">Cari, finans, satış, satınalma, üretim ve stok — KOBİ&apos;nizin ihtiyaç duyduğu her şey RUN ERP&apos;de buluşur.</p>

            <div className="preview">
              <div className="preview-frame">
                <div className="preview-toolbar">
                  <span className="dot r"></span><span className="dot y"></span><span className="dot g"></span>
                  <span className="url">app.runerp.com / cari-yönetimi</span>
                </div>
                <div className="preview-body">
                  <div className="preview-row">
                    <div className="kpi b">
                      <div className="kpi-lbl">Alacak</div>
                      <div className="kpi-val">₺684K</div>
                      <div className="kpi-sub" style={{ color: '#0a3f8e' }}>12 müşteri</div>
                    </div>
                    <div className="kpi g">
                      <div className="kpi-lbl">Tahsilat</div>
                      <div className="kpi-val">₺312K</div>
                      <div className="kpi-sub">↑ 18% bu ay</div>
                    </div>
                    <div className="kpi o">
                      <div className="kpi-lbl">Vadesi Gelen</div>
                      <div className="kpi-val">₺128K</div>
                      <div className="kpi-sub" style={{ color: '#d97706' }}>5 çek · 7 gün</div>
                    </div>
                    <div className="kpi r">
                      <div className="kpi-lbl">Karşılıksız</div>
                      <div className="kpi-val">₺55K</div>
                      <div className="kpi-sub" style={{ color: '#dc2626' }}>2 takipte</div>
                    </div>
                  </div>
                  <div className="preview-chart">
                    <svg viewBox="0 0 320 80" preserveAspectRatio="none">
                      <defs>
                        <linearGradient id="loginChartGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#0066cc" stopOpacity="0.35" />
                          <stop offset="100%" stopColor="#0066cc" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <path d="M0,55 L30,42 L60,48 L90,30 L120,38 L150,22 L180,28 L210,15 L240,25 L270,12 L300,18 L320,8 L320,80 L0,80 Z" fill="url(#loginChartGrad)" />
                      <polyline points="0,55 30,42 60,48 90,30 120,38 150,22 180,28 210,15 240,25 270,12 300,18 320,8" fill="none" stroke="#0066cc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      <circle cx="270" cy="12" r="3.5" fill="#fff" stroke="#0066cc" strokeWidth="2" />
                    </svg>
                  </div>
                </div>
              </div>

              <div className="float-card a">
                <div className="fc-icon ok">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
                </div>
                <div>
                  <div className="fc-title">Tahsilat tamamlandı</div>
                  <div className="fc-sub">Yıldız Tekstil · ₺48.500</div>
                </div>
              </div>

              <div className="float-card b">
                <div className="fc-icon info">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>
                </div>
                <div>
                  <div className="fc-title">Yeni çek girişi</div>
                  <div className="fc-sub">Demir Metal · Vade 18 May</div>
                </div>
              </div>
            </div>
          </div>

          <div className="show-foot">
            <div className="show-stats">
              <div>
                <div className="stat-num">2.400+</div>
                <div className="stat-lbl">Aktif KOBİ</div>
              </div>
              <div>
                <div className="stat-num">%99.96</div>
                <div className="stat-lbl">Uptime</div>
              </div>
              <div>
                <div className="stat-num">4.9 / 5</div>
                <div className="stat-lbl">Memnuniyet</div>
              </div>
            </div>
            <div>© {new Date().getFullYear()} RUN ERP A.Ş.</div>
          </div>
        </aside>

        {/* ============== RIGHT — FORM ============== */}
        <section className="form-side">
          <div className="top-strip">
            <Link href="/" className="top-link muted">Ana sayfa</Link>
            <span className="top-link muted">TR · TRY</span>
            <Link href="/register" className="top-cta">14 gün deneyin</Link>
          </div>

          <div className="form-main">
            <div className="form-wrap">
              <span className="greet"><span className="pip"></span>Sistem aktif · {today}</span>
              <h1 className="form-title">Hoş geldiniz <span className="wave" aria-hidden="true">👋</span></h1>
              <p className="form-sub">Hesabınıza giriş yapın. E-posta ve şifrenizle devam edebilirsiniz.</p>

              <div className="sso-row">
                <button type="button" className="sso-btn" disabled title="Yakında">
                  <svg width="16" height="16" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
                  Google
                </button>
                <button type="button" className="sso-btn" disabled title="Yakında">
                  <svg width="14" height="14" viewBox="0 0 24 24"><path fill="#00A4EF" d="M11.4 11.4H1V1h10.4z"/><path fill="#FFB900" d="M23 11.4H12.6V1H23z"/><path fill="#F25022" d="M11.4 23H1V12.6h10.4z"/><path fill="#7FBA00" d="M23 23H12.6V12.6H23z"/></svg>
                  Microsoft
                </button>
              </div>

              <div className="divider">veya e-posta ile</div>

              {justRegistered && (
                <div className="info-banner success" role="status">
                  <span className="icon">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
                  </span>
                  <span><strong>Kayıt tamamlandı.</strong> Belirlediğiniz şifre ile giriş yapabilirsiniz.</span>
                </div>
              )}

              {error && (
                <div className="info-banner error" role="alert">
                  <span className="icon">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                  </span>
                  <div>
                    <div>{error}</div>
                    {retryAfter !== null && retryAfter > 0 && (
                      <div style={{ marginTop: '6px', fontWeight: 600 }}>
                        ⏱ {retryAfter} saniye sonra tekrar deneyebilirsiniz
                      </div>
                    )}
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit}>
                <div className="field">
                  <label className="field-label" htmlFor="email">E-posta</label>
                  <div className="field-wrap">
                    <input
                      className="field-input"
                      type="email"
                      id="email"
                      name="email"
                      placeholder="ad.soyad@firma.com"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      style={{ paddingLeft: 44 }}
                    />
                    <span className="field-icon">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 5L2 7"/></svg>
                    </span>
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="password">Şifre</label>
                  <div className="field-wrap">
                    <input
                      className="field-input pw"
                      type={showPassword ? 'text' : 'password'}
                      id="password"
                      name="password"
                      placeholder="••••••••"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <span className="field-icon">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                    </span>
                    <button
                      type="button"
                      className="field-toggle"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                    >
                      {showPassword ? (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-10-7-10-7a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19"/><line x1="2" y1="2" x2="22" y2="22"/></svg>
                      ) : (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
                      )}
                    </button>
                  </div>
                </div>

                <div className="form-row">
                  <button
                    type="button"
                    className="remember"
                    onClick={() => setRemember((v) => !v)}
                    aria-pressed={remember}
                  >
                    <span className={`checkbox${remember ? ' checked' : ''}`}></span>
                    <span>Beni hatırla (30 gün)</span>
                  </button>
                  <Link href="/forgot-password" className="link">Şifremi unuttum</Link>
                </div>

                <button type="submit" className="btn-primary" disabled={loading || (retryAfter !== null && retryAfter > 0)}>
                  {loading ? (
                    <>
                      <span className="spinner"></span>
                      <span>Giriş yapılıyor…</span>
                    </>
                  ) : (
                    <>
                      <span>Oturum Aç</span>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
                    </>
                  )}
                </button>
              </form>

              <div className="reg-block">
                <div className="reg-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v20"/><path d="m17 5-5-3-5 3"/><path d="m17 19-5 3-5-3"/></svg>
                </div>
                <div className="reg-text">
                  <div className="reg-title">KOBİ&apos;niz için yeni misiniz?</div>
                  <div className="reg-sub">14 gün ücretsiz · Kredi kartı gerekmez</div>
                </div>
                <Link href="/register" className="link reg-arrow">Başla →</Link>
              </div>

              <div className="form-foot">
                <span className="trust-mini">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                  KVKK · SSL · ISO 27001
                </span>
                <span>v2.4.1</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
