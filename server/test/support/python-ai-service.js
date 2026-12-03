import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';

// Starts the REAL Python assessment service (ai/assess_api.py) with a fake
// Gemini client (ai/tests/fake_gemini_server.py) on a free loopback port.
// Test-only; needs the service's virtual environment (ai/.venv).

const root = path.resolve(import.meta.dirname, '../../..');
const python = path.join(root, 'ai/.venv/bin/python');
const runner = path.join(root, 'ai/tests/fake_gemini_server.py');

export const pythonServiceAvailable = () =>
  existsSync(python) && existsSync(runner);

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

export async function startPythonAiService({ token }) {
  const port = await freePort();
  const child = spawn(python, [runner, String(port)], {
    cwd: path.join(root, 'ai'),
    env: { PATH: process.env.PATH, MALAZ_AI_SERVICE_TOKEN: token },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  // A process ended by a signal has exitCode null and signalCode set.
  const exited = () => child.exitCode !== null || child.signalCode !== null;
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));
  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20_000;
  for (;;) {
    if (exited())
      throw new Error(`Python service exited early: ${stderr.slice(0, 500)}`);
    try {
      if ((await fetch(`${baseUrl}/health`)).ok) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) {
      child.kill('SIGKILL');
      throw new Error('Python service did not become healthy');
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return {
    baseUrl,
    port,
    async stop() {
      if (exited()) return;
      const ended = new Promise((resolve) => child.once('exit', resolve));
      child.kill('SIGTERM');
      await ended;
    },
  };
}
