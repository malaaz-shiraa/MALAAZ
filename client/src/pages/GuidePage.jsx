import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';

import { api } from '../api/client.js';
import {
  CachedDataNotice,
  ErrorState,
  LoadingState,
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
const categoryIcons = {
  contacts: '☎',
  water: '◒',
  food: '◉',
  first_aid: '✚',
  safety: '◇',
  shelter: '⌂',
  hygiene: '✦',
  wellbeing: '♡',
};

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
      >
        <div className="emergency-strip">
          <strong>أرقام الطوارئ</strong>
          <span>
            الإسعاف <b dir="ltr">123</b>
          </span>
          <span>
            الشرطة <b dir="ltr">122</b>
          </span>
          <span>
            ملاذ <b dir="ltr">23202</b> <small>رقم تجريبي</small>
          </span>
        </div>
      </PageHeader>
      <section className="section">
        <div className="container">
          <div className="category-tabs" role="tablist">
            {Object.entries(categories).map(([value, label]) => (
              <button
                key={value}
                className={category === value ? 'active' : ''}
                onClick={() => setCategory(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {guide.isLoading ? (
            <LoadingState label="جارٍ تحميل دليل الطوارئ..." />
          ) : guide.isError ? (
            <ErrorState error={guide.error} />
          ) : (
            <>
              {guide.data.meta?.stale && <CachedDataNotice />}
              <div className="guide-grid">
                {articles.map((article) => (
                  <Link
                    to={`/guide/${article.id}`}
                    className="guide-card"
                    key={article.id}
                  >
                    <span className="guide-icon">
                      {categoryIcons[article.category]}
                    </span>
                    <div>
                      <span className="eyebrow">
                        {categories[article.category]}
                      </span>
                      <h2>{article.title}</h2>
                      <p>{article.summary}</p>
                      {article.reviewStatus !== 'approved' && (
                        <span className="review-warning">قيد مراجعة خبير</span>
                      )}
                      <small>المصدر: {article.source}</small>
                    </div>
                  </Link>
                ))}
              </div>
            </>
          )}
        </div>
      </section>
    </>
  );
}
