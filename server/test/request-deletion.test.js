import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { digestSecret } from '../src/middleware/authorization.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import { createRequestsRepository } from '../src/modules/requests/requests.repository.js';

const ID = '1a000000-0000-4000-8000-000000000001';
const STAFF = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const csrf = 'delete-csrf';

function build({
  platformAdmin,
  deleted = { id: ID, retainedFinancialRecord: false },
}) {
  const securelyDeleteRequest = vi.fn().mockResolvedValue(deleted);
  const repository = {
    transaction: (operation) =>
      operation({
        findActiveStaff: vi.fn().mockResolvedValue({ id: STAFF }),
        securelyDeleteRequest,
      }),
  };
  const app = createApp({
    staffAuthenticator: (req, _res, next) => {
      req.auth = {
        staffUserId: STAFF,
        platformAdmin,
        permissions: [
          'requests:read',
          ...(platformAdmin ? ['platform:admin'] : []),
        ],
        csrfDigest: digestSecret(csrf),
      };
      next();
    },
    requestsService: createRequestsService(repository),
  });
  const remove = () =>
    request(app)
      .delete(`/api/v1/requests/${ID}`)
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf);
  return { remove, securelyDeleteRequest };
}

describe('secure request deletion', () => {
  it('does not rewrite immutable protected history', async () => {
    const transaction = {
      assistanceRequest: {
        findFirst: vi.fn().mockResolvedValue({ id: ID, amountSpent: 25 }),
        update: vi.fn().mockResolvedValue({ id: ID }),
      },
      idempotencyRecord: {
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      administrativeAuditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: (operation) => operation(transaction),
    };
    const repository = createRequestsRepository(prisma);
    const result = await repository.transaction((tx) =>
      tx.securelyDeleteRequest(ID, STAFF),
    );
    expect(result).toEqual({ id: ID, retainedFinancialRecord: true });
    expect(transaction.assistanceRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: ID } }),
    );
    expect(transaction.administrativeAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        metadata: {
          retainedFinancialRecord: true,
          retainedProtectedAuditHistory: true,
        },
      }),
    });
  });

  it('allows a platform administrator and reports retained finance metadata', async () => {
    const fixture = build({
      platformAdmin: true,
      deleted: { id: ID, retainedFinancialRecord: true },
    });
    const response = await fixture.remove();
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      id: ID,
      retainedFinancialRecord: true,
    });
    expect(fixture.securelyDeleteRequest).toHaveBeenCalledWith(ID, STAFF);
  });

  it('rejects non-platform staff before deletion', async () => {
    const fixture = build({ platformAdmin: false });
    expect((await fixture.remove()).status).toBe(403);
    expect(fixture.securelyDeleteRequest).not.toHaveBeenCalled();
  });

  it('makes repeated deletion indistinguishable from a missing request', async () => {
    const fixture = build({ platformAdmin: true, deleted: null });
    const response = await fixture.remove();
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});
