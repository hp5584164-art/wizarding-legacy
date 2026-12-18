import { GAME_CONFIG } from '../config/systemConfig';
import type { CacheStats } from '../types/worldEngine';

interface CacheEntry {
  key: string;
  playerId: string;
  model: string;
  text: string;
  finishReason: string | null;
  byteSize: number;
  createdAt: number;
  expiresAt: number;
}

export interface CacheKeyParts {
  playerId: string;
  model: string;
  prompt: string;
  contextHash: string;
  temperature?: number;
  maxOutputTokens: number;
}

export function hashTextDeterministic(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

/**
 * CacheManager giúp tiết kiệm quota Gemini:
 * - Phân tách theo từng playerId (không dùng chung dữ liệu riêng tư giữa các người chơi).
 * - Có thời hạn TTL, giới hạn số lượng và dung lượng bộ nhớ (tối ưu cho thiết bị RAM 2GB).
 * - Chỉ tái sử dụng khi model, prompt, tham số và ngữ cảnh khớp hoàn toàn.
 */
export class CacheManager {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly defaultTtlMs: number;
  private estimatedBytes = 0;
  private hits = 0;
  private misses = 0;

  constructor(
    maxEntries: number = GAME_CONFIG.CACHE.MAX_ENTRIES,
    maxBytes: number = GAME_CONFIG.CACHE.MAX_ESTIMATED_BYTES,
    defaultTtlMs: number = GAME_CONFIG.CACHE.DEFAULT_TTL_MS
  ) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    this.defaultTtlMs = defaultTtlMs;
  }

  buildKey(parts: CacheKeyParts): string {
    const rawSignature = [
      parts.playerId,
      parts.model,
      parts.prompt,
      parts.contextHash,
      parts.temperature ?? 'default',
      parts.maxOutputTokens,
    ].join('|');
    return `${parts.playerId}:${parts.model}:${hashTextDeterministic(rawSignature)}`;
  }

  get(
    key: string,
    playerId: string
  ): { text: string; finishReason: string | null } | null {
    const entry = this.entries.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }

    if (entry.playerId !== playerId) {
      this.misses += 1;
      return null;
    }

    if (Date.now() > entry.expiresAt) {
      this.deleteEntry(key);
      this.misses += 1;
      return null;
    }

    // Làm mới thứ tự LRU
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.hits += 1;
    return { text: entry.text, finishReason: entry.finishReason };
  }

  set(
    key: string,
    playerId: string,
    model: string,
    text: string,
    finishReason: string | null,
    ttlMs: number = this.defaultTtlMs
  ): void {
    if (!text || text.trim().length === 0) {
      return;
    }

    const byteSize = text.length * 2;
    if (byteSize > this.maxBytes) {
      return;
    }

    if (this.entries.has(key)) {
      this.deleteEntry(key);
    }

    const now = Date.now();
    const entry: CacheEntry = {
      key,
      playerId,
      model,
      text,
      finishReason,
      byteSize,
      createdAt: now,
      expiresAt: now + Math.max(1000, ttlMs),
    };

    this.entries.set(key, entry);
    this.estimatedBytes += byteSize;
    this.enforceLimits();
  }

  private deleteEntry(key: string): void {
    const existing = this.entries.get(key);
    if (existing) {
      this.estimatedBytes = Math.max(0, this.estimatedBytes - existing.byteSize);
      this.entries.delete(key);
    }
  }

  private enforceLimits(): void {
    const now = Date.now();
    for (const [k, v] of this.entries.entries()) {
      if (now > v.expiresAt) {
        this.deleteEntry(k);
      }
    }

    while (this.entries.size > this.maxEntries || this.estimatedBytes > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) {
        break;
      }
      this.deleteEntry(oldestKey);
    }
  }

  invalidatePlayer(playerId: string): number {
    let removed = 0;
    for (const [k, v] of this.entries.entries()) {
      if (v.playerId === playerId) {
        this.deleteEntry(k);
        removed += 1;
      }
    }
    return removed;
  }

  clearAll(): void {
    this.entries.clear();
    this.estimatedBytes = 0;
  }

  getStats(): CacheStats {
    this.enforceLimits();
    return {
      entryCount: this.entries.size,
      maxEntries: this.maxEntries,
      estimatedBytes: this.estimatedBytes,
      hits: this.hits,
      misses: this.misses,
      savedQuotaCalls: this.hits,
    };
  }
}
