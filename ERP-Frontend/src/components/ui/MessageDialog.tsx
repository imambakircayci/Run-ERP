'use client';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';

interface MessageDialogProps {
  open: boolean;
  title: string;
  description: string;
  buttonLabel?: string;
  onClose: () => void;
}

/** Tek aksiyonlu bilgi / başarı penceresi (popup). */
export default function MessageDialog({
  open,
  title,
  description,
  buttonLabel = 'Tamam',
  onClose,
}: MessageDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <Card
        className="w-full max-w-md rounded-[1.6rem] border border-border/80 bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="message-dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-4">
          <div>
            <h2 id="message-dialog-title" className="text-lg font-semibold text-text-heading">
              {title}
            </h2>
            <p className="mt-2 text-sm leading-6 text-text-body whitespace-pre-wrap">{description}</p>
          </div>
          <div className="flex justify-end">
            <Button type="button" onClick={onClose}>
              {buttonLabel}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
