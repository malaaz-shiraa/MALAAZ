export function toGuideArticleDto(article) {
  return {
    id: article.id,
    category: article.category,
    icon: article.icon,
    title: article.title,
    summary: article.summary,
    steps: [...article.steps],
    warnings: [...article.warnings],
    source: article.source,
    sourceUrl: article.source_url,
    reviewStatus: article.review_status,
    updatedAt: article.updated_at,
  };
}
