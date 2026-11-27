import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';

import { api } from '../api/client.js';
import { ErrorState, LoadingState } from '../components/Feedback.jsx';

export function GuideArticlePage() {
  const { id } = useParams();
  const article = useQuery({
    queryKey: ['guide-article', id],
    queryFn: () => api.getGuideArticle(id),
  });
  if (article.isLoading)
    return (
      <section className="section">
        <div className="container">
          <LoadingState />
        </div>
      </section>
    );
  if (article.isError)
    return (
      <section className="section">
        <div className="container narrow">
          <ErrorState error={article.error} />
        </div>
      </section>
    );
  const data = article.data.data;
  return (
    <section className="section guide-article-section">
      <div className="container narrow">
        <Link to="/guide" className="back-link">
          → العودة إلى الدليل
        </Link>
        <article className="article-card">
          {data.reviewStatus !== 'approved' && (
            <div className="alert alert-warning">
              <strong>قيد مراجعة خبير</strong>
              <span>هذه المادة لم تحصل بعد على اعتماد المراجعة النهائي.</span>
            </div>
          )}
          <span className="eyebrow">دليل الطوارئ</span>
          <h1>{data.title}</h1>
          <p className="article-summary">{data.summary}</p>
          <h2>ما الذي يجب فعله؟</h2>
          <ol className="article-steps">
            {data.steps.map((step, index) => (
              <li key={`${index}-${step}`}>
                <span>{index + 1}</span>
                <p>{step}</p>
              </li>
            ))}
          </ol>
          {data.warnings.length > 0 && (
            <>
              <h2>تنبيهات مهمة</h2>
              <ul className="warnings-list">
                {data.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </>
          )}
          <footer className="article-source">
            <span>المصدر</span>
            <a href={data.sourceUrl} target="_blank" rel="noreferrer">
              {data.source}
            </a>
            <time>
              آخر تحديث: {new Date(data.updatedAt).toLocaleDateString('ar-EG')}
            </time>
          </footer>
        </article>
      </div>
    </section>
  );
}
