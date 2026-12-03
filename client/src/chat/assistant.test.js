import { describe, expect, it } from 'vitest';

import {
  addPendingMessage,
  applyTurn,
  initialState,
  LocalInputError,
  localGuidedTurn,
  makeMessage,
  migrateDraft,
  setMessageStatus,
  startEdit,
  submissionTextOf,
  turnRequest,
} from './assistant.js';

const reply = (overrides = {}) => ({
  draft: {
    has_description: true,
    need_types: ['food', 'water'],
    people_count: 3,
    people_count_status: 'proposed',
  },
  asked: ['people_count'],
  adds_detail: true,
  next: {
    step: 'people_count',
    message: 'يعني انتو 3 أشخاص؟',
    suggestions: [],
  },
  understanding: null,
  provenance: {
    provider: 'malaz_conversation_mock',
    provider_version: '1',
    mode: 'mock',
  },
  ...overrides,
});

describe('assistant state', () => {
  it('sends only the message and the structured context', () => {
    const state = {
      ...initialState(),
      description: 'نص سابق فيه تفاصيل',
      centerId: '11111111-1111-4111-8111-111111111111',
    };
    const body = turnRequest(state, 'محتاجين أكل');
    expect(Object.keys(body).sort()).toEqual([
      'asked',
      'draft',
      'message',
      'pending_field',
    ]);
    expect(JSON.stringify(body)).not.toContain('نص سابق');
    expect(JSON.stringify(body)).not.toContain('11111111');
  });

  it('keeps the citizen’s words verbatim and adds only descriptive messages', () => {
    let state = applyTurn(
      initialState(),
      { message: '  أنا عندي طفلين\nومحتاج أكل ومياه ' },
      reply(),
    );
    expect(state.description).toBe('أنا عندي طفلين\nومحتاج أكل ومياه');
    state = applyTurn(
      state,
      { message: 'أيوه', shown: 'أيوه، 3' },
      reply({
        adds_detail: false,
        draft: { ...reply().draft, people_count_status: 'stated' },
        next: { step: 'center', message: 'اختار مركز', suggestions: [] },
      }),
    );
    expect(state.description).toBe('أنا عندي طفلين\nومحتاج أكل ومياه');
    expect(state.messages.at(-2)).toMatchObject({
      role: 'user',
      text: 'أيوه، 3',
    });
    expect(state.step).toBe('center');
  });

  it('replaces the description when editing it from the review', () => {
    const atReview = {
      ...initialState(),
      step: 'review',
      description: 'قديم',
      centerId: 'c1',
      structured: reply().draft,
    };
    const editing = startEdit(atReview, 'description');
    const body = turnRequest(editing, 'محتاجين مياه بس');
    expect(body.draft).toMatchObject({
      has_description: false,
      need_types: [],
    });
    const next = applyTurn(
      editing,
      { message: 'محتاجين مياه بس' },
      reply({ next: { step: 'center', message: 'تمام', suggestions: [] } }),
    );
    expect(next.description).toBe('محتاجين مياه بس');
    // The center is already chosen: back to the review.
    expect(next.step).toBe('review');
    expect(next.editing).toBeNull();
  });

  it('submits the reviewed summary first, then the citizen’s words verbatim', () => {
    const base = {
      ...initialState(),
      description: 'محتاجين أكل\nمش محتاجين مياه',
    };
    const stated = { ...reply().draft, people_count_status: 'stated' };
    expect(submissionTextOf({ ...base, structured: stated })).toBe(
      '[ملخص راجعه المواطن] الاحتياجات: أكل، مياه | عدد الأشخاص: 3\nمحتاجين أكل\nمش محتاجين مياه',
    );
    // A proposed (unconfirmed) count is never sent as a count.
    expect(submissionTextOf({ ...base, structured: reply().draft })).toBe(
      '[ملخص راجعه المواطن] الاحتياجات: أكل، مياه | عدد الأشخاص: غير محدد\nمحتاجين أكل\nمش محتاجين مياه',
    );
    // Nothing confirmed: only the citizen's words.
    expect(
      submissionTextOf({
        ...base,
        structured: {
          ...reply().draft,
          need_types: [],
          people_count: null,
          people_count_status: 'not_mentioned',
        },
      }),
    ).toBe('محتاجين أكل\nمش محتاجين مياه');
  });

  it('restores drafts saved by the first (guided) chat version', () => {
    const state = migrateDraft({
      step: 'review',
      description: 'نحتاج مياه',
      peopleCount: '4',
      centerId: 'c1',
      messages: [{ id: 'm', role: 'assistant', text: 'قديم' }],
    });
    expect(state).toMatchObject({
      version: 2,
      step: 'review',
      description: 'نحتاج مياه',
      centerId: 'c1',
      structured: {
        has_description: true,
        people_count: 4,
        people_count_status: 'stated',
      },
    });
    expect(
      migrateDraft({ step: 'people', description: 'نحتاج مياه' }).step,
    ).toBe('people_count');
  });
});

