'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { Bot, MessageCircle, Send, Sparkles, X } from 'lucide-react';
import { cn } from '@/utils/cn';

type ChatMessage = {
  id: string;
  role: 'assistant' | 'user';
  text: string;
};

type FaqEntry = {
  question: string;
  answer: string;
  keywords: string[];
};

const FAQ_ENTRIES: FaqEntry[] = [
  {
    question: 'Cari kartı nasıl oluşturulur?',
    answer:
      'Cari > Cari listesi ekranından "Yeni cari ekle" butonunu kullanın. Kimlik, rol ve adres alanlarını doldurduktan sonra kaydedebilirsiniz.',
    keywords: ['cari', 'müşteri', 'satıcı', 'partner', 'kart'],
  },
  {
    question: 'Stok bakiyelerini nereden görürüm?',
    answer:
      'Stok > Bakiyeler ekranında malzeme, depo, eldeki, rezerve ve kullanılabilir miktarları görebilirsiniz.',
    keywords: ['stok', 'bakiye', 'depo', 'malzeme', 'miktar'],
  },
  {
    question: 'Satınalma talebi nasıl açılır?',
    answer:
      'Satınalma modülünde Talep ekranına girip "Yeni talep" akışını başlatın. Onay sonrası sipariş ve mal kabul adımlarına geçebilirsiniz.',
    keywords: ['satınalma', 'talep', 'sipariş', 'mal kabul', 'tedarik'],
  },
  {
    question: 'Şifre veya güvenlik ayarları nerede?',
    answer:
      'Ayarlar > Güvenlik ekranından şifre, doğrulama ve hesap güvenliği adımlarını yönetebilirsiniz.',
    keywords: ['şifre', 'güvenlik', 'ayar', 'otp', 'doğrulama'],
  },
];

function findFaqAnswer(input: string): string {
  const normalized = input.trim().toLocaleLowerCase('tr-TR');
  if (!normalized) return 'Size nasıl yardımcı olabilirim?';

  const hit = FAQ_ENTRIES.find((entry) => {
    const haystack = `${entry.question} ${entry.keywords.join(' ')}`.toLocaleLowerCase('tr-TR');
    return normalized.split(/\s+/).some((token) => token.length > 2 && haystack.includes(token));
  });

  if (hit) return hit.answer;
  return 'Bu konuda henüz eğitilmiş bir yanıtım yok. Sorunuzu not edebilirsiniz; ileride RUN ERP yardım veritabanına bağlandığımda daha net cevap vereceğim.';
}

export default function AppChatbot() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Merhaba, ben RUN ERP yardım asistanı. Şimdilik temel modül sorularını yanıtlayabiliyorum.',
    },
  ]);

  const suggestions = useMemo(() => FAQ_ENTRIES.slice(0, 3), []);

  function askQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: 'user', text: trimmed },
      { id: crypto.randomUUID(), role: 'assistant', text: findFaqAnswer(trimmed) },
    ]);
    setInput('');
    setOpen(true);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    askQuestion(input);
  }

  return (
    <div className="fixed bottom-5 right-5 z-40">
      {open ? (
        <section
          className="mb-3 flex h-[520px] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-[var(--radius-xl)] border border-border bg-white shadow-lg"
          aria-label="RUN ERP yardım asistanı"
        >
          <header className="flex items-center justify-between border-b border-border bg-slate-50 px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)] bg-primary-soft text-primary">
                <Bot className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-semibold text-text-heading">RUN ERP Asistan</p>
                <p className="text-xs text-text-muted">FAQ tabanlı ön sürüm</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-[var(--radius-md)] p-2 text-text-muted hover:bg-slate-100 hover:text-text-heading"
              aria-label="Chatbot'u kapat"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((message) => (
              <div
                key={message.id}
                className={cn('flex', message.role === 'user' ? 'justify-end' : 'justify-start')}
              >
                <div
                  className={cn(
                    'max-w-[82%] rounded-[var(--radius-lg)] px-3 py-2 text-sm leading-6',
                    message.role === 'user'
                      ? 'bg-primary text-white'
                      : 'border border-border bg-slate-50 text-text-body',
                  )}
                >
                  {message.text}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-border p-3">
            <div className="mb-3 flex flex-wrap gap-2">
              {suggestions.map((entry) => (
                <button
                  key={entry.question}
                  type="button"
                  onClick={() => askQuestion(entry.question)}
                  className="rounded-full border border-border bg-white px-3 py-1 text-xs font-medium text-text-body hover:bg-primary-soft hover:text-primary"
                >
                  {entry.question}
                </button>
              ))}
            </div>
            <form onSubmit={handleSubmit} className="flex items-center gap-2">
              <input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Sorunuzu yazın..."
                className="h-10 min-w-0 flex-1 rounded-[var(--radius-md)] border border-border bg-slate-100 px-3 text-sm text-text-heading outline-none placeholder:text-text-muted focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/12"
                aria-label="Chatbot soru alanı"
              />
              <button
                type="submit"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-primary text-white shadow-sm hover:bg-primary-hover"
                aria-label="Gönder"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </section>
      ) : null}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="ml-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-primary-hover"
        aria-label="RUN ERP asistanını aç"
      >
        {open ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
        <Sparkles className="absolute -right-0.5 -top-0.5 h-5 w-5 rounded-full bg-white p-0.5 text-primary shadow-sm" />
      </button>
    </div>
  );
}
