import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { guideArticleSchema } from '../imports/imports.schemas.js';

const guidePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../data/source/guide.json',
);
const guideDatasetSchema = z.array(guideArticleSchema);

export function createGuideRepository({ filePath = guidePath } = {}) {
  let cachedArticles;
  return {
    async load() {
      cachedArticles ??= readFile(filePath, 'utf8').then((contents) =>
        guideDatasetSchema.parse(JSON.parse(contents)),
      );
      return cachedArticles;
    },
  };
}
