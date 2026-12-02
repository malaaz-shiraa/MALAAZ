import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { digestSecret } from '../src/middleware/authorization.js';

const csrf = 'ai-csrf';
const staff = {
  staffUserId: '44444444-4444-4444-8444-444444444444',
  platformAdmin: false,
  roles: ['ngo_viewer'],
  permissions: ['dashboard:read', 'requests:read'],
  organizationIds: [],
  organizations: [],
};

function appAs(actor) {
  return createApp({
    staffAuthenticator: (req, _res, next) => {
      if (actor) req.auth = { ...actor, csrfDigest: digestSecret(csrf) };
      next();
    },
  });
}
const post = (app, path, body) =>
  request(app)
    .post(path)
    .set('Cookie', `malaz_staff_csrf=${csrf}`)
    .set('X-CSRF-Token', csrf)
    .send(body);

describe('AI endpoints (plan: POST /classify and POST /priority)', () => {
  it('classifies Arabic text into need_type and people_count', async () => {
    const response = await post(appAs(staff), '/api/v1/ai/classify', {
      text: 'احنا ٩ افراد والاكل مش مكفي',
    });
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      needType: 'food',
      peopleCount: 9,
      isVulnerable: false,
      isUrgent: false,
      isRequest: true,
      provider: 'malaz_deterministic_mock',
      providerVersion: '4',
      providerMode: 'mock',
    });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('suggests a priority score from the agreed formula', async () => {
    const response = await post(appAs(staff), '/api/v1/ai/priority', {
      needType: 'water',
      peopleCount: 5,
      isUrgent: true,
      daysWaiting: 2,
    });
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      priorityScore: 69,
      priorityReason: 'احتياج مياه + حالة عاجلة + 5 أفراد + منتظر من 2 يوم',
      providerVersion: '4',
    });
  });

  it('is only available to signed-in staff with CSRF proof', async () => {
    expect(
      (await post(appAs(null), '/api/v1/ai/classify', { text: 'مياه' })).status,
    ).toBe(401);
    const noCsrf = await request(appAs(staff))
      .post('/api/v1/ai/classify')
      .send({ text: 'مياه' });
    expect(noCsrf.status).toBe(403);
  });

  it.each([
    ['/api/v1/ai/classify', {}],
    ['/api/v1/ai/classify', { text: '   ' }],
    ['/api/v1/ai/classify', { text: 'x', centerId: 'y' }],
    ['/api/v1/ai/priority', { needType: 'weapons' }],
    ['/api/v1/ai/priority', { needType: 'food', peopleCount: 0 }],
    ['/api/v1/ai/priority', { needType: 'food', isUrgent: 'true' }],
    ['/api/v1/ai/priority', { needType: 'food', text: 'x' }],
  ])('rejects an invalid body for %s %j', async (path, body) => {
    expect((await post(appAs(staff), path, body)).status).toBe(400);
  });
});
