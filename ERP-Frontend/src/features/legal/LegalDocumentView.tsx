import Link from 'next/link';
import { ArrowLeft, FileText, Info } from 'lucide-react';
import { LEGAL_DOCUMENT_VERSION, type LegalDocument } from './legalDocuments';

export default function LegalDocumentView({ doc }: { doc: LegalDocument }) {
  return (
    <main className="min-h-screen bg-background px-4 py-8 sm:px-6">
      <article className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <Link
          href="/register"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary transition hover:text-primary-hover"
        >
          <ArrowLeft className="h-4 w-4" />
          Kayıt ekranına dön
        </Link>

        <div className="mt-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <FileText className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              {doc.title}
            </h1>
            <p className="text-xs text-slate-500">
              Sürüm {LEGAL_DOCUMENT_VERSION} · Bilgilendirme amaçlı metindir
            </p>
          </div>
        </div>

        <div className="mt-5 flex items-start gap-2 rounded-xl border border-amber-300/60 bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-800">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Bu metin bir taslaktır. Yürürlüğe girmeden önce bir hukuk danışmanı tarafından gözden
            geçirilmeli ve [köşeli parantez] içindeki alanlar kuruma özgü bilgilerle doldurulmalıdır.
          </span>
        </div>

        <p className="mt-5 text-sm leading-7 text-slate-700">{doc.intro}</p>

        <div className="mt-6 space-y-6">
          {doc.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-sm font-semibold text-slate-900">{section.heading}</h2>
              {section.paragraphs?.map((p, i) => (
                <p key={i} className="mt-2 text-sm leading-7 text-slate-700">
                  {p}
                </p>
              ))}
              {section.items ? (
                <ul className="mt-2 space-y-1.5">
                  {section.items.map((item, i) => (
                    <li key={i} className="flex gap-2 text-sm leading-7 text-slate-700">
                      <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>
      </article>
    </main>
  );
}
