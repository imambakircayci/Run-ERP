'use client';

import { useState, useRef, useEffect, FormEvent } from 'react';
import { useAdminStore } from '../store/adminStore';
import { ShieldAlert, X, Loader2 } from 'lucide-react';

export function StepUpModal() {
  const stepUpRequest = useAdminStore((s) => s.stepUpRequest);
  const resolveStepUp = useAdminStore((s) => s.resolveStepUp);
  const rejectStepUp = useAdminStore((s) => s.rejectStepUp);

  const [code, setCode] = useState(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Modal kapandığında state'leri sıfırla
  useEffect(() => {
    if (!stepUpRequest) {
      setCode(['', '', '', '', '', '']);
      setLoading(false);
    }
  }, [stepUpRequest]);

  if (!stepUpRequest) return null;

  const handleClose = () => {
    rejectStepUp(new Error('Step-up iptal edildi'));
  };

  const handleChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    
    const newCode = [...code];
    // Sadece son girilen rakamı al
    newCode[index] = value.substring(value.length - 1);
    setCode(newCode);

    // Sonraki inputa geç
    if (value && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !code[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (pasted) {
      const newCode = [...code];
      for (let i = 0; i < pasted.length; i++) {
        newCode[i] = pasted[i];
      }
      setCode(newCode);
      if (pasted.length < 6) {
        inputRefs.current[pasted.length]?.focus();
      } else {
        inputRefs.current[5]?.focus();
      }
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const fullCode = code.join('');
    if (fullCode.length !== 6) return;
    
    setLoading(true);
    // withStepUp promise'ini resolve et, o arkada adminStepUp'ı çağırıp asıl işlemi deneyecek
    resolveStepUp(fullCode);
    // Loading state'ini asıl işlem bitene kadar açık tutmak zor ama modal kapanacak zaten resolve olunca.
    // Başarısız olursa catch'e düşüp reject edilir, tekrar tetiklenir veya modal kapatılır.
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div 
        className="relative mx-4 w-full max-w-[400px] overflow-hidden rounded-[20px] bg-white shadow-2xl"
        style={{ animation: 'slideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1)' }}
      >
        <button 
          onClick={handleClose}
          className="absolute right-4 top-4 rounded-full p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex flex-col items-center px-8 pb-8 pt-10 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-blue-600">
            <ShieldAlert className="h-7 w-7" />
          </div>
          
          <h2 className="mb-2 text-xl font-bold text-gray-900">Ek Doğrulama Gerekli</h2>
          <p className="mb-8 text-sm text-gray-500">
            {/* Metin işleme göre değişir: step-up yalnız yedeklemede değil, tablo yazma,
                şirket/admin yönetimi ve destek oturumu açmada da istenir. Sabit
                "Yedekleme/Geri Yükleme" ifadesi diğer akışlarda yanıltıcıydı. */}
            {stepUpRequest.actionLabel
              ? `"${stepUpRequest.actionLabel}" işlemi kritik olduğu için ek doğrulama (step-up) gerekiyor.`
              : 'Gerçekleştirmek istediğiniz işlem kritik olduğu için ek doğrulama (step-up) gerekiyor.'}{' '}
            Lütfen Authenticator uygulamanızdaki 6 haneli kodu girin.
          </p>

          <form onSubmit={handleSubmit} className="w-full">
            <div className="mb-8 flex justify-center gap-2 sm:gap-3">
              {code.map((digit, i) => (
                <input
                  key={i}
                  ref={(el) => { inputRefs.current[i] = el; }}
                  type="text"
                  inputMode="numeric"
                  pattern="\d*"
                  maxLength={1}
                  value={digit}
                  onChange={(e) => handleChange(i, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(i, e)}
                  onPaste={handlePaste}
                  autoFocus={i === 0}
                  className="h-12 w-10 sm:h-14 sm:w-12 rounded-[12px] border-2 border-gray-200 bg-gray-50 text-center text-xl font-bold text-gray-900 outline-none transition-all focus:border-blue-500 focus:bg-white"
                />
              ))}
            </div>

            <button
              type="submit"
              disabled={loading || code.join('').length !== 6}
              className="flex w-full items-center justify-center gap-2 rounded-[12px] bg-blue-600 px-4 py-3.5 text-sm font-semibold text-white transition-all hover:bg-blue-700 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Doğrulanıyor...
                </>
              ) : (
                'Doğrula ve İşleme Devam Et'
              )}
            </button>
          </form>
        </div>
      </div>
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}} />
    </div>
  );
}
