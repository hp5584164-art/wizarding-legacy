/**
 * Định nghĩa kiểu dữ liệu dùng chung cho World Engine, AI Manager, Queue, Cache, Memory và Data Manager.
 */

export type SystemState =
  | 'NO_API_KEY'
  | 'API_KEY_SAVED'
  | 'CONNECTING'
  | 'AI_CONNECTION_READY'
  | 'CONNECTION_ERROR';

export type AIProviderId = 'google_gemini';

export type TaskKind = 'connection_test' | 'standard_ai' | 'complex_ai';

export type RequestPriority = 'high' | 'normal' | 'background';

export type QueueItemStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type QuotaLimitType =
  | 'RPM'
  | 'TPM'
  | 'RPD'
  | 'OTHER_QUOTA'
  | 'UNKNOWN_LIMIT';

export type AIErrorCategory =
  | 'VALIDATION_ERROR'
  | 'AUTH_ERROR'
  | 'PERMISSION_ERROR'
  | 'NOT_FOUND_ERROR'
  | 'BAD_REQUEST'
  | 'QUOTA_EXCEEDED'
  | 'SERVER_TRANSIENT'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'USER_ABORT'
  | 'EMPTY_RESPONSE'
  | 'INVALID_JSON'
  | 'MAX_TOKENS'
  | 'SAFETY_BLOCKED'
  | 'MISSING_CANDIDATES'
  | 'MISSING_CONTENT'
  | 'QUEUE_FULL'
  | 'QUOTA_PAUSED'
  | 'UNKNOWN';

export interface ClassifiedError {
  category: AIErrorCategory;
  httpStatus: number | null;
  retryable: boolean;
  requiresUserConfirmation: boolean;
  quotaType?: QuotaLimitType;
  retryAfterMs?: number | null;
  userTitle: string;
  userMessage: string;
  guidanceUrl?: string;
}

export interface AIRequestPayload {
  taskType: TaskKind;
  prompt: string;
  playerId: string;
  priority?: RequestPriority;
  contextSnapshot?: MemoryBuildResult | null;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  skipCache?: boolean;
  cacheTtlMs?: number;
  dedupeKey?: string;
  independent?: boolean;
  stream?: boolean;
  onStreamChunk?: (deltaText: string, accumulatedText: string) => void;
}

export interface AIResponseResult {
  ok: boolean;
  requestId: string;
  text: string;
  finishReason: string | null;
  fromCache: boolean;
  deduplicated: boolean;
  attempts: number;
  durationMs: number;
  aborted?: boolean;
  error?: ClassifiedError;
}

export interface TransportRequest {
  url: string;
  method: 'POST';
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal;
}

export interface TransportResponse {
  status: number;
  ok: boolean;
  headers: {
    get(name: string): string | null;
  };
  text(): Promise<string>;
  body?: ReadableStream<Uint8Array> | null;
}

export type AITransportFn = (req: TransportRequest) => Promise<TransportResponse>;

export interface CacheStats {
  entryCount: number;
  maxEntries: number;
  estimatedBytes: number;
  hits: number;
  misses: number;
  savedQuotaCalls: number;
}

export interface QueueStatusSnapshot {
  queuedCount: number;
  runningCount: number;
  activeRequestId: string | null;
  activeTaskLabel: string | null;
  activeAttempt: number;
  maxAttempts: number;
  deduplicatedCount: number;
}

export interface UsageStatistics {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  retriedAttempts: number;
  cacheHits: number;
  deduplicatedRequests: number;
  lastErrorMessage: string | null;
  lastErrorTime: string | null;
  lastActivityTime: string | null;
}

export interface StorageOperationResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface StorageAdapterInfo {
  mode: 'local' | 'cloud';
  label: string;
  available: boolean;
  multiplayerReady: boolean;
  note: string;
}

export interface PlayerRecord {
  playerId: string;
  displayName: string;
  createdAt: string;
  updatedAt: string;
  sessionCount: number;
  preferences: {
    reducedMotion: boolean;
  };
}

export interface MemoryFact {
  id: string;
  text: string;
  importance: 'critical' | 'normal';
  createdAt: string;
}

export interface MemoryEvent {
  id: string;
  summary: string;
  timestamp: string;
}

export interface WorldMemoryLayers {
  currentContext: string;
  longTermFacts: MemoryFact[];
  recentEvents: MemoryEvent[];
  characterData: Record<string, string | number | boolean> | null;
  worldData: Record<string, string | number | boolean> | null;
}

export interface MemoryBuildResult {
  compiledContext: string;
  estimatedInputTokens: number;
  maxInputTokens: number;
  includedFactCount: number;
  includedEventCount: number;
  droppedEventCount: number;
  criticalFactsOverBudget: boolean;
}

export interface SystemDiagnosticSnapshot {
  systemState: SystemState;
  providerId: AIProviderId;
  model: string;
  hasSavedKey: boolean;
  maskedKey: string;
  storageAvailable: boolean;
  storageAdapterInfo: StorageAdapterInfo;
  activePlayerId: string;
  quotaPaused: boolean;
  quotaPauseReason: string | null;
  queue: QueueStatusSnapshot;
  cache: CacheStats;
  usage: UsageStatistics;
  notification: {
    tone: 'info' | 'loading' | 'success' | 'error';
    title: string;
    detail: string;
  };
}

export interface SimulatedTestResult {
  id: string;
  name: string;
  category: string;
  status: 'pending' | 'passed' | 'failed';
  durationMs: number;
  detail: string;
}
