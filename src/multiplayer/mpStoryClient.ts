import type { StoryChoiceRecord, StoryFlagRecord, StorylineDefinition } from '../types/canonStory';
import type { MultiplayerClient } from './multiplayerClient';

export interface ServerStoryOverviewItem {
  storylineId: string;
  title: string;
  category: string;
  scope: string;
  eraId: string;
  canonReference: StorylineDefinition['canonReference'];
  worldState: {
    storylineId: string;
    status: string;
    activeOutcomeSummary: string | null;
    divergedFromCanon: boolean;
    lastChoiceSummary: string | null;
    contributorCount: number;
    version: number;
    updatedAt: string;
  } | null;
  personalProgress: Record<string, unknown> | null;
}

export class MpStoryClient {
  private readonly mpClient: MultiplayerClient;

  constructor(mpClient: MultiplayerClient) {
    this.mpClient = mpClient;
  }

  private async request<T>(
    path: string,
    options: { method?: 'GET' | 'POST'; body?: unknown } = {}
  ): Promise<{ ok: boolean; error?: string; requiresConfirmation?: boolean; data?: T }> {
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
      return (await res.json()) as {
        ok: boolean;
        error?: string;
        requiresConfirmation?: boolean;
        data?: T;
      };
    } catch {
      return { ok: false, error: 'Không thể kết nối máy chủ Cốt truyện Trực tuyến.' };
    }
  }

  async fetchOverview(characterId?: string): Promise<{
    storylines: ServerStoryOverviewItem[];
    worldFlags: StoryFlagRecord[];
  } | null> {
    const q = characterId ? `?characterId=${encodeURIComponent(characterId)}` : '';
    const res = await this.request<{
      storylines: ServerStoryOverviewItem[];
      worldFlags: StoryFlagRecord[];
    }>(`/api/mp/story/overview${q}`);
    return res.ok && res.data ? res.data : null;
  }

  async submitChoiceToServer(input: {
    characterId: string;
    storylineId: string;
    sceneId: string;
    choiceId: string;
    confirmedByPlayer: boolean;
    expectedVersion?: number;
    idempotencyKey?: string;
    characterOwnedSkillLevels?: Record<string, number>;
    characterInventoryItems?: string[];
  }): Promise<{
    ok: boolean;
    error?: string;
    requiresConfirmation?: boolean;
    data?: {
      choiceRecord: StoryChoiceRecord;
      worldState: ServerStoryOverviewItem['worldState'];
      personalVersion: number;
      immediateSummaries: string[];
    };
  }> {
    if (!this.mpClient.isAuthenticated()) {
      return { ok: false, error: 'Chưa đăng nhập phiên Multiplayer.' };
    }
    return this.request('/api/mp/story/choice', {
      method: 'POST',
      body: input,
    });
  }

  async fetchServerJournal(characterId: string, page: number = 1, pageSize: number = 8) {
    const qs = new URLSearchParams({
      characterId,
      page: String(page),
      pageSize: String(pageSize),
    });
    return this.request<{
      items: StoryChoiceRecord[];
      page: number;
      totalPages: number;
      total: number;
    }>(`/api/mp/story/journal?${qs.toString()}`);
  }
}
