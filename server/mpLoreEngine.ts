import crypto from 'node:crypto';
import type {
  DiscoveryMethod,
  HistoricalBranchKind,
  HistoricalEra,
  HistoricalEventRecord,
  HistoricalRevisionRecord,
  LoreActorRole,
  LoreBackupSnapshot,
  LoreEntityCategory,
  LoreEntryRecord,
  LoreGraphNode,
  LoreGraphSubgraph,
  LoreRelationEdge,
  LoreSecretTier,
  LoreVerificationStatus,
  PaginatedResult,
  PlayerDiscoveryState,
  PlayerLoreKnowledgeEntry,
  PublicHistoricalEventView,
  PublicLoreEntryView,
} from '../src/types/lore';
import { LORE_SCHEMA_VERSION } from '../src/types/lore';
import { getLocationById } from '../src/world/worldCatalog';
import type { VerifiedSessionContext } from './mpAuth';
import type { MpDatabase } from './mpDatabase';

export interface LoreBroadcastHooks {
  onLoreUpdated?: (payload: {
    scope: 'shared' | 'discovery';
    entityId: string;
    actorName: string;
    summary: string;
  }) => void;
}

function resolveLoreRole(ctx: VerifiedSessionContext | null): LoreActorRole {
  if (!ctx) return 'player';
  const role = String(ctx.account.role || 'player');
  if (role === 'admin' || role === 'moderator') {
    return 'admin';
  }
  return 'player';
}

function isSecretUnlockedRow(
  secretTier: LoreSecretTier,
  knowledgeState: PlayerDiscoveryState | undefined,
  role: LoreActorRole
): boolean {
  if (role === 'admin' || role === 'system_internal') return true;
  if (secretTier === 'public') return true;
  if (!knowledgeState || knowledgeState === 'unseen') return false;
  if (secretTier === 'restricted') return true;
  return (
    knowledgeState === 'verified' ||
    knowledgeState === 'discovered_suppressed' ||
    knowledgeState === 'shared_with_others'
  );
}

export class MpLoreEngine {
  private readonly db: MpDatabase;
  private hooks: LoreBroadcastHooks = {};

  constructor(database: MpDatabase) {
    this.db = database;
  }

  setBroadcastHooks(hooks: LoreBroadcastHooks): void {
    this.hooks = hooks;
  }

  private getPlayerKnowledgeMap(
    accountId: string | null,
    characterId: string | null
  ): Record<string, PlayerLoreKnowledgeEntry> {
    if (!accountId) return {};
    const rows = (
      characterId
        ? this.db.db
            .prepare(
              'SELECT entity_id, payload_json FROM player_lore_discoveries WHERE account_id = ? AND character_id = ?'
            )
            .all(accountId, characterId)
        : this.db.db
            .prepare('SELECT entity_id, payload_json FROM player_lore_discoveries WHERE account_id = ?')
            .all(accountId)
    ) as Array<{ entity_id: string; payload_json: string }>;

    const map: Record<string, PlayerLoreKnowledgeEntry> = {};
    for (const r of rows) {
      try {
        map[r.entity_id] = JSON.parse(r.payload_json) as PlayerLoreKnowledgeEntry;
      } catch {
        // Ignore malformed discovery row
      }
    }
    return map;
  }

  listEras(ctx: VerifiedSessionContext | null, characterId: string | null): HistoricalEra[] {
    const role = resolveLoreRole(ctx);
    const knowledge = this.getPlayerKnowledgeMap(ctx?.account.accountId ?? null, characterId);
    const rows = this.db.db
      .prepare('SELECT payload_json, era_category, is_explored_by_default FROM lore_eras ORDER BY order_index ASC')
      .all() as Array<{ payload_json: string; era_category: string; is_explored_by_default: number }>;

    const out: HistoricalEra[] = [];
    for (const r of rows) {
      const era = JSON.parse(r.payload_json) as HistoricalEra;
      if (
        role === 'admin' ||
        role === 'system_internal' ||
        r.era_category !== 'undiscovered' ||
        Boolean(r.is_explored_by_default) ||
        era.majorEventIds.some((id) => Boolean(knowledge[id]))
      ) {
        out.push(era);
      }
    }
    return out;
  }

