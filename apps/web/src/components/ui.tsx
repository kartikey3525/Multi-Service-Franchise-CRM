import {
  cloneElement,
  isValidElement,
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import './ui.css';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  Readonly<{ tone?: 'primary' | 'quiet' | 'danger' }>;
export function Button({
  tone = 'primary',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return <button className={`ui-button ui-button--${tone} ${className}`} type={type} {...props} />;
}
export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`ui-input ${props.className ?? ''}`} {...props} />;
}
export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`ui-select ${props.className ?? ''}`} {...props} />;
}
export function Card({
  children,
  className = '',
}: Readonly<{ children: ReactNode; className?: string }>) {
  return <section className={`ui-card ${className}`}>{children}</section>;
}
export function Badge({
  children,
  tone = 'neutral',
}: Readonly<{ children: ReactNode; tone?: 'neutral' | 'success' | 'review' | 'danger' }>) {
  return <span className={`ui-badge ui-badge--${tone}`}>{children}</span>;
}
export function EmptyState({
  title,
  description,
  action,
}: Readonly<{ title: string; description: string; action?: ReactNode }>) {
  return (
    <section className="ui-empty" aria-labelledby="ui-empty-title">
      <span className="ui-empty-mark" aria-hidden="true">
        ↗
      </span>
      <h2 id="ui-empty-title">{title}</h2>
      <p>{description}</p>
      {action ? <div className="ui-empty-action">{action}</div> : null}
    </section>
  );
}
export function Skeleton({ lines = 3, label }: Readonly<{ lines?: number; label: string }>) {
  return (
    <div className="ui-skeleton" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} />
      ))}
    </div>
  );
}
export function FormField({
  id,
  label,
  error,
  hint,
  children,
}: Readonly<{ id: string; label: string; error?: string; hint?: string; children: ReactNode }>) {
  const describedBy =
    [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        id,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : undefined,
      })
    : children;
  return (
    <div className="ui-field">
      <label htmlFor={id}>{label}</label>
      {control}
      <div className="ui-field-meta">
        {hint ? <span id={`${id}-hint`}>{hint}</span> : <span />}
        {error ? (
          <span id={`${id}-error`} className="ui-field-error" role="alert">
            {error}
          </span>
        ) : null}
      </div>
    </div>
  );
}
export function Stepper({
  steps,
  current,
  label,
}: Readonly<{ steps: readonly string[]; current: number; label: string }>) {
  return (
    <ol className="ui-stepper" aria-label={label}>
      {steps.map((step, index) => (
        <li
          key={step}
          className={index === current ? 'is-current' : index < current ? 'is-complete' : ''}
          aria-current={index === current ? 'step' : undefined}
        >
          <span className="ui-step-index" aria-hidden="true">
            {index < current ? '✓' : index + 1}
          </span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}
export function Toast({
  children,
  tone = 'info',
}: Readonly<{ children: ReactNode; tone?: 'info' | 'success' | 'error' }>) {
  return (
    <div className={`ui-toast ui-toast--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}
export function Table({ children, label }: Readonly<{ children: ReactNode; label: string }>) {
  return (
    <div className="ui-table-wrap">
      <table className="ui-table" aria-label={label}>
        {children}
      </table>
    </div>
  );
}
export function Modal({
  open,
  title,
  closeLabel,
  onClose,
  children,
}: Readonly<{
  open: boolean;
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}>) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = dialog.current?.querySelector<HTMLElement>(
      'button, input, select, textarea, a[href]',
    );
    first?.focus();
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const controls = Array.from(
        dialog.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      const firstControl = controls[0];
      const lastControl = controls.at(-1);
      if (!firstControl || !lastControl) {
        event.preventDefault();
        return;
      }
      if (event.shiftKey && document.activeElement === firstControl) {
        event.preventDefault();
        lastControl.focus();
      } else if (!event.shiftKey && document.activeElement === lastControl) {
        event.preventDefault();
        firstControl.focus();
      }
    };
    document.addEventListener('keydown', keyboard);
    return () => {
      document.removeEventListener('keydown', keyboard);
      previous?.focus();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="ui-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        className="ui-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ui-modal-title"
      >
        <div className="ui-modal-heading">
          <h2 id="ui-modal-title">{title}</h2>
          <Button tone="quiet" aria-label={closeLabel} onClick={onClose}>
            ×
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}
export function Tabs({
  labels,
  current,
  onChange,
}: Readonly<{ labels: readonly string[]; current: number; onChange: (index: number) => void }>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  function keydown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? labels.length - 1
          : (current + (event.key === 'ArrowRight' ? 1 : labels.length - 1)) % labels.length;
    onChange(next);
    refs.current[next]?.focus();
  }
  return (
    <div className="ui-tabs" role="tablist" onKeyDown={keydown}>
      {labels.map((label, index) => (
        <button
          ref={(node) => {
            refs.current[index] = node;
          }}
          key={label}
          type="button"
          role="tab"
          aria-selected={current === index}
          tabIndex={current === index ? 0 : -1}
          onClick={() => onChange(index)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