describe('local guided fallback', () => {
  it('asks for the count, accepts Arabic and Persian digits, words or "not sure"', () => {
    const asked = localGuidedTurn(initialState(), 'محتاجين مياه للشرب');
    expect(asked.next.step).toBe('people_count');
    expect(asked.adds_detail).toBe(true);
    const atCount = applyTurn(
      initialState(),
      { message: 'محتاجين مياه للشرب' },
      asked,
    );
    expect(localGuidedTurn(atCount, '٤').draft).toMatchObject({
      people_count: 4,
      people_count_status: 'stated',
    });
    expect(localGuidedTurn(atCount, '۶ أشخاص').draft.people_count).toBe(6);
    expect(localGuidedTurn(atCount, 'خمسة أفراد').draft.people_count).toBe(5);
    expect(localGuidedTurn(atCount, 'مش متأكد').draft).toMatchObject({
      people_count: null,
      people_count_status: 'declined',
    });
    expect(() => localGuidedTurn(atCount, '0')).toThrow(LocalInputError);
    expect(() => localGuidedTurn(atCount, '501')).toThrow(LocalInputError);
  });

  it('skips the count question when the description states it', () => {
    const turn = localGuidedTurn(initialState(), 'احنا 5 أفراد ومحتاجين أكل');
    expect(turn.next.step).toBe('center');
    expect(turn.draft).toMatchObject({
      people_count: 5,
      people_count_status: 'stated',
    });
  });

  it('rejects a too-short description and keeps extra details at the review', () => {
    expect(() => localGuidedTurn(initialState(), 'اكل')).toThrow(
      LocalInputError,
    );
    const atReview = {
      ...initialState(),
      step: 'review',
      description: 'محتاجين أكل',
      centerId: 'c1',
    };
    const turn = localGuidedTurn(atReview, 'وكمان بطاطين');
    expect(turn.next.step).toBe('review');
    expect(
      applyTurn(atReview, { message: 'وكمان بطاطين' }, turn).description,
    ).toBe('محتاجين أكل\nوكمان بطاطين');
  });
});

describe('optimistic message lifecycle', () => {
  it('reconciles the pending message by id instead of adding another', () => {
    const pending = makeMessage('user', 'أيوه، 3', {
      value: 'أيوه',
      status: 'pending',
    });
    let state = addPendingMessage(initialState(), pending);
    state = applyTurn(
      state,
      { message: 'أيوه', shown: 'أيوه، 3', messageId: pending.id },
      reply(),
    );
    const users = state.messages.filter((m) => m.role === 'user');
    expect(users).toEqual([
      { id: pending.id, role: 'user', text: 'أيوه، 3', status: 'sent' },
    ]);
    expect(state.messages.at(-1)).toMatchObject({
      role: 'assistant',
      text: 'يعني انتو 3 أشخاص؟',
    });
  });

  it('marks failures without losing the message, and recovers pending ones as failed', () => {
    const pending = makeMessage('user', 'محتاجين مياه', {
      value: 'محتاجين مياه',
      status: 'pending',
    });
    const failed = setMessageStatus(
      addPendingMessage(initialState(), pending),
      pending.id,
      'failed',
      { note: 'x' },
    );
    expect(failed.messages.at(-1)).toMatchObject({
      id: pending.id,
      status: 'failed',
      value: 'محتاجين مياه',
    });
    const restored = migrateDraft({
      ...addPendingMessage(initialState(), pending),
      version: 2,
    });
    expect(restored.messages.at(-1)).toMatchObject({
      id: pending.id,
      status: 'failed',
    });
  });
});
