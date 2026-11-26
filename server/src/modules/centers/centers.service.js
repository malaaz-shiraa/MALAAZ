import { notFound } from '../../lib/api-error.js';
import { toCenterDto } from './centers.dto.js';

export function createCentersService(repository) {
  return {
    async list(filters) {
      const { rows, total } = await repository.list(filters);
      return {
        data: rows.map(toCenterDto),
        meta: {
          page: filters.page,
          pageSize: filters.pageSize,
          total,
          totalPages: Math.ceil(total / filters.pageSize),
        },
      };
    },

    async get(id) {
      const center = await repository.findById(id);
      if (!center) throw notFound('Center not found');
      return toCenterDto(center);
    },
  };
}
