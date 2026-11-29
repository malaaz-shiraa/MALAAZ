import { useQuery } from '@tanstack/react-query';
import { ChevronRight, ExternalLink, TriangleAlert } from 'lucide-react';
import { Link, useParams } from 'react-router';

import { api } from '../api/client.js';
import { Alert, ErrorState, Skeleton } from '../components/Feedback.jsx';
import { formatDate } from '../lib/format.js';

function BackLink() {
  return (
    <Link to="/guide" className="back-link">
      <ChevronRight aria-hidden="true" />
      العودة إلى الدليل
    </Link>
  );
}

export function GuideArticlePage() {
  const { id } = useParams();
  const article = useQuery({
    queryKey: ['guide-article', id],
    queryFn: () => api.getGuideArticle(id),
  });
  if (article.isLoading)
    return (
      <section className="section">
        <div
          className="container narrow"
          role="status"
          aria-label="جارٍ التحميل"
        >
          <BackLink />
          <div className="article-card">
            <Skeleton width="25%" />
            <Skeleton width="80%" height={34} />
            <Skeleton width="100%" height={60} />
            <Skeleton width="100%" height={120} />
          </div>
        </div>
      </section>
    );
  if (article.isError)
    return (
      <section className="section">
        <div className="container narrow">
          <BackLink />
          <ErrorState error={article.error} onRetry={() => article.refetch()} />
        </div>
      </section>
    );
  const data = article.data.data;
  return (
    <section className="section guide-article-section">
      <div className="container narrow">
        <BackLink />
        <article className="article-card">
          {data.reviewStatus !== 'approved' && (
            <Alert tone="warning" title="قيد مراجعة خبير">
              هذه المادة لم تحصل بعد على اعتماد المراجعة النهائي.
            </Alert>
          )}
          <header>
            <span className="eyebrow">دليل الطوارئ</span>
            <h1>{data.title}</h1>
          </header>
          <p className="article-summary">{data.summary}</p>
          <h2>ما الذي يجب فعله؟</h2>
          <ol className="article-steps">
            {data.steps.map((step, index) => (
              <li key={`${index}-${step}`}>
                <span aria-hidden="true">{index + 1}</span>
                <p>{step}</p>
              </li>
            ))}
          </ol>
          {data.warnings.length > 0 && (
            <>
              <h2>تنبيهات مهمة</h2>
              <ul className="warnings-list">
                {data.warnings.map((warning) => (
                  <li key={warning}>
                    <TriangleAlert aria-hidden="true" />
                    {warning}
                  </li>
                ))}
              </ul>
            </>
          )}
          <footer className="article-source">
            <span>المصدر</span>
            <a href={data.sourceUrl} target="_blank" rel="noreferrer">
              {data.source}
              <ExternalLink aria-hidden="true" />
              <span className="visually-hidden">(يفتح في نافذة جديدة)</span>
            </a>
            <time dateTime={data.updatedAt}>
              آخر تحديث: {formatDate(data.updatedAt)}
            </time>
          </footer>
        </article>
      </div>
    </section>
  );
}
