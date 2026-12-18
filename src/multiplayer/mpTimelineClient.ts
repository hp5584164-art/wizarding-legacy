import type {
  CanonCompatibilityMode,
  DecisionTier,
  DivergenceSeverityLevel,
  TimelineBranch,
  TimelineComparisonResult,
  TimelineOwnershipScope,
  TimelineStateDelta,
} from '../types/destinyTimeline';
import type { MultiplayerClient } from './multiplayerClient';

export interface ServerTimelineOverview {
  branches: TimelineBranch[];
  snapshots: Array<{
    snapshotId: string;
    timelineId: string;
    checksum: string;
    label: string;
    deltaCount: number;
    createdAt: string;
  }>;
  recentDecisions: Array<{
    decisionId: string;
    timelineId: string;
    accountId: string;
    characterId: string;
    storyId: string;
    tier: string;
    choiceLabel: string;
    createdAt: string;
  }>;
}

export class MpTimelineClient {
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
      return { ok: false, error: 'Không thể kết nối máy chủ Dòng Thời Gian Trực Tuyến.' };
    }
  }

  async fetchOverview(characterId?: string): Promise<ServerTimelineOverview | null> {
    const q = characterId ? `?characterId=${encodeURIComponent(characterId)}` : '';
    const res = await this.request<ServerTimelineOverview>(`/api/mp/timeline/overview${q}`);
    return res.ok && res.data ? res.data : null;
  }

  async createServerBranch(input: {
    characterId: string;
    parentTimelineId: string;
    timelineName: string;
    timelineDescription?: string;
    originEventId: string;
    divergencePointSummary: string;
    compatibilityMode?: CanonCompatibilityMode;
    ownershipScope?: TimelineOwnershipScope;
    sharedGroupId?: string;
    divergenceLevel?: DivergenceSeverityLevel;
    initialDelta?: {
      entityType: TimelineStateDelta['entityType'];
      entityId: string;
      newValueSummary: string;
      reason: string;
    };
    idempotencyKey?: string;
  }) {
    if (!this.mpClient.isAuthenticated()) {
      return { ok: false, error: 'Chưa đăng nhập phiên Multiplayer.' };
    }
    return this.request<{ branch: TimelineBranch; snapshotId: string }>('/api/mp/timeline/branch', {
      method: 'POST',
      body: input,
    });
  }

  async recordServerDecision(input: {
    characterId: string;
    timelineId: string;
    storyId: string;
    tier: DecisionTier;
    choiceId: string;
    choiceLabel: string;
    entityType?: TimelineStateDelta['entityType'];
    entityId?: string;
    newValueSummary?: string;
    reason?: string;
    expectedVersion?: number;
    idempotencyKey?: string;
  }) {
    if (!this.mpClient.isAuthenticated()) {
      return { ok: false, error: 'Chưa đăng nhập phiên Multiplayer.' };
    }
    return this.request<{
      decisionId: string;
      timelineVersion: number;
      affectedEventIds: string[];
    }>('/api/mp/timeline/decision', {
      method: 'POST',
      body: input,
    });
  }

  async compareServerTimelines(
    leftId: string,
    rightId: string,
    page: number = 1,
    pageSize: number = 6
  ) {
    const qs = new URLSearchParams({
      leftId,
      rightId,
      page: String(page),
      pageSize: String(pageSize),
    });
    return this.request<TimelineComparisonResult>(`/api/mp/timeline/compare?${qs.toString()}`);
  }
}
