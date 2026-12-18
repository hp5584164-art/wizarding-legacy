import crypto from 'node:crypto';
import { HISTORICAL_DEPENDENCY_GRAPH } from '../src/destiny/destinyCatalog';
import type {
  CanonCompatibilityMode,
  DecisionTier,
  DivergenceSeverityLevel,
  TimelineBranch,
  TimelineComparisonResult,
  TimelineOwnershipScope,
  TimelineStateDelta,
  TimelineWorldOverrides,
} from '../src/types/destinyTimeline';
import type { VerifiedSessionContext } from './mpAuth';
import type { MpDatabase } from './mpDatabase';

const MAX_SERVER_BRANCHES_PER_CHARACTER = 12;
const LOCKED_STRICT_CANON_EVENTS = new Set([
  'hevt_founders_charter',
  'hevt_statute_of_secrecy',
  'hevt_dumbledore_1945_duel',
  'hevt_godrics_hollow_night',
]);

export interface TimelineBroadcastHooks {
  onTimelineUpdated?: (payload: {
    ownershipScope: TimelineOwnershipScope;
    timelineId: string;
    timelineName: string;
    action: string;
    actorName: string;
    summary: string;
    version: number;
  }) => void;
}

interface BranchRow {
  timeline_id: string;
  parent_timeline_id: string | null;
  root_timeline_id: string;
  timeline_name: string;
  timeline_description: string;
  origin_event_id: string;
  origin_decision_id: string;
  divergence_point_summary: string;
  divergence_level: number;
  status: string;
  compatibility_mode: string;
  ownership_scope: string;
  owner_account_id: string;
  character_id: string | null;
  shared_group_id: string | null;
  participant_ids_json: string;
  overrides_json: string;
  version: number;
  created_at: string;
  updated_at: string;
}

function computeSimpleChecksum(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `chk_${(hash >>> 0).toString(16)}`;
}

