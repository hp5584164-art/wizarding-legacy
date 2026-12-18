import { GAME_CONFIG } from '../config/systemConfig';
import type { APIKeyManager } from '../storage/apiKeyManager';
import type {
  AIRequestPayload,
  AIResponseResult,
  AITransportFn,
  ClassifiedError,
  QueueStatusSnapshot,
  TaskKind,
  UsageStatistics,
} from '../types/worldEngine';
import {
  browserFetchTransport,
  ProviderRegistry,
} from './aiProviderAdapter';
import { CacheManager, hashTextDeterministic } from './cacheManager';
import {
  classifyHttpError,
  computeBackoffDelayMs,
  sanitizeMessage,
  waitWithAbort,
} from './errorRecovery';
import { RequestQueue } from './requestQueue';
import { validateGeminiResponseBody } from './responseValidator';

export interface AIManagerOptions {
  apiKeyManager: APIKeyManager;
  providerRegistry?: ProviderRegistry;
  requestQueue?: RequestQueue;
  cacheManager?: CacheManager;
  transport?: AITransportFn;
}

/**
 * AIManager — Đầu mối thống nhất cho mọi yêu cầu AI trong WIZARDING LEGACY.
 * - Kiểm tra API key, model, dữ liệu đầu vào trước khi gửi.
 * - Quản lý hàng đợi, chống gửi trùng lặp, giới hạn đồng thời.
 * - Xử lý timeout theo loại tác vụ, hủy yêu cầu, retry có giới hạn với backoff + jitter.
 * - Phân loại lỗi 400/401/403/404/429/500/502/503/504, kiểm tra nội dung trả về, hỗ trợ streaming SSE.
 */
export class AIManager {
  private readonly apiKeyManager: APIKeyManager;
  private readonly providerRegistry: ProviderRegistry;
  readonly queue: RequestQueue;
  readonly cache: CacheManager;
  private transport: AITransportFn;

  private requestCounter = 0;
  private quotaPaused = false;
  private quotaPauseReason: string | null = null;
  private statusListeners = new Set<() => void>();

  private usage: UsageStatistics = {
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    retriedAttempts: 0,
    cacheHits: 0,
    deduplicatedRequests: 0,
    lastErrorMessage: null,
    lastErrorTime: null,
    lastActivityTime: null,
  };

  constructor(options: AIManagerOptions) {
    this.apiKeyManager = options.apiKeyManager;
    this.providerRegistry = options.providerRegistry ?? new ProviderRegistry();
    this.queue = options.requestQueue ?? new RequestQueue();
    this.cache = options.cacheManager ?? new CacheManager();
    this.transport = options.transport ?? browserFetchTransport;

    this.queue.subscribe(() => this.emitChange());
  }

  setTransport(transport: AITransportFn): void {
    this.transport = transport;
  }

