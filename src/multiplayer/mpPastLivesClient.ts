import type {
  ContinuityModel,
  LegacyRecord,
  PastLifeJournalEntry,
  PastLifePrivacyScope,
  PastLifeProfile,
  ReincarnationRecord,
  ReincarnationTriggerType,
} from '../types/pastLives';
import type { MultiplayerClient } from './multiplayerClient';

export interface ServerPastLivesOverview {
  pastLives: PastLifeProfile[];
  legacies: LegacyRecord[];
  reincarnationHistory: ReincarnationRecord[];
}

export class MpPastLivesClient {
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
      return { ok: false, error: 'Không thể kết nối máy chủ Tiền Kiếp & Di Sản Trực Tuyến.' };
    }
  }

  async fetchOverview(characterId?: string): Promise<ServerPastLivesOverview | null> {
    const q = characterId ? `?characterId=${encodeURIComponent(characterId)}` : '';
    const res = await this.request<ServerPastLivesOverview>(`/api/mp/past-lives/overview${q}`);
    return res.ok && res.data ? res.data : null;
  }

  async discoverCanonLead(characterId: string, timelineId?: string) {
    if (!this.mpClient.isAuthenticated()) {
      return { ok: false, error: 'Chưa đăng nhập phiên Multiplayer.' };
    }
    return this.request<{ pastLife: PastLifeProfile; newlyCreated: boolean }>(
      '/api/mp/past-lives/discover',
      {
        method: 'POST',
        body: { characterId, timelineId },
      }
    );
  }

  async confirmReincarnation(input: {
    previousCharacterId: string;
    previousCharacterName: string;
    newCharacterName: string;
    continuityModel: ContinuityModel;
    triggerType: ReincarnationTriggerType;
    timelineId: string;
    playerConfirmed: boolean;
    finalLifeNotes: string;
    idempotencyKey?: string;
  }) {
    if (!this.mpClient.isAuthenticated()) {
      return { ok: false, error: 'Chưa đăng nhập phiên Multiplayer.' };
    }
    return this.request<{ reincarnation: ReincarnationRecord; archivedPastLife: PastLifeProfile }>(
      '/api/mp/past-lives/reincarnate',
      {
        method: 'POST',
        body: input,
      }
    );
  }

  async fetchJournalPage(input: {
    pastLifeId?: string;
    eraId?: string;
    timelineId?: string;
    searchQuery?: string;
    page?: number;
    pageSize?: number;
  }) {
    const qs = new URLSearchParams();
    if (input.pastLifeId) qs.set('pastLifeId', input.pastLifeId);
    if (input.eraId) qs.set('eraId', input.eraId);
    if (input.timelineId) qs.set('timelineId', input.timelineId);
    if (input.searchQuery) qs.set('q', input.searchQuery);
    qs.set('page', String(input.page ?? 1));
    qs.set('pageSize', String(input.pageSize ?? 5));
    return this.request<{
      items: PastLifeJournalEntry[];
      page: number;
      pageSize: number;
      totalItems: number;
      totalPages: number;
    }>(`/api/mp/past-lives/journal?${qs.toString()}`);
  }

  async updatePrivacy(pastLifeId: string, privacyScope: PastLifePrivacyScope, expectedVersion?: number) {
    if (!this.mpClient.isAuthenticated()) {
      return { ok: false, error: 'Chưa đăng nhập phiên Multiplayer.' };
    }
    return this.request<PastLifeProfile>('/api/mp/past-lives/privacy', {
      method: 'POST',
      body: { pastLifeId, privacyScope, expectedVersion },
    });
  }
}
