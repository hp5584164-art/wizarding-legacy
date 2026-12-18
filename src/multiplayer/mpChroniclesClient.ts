import type { ChroniclesSaveState, HogwartsHouseId } from '../types/chronicles1991';
import type { MultiplayerClient } from './multiplayerClient';

export interface ServerChroniclesOverview {
  canonEvents: Array<{
    canonEventId: string;
    title: string;
    originalCanonOutcome: string;
    currentStatus: string;
    modifiedSummary: string | null;
    timelineId: string;
    divergenceLevel: number;
    version: number;
    updatedAt: string;
  }>;
  houseTotals: Record<HogwartsHouseId, number>;
  recentLedger: Array<{
    entry_id: string;
    house_id: HogwartsHouseId;
    delta: number;
    reason: string;
    awarded_by: string;
    valid_event_id: string;
    world_timestamp: string;
  }>;
  recentDivergences: Array<{
    divergence_id: string;
    canon_event_id: string;
    actor_name: string;
    intervention_type: string;
    cause: string;
    consequence: string;
    divergence_level: number;
    timeline_id: string;
    created_at: string;
  }>;
  mySaves: Array<{
    saveId: string;
    slotName: string;
    characterId: string;
    phase: string;
    houseId: string | null;
    divergenceLevel: number;
    checksum: string;
    version: number;
    updatedAt: string;
  }>;
}

export class MpChroniclesClient {
  private readonly mpClient: MultiplayerClient;

  constructor(mpClient: MultiplayerClient) {
    this.mpClient = mpClient;
  }

  private async request<T>(
    path: string,
    options: { method?: 'GET' | 'POST'; body?: unknown } = {}
  ): Promise<{ ok: boolean; error?: string; data?: T; fallbackUsed?: boolean; text?: string }> {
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
        data?: T;
        fallbackUsed?: boolean;
        text?: string;
      };
    } catch {
      return { ok: false, error: 'Không thể kết nối máy chủ Chronicles 1991.' };
    }
  }

  async fetchOverview(): Promise<ServerChroniclesOverview | null> {
    const res = await this.request<ServerChroniclesOverview>('/api/mp/chronicles/overview');
    return res.ok && res.data ? res.data : null;
  }

  async syncSaveSlot(save: ChroniclesSaveState, expectedVersion?: number) {
    if (!this.mpClient.isAuthenticated()) {
      return { ok: false, error: 'Cần đăng nhập Multiplayer để đồng bộ Cloud Save SQLite.' };
    }
    return this.request<{ saveId: string; version: number; checksum: string }>('/api/mp/chronicles/save', {
      method: 'POST',
      body: { save, expectedVersion },
    });
  }

  async loadServerSave(saveId: string) {
    if (!this.mpClient.isAuthenticated()) {
      return { ok: false, error: 'Cần đăng nhập Multiplayer.' };
    }
    return this.request<{ save: ChroniclesSaveState; version: number }>(
      `/api/mp/chronicles/load?saveId=${encodeURIComponent(saveId)}`
    );
  }

  async divergeSharedCanon(input: {
    canonEventId: string;
    interventionType: 'MODIFIED' | 'PREVENTED' | 'REPLACED';
    cause: string;
    consequence: string;
    divergenceLevel: number;
    timelineId?: string;
    expectedVersion?: number;
    idempotencyKey?: string;
  }) {
    if (!this.mpClient.isAuthenticated()) {
      return { ok: false, error: 'Cần đăng nhập Multiplayer để ghi nhận phân nhánh Canon chung.' };
    }
    return this.request<{
      divergenceId: string;
      canonEventId: string;
      timelineId: string;
      divergenceLevel: number;
      version: number;
    }>('/api/mp/chronicles/diverge', {
      method: 'POST',
      body: input,
    });
  }

  async awardHousePoints(input: {
    houseId: HogwartsHouseId;
    delta: number;
    reason: string;
    awardedBy: string;
    validEventId: string;
    worldTimestamp?: string;
    idempotencyKey?: string;
  }) {
    if (!this.mpClient.isAuthenticated()) {
      return { ok: false, error: 'Cần đăng nhập Multiplayer.' };
    }
    return this.request<{ entryId: string; houseId: HogwartsHouseId; delta: number; newTotal: number }>(
      '/api/mp/chronicles/house-points',
      { method: 'POST', body: input }
    );
  }

  async requestServerNarrative(payload: {
    locationName: string;
    studentName: string;
    houseId: string | null;
    presentNpcs: string[];
    playerInput: string;
  }): Promise<{ ok: boolean; text?: string; fallbackUsed?: boolean }> {
    const res = await this.request<{ text: string }>('/api/chronicles/ai-narrative', {
      method: 'POST',
      body: payload,
    });
    if (res.ok && res.data?.text) {
      return { ok: true, text: res.data.text };
    }
    return { ok: false, fallbackUsed: true };
  }
}
