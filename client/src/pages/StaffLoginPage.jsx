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
      <form onSubmit={submit}>
        <h1>دخول فريق المنظمة</h1>
        <p>منطقة محمية للعاملين المصرّح لهم فقط.</p>
        <label>
          اسم المستخدم
          <input name="username" autoComplete="username" required />
        </label>
        <label>
          كلمة المرور
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <button disabled={busy}>
          {busy ? 'جاري الدخول…' : 'تسجيل الدخول'}
        </button>
      </form>
    </main>
  );
}
