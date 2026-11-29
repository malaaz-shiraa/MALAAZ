import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';

const ToastContext = createContext(null);
const icons = { success: CircleCheck, error: CircleAlert, info: Info };

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const counter = useRef(0);

  const dismiss = useCallback(
    (id) => setToasts((current) => current.filter((toast) => toast.id !== id)),
    [],
  );

  const push = useCallback(
    (tone, title, description) => {
      counter.current += 1;
      const id = counter.current;
      setToasts((current) => [
        ...current.slice(-3),
        { id, tone, title, description },
      ]);
      window.setTimeout(() => dismiss(id), tone === 'error' ? 8000 : 5000);
    },
    [dismiss],
  );

  const api = useMemo(
    () => ({
      success: (title, description) => push('success', title, description),
      error: (title, description) => push('error', title, description),
      info: (title, description) => push('info', title, description),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="toast-region"
        aria-live="polite"
        aria-relevant="additions"
      >
        {toasts.map(({ id, tone, title, description }) => {
          const Icon = icons[tone];
          return (
            <div
              key={id}
              className={`toast toast-${tone}`}
              role={tone === 'error' ? 'alert' : 'status'}
            >
              <Icon className="toast-icon" aria-hidden="true" />
              <div className="toast-copy">
                <strong>{title}</strong>
                {description && <p>{description}</p>}
              </div>
              <button
                type="button"
                className="toast-close"
                onClick={() => dismiss(id)}
                aria-label="إغلاق التنبيه"
              >
                <X aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

const noop = () => {};
const fallback = { success: noop, error: noop, info: noop };
export const useToast = () => useContext(ToastContext) ?? fallback;
