import { describe, expect, it } from 'vitest';

import {
  extractPeopleCountFromDescription,
  formatConversationRequest,
  parsePeopleCount,
} from './conversation.js';

describe('deterministic conversation input normalization', () => {
  it.each([
    ['5', '5'],
    ['٥ أفراد', '5'],
    ['۵ أشخاص', '5'],
    ['حوالي 12 شخص', '12'],
    ['خمسة أفراد محتاجين مياه', '5'],
  ])('extracts a stated people count from %s', (input, expected) => {
    expect(parsePeopleCount(input)).toEqual({ valid: true, value: expected });
  });

  it.each(['مش متأكد', 'مش عارف', ''])(
    'keeps an unknown count optional (%s)',
    (input) => {
      expect(parsePeopleCount(input)).toEqual({ valid: true, value: '' });
    },
  );

  it.each(['صفر', '0', '501', 'كثير'])(
    'rejects an invalid or unsupported count (%s)',
    (input) => {
      expect(parsePeopleCount(input).valid).toBe(false);
    },
  );

  it('only detects a count in a people/group phrase in the initial description', () => {
    expect(extractPeopleCountFromDescription('احنا 5 أفراد محتاجين مياه')).toBe(
      '5',
    );
    expect(
      extractPeopleCountFromDescription('نحتاج علاج لطفل عمره 5 سنوات'),
    ).toBe('');
    expect(
      extractPeopleCountFromDescription('5 أفراد و3 أطفال محتاجين مياه'),
    ).toBe('');
  });

  it('adds a stated count in a form understood by the existing assessment provider', () => {
    expect(formatConversationRequest('نحتاج مياه', '5')).toBe(
      'نحتاج مياه\nعددنا 5 أفراد',
    );
    expect(formatConversationRequest('نحتاج مياه', '')).toBe('نحتاج مياه');
    // The citizen's words are never altered.
    expect(formatConversationRequest('احنا 5 أفراد محتاجين مياه', '5')).toBe(
      'احنا 5 أفراد محتاجين مياه',
    );
    expect(
      formatConversationRequest(
        'نحن أسرة مكونة من خمسة أفراد ونحتاج مياه',
        '5',
      ),
    ).toBe('نحن أسرة مكونة من خمسة أفراد ونحتاج مياه');
    // A corrected count goes first, without altering the original text.
    expect(formatConversationRequest('احنا 5 أفراد محتاجين مياه', '6')).toBe(
      'تصحيح من المواطن: عددنا 6\nاحنا 5 أفراد محتاجين مياه',
    );
  });
});
