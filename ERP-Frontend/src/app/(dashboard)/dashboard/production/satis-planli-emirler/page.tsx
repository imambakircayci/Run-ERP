import { redirect } from 'next/navigation';

/** Eski URL — menü artık /dashboard/production/uretim-planlama kullanır. */
export default function LegacySatisPlanliEmirlerRedirect() {
  redirect('/dashboard/production/uretim-planlama');
}
