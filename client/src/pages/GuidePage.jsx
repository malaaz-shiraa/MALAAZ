import { useQuery } from '@tanstack/react-query';
import {
  Ambulance,
  BookOpen,
  Droplets,
  HandHeart,
  HeartPulse,
  House,
  LayoutGrid,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Sparkles,
  Utensils,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';

import { api } from '../api/client.js';
import {
  CachedDataNotice,
  EmptyState,
  ErrorState,
  Skeleton,
} from '../components/Feedback.jsx';
import { PageHeader } from '../components/PageHeader.jsx';

const categories = {
  all: 'الكل',
  contacts: 'أرقام مهمة',
  water: 'المياه',
  food: 'الغذاء',
  first_aid: 'إسعافات أولية',
  safety: 'السلامة',
  shelter: 'المأوى',
  hygiene: 'النظافة',
  wellbeing: 'الدعم النفسي',
};
export const categoryIcons = {
  all: LayoutGrid,
  contacts: Phone,
  water: Droplets,
  food: Utensils,
  first_aid: HeartPulse,
  safety: ShieldCheck,
  shelter: House,
  hygiene: Sparkles,
  wellbeing: HandHeart,
};

const emergencyNumbers = [
  { label: 'الإسعاف', number: '123', icon: Ambulance },
  { label: 'الشرطة', number: '122', icon: Siren },
  { label: 'ملاذ', number: '23202', icon: Phone, note: 'رقم تجريبي' },
];

function GuideSkeleton() {
  return (
    <div
      className="guide-grid"
      role="status"
      aria-label="جارٍ تحميل دليل الطوارئ..."
    >
      {Array.from({ length: 6 }, (_, index) => (
        <div className="guide-card" key={index}>
          <Skeleton width={44} height={44} radius={12} />
          <div style={{ display: 'grid', gap: 10 }}>
            <Skeleton width="30%" />
            <Skeleton width="80%" height={18} />
            <Skeleton width="100%" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function GuidePage() {
  const [category, setCategory] = useState('all');
  const guide = useQuery({
    queryKey: ['guide'],
    queryFn: () => api.listGuide(),
  });
  const articles =
    guide.data?.data.filter(
      (article) => category === 'all' || article.category === category,
    ) ?? [];
  return (
    <>
      <PageHeader
        eyebrow="دليل الطوارئ"
        title="معلومة واضحة عندما تحتاجها"
        description="إرشادات عملية من المصادر الموضحة مع كل مقالة."
        icon={BookOpen}
      >
        <div className="emergency-strip" aria-labelledby="emergency-title">
          <strong className="emergency-strip-title" id="emergency-title">
            <ShieldAlert aria-hidden="true" />
            أرقام الطوارئ
          </strong>
          {emergencyNumbers.map(({ label, number, icon: Icon, note }) => (
            <a
              key={number}
              className="emergency-number"
              href={`tel:${number}`}
              aria-label={`اتصل بـ${label} ${number}${note ? ` (${note})` : ''}`}
            >
              <span className="emergency-number-icon" aria-hidden="true">
                <Icon />
              </span>
              <span>
                <span>{label}</span>
                <b dir="ltr">{number}</b>
                {note && <small>{note}</small>}
              </span>
            </a>
          ))}
        </div>
      </PageHeader>
      <section className="section">
        <div className="container">
          <div
            className="category-tabs"
            role="group"
            aria-label="تصنيفات الدليل"
          >
            {Object.entries(categories).map(([value, label]) => {
              const Icon = categoryIcons[value];
              return (
                <button
                  type="button"
                  key={value}
                  className={category === value ? 'active' : ''}
                  aria-pressed={category === value}
                  onClick={() => setCategory(value)}
                >
                  <Icon aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>
          {guide.isLoading ? (
            <GuideSkeleton />
          ) : guide.isError ? (
            <ErrorState error={guide.error} onRetry={() => guide.refetch()} />
          ) : (
            <>
              {guide.data.meta?.stale && (
                <div style={{ marginBlockEnd: 'var(--space-4)' }}>
                  <CachedDataNotice />
                </div>
              )}
              {articles.length === 0 ? (
                <EmptyState
                  title="لا توجد مقالات في هذا التصنيف"
                  description="اختر تصنيفًا آخر لعرض الإرشادات المتاحة."
                  icon={BookOpen}
                />
              ) : (
                <div className="guide-grid">
                  {articles.map((article) => {
                    const Icon = categoryIcons[article.category] ?? BookOpen;
                    return (
                      <Link
                        to={`/guide/${article.id}`}
                        className="guide-card"
                        key={article.id}
                      >
                        <span className="guide-icon" aria-hidden="true">
                          <Icon />
                        </span>
                        <div>
                          <span className="eyebrow">
                            {categories[article.category]}
                          </span>
                          <h2>{article.title}</h2>
                          <p>{article.summary}</p>
                          <div className="guide-card-foot">
                            {article.reviewStatus !== 'approved' && (
                              <span className="review-warning">
                                قيد مراجعة خبير
                              </span>
                            )}
                            <small>المصدر: {article.source}</small>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </>
  );
}
