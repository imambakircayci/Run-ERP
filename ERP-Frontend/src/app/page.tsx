import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Building2,
  CheckCircle2,
  Cloud,
  Globe2,
  Layers,
  LayoutDashboard,
  Lock,
  Monitor,
  Rocket,
  Server,
  Shield,
  Smartphone,
  Sparkles,
  Target,
  Users,
  Workflow,
  Zap,
} from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import Card from '@/components/ui/Card';
import SiteFooter from '@/components/landing/SiteFooter';
import SiteHeader from '@/components/landing/SiteHeader';
import LandingFaq from '@/components/landing/LandingFaq';

const stats = [
  { label: 'Çok kiracılı mimari', value: 'İzole veri', hint: 'Her şirket kendi alanında' },
  { label: 'Rol tabanlı erişim', value: 'Net yetkiler', hint: 'Yönetici ve kullanıcı panelleri' },
  { label: 'Web tabanlı', value: '7/24 erişim', hint: 'Tarayıcıdan, ek kurulum yok' },
  { label: 'Entegrasyon', value: 'REST API', hint: 'Harici sistemlere açık yapı' },
];

const kesfet = [
  {
    title: 'Kullanıcı dostu arayüz',
    desc: 'Net menüler, tutarlı ekranlar ve rolünüze göre şekillenen akışlarla günlük işleri hızlandırın.',
    icon: Monitor,
  },
  {
    title: 'Operasyon görünürlüğü',
    desc: 'Özet paneller ve listelerle süreçlerinizi takip edin; karar vericiler için okunaklı özetler.',
    icon: BarChart3,
  },
  {
    title: 'Mobil uyumlu kullanım',
    desc: 'Tablet ve telefondan erişin; sahada ve ofiste aynı deneyimle devam edin.',
    icon: Smartphone,
  },
];

const moduller = [
  {
    title: 'Çok kiracılı yapı',
    desc: 'Şirketler mantıksal olarak ayrılır; merkezi yönetim, izole operasyon.',
    icon: Layers,
  },
  {
    title: 'Kimlik ve roller',
    desc: 'Kullanıcı ve yetki modeli ile ekip içi sorumlulukları netleştirin.',
    icon: Users,
  },
  {
    title: 'Yönetici araçları',
    desc: 'Onay, tenant ve şirket süreçleri için yönetim paneli.',
    icon: LayoutDashboard,
  },
  {
    title: 'Başvuru akışı',
    desc: 'Şirket kaydı ve onay süreci tek çizgide; güvenli bilgi paylaşımı.',
    icon: Building2,
  },
  {
    title: 'API ve entegrasyon',
    desc: 'REST API ile raporlama, operasyon ve üçüncü parti bağlantılar.',
    icon: Workflow,
  },
  {
    title: 'Güvenlik odaklı',
    desc: 'Oturum, şifre politikası ve kontrollü erişim kanalları.',
    icon: Shield,
  },
];

const neden = [
  {
    title: 'Bulut yaklaşımı',
    desc: 'İnternet olan her yerden erişim; sunucu kurulumu ve ağır lisans yükü olmadan başlayın.',
    icon: Cloud,
  },
  {
    title: 'Veri ayrımı ve güvenlik',
    desc: 'Kiracı bazlı tasarım ve modern web güvenlik pratikleriyle verinizi koruma altına alın.',
    icon: Lock,
  },
  {
    title: 'Süreklilik',
    desc: 'Bulut altyapısında yedekleme ve erişilebilirlik hedefleri işletme sürekliliğini destekler.',
    icon: Server,
  },
  {
    title: 'Güncel platform',
    desc: 'Web uygulaması olarak sürekli iyileştirme ve özellik güncellemelerinden yararlanın.',
    icon: Zap,
  },
];

