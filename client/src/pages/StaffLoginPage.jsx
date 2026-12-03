import {
  ChevronRight,
  CircleAlert,
  ClipboardCheck,
  History,
  Lock,
  LogIn,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';

import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { BrandMark } from '../components/AppLayout.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Field, PasswordInput } from '../components/ui/Field.jsx';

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
    <main className="staff-login">
      <section className="staff-login-shell">
        <div className="staff-login-intro">
          <a className="brand-link" href="/" aria-label="العودة إلى ملاذ">
            <BrandMark />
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
          <ul className="staff-login-points">
            <li>
              <ShieldCheck aria-hidden="true" />
              اتصال محمي وجلسات موثّقة
            </li>
            <li>
              <ClipboardCheck aria-hidden="true" />
              وصول محدود بنطاق منظمتك ومراكزها
            </li>
            <li>
              <History aria-hidden="true" />
              سجل كامل للقرارات والتغييرات
            </li>
          </ul>
        </div>
        <div className="staff-login-form-wrap">
          <form className="staff-login-form" onSubmit={submit}>
            <Link className="back-link staff-login-home" to="/">
              <ChevronRight aria-hidden="true" />
              العودة للصفحة الرئيسية
            </Link>
            <header>
              <h2>تسجيل دخول الإدارة</h2>
              <p className="staff-login-subtitle">
                بوابة المنظمات وفرق إدارة المساعدات
              </p>
              <p>استخدم بيانات حسابك المصرّح به للوصول إلى لوحة العمليات.</p>
            </header>
            <Field label="اسم المستخدم" htmlFor="login-username">
              <input
                id="login-username"
                name="username"
                autoComplete="username"
                required
                placeholder="أدخل اسم المستخدم"
                dir="ltr"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
              />
            </Field>
            <Field label="كلمة المرور" htmlFor="login-password">
              <PasswordInput
                id="login-password"
                name="password"
                autoComplete="current-password"
                required
                placeholder="أدخل كلمة المرور"
              />
            </Field>
            {error && (
              <p role="alert" className="form-error">
                <CircleAlert aria-hidden="true" style={{ inlineSize: 16 }} />
                {error}
              </p>
            )}
            <Button
              type="submit"
              variant="primary"
              size="lg"
              block
              icon={LogIn}
              loading={busy}
            >
              {busy ? 'جاري التحقق…' : 'دخول لوحة العمليات'}
            </Button>
            <p className="staff-login-help">
              <Lock aria-hidden="true" />
              هذه المنطقة للعاملين المصرّح لهم فقط. تُسجّل الإجراءات الإدارية
              لأغراض الحماية والمساءلة.
            </p>
          </form>
        </div>
      </section>
    </main>
  );
}