  queryTimelineEvents(opts: {
    ctx: VerifiedSessionContext | null;
    characterId: string | null;
    eraId?: string;
    verificationStatus?: string;
    searchQuery?: string;
    page?: number;
    pageSize?: number;
  }): PaginatedResult<PublicHistoricalEventView> {
    const startedAt = Date.now();
    const role = resolveLoreRole(opts.ctx);
    const knowledge = this.getPlayerKnowledgeMap(opts.ctx?.account.accountId ?? null, opts.characterId);
    const page = Math.max(1, Number(opts.page ?? 1));
    const pageSize = Math.max(1, Math.min(20, Number(opts.pageSize ?? 6)));

    const erasMap = new Map<string, HistoricalEra>();
    for (const r of this.db.db.prepare('SELECT era_id, payload_json FROM lore_eras').all() as Array<{
      era_id: string;
      payload_json: string;
    }>) {
      erasMap.set(r.era_id, JSON.parse(r.payload_json) as HistoricalEra);
    }

    const where: string[] = [];
    const params: Array<string | number> = [];
    if (opts.eraId && opts.eraId !== 'all') {
      where.push('era_id = ?');
      params.push(opts.eraId);
    }
    if (opts.verificationStatus && opts.verificationStatus !== 'all') {
      where.push('verification_status = ?');
      params.push(opts.verificationStatus);
    }
    if (opts.searchQuery && opts.searchQuery.trim()) {
      where.push('(LOWER(title) LIKE ? OR LOWER(summary) LIKE ?)');
      const pat = `%${opts.searchQuery.trim().toLowerCase()}%`;
      params.push(pat, pat);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = this.db.db
      .prepare(`SELECT payload_json FROM lore_events ${whereSql} ORDER BY world_minutes ASC`)
      .all(...params) as Array<{ payload_json: string }>;

    const revRows = this.db.db
      .prepare(
        "SELECT * FROM lore_revisions WHERE target_type = 'event' AND branch_kind IN ('shared_multiplayer', 'current_world', 'personal') ORDER BY created_at ASC"
      )
      .all() as Array<{
      revision_id: string;
      branch_id: string;
      branch_kind: HistoricalBranchKind;
      target_id: string;
      actor_account_id: string;
      new_state_json: string;
    }>;

    const visible: PublicHistoricalEventView[] = [];
    for (const r of rows) {
      const raw = JSON.parse(r.payload_json) as HistoricalEventRecord;
      const era = erasMap.get(raw.eraId);
      const unlocked = isSecretUnlockedRow(
        raw.secretTier,
        knowledge[raw.eventId]?.knowledgeState,
        role
      );

      if (era?.eraCategory === 'undiscovered' && !unlocked && role !== 'admin') {
        continue;
      }

      let effectiveOutcome = raw.outcome;
      let effectiveStatus = raw.verificationStatus;
      let effectiveTruth = raw.truthState;
      let isRevised = false;

      for (const rev of revRows) {
        if (rev.target_id !== raw.eventId) continue;
        if (
          rev.branch_kind === 'personal' &&
          rev.actor_account_id !== opts.ctx?.account.accountId
        ) {
          continue;
        }
        try {
          const patch = JSON.parse(rev.new_state_json) as Partial<HistoricalEventRecord>;
          if (typeof patch.outcome === 'string') effectiveOutcome = patch.outcome;
          if (patch.verificationStatus) effectiveStatus = patch.verificationStatus;
          if (patch.truthState) effectiveTruth = patch.truthState;
          isRevised = true;
        } catch {
          // Ignore malformed patch
        }
      }

      visible.push({
        eventId: raw.eventId,
        eraId: raw.eraId,
        eraName: era?.name ?? raw.eraId,
        title: raw.title,
        summary: raw.summary,
        occurredTimeLabel: raw.occurredTimeLabel,
        worldMinutes: raw.worldMinutes,
        durationLabel: raw.durationLabel,
        locationId: raw.locationId,
        locationName: getLocationById(raw.locationId)?.name ?? raw.locationId,
        participantEntityIds: raw.participantEntityIds,
        organizationIds: raw.organizationIds,
        cause: raw.cause,
        recordedProgression: raw.recordedProgression,
        outcome: effectiveOutcome,
        longTermConsequences: raw.longTermConsequences,
        sourceInfo: raw.sourceInfo,
        perspectives: raw.perspectives,
        verificationStatus: effectiveStatus,
        truthState: effectiveTruth,
        secretTier: raw.secretTier,
        secretUnlocked: unlocked,
        secretDetail: unlocked ? (raw.secretDetail ?? null) : null,
        isRevisedFromOriginal: isRevised,
        originalOutcomeSummary: isRevised ? raw.outcome : null,
        version: raw.version,
        updatedAt: raw.updatedAt,
      });
    }

    const totalItems = visible.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;

    return {
      items: visible.slice(start, start + pageSize),
      page: safePage,
      pageSize,
      totalItems,
      totalPages,
      hasMore: safePage < totalPages,
      queryTimeMs: Math.max(0, Date.now() - startedAt),
      cacheHit: false,
    };
  }

  private toPublicEntry(
    raw: LoreEntryRecord,
    eraName: string,
    knowledge: Record<string, PlayerLoreKnowledgeEntry>,
    role: LoreActorRole
  ): PublicLoreEntryView {
    const pk = knowledge[raw.entityId] ?? null;
    const unlocked = isSecretUnlockedRow(raw.secretTier, pk?.knowledgeState, role);
    const hiddenUnknown = raw.secretTier === 'secret' && !unlocked && raw.verificationStatus === 'UNKNOWN';
    const revExists = Boolean(
      this.db.db.prepare('SELECT revision_id FROM lore_revisions WHERE target_id = ? LIMIT 1').get(raw.entityId)
    );

    return {
      entityId: raw.entityId,
      category: raw.category,
      subType: raw.subType,
      title: hiddenUnknown ? 'Hồ sơ bí ẩn chưa được giải mã' : raw.title,
      shortSummary: hiddenUnknown
        ? 'Hãy điều tra thêm tại hiện trường hoặc hỏi nhân vật liên quan để mở khóa.'
        : raw.shortSummary,
      body: hiddenUnknown
        ? 'Tư liệu này chưa từng được công bố trong sử sách chính thống.'
        : raw.body,
      secretUnlocked: unlocked,
      secretContent: unlocked ? (raw.secretContent ?? null) : null,
      secretTier: raw.secretTier,
      eraId: raw.eraId,
      eraName,
      timeLabel: raw.timeLabel,
      originSource: raw.originSource,
      verificationStatus: raw.verificationStatus,
      worldScope: raw.worldScope,
      linkedLocationId: raw.linkedLocationId,
      linkedNpcId: raw.linkedNpcId,
      linkedGroupId: raw.linkedGroupId,
      linkedStoryEventId: raw.linkedStoryEventId,
      perspectives: raw.perspectives,
      relatedEntityIds: raw.relatedEntityIds,
      tags: raw.tags,
      investigationHint: unlocked ? null : (raw.discoveryRequirement?.investigationHint ?? null),
      playerKnowledge: pk,
      hasDynamicRevisions: revExists,
      version: raw.version,
      updatedAt: raw.updatedAt,
    };
  }

  queryEncyclopedia(opts: {
    ctx: VerifiedSessionContext | null;
    characterId: string | null;
    category?: LoreEntityCategory | 'all';
    eraId?: string | 'all';
    verificationStatus?: string;
    searchQuery?: string;
    page?: number;
    pageSize?: number;
  }): PaginatedResult<PublicLoreEntryView> {
    const startedAt = Date.now();
    const role = resolveLoreRole(opts.ctx);
    const knowledge = this.getPlayerKnowledgeMap(opts.ctx?.account.accountId ?? null, opts.characterId);
    const page = Math.max(1, Number(opts.page ?? 1));
    const pageSize = Math.max(1, Math.min(20, Number(opts.pageSize ?? 6)));

    const erasMap = new Map<string, string>();
    for (const r of this.db.db.prepare('SELECT era_id, name FROM lore_eras').all() as Array<{
      era_id: string;
      name: string;
    }>) {
      erasMap.set(r.era_id, r.name);
    }

    const where: string[] = [];
    const params: Array<string | number> = [];
    if (opts.category && opts.category !== 'all') {
      where.push('category = ?');
      params.push(opts.category);
    }
    if (opts.eraId && opts.eraId !== 'all') {
      where.push('era_id = ?');
      params.push(opts.eraId);
    }
    if (opts.verificationStatus && opts.verificationStatus !== 'all') {
      where.push('verification_status = ?');
      params.push(opts.verificationStatus);
    }
    if (opts.searchQuery && opts.searchQuery.trim()) {
      where.push('(LOWER(title) LIKE ? OR LOWER(short_summary) LIKE ? OR LOWER(body) LIKE ?)');
      const pat = `%${opts.searchQuery.trim().toLowerCase()}%`;
      params.push(pat, pat, pat);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const countRow = this.db.db
      .prepare(`SELECT COUNT(*) as total FROM lore_entries ${whereSql}`)
      .get(...params) as { total: number };
    const totalItems = Number(countRow?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const rows = this.db.db
      .prepare(`SELECT payload_json FROM lore_entries ${whereSql} ORDER BY title ASC LIMIT ? OFFSET ?`)
      .all(...params, pageSize, offset) as Array<{ payload_json: string }>;

    const items = rows.map((r) => {
      const raw = JSON.parse(r.payload_json) as LoreEntryRecord;
      return this.toPublicEntry(raw, erasMap.get(raw.eraId) ?? raw.eraId, knowledge, role);
    });

    return {
      items,
      page: safePage,
      pageSize,
      totalItems,
      totalPages,
      hasMore: safePage < totalPages,
      queryTimeMs: Math.max(0, Date.now() - startedAt),
      cacheHit: false,
    };
  }

  getEntryDetail(
    ctx: VerifiedSessionContext | null,
    characterId: string | null,
    entityId: string
  ): { ok: boolean; status: number; error?: string; data?: PublicLoreEntryView } {
    const row = this.db.db
      .prepare('SELECT payload_json, era_id FROM lore_entries WHERE entity_id = ?')
      .get(entityId) as { payload_json: string; era_id: string } | undefined;
    if (!row) {
      return { ok: false, status: 404, error: `Không tìm thấy mục tri thức "${entityId}".` };
    }
    const eraRow = this.db.db
      .prepare('SELECT name FROM lore_eras WHERE era_id = ?')
      .get(row.era_id) as { name: string } | undefined;

    const role = resolveLoreRole(ctx);
    const knowledge = this.getPlayerKnowledgeMap(ctx?.account.accountId ?? null, characterId);
    const raw = JSON.parse(row.payload_json) as LoreEntryRecord;
    return {
      ok: true,
      status: 200,
      data: this.toPublicEntry(raw, eraRow?.name ?? row.era_id, knowledge, role),
    };
  }

  queryGraphNeighbors(opts: {
    ctx: VerifiedSessionContext | null;
    characterId: string | null;
    rootEntityId: string;
    maxDepth?: number;
    maxNodes?: number;
  }): LoreGraphSubgraph {
    const role = resolveLoreRole(opts.ctx);
    const knowledge = this.getPlayerKnowledgeMap(opts.ctx?.account.accountId ?? null, opts.characterId);
    const maxDepth = Math.max(1, Math.min(2, Number(opts.maxDepth ?? 2)));
    const maxNodes = Math.max(4, Math.min(25, Number(opts.maxNodes ?? 16)));

    const edgesRows = this.db.db
      .prepare('SELECT payload_json FROM lore_relations')
      .all() as Array<{ payload_json: string }>;
    const allEdges = edgesRows.map((r) => JSON.parse(r.payload_json) as LoreRelationEdge);

    const entryTierRows = this.db.db
      .prepare('SELECT entity_id, title, secret_tier, verification_status FROM lore_entries')
      .all() as Array<{
      entity_id: string;
      title: string;
      secret_tier: LoreSecretTier;
      verification_status: LoreVerificationStatus;
    }>;
    const entryMeta = new Map(entryTierRows.map((e) => [e.entity_id, e]));

    const eventTierRows = this.db.db
      .prepare('SELECT event_id, title, secret_tier, verification_status FROM lore_events')
      .all() as Array<{
      event_id: string;
      title: string;
      secret_tier: LoreSecretTier;
      verification_status: LoreVerificationStatus;
    }>;
    const eventMeta = new Map(eventTierRows.map((e) => [e.event_id, e]));

    const isEdgeAllowed = (edge: LoreRelationEdge): boolean => {
      if (role === 'admin' || role === 'system_internal') return true;
      if (edge.secretTier === 'public') return true;
      const checkId = (id: string): boolean => {
        const em = entryMeta.get(id);
        if (em) return isSecretUnlockedRow(em.secret_tier, knowledge[id]?.knowledgeState, role);
        const ev = eventMeta.get(id);
        if (ev) return isSecretUnlockedRow(ev.secret_tier, knowledge[id]?.knowledgeState, role);
        return false;
      };
      return checkId(edge.sourceEntityId) || checkId(edge.targetEntityId);
    };

    const visited = new Map<string, number>([[opts.rootEntityId, 0]]);
    const queue: Array<{ id: string; depth: number }> = [{ id: opts.rootEntityId, depth: 0 }];
    const edgesOut = new Map<string, LoreRelationEdge>();
    let truncated = false;

    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur.depth >= maxDepth) continue;

      for (const edge of allEdges) {
        if (!isEdgeAllowed(edge)) continue;
        const neighbor =
          edge.sourceEntityId === cur.id
            ? edge.targetEntityId
            : edge.targetEntityId === cur.id
              ? edge.sourceEntityId
              : null;
        if (!neighbor) continue;

        if (!visited.has(neighbor)) {
          if (visited.size >= maxNodes) {
            truncated = true;
            continue;
          }
          visited.set(neighbor, cur.depth + 1);
          queue.push({ id: neighbor, depth: cur.depth + 1 });
        }
        edgesOut.set(edge.relationId, edge);
      }
    }

    const nodes: LoreGraphNode[] = [];
    for (const [id, depth] of visited.entries()) {
      const em = entryMeta.get(id);
      if (em) {
        const unlocked = isSecretUnlockedRow(em.secret_tier, knowledge[id]?.knowledgeState, role);
        nodes.push({
          entityId: id,
          title: em.secret_tier === 'secret' && !unlocked ? 'Thực thể bị niêm phong' : em.title,
          kind: 'lore_entry',
          verificationStatus: em.verification_status,
          secretUnlocked: unlocked,
          depth,
        });
        continue;
      }
      const ev = eventMeta.get(id);
      if (ev) {
        const unlocked = isSecretUnlockedRow(ev.secret_tier, knowledge[id]?.knowledgeState, role);
        nodes.push({
          entityId: id,
          title: ev.secret_tier === 'secret' && !unlocked ? 'Sự kiện lịch sử ẩn' : ev.title,
          kind: 'historical_event',
          verificationStatus: ev.verification_status,
          secretUnlocked: unlocked,
          depth,
        });
        continue;
      }
      nodes.push({
        entityId: id,
        title: id,
        kind: id.startsWith('npc_') ? 'npc' : id.startsWith('loc_') ? 'location' : 'group',
        verificationStatus: 'VERIFIED',
        secretUnlocked: true,
        depth,
      });
    }

    return {
      rootEntityId: opts.rootEntityId,
      nodes,
      edges: Array.from(edgesOut.values()),
      truncatedForBudget: truncated,
    };
  }

  discoverLore(
    ctx: VerifiedSessionContext,
    input: {
      characterId: string;
      entityId: string;
      method: DiscoveryMethod;
      sourceId: string;
      note?: string;
      idempotencyKey?: string;
      shareWithWorld?: boolean;
    }
  ): {
    ok: boolean;
    status: number;
    error?: string;
    data?: { knowledge: PlayerLoreKnowledgeEntry; duplicateIdempotent?: boolean };
  } {
    if (!input.characterId || !input.entityId) {
      return { ok: false, status: 400, error: 'Thiếu characterId hoặc entityId.' };
    }

    const charRow = this.db.db
      .prepare('SELECT character_id, account_id, full_name FROM mp_characters WHERE character_id = ?')
      .get(input.characterId) as { character_id: string; account_id: string; full_name: string } | undefined;
    if (charRow && charRow.account_id !== ctx.account.accountId) {
      return { ok: false, status: 403, error: 'Không được phép mở khóa tri thức cho nhân vật của người chơi khác.' };
    }

    if (input.idempotencyKey) {
      const dup = this.db.db
        .prepare('SELECT result_json FROM idempotency_keys WHERE idempotency_key = ? AND account_id = ?')
        .get(input.idempotencyKey, ctx.account.accountId) as { result_json: string } | undefined;
      if (dup) {
        const cached = JSON.parse(dup.result_json) as PlayerLoreKnowledgeEntry;
        return { ok: true, status: 200, data: { knowledge: cached, duplicateIdempotent: true } };
      }
    }

    const entryRow = this.db.db
      .prepare('SELECT verification_status, secret_tier, title FROM lore_entries WHERE entity_id = ?')
      .get(input.entityId) as
      | { verification_status: LoreVerificationStatus; secret_tier: LoreSecretTier; title: string }
      | undefined;
    const eventRow = this.db.db
      .prepare('SELECT verification_status, secret_tier, title FROM lore_events WHERE event_id = ?')
      .get(input.entityId) as
      | { verification_status: LoreVerificationStatus; secret_tier: LoreSecretTier; title: string }
      | undefined;

    if (!entryRow && !eventRow) {
      return { ok: false, status: 404, error: `Thực thể lore "${input.entityId}" không tồn tại.` };
    }

    const verStatus = entryRow?.verification_status ?? eventRow!.verification_status;
    const title = entryRow?.title ?? eventRow!.title;
    const now = new Date().toISOString();

    const prevRow = this.db.db
      .prepare(
        'SELECT payload_json FROM player_lore_discoveries WHERE account_id = ? AND character_id = ? AND entity_id = ?'
      )
      .get(ctx.account.accountId, input.characterId, input.entityId) as { payload_json: string } | undefined;

    const prev = prevRow ? (JSON.parse(prevRow.payload_json) as PlayerLoreKnowledgeEntry) : null;
    const methods = Array.from(new Set([...(prev?.discoveredVia ?? []), input.method]));
    const sources = Array.from(new Set([...(prev?.consultedSourceIds ?? []), input.sourceId || 'khảo sát thực địa']));

    let nextState: PlayerDiscoveryState = prev?.knowledgeState ?? 'known';
    let score = prev?.verificationScore ?? 45;

    if (verStatus === 'RUMORED' || verStatus === 'LEGENDARY') {
      nextState = input.method === 'cross_check_sources' && sources.length >= 2 ? 'doubted' : 'read_unverified';
      score = Math.min(55, 25 + sources.length * 10);
    } else if (verStatus === 'SUPPRESSED') {
      nextState =
        sources.length >= 2 ||
        input.method === 'explore_secret_loc' ||
        input.method === 'complete_investigation'
          ? 'discovered_suppressed'
          : 'read_unverified';
      score = nextState === 'discovered_suppressed' ? 88 : 55;
    } else if (
      (input.method === 'cross_check_sources' || input.method === 'complete_investigation') &&
      sources.length >= 2
    ) {
      nextState = 'verified';
      score = 95;
    } else if (input.shareWithWorld) {
      nextState = 'shared_with_others';
      score = Math.max(score, 75);
    }

    const knowledge: PlayerLoreKnowledgeEntry = {
      entityId: input.entityId,
      knowledgeState: nextState,
      discoveredVia: methods,
      consultedSourceIds: sources,
      verificationScore: score,
      notes: [...(prev?.notes ?? []), ...(input.note ? [input.note.slice(0, 200)] : [])].slice(-12),
      sharedToAccountIds: prev?.sharedToAccountIds ?? [],
      firstDiscoveredAtGameMinutes: prev?.firstDiscoveredAtGameMinutes ?? 0,
      updatedAt: now,
    };

    this.db.runInTransaction(() => {
      this.db.db
        .prepare(`
          INSERT INTO player_lore_discoveries (account_id, character_id, entity_id, knowledge_state, verification_score, payload_json, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(account_id, character_id, entity_id) DO UPDATE SET
            knowledge_state = excluded.knowledge_state,
            verification_score = excluded.verification_score,
            payload_json = excluded.payload_json,
            updated_at = excluded.updated_at
        `)
        .run(
          ctx.account.accountId,
          input.characterId,
          input.entityId,
          knowledge.knowledgeState,
          knowledge.verificationScore,
          JSON.stringify(knowledge),
          now
        );

      if (input.idempotencyKey) {
        this.db.db
          .prepare('INSERT OR IGNORE INTO idempotency_keys (idempotency_key, account_id, action, result_json, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(input.idempotencyKey, ctx.account.accountId, 'lore_discover', JSON.stringify(knowledge), now);
      }

      this.db.db
        .prepare('INSERT INTO lore_audit_logs (audit_id, account_id, actor_role, action, target_id, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(
          `laud_${crypto.randomUUID().slice(0, 12)}`,
          ctx.account.accountId,
          resolveLoreRole(ctx),
          'discover_lore',
          input.entityId,
          'allowed',
          `Khám phá "${title}" qua ${input.method} -> ${nextState}`,
          now
        );
    });

    if (input.shareWithWorld) {
      this.hooks.onLoreUpdated?.({
        scope: 'discovery',
        entityId: input.entityId,
        actorName: charRow?.full_name ?? ctx.account.displayName,
        summary: `${charRow?.full_name ?? ctx.account.displayName} đã chia sẻ phát hiện về "${title}".`,
      });
    }

    return { ok: true, status: 200, data: { knowledge } };
  }

  applyDynamicHistoryRevision(
    ctx: VerifiedSessionContext,
    input: {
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
    }
  ): {
    ok: boolean;
    status: number;
    error?: string;
    data?: { revision: HistoricalRevisionRecord; duplicateIdempotent?: boolean };
  } {
    const role = resolveLoreRole(ctx);
    const now = new Date().toISOString();

    // RBAC server-authoritative checks
    if (input.branchKind === 'original') {
      return {
        ok: false,
        status: 403,
        error: 'Hồ sơ lịch sử gốc (Original Historical Record) là bất biến.',
      };
    }

    const isSharedWrite =
      input.branchKind === 'shared_multiplayer' || input.branchKind === 'current_world';

    if (isSharedWrite && role !== 'admin') {
      const validSharedEvent = input.linkedStoryEventId
        ? Boolean(
            this.db.db
              .prepare('SELECT event_id FROM shared_events WHERE event_id = ?')
              .get(input.linkedStoryEventId)
          )
        : false;
      if (!validSharedEvent) {
        this.db.db
          .prepare('INSERT INTO lore_audit_logs (audit_id, account_id, actor_role, action, target_id, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(
            `laud_${crypto.randomUUID().slice(0, 12)}`,
            ctx.account.accountId,
            role,
            'apply_dynamic_history',
            input.targetId,
            'rejected',
            'Từ chối sửa trực tiếp lịch sử thế giới chung không qua sự kiện hợp lệ.',
            now
          );
        return {
          ok: false,
          status: 403,
          error: 'Từ chối phân quyền (403): Người chơi không có quyền sửa trực tiếp Lịch sử Thế giới Chung.',
        };
      }
    }

    if (input.idempotencyKey) {
      const dup = this.db.db
        .prepare('SELECT result_json FROM idempotency_keys WHERE idempotency_key = ? AND account_id = ?')
        .get(input.idempotencyKey, ctx.account.accountId) as { result_json: string } | undefined;
      if (dup) {
        return {
          ok: true,
          status: 200,
          data: {
            revision: JSON.parse(dup.result_json) as HistoricalRevisionRecord,
            duplicateIdempotent: true,
          },
        };
      }
    }

    const eventRow =
      input.targetType === 'event'
        ? (this.db.db.prepare('SELECT payload_json FROM lore_events WHERE event_id = ?').get(input.targetId) as
            | { payload_json: string }
            | undefined)
        : undefined;
    const entryRow =
      input.targetType === 'lore_entry'
        ? (this.db.db.prepare('SELECT payload_json FROM lore_entries WHERE entity_id = ?').get(input.targetId) as
            | { payload_json: string }
            | undefined)
        : undefined;
    if (!eventRow && !entryRow) {
      return { ok: false, status: 404, error: `Không tìm thấy mục lịch sử "${input.targetId}".` };
    }

    const prevJson = eventRow
      ? JSON.stringify({ outcome: (JSON.parse(eventRow.payload_json) as HistoricalEventRecord).outcome })
      : JSON.stringify({ body: (JSON.parse(entryRow!.payload_json) as LoreEntryRecord).body });
    const nextJson = eventRow
      ? JSON.stringify({ outcome: input.newOutcomeOrBody })
      : JSON.stringify({ body: input.newOutcomeOrBody });

    const charRow = this.db.db
      .prepare('SELECT full_name FROM mp_characters WHERE character_id = ? AND account_id = ?')
      .get(input.characterId, ctx.account.accountId) as { full_name: string } | undefined;
    const actorName = charRow?.full_name ?? ctx.account.displayName;

    const revisionId = `srev_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const branchId = isSharedWrite ? 'branch_shared_world' : `branch_${input.branchKind}_${input.characterId}`;
    const revision: HistoricalRevisionRecord = {
      revisionId,
      branchId,
      branchKind: input.branchKind,
      targetType: input.targetType,
      targetId: input.targetId,
      cause: input.cause,
      actorId: ctx.account.accountId,
      actorType: 'player',
      actorName,
      gameMinutes: 0,
      timestamp: now,
      impactScope: input.impactScope,
      previousStateJson: prevJson,
      newStateJson: nextJson,
      directConsequence: input.directConsequence,
      longTermConsequence: input.longTermConsequence,
      provenanceId: `sprov_${revisionId}`,
      linkedStoryEventId: input.linkedStoryEventId,
      version: 1,
    };

    this.db.runInTransaction(() => {
      this.db.db
        .prepare(`
          INSERT INTO lore_revisions (
            revision_id, branch_id, branch_kind, target_type, target_id,
            actor_account_id, actor_role, actor_name, game_minutes, impact_scope,
            previous_state_json, new_state_json, direct_consequence, long_term_consequence,
            linked_story_event_id, version, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          revision.revisionId,
          revision.branchId,
          revision.branchKind,
          revision.targetType,
          revision.targetId,
          ctx.account.accountId,
          role,
          actorName,
          0,
          revision.impactScope,
          revision.previousStateJson,
          revision.newStateJson,
          revision.directConsequence,
          revision.longTermConsequence,
          revision.linkedStoryEventId ?? null,
          1,
          now
        );

      if (input.idempotencyKey) {
        this.db.db
          .prepare('INSERT OR IGNORE INTO idempotency_keys (idempotency_key, account_id, action, result_json, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(input.idempotencyKey, ctx.account.accountId, 'lore_revision', JSON.stringify(revision), now);
      }

      this.db.db
        .prepare('INSERT INTO lore_audit_logs (audit_id, account_id, actor_role, action, target_id, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(
          `laud_${crypto.randomUUID().slice(0, 12)}`,
          ctx.account.accountId,
          role,
          'apply_dynamic_history',
          input.targetId,
          'allowed',
          `${input.branchKind}: ${input.directConsequence}`,
          now
        );
    });

    if (isSharedWrite) {
      this.hooks.onLoreUpdated?.({
        scope: 'shared',
        entityId: input.targetId,
        actorName,
        summary: input.directConsequence,
      });
    }

    return { ok: true, status: 200, data: { revision } };
  }

  listRevisionsForTarget(
    ctx: VerifiedSessionContext | null,
    targetId: string
  ): HistoricalRevisionRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM lore_revisions WHERE target_id = ? ORDER BY created_at ASC')
      .all(targetId) as Array<{
      revision_id: string;
      branch_id: string;
      branch_kind: HistoricalBranchKind;
      target_type: 'event' | 'lore_entry' | 'era' | 'relation';
      target_id: string;
      actor_account_id: string;
      actor_name: string;
      game_minutes: number;
      impact_scope: HistoricalRevisionRecord['impactScope'];
      previous_state_json: string;
      new_state_json: string;
      direct_consequence: string;
      long_term_consequence: string;
      linked_story_event_id: string | null;
      version: number;
      created_at: string;
    }>;

    return rows
      .filter(
        (r) =>
          r.branch_kind === 'shared_multiplayer' ||
          r.branch_kind === 'current_world' ||
          r.actor_account_id === ctx?.account.accountId
      )
      .map((r) => ({
        revisionId: r.revision_id,
        branchId: r.branch_id,
        branchKind: r.branch_kind,
        targetType: r.target_type,
        targetId: r.target_id,
        cause: r.direct_consequence,
        actorId: r.actor_account_id,
        actorType: 'player',
        actorName: r.actor_name,
        gameMinutes: r.game_minutes,
        timestamp: r.created_at,
        impactScope: r.impact_scope,
        previousStateJson: r.previous_state_json,
        newStateJson: r.new_state_json,
        directConsequence: r.direct_consequence,
        longTermConsequence: r.long_term_consequence,
        provenanceId: `sprov_${r.revision_id}`,
        linkedStoryEventId: r.linked_story_event_id ?? undefined,
        version: r.version,
      }));
  }

