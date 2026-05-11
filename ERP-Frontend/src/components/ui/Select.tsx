import { forwardRef, type SelectHTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
}

const Select = forwardRef<HTMLSelectElement, SelectProps>(({ className, label, error, id, children, ...props }, ref) => {
  const selectId = id || label?.toLowerCase().replace(/\s+/g, '-');

  return (
    <div className="space-y-1.5">
      {label ? (
        <label htmlFor={selectId} className="block text-xs font-medium tracking-[0.02em] text-text-body">
          {label}
        </label>
      ) : null}
      <select
        ref={ref}
        id={selectId}
        className={cn(
          'h-10 w-full rounded-[var(--radius-md)] border bg-slate-100 px-3 text-sm text-text-heading',
          'focus:border-primary focus:bg-white focus:outline-none focus:ring-4 focus:ring-primary/12',
          error ? 'border-error focus:border-error focus:ring-error/30' : 'border-border',
          className,
        )}
        aria-invalid={!!error}
        aria-describedby={error ? `${selectId}-error` : undefined}
        {...props}
      >
        {children}
      </select>
      {error ? (
        <p id={`${selectId}-error`} className="text-xs text-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
});

Select.displayName = 'Select';
export default Select;
