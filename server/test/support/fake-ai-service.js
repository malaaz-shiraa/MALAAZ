import http from 'node:http';

// Test-only stand-in for the AI team's future FastAPI assessment service,
// listening on 127.0.0.1 with a random port. Each test sets `behaviour`;
// every received request is recorded (method, path, headers, parsed body)
// so tests can assert exactly what MALAZ sends. Synthetic text only.

export const validAssessment = (overrides = {}) => ({
  need_type: 'medical',
  people_count: 5,
  is_vulnerable: true,
  is_urgent: true,
  is_request: true,
  priority_score: 85,
  priority_reason: 'احتياج طبي + فئة أولى بالرعاية + حالة عاجلة + 5 أفراد',
  provider: 'gemini',
  provider_version: 'test-2026.12',
  fallback_used: false,
  ...overrides,
});

export async function startFakeAiService() {
  const received = [];
  const aborted = [];
  const state = {
    behaviour: (_request, response) => json(response, 200, validAssessment()),
  };
  const sockets = new Set();
  const server = http.createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => (raw += chunk));
    request.on('end', () => {
      let body;
      try {
        body = raw ? JSON.parse(raw) : null;
      } catch {
        body = raw;
      }
      const entry = {
        method: request.method,
        path: request.url,
        headers: request.headers,
        body,
      };
      received.push(entry);
      response.on('close', () => {
        if (!response.writableFinished) aborted.push(entry);
      });
      state.behaviour(request, response, entry);
    });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    received,
    aborted,
    respond(behaviour) {
      state.behaviour = behaviour;
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export function json(response, status, body, headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text),
    ...headers,
  });
  response.end(text);
}