const adimlar = [
  {
    step: '01',
    title: 'Başvuru ve onay',
    text: 'Şirket bilgilerinizi iletin; ekibimiz hesabınızı oluşturur ve güvenli erişim bilgilerini paylaşır.',
  },
  {
    step: '02',
    title: 'İlk giriş',
    text: 'İlk oturumda şifre politikasına uygun güvenli bir şifre belirlersiniz; sistem kullanıma hazırlanır.',
  },
  {
    step: '03',
    title: 'Ekip ve süreç',
    text: 'Kullanıcıları ekleyin, rolleri tanımlayın ve operasyonları tek platformdan yürütün.',
  },
];

const guvenMaddeler = [
  { icon: Lock, label: 'Şifreleme ve oturum güvenliği' },
  { icon: Shield, label: 'Kiracı bazlı veri ayrımı' },
  { icon: Globe2, label: 'Modern web standartları' },
];

export default function RootPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />

      <main>
        {/* Hero */}
        <section id="hero" className="relative w-full overflow-hidden border-b border-white/10">
            <div className="absolute inset-0 bg-gradient-to-br from-slate-950 via-indigo-950 to-indigo-700" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_70%_-10%,rgba(165,180,252,0.42),transparent)]" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_50%_40%_at_10%_100%,rgba(255,255,255,0.12),transparent)]" />

          <div className="relative mx-auto max-w-[1280px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
            <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
                    <Sparkles className="h-3.5 w-3.5 text-cyan-200" />
                    Yeni nesil bulut ERP deneyimi
                  </span>
                </div>

                <h1 className="mt-6 text-4xl font-bold leading-[1.12] tracking-tight text-white sm:text-5xl lg:text-[3.25rem]">
                  Şirketinizi buluta taşıyın,
                  <span className="block bg-gradient-to-r from-white via-indigo-100 to-indigo-200 bg-clip-text text-transparent">
                    dilediğiniz yerden yönetin
                  </span>
                </h1>

                <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/92 sm:text-xl">
                  RUN ERP; finans, ekip, kullanıcı ve operasyon süreçlerini kurumsal bir çatı altında toplar.
                  Karmaşık yapıları sade ekranlara indirger, güvenli veri modeli ve ölçeklenebilir mimari sunar.
                </p>

                <div className="mt-8 flex flex-wrap gap-3">
                  <Link
                    href="/register"
                    className="inline-flex min-h-[3rem] min-w-[11rem] items-center justify-center gap-2 rounded-[var(--radius-lg)] bg-white px-7 text-base font-semibold text-slate-950 shadow-lg transition hover:bg-slate-100"
                  >
                    Ücretsiz başvuru
                    <ArrowRight className="h-5 w-5" />
                  </Link>
                  <Link
                    href="/login"
                    className="inline-flex min-h-[3rem] min-w-[11rem] items-center justify-center rounded-[var(--radius-lg)] border border-white/35 bg-white/10 px-7 text-base font-semibold text-white backdrop-blur-sm transition hover:bg-white/18"
                  >
                    Giriş yap
                  </Link>
                </div>

                <ul className="mt-10 grid gap-3 sm:grid-cols-2">
                  {[
                    'Çok kiracılı (multi-tenant) yapı',
                    'Başvuru ve onaylı şirket kaydı',
                    'Yönetici ve kullanıcı panelleri',
                    'Mobil uyumlu, hızlı arayüz',
                  ].map((t) => (
                    <li
                      key={t}
                      className="flex items-center gap-3 rounded-xl border border-white/18 bg-white/8 px-4 py-3 text-sm font-medium text-white"
                    >
                      <BadgeCheck className="h-5 w-5 shrink-0 text-cyan-200" aria-hidden />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="relative lg:pl-4">
                <div className="rounded-3xl border border-white/20 bg-white/10 p-1 shadow-2xl backdrop-blur-md">
                  <div className="rounded-[1.35rem] bg-slate-950/40 p-6 sm:p-8">
                    <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-5">
                      <BrandLogo light showSubtitle subtitle="Canlı önizleme" />
                      <span className="rounded-full bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-200">
                        Çevrimiçi
                      </span>
                    </div>
                    <div className="mt-6 space-y-4">
                      <div className="h-2.5 w-3/4 rounded-full bg-white/20" />
                      <div className="h-2.5 w-full rounded-full bg-white/12" />
                      <div className="h-2.5 w-5/6 rounded-full bg-white/12" />
                    </div>
                    <div className="mt-8 grid grid-cols-2 gap-4">
                      <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
                        <p className="text-xs font-medium uppercase tracking-wider text-white/65">Özet</p>
                        <p className="mt-2 text-2xl font-bold tabular-nums text-white">—</p>
                        <p className="mt-1 text-xs text-white/70">Panelden beslenen metrikler</p>
                      </div>
                      <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
                        <p className="text-xs font-medium uppercase tracking-wider text-white/65">Oturum</p>
                        <p className="mt-2 text-2xl font-bold tabular-nums text-white">Aktif</p>
                        <p className="mt-1 text-xs text-white/70">Güvenli oturum</p>
                      </div>
                    </div>
                    <p className="mt-6 text-xs leading-relaxed text-white/75">
                      Görseller tanıtım amaçlıdır; gerçek rakamlar panel ve raporlarınızdan üretilir.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Rakamlar / öne çıkanlar */}
        <section id="rakamlar" className="scroll-mt-28 border-b border-slate-200 bg-white py-12 sm:scroll-mt-24 sm:py-14">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <p className="text-center text-sm font-semibold uppercase tracking-wider text-primary">Öne çıkanlar</p>
            <h2 className="mt-2 text-center text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Tek platformda güçlü temeller
            </h2>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {stats.map((s) => (
                <div
                  key={s.label}
                  className="rounded-2xl border border-slate-200 bg-slate-50/80 px-5 py-6 text-center shadow-sm"
                >
                  <p className="text-2xl font-bold tabular-nums text-[#002d62]">{s.value}</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">{s.label}</p>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">{s.hint}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Keşfedin */}
        <section className="border-b border-slate-200 bg-slate-50 py-16 sm:py-20">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">RUN ERP&apos;yi keşfedin</h2>
              <p className="mt-4 text-lg text-slate-600">
                Günlük işlerinizi hızlandıran arayüz, özet görünürlük ve her cihazdan erişim — hepsi web
                standartlarıyla.
              </p>
            </div>
            <div className="mt-12 grid gap-8 md:grid-cols-3">
              {kesfet.map((item) => (
                <div
                  key={item.title}
                  className="rounded-2xl border border-slate-200/90 bg-white p-8 shadow-[var(--shadow-soft)]"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
                    <item.icon className="h-6 w-6" aria-hidden />
                  </div>
                  <h3 className="mt-5 text-xl font-bold text-slate-900">{item.title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Biz kimiz */}
        <section id="hakkimizda" className="scroll-mt-28 border-b border-slate-200 bg-white py-16 sm:scroll-mt-24 sm:py-20">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <div className="grid items-start gap-12 lg:grid-cols-2 lg:gap-16">
              <div>
                <p className="text-sm font-semibold uppercase tracking-wider text-primary">Kurumsal</p>
                <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Biz kimiz?</h2>
                <p className="mt-5 text-lg leading-relaxed text-slate-600">
                  RUN ERP, Türkiye&apos;deki küçük ve orta ölçekli işletmelerin dijital süreçlerini tek merkezde
                  toplaması için geliştirilen bulut tabanlı bir ERP yaklaşımıdır. Amacımız; dağınık tablolar ve
                  kopuk araçlar yerine, ekibinizin aynı dili konuştuğu net bir operasyon katmanı sunmaktır.
                </p>
                <div className="mt-8 space-y-6">
                  <div className="flex gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                      <Target className="h-5 w-5" />
                    </span>
                    <div>
                      <h3 className="font-bold text-slate-900">Misyonumuz</h3>
                      <p className="mt-1 text-sm leading-relaxed text-slate-600">
                        KOBİ&apos;lerin günlük operasyonlarını erişilebilir, güvenilir ve sürdürülebilir bir deneyimle
                        yönetmesine yardımcı olmak.
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                      <Rocket className="h-5 w-5" />
                    </span>
                    <div>
                      <h3 className="font-bold text-slate-900">Vizyonumuz</h3>
                      <p className="mt-1 text-sm leading-relaxed text-slate-600">
                        Kurumsal yazılımın ağır algısını kırmak; hızlı, anlaşılır ve modern arayüzlerle işletmelerin
                        dijital omurgası olmak.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
              <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-br from-[#002d62] via-[#003f86] to-[#0066cc] p-8 text-white shadow-[var(--shadow-card)] sm:p-10">
                <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-cyan-400/20 blur-3xl" />
                <BrandLogo light showSubtitle subtitle="Kurumsal kimlik" />
                <p className="relative mt-8 text-lg font-medium leading-relaxed text-white/95">
                  &quot;Operasyonu sadeleştiren, güveni ön planda tutan ve ekibinizle birlikte büyüyen bir
                  platform.&quot;
                </p>
                <ul className="relative mt-8 space-y-3 text-sm text-white/90">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-cyan-200" />
                    Şeffaf başvuru ve onay süreci
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-cyan-200" />
                    Kiracı odaklı ürün geliştirme
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-cyan-200" />
                    Türkiye&apos;de KOBİ&apos;lere yakın dil
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Genel çözümler / modüller */}
        <section id="cozumler" className="scroll-mt-28 border-b border-slate-200 bg-slate-50 py-16 sm:scroll-mt-24 sm:py-20">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-semibold uppercase tracking-wider text-primary">Ürün</p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Genel çözümler</h2>
              <p className="mt-4 text-lg text-slate-600">
                İhtiyacınıza göre derinleşebilen modüler yapı; kullanıcı, rol ve operasyon odaklı özellikler.
              </p>
            </div>
            <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {moduller.map((m) => (
                <Card key={m.title} className="border-slate-200/90 p-7 shadow-sm transition hover:border-primary/25 hover:shadow-md">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary">
                    <m.icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-lg font-bold text-slate-900">{m.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{m.desc}</p>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Neden RUN ERP */}
        <section id="neden" className="scroll-mt-28 border-b border-slate-200 bg-white py-16 sm:scroll-mt-24 sm:py-20">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Neden RUN ERP?</h2>
              <p className="mt-4 text-lg text-slate-600">
                Bulut modelinin getirdiği erişilebilirlik ve merkezi güncellemelerle işinize odaklanın.
              </p>
            </div>
            <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {neden.map((n) => (
                <div key={n.title} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-6">
                  <n.icon className="h-8 w-8 text-primary" aria-hidden />
                  <h3 className="mt-4 font-bold text-slate-900">{n.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{n.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Nasıl çalışır */}
        <section id="nasil-calisir" className="scroll-mt-28 border-b border-slate-200 bg-slate-50 py-16 sm:scroll-mt-24 sm:py-20">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-semibold uppercase tracking-wider text-primary">Süreç</p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Nasıl başlarım?</h2>
              <p className="mt-4 text-lg text-slate-600">Başvurudan günlük kullanıma kadar üç adımda özet.</p>
            </div>
            <div className="mt-12 grid gap-8 lg:grid-cols-3">
              {adimlar.map((a) => (
                <div
                  key={a.step}
                  className="relative rounded-2xl border border-slate-200 bg-white p-8 pt-11 shadow-sm"
                >
                  <span className="absolute left-8 top-0 inline-flex -translate-y-1/2 rounded-full bg-[#002d62] px-3 py-1 text-xs font-bold text-white">
                    {a.step}
                  </span>
                  <h3 className="text-xl font-bold text-slate-900">{a.title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">{a.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Güven */}
        <section id="guven" className="scroll-mt-28 border-b border-slate-200 bg-white py-16 sm:scroll-mt-24 sm:py-20">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <div className="grid gap-12 lg:grid-cols-2 lg:items-center">
              <div>
                <p className="text-sm font-semibold uppercase tracking-wider text-primary">Güven</p>
                <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                  Güvenli altyapı, net sınırlar
                </h2>
                <p className="mt-4 text-lg leading-relaxed text-slate-600">
                  Çok kiracılı mimaride her şirketin verisi mantıksal olarak ayrılır. Yönetim ve güvenlik kontrolleri
                  kurumsal uygulama pratiklerine uygun şekilde kurgulanır.
                </p>
                <ul className="mt-8 space-y-4">
                  {guvenMaddeler.map((g) => (
                    <li key={g.label} className="flex items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                        <g.icon className="h-4 w-4" />
                      </span>
                      <span className="pt-2 text-sm font-medium text-slate-800">{g.label}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Card className="border-slate-200 p-8 sm:p-10">
                <p className="text-sm font-semibold text-primary">Bilgi</p>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">
                  Bu sayfadaki içerikler tanıtım amaçlı özet niteliğindedir. Canlı ortamda özellik seti ve
                  lisanslama ihtiyaçlarınıza göre yapılandırma yapılır. Teknik detay veya demo için bizimle
                  iletişime geçebilirsiniz.
                </p>
                <div className="mt-6 flex flex-wrap gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    Kiracı izolasyonu
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    API dokümantasyonu
                  </span>
                </div>
              </Card>
            </div>
          </div>
        </section>

        {/* SSS */}
        <section id="sss" className="scroll-mt-28 border-b border-slate-200 bg-slate-50 py-16 sm:scroll-mt-24 sm:py-20">
          <div className="mx-auto max-w-[720px] px-4 sm:px-6 lg:px-8">
            <div className="text-center">
              <p className="text-sm font-semibold uppercase tracking-wider text-primary">SSS</p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                Sıkça sorulan sorular
              </h2>
              <p className="mt-4 text-slate-600">Merak ettiklerinize kısa yanıtlar.</p>
            </div>
            <div className="mt-10">
              <LandingFaq />
            </div>
          </div>
        </section>

        {/* İletişim */}
        <section id="iletisim" className="scroll-mt-28 bg-white py-16 sm:scroll-mt-24 sm:py-20">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-8 shadow-[var(--shadow-soft)] sm:p-12 lg:flex lg:items-center lg:justify-between lg:gap-10">
              <div className="max-w-xl">
                <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Bizimle iletişime geçin</h2>
                <p className="mt-3 text-slate-600">
                  Demo, teknik soru veya şirket başvurusu için formu kullanın; ekibimiz süreci sizinle birlikte
                  planlar.
                </p>
              </div>
              <div className="mt-8 flex shrink-0 flex-wrap gap-3 lg:mt-0">
                <Link
                  href="/register"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#002d62] to-[#0066cc] px-8 py-3.5 text-base font-semibold text-white shadow-md transition hover:brightness-105"
                >
                  Başvuru formu
                  <ArrowRight className="h-5 w-5" />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex items-center justify-center rounded-xl border-2 border-slate-200 bg-white px-6 py-3.5 text-base font-semibold text-slate-800 transition hover:border-primary/30 hover:bg-slate-50"
                >
                  Zaten müşteriyim
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Alt CTA */}
        <section className="bg-gradient-to-r from-[#002d62] to-[#0066cc] py-14 sm:py-16">
          <div className="mx-auto flex max-w-[1280px] flex-col items-center justify-between gap-8 px-4 text-center sm:flex-row sm:px-6 sm:text-left lg:px-8">
            <div className="max-w-xl">
              <h2 className="text-2xl font-bold text-white sm:text-3xl">Hemen keşfedin</h2>
              <p className="mt-2 text-lg text-white/90">
                Ekibinizle birlikte platformu deneyimleyin; başvuru veya giriş ile süreci başlatın.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-3 sm:justify-end">
              <Link
                href="/register"
                className="inline-flex items-center justify-center rounded-xl bg-white px-8 py-3.5 text-base font-semibold text-[#002d62] shadow-lg transition hover:bg-slate-100"
              >
                Ücretsiz başvuru
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center justify-center rounded-xl border-2 border-white/50 px-8 py-3.5 text-base font-semibold text-white transition hover:bg-white/10"
              >
                Giriş yap
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
