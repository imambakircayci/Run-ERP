'use client';

import { useState } from 'react';
import Link from 'next/link';

const LANDING_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Geist:wght@300;400;500;600;700;800&family=Geist+Mono:wght@400;500;600&display=swap');

.landing-root {
  --primary:#0066cc; --primary-hover:#0052a3; --primary-soft:#e8f4ff;
  --primary-strong:#002d62; --primary-glow:#00a8e8;
  --ink:#0a1628; --ink-2:#334155; --ink-3:#64748b; --ink-4:#94a3b8;
  --border:#e2e8f0; --border-soft:#eef2f7;
  --success:#16a34a; --warning:#d97706; --error:#dc2626;
  color:var(--ink);
  font-family:"Geist",system-ui,-apple-system,sans-serif;
  font-size:15px;
  line-height:1.55;
  -webkit-font-smoothing:antialiased;
  background:#fff;
  overflow-x:hidden;
}
.landing-root *{box-sizing:border-box}
.landing-root a{text-decoration:none; color:inherit;}
.landing-root .mono{font-family:"Geist Mono", ui-monospace, Menlo, monospace; font-variant-numeric:tabular-nums;}

.landing-root .wrap{max-width:1240px; margin:0 auto; padding:0 28px;}

/* ===== NAVBAR ===== */
.landing-root .nav{position:sticky; top:0; z-index:50; background:rgba(255,255,255,0.82); backdrop-filter:blur(14px); border-bottom:1px solid var(--border-soft);}
.landing-root .nav-inner{height:68px; display:flex; align-items:center; gap:32px;}
.landing-root .brand{display:flex; align-items:center; gap:11px;}
.landing-root .brand-mark{width:38px; height:38px; border-radius:10px; background:linear-gradient(135deg,#002d62,#0066cc 60%,#00a8e8); color:#fff; font-weight:700; font-size:15px; display:grid; place-items:center; box-shadow:0 8px 22px rgba(0,102,204,.28);}
.landing-root .brand-name{font-weight:700; letter-spacing:.24em; font-size:14px;}
.landing-root .brand-sub{font-size:10.5px; color:var(--ink-3); margin-top:2px; letter-spacing:.04em;}
.landing-root .nav-links{display:flex; gap:6px; margin-left:18px;}
.landing-root .nav-links a{font-size:13.5px; color:var(--ink-2); padding:8px 12px; border-radius:8px; font-weight:500;}
.landing-root .nav-links a:hover{background:var(--primary-soft); color:var(--primary);}
.landing-root .nav-r{margin-left:auto; display:flex; align-items:center; gap:8px;}
.landing-root .btn{height:38px; padding:0 16px; border-radius:10px; font-family:inherit; font-size:13.5px; font-weight:500; cursor:pointer; border:1px solid transparent; display:inline-flex; align-items:center; gap:7px; transition:all .15s; text-decoration:none;}
.landing-root .btn-ghost{background:transparent; color:var(--ink-2);}
.landing-root .btn-ghost:hover{background:var(--primary-soft); color:var(--primary);}
.landing-root .btn-secondary{background:#fff; border-color:var(--border); color:var(--ink-2);}
.landing-root .btn-secondary:hover{border-color:rgba(0,102,204,.30); color:var(--primary);}
.landing-root .btn-primary{background:linear-gradient(135deg,#0066cc,#0a3f8e); color:#fff; font-weight:600; box-shadow: inset 0 1px 0 rgba(255,255,255,.18), 0 10px 22px rgba(0,102,204,.30);}
.landing-root .btn-primary:hover{transform:translateY(-1px); box-shadow: inset 0 1px 0 rgba(255,255,255,.18), 0 14px 30px rgba(0,102,204,.40);}

/* ===== HERO ===== */
.landing-root .hero{
  position:relative; overflow:hidden;
  background:
    radial-gradient(900px 600px at 88% -10%, rgba(0,168,232,0.42), transparent 50%),
    radial-gradient(1000px 700px at 5% 110%, rgba(16,53,150,0.55), transparent 55%),
    linear-gradient(160deg,#001a44 0%,#002d62 40%,#0a3f8e 100%);
  color:#fff; padding:80px 0 100px;
}
.landing-root .hero::before{
  content:""; position:absolute; inset:0; pointer-events:none;
  background-image:
    radial-gradient(2px 2px at 12% 20%, rgba(255,255,255,.35), transparent 50%),
    radial-gradient(1.5px 1.5px at 78% 18%, rgba(255,255,255,.30), transparent 50%),
    radial-gradient(1px 1px at 45% 70%, rgba(255,255,255,.25), transparent 50%),
    radial-gradient(2px 2px at 88% 60%, rgba(255,255,255,.22), transparent 50%),
    radial-gradient(1.5px 1.5px at 8% 88%, rgba(255,255,255,.30), transparent 50%),
    radial-gradient(1px 1px at 60% 14%, rgba(255,255,255,.20), transparent 50%);
  animation: landingDrift 20s ease-in-out infinite alternate;
}
@keyframes landingDrift{ from{transform:translateY(0)} to{transform:translateY(-14px)} }
.landing-root .hero::after{
  content:""; position:absolute; inset:0; pointer-events:none;
  background-image:
    linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px);
  background-size:48px 48px;
  -webkit-mask-image:radial-gradient(circle at 65% 45%, black 0%, transparent 75%);
          mask-image:radial-gradient(circle at 65% 45%, black 0%, transparent 75%);
}
.landing-root .hero-inner{position:relative; z-index:1; display:grid; grid-template-columns:1.05fr 1fr; gap:48px; align-items:center;}
@media (max-width: 980px){ .landing-root .hero-inner{grid-template-columns:1fr; gap:24px;} .landing-root .preview-wrap{display:none;} }

.landing-root .hero-pill{display:inline-flex; align-items:center; gap:8px; padding:6px 14px; background:rgba(255,255,255,0.10); border:1px solid rgba(255,255,255,0.18); border-radius:999px; font-size:12px; font-weight:600; color:#cce0ff; letter-spacing:.04em; backdrop-filter:blur(8px);}
.landing-root .hero-pill .tag-new{background:#00a8e8; color:#001a44; padding:3px 8px; border-radius:999px; font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:.08em;}

.landing-root .hero-title{margin:18px 0 14px; font-size:56px; line-height:1.05; font-weight:600; letter-spacing:-.8px; max-width:600px;}
.landing-root .hero-title .accent{
  background:linear-gradient(120deg,#00a8e8 0%,#7ec5ff 50%,#00a8e8 100%);
  background-size:200% 200%;
  -webkit-background-clip:text; background-clip:text; color:transparent;
  animation: landingShimmer 4s ease-in-out infinite;
}
@keyframes landingShimmer{0%,100%{background-position:0% 50%}50%{background-position:100% 50%}}
.landing-root .hero-sub{margin:0 0 28px; font-size:17px; color:rgba(255,255,255,0.78); line-height:1.65; max-width:520px;}

.landing-root .hero-cta{display:flex; gap:10px; flex-wrap:wrap;}
.landing-root .btn-hero-primary{
  height:52px; padding:0 22px; border-radius:13px; font-weight:600; font-size:15px; cursor:pointer;
  background:#fff; color:var(--primary-strong); border:none; font-family:inherit;
  display:inline-flex; align-items:center; gap:9px;
  box-shadow: 0 14px 32px rgba(0,0,0,0.22);
  transition: transform .18s, box-shadow .18s;
  text-decoration:none;
}
.landing-root .btn-hero-primary:hover{transform:translateY(-2px); box-shadow:0 20px 42px rgba(0,0,0,.30);}
.landing-root .btn-hero-secondary{
  height:52px; padding:0 22px; border-radius:13px; font-weight:500; font-size:15px; cursor:pointer;
  background:rgba(255,255,255,0.10); color:#fff; border:1px solid rgba(255,255,255,0.20); font-family:inherit;
  display:inline-flex; align-items:center; gap:9px;
  backdrop-filter:blur(8px);
  transition:all .18s;
  text-decoration:none;
}
.landing-root .btn-hero-secondary:hover{background:rgba(255,255,255,0.16);}

.landing-root .hero-trust{display:flex; align-items:center; gap:24px; margin-top:30px; padding-top:24px; border-top:1px solid rgba(255,255,255,0.10); flex-wrap:wrap;}
.landing-root .trust-num{font-size:24px; font-weight:600; color:#fff; line-height:1; font-family:"Geist Mono", monospace;}
.landing-root .trust-lbl{font-size:11px; color:rgba(255,255,255,0.60); margin-top:3px; text-transform:uppercase; letter-spacing:.06em;}

/* ===== Dashboard preview ===== */
.landing-root .preview-wrap{
  position:relative;
  transform: perspective(1600px) rotateY(-10deg) rotateX(5deg);
  transform-style:preserve-3d;
}
.landing-root .preview-frame{
  background:#fff; border-radius:16px; overflow:hidden;
  box-shadow:
    0 1px 0 rgba(255,255,255,0.12) inset,
    0 40px 100px rgba(0,0,0,0.50),
    0 12px 24px rgba(0,0,0,0.30);
  border:1px solid rgba(255,255,255,0.18);
}
.landing-root .preview-toolbar{display:flex; align-items:center; gap:7px; padding:10px 14px; background:#f1f5f9; border-bottom:1px solid #e2e8f0;}
.landing-root .preview-toolbar .dot{width:11px; height:11px; border-radius:50%;}
.landing-root .preview-toolbar .dot.r{background:#fc544b;}
.landing-root .preview-toolbar .dot.y{background:#fdb83a;}
.landing-root .preview-toolbar .dot.g{background:#27c93f;}
.landing-root .preview-toolbar .url{margin-left:14px; padding:4px 12px; background:#fff; border:1px solid #e2e8f0; border-radius:6px; font-size:11px; color:#64748b; font-family:"Geist Mono", monospace;}
.landing-root .preview-body{padding:18px; background:#fff;}
.landing-root .preview-row{display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin-bottom:12px;}
.landing-root .pkpi{padding:10px 12px; border-radius:10px; border:1px solid #eef2f7; position:relative; overflow:hidden;}
.landing-root .pkpi::before{content:""; position:absolute; left:0; top:0; bottom:0; width:3px;}
.landing-root .pkpi.b::before{background:linear-gradient(180deg,#00a8e8,#0066cc);}
.landing-root .pkpi.g::before{background:linear-gradient(180deg,#34d399,#16a34a);}
.landing-root .pkpi.o::before{background:linear-gradient(180deg,#fbbf24,#d97706);}
.landing-root .pkpi.r::before{background:linear-gradient(180deg,#fca5a5,#dc2626);}
.landing-root .pkpi-lbl{font-size:9.5px; color:#64748b; text-transform:uppercase; letter-spacing:.06em; font-weight:600;}
.landing-root .pkpi-val{font-family:"Geist Mono", monospace; font-size:16px; font-weight:600; color:#0a1628; margin-top:2px;}
.landing-root .pkpi-sub{font-size:9.5px; color:#16a34a; margin-top:2px; font-weight:500;}
.landing-root .pchart{height:100px; background:linear-gradient(180deg,#f8fbff,#eef4fb); border:1px solid #eef2f7; border-radius:10px; padding:10px; position:relative;}

/* Floating notification cards */
.landing-root .float-card{
  position:absolute; background:#fff; padding:11px 14px; border-radius:12px;
  box-shadow: 0 16px 36px rgba(0,0,0,.20), 0 4px 10px rgba(0,0,0,.10);
  display:flex; align-items:center; gap:10px;
  border:1px solid #eef2f7;
  transform: perspective(1400px) rotateY(10deg) rotateX(-5deg);
  animation: landingFloat 4s ease-in-out infinite;
}
@keyframes landingFloat{ 0%,100%{transform: perspective(1400px) rotateY(10deg) rotateX(-5deg) translateY(0)} 50%{transform: perspective(1400px) rotateY(10deg) rotateX(-5deg) translateY(-10px)} }
.landing-root .float-card.a{top:-22px; right:-30px; animation-delay:0s;}
.landing-root .float-card.b{bottom:-26px; left:-26px; animation-delay:1.2s;}
.landing-root .fc-icon{width:32px; height:32px; border-radius:9px; display:grid; place-items:center; flex-shrink:0;}
.landing-root .fc-icon.ok{background:#dcfce7; color:#15803d;}
.landing-root .fc-icon.info{background:#dbeafe; color:#1d4ed8;}
.landing-root .fc-title{font-size:12px; font-weight:600; color:#0a1628;}
.landing-root .fc-sub{font-size:10.5px; color:#64748b; margin-top:1px;}

/* ===== Logo strip ===== */
.landing-root .logo-strip{padding:36px 0 32px; background:#fafbfd; border-bottom:1px solid var(--border-soft);}
.landing-root .logo-strip-title{text-align:center; font-size:11.5px; color:var(--ink-4); text-transform:uppercase; letter-spacing:.18em; font-weight:600; margin-bottom:20px;}
.landing-root .logos{display:grid; grid-template-columns:repeat(6,1fr); gap:24px; align-items:center;}
@media (max-width: 720px){ .landing-root .logos{grid-template-columns:repeat(3,1fr);} }
.landing-root .logo-item{text-align:center; font-weight:600; color:var(--ink-4); font-size:15px; letter-spacing:.02em; font-family:"Geist", sans-serif; opacity:.6; transition:opacity .15s;}
.landing-root .logo-item:hover{opacity:1; color:var(--ink-2);}

/* ===== Section ===== */
.landing-root section{padding:88px 0;}
.landing-root .sec-head{text-align:center; max-width:680px; margin:0 auto 48px;}
.landing-root .sec-eyebrow{display:inline-flex; align-items:center; gap:8px; padding:5px 14px; background:var(--primary-soft); color:var(--primary-strong); border-radius:999px; font-size:11.5px; font-weight:600; letter-spacing:.08em; text-transform:uppercase;}
.landing-root .sec-title{margin:16px 0 12px; font-size:40px; font-weight:600; letter-spacing:-.5px; line-height:1.15;}
.landing-root .sec-sub{margin:0; font-size:16px; color:var(--ink-3); line-height:1.65;}

/* ===== Features grid ===== */
.landing-root .feat-grid{display:grid; grid-template-columns:repeat(3,1fr); gap:18px;}
@media (max-width: 980px){ .landing-root .feat-grid{grid-template-columns:repeat(2,1fr);} }
@media (max-width: 640px){ .landing-root .feat-grid{grid-template-columns:1fr;} }
.landing-root .feat{
  background:linear-gradient(180deg, rgba(255,255,255,.98), rgba(245,247,250,.96));
  border:1px solid var(--border-soft); border-radius:18px;
  padding:24px 24px 26px;
  box-shadow:0 18px 45px rgba(8,31,72,.06);
  transition: transform .2s, box-shadow .2s, border-color .2s;
  position:relative; overflow:hidden;
}
.landing-root .feat:hover{transform:translateY(-4px); box-shadow:0 28px 60px rgba(8,31,72,.12); border-color:rgba(0,102,204,.25);}
.landing-root .feat::before{content:""; position:absolute; left:0; top:0; right:0; height:3px; background:linear-gradient(90deg,var(--primary),var(--primary-glow)); opacity:0; transition:opacity .2s;}
.landing-root .feat:hover::before{opacity:1;}
.landing-root .feat-icon{width:46px; height:46px; border-radius:12px; background:linear-gradient(135deg,#0066cc,#00a8e8); color:#fff; display:grid; place-items:center; margin-bottom:16px; box-shadow:0 10px 22px rgba(0,102,204,.30);}
.landing-root .feat-icon.g{background:linear-gradient(135deg,#16a34a,#22c55e); box-shadow:0 10px 22px rgba(22,163,74,.30);}
.landing-root .feat-icon.o{background:linear-gradient(135deg,#d97706,#fbbf24); box-shadow:0 10px 22px rgba(217,119,6,.28);}
.landing-root .feat-icon.p{background:linear-gradient(135deg,#7c3aed,#a78bfa); box-shadow:0 10px 22px rgba(124,58,237,.28);}
.landing-root .feat-icon.r{background:linear-gradient(135deg,#dc2626,#ef4444); box-shadow:0 10px 22px rgba(220,38,38,.28);}
.landing-root .feat-icon.t{background:linear-gradient(135deg,#0ea5e9,#38bdf8); box-shadow:0 10px 22px rgba(14,165,233,.28);}
.landing-root .feat-title{font-size:17px; font-weight:600; margin:0 0 6px; color:var(--ink);}
.landing-root .feat-desc{margin:0 0 14px; font-size:13.5px; color:var(--ink-3); line-height:1.6;}
.landing-root .feat-list{list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:6px;}
.landing-root .feat-list li{font-size:12.5px; color:var(--ink-2); display:flex; align-items:center; gap:7px;}
.landing-root .feat-list li svg{color:var(--success); flex-shrink:0;}

/* ===== Stats band ===== */
.landing-root .stats-band{
  background:
    radial-gradient(700px 400px at 50% 0%, rgba(0,168,232,0.18), transparent 50%),
    linear-gradient(135deg, #0a3f8e 0%, #002d62 100%);
  color:#fff; padding:64px 0; border-radius:28px; margin:0 auto; max-width:1240px; position:relative; overflow:hidden;
}
.landing-root .stats-band::before{
  content:""; position:absolute; inset:0; pointer-events:none;
  background-image:
    linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px);
  background-size:40px 40px;
  -webkit-mask-image:radial-gradient(circle at center, black, transparent 80%);
          mask-image:radial-gradient(circle at center, black, transparent 80%);
}
.landing-root .stats-grid{display:grid; grid-template-columns:repeat(4,1fr); gap:16px; padding:0 28px; position:relative; z-index:1; text-align:center;}
@media (max-width: 720px){ .landing-root .stats-grid{grid-template-columns:repeat(2,1fr);} }
.landing-root .stat-num{font-size:48px; font-weight:600; letter-spacing:-1px;}
.landing-root .stat-num .unit{font-size:24px; color:rgba(255,255,255,0.7); font-weight:500;}
.landing-root .stat-lbl{margin-top:6px; font-size:13.5px; color:rgba(255,255,255,0.70);}

/* ===== How it works ===== */
.landing-root .how-grid{display:grid; grid-template-columns:repeat(4,1fr); gap:18px;}
@media (max-width: 980px){ .landing-root .how-grid{grid-template-columns:repeat(2,1fr);} }
@media (max-width: 540px){ .landing-root .how-grid{grid-template-columns:1fr;} }
.landing-root .step-num{width:48px; height:48px; border-radius:12px; background:linear-gradient(135deg,#002d62,#0066cc 70%,#00a8e8); color:#fff; font-weight:700; font-size:20px; font-family:"Geist Mono", monospace; display:grid; place-items:center; margin-bottom:14px; box-shadow:0 10px 22px rgba(0,102,204,.28);}
.landing-root .step-title{font-size:17px; font-weight:600; margin:0 0 6px;}
.landing-root .step-desc{margin:0; font-size:13.5px; color:var(--ink-3); line-height:1.6;}

/* ===== Testimonial ===== */
.landing-root .testimonial-grid{display:grid; grid-template-columns:repeat(2,1fr); gap:18px;}
@media (max-width: 820px){ .landing-root .testimonial-grid{grid-template-columns:1fr;} }
.landing-root .testi{background:#fff; border:1px solid var(--border-soft); border-radius:18px; padding:28px 28px 24px; box-shadow:0 18px 45px rgba(8,31,72,.06); position:relative;}
.landing-root .testi-quote{font-size:16.5px; line-height:1.6; color:var(--ink); margin:0 0 18px;}
.landing-root .testi-quote::before{content:'"'; font-size:48px; color:var(--primary-glow); line-height:0; vertical-align:-12px; margin-right:6px; font-weight:700;}
.landing-root .testi-by{display:flex; align-items:center; gap:12px; padding-top:18px; border-top:1px solid var(--border-soft);}
.landing-root .testi-av{width:42px; height:42px; border-radius:50%; background:linear-gradient(135deg,#dbeafe,#a9c5ed); color:var(--primary-strong); display:grid; place-items:center; font-weight:700; font-size:14px; flex-shrink:0;}
.landing-root .testi-name{font-size:13.5px; font-weight:600; color:var(--ink);}
.landing-root .testi-role{font-size:12px; color:var(--ink-3); margin-top:2px;}
.landing-root .testi-stars{margin-left:auto; color:#fbbf24; font-size:13px;}

/* ===== Pricing ===== */
.landing-root .price-grid{display:grid; grid-template-columns:repeat(3,1fr); gap:18px;}
@media (max-width: 880px){ .landing-root .price-grid{grid-template-columns:1fr;} }
.landing-root .price-card{background:#fff; border:1px solid var(--border); border-radius:20px; padding:30px 28px 28px; box-shadow:0 14px 36px rgba(8,31,72,.06); position:relative; transition: transform .2s, box-shadow .2s;}
.landing-root .price-card:hover{transform:translateY(-3px);}
.landing-root .price-card.featured{border:2px solid var(--primary); background:linear-gradient(180deg,#fff,#f8fbff); box-shadow:0 24px 56px rgba(0,102,204,.18); transform:scale(1.03);}
.landing-root .price-badge{position:absolute; top:-12px; left:50%; transform:translateX(-50%); padding:5px 13px; background:linear-gradient(90deg,var(--primary),var(--primary-hover)); color:#fff; border-radius:999px; font-size:11px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; box-shadow:0 8px 18px rgba(0,102,204,.30);}
.landing-root .price-name{font-size:13px; color:var(--ink-3); text-transform:uppercase; letter-spacing:.08em; font-weight:600; margin-bottom:8px;}
.landing-root .price-amount{font-size:42px; font-weight:600; letter-spacing:-1px; color:var(--ink); line-height:1;}
.landing-root .price-amount .per{font-size:14px; color:var(--ink-3); font-weight:500; margin-left:4px;}
.landing-root .price-desc{margin:8px 0 22px; font-size:13.5px; color:var(--ink-3); line-height:1.55;}
.landing-root .price-list{list-style:none; padding:0; margin:0 0 24px; display:flex; flex-direction:column; gap:9px;}
.landing-root .price-list li{font-size:13.5px; color:var(--ink-2); display:flex; align-items:flex-start; gap:8px;}
.landing-root .price-list li svg{color:var(--success); flex-shrink:0; margin-top:2px;}
.landing-root .price-btn{width:100%; height:46px; border-radius:11px; cursor:pointer; font-family:inherit; font-size:14px; font-weight:600; border:1px solid var(--border); background:#fff; color:var(--ink-2); display:inline-flex; align-items:center; justify-content:center; gap:8px; transition:all .15s;}
.landing-root .price-btn:hover{border-color:rgba(0,102,204,.30); color:var(--primary);}
.landing-root .price-btn.primary{background:linear-gradient(135deg,#0066cc,#0a3f8e); color:#fff; border-color:transparent; box-shadow:inset 0 1px 0 rgba(255,255,255,.18), 0 10px 22px rgba(0,102,204,.30);}
.landing-root .price-btn.primary:hover{transform:translateY(-1px); box-shadow: inset 0 1px 0 rgba(255,255,255,.18), 0 14px 30px rgba(0,102,204,.40);}

/* ===== FAQ ===== */
.landing-root .faq-grid{max-width:820px; margin:0 auto; display:flex; flex-direction:column; gap:10px;}
.landing-root .faq-item{background:#fff; border:1px solid var(--border-soft); border-radius:14px; padding:18px 22px; transition:border-color .15s;}
.landing-root .faq-item:hover{border-color:rgba(0,102,204,.20);}
.landing-root .faq-q{display:flex; align-items:center; gap:14px; cursor:pointer; font-weight:600; color:var(--ink); font-size:15px; background:none; border:none; padding:0; width:100%; text-align:left; font-family:inherit;}
.landing-root .faq-q svg{margin-left:auto; color:var(--ink-3); transition:transform .2s;}
.landing-root .faq-item.open .faq-q svg{transform:rotate(180deg);}
.landing-root .faq-a{margin-top:12px; padding-top:12px; border-top:1px solid var(--border-soft); font-size:13.5px; color:var(--ink-3); line-height:1.65; display:none;}
.landing-root .faq-item.open .faq-a{display:block;}

/* ===== CTA Band ===== */
.landing-root .cta-band{
  background:
    radial-gradient(700px 400px at 100% 0%, rgba(0,168,232,0.32), transparent 50%),
    radial-gradient(800px 500px at 0% 100%, rgba(16,53,150,0.40), transparent 55%),
    linear-gradient(160deg, #001a44 0%, #0a3f8e 100%);
  border-radius:32px; padding:64px 56px; color:#fff;
  max-width:1184px; margin:32px auto 0;
  text-align:center; position:relative; overflow:hidden;
}
.landing-root .cta-band::before{
  content:""; position:absolute; inset:0; pointer-events:none;
  background-image:
    radial-gradient(2px 2px at 15% 25%, rgba(255,255,255,.30), transparent 50%),
    radial-gradient(1.5px 1.5px at 78% 22%, rgba(255,255,255,.25), transparent 50%),
    radial-gradient(1px 1px at 50% 80%, rgba(255,255,255,.20), transparent 50%),
    radial-gradient(2px 2px at 88% 70%, rgba(255,255,255,.20), transparent 50%);
  animation: landingDrift 20s ease-in-out infinite alternate;
}
.landing-root .cta-title{font-size:42px; font-weight:600; letter-spacing:-.5px; line-height:1.15; margin:0 auto 14px; position:relative; z-index:1; max-width:680px;}
.landing-root .cta-sub{font-size:16px; color:rgba(255,255,255,0.78); margin:0 0 28px; position:relative; z-index:1; line-height:1.6;}
.landing-root .cta-btns{display:inline-flex; gap:10px; position:relative; z-index:1; flex-wrap:wrap; justify-content:center;}

/* ===== Footer ===== */
.landing-root .foot{padding:56px 0 28px; border-top:1px solid var(--border-soft); background:#fafbfd; margin-top:80px;}
.landing-root .foot-grid{display:grid; grid-template-columns:2fr 1fr 1fr 1fr 1fr; gap:32px; margin-bottom:40px;}
@media (max-width: 820px){ .landing-root .foot-grid{grid-template-columns:1fr 1fr; gap:24px;} }
.landing-root .foot-about{max-width:280px;}
.landing-root .foot-desc{margin:14px 0 16px; font-size:13px; color:var(--ink-3); line-height:1.6;}
.landing-root .foot-social{display:flex; gap:6px;}
.landing-root .foot-social a{width:34px; height:34px; border-radius:9px; border:1px solid var(--border); background:#fff; display:grid; place-items:center; color:var(--ink-3); transition:all .15s;}
.landing-root .foot-social a:hover{border-color:var(--primary); color:var(--primary); transform:translateY(-1px);}
.landing-root .foot-col-title{font-size:12px; color:var(--ink-2); font-weight:600; text-transform:uppercase; letter-spacing:.08em; margin-bottom:14px;}
.landing-root .foot-col ul{list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:9px;}
.landing-root .foot-col ul a{font-size:13px; color:var(--ink-3); transition:color .15s;}
.landing-root .foot-col ul a:hover{color:var(--primary);}
.landing-root .foot-bottom{padding-top:24px; border-top:1px solid var(--border-soft); display:flex; justify-content:space-between; align-items:center; font-size:12px; color:var(--ink-4); flex-wrap:wrap; gap:10px;}
.landing-root .foot-bottom .legal{display:flex; gap:18px;}
.landing-root .foot-bottom .legal a{color:var(--ink-4);}
.landing-root .foot-bottom .legal a:hover{color:var(--primary);}
`;

const ArrowRightIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
);
const ArrowRightLg = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
);
const PlayIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>
);
const CheckSm = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
);
const CheckMd = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
);
const ChevronDown = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
);
const ChatIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
);

const faqs = [
  {
    q: "RUN ERP'yi hangi büyüklükteki şirketler kullanıyor?",
    a: "5-250 kişi arasındaki KOBİ'ler ana hedef kitlemiz. Tekstil, lojistik, gıda, inşaat, üretim ve hizmet sektörlerinden yüzlerce müşterimiz var. Daha büyük yapılar için Kurumsal planımızda çoklu şirket desteği bulunur.",
  },
  {
    q: 'Verilerim güvenli mi? Sunucular nerede?',
    a: "Tüm veriler Türkiye'de TIER III veri merkezlerinde saklanır. ISO 27001 sertifikalıyız, KVKK ve VERBİS uyumluyuz. Günlük şifreli yedek + 30 günlük geri alma garantisi sunuyoruz.",
  },
  {
    q: 'Mevcut muhasebe programımdan veri taşıyabilir miyim?',
    a: "Logo, Mikro, ETA, Netsis ve Excel'den içe aktarma şablonlarımız hazır. İlk kurulum sırasında ekibimiz veri transferine ücretsiz destek verir.",
  },
  {
    q: 'E-fatura entegrasyonu için ek bir GİB entegratörü gerekiyor mu?',
    a: 'Hayır. Profesyonel ve Kurumsal planlarda doğrudan GİB e-fatura ve e-arşiv entegrasyonu dahildir. Ekstra ücret yok.',
  },
  {
    q: '14 gün sonra otomatik ücret çıkar mı?',
    a: 'Hayır. Deneme süresi için kredi kartı bilgisi istemiyoruz. 14 gün sonunda paket seçmediğiniz sürece hesabınız donar; veri kaybı olmaz.',
  },
];

export default function LandingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="landing-root">
      <style dangerouslySetInnerHTML={{ __html: LANDING_CSS }} />

      <header className="nav">
        <div className="wrap nav-inner">
          <a className="brand" href="#">
            <div className="brand-mark">R</div>
            <div>
              <div className="brand-name">RUN ERP</div>
              <div className="brand-sub">KOBİ operasyon merkezi</div>
            </div>
          </a>
          <nav className="nav-links">
            <a href="#features">Özellikler</a>
            <a href="#how">Nasıl çalışır</a>
            <a href="#pricing">Fiyatlandırma</a>
            <a href="#faq">SSS</a>
            <a href="#contact">İletişim</a>
          </nav>
          <div className="nav-r">
            <Link className="btn btn-ghost" href="/login">Oturum aç</Link>
            <a className="btn btn-primary" href="#pricing">
              14 gün ücretsiz dene
              <ArrowRightIcon />
            </a>
          </div>
        </div>
      </header>

      <section className="hero">
        <div className="wrap hero-inner">
          <div>
            <span className="hero-pill"><span className="tag-new">Yeni</span> Çek modülü v2.4 yayında</span>
            <h1 className="hero-title">KOBİ&apos;nizin tüm operasyonu <span className="accent">tek panelde</span> buluşsun.</h1>
            <p className="hero-sub">Cari, finans, satış, satınalma, üretim, stok ve insan kaynakları — Türkiye&apos;nin KOBİ standartlarına göre tasarlanmış, e-fatura ve KVKK uyumlu bütünleşik bir ERP.</p>
            <div className="hero-cta">
              <Link className="btn-hero-primary" href="/login">
                Ücretsiz başlayın
                <ArrowRightLg />
              </Link>
              <button className="btn-hero-secondary" type="button">
                <PlayIcon />
                Demo izle (2 dk)
              </button>
            </div>
            <div className="hero-trust">
              <div><div className="trust-num">2.400+</div><div className="trust-lbl">Aktif KOBİ</div></div>
              <div><div className="trust-num">%99.96</div><div className="trust-lbl">Uptime</div></div>
              <div><div className="trust-num">4.9 / 5</div><div className="trust-lbl">Müşteri puanı</div></div>
              <div><div className="trust-num">14 gün</div><div className="trust-lbl">Ücretsiz deneme</div></div>
            </div>
          </div>

          <div className="preview-wrap">
            <div className="preview-frame">
              <div className="preview-toolbar">
                <span className="dot r"></span><span className="dot y"></span><span className="dot g"></span>
                <span className="url">app.runerp.com / cari-yönetimi</span>
              </div>
              <div className="preview-body">
                <div className="preview-row">
                  <div className="pkpi b"><div className="pkpi-lbl">Alacak</div><div className="pkpi-val">₺684K</div><div className="pkpi-sub" style={{ color: '#0a3f8e' }}>12 müşteri</div></div>
                  <div className="pkpi g"><div className="pkpi-lbl">Tahsilat</div><div className="pkpi-val">₺312K</div><div className="pkpi-sub">↑ 18% bu ay</div></div>
                  <div className="pkpi o"><div className="pkpi-lbl">Vadesi Gelen</div><div className="pkpi-val">₺128K</div><div className="pkpi-sub" style={{ color: '#d97706' }}>5 çek · 7 gün</div></div>
                  <div className="pkpi r"><div className="pkpi-lbl">Karşılıksız</div><div className="pkpi-val">₺55K</div><div className="pkpi-sub" style={{ color: '#dc2626' }}>2 takipte</div></div>
                </div>
                <div className="pchart">
                  <svg viewBox="0 0 320 80" preserveAspectRatio="none" style={{ width: '100%', height: '100%' }}>
                    <defs>
                      <linearGradient id="landingChartGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0066cc" stopOpacity="0.35" />
                        <stop offset="100%" stopColor="#0066cc" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path d="M0,55 L30,42 L60,48 L90,30 L120,38 L150,22 L180,28 L210,15 L240,25 L270,12 L300,18 L320,8 L320,80 L0,80 Z" fill="url(#landingChartGrad)" />
                    <polyline points="0,55 30,42 60,48 90,30 120,38 150,22 180,28 210,15 240,25 270,12 300,18 320,8" fill="none" stroke="#0066cc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="270" cy="12" r="3.5" fill="#fff" stroke="#0066cc" strokeWidth="2" />
                  </svg>
                </div>
              </div>
            </div>
            <div className="float-card a">
              <div className="fc-icon ok"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg></div>
              <div><div className="fc-title">Tahsilat tamamlandı</div><div className="fc-sub">Yıldız Tekstil · ₺48.500</div></div>
            </div>
            <div className="float-card b">
              <div className="fc-icon info"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg></div>
              <div><div className="fc-title">Yeni çek girişi</div><div className="fc-sub">Demir Metal · Vade 18 May</div></div>
            </div>
          </div>
        </div>
      </section>

      <div className="logo-strip">
        <div className="wrap">
          <div className="logo-strip-title">Türkiye&apos;nin önde gelen KOBİ&apos;leri tarafından kullanılıyor</div>
          <div className="logos">
            <div className="logo-item">YILDIZ TEKSTİL</div>
            <div className="logo-item">DEMİR METAL</div>
            <div className="logo-item">MAVİ LOJİSTİK</div>
            <div className="logo-item">AKSOY GIDA</div>
            <div className="logo-item">POLAT MOBİLYA</div>
            <div className="logo-item">EGE İNŞAAT</div>
          </div>
        </div>
      </div>

      <section id="features">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-eyebrow">Modüller</span>
            <h2 className="sec-title">Operasyonunuzun her dakikası, tek bir sistemde</h2>
            <p className="sec-sub">Cari, finans ve çek yönetiminden üretim ve stoka kadar — KOBİ&apos;nizin günlük akışını basitleştirir, mutabakatları haftalardan günlere indirir.</p>
          </div>
          <div className="feat-grid">
            <div className="feat">
              <div className="feat-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></div>
              <h3 className="feat-title">Cari Yönetimi</h3>
              <p className="feat-desc">Müşteri, tedarikçi ve personel — ortak veri modelinde, kredi limiti ve risk skorlamasıyla.</p>
              <ul className="feat-list">
                <li><CheckSm />Yaşlandırma raporu</li>
                <li><CheckSm />Cari ekstre &amp; fişler</li>
                <li><CheckSm />E-fatura entegrasyonu</li>
              </ul>
            </div>
            <div className="feat">
              <div className="feat-icon g"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18"/><path d="M3 10h18"/><path d="M5 6l7-3 7 3"/><path d="M4 10v11"/><path d="M20 10v11"/></svg></div>
              <h3 className="feat-title">Finans &amp; Banka</h3>
              <p className="feat-desc">Banka hesapları, kasa defterleri, virman ve çoklu para birimi — tüm hareketler tek akışta.</p>
              <ul className="feat-list">
                <li><CheckSm />5+ banka entegrasyonu</li>
                <li><CheckSm />Otomatik mutabakat</li>
                <li><CheckSm />TL · USD · EUR</li>
              </ul>
            </div>
            <div className="feat">
              <div className="feat-icon o"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg></div>
              <h3 className="feat-title">Çek Yönetimi</h3>
              <p className="feat-desc">Çek girişinden tahsilata, ibrazdan karşılıksıza — tüm çek sürecinizin tek panelde takibi.</p>
              <ul className="feat-list">
                <li><CheckSm />Alınan &amp; verilen çekler</li>
                <li><CheckSm />Bankaya ibraz akışı</li>
                <li><CheckSm />Hukuki takip entegre</li>
              </ul>
            </div>
            <div className="feat">
              <div className="feat-icon p"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 17h-3v-12h10v12h5"/><path d="M14 17h6"/><path d="M14 8h4l3 4v5h-3"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/></svg></div>
              <h3 className="feat-title">Satınalma &amp; Stok</h3>
              <p className="feat-desc">Talepten faturaya 3-yönlü eşleme, MAP fiyatlandırma ve çoklu depo yönetimi.</p>
              <ul className="feat-list">
                <li><CheckSm />Mal kabul (101)</li>
                <li><CheckSm />MRP — ihtiyaç planlaması</li>
                <li><CheckSm />Min/Max/Kritik stok</li>
              </ul>
            </div>
            <div className="feat">
              <div className="feat-icon t"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/></svg></div>
              <h3 className="feat-title">Satış &amp; Üretim</h3>
              <p className="feat-desc">Teklif → sipariş → teslimat → fatura. BOM tabanlı üretim ve atölye terminali.</p>
              <ul className="feat-list">
                <li><CheckSm />Stok rezervasyonu</li>
                <li><CheckSm />Atölye terminali</li>
                <li><CheckSm />E-fatura / E-arşiv</li>
              </ul>
            </div>
            <div className="feat">
              <div className="feat-icon r"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></div>
              <h3 className="feat-title">Güvenlik &amp; Uyum</h3>
              <p className="feat-desc">KVKK, SSL, ISO 27001 — verileriniz Türkiye&apos;de kalır, gün boyu yedeklenir.</p>
              <ul className="feat-list">
                <li><CheckSm />2FA / SSO desteği</li>
                <li><CheckSm />Rol bazlı yetki</li>
                <li><CheckSm />Denetim logu</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section style={{ padding: 0 }}>
        <div className="stats-band">
          <div className="stats-grid">
            <div><div className="stat-num">2.400<span className="unit">+</span></div><div className="stat-lbl">Aktif KOBİ</div></div>
            <div><div className="stat-num">₺4.2<span className="unit">Milyar</span></div><div className="stat-lbl">Yıllık işlem hacmi</div></div>
            <div><div className="stat-num">68<span className="unit">%</span></div><div className="stat-lbl">Mutabakat süresi azaldı</div></div>
            <div><div className="stat-num">12<span className="unit">dk</span></div><div className="stat-lbl">Ortalama kurulum</div></div>
          </div>
        </div>
      </section>

      <section id="how" style={{ background: '#fafbfd' }}>
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-eyebrow">Nasıl çalışır</span>
            <h2 className="sec-title">12 dakikada kurulum, ilk günde değer</h2>
            <p className="sec-sub">Karmaşık ERP projelerinin aksine RUN ERP; hesabınızı açtığınız gün ile aynı saatte çalışmaya başlar.</p>
          </div>
          <div className="how-grid">
            <div><div className="step-num">1</div><h3 className="step-title">Şirketinizi tanımlayın</h3><p className="step-desc">Vergi no, IBAN ve e-fatura bilgilerinizi girin; sistem hesap planınızı otomatik oluşturur.</p></div>
            <div><div className="step-num">2</div><h3 className="step-title">Verilerinizi içe aktarın</h3><p className="step-desc">Excel şablonlarımızla mevcut cari, malzeme ve açılış bakiyelerinizi tek seferde aktarın.</p></div>
            <div><div className="step-num">3</div><h3 className="step-title">Ekibinizi davet edin</h3><p className="step-desc">Personel kartlarınızı oluşturun, modül bazlı rolleri atayın; ekibiniz 1 dakikada giriş yapar.</p></div>
            <div><div className="step-num">4</div><h3 className="step-title">Operasyona başlayın</h3><p className="step-desc">İlk fatura, ilk tahsilat, ilk çek — sistem ilk dakikadan itibaren raporlamaya hazır.</p></div>
          </div>
        </div>
      </section>

      <section>
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-eyebrow">Müşteri Hikayeleri</span>
            <h2 className="sec-title">Türkiye&apos;nin KOBİ&apos;leri RUN ERP ile büyüyor</h2>
            <p className="sec-sub">Tekstil&apos;den lojistiğe, gıda&apos;dan inşaata — farklı sektörlerden yüzlerce KOBİ bizimle çalışıyor.</p>
          </div>
          <div className="testimonial-grid">
            <div className="testi">
              <p className="testi-quote">Cari, finans ve satışı aynı yerde görmek, ay sonu mutabakatlarımızı bir haftadan iki güne indirdi. Ekip artık tablo birleştirmek yerine analiz yapıyor.</p>
              <div className="testi-by">
                <div className="testi-av">AD</div>
                <div><div className="testi-name">Ayşe Demir</div><div className="testi-role">Mali İşler Müdürü · Demir Metal</div></div>
                <div className="testi-stars">★★★★★</div>
              </div>
            </div>
            <div className="testi">
              <p className="testi-quote">Karşılıksız çek takibi eskiden Excel&apos;de manuel sürüyordu. Şimdi sistem otomatik uyarı veriyor, hukuki takip aşaması bir tıkla başlatılıyor. Bu modül için bile geçtim derim.</p>
              <div className="testi-by">
                <div className="testi-av">MK</div>
                <div><div className="testi-name">Mehmet Kaya</div><div className="testi-role">Genel Müdür · Yıldız Tekstil</div></div>
                <div className="testi-stars">★★★★★</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="pricing" style={{ background: '#fafbfd' }}>
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-eyebrow">Fiyatlandırma</span>
            <h2 className="sec-title">KOBİ boyutunuza göre net fiyat</h2>
            <p className="sec-sub">Aylık veya yıllık — gizli ücret yok, sınırsız fiş, sınırsız müşteri. Yıllık ödemede %20 indirim.</p>
          </div>
          <div className="price-grid">
            <div className="price-card">
              <div className="price-name">Başlangıç</div>
              <div className="price-amount">₺1.490<span className="per">/ay</span></div>
              <p className="price-desc">5 kullanıcıya kadar mikro işletmeler için.</p>
              <ul className="price-list">
                <li><CheckMd />Cari &amp; Finans modülleri</li>
                <li><CheckMd />Çek yönetimi</li>
                <li><CheckMd />2 banka hesabı</li>
                <li><CheckMd />E-posta destek</li>
              </ul>
              <button className="price-btn" type="button">Başlangıç paketini seç</button>
            </div>
            <div className="price-card featured">
              <span className="price-badge">En popüler</span>
              <div className="price-name">Profesyonel</div>
              <div className="price-amount">₺3.490<span className="per">/ay</span></div>
              <p className="price-desc">Büyüyen KOBİ&apos;ler için 25 kullanıcıya kadar.</p>
              <ul className="price-list">
                <li><CheckMd />Tüm modüller (Satış / Satınalma / Stok)</li>
                <li><CheckMd />Sınırsız banka hesabı</li>
                <li><CheckMd />E-fatura entegrasyonu</li>
                <li><CheckMd />Telefon + WhatsApp destek</li>
                <li><CheckMd />API erişimi</li>
              </ul>
              <button className="price-btn primary" type="button">14 gün ücretsiz dene</button>
            </div>
            <div className="price-card">
              <div className="price-name">Kurumsal</div>
              <div className="price-amount">Özel<span className="per">/ aylık</span></div>
              <p className="price-desc">Sınırsız kullanıcı, çoklu şirket, özel entegrasyon.</p>
              <ul className="price-list">
                <li><CheckMd />Üretim &amp; BOM modülü</li>
                <li><CheckMd />Atölye terminali</li>
                <li><CheckMd />SLA garantisi</li>
                <li><CheckMd />Özel kurulum &amp; eğitim</li>
              </ul>
              <button className="price-btn" type="button">Satışla görüş</button>
            </div>
          </div>
        </div>
      </section>

      <section id="faq">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-eyebrow">SSS</span>
            <h2 className="sec-title">Sıkça sorulan sorular</h2>
          </div>
          <div className="faq-grid">
            {faqs.map((item, idx) => (
              <div key={idx} className={`faq-item${openFaq === idx ? ' open' : ''}`}>
                <button
                  type="button"
                  className="faq-q"
                  aria-expanded={openFaq === idx}
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                >
                  {item.q}
                  <ChevronDown />
                </button>
                <div className="faq-a">{item.a}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="contact" style={{ padding: '32px 0 80px' }}>
        <div className="cta-band">
          <h2 className="cta-title">Bugün başlayın, 12 dakika içinde sisteminizi kullanmaya başlayın.</h2>
          <p className="cta-sub">14 gün ücretsiz deneme · Kredi kartı gerekmez · Türkiye&apos;den destek</p>
          <div className="cta-btns">
            <Link className="btn-hero-primary" href="/login">
              Ücretsiz hesap oluştur
              <ArrowRightLg />
            </Link>
            <button className="btn-hero-secondary" type="button">
              <ChatIcon />
              Satışla görüş
            </button>
          </div>
        </div>
      </section>

      <footer className="foot">
        <div className="wrap">
          <div className="foot-grid">
            <div className="foot-about">
              <a className="brand" href="#">
                <div className="brand-mark">R</div>
                <div>
                  <div className="brand-name">RUN ERP</div>
                  <div className="brand-sub">KOBİ operasyon merkezi</div>
                </div>
              </a>
              <p className="foot-desc">Türkiye&apos;nin KOBİ&apos;leri için tasarlanmış bütünleşik ERP platformu. Cari, finans, satış, satınalma ve üretim — tek hesapta.</p>
              <div className="foot-social">
                <a href="#" title="LinkedIn"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M20.5 2h-17A1.5 1.5 0 002 3.5v17A1.5 1.5 0 003.5 22h17a1.5 1.5 0 001.5-1.5v-17A1.5 1.5 0 0020.5 2zM8 19H5v-9h3zM6.5 8.25A1.75 1.75 0 118.3 6.5a1.78 1.78 0 01-1.8 1.75zM19 19h-3v-4.74c0-1.42-.6-1.93-1.38-1.93A1.74 1.74 0 0013 14.19V19h-3v-9h2.9v1.3a3.11 3.11 0 012.7-1.4c1.55 0 3.36.86 3.36 3.66z"/></svg></a>
                <a href="#" title="X / Twitter"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg></a>
                <a href="#" title="YouTube"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M23.5 6.5a3 3 0 00-2.1-2.1C19.5 4 12 4 12 4s-7.5 0-9.4.4A3 3 0 00.5 6.5C.1 8.4.1 12 .1 12s0 3.6.4 5.5a3 3 0 002.1 2.1c1.9.4 9.4.4 9.4.4s7.5 0 9.4-.4a3 3 0 002.1-2.1c.4-1.9.4-5.5.4-5.5s0-3.6-.4-5.5zM9.6 15.6V8.4l6.2 3.6z"/></svg></a>
              </div>
            </div>
            <div className="foot-col">
              <div className="foot-col-title">Ürün</div>
              <ul>
                <li><a href="#features">Özellikler</a></li>
                <li><a href="#pricing">Fiyatlandırma</a></li>
                <li><a href="#">Entegrasyonlar</a></li>
                <li><a href="#">Değişiklik notları</a></li>
                <li><a href="#">Yol haritası</a></li>
              </ul>
            </div>
            <div className="foot-col">
              <div className="foot-col-title">Çözümler</div>
              <ul>
                <li><a href="#">Tekstil</a></li>
                <li><a href="#">Lojistik</a></li>
                <li><a href="#">Gıda</a></li>
                <li><a href="#">İmalat</a></li>
                <li><a href="#">Hizmet sektörü</a></li>
              </ul>
            </div>
            <div className="foot-col">
              <div className="foot-col-title">Destek</div>
              <ul>
                <li><a href="#">Yardım merkezi</a></li>
                <li><a href="#">API dokümantasyonu</a></li>
                <li><a href="#">Eğitim videoları</a></li>
                <li><a href="#">Topluluk</a></li>
                <li><a href="#">İletişim</a></li>
              </ul>
            </div>
            <div className="foot-col">
              <div className="foot-col-title">Şirket</div>
              <ul>
                <li><a href="#">Hakkımızda</a></li>
                <li><a href="#">Müşteri hikayeleri</a></li>
                <li><a href="#">Blog</a></li>
                <li><a href="#">Kariyer</a></li>
                <li><a href="#">Basın</a></li>
              </ul>
            </div>
          </div>
          <div className="foot-bottom">
            <div>© 2026 RUN ERP A.Ş. — Tüm hakları saklıdır.</div>
            <div className="legal">
              <a href="#">Gizlilik</a>
              <a href="#">Kullanım Şartları</a>
              <a href="#">KVKK</a>
              <a href="#">Çerez Tercihleri</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
