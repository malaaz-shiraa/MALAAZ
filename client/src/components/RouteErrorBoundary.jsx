import { CloudOff, RotateCcw, TriangleAlert } from 'lucide-react';
import { Component } from 'react';
import { useLocation } from 'react-router';

import { buttonClass } from './ui/Button.jsx';

// Last line of defence for a route: a page whose code cannot load (offline,
// or an old tab after a new release) or that throws while rendering shows a
// clear message instead of a blank screen. Resets when the route changes.
class Boundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const offline = globalThis.navigator?.onLine === false;
    const chunk =
      /dynamically imported module|Loading chunk|Importing a module script failed/i.test(
        String(error?.message ?? ''),
      );
    const Icon = offline ? CloudOff : TriangleAlert;
    return (
      <section className="section">
        <div className="container narrow">
          <div className="result-card tone-warning" role="alert">
            <span className="result-icon" aria-hidden="true">
              <Icon />
            </span>
            <h1>
              {offline
                ? 'هذه الصفحة تحتاج إلى اتصال بالإنترنت'
                : chunk
                  ? 'صدر تحديث لملاذ'
                  : 'تعذر عرض هذه الصفحة'}
            </h1>
            <p>
              {offline
                ? 'دليل الطوارئ وأرقام الطوارئ وقائمة المراكز تعمل دون اتصال. أعد المحاولة عند عودة الاتصال.'
                : chunk
                  ? 'أعد تحميل الصفحة للحصول على أحدث نسخة.'
                  : 'حدث خطأ غير متوقع. أعد المحاولة، وإن تكرر فارجع إلى الصفحة الرئيسية.'}
            </p>
            <div className="result-actions">
              <button
                type="button"
                className={buttonClass({ variant: 'primary', size: 'lg' })}
                onClick={() => window.location.reload()}
              >
                <RotateCcw className="btn-glyph" aria-hidden="true" />
                إعادة المحاولة
              </button>
              <a className={buttonClass({ size: 'lg' })} href="/">
                الصفحة الرئيسية
              </a>
            </div>
          </div>
        </div>
      </section>
    );
  }
}

export function RouteErrorBoundary({ children }) {
  const { pathname } = useLocation();
  return <Boundary key={pathname}>{children}</Boundary>;
}
