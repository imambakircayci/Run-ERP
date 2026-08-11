import { adminStepUp } from './adminApi';
import { useAdminStore } from '../store/adminStore';

/** Backend hassas işlem için step-up (yeniden TOTP) istedi mi? */
export function isStepUpRequired(err: unknown): boolean {
  const e = err as { response?: { status?: number; data?: { error_code?: string } } };
  return e?.response?.status === 403 && e?.response?.data?.error_code === 'STEP_UP_REQUIRED';
}

/**
 * Bir admin işlemini çalıştırır; backend STEP_UP_REQUIRED derse authenticator kodu
 * ister, step-up yapar ve işlemi bir kez daha dener. Step-up penceresi açıldığından
 * aynı toplu işlemdeki sonraki çağrılar kodu tekrar sormaz.
 */
export async function withStepUp<T>(
  action: () => Promise<T>,
  /** Kullanıcıya "hangi işlem için kod istiyoruz" diye gösterilir. */
  actionLabel?: string,
): Promise<T> {
  try {
    return await action();
  } catch (err) {
    if (!isStepUpRequired(err)) throw err;
    const token = useAdminStore.getState().token;
    if (!token) throw err;

    // Açık bir step-up request varsa bekle (aynı anda çift prompt açılmasın)
    const code = await useAdminStore.getState().triggerStepUp(actionLabel);
    if (!code || !code.trim()) throw new Error('Step-up iptal edildi');
    
    await adminStepUp(token, code.trim());
    return action();
  }
}