  subscribe(listener: () => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private emitChange(): void {
    this.statusListeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // Cô lập lỗi UI listener
      }
    });
  }

  isQuotaPaused(): boolean {
    return this.quotaPaused;
  }

  getQuotaPauseReason(): string | null {
    return this.quotaPauseReason;
  }

  confirmAfterQuotaPause(): void {
    this.quotaPaused = false;
    this.quotaPauseReason = null;
    this.emitChange();
  }

  getUsageStats(): UsageStatistics {
    return {
      ...this.usage,
      deduplicatedRequests: this.queue.getSnapshot().deduplicatedCount,
    };
  }

  getQueueSnapshot(): QueueStatusSnapshot {
    return this.queue.getSnapshot();
  }

  cancelRequest(requestId: string): boolean {
    return this.queue.cancelRequest(requestId);
  }

  cancelAllRequests(): void {
    this.queue.cancelAll();
  }

  private nextRequestId(): string {
    this.requestCounter += 1;
    return `req_${Date.now().toString(36)}_${this.requestCounter}`;
  }

  private resolveTimeoutMs(taskType: TaskKind, customTimeoutMs?: number): number {
    if (typeof customTimeoutMs === 'number' && customTimeoutMs >= 1000) {
      return customTimeoutMs;
    }
    switch (taskType) {
      case 'connection_test':
        return GAME_CONFIG.TIMEOUTS.CONNECTION_TEST_MS;
      case 'complex_ai':
        return GAME_CONFIG.TIMEOUTS.COMPLEX_AI_MS;
      default:
        return GAME_CONFIG.TIMEOUTS.STANDARD_AI_MS;
    }
  }

  private getTaskLabel(taskType: TaskKind): string {
    switch (taskType) {
      case 'connection_test':
        return 'Kiểm tra cổng kết nối Gemini';
      case 'complex_ai':
        return 'Tác vụ suy luận chuyên sâu';
      default:
        return 'Yêu cầu AI tiêu chuẩn';
    }
  }

  /**
   * Kiểm tra kết nối API thực tế kế thừa từ Prompt 01.
   * Không lưu vào cache và không tự động chạy khi tải trang.
   */
  async testConnection(
    playerId: string,
    overrideApiKey?: string | null,
    externalAbortSignal?: AbortSignal
  ): Promise<AIResponseResult> {
    return this.execute(
      {
        taskType: 'connection_test',
        prompt: GAME_CONFIG.TEST_PROMPT,
        playerId,
        priority: 'high',
        maxOutputTokens: GAME_CONFIG.MEMORY.CONNECTION_TEST_MAX_OUTPUT_TOKENS,
        skipCache: true,
        stream: false,
      },
      {
        overrideApiKey,
        externalAbortSignal,
        userConfirmedRetry: true,
      }
    );
  }

  async execute(
    payload: AIRequestPayload,
    runtimeOptions?: {
      overrideApiKey?: string | null;
      externalAbortSignal?: AbortSignal;
      userConfirmedRetry?: boolean;
    }
  ): Promise<AIResponseResult> {
    const startTime = Date.now();
    const requestId = this.nextRequestId();
    this.usage.totalRequests += 1;
    this.usage.lastActivityTime = new Date().toISOString();

    const failEarly = (error: ClassifiedError, aborted = false): AIResponseResult => {
      if (!aborted) {
        this.usage.failedRequests += 1;
        this.usage.lastErrorMessage = error.userTitle;
        this.usage.lastErrorTime = new Date().toISOString();
      }
      this.emitChange();
      return {
        ok: false,
        requestId,
        text: '',
        finishReason: null,
        fromCache: false,
        deduplicated: false,
        attempts: 0,
        durationMs: Date.now() - startTime,
        aborted,
        error,
      };
    };

    // 1. Nếu vừa gặp lỗi 429, không tự gọi lại khi người chơi chưa chủ động xác nhận
    if (this.quotaPaused && !runtimeOptions?.userConfirmedRetry) {
      return failEarly({
        category: 'QUOTA_PAUSED',
        httpStatus: 429,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: 'Tạm dừng gọi AI sau giới hạn quota',
        userMessage:
          this.quotaPauseReason ||
          'Hệ thống đang tạm dừng gọi Gemini sau lỗi 429. Hãy nhấn thử lại để xác nhận tiếp tục.',
        guidanceUrl: GAME_CONFIG.GOOGLE_AI_STUDIO_RATE_LIMIT_URL,
      });
    }

    if (runtimeOptions?.userConfirmedRetry && this.quotaPaused) {
      this.confirmAfterQuotaPause();
    }

    // 2. Kiểm tra Provider & Model
    const adapter = this.providerRegistry.get(GAME_CONFIG.API_PROVIDER);
    if (!adapter) {
      return failEarly({
        category: 'VALIDATION_ERROR',
        httpStatus: null,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: 'Thiếu cấu hình nhà cung cấp AI',
        userMessage: 'Không tìm thấy adapter phù hợp cho Gemini.',
      });
    }

    // 3. Kiểm tra API Key
    const candidateKey =
      runtimeOptions?.overrideApiKey !== undefined
        ? runtimeOptions.overrideApiKey
        : this.apiKeyManager.loadApiKey();

    if (!candidateKey || candidateKey.trim().length === 0) {
      return failEarly({
        category: 'VALIDATION_ERROR',
        httpStatus: null,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: 'Chưa có Gemini API Key',
        userMessage: 'Không tìm thấy API Key. Vui lòng nhập Gemini API Key để kết nối.',
      });
    }

    const keyValidation = this.apiKeyManager.validateApiKey(candidateKey);
    if (!keyValidation.valid) {
      return failEarly({
        category: 'VALIDATION_ERROR',
        httpStatus: null,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: 'Định dạng API Key chưa hợp lệ',
        userMessage: keyValidation.message,
      });
    }
    const cleanApiKey = keyValidation.sanitizedKey;

    // 4. Kiểm tra dữ liệu đầu vào
    const trimmedPrompt = typeof payload.prompt === 'string' ? payload.prompt.trim() : '';
    if (trimmedPrompt.length === 0) {
      return failEarly({
        category: 'VALIDATION_ERROR',
        httpStatus: null,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: 'Nội dung yêu cầu AI bị rỗng',
        userMessage: 'Không thể gửi yêu cầu rỗng tới Gemini.',
      });
    }

    const compiledContext = payload.contextSnapshot?.compiledContext ?? '';
    const finalPrompt = compiledContext
      ? `${compiledContext}\n\n[Yêu cầu hiện tại]\n${trimmedPrompt}`
      : trimmedPrompt;

    const maxOutputTokens =
      payload.maxOutputTokens ?? GAME_CONFIG.MEMORY.DEFAULT_MAX_OUTPUT_TOKENS;

    // 5. Kiểm tra Cache trước khi đẩy vào hàng đợi
    const contextHash = hashTextDeterministic(compiledContext);
    const cacheKey = this.cache.buildKey({
      playerId: payload.playerId,
      model: adapter.model,
      prompt: trimmedPrompt,
      contextHash,
      temperature: payload.temperature,
      maxOutputTokens,
    });

    if (!payload.skipCache && !payload.stream) {
      const cached = this.cache.get(cacheKey, payload.playerId);
      if (cached) {
        this.usage.successfulRequests += 1;
        this.usage.cacheHits += 1;
        this.emitChange();
        return {
          ok: true,
          requestId,
          text: cached.text,
          finishReason: cached.finishReason,
          fromCache: true,
          deduplicated: false,
          attempts: 0,
          durationMs: Date.now() - startTime,
        };
      }
    }

    // 6. Đẩy qua RequestQueue (chống trùng lặp + giới hạn đồng thời)
    const dedupeKey = payload.independent
      ? null
      : payload.dedupeKey || `${payload.taskType}:${cacheKey}`;

    const enqueued = this.queue.enqueue<AIResponseResult>({
      requestId,
      taskLabel: this.getTaskLabel(payload.taskType),
      dedupeKey,
      priority: payload.priority ?? 'normal',
      independent: payload.independent,
      executor: (queueAbortSignal) =>
        this.runWithRetry({
          requestId,
          adapter,
          apiKey: cleanApiKey,
          prompt: finalPrompt,
          maxOutputTokens,
          temperature: payload.temperature,
          timeoutMs: this.resolveTimeoutMs(payload.taskType, payload.timeoutMs),
          stream: Boolean(payload.stream),
          onStreamChunk: payload.onStreamChunk,
          queueAbortSignal,
          externalAbortSignal: runtimeOptions?.externalAbortSignal,
          startTime,
        }),
    });

    if (enqueued.rejectedQueueFull) {
      return failEarly({
        category: 'QUEUE_FULL',
        httpStatus: null,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: 'Hàng đợi yêu cầu AI đang đầy',
        userMessage:
          'Hệ thống đang xử lý quá nhiều yêu cầu chờ. Vui lòng đợi hoàn tất hoặc hủy bớt yêu cầu cũ.',
      });
    }

    if (runtimeOptions?.externalAbortSignal) {
      const onExternalAbort = (): void => {
        this.queue.cancelRequest(requestId);
      };
      if (runtimeOptions.externalAbortSignal.aborted) {
        this.queue.cancelRequest(requestId);
      } else {
        runtimeOptions.externalAbortSignal.addEventListener('abort', onExternalAbort, {
          once: true,
        });
      }
    }

    try {
      const result = await enqueued.promise;

      if (enqueued.deduplicated) {
        this.emitChange();
        return {
          ...result,
          requestId,
          deduplicated: true,
        };
      }

      if (result.ok) {
        this.usage.successfulRequests += 1;
        if (!payload.skipCache && !payload.stream) {
          this.cache.set(
            cacheKey,
            payload.playerId,
            adapter.model,
            result.text,
            result.finishReason,
            payload.cacheTtlMs
          );
        }
      } else if (!result.aborted) {
        this.usage.failedRequests += 1;
        this.usage.lastErrorMessage = result.error?.userTitle || 'Lỗi không xác định';
        this.usage.lastErrorTime = new Date().toISOString();

        if (result.error?.category === 'QUOTA_EXCEEDED') {
          this.quotaPaused = true;
          this.quotaPauseReason = result.error.userMessage;
        }
      }

      this.emitChange();
      return result;
    } catch (err) {
      const isAbort = err instanceof Error && err.message === 'USER_ABORT';
      return failEarly(
        {
          category: isAbort ? 'USER_ABORT' : 'UNKNOWN',
          httpStatus: null,
          retryable: false,
          requiresUserConfirmation: false,
          userTitle: isAbort ? 'Đã hủy yêu cầu' : 'Lỗi điều phối hàng đợi',
          userMessage: isAbort
            ? 'Người chơi đã chủ động hủy yêu cầu.'
            : 'Không thể hoàn tất yêu cầu trong hàng đợi.',
        },
        isAbort
      );
    }
  }

  private async runWithRetry(ctx: {
    requestId: string;
    adapter: NonNullable<ReturnType<ProviderRegistry['get']>>;
    apiKey: string;
    prompt: string;
    maxOutputTokens: number;
    temperature?: number;
    timeoutMs: number;
    stream: boolean;
    onStreamChunk?: (delta: string, accumulated: string) => void;
    queueAbortSignal: AbortSignal;
    externalAbortSignal?: AbortSignal;
    startTime: number;
  }): Promise<AIResponseResult> {
    const maxAttempts = 1 + GAME_CONFIG.RETRY.MAX_SERVER_RETRIES;
    let lastError: ClassifiedError | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      this.queue.setAttemptProgress(attempt, maxAttempts);

      if (ctx.queueAbortSignal.aborted || ctx.externalAbortSignal?.aborted) {
        return {
          ok: false,
          requestId: ctx.requestId,
          text: '',
          finishReason: null,
          fromCache: false,
          deduplicated: false,
          attempts: attempt - 1,
          durationMs: Date.now() - ctx.startTime,
          aborted: true,
          error: {
            category: 'USER_ABORT',
            httpStatus: null,
            retryable: false,
            requiresUserConfirmation: false,
            userTitle: 'Đã hủy yêu cầu',
            userMessage: 'Người chơi đã hủy yêu cầu đang xử lý.',
          },
        };
      }

      const attemptResult = await this.executeSingleAttempt(ctx);
      if (attemptResult.ok) {
        return {
          ok: true,
          requestId: ctx.requestId,
          text: attemptResult.text,
          finishReason: attemptResult.finishReason,
          fromCache: false,
          deduplicated: false,
          attempts: attempt,
          durationMs: Date.now() - ctx.startTime,
        };
      }

      lastError = attemptResult.error;

      if (attemptResult.aborted || lastError.category === 'USER_ABORT') {
        return {
          ok: false,
          requestId: ctx.requestId,
          text: '',
          finishReason: null,
          fromCache: false,
          deduplicated: false,
          attempts: attempt,
          durationMs: Date.now() - ctx.startTime,
          aborted: true,
          error: lastError,
        };
      }

      const canRetry = lastError.retryable && attempt < maxAttempts;
      if (!canRetry) {
        return {
          ok: false,
          requestId: ctx.requestId,
          text: '',
          finishReason: null,
          fromCache: false,
          deduplicated: false,
          attempts: attempt,
          durationMs: Date.now() - ctx.startTime,
          aborted: false,
          error: lastError,
        };
      }

      this.usage.retriedAttempts += 1;
      const delayMs = computeBackoffDelayMs(attempt - 1, lastError.retryAfterMs);
      this.emitChange();

      const combinedAbort = new AbortController();
      const relayAbort = (): void => combinedAbort.abort();
      ctx.queueAbortSignal.addEventListener('abort', relayAbort, { once: true });
      ctx.externalAbortSignal?.addEventListener('abort', relayAbort, { once: true });

      try {
        await waitWithAbort(delayMs, combinedAbort.signal);
      } catch {
        return {
          ok: false,
          requestId: ctx.requestId,
          text: '',
          finishReason: null,
          fromCache: false,
          deduplicated: false,
          attempts: attempt,
          durationMs: Date.now() - ctx.startTime,
          aborted: true,
          error: {
            category: 'USER_ABORT',
            httpStatus: null,
            retryable: false,
            requiresUserConfirmation: false,
            userTitle: 'Đã hủy yêu cầu trong lúc chờ thử lại',
            userMessage: 'Người chơi đã hủy yêu cầu.',
          },
        };
      } finally {
        ctx.queueAbortSignal.removeEventListener('abort', relayAbort);
        ctx.externalAbortSignal?.removeEventListener('abort', relayAbort);
      }
    }

    return {
      ok: false,
      requestId: ctx.requestId,
      text: '',
      finishReason: null,
      fromCache: false,
      deduplicated: false,
      attempts: maxAttempts,
      durationMs: Date.now() - ctx.startTime,
      aborted: false,
      error: lastError ?? {
        category: 'UNKNOWN',
        httpStatus: null,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: 'Dịch vụ AI hiện không phản hồi',
        userMessage: 'Không thể kết nối tới Gemini sau các lần thử cho phép. Vui lòng thử lại sau.',
      },
    };
  }

  private async executeSingleAttempt(ctx: {
    adapter: NonNullable<ReturnType<ProviderRegistry['get']>>;
    apiKey: string;
    prompt: string;
    maxOutputTokens: number;
    temperature?: number;
    timeoutMs: number;
    stream: boolean;
    onStreamChunk?: (delta: string, accumulated: string) => void;
    queueAbortSignal: AbortSignal;
    externalAbortSignal?: AbortSignal;
  }): Promise<
    | { ok: true; text: string; finishReason: string | null }
    | { ok: false; aborted: boolean; error: ClassifiedError }
  > {
    const attemptController = new AbortController();
    let abortCause: 'TIMEOUT' | 'USER_ABORT' | null = null;

    const timeoutTimer = setTimeout(() => {
      abortCause = 'TIMEOUT';
      attemptController.abort();
    }, ctx.timeoutMs);

    const onUserCancel = (): void => {
      abortCause = 'USER_ABORT';
      attemptController.abort();
    };

    if (ctx.queueAbortSignal.aborted || ctx.externalAbortSignal?.aborted) {
      clearTimeout(timeoutTimer);
      return {
        ok: false,
        aborted: true,
        error: {
          category: 'USER_ABORT',
          httpStatus: null,
          retryable: false,
          requiresUserConfirmation: false,
          userTitle: 'Đã hủy yêu cầu',
          userMessage: 'Người chơi đã chủ động hủy yêu cầu.',
        },
      };
    }

    ctx.queueAbortSignal.addEventListener('abort', onUserCancel, { once: true });
    ctx.externalAbortSignal?.addEventListener('abort', onUserCancel, { once: true });

    try {
      const reqSpec = ctx.adapter.buildRequest(
        {
          prompt: ctx.prompt,
          apiKey: ctx.apiKey,
          maxOutputTokens: ctx.maxOutputTokens,
          temperature: ctx.temperature,
          stream: ctx.stream,
        },
        attemptController.signal
      );

      const response = await this.transport(reqSpec);

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        const classified = classifyHttpError(
          response.status,
          errBody,
          response.headers.get('Retry-After'),
          ctx.apiKey
        );
        return { ok: false, aborted: false, error: classified };
      }

      if (ctx.stream && response.body) {
        return await this.consumeStreamResponse(
          response.body,
          attemptController.signal,
          ctx.onStreamChunk
        );
      }

      const rawText = await response.text();
      const validated = validateGeminiResponseBody(rawText);
      if (!validated.ok || !validated.text) {
        return {
          ok: false,
          aborted: false,
          error: validated.error ?? {
            category: 'EMPTY_RESPONSE',
            httpStatus: 200,
            retryable: false,
            requiresUserConfirmation: false,
            userTitle: 'Phản hồi không hợp lệ',
            userMessage: 'Không nhận được văn bản hợp lệ từ Gemini.',
          },
        };
      }

      return {
        ok: true,
        text: validated.text,
        finishReason: validated.finishReason,
      };
    } catch (err) {
      if (abortCause === 'USER_ABORT' || ctx.queueAbortSignal.aborted || ctx.externalAbortSignal?.aborted) {
        return {
          ok: false,
          aborted: true,
          error: {
            category: 'USER_ABORT',
            httpStatus: null,
            retryable: false,
            requiresUserConfirmation: false,
            userTitle: 'Đã hủy yêu cầu',
            userMessage: 'Người chơi đã chủ động hủy yêu cầu.',
          },
        };
      }

      if (abortCause === 'TIMEOUT' || (err instanceof Error && err.name === 'AbortError')) {
        return {
          ok: false,
          aborted: false,
          error: {
            category: 'TIMEOUT',
            httpStatus: null,
            retryable: true,
            requiresUserConfirmation: false,
            userTitle: 'Hết thời gian chờ phản hồi',
            userMessage: `Yêu cầu vượt quá thời gian chờ (${Math.round(ctx.timeoutMs / 1000)} giây).`,
          },
        };
      }

      const safeErrMsg = sanitizeMessage(
        err instanceof Error ? err.message : '',
        ctx.apiKey
      );
      return {
        ok: false,
        aborted: false,
        error: {
          category: 'NETWORK_ERROR',
          httpStatus: null,
          retryable: true,
          requiresUserConfirmation: false,
          userTitle: 'Không thể kết nối mạng tới Gemini',
          userMessage: safeErrMsg
            ? `Mất kết nối mạng hoặc yêu cầu bị gián đoạn (${safeErrMsg}).`
            : 'Mất kết nối Internet hoặc không thể chạm tới máy chủ Google Gemini.',
        },
      };
    } finally {
      clearTimeout(timeoutTimer);
      ctx.queueAbortSignal.removeEventListener('abort', onUserCancel);
      ctx.externalAbortSignal?.removeEventListener('abort', onUserCancel);
    }
  }

  /**
   * Đọc luồng phản hồi SSE chính thức của Gemini (`streamGenerateContent?alt=sse`),
   * vẫn đảm bảo kiểm tra lỗi cấu trúc, SAFETY, MAX_TOKENS, hủy và timeout.
   */
  private async consumeStreamResponse(
    streamBody: ReadableStream<Uint8Array>,
    signal: AbortSignal,
    onChunk?: (delta: string, accumulated: string) => void
  ): Promise<
    | { ok: true; text: string; finishReason: string | null }
    | { ok: false; aborted: boolean; error: ClassifiedError }
  > {
    const reader = streamBody.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let accumulated = '';
    let lastFinishReason: string | null = null;

    try {
      while (true) {
        if (signal.aborted) {
          throw new Error('AbortError');
        }
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) {
            continue;
          }
          const jsonPayload = trimmed.slice(5).trim();
          if (!jsonPayload || jsonPayload === '[DONE]') {
            continue;
          }

          const validated = validateGeminiResponseBody(jsonPayload);
          if (!validated.ok) {
            // Nếu chỉ là chunk cuối không có text do finishReason = STOP nhưng trước đó đã có text, vẫn giữ kết quả
            if (
              validated.error?.category === 'EMPTY_RESPONSE' &&
              accumulated.trim().length > 0 &&
              validated.finishReason === 'STOP'
            ) {
              lastFinishReason = 'STOP';
              continue;
            }
            if (validated.error?.category === 'SAFETY_BLOCKED') {
              return { ok: false, aborted: false, error: validated.error };
            }
            if (validated.error?.category === 'INVALID_JSON') {
              return { ok: false, aborted: false, error: validated.error };
            }
            continue;
          }

          accumulated += validated.text;
          lastFinishReason = validated.finishReason;
          if (onChunk) {
            onChunk(validated.text, accumulated);
          }
        }
      }

      const finalText = accumulated.trim();
      if (finalText.length === 0) {
        return {
          ok: false,
          aborted: false,
          error: {
            category: 'EMPTY_RESPONSE',
            httpStatus: 200,
            retryable: false,
            requiresUserConfirmation: false,
            userTitle: 'Luồng phản hồi AI rỗng',
            userMessage: 'Không nhận được nội dung văn bản nào từ luồng dữ liệu Gemini.',
          },
        };
      }

      return {
        ok: true,
        text: finalText,
        finishReason: lastFinishReason,
      };
    } finally {
      reader.releaseLock();
    }
  }
}
