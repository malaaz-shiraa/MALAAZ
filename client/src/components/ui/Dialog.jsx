import { TriangleAlert, X } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';

import { Button } from './Button.jsx';

// Native <dialog> + showModal() gives focus trapping, inert background,
// Escape-to-close and focus restoration without an extra dependency.
export function Dialog({
  open,
  onClose,
  title,
  description,
  tone = 'default',
  size = 'md',
  children,
  footer,
}) {
  const ref = useRef(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      // React's autoFocus runs before showModal(), so move focus explicitly
      // to the first form field once the dialog is interactive.
      dialog
        .querySelector(
          '.dialog-body [autofocus], .dialog-body input:not([type="hidden"]), .dialog-body select, .dialog-body textarea',
        )
        ?.focus();
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`dialog dialog-${size} dialog-tone-${tone}`}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="dialog-surface">
          <header className="dialog-header">
            {tone === 'danger' && (
              <span className="dialog-tone-icon" aria-hidden="true">
                <TriangleAlert />
              </span>
            )}
            <div className="dialog-heading">
              <h2 id={titleId}>{title}</h2>
              {description && <p id={descriptionId}>{description}</p>}
            </div>
            <Button
              variant="ghost"
              size="sm"
              icon={X}
              onClick={onClose}
              aria-label="إغلاق"
              className="dialog-close"
            />
          </header>
          {children && <div className="dialog-body">{children}</div>}
          {footer && <footer className="dialog-footer">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'تأكيد',
  cancelLabel = 'تراجع',
  tone = 'danger',
  loading = false,
  children,
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      tone={tone}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

export function FormDialog({
  open,
  onClose,
  onSubmit,
  title,
  description,
  submitLabel = 'حفظ',
  tone = 'default',
  loading = false,
  error,
  size = 'md',
  children,
}) {
  const formId = useId();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      tone={tone}
      size={size}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            تراجع
          </Button>
          <Button
            type="submit"
            form={formId}
            variant={tone === 'danger' ? 'danger' : 'primary'}
            loading={loading}
          >
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(new FormData(event.currentTarget), event);
        }}
      >
        {children}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
