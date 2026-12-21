import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Fake credentials: presigning is local math, so tests never reach AWS.
    env: {
      AWS_REGION: 'us-east-2',
      AWS_ACCESS_KEY_ID: 'AKIATEST',
      AWS_SECRET_ACCESS_KEY: 'test-secret',
      TABLE_NAME: 'Entries',
      MEDIA_BUCKET: 'lane-media-test',
    },
  },
});
