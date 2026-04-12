'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/utils/cn';

const items = [
  {
    q: 'RUN ERP nedir, kimler için uygundur?',
    a: 'RUN ERP; şirketinizin kullanıcı, rol ve operasyon süreçlerini tek platformda toplayan, çok kiracılı (multi-tenant) yapıda çalışan bir kurumsal yönetim sistemidir. Ekibini dijitalleştirmek isteyen KOBİ’ler ve büyüyen işletmeler için uygundur.',
  },
  {
    q: 'Hesap nasıl açılır?',
    a: 'Önce şirket başvurusu yapılır; başvurunuz değerlendirildikten sonra size iletilen bilgilerle giriş yapabilirsiniz. İlk oturumda güvenli şifre belirlemeniz istenebilir.',
  },
  {
    q: 'Verilerim güvende mi?',
    a: 'Mimari olarak kiracılar birbirinden ayrılır; oturum ve erişim kontrolleri kurumsal uygulama standartlarıyla tasarlanır. Teknik detaylar için ekibimizden bilgi alabilirsiniz.',
  },
  {
    q: 'Mobil cihazlardan kullanılabilir mi?',
    a: 'Arayüz web tabanlı ve mobil uyumludur; tarayıcı üzerinden telefon ve tabletten erişebilirsiniz.',
  },
  {
    q: 'Mevcut sistemlerimle entegre olur mu?',
    a: 'REST API ve dokümantasyon ile harici sistemlere bağlantı kurulabilir. İhtiyaçlarınıza göre entegrasyon kapsamı planlanır.',
  },
];

export default function LandingFaq() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
      {items.map((item, i) => {
        const isOpen = open === i;
        return (
          <div key={item.q}>
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : i)}
              className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-slate-50/80 sm:px-6 sm:py-5"
              aria-expanded={isOpen}
            >
              <span className="text-base font-semibold text-slate-900">{item.q}</span>
              <ChevronDown
                className={cn(
                  'h-5 w-5 shrink-0 text-primary transition-transform',
                  isOpen && 'rotate-180',
                )}
              />
            </button>
            {isOpen && (
              <div className="border-t border-slate-100 bg-slate-50/50 px-5 pb-5 pt-0 sm:px-6">
                <p className="pt-3 text-sm leading-relaxed text-slate-600">{item.a}</p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
