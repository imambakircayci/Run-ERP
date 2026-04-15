'use client';

import { useCallback, useMemo, useState } from 'react';
import { RefreshCw, Settings } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getMe } from '@/features/auth/services/userApi';
import { useAuthStore } from '@/features/auth/store/authStore';
import SectionShortcutGrid from '@/features/ui-layout/components/SectionShortcutGrid';
import {
  SETTINGS_HUB_SECTION_KEY,
  buildSettingsHubShortcutCandidates,
} from '@/features/ui-layout/shortcutCandidates';

export default function SettingsPage() {
  const setUser = useAuthStore((s) => s.setUser);
  const loadCatalog = useAuthorizationStore((s) => s.loadCatalog);
  const catalogRoutes = useAuthorizationStore((s) => s.catalog?.routes);
  const { hasAllPermissions, hasAnyPermission } = usePermissions();
  const [loading, setLoading] = useState(false);

  const candidates = useMemo(
    () =>
      buildSettingsHubShortcutCandidates(catalogRoutes, hasAllPermissions, hasAnyPermission),
    [catalogRoutes, hasAllPermissions, hasAnyPermission],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [me] = await Promise.all([getMe(), loadCatalog(true)]);
      setUser(me);
    } finally {
      setLoading(false);
    }
  }, [setUser, loadCatalog]);

  return (
    <div className="max-w-5xl space-y-6">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/78">
              <Settings className="h-3.5 w-3.5" />
              Ayarlar
            </div>
            <h1 className="text-2xl font-semibold">Ayarlar</h1>
            <p className="max-w-2xl text-sm font-medium text-white/88">
              Lisans, güvenlik ve kullanıcı yönetimi bağlantılarına buradan ulaşın. Yenile, profil ve yetki
              bilgilerinizi günceller.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="border-white/25 bg-white/15 text-white hover:bg-white/25"
            onClick={() => void refresh()}
            disabled={loading}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Yenile
          </Button>
        </div>
      </div>

      <SectionShortcutGrid
        sectionKey={SETTINGS_HUB_SECTION_KEY}
        heading="Uygulama kısayolları"
        description="Ayarlar kapsamındaki ekranlar; sıra ve görünürlüğü ihtiyacınıza göre düzenleyebilirsiniz."
        candidates={candidates}
      />

      <Card className="rounded-[1.6rem]">
        <p className="text-sm text-text-body">
          Kullanıcı ve lisans süreçlerine <span className="font-semibold text-text-heading">Lisans yönetimi</span>{' '}
          üzerinden de erişebilirsiniz. Şirket tercihleri bu bölümde bir araya getirilmektedir.
        </p>
      </Card>
    </div>
  );
}
