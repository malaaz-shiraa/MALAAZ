export function LoadingState({ label = 'جارٍ التحميل...' }) {
  return (
    <div className="loading-card" role="status">
      <span className="spinner" />
      {label}
    </div>
  );
}

export function ErrorState({ error, fallback = 'حدث خطأ غير متوقع.' }) {
  return (
    <div className="alert alert-error" role="alert">
      {error?.message ?? fallback}
    </div>
  );
}

export function EmptyState({ title, description }) {
  return (
    <div className="empty-state">
      <span aria-hidden="true">◇</span>
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
  );
}

export function CachedDataNotice() {
  return (
    <div className="alert alert-warning" role="status">
      هذه بيانات محفوظة من آخر اتصال وليست حالة مباشرة. تحقق مجددًا عند عودة
      الشبكة.
    </div>
  );
}
