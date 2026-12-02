import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  computePriority,
  reasonIndicators,
} from '../src/modules/ai/priority-formula.js';

const rows = JSON.parse(
  fs.readFileSync(
    path.resolve(import.meta.dirname, '../../data/source/requests.json'),
    'utf8',
  ),
);

// The seed reason encodes the factors the AI team's formula uses.
const factorsOf = (row) => ({
  needType: row.need_type,
  peopleCount: row.people_count,
  ...reasonIndicators(row.priority_reason),
  daysWaiting: Number(
    row.priority_reason.match(/منتظر من (\d+) يوم/)?.[1] ?? 0,
  ),
});

describe('agreed priority formula', () => {
  it('reproduces all 200 seed scores and reasons exactly', () => {
    const mismatches = rows.filter((row) => {
      const result = computePriority(factorsOf(row));
      return (
        result.priorityScore !== row.priority_score ||
        result.priorityReason !== row.priority_reason
      );
    });
    expect(mismatches).toEqual([]);
    expect(rows).toHaveLength(200);
  });

  it('matches the AI team document example', () => {
    expect(
      computePriority({
        needType: 'medical',
        peopleCount: 5,
        isVulnerable: true,
        isUrgent: true,
      }),
    ).toEqual({
      priorityScore: 85,
      priorityReason: 'احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 5 أفراد',
    });
  });

  it.each([
    [
      { needType: 'other', isRequest: false, isUrgent: true },
      5,
      'مش طلب مساعدة',
    ],
    [{ needType: 'water', peopleCount: 4 }, 45, 'احتياج مياه'],
    [{ needType: 'food', peopleCount: 40 }, 50, 'احتياج غذاء + 40 أفراد'],
    [
      { needType: 'shelter', daysWaiting: 9 },
      45,
      'احتياج إيواء + منتظر من 9 يوم',
    ],
    [
      {
        needType: 'medical',
        peopleCount: 30,
        isVulnerable: true,
        isUrgent: true,
        daysWaiting: 9,
      },
      100,
      'احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 30 أفراد + منتظر من 9 يوم',
    ],
    [{ needType: 'other', peopleCount: null }, 15, 'احتياج أخرى'],
  ])('boundary %j → %i', (input, score, reason) => {
    expect(computePriority(input)).toEqual({
      priorityScore: score,
      priorityReason: reason,
    });
  });

  it('reads indicators back from a canonical reason', () => {
    expect(
      reasonIndicators('احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 5 أفراد'),
    ).toEqual({
      isVulnerable: true,
      isUrgent: true,
      isRequest: true,
    });
    expect(reasonIndicators('مش طلب مساعدة').isRequest).toBe(false);
    expect(reasonIndicators(null)).toEqual({
      isVulnerable: false,
      isUrgent: false,
      isRequest: true,
    });
  });
});
