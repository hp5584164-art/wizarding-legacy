import type {
  DiscoveryMethod,
  HistoricalBranchKind,
  HistoricalEra,
  HistoricalRevisionRecord,
  LoreEntityCategory,
  LoreGraphSubgraph,
  PaginatedResult,
  PlayerLoreKnowledgeEntry,
  PublicHistoricalEventView,
  PublicLoreEntryView,
} from '../types/lore';
import type { MultiplayerClient } from './multiplayerClient';

/**
 * MpLoreClient — Cầu nối đồng bộ Lore / Timeline / Lịch sử động với máy chủ Express + SQLite.
 * - Khi người chơi chưa đăng nhập Multiplayer, hệ thống dùng LoreEngine cục bộ (0 lỗi).
 * - Khi đã đăng nhập Multiplayer, đồng bộ khám phá và lịch sử chia sẻ với máy chủ thực tế.
 */
export class MpLoreClient {
  private readonly mpClient: MultiplayerClient;

  constructor(mpClient: MultiplayerClient) {
    this.mpClient = mpClient;
  }

  private async request<T>(
    path: string,
    options: { method?: 'GET' | 'POST'; body?: unknown } = {}
  ): Promise<{ ok: boolean; error?: string; data?: T }> {
    const token = this.mpClient.getAccessTokenForSync();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    try {
      const res = await fetch(path, {
        method: options.method ?? 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
      return (await res.json()) as { ok: boolean; error?: string; data?: T };
    } catch {
      return { ok: false, error: 'Không thể kết nối máy chủ Lore trực tuyến.' };
    }
  }

  async fetchServerEras(characterId?: string): Promise<HistoricalEra[] | null> {
    const q = characterId ? `?characterId=${encodeURIComponent(characterId)}` : '';
    const res = await this.request<HistoricalEra[]>(`/api/mp/lore/eras${q}`);
    return res.ok && res.data ? res.data : null;
  }

  async fetchServerEvents(params: {
    characterId?: string;
    eraId?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResult<PublicHistoricalEventView> | null> {
    const qs = new URLSearchParams();
    if (params.characterId) qs.set('characterId', params.characterId);
    if (params.eraId) qs.set('eraId', params.eraId);
    qs.set('page', String(params.page ?? 1));
    qs.set('pageSize', String(params.pageSize ?? 6));
    const res = await this.request<PaginatedResult<PublicHistoricalEventView>>(
      `/api/mp/lore/events?${qs.toString()}`
    );
    return res.ok && res.data ? res.data : null;
  }

  async fetchServerEntries(params: {
    characterId?: string;
    category?: LoreEntityCategory | 'all';
    page?: number;
    pageSize?: number;
    q?: string;
  }): Promise<PaginatedResult<PublicLoreEntryView> | null> {
    const qs = new URLSearchParams();
    if (params.characterId) qs.set('characterId', params.characterId);
    if (params.category) qs.set('category', params.category);
    if (params.q) qs.set('q', params.q);
    qs.set('page', String(params.page ?? 1));
    qs.set('pageSize', String(params.pageSize ?? 6));
    const res = await this.request<PaginatedResult<PublicLoreEntryView>>(
      `/api/mp/lore/entries?${qs.toString()}`
    );
    return res.ok && res.data ? res.data : null;
  }

  async fetchServerGraph(entityId: string, characterId?: string): Promise<LoreGraphSubgraph | null> {
    const q = characterId ? `?characterId=${encodeURIComponent(characterId)}` : '';
    const res = await this.request<LoreGraphSubgraph>(
      `/api/mp/lore/graph/${encodeURIComponent(entityId)}${q}`
    );
    return res.ok && res.data ? res.data : null;
  }

  async syncDiscoveryToServer(input: {
    characterId: string;
    entityId: string;
    method: DiscoveryMethod;
    sourceId: string;
    note?: string;
    shareWithWorld?: boolean;
    idempotencyKey?: string;
  }): Promise<{ ok: boolean; error?: string; knowledge?: PlayerLoreKnowledgeEntry }> {
    if (!this.mpClient.isAuthenticated()) {
      return { ok: false, error: 'Chưa đăng nhập Multiplayer.' };
    }
    const res = await this.request<{ knowledge: PlayerLoreKnowledgeEntry }>('/api/mp/lore/discover', {
      method: 'POST',
      body: input,
    });
    return {
      ok: res.ok,
      error: res.error,
      knowledge: res.data?.knowledge,
    };
  }

  async submitServerRevision(input: {
    characterId: string;
    branchKind: HistoricalBranchKind;
    targetType: 'event' | 'lore_entry';
    targetId: string;
    cause: string;
    newOutcomeOrBody: string;
    impactScope: HistoricalRevisionRecord['impactScope'];
    directConsequence: string;
    longTermConsequence: string;
    linkedStoryEventId?: string;
    idempotencyKey?: string;
  }): Promise<{ ok: boolean; error?: string; revision?: HistoricalRevisionRecord }> {
    if (!this.mpClient.isAuthenticated()) {
      return { ok: false, error: 'Chưa đăng nhập Multiplayer.' };
    }
    const res = await this.request<{ revision: HistoricalRevisionRecord }>('/api/mp/lore/revisions', {
      method: 'POST',
      body: input,
    });
    return {
      ok: res.ok,
      error: res.error,
      revision: res.data?.revision,
    };
  }
}
