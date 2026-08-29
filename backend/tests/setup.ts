import { afterEach, beforeAll, beforeEach } from 'vitest';
import { httpFake } from './fakes/http.js';
import { redisFakeInstances } from './fakes/ioredis.js';

beforeAll(() => {
  httpFake.install();
});

beforeEach(() => {
  httpFake.reset();
  for (const instance of redisFakeInstances) instance.flushAllSync();
});

afterEach(() => {
  httpFake.reset();
});
