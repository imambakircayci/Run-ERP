import { forwardRef, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, label, error, id, ...props }, ref) => {
  const textareaId = id || label?.toLowerCase().replace(/\s+/g, '-');

  return (
    <div className="space-y-1.5">
      {label ? (
        <label htmlFor={textareaId} className="block text-xs font-medium tracking-[0.02em] text-text-body">
          {label}
        </label>
      ) : null}
      <textarea
        ref={ref}
        id={textareaId}
        className={cn(
          'min-h-24 w-full rounded-[var(--radius-md)] border bg-slate-100 px-3 py-2 text-sm text-text-heading placeholder:text-text-muted',
          'focus:border-primary focus:bg-white focus:outline-none focus:ring-4 focus:ring-primary/12',
          error ? 'border-error focus:border-error focus:ring-error/30' : 'border-border',
          className,
        )}
        aria-invalid={!!error}
        aria-describedby={error ? `${textareaId}-error` : undefined}
        {...props}
      />
      {error ? (
        <p id={`${textareaId}-error`} className="text-xs text-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
});

Textarea.displayName = 'Textarea';
export default Textarea;
