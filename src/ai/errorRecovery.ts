import { GAME_CONFIG } from '../config/systemConfig';
import type { ClassifiedError, QuotaLimitType } from '../types/worldEngine';

interface GeminiErrorBody {
  error?: {
    code?: number;
    message?: string;
    status?: string;
    details?: Array<{
      '@type'?: string;
      reason?: string;
      violations?: Array<{
        quotaMetric?: string;
        quotaId?: string;
        description?: string;
      }>;
    }>;
  };
}

/**
 * Loại bỏ tuyệt đối mọi dấu vết API key khỏi thông báo lỗi trước khi hiển thị.
 */
export function sanitizeMessage(raw: string, apiKey?: string | null): string {
  if (!raw) {
    return '';
  }
  let safe = raw;
  if (apiKey && apiKey.length > 0) {
    safe = safe.split(apiKey).join('[ĐÃ CHE]');
  }
  return safe.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[ĐÃ CHE]');
}

/**
 * Đọc header Retry-After (số giây hoặc HTTP-date) thành mili-giây nếu hợp lệ.
 */
export function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return seconds * 1000;
    }
  }
  const targetDateMs = Date.parse(trimmed);
  if (!Number.isNaN(targetDateMs)) {
    const delta = targetDateMs - Date.now();
    return delta > 0 ? delta : 0;
  }
  return null;
}

/**
 * Phân biệt nguyên nhân 429 (RPM / TPM / RPD / quota khác) chỉ dựa trên thông tin thực tế từ Gemini JSON.
 */
export function classifyQuota429(
  parsedBody: GeminiErrorBody | null,
  retryAfterMs: number | null,
  apiKey?: string | null
): ClassifiedError {
  const errObj = parsedBody?.error;
  const rawMessage = sanitizeMessage(errObj?.message || '', apiKey).toLowerCase();
  const detailsText = sanitizeMessage(JSON.stringify(errObj?.details || []), apiKey).toLowerCase();
  const combined = `${rawMessage} ${detailsText}`;

  let quotaType: QuotaLimitType = 'UNKNOWN_LIMIT';
  let quotaDescription =
    'Gemini đã từ chối yêu cầu do vượt giới hạn tần suất hoặc hạn mức sử dụng (mã 429).';

  if (
    combined.includes('requestsperminute') ||
    combined.includes('requests_per_minute') ||
    combined.includes('per_minute') ||
    combined.includes('rpm') ||
    combined.includes('rate limit')
  ) {
    quotaType = 'RPM';
    quotaDescription =
      'Đã chạm giới hạn số yêu cầu mỗi phút (RPM) của API Key. Vui lòng tạm dừng ít phút trước khi thử lại.';
  } else if (
    combined.includes('tokensperminute') ||
    combined.includes('tokens_per_minute') ||
    combined.includes('tpm') ||
    combined.includes('token')
  ) {
    quotaType = 'TPM';
    quotaDescription =
      'Đã chạm giới hạn lượng token mỗi phút (TPM) của API Key. Hãy rút gọn ngữ cảnh hoặc đợi trước khi xác nhận thử lại.';
  } else if (
    combined.includes('requestsperday') ||
    combined.includes('requests_per_day') ||
    combined.includes('per_day') ||
    combined.includes('daily') ||
    combined.includes('rpd')
  ) {
    quotaType = 'RPD';
    quotaDescription =
      'Đã chạm giới hạn số yêu cầu mỗi ngày (RPD) theo thông báo từ Gemini. Hệ thống không tự đoán thời điểm đặt lại hạn mức.';
  } else if (combined.includes('quota') || combined.includes('resource_exhausted')) {
    quotaType = 'OTHER_QUOTA';
    quotaDescription =
      'Gemini báo vượt hạn mức quota hiện tại của API Key (429).';
  }

  const retryHint =
    retryAfterMs !== null && retryAfterMs > 0
      ? ` Máy chủ gợi ý chờ khoảng ${Math.ceil(retryAfterMs / 1000)} giây.`
      : '';

  return {
    category: 'QUOTA_EXCEEDED',
    httpStatus: 429,
    retryable: false,
    requiresUserConfirmation: true,
    quotaType,
    retryAfterMs,
    userTitle: 'Gemini đang giới hạn số yêu cầu hoặc quota (429)',
    userMessage: `${quotaDescription}${retryHint} Bạn có thể kiểm tra hạn mức tại Google AI Studio và bấm thử lại thủ công khi sẵn sàng.`,
    guidanceUrl: GAME_CONFIG.GOOGLE_AI_STUDIO_RATE_LIMIT_URL,
  };
}

/**
 * Phân loại lỗi HTTP từ Gemini Developer API.
 */
