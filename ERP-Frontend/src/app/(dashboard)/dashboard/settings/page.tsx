'use client';

import { Settings } from 'lucide-react';
import Card from '@/components/ui/Card';

export default function SettingsPage() {
  return (
    <div className="max-w-4xl space-y-6">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/78">
            <Settings className="h-3.5 w-3.5" />
            Ayarlar
          </div>
          <h1 className="text-2xl font-semibold">Ayarlar</h1>
        </div>
      </div>

      <Card className="rounded-[1.6rem] min-h-[320px]" />
    </div>
  );
}
