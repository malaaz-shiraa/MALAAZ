import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthProvider.jsx';
export function StaffLoginPage() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/staff" replace />;
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      await api.login({
        username: data.get('username'),
        password: data.get('password'),
      });
      await refresh();
      navigate('/staff');
    } catch {
      setError('اسم المستخدم أو كلمة المرور غير صحيحة.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="staff-login" dir="rtl">
      <section className="staff-login-shell">
        <div className="staff-login-intro">
          <a
            className="staff-login-brand"
            href="/"
            aria-label="العودة إلى ملاذ"
          >
            <img src="/icons/malaz.svg" alt="" />
            <span>
              <strong>ملاذ</strong>
              <small>MALAZ</small>
            </span>
          </a>
          <div>
            <span className="staff-login-kicker">منصة الاستجابة الإنسانية</span>
            <h1>
              إدارة المساعدة
              <br />
              بوضوح ومسؤولية.
            </h1>
            <p>
              مساحة تشغيل آمنة لفرق المنظمات لمراجعة الطلبات وتنسيق الاستجابة
              وتتبع القرارات.
            </p>
          </div>
          <div className="staff-login-trust">
            <span aria-hidden="true">✓</span> اتصال محمي وجلسات موثّقة
          </div>
        </div>
        <div className="staff-login-form-wrap">
          <form onSubmit={submit}>
            <header>
              <span className="staff-login-kicker">بوابة فريق العمل</span>
              <h2>تسجيل الدخول</h2>
              <p>استخدم بيانات حسابك المصرّح به للوصول إلى لوحة العمليات.</p>
            </header>
            <label>
              <span>اسم المستخدم</span>
              <input
                name="username"
                autoComplete="username"
                required
                placeholder="أدخل اسم المستخدم"
                autoFocus
              />
            </label>
            <label>
              <span>كلمة المرور</span>
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                placeholder="أدخل كلمة المرور"
              />
            </label>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <button className="staff-login-submit" disabled={busy}>
              {busy ? 'جاري التحقق…' : 'دخول لوحة العمليات'}
            </button>
            <small className="staff-login-help">
              هذه المنطقة للعاملين المصرّح لهم فقط. تُسجّل الإجراءات الإدارية
              لأغراض الحماية والمساءلة.
            </small>
          </form>
        </div>
      </section>
    </main>
  );
}