export function classifyHttpError(
  status: number,
  rawBody: string,
  retryAfterHeader: string | null,
  apiKey?: string | null
): ClassifiedError {
  let parsed: GeminiErrorBody | null = null;
  try {
    parsed = rawBody ? (JSON.parse(rawBody) as GeminiErrorBody) : null;
  } catch {
    parsed = null;
  }

  const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
  const safeMsg = sanitizeMessage(parsed?.error?.message || '', apiKey).toLowerCase();

  switch (status) {
    case 400: {
      const looksLikeBadKey =
        safeMsg.includes('api key') || safeMsg.includes('key_invalid') || safeMsg.includes('api_key_invalid');
      return {
        category: looksLikeBadKey ? 'AUTH_ERROR' : 'BAD_REQUEST',
        httpStatus: 400,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: looksLikeBadKey
          ? 'API Key không hợp lệ (400)'
          : 'Yêu cầu gửi tới AI không hợp lệ (400)',
        userMessage: looksLikeBadKey
          ? 'Gemini báo API Key không đúng định dạng hoặc không hợp lệ. Vui lòng kiểm tra lại khóa của bạn.'
          : 'Dữ liệu yêu cầu gửi tới Gemini không đúng cấu trúc hợp lệ (mã 400).',
      };
    }
    case 401:
      return {
        category: 'AUTH_ERROR',
        httpStatus: 401,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: 'Xác thực thất bại (401)',
        userMessage:
          'API Key không được chấp nhận hoặc đã bị thu hồi (mã 401). Vui lòng kiểm tra hoặc thay đổi API Key.',
      };
    case 403:
      return {
        category: 'PERMISSION_ERROR',
        httpStatus: 403,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: 'Không có quyền truy cập (403)',
        userMessage:
          'API Key không có quyền gọi model Gemini hoặc bị giới hạn tên miền/IP (mã 403).',
      };
    case 404:
      return {
        category: 'NOT_FOUND_ERROR',
        httpStatus: 404,
        retryable: false,
        requiresUserConfirmation: true,
        userTitle: 'Không tìm thấy model hoặc cổng kết nối (404)',
        userMessage: `Không tìm thấy model "${GAME_CONFIG.API_MODEL}" hoặc đường dẫn API (mã 404).`,
      };
    case 429:
      return classifyQuota429(parsed, retryAfterMs, apiKey);
    case 500:
    case 502:
    case 503:
    case 504:
      return {
        category: 'SERVER_TRANSIENT',
        httpStatus: status,
        retryable: true,
        requiresUserConfirmation: false,
        retryAfterMs,
        userTitle: `Dịch vụ AI đang bận hoặc gặp sự cố (${status})`,
        userMessage:
          status === 503
            ? 'Máy chủ Gemini tạm thời quá tải (503). Hệ thống sẽ tự thử lại có kiểm soát trong giới hạn cho phép.'
            : `Máy chủ Gemini phản hồi lỗi tạm thời (${status}). Vui lòng thử lại sau ít giây.`,
      };
    default:
      return {
        category: status >= 500 && status < 600 ? 'SERVER_TRANSIENT' : 'UNKNOWN',
        httpStatus: status,
        retryable: status >= 500 && status < 600,
        requiresUserConfirmation: status < 500,
        retryAfterMs,
        userTitle: `Lỗi máy chủ AI (${status})`,
        userMessage: `Gemini trả về mã trạng thái ${status}. Không thể hoàn tất yêu cầu.`,
      };
  }
}

/**
 * Tính thời gian chờ retry theo exponential backoff (1s -> 2s) + jitter nhỏ,
 * ưu tiên tôn trọng Retry-After hợp lệ trong giới hạn cấu hình.
 */
export function computeBackoffDelayMs(
  retryIndex: number,
  retryAfterMs?: number | null
): number {
  if (
    typeof retryAfterMs === 'number' &&
    Number.isFinite(retryAfterMs) &&
    retryAfterMs > 0
  ) {
    return Math.min(retryAfterMs, GAME_CONFIG.RETRY.MAX_RESPECTED_RETRY_AFTER_MS);
  }
  const expMs = GAME_CONFIG.RETRY.BASE_BACKOFF_MS * Math.pow(2, retryIndex);
  const jitter = Math.floor(Math.random() * GAME_CONFIG.RETRY.MAX_JITTER_MS);
  return expMs + jitter;
}

export function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('USER_ABORT'));
      return;
    }
    const timer = setTimeout(() => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      resolve();
    }, ms);

    function onAbort(): void {
      clearTimeout(timer);
      reject(new Error('USER_ABORT'));
    }

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}
