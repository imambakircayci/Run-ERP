'use client';

import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { cn } from '@/utils/cn';

type ConfirmDialogTone = 'primary' | 'danger';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  children?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmDialogTone;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel = 'Onayla',
  cancelLabel = 'Vazgeç',
  tone = 'primary',
  loading = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm">
      <Card
        className="w-full max-w-md rounded-[1.6rem] border border-border/80 bg-white"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
      >
        <div className="space-y-3">
          <div>
            <h2 id="confirm-dialog-title" className="text-lg font-semibold text-text-heading">
              {title}
            </h2>
            <p className="mt-2 text-sm leading-6 text-text-body">{description}</p>
          </div>

          {children}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
              {cancelLabel}
            </Button>
            <Button
              type="button"
              onClick={onConfirm}
              loading={loading}
              className={cn(
                tone === 'danger' &&
                  'bg-gradient-to-r from-error to-rose-600 text-white shadow-[0_16px_35px_rgba(220,38,38,0.24)] hover:shadow-[0_20px_45px_rgba(220,38,38,0.34)]',
              )}
            >
              {confirmLabel}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
