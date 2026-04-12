import type { ReactNode } from 'react';
import { ShieldCheck, Sparkles, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen px-4 py-4 sm:px-6 lg:px-8">
      <div className="mx-auto grid min-h-[calc(100vh-2rem)] max-w-7xl overflow-hidden rounded-[2rem] border border-white/45 bg-white/40 shadow-[0_30px_90px_rgba(8,31,72,0.16)] backdrop-blur-sm lg:grid-cols-[1.08fr_0.92fr]">
        <div className="hero-shell hidden flex-col justify-between p-10 lg:flex xl:p-12">
          <div className="relative z-10 flex items-center justify-between gap-4">
            <BrandLogo light showSubtitle subtitle="Müşteri giriş ve başvuru merkezi" />
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-4 py-2 text-sm text-white/80 backdrop-blur transition hover:bg-white/16 hover:text-white"
            >
              Ana ekran
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="relative z-10 max-w-xl space-y-7">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium uppercase tracking-[0.22em] text-white/72">
              <Sparkles className="h-3.5 w-3.5" />
              Yeni nesil ERP deneyimi
            </span>
            <div className="space-y-5">
              <h2 className="text-4xl font-semibold leading-tight text-white xl:text-5xl">
                Güçlü ilk izlenim bırakan
                <span className="block bg-gradient-to-r from-white to-primary-glow bg-clip-text text-transparent">
                  kurumsal giriş alanı.
                </span>
              </h2>
              <p className="max-w-lg text-lg font-medium leading-8 text-white/95">
                Yönetim, kullanıcı ve operasyon tarafını aynı tasarım diliyle birleştirerek müşteriye
                güven veren, sade ve anlaşılır bir deneyim sunar.
              </p>
            </div>

            <div className="grid gap-4 text-sm font-medium leading-relaxed text-white">
              <div className="rounded-2xl border border-white/25 bg-white/15 p-4 shadow-sm backdrop-blur-sm">
                Şirket başvurularını yönetin; kullanıcı girişlerini tek merkezden sürdürülebilir hale getirin.
              </div>
              <div className="flex items-start gap-3 rounded-2xl border border-white/25 bg-white/15 p-4 shadow-sm backdrop-blur-sm">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-cyan-200" />
                <p className="text-white/95">
                  Kurumsal kimlik ve güvenli oturum yapısı tüm müşteri alanlarında tutarlıdır.
                </p>
              </div>
            </div>
          </div>

          <p className="relative z-10 text-sm text-white/50">
            &copy; {new Date().getFullYear()} RUN ERP. Tüm hakları saklıdır.
          </p>
        </div>

        <div className="flex items-center justify-center bg-white/42 px-4 py-8 sm:px-8 lg:px-10 xl:px-14">
          <div className="content-on-light w-full max-w-lg rounded-[1.75rem] border border-slate-200/90 bg-white p-6 shadow-[0_24px_60px_rgba(8,31,72,0.12)] sm:p-8">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
