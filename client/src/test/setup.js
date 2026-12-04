import 'fake-indexeddb/auto';

import { webcrypto } from 'node:crypto';

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: webcrypto,
  });
}

// Route pages are lazy-loaded. Under a full parallel run (client and server
// suites together) their first on-demand compile can exceed Testing
// Library's default 1 s wait, so findBy*/waitFor get more headroom. Tests
// still fail fast on assertions that can never become true.
import { configure } from '@testing-library/react';

configure({ asyncUtilTimeout: 5000 });
