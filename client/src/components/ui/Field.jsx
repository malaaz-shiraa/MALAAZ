import { Eye, EyeOff, Search, X } from 'lucide-react';
import { useState } from 'react';

// The <label> text is kept exactly equal to `label` so assistive technology
// (and tests) resolve the accessible name without decorative suffixes.
export function Field({
  label,
  htmlFor,
  hint,
  error,
  required = false,
  action,
  className = '',
  children,
}) {
  return (
    <div className={`field ${error ? 'has-error' : ''} ${className}`}>
      <div className="field-label-row">
        <label className="field-label" htmlFor={htmlFor}>
          {label}
        </label>
        {required && (
          <span className="field-required" aria-hidden="true">
            مطلوب
          </span>
        )}
        {action && <div className="field-action">{action}</div>}
      </div>
      {children}
      {error ? (
        <p
          className="field-error"
          id={htmlFor ? `${htmlFor}-error` : undefined}
        >
          {error}
        </p>
      ) : (
        hint && (
          <p
            className="field-hint"
            id={htmlFor ? `${htmlFor}-hint` : undefined}
          >
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function PasswordInput({ id, className = '', dir, ...props }) {
  const [visible, setVisible] = useState(false);
  const layoutDirection = dir ?? 'rtl';
  return (
    <div className="input-group password-input" dir={layoutDirection}>
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        className={`input ${className}`}
        dir="ltr"
        {...props}
      />
      <button
        type="button"
        className="input-addon"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
        aria-pressed={visible}
      >
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </button>
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  onClear,
  label,
  id,
  className = '',
  ...props
}) {
  return (
    <div className={`search-input ${className}`}>
      <Search className="search-input-icon" aria-hidden="true" />
      <input
        id={id}
        type="search"
        className="input"
        value={value}
        onChange={onChange}
        aria-label={id ? undefined : label}
        {...props}
      />
      {value && onClear && (
        <button
          type="button"
          className="search-input-clear"
          onClick={onClear}
          aria-label="مسح البحث"
        >
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
