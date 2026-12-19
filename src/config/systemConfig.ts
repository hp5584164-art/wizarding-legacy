/**
 * Cấu hình trung tâm cho WIZARDING LEGACY - World Engine & AI Resilience Core.
 * Quản lý tập trung endpoint, model, timeout, retry, cache, hàng đợi và ngân sách token.
 */

export const GAME_CONFIG = Object.freeze({
  APP_NAME: 'WIZARDING LEGACY',
  PHASE_NAME: 'Giai đoạn 2 — World Engine & AI Resilience Core',
  API_PROVIDER: 'google_gemini' as const,
  API_MODEL: 'gemini-3.8-flash',
  API_ENDPOINT:
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
  API_STREAM_ENDPOINT:
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse',
  STORAGE_KEY: 'wizarding_legacy_api_key',
  PLAYER_ID_STORAGE_KEY: 'wizarding_legacy_active_player_id',
  DATA_NAMESPACE_PREFIX: 'wizarding_legacy_data:',
  TEST_PROMPT: 'Hãy trả lời chính xác một câu: Cổng phép thuật đã sẵn sàng.',
  GOOGLE_AI_STUDIO_KEY_URL: 'https://aistudio.google.com/apikey',
  GOOGLE_AI_STUDIO_RATE_LIMIT_URL: 'https://aistudio.google.com/rate-limit',

  TIMEOUTS: Object.freeze({
    CONNECTION_TEST_MS: 45000,
    STANDARD_AI_MS: 60000,
    COMPLEX_AI_MS: 90000,
  }),

  RETRY: Object.freeze({
    MAX_SERVER_RETRIES: 2,
    BASE_BACKOFF_MS: 1000,
    MAX_JITTER_MS: 350,
    MAX_RESPECTED_RETRY_AFTER_MS: 15000,
  }),

  QUEUE: Object.freeze({
    MAX_CONCURRENT_CRITICAL: 1,
    MAX_QUEUE_SIZE: 12,
  }),

  CACHE: Object.freeze({
    DEFAULT_TTL_MS: 5 * 60 * 1000,
    MAX_ENTRIES: 50,
    MAX_ESTIMATED_BYTES: 512 * 1024,
  }),

  MEMORY: Object.freeze({
    DEFAULT_MAX_INPUT_TOKENS: 2048,
    DEFAULT_MAX_OUTPUT_TOKENS: 2048,
    CONNECTION_TEST_MAX_OUTPUT_TOKENS: 1024,
  }),
});