  exportBackupSummary(ctx: VerifiedSessionContext): {
    backupVersion: number;
    exportedBy: string;
    eraCount: number;
    entryCount: number;
    eventCount: number;
    relationCount: number;
    revisionCount: number;
    checksum: string;
  } {
    const eraCount = Number(
      (this.db.db.prepare('SELECT COUNT(*) as c FROM lore_eras').get() as { c: number }).c
    );
    const entryCount = Number(
      (this.db.db.prepare('SELECT COUNT(*) as c FROM lore_entries').get() as { c: number }).c
    );
    const eventCount = Number(
      (this.db.db.prepare('SELECT COUNT(*) as c FROM lore_events').get() as { c: number }).c
    );
    const relationCount = Number(
      (this.db.db.prepare('SELECT COUNT(*) as c FROM lore_relations').get() as { c: number }).c
    );
    const revisionCount = Number(
      (this.db.db.prepare('SELECT COUNT(*) as c FROM lore_revisions').get() as { c: number }).c
    );
    const raw = JSON.stringify({ eraCount, entryCount, eventCount, relationCount, revisionCount });
    const checksum = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
    return {
      backupVersion: LORE_SCHEMA_VERSION,
      exportedBy: ctx.account.username,
      eraCount,
      entryCount,
      eventCount,
      relationCount,
      revisionCount,
      checksum: `sha256_${checksum}`,
    };
  }
}
