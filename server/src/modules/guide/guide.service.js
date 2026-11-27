import { notFound } from '../../lib/api-error.js';
import { toGuideArticleDto } from './guide.dto.js';

export function createGuideService(repository) {
  return {
    async list(filters) {
      const articles = await repository.load();
      return articles
        .filter(
          (article) =>
            (!filters.category || article.category === filters.category) &&
            (!filters.reviewStatus ||
              article.review_status === filters.reviewStatus),
        )
        .map(toGuideArticleDto);
    },
    async get(id) {
      const articles = await repository.load();
      const article = articles.find((candidate) => candidate.id === id);
      if (!article) throw notFound('Guide article not found');
      return toGuideArticleDto(article);
    },
  };
}