function rowToBranch(row: BranchRow): TimelineBranch {
  return {
    timelineId: row.timeline_id,
    parentTimelineId: row.parent_timeline_id,
    rootTimelineId: row.root_timeline_id,
    timelineName: row.timeline_name,
    timelineDescription: row.timeline_description,
    originEventId: row.origin_event_id,
    originDecisionId: row.origin_decision_id,
    divergencePointSummary: row.divergence_point_summary,
    divergenceLevel: Number(row.divergence_level) as DivergenceSeverityLevel,
    currentWorldStateRef: `world_state_${row.timeline_id}`,
    status: row.status as TimelineBranch['status'],
    compatibilityMode: row.compatibility_mode as CanonCompatibilityMode,
    ownershipScope: row.ownership_scope as TimelineOwnershipScope,
    ownerPlayerId: row.owner_account_id,
    sharedGroupId: row.shared_group_id ?? undefined,
    participantPlayerIds: JSON.parse(row.participant_ids_json) as string[],
    inheritedFromParentAtMinutes: 0,
    overrides: JSON.parse(row.overrides_json) as TimelineWorldOverrides,
    deltas: [],
    version: Number(row.version),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class MpTimelineEngine {
  private readonly db: MpDatabase;
  private hooks: TimelineBroadcastHooks = {};

  constructor(database: MpDatabase) {
    this.db = database;
  }

  setBroadcastHooks(hooks: TimelineBroadcastHooks): void {
    this.hooks = hooks;
  }

  private logAudit(input: {
    accountId: string | null;
    timelineId: string;
    sourceDecisionId?: string | null;
    sourceEventId?: string | null;
    action: string;
    status: string;
    detail: string;
  }): void {
    this.db.db
      .prepare(
        `INSERT INTO timeline_audit_logs (
          audit_id, account_id, timeline_id, source_decision_id, source_event_id,
          action, status, detail, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        `tlaud_${crypto.randomUUID().slice(0, 12)}`,
        input.accountId,
        input.timelineId,
        input.sourceDecisionId ?? null,
        input.sourceEventId ?? null,
        input.action,
        input.status,
        input.detail,
        new Date().toISOString()
      );
  }

  private canReadBranch(ctx: VerifiedSessionContext | null, branch: TimelineBranch): boolean {
    if (branch.ownershipScope === 'WORLD' || branch.ownershipScope === 'SYSTEM') {
      return true;
    }
    if (!ctx) return false;
    if (ctx.account.role === 'moderator') return true;
    if (branch.ownerPlayerId === ctx.account.accountId) return true;
    if (branch.ownershipScope === 'SHARED') {
      if (branch.participantPlayerIds.includes(ctx.account.accountId)) return true;
      if (branch.sharedGroupId) {
        const mem = this.db.db
          .prepare('SELECT 1 FROM party_members WHERE party_id = ? AND account_id = ?')
          .get(branch.sharedGroupId, ctx.account.accountId);
        if (mem) return true;
      }
    }
    return false;
  }

  private canMutateBranch(ctx: VerifiedSessionContext, branch: TimelineBranch): boolean {
    if (ctx.account.role === 'moderator') return true;
    if (branch.ownershipScope === 'SYSTEM') return false;
    if (branch.ownershipScope === 'WORLD') return true;
    if (branch.ownershipScope === 'PERSONAL') {
      return branch.ownerPlayerId === ctx.account.accountId;
    }
    if (branch.ownershipScope === 'SHARED') {
      if (branch.ownerPlayerId === ctx.account.accountId) return true;
      if (branch.participantPlayerIds.includes(ctx.account.accountId)) return true;
      if (branch.sharedGroupId) {
        const mem = this.db.db
          .prepare('SELECT 1 FROM party_members WHERE party_id = ? AND account_id = ?')
          .get(branch.sharedGroupId, ctx.account.accountId);
        if (mem) return true;
      }
    }
    return false;
  }

  private isPartyMember(accountId: string, partyId: string): boolean {
    const row = this.db.db
      .prepare('SELECT 1 FROM party_members WHERE party_id = ? AND account_id = ?')
      .get(partyId, accountId);
    return Boolean(row);
  }

  getOverview(ctx: VerifiedSessionContext | null, characterId: string | null): {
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
  } {
    const rows = this.db.db
      .prepare('SELECT * FROM timeline_branches ORDER BY created_at ASC')
      .all() as unknown as BranchRow[];

    const branches = rows
      .map(rowToBranch)
      .filter((b) => this.canReadBranch(ctx, b))
      .filter((b) => {
        if (b.ownershipScope !== 'PERSONAL' || !characterId) return true;
        const row = rows.find((r) => r.timeline_id === b.timelineId);
        return !row?.character_id || row.character_id === characterId;
      });

    const visibleIds = new Set(branches.map((b) => b.timelineId));

    // Nạp tối đa 20 delta gần nhất mỗi timeline để giữ gói JSON nhẹ cho RAM 2GB
    for (const branch of branches) {
      const deltaRows = this.db.db
        .prepare(
          `SELECT * FROM timeline_state_deltas WHERE timeline_id = ? ORDER BY created_at DESC LIMIT 20`
        )
        .all(branch.timelineId) as Array<{
        delta_id: string;
        timeline_id: string;
        entity_type: string;
        entity_id: string;
        field: string;
        previous_summary: string;
        new_value_summary: string;
        cause_decision_id: string;
        cause_event_id: string;
        actor_account_id: string;
        reason: string;
        game_minutes: number;
        created_at: string;
      }>;
      branch.deltas = deltaRows.reverse().map((d) => ({
        deltaId: d.delta_id,
        timelineId: d.timeline_id,
        entityType: d.entity_type as TimelineStateDelta['entityType'],
        entityId: d.entity_id,
        field: d.field,
        previousSummary: d.previous_summary,
        newValueSummary: d.new_value_summary,
        causeDecisionId: d.cause_decision_id,
        causeEventId: d.cause_event_id,
        actorId: d.actor_account_id,
        reason: d.reason,
        gameMinutes: Number(d.game_minutes),
        timestampIso: d.created_at,
      }));
    }

    const snapRows = this.db.db
      .prepare(
        `SELECT snapshot_id, timeline_id, checksum, label, delta_count, created_at
         FROM timeline_snapshots ORDER BY created_at DESC LIMIT 40`
      )
      .all() as Array<{
      snapshot_id: string;
      timeline_id: string;
      checksum: string;
      label: string;
      delta_count: number;
      created_at: string;
    }>;

    const decRows = this.db.db
      .prepare(
        `SELECT decision_id, timeline_id, account_id, character_id, story_id, tier, choice_label, created_at
         FROM timeline_decisions ORDER BY created_at DESC LIMIT 25`
      )
      .all() as Array<{
      decision_id: string;
      timeline_id: string;
      account_id: string;
      character_id: string;
      story_id: string;
      tier: string;
      choice_label: string;
      created_at: string;
    }>;

    return {
      branches,
      snapshots: snapRows
        .filter((s) => visibleIds.has(s.timeline_id))
        .map((s) => ({
          snapshotId: s.snapshot_id,
          timelineId: s.timeline_id,
          checksum: s.checksum,
          label: s.label,
          deltaCount: Number(s.delta_count),
          createdAt: s.created_at,
        })),
      recentDecisions: decRows
        .filter((d) => visibleIds.has(d.timeline_id))
        .map((d) => ({
          decisionId: d.decision_id,
          timelineId: d.timeline_id,
          accountId: d.account_id,
          characterId: d.character_id,
          storyId: d.story_id,
          tier: d.tier,
          choiceLabel: d.choice_label,
          createdAt: d.created_at,
        })),
    };
  }

  createBranch(
    ctx: VerifiedSessionContext,
    input: {
      characterId: string;
      parentTimelineId: string;
      timelineName: string;
      timelineDescription?: string;
      originEventId: string;
      originDecisionId?: string;
      divergencePointSummary: string;
      compatibilityMode?: CanonCompatibilityMode;
      ownershipScope?: TimelineOwnershipScope;
      sharedGroupId?: string;
      participantAccountIds?: string[];
      divergenceLevel?: DivergenceSeverityLevel;
      initialDelta?: {
        entityType: TimelineStateDelta['entityType'];
        entityId: string;
        newValueSummary: string;
        reason: string;
      };
      idempotencyKey?: string;
      clientForgeOverride?: unknown;
      bypassCanonLock?: unknown;
    }
  ): {
    status: number;
    ok: boolean;
    error?: string;
    data?: { branch: TimelineBranch; snapshotId: string };
  } {
    if (input.clientForgeOverride !== undefined || input.bypassCanonLock !== undefined) {
      this.logAudit({
        accountId: ctx.account.accountId,
        timelineId: input.parentTimelineId || 'unknown',
        action: 'create_branch',
        status: 'REJECTED_FORGERY',
        detail: 'Client gửi trường giả mạo clientForgeOverride/bypassCanonLock.',
      });
      return {
        status: 400,
        ok: false,
        error: 'Từ chối dữ liệu: phát hiện payload giả mạo hoặc vượt khóa Canon.',
      };
    }

    if (!input.characterId) {
      return { status: 400, ok: false, error: 'Thiếu characterId.' };
    }

    const charRow = this.db.db
      .prepare('SELECT character_id, account_id, full_name FROM mp_characters WHERE character_id = ?')
      .get(input.characterId) as
      | { character_id: string; account_id: string; full_name: string }
      | undefined;

    if (!charRow) {
      return { status: 404, ok: false, error: 'Nhân vật không tồn tại trên máy chủ.' };
    }
    if (charRow.account_id !== ctx.account.accountId) {
      return {
        status: 403,
        ok: false,
        error: 'Từ chối: không được tạo nhánh dòng thời gian bằng nhân vật của người chơi khác.',
      };
    }

    const cleanName = (input.timelineName || '').trim();
    if (cleanName.length < 3) {
      return { status: 400, ok: false, error: 'Tên dòng thời gian mới cần ít nhất 3 ký tự.' };
    }

    const parentId = input.parentTimelineId || 'tl_root_canon_1991';
    const parentRow = this.db.db
      .prepare('SELECT * FROM timeline_branches WHERE timeline_id = ?')
      .get(parentId) as BranchRow | undefined;

    if (!parentRow || parentRow.status === 'INVALID') {
      return {
        status: 400,
        ok: false,
        error: `Timeline cha "${parentId}" không tồn tại hoặc không hợp lệ.`,
      };
    }
    const parent = rowToBranch(parentRow);
    if (!this.canReadBranch(ctx, parent)) {
      return {
        status: 403,
        ok: false,
        error: 'Không có quyền phân nhánh từ dòng thời gian riêng tư của người khác.',
      };
    }

    // Kiểm tra chống vòng lặp parent (dù sinh ID mới cũng xác minh chuỗi cha hợp lệ)
    const visited = new Set<string>([parent.timelineId]);
    let cursor = parent.parentTimelineId;
    while (cursor) {
      if (visited.has(cursor)) {
        return {
          status: 400,
          ok: false,
          error: 'Phát hiện vòng lặp cha-con trên nhánh cha.',
        };
      }
      visited.add(cursor);
      const next = this.db.db
        .prepare('SELECT parent_timeline_id FROM timeline_branches WHERE timeline_id = ?')
        .get(cursor) as { parent_timeline_id: string | null } | undefined;
      cursor = next?.parent_timeline_id ?? null;
    }

    // Chặn vượt giới hạn nhánh mỗi nhân vật
    const countRow = this.db.db
      .prepare('SELECT COUNT(*) AS cnt FROM timeline_branches WHERE owner_account_id = ? AND character_id = ?')
      .get(ctx.account.accountId, input.characterId) as { cnt: number };
    if (Number(countRow.cnt) >= MAX_SERVER_BRANCHES_PER_CHARACTER) {
      return {
        status: 400,
        ok: false,
        error: `Đã đạt giới hạn tối đa ${MAX_SERVER_BRANCHES_PER_CHARACTER} nhánh trên máy chủ cho nhân vật này.`,
      };
    }

    const requestedMode: CanonCompatibilityMode = input.compatibilityMode ?? 'CANON_DIVERGENT';
    if (
      (parent.compatibilityMode === 'CANON_STRICT' || requestedMode === 'CANON_STRICT') &&
      (LOCKED_STRICT_CANON_EVENTS.has(input.originEventId) ||
        (input.initialDelta && LOCKED_STRICT_CANON_EVENTS.has(input.initialDelta.entityId)))
    ) {
      this.logAudit({
        accountId: ctx.account.accountId,
        timelineId: parent.timelineId,
        sourceEventId: input.originEventId,
        action: 'create_branch',
        status: 'REJECTED_CANON_STRICT',
        detail: `Vi phạm khóa CANON_STRICT tại sự kiện ${input.originEventId}`,
      });
      return {
        status: 400,
        ok: false,
        error: `Chế độ CANON_STRICT từ chối làm biến đổi sự kiện lịch sử bị khóa "${input.originEventId}".`,
      };
    }

    const scope: TimelineOwnershipScope = input.ownershipScope ?? 'PERSONAL';
    if (scope === 'SYSTEM' && ctx.account.role !== 'moderator') {
      return {
        status: 403,
        ok: false,
        error: 'Chỉ người điều phối hệ thống mới được tạo nhánh SYSTEM.',
      };
    }
    if (scope === 'SHARED' && input.sharedGroupId && !this.isPartyMember(ctx.account.accountId, input.sharedGroupId)) {
      return {
        status: 403,
        ok: false,
        error: 'Bạn không thuộc tổ đội được gắn cho dòng thời gian SHARED này.',
      };
    }

    const idemKey = input.idempotencyKey
      ? `mp_tl_branch::${ctx.account.accountId}::${input.idempotencyKey}`
      : null;
    if (idemKey) {
      const dup = this.db.db
        .prepare('SELECT 1 FROM idempotency_keys WHERE idempotency_key = ?')
        .get(idemKey);
      if (dup) {
        return {
          status: 409,
          ok: false,
          error: 'Yêu cầu tạo nhánh trùng khóa idempotency đã được xử lý trước đó.',
        };
      }
    }

    const nowIso = new Date().toISOString();
    const newId = `tl_mp_${crypto.randomUUID().slice(0, 10)}`;
    const originDecisionId = input.originDecisionId || `dec_mp_${crypto.randomUUID().slice(0, 8)}`;
    const participants = Array.from(
      new Set([ctx.account.accountId, ...(input.participantAccountIds ?? [])])
    );
    const overrides: TimelineWorldOverrides = JSON.parse(
      JSON.stringify(parent.overrides)
    ) as TimelineWorldOverrides;
    const deltas: TimelineStateDelta[] = [];

    if (input.initialDelta) {
      if (input.initialDelta.entityType === 'character_status') {
        overrides.characterStatusOverrides[input.initialDelta.entityId] = {
          characterId: input.initialDelta.entityId,
          alive: !/hy sinh|mất tích|tử nạn/i.test(input.initialDelta.newValueSummary),
          statusNote: input.initialDelta.newValueSummary,
          updatedAtIso: nowIso,
        };
      } else if (input.initialDelta.entityType === 'historical_event') {
        const deps = HISTORICAL_DEPENDENCY_GRAPH[input.initialDelta.entityId] ?? [];
        overrides.historicalOutcomesByEventId[input.initialDelta.entityId] = {
          eventId: input.initialDelta.entityId,
          status: 'altered',
          outcomeSummary: input.initialDelta.newValueSummary,
          affectedDependentEventIds: deps,
          recalculatedAtIso: nowIso,
        };
      } else if (input.initialDelta.entityType === 'story_flag') {
        overrides.storyFlagsByKey[input.initialDelta.entityId] =
          input.initialDelta.newValueSummary;
      }

      deltas.push({
        deltaId: `dlt_${crypto.randomUUID().slice(0, 10)}`,
        timelineId: newId,
        entityType: input.initialDelta.entityType,
        entityId: input.initialDelta.entityId,
        field: 'override',
        previousSummary: 'Kế thừa từ nhánh cha',
        newValueSummary: input.initialDelta.newValueSummary,
        causeDecisionId: originDecisionId,
        causeEventId: input.originEventId,
        actorId: ctx.account.accountId,
        reason: input.initialDelta.reason,
        gameMinutes: 0,
        timestampIso: nowIso,
      });
    }

    const branch: TimelineBranch = {
      timelineId: newId,
      parentTimelineId: parent.timelineId,
      rootTimelineId: parent.rootTimelineId,
      timelineName: cleanName,
      timelineDescription:
        (input.timelineDescription || '').trim() ||
        `Nhánh ${scope} khởi phát từ "${parent.timelineName}".`,
      originEventId: input.originEventId,
      originDecisionId,
      divergencePointSummary: input.divergencePointSummary || cleanName,
      divergenceLevel: (input.divergenceLevel ?? 3) as DivergenceSeverityLevel,
      currentWorldStateRef: `world_state_${newId}`,
      status: 'ACTIVE',
      compatibilityMode: requestedMode,
      ownershipScope: scope,
      ownerPlayerId: ctx.account.accountId,
      sharedGroupId: input.sharedGroupId,
      participantPlayerIds: participants,
      inheritedFromParentAtMinutes: 0,
      overrides,
      deltas,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const snapshotId = `snap_${crypto.randomUUID().slice(0, 10)}`;

    this.db.runInTransaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO timeline_branches (
            timeline_id, parent_timeline_id, root_timeline_id, timeline_name, timeline_description,
            origin_event_id, origin_decision_id, divergence_point_summary, divergence_level,
            status, compatibility_mode, ownership_scope, owner_account_id, character_id,
            shared_group_id, participant_ids_json, overrides_json, version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          branch.timelineId,
          branch.parentTimelineId,
          branch.rootTimelineId,
          branch.timelineName,
          branch.timelineDescription,
          branch.originEventId,
          branch.originDecisionId,
          branch.divergencePointSummary,
          branch.divergenceLevel,
          branch.status,
          branch.compatibilityMode,
          branch.ownershipScope,
          branch.ownerPlayerId,
          input.characterId,
          branch.sharedGroupId ?? null,
          JSON.stringify(branch.participantPlayerIds),
          JSON.stringify(branch.overrides),
          branch.version,
          nowIso,
          nowIso
        );

      for (const d of deltas) {
        this.db.db
          .prepare(
            `INSERT INTO timeline_state_deltas (
              delta_id, timeline_id, entity_type, entity_id, field, previous_summary,
              new_value_summary, cause_decision_id, cause_event_id, actor_account_id,
              reason, game_minutes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            d.deltaId,
            d.timelineId,
            d.entityType,
            d.entityId,
            d.field,
            d.previousSummary,
            d.newValueSummary,
            d.causeDecisionId,
            d.causeEventId,
            d.actorId,
            d.reason,
            d.gameMinutes,
            d.timestampIso
          );
      }

      this.db.db
        .prepare(
          `INSERT INTO timeline_snapshots (
            snapshot_id, timeline_id, checksum, label, delta_count, branch_copy_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          snapshotId,
          branch.timelineId,
          computeSimpleChecksum(JSON.stringify(branch)),
          `Ảnh chụp khởi tạo "${branch.timelineName}"`,
          deltas.length,
          JSON.stringify(branch),
          nowIso
        );

      if (idemKey) {
        this.db.db
          .prepare(
            `INSERT INTO idempotency_keys (idempotency_key, account_id, action, result_json, created_at)
             VALUES (?, ?, 'create_timeline_branch', ?, ?)`
          )
          .run(idemKey, ctx.account.accountId, JSON.stringify({ timelineId: branch.timelineId }), nowIso);
      }

      this.logAudit({
        accountId: ctx.account.accountId,
        timelineId: branch.timelineId,
        sourceDecisionId: originDecisionId,
        sourceEventId: input.originEventId,
        action: 'create_branch',
        status: 'OK',
        detail: `Tạo nhánh ${scope} "${branch.timelineName}"`,
      });
    });

    if (scope === 'WORLD' || scope === 'SHARED') {
      this.hooks.onTimelineUpdated?.({
        ownershipScope: scope,
        timelineId: branch.timelineId,
        timelineName: branch.timelineName,
        action: 'branch_created',
        actorName: charRow.full_name,
        summary: `${charRow.full_name} mở nhánh "${branch.timelineName}" (${scope})`,
        version: branch.version,
      });
    }

    return { status: 200, ok: true, data: { branch, snapshotId } };
  }

  recordDecision(
    ctx: VerifiedSessionContext,
    input: {
      characterId: string;
      timelineId: string;
      storyId: string;
      tier: DecisionTier;
      choiceId: string;
      choiceLabel: string;
      impactScope?: string;
      entityType?: TimelineStateDelta['entityType'];
      entityId?: string;
      newValueSummary?: string;
      reason?: string;
      expectedVersion?: number;
      idempotencyKey?: string;
      clientForgeOverride?: unknown;
      bypassCanonLock?: unknown;
    }
  ): {
    status: number;
    ok: boolean;
    error?: string;
    data?: {
      decisionId: string;
      timelineVersion: number;
      affectedEventIds: string[];
    };
  } {
    if (input.clientForgeOverride !== undefined || input.bypassCanonLock !== undefined) {
      this.logAudit({
        accountId: ctx.account.accountId,
        timelineId: input.timelineId || 'unknown',
        action: 'record_decision',
        status: 'REJECTED_FORGERY',
        detail: 'Từ chối payload clientForgeOverride/bypassCanonLock.',
      });
      return {
        status: 400,
        ok: false,
        error: 'Từ chối dữ liệu: không chấp nhận payload vượt quyền hoặc giả mạo từ client.',
      };
    }

    const charRow = this.db.db
      .prepare('SELECT character_id, account_id, full_name FROM mp_characters WHERE character_id = ?')
      .get(input.characterId) as
      | { character_id: string; account_id: string; full_name: string }
      | undefined;

    if (!charRow || charRow.account_id !== ctx.account.accountId) {
      return {
        status: 403,
        ok: false,
        error: 'Từ chối: nhân vật không thuộc quyền sở hữu tài khoản hiện tại.',
      };
    }

    const row = this.db.db
      .prepare('SELECT * FROM timeline_branches WHERE timeline_id = ?')
      .get(input.timelineId) as BranchRow | undefined;
    if (!row) {
      return { status: 404, ok: false, error: 'Dòng thời gian không tồn tại.' };
    }
    const branch = rowToBranch(row);

    if (branch.status === 'ARCHIVED' || branch.status === 'INVALID') {
      return {
        status: 400,
        ok: false,
        error: 'Không thể ghi nhận quyết định mới vào dòng thời gian đã lưu trữ hoặc không hợp lệ.',
      };
    }

    if (!this.canMutateBranch(ctx, branch)) {
      this.logAudit({
        accountId: ctx.account.accountId,
        timelineId: branch.timelineId,
        action: 'record_decision',
        status: 'FORBIDDEN_RBAC',
        detail: `Tài khoản ${ctx.account.username} bị từ chối ghi lên nhánh ${branch.ownershipScope}`,
      });
      return {
        status: 403,
        ok: false,
        error: 'Từ chối phân quyền: bạn không có quyền tác động lên dòng thời gian này.',
      };
    }

    if (
      branch.compatibilityMode === 'CANON_STRICT' &&
      input.entityId &&
      LOCKED_STRICT_CANON_EVENTS.has(input.entityId)
    ) {
      this.logAudit({
        accountId: ctx.account.accountId,
        timelineId: branch.timelineId,
        sourceEventId: input.entityId,
        action: 'record_decision',
        status: 'REJECTED_CANON_STRICT',
        detail: `Từ chối ghi đè sự kiện CANON_STRICT ${input.entityId}`,
      });
      return {
        status: 400,
        ok: false,
        error: `Chế độ CANON_STRICT không cho phép thay đổi sự kiện lịch sử bị khóa "${input.entityId}".`,
      };
    }

    if (
      (branch.ownershipScope === 'WORLD' || branch.ownershipScope === 'SHARED') &&
      typeof input.expectedVersion === 'number' &&
      input.expectedVersion !== branch.version
    ) {
      return {
        status: 409,
        ok: false,
        error: `Xung đột phiên bản (expected=${input.expectedVersion}, server=${branch.version}). Vui lòng đồng bộ lại.`,
      };
    }

    const idemKey =
      input.idempotencyKey ||
      `mp_tl_dec::${ctx.account.accountId}::${branch.timelineId}::${input.choiceId}::${input.entityId ?? 'none'}`;

    const dup = this.db.db
      .prepare('SELECT 1 FROM timeline_decisions WHERE idempotency_key = ?')
      .get(idemKey);
    if (dup) {
      return {
        status: 409,
        ok: false,
        error: 'Quyết định này đã được ghi nhận trước đó (idempotency).',
      };
    }

    const nowIso = new Date().toISOString();
    const decisionId = `mpdec_${crypto.randomUUID().slice(0, 10)}`;
    const affectedEventIds: string[] = [];

    if (input.entityType === 'historical_event' && input.entityId && input.newValueSummary) {
      const visited = new Set<string>();
      const queue = [...(HISTORICAL_DEPENDENCY_GRAPH[input.entityId] ?? [])];
      while (queue.length > 0) {
        const dep = queue.shift()!;
        if (visited.has(dep)) continue;
        visited.add(dep);
        affectedEventIds.push(dep);
        branch.overrides.historicalOutcomesByEventId[dep] = {
          eventId: dep,
          status: 'altered',
          outcomeSummary: `Chịu ảnh hưởng dây chuyền từ ${input.entityId} trên nhánh "${branch.timelineName}".`,
          affectedDependentEventIds: HISTORICAL_DEPENDENCY_GRAPH[dep] ?? [],
          recalculatedAtIso: nowIso,
        };
        for (const nxt of HISTORICAL_DEPENDENCY_GRAPH[dep] ?? []) {
          if (!visited.has(nxt)) queue.push(nxt);
        }
      }
      branch.overrides.historicalOutcomesByEventId[input.entityId] = {
        eventId: input.entityId,
        status: 'altered',
        outcomeSummary: input.newValueSummary,
        affectedDependentEventIds: affectedEventIds,
        recalculatedAtIso: nowIso,
      };
    } else if (input.entityType === 'character_status' && input.entityId && input.newValueSummary) {
      branch.overrides.characterStatusOverrides[input.entityId] = {
        characterId: input.entityId,
        alive: !/hy sinh|mất tích|tử nạn/i.test(input.newValueSummary),
        statusNote: input.newValueSummary,
        updatedAtIso: nowIso,
      };
    } else if (input.entityType === 'story_flag' && input.entityId && input.newValueSummary !== undefined) {
      branch.overrides.storyFlagsByKey[input.entityId] = input.newValueSummary;
    }

    const newVersion = branch.version + 1;
    const newDivergence =
      input.tier === 'WORLD_CHANGING_DECISION'
        ? Math.max(branch.divergenceLevel, 5)
        : input.tier === 'HISTORICAL_DECISION'
          ? Math.max(branch.divergenceLevel, 4)
          : input.tier === 'MAJOR_DECISION'
            ? Math.max(branch.divergenceLevel, 3)
            : branch.divergenceLevel;

    this.db.runInTransaction(() => {
      const upd = this.db.db
        .prepare(
          `UPDATE timeline_branches
           SET overrides_json = ?, divergence_level = ?, version = ?, updated_at = ?
           WHERE timeline_id = ? AND version = ?`
        )
        .run(
          JSON.stringify(branch.overrides),
          newDivergence,
          newVersion,
          nowIso,
          branch.timelineId,
          branch.version
        );
      if (upd.changes === 0) {
        throw new Error('VERSION_CONFLICT');
      }

      this.db.db
        .prepare(
          `INSERT INTO timeline_decisions (
            decision_id, idempotency_key, timeline_id, account_id, character_id,
            story_id, tier, choice_id, choice_label, impact_scope, payload_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          decisionId,
          idemKey,
          branch.timelineId,
          ctx.account.accountId,
          input.characterId,
          input.storyId,
          input.tier,
          input.choiceId,
          input.choiceLabel,
          input.impactScope ?? 'personal',
          JSON.stringify({
            entityType: input.entityType ?? null,
            entityId: input.entityId ?? null,
            newValueSummary: input.newValueSummary ?? null,
            affectedEventIds,
          }),
          nowIso
        );

      if (input.entityType && input.entityId && input.newValueSummary) {
        this.db.db
          .prepare(
            `INSERT INTO timeline_state_deltas (
              delta_id, timeline_id, entity_type, entity_id, field, previous_summary,
              new_value_summary, cause_decision_id, cause_event_id, actor_account_id,
              reason, game_minutes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
          )
          .run(
            `dlt_${crypto.randomUUID().slice(0, 10)}`,
            branch.timelineId,
            input.entityType,
            input.entityId,
            'state',
            'Trạng thái trước cập nhật',
            input.newValueSummary,
            decisionId,
            input.entityId,
            ctx.account.accountId,
            input.reason || input.choiceLabel,
            nowIso
          );
      }

      this.logAudit({
        accountId: ctx.account.accountId,
        timelineId: branch.timelineId,
        sourceDecisionId: decisionId,
        sourceEventId: input.entityId ?? null,
        action: 'record_decision',
        status: 'OK',
        detail: `${charRow.full_name} ghi quyết định "${input.choiceLabel}" -> v${newVersion}`,
      });
    });

    if (branch.ownershipScope === 'WORLD' || branch.ownershipScope === 'SHARED') {
      this.hooks.onTimelineUpdated?.({
        ownershipScope: branch.ownershipScope,
        timelineId: branch.timelineId,
        timelineName: branch.timelineName,
        action: 'decision_recorded',
        actorName: charRow.full_name,
        summary: `${charRow.full_name}: "${input.choiceLabel}" trên "${branch.timelineName}"`,
        version: newVersion,
      });
    }

    return {
      status: 200,
      ok: true,
      data: {
        decisionId,
        timelineVersion: newVersion,
        affectedEventIds,
      },
    };
  }

  compareTimelines(
    ctx: VerifiedSessionContext | null,
    leftId: string,
    rightId: string,
    page: number = 1,
    pageSize: number = 6
  ): { status: number; ok: boolean; error?: string; data?: TimelineComparisonResult } {
    const leftRow = this.db.db
      .prepare('SELECT * FROM timeline_branches WHERE timeline_id = ?')
      .get(leftId) as BranchRow | undefined;
    const rightRow = this.db.db
      .prepare('SELECT * FROM timeline_branches WHERE timeline_id = ?')
      .get(rightId) as BranchRow | undefined;

    if (!leftRow || !rightRow) {
      return { status: 404, ok: false, error: 'Không tìm thấy một hoặc cả hai dòng thời gian.' };
    }
    const left = rowToBranch(leftRow);
    const right = rowToBranch(rightRow);
    if (!this.canReadBranch(ctx, left) || !this.canReadBranch(ctx, right)) {
      return { status: 403, ok: false, error: 'Không có quyền xem dữ liệu dòng thời gian riêng tư.' };
    }

    const diffEvents: TimelineComparisonResult['diffEvents'] = [];
    for (const id of new Set([
      ...Object.keys(left.overrides.historicalOutcomesByEventId),
      ...Object.keys(right.overrides.historicalOutcomesByEventId),
    ])) {
      const l = left.overrides.historicalOutcomesByEventId[id]?.outcomeSummary ?? '(Theo nguyên tác gốc)';
      const r = right.overrides.historicalOutcomesByEventId[id]?.outcomeSummary ?? '(Theo nguyên tác gốc)';
      if (l !== r) diffEvents.push({ eventId: id, leftOutcome: l, rightOutcome: r });
    }

    const diffCharacters: TimelineComparisonResult['diffCharacters'] = [];
    for (const id of new Set([
      ...Object.keys(left.overrides.characterStatusOverrides),
      ...Object.keys(right.overrides.characterStatusOverrides),
    ])) {
      const l = left.overrides.characterStatusOverrides[id]?.statusNote ?? 'Chuẩn';
      const r = right.overrides.characterStatusOverrides[id]?.statusNote ?? 'Chuẩn';
      if (l !== r) diffCharacters.push({ characterId: id, leftStatus: l, rightStatus: r });
    }

    const diffFlags: TimelineComparisonResult['diffFlags'] = [];
    for (const k of new Set([
      ...Object.keys(left.overrides.storyFlagsByKey),
      ...Object.keys(right.overrides.storyFlagsByKey),
    ])) {
      const l = String(left.overrides.storyFlagsByKey[k] ?? '—');
      const r = String(right.overrides.storyFlagsByKey[k] ?? '—');
      if (l !== r) diffFlags.push({ key: k, leftVal: l, rightVal: r });
    }

    const safePageSize = Math.max(1, Math.min(20, pageSize));
    const totalDiffItems = diffEvents.length + diffCharacters.length + diffFlags.length;
    const totalPages = Math.max(1, Math.ceil(totalDiffItems / safePageSize));
    const safePage = Math.max(1, Math.min(totalPages, page));
    const start = (safePage - 1) * safePageSize;

    return {
      status: 200,
      ok: true,
      data: {
        leftTimelineId: left.timelineId,
        leftTimelineName: left.timelineName,
        rightTimelineId: right.timelineId,
        rightTimelineName: right.timelineName,
        diffEvents: diffEvents.slice(start, start + safePageSize),
        diffCharacters: diffCharacters.slice(start, start + safePageSize),
        diffNpcMemories: [],
        diffRelationships: [],
        diffFlags: diffFlags.slice(start, start + safePageSize),
        page: safePage,
        pageSize: safePageSize,
        totalDiffItems,
        totalPages,
      },
    };
  }

  archiveOrRestore(
    ctx: VerifiedSessionContext,
    input: { timelineId: string; archive: boolean }
  ): { status: number; ok: boolean; error?: string; data?: TimelineBranch } {
    if (input.timelineId === 'tl_root_canon_1991' && input.archive) {
      return {
        status: 400,
        ok: false,
        error: 'Không được lưu trữ đóng băng dòng thời gian gốc (Root Canon).',
      };
    }

    const row = this.db.db
      .prepare('SELECT * FROM timeline_branches WHERE timeline_id = ?')
      .get(input.timelineId) as BranchRow | undefined;
    if (!row) {
      return { status: 404, ok: false, error: 'Không tìm thấy dòng thời gian.' };
    }
    const branch = rowToBranch(row);
    const isOwnerOrMod =
      branch.ownerPlayerId === ctx.account.accountId || ctx.account.role === 'moderator';
    if (!isOwnerOrMod) {
      return {
        status: 403,
        ok: false,
        error: 'Chỉ chủ sở hữu hoặc điều phối viên mới được lưu trữ/khôi phục nhánh này.',
      };
    }

    const nowIso = new Date().toISOString();
    const nextStatus = input.archive ? 'ARCHIVED' : 'ACTIVE';
    const nextVersion = branch.version + 1;

    this.db.runInTransaction(() => {
      if (input.archive) {
        this.db.db
          .prepare(
            `INSERT INTO timeline_snapshots (
              snapshot_id, timeline_id, checksum, label, delta_count, branch_copy_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            `snap_arch_${crypto.randomUUID().slice(0, 8)}`,
            branch.timelineId,
            computeSimpleChecksum(JSON.stringify(branch)),
            `Sao lưu trước khi lưu trữ "${branch.timelineName}"`,
            0,
            JSON.stringify(branch),
            nowIso
          );
      }

      this.db.db
        .prepare('UPDATE timeline_branches SET status = ?, version = ?, updated_at = ? WHERE timeline_id = ?')
        .run(nextStatus, nextVersion, nowIso, branch.timelineId);

      this.logAudit({
        accountId: ctx.account.accountId,
        timelineId: branch.timelineId,
        action: input.archive ? 'archive_timeline' : 'restore_timeline',
        status: 'OK',
        detail: `${input.archive ? 'Lưu trữ an toàn' : 'Mở lại'} nhánh "${branch.timelineName}"`,
      });
    });

    branch.status = nextStatus;
    branch.version = nextVersion;
    branch.updatedAt = nowIso;
    return { status: 200, ok: true, data: branch };
  }

  recoverFromSnapshot(
    ctx: VerifiedSessionContext,
    input: { snapshotId: string }
  ): {
    status: number;
    ok: boolean;
    error?: string;
    data?: { branch: TimelineBranch; preservedDecisionsCount: number };
  } {
    const snapRow = this.db.db
      .prepare('SELECT * FROM timeline_snapshots WHERE snapshot_id = ?')
      .get(input.snapshotId) as
      | { snapshot_id: string; timeline_id: string; label: string; branch_copy_json: string }
      | undefined;

    if (!snapRow) {
      return { status: 404, ok: false, error: 'Không tìm thấy ảnh chụp phục hồi.' };
    }

    const currentRow = this.db.db
      .prepare('SELECT * FROM timeline_branches WHERE timeline_id = ?')
      .get(snapRow.timeline_id) as BranchRow | undefined;
    if (!currentRow) {
      return { status: 404, ok: false, error: 'Nhánh đích không còn tồn tại.' };
    }

    const currentBranch = rowToBranch(currentRow);
    const isOwnerOrMod =
      currentBranch.ownerPlayerId === ctx.account.accountId || ctx.account.role === 'moderator';
    if (!isOwnerOrMod) {
      return {
        status: 403,
        ok: false,
        error: 'Từ chối: bạn không có quyền phục hồi ảnh chụp cho dòng thời gian này.',
      };
    }

    const snapBranch = JSON.parse(snapRow.branch_copy_json) as TimelineBranch;
    const nowIso = new Date().toISOString();
    const nextVersion = currentBranch.version + 1;

    this.db.runInTransaction(() => {
      this.db.db
        .prepare(
          `UPDATE timeline_branches
           SET overrides_json = ?, divergence_level = ?, status = 'ACTIVE', version = ?, updated_at = ?
           WHERE timeline_id = ?`
        )
        .run(
          JSON.stringify(snapBranch.overrides),
          snapBranch.divergenceLevel,
          nextVersion,
          nowIso,
          currentBranch.timelineId
        );

      this.logAudit({
        accountId: ctx.account.accountId,
        timelineId: currentBranch.timelineId,
        action: 'recover_from_snapshot',
        status: 'OK',
        detail: `Phục hồi từ "${snapRow.label}" mà vẫn giữ nguyên lịch sử quyết định.`,
      });
    });

    const decCountRow = this.db.db
      .prepare('SELECT COUNT(*) AS cnt FROM timeline_decisions WHERE timeline_id = ?')
      .get(currentBranch.timelineId) as { cnt: number };

    const restored: TimelineBranch = {
      ...currentBranch,
      overrides: snapBranch.overrides,
      divergenceLevel: snapBranch.divergenceLevel,
      status: 'ACTIVE',
      version: nextVersion,
      updatedAt: nowIso,
    };

    return {
      status: 200,
      ok: true,
      data: {
        branch: restored,
        preservedDecisionsCount: Number(decCountRow.cnt),
      },
    };
  }
}
