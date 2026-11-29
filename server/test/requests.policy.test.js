import { describe, expect, it } from 'vitest';

import {
  authorizeRequestOperation,
  requestCapabilities,
} from '../src/modules/requests/requests.policy.js';

const organizationId = '11111111-1111-4111-8111-111111111111';
const actor = (role, id = organizationId) => ({
  organizations: [{ id, role }],
  platformAdmin: false,
});

describe('request workflow authorization policy', () => {
  it('allows platform administrators globally', () => {
    expect(() =>
      authorizeRequestOperation({
        operation: 'request.reassign',
        actor: { platformAdmin: true },
        organizationId,
      }),
    ).not.toThrow();
  });

  it('allows operators to accept, deliver and reject only', () => {
    for (const operation of [
      'request.accept',
      'request.deliver',
      'request.reject',
    ]) {
      expect(() =>
        authorizeRequestOperation({
          operation,
          actor: actor('ngo_operator'),
          organizationId,
        }),
      ).not.toThrow();
    }
    for (const operation of [
      'request.cancel',
      'request.reassign',
      'request.priority.override',
    ]) {
      expect(() =>
        authorizeRequestOperation({
          operation,
          actor: actor('ngo_operator'),
          organizationId,
        }),
      ).toThrowError(
        expect.objectContaining({ code: 'REQUEST_OPERATION_FORBIDDEN' }),
      );
    }
  });

  it('allows NGO administrators the approved organization operations', () => {
    expect(requestCapabilities(actor('ngo_admin'), organizationId)).toEqual(
      expect.arrayContaining([
        'accept',
        'deliver',
        'reject',
        'cancel',
        'reassign',
        'priority_override',
      ]),
    );
  });

  it('denies viewers and cross-organization memberships', () => {
    expect(() =>
      authorizeRequestOperation({
        operation: 'request.accept',
        actor: actor('ngo_viewer'),
        organizationId,
      }),
    ).toThrow();
    expect(() =>
      authorizeRequestOperation({
        operation: 'request.accept',
        actor: actor('ngo_admin', '22222222-2222-4222-8222-222222222222'),
        organizationId,
      }),
    ).toThrow();
  });
});
