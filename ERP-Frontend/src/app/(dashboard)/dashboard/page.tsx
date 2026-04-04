'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BriefcaseBusiness,
  ContactRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCog,
  Users,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { useAuthStore } from '@/features/auth/store/authStore';
import { getUsers } from '@/features/users/services/userApi';
import { getPartners } from '@/features/partners/services/partnerApi';

type DashboardSummary = {
  totalUsers: number | null;
  activeUsers: number | null;
  activePartners: number | null;
  passivePartners: number | null;
};

export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<DashboardSummary>({
    totalUsers: null,
    activeUsers: null,
    activePartners: null,
    passivePartners: null,
  });

  const loadDashboard = useCallback(async () => {
    setLoading(true);

    const [usersResult, partnersResult] = await Promise.allSettled([getUsers(), getPartners()]);

    setSummary({
      totalUsers:
        usersResult.status === 'fulfilled' ? usersResult.value.length : null,
      activeUsers:
        usersResult.status === 'fulfilled'
          ? usersResult.value.filter((item) => item.is_active).length
          : null,
      activePartners:
        partnersResult.status === 'fulfilled'
          ? partnersResult.value.filter((item) => item.status === 'ACTIVE').length
          : null,
      passivePartners:
        partnersResult.status === 'fulfilled'
          ? partnersResult.value.filter((item) => item.status === 'PASSIVE').length
          : null,
    });

    setLoading(false);
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const statCards = useMemo(
    () => [
      {
        label: 'Toplam kullanıcı',
        value: summary.totalUsers,
        icon: Users,
        color: 'bg-primary-soft text-primary',
      },
      {
        label: 'Aktif kullanıcı',
        value: summary.activeUsers,
        icon: UserCog,
        color: 'bg-emerald-50 text-emerald-700',
      },
      {
        label: 'Aktif cari',
        value: summary.activePartners,
        icon: BriefcaseBusiness,
        color: 'bg-amber-50 text-amber-700',
      },
      {
        label: 'Pasif cari',
        value: summary.passivePartners,
        icon: ContactRound,
        color: 'bg-slate-100 text-slate-700',
      },
    ],
    [summary],
  );

  const recommendations = useMemo(() => {
    const items: string[] = [];

    if (summary.totalUsers !== null && summary.totalUsers <= 1) {
      items.push('Operasyon yükünü paylaşmak için ekibinize yeni kullanıcı ekleyin.');
    }
    if (summary.activePartners !== null && summary.activePartners === 0) {
      items.push('İlk aktif cari kaydınızı açarak müşteri ve tedarikçi akışını başlatın.');
    }
    if (summary.passivePartners !== null && summary.passivePartners > 0) {
      items.push(
        `${summary.passivePartners} pasif cari kaydını kontrol edip tekrar kullanıma almanız gerekebilir.`,
      );
    }
    if (items.length === 0) {
      items.push('Kullanıcı ve cari kayıtlarınız düzenli görünüyor. Güncel veri girişine devam edin.');
      items.push('Yeni kayıt açmadan önce mevcut cari ve kullanıcı listesini gözden geçirin.');
    }

    return items;
  }, [summary]);

  return (
    <div className="max-w-7xl space-y-8">
      <section className="page-banner rounded-[2rem] p-6 text-white sm:p-8">
        <div className="relative z-10 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/16 bg-white/10 px-3 py-1 text-xs font-medium text-white/80">
              <Sparkles className="h-3.5 w-3.5" />
              Operasyon kontrol paneli
            </span>
            <div>
              <h1 className="text-3xl font-semibold tracking-tight">
                Hoş geldiniz{user ? `, ${user.full_name}` : ''}
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-white/82 sm:text-base">
                Kullanıcı erişimlerini, cari kayıtlarını ve günlük operasyon hazırlığını tek ekrandan
                takip edebileceğiniz sade bir yönetim alanı.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-[1.5rem] border border-white/14 bg-white/10 p-5 backdrop-blur">
              <p className="text-xs uppercase tracking-[0.2em] text-white/58">Hesap sahibi</p>
              <p className="mt-3 text-xl font-semibold">{user?.full_name ?? 'Yetkili kullanıcı'}</p>
              <p className="mt-2 text-sm text-white/76">
                Kullanıcı ve cari kayıtlarını yönetmek için bu paneli kullanabilirsiniz.
              </p>
            </div>
            <div className="rounded-[1.5rem] border border-white/14 bg-white/10 p-5 backdrop-blur">
              <div className="flex items-center gap-2 text-white/78">
                <ShieldCheck className="h-4 w-4 text-primary-glow" />
                Güncel durum
              </div>
              <p className="mt-3 text-xl font-semibold">
                {loading ? 'Veri hazırlanıyor' : 'Özet veriler yüklendi'}
              </p>
              <p className="mt-2 text-sm text-white/76">
                Kullanıcı ve cari modüllerinden alınan canlı sayılarla ekran güncellenir.
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="flex items-center justify-end">
        <Button type="button" variant="secondary" onClick={() => void loadDashboard()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((stat) => (
          <Card key={stat.label} className="metric-card flex items-center gap-4 rounded-[1.6rem]">
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${stat.color}`}>
              <stat.icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm text-text-body">{stat.label}</p>
              <p className="text-2xl font-bold text-text-heading">
                {loading ? '…' : stat.value ?? '—'}
              </p>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
        <Card className="rounded-[1.6rem]">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-text-heading">Günlük öncelikler</h2>
              <p className="mt-1 text-sm text-text-body">
                Sistemdeki mevcut kullanıcı ve cari kayıtlarına göre hazırlanmış öneriler.
              </p>
            </div>
            <span className="rounded-2xl bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">
              Canlı özet
            </span>
          </div>

          <div className="space-y-3">
            {recommendations.map((item) => (
              <div
                key={item}
                className="rounded-[1.3rem] border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm text-text-body"
              >
                {item}
              </div>
            ))}
          </div>
        </Card>

        <Card className="rounded-[1.6rem]">
          <div className="mb-5">
            <h2 className="text-lg font-semibold text-text-heading">Hızlı işlemler</h2>
            <p className="mt-1 text-sm text-text-body">
              Gün içinde en sık kullanılan yönetim adımlarına buradan ulaşın.
            </p>
          </div>

          <div className="space-y-3">
            <Link
              href="/dashboard/users"
              className="flex items-center justify-between rounded-[1.3rem] border border-border bg-white px-4 py-4 transition hover:border-primary/20 hover:bg-primary-soft/20"
            >
              <div>
                <p className="font-semibold text-text-heading">Kullanıcıları yönet</p>
                <p className="mt-1 text-sm text-text-body">Yeni kullanıcı ekleyin veya erişimleri gözden geçirin.</p>
              </div>
              <ArrowRight className="h-4 w-4 text-primary" />
            </Link>

            <Link
              href="/dashboard/cari/liste"
              className="flex items-center justify-between rounded-[1.3rem] border border-border bg-white px-4 py-4 transition hover:border-primary/20 hover:bg-primary-soft/20"
            >
              <div>
                <p className="font-semibold text-text-heading">Cari listesini aç</p>
                <p className="mt-1 text-sm text-text-body">Aktif ve pasif kayıtları toplu şekilde kontrol edin.</p>
              </div>
              <ArrowRight className="h-4 w-4 text-primary" />
            </Link>

            <Link
              href="/dashboard/cari/yeni"
              className="flex items-center justify-between rounded-[1.3rem] border border-border bg-white px-4 py-4 transition hover:border-primary/20 hover:bg-primary-soft/20"
            >
              <div>
                <p className="font-semibold text-text-heading">Yeni cari oluştur</p>
                <p className="mt-1 text-sm text-text-body">Müşteri veya tedarikçi kartını hızlıca sisteme ekleyin.</p>
              </div>
              <ArrowRight className="h-4 w-4 text-primary" />
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
