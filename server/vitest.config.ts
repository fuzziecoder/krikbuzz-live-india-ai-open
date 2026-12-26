import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    include: ['src/**/*.test.ts', '../client/src/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      PORT: '3000',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/krikbuzz_test',
      JWT_SECRET: 'test-jwt-secret',
      ADMIN_EMAIL: 'admin@krikbuzz.test',
      ADMIN_PASSWORD: 'test-admin-password',
      LLM_API_KEY: 'test-llm-key',
      BALL_INTERVAL_MS: '2500',
    },
  },
});
