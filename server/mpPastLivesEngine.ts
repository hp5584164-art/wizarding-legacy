import crypto from 'node:crypto';
import { buildCanonMoonshadowPastLifePack } from '../src/pastLives/pastLivesCatalog';
import type {
  ContinuityModel,
  CrossLifeMemory,
  LegacyRecord,
  PastLifeJournalEntry,
  PastLifePrivacyScope,
  PastLifeProfile,
  ReincarnationRecord,
  ReincarnationTriggerType,
} from '../src/types/pastLives';
import type { VerifiedSessionContext } from './mpAuth';
import type { MpDatabase } from './mpDatabase';

export interface PastLifeBroadcastHooks {
  onPastLifeUpdated?: (payload: {
    privacyScope: PastLifePrivacyScope;
    pastLifeId: string;
    action: string;
    actorName: string;
    summary: string;
    version: number;
  }) => void;
}

interface PastLifeRow {
  past_life_id: string;
  owner_account_id: string;
  privacy_scope: string;
  payload_json: string;
  version: number;
}

interface LegacyRow {
  legacy_id: string;
  owner_account_id: string;
  privacy_scope: string;
  payload_json: string;
  version: number;
}

interface MemoryRow {
  memory_id: string;
  owner_account_id: string;
  privacy_scope: string;
  payload_json: string;
}

interface JournalRow {
  entry_id: string;
  past_life_id: string;
  character_id: string | null;
  owner_account_id: string;
  section: string;
  title: string;
  content: string;
  era_id: string;
  timeline_id: string;
  event_category: string;
  source_origin: string;
  authenticity: string;
  is_bookmarked: number;
  privacy_scope: string;
  occurred_game_minutes: number;
  created_at: string;
}

interface BackupRow {
  backup_id: string;
  owner_account_id: string;
  character_id: string;
  label: string;
  checksum: string;
  snapshot_json: string;
  created_at: string;
}

function checksumOf(raw: string): string {
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `chk_${(hash >>> 0).toString(16)}`;
}

export class MpPastLivesEngine {
  private readonly db: MpDatabase;
  private hooks: PastLifeBroadcastHooks = {};

  constructor(database: MpDatabase) {
    this.db = database;
  }

  setBroadcastHooks(hooks: PastLifeBroadcastHooks): void {
    this.hooks = hooks;
  }

  private logAudit(input: {
    accountId: string | null;
    action: string;
    targetId: string;
    status: string;
    detail: string;
  }): void {
    this.db.db
      .prepare(
        `INSERT INTO past_life_audit_logs (
          audit_id, account_id, action, target_id, status, detail, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        `pl_aud_${crypto.randomUUID().slice(0, 12)}`,
        input.accountId,
        input.action,
        input.targetId,
        input.status,
        input.detail,
        new Date().toISOString()
      );
  }

  private isVisibleToViewer(
    viewerAccountId: string | null,
    ownerAccountId: string,
    privacyScope: string,
    sharedWithPlayerIds: string[] = []
  ): boolean {
    if (viewerAccountId && viewerAccountId === ownerAccountId) return true;
    if (privacyScope === 'PUBLIC_HISTORICAL' || privacyScope === 'WORLD_CANON') return true;
    if (privacyScope === 'SHARED_FAMILY' && viewerAccountId && sharedWithPlayerIds.includes(viewerAccountId)) {
      return true;
    }
    return false;
  }

  getOverview(ctx: VerifiedSessionContext | null, characterId: string | null) {
    const viewerAccountId = ctx?.account.accountId ?? null;

    const lifeRows = this.db.db
      .prepare('SELECT past_life_id, owner_account_id, privacy_scope, payload_json, version FROM past_lives ORDER BY updated_at DESC LIMIT 60')
      .all() as unknown as PastLifeRow[];

    const bldRows = this.db.db
      .prepare('SELECT shared_player_ids_json, owner_account_id, privacy_scope, payload_json FROM bloodline_records LIMIT 30')
      .all() as unknown as Array<{
        shared_player_ids_json: string;
        owner_account_id: string;
        privacy_scope: string;
        payload_json: string;
      }>;

    const sharedAudience = new Set<string>();
    const visibleBloodlines: unknown[] = [];
    for (const b of bldRows) {
      const shared = JSON.parse(b.shared_player_ids_json) as string[];
      if (this.isVisibleToViewer(viewerAccountId, b.owner_account_id, b.privacy_scope, shared)) {
        visibleBloodlines.push(JSON.parse(b.payload_json));
        for (const id of shared) sharedAudience.add(id);
      }
    }

    const pastLives: PastLifeProfile[] = [];
    for (const r of lifeRows) {
      if (this.isVisibleToViewer(viewerAccountId, r.owner_account_id, r.privacy_scope, [...sharedAudience])) {
        const parsed = JSON.parse(r.payload_json) as PastLifeProfile;
        if (!characterId || r.owner_account_id === viewerAccountId || r.privacy_scope === 'PUBLIC_HISTORICAL') {
          pastLives.push({ ...parsed, version: Number(r.version) });
        }
      }
    }

    const memRows = viewerAccountId
      ? (this.db.db
          .prepare('SELECT memory_id, owner_account_id, privacy_scope, payload_json FROM cross_life_memories WHERE owner_account_id = ? LIMIT 40')
          .all(viewerAccountId) as unknown as MemoryRow[])
      : [];
    const memories = memRows.map((m) => JSON.parse(m.payload_json) as CrossLifeMemory);

    const legRows = this.db.db
      .prepare('SELECT legacy_id, owner_account_id, privacy_scope, payload_json, version FROM legacy_records ORDER BY updated_at DESC LIMIT 60')
      .all() as unknown as LegacyRow[];
    const legacies: LegacyRecord[] = [];
    for (const l of legRows) {
      if (this.isVisibleToViewer(viewerAccountId, l.owner_account_id, l.privacy_scope, [...sharedAudience])) {
        legacies.push(JSON.parse(l.payload_json) as LegacyRecord);
      }
    }

    const reincRows = viewerAccountId
      ? (this.db.db
          .prepare('SELECT payload_json FROM reincarnation_records WHERE owner_account_id = ? ORDER BY created_at DESC LIMIT 20')
          .all(viewerAccountId) as unknown as Array<{ payload_json: string }>)
      : [];

    return {
      pastLives,
      memories,
      legacies,
      bloodlines: visibleBloodlines,
      reincarnationHistory: reincRows.map((r) => JSON.parse(r.payload_json) as ReincarnationRecord),
    };
  }

  discoverCanonLead(
    ctx: VerifiedSessionContext,
    input: {
      characterId: string;
      timelineId?: string;
      idempotencyKey?: string;
    }
  ): { status: number; ok: boolean; error?: string; data?: { pastLife: PastLifeProfile; newlyCreated: boolean } } {
    const charId = input.characterId.trim();
    if (!charId) {
      return { status: 400, ok: false, error: 'Thiếu characterId.' };
    }

    const existing = this.db.db
      .prepare('SELECT payload_json FROM past_lives WHERE past_life_id = ?')
      .get(`plife_elara_starscribe_${charId}`) as { payload_json: string } | undefined;
    if (existing) {
      return {
        status: 200,
        ok: true,
        data: { pastLife: JSON.parse(existing.payload_json) as PastLifeProfile, newlyCreated: false },
      };
    }

    const now = new Date().toISOString();
    const pack = buildCanonMoonshadowPastLifePack({
      ownerPlayerId: ctx.account.accountId,
      targetCharacterId: charId,
      timelineId: input.timelineId || 'tl_root_canon_1991',
      nowIso: now,
    });

    this.db.runInTransaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO life_continuities (
            continuity_id, account_id, model, title, lore_explanation,
            ordered_past_life_ids_json, linked_character_ids_json, is_confirmed, version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(
          pack.continuity.continuityId,
          ctx.account.accountId,
          pack.continuity.model,
          pack.continuity.title,
          pack.continuity.loreExplanation,
          JSON.stringify(pack.continuity.orderedPastLifeIds),
          JSON.stringify(pack.continuity.linkedCharacterIds),
          0,
          now,
          now
        );

      this.db.db
        .prepare(
          `INSERT INTO past_lives (
            past_life_id, character_id, continuity_id, owner_account_id, full_name,
            era_id, timeline_id, timeline_relation, status, privacy_scope, payload_json,
            version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(
          pack.pastLife.pastLifeId,
          pack.pastLife.characterId,
          pack.pastLife.continuityId,
          ctx.account.accountId,
          pack.pastLife.fullName,
          pack.pastLife.eraId,
          pack.pastLife.timelineId,
          pack.pastLife.timelineRelation,
          pack.pastLife.status,
          pack.pastLife.privacyScope,
          JSON.stringify(pack.pastLife),
          now,
          now
        );

      const insJournal = this.db.db.prepare(
        `INSERT INTO past_life_journal_entries (
          entry_id, past_life_id, character_id, owner_account_id, section, title, content,
          era_id, timeline_id, event_category, source_origin, authenticity, is_bookmarked,
          privacy_scope, occurred_game_minutes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const je of pack.journalEntries) {
        insJournal.run(
          je.entryId,
          je.pastLifeId,
          je.characterId,
          ctx.account.accountId,
          je.section,
          je.title,
          je.content,
          je.eraId,
          je.timelineId,
          je.eventCategory,
          je.sourceOrigin,
          je.authenticity,
          je.isBookmarked ? 1 : 0,
          je.privacyScope,
          je.occurredGameMinutes,
          je.createdAt
        );
      }

      const insMem = this.db.db.prepare(
        `INSERT INTO cross_life_memories (
          memory_id, owner_account_id, target_character_id, past_life_id, title,
          state, authenticity, timeline_id, privacy_scope, payload_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const m of pack.memories) {
        insMem.run(
          m.memoryId,
          ctx.account.accountId,
          m.targetCharacterId,
          m.pastLifeId,
          m.title,
          m.state,
          m.authenticity,
          m.timelineId,
          m.privacyScope,
          JSON.stringify(m),
          now
        );
      }

      const insLeg = this.db.db.prepare(
        `INSERT INTO legacy_records (
          legacy_id, owner_account_id, origin_past_life_id, category, privacy_scope,
          access_state, claimed_by_character_id, timeline_id, payload_json, version, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      );
      for (const l of pack.legacies) {
        insLeg.run(
          l.legacyId,
          ctx.account.accountId,
          l.originPastLifeId,
          l.category,
          l.privacyScope,
          l.accessState,
          l.claimedByCharacterId,
          l.timelineId,
          JSON.stringify(l),
          now
        );
      }

      this.db.db
        .prepare(
          `INSERT INTO bloodline_records (
            bloodline_id, owner_account_id, family_name, privacy_scope,
            shared_player_ids_json, payload_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          pack.bloodline.bloodlineId,
          ctx.account.accountId,
          pack.bloodline.familyName,
          pack.bloodline.privacyScope,
          JSON.stringify(pack.bloodline.sharedWithPlayerIds),
          JSON.stringify(pack.bloodline),
          now
        );

      this.logAudit({
        accountId: ctx.account.accountId,
        action: 'DISCOVER_CANON_LEAD',
        targetId: pack.pastLife.pastLifeId,
        status: 'ALLOWED',
        detail: `Khám phá hồ sơ "${pack.pastLife.fullName}" trên ${pack.pastLife.timelineId}.`,
      });
    });

    return {
      status: 200,
      ok: true,
      data: { pastLife: pack.pastLife, newlyCreated: true },
    };
  }

  confirmReincarnation(
    ctx: VerifiedSessionContext,
    input: {
      previousCharacterId: string;
      previousCharacterName: string;
      newCharacterName: string;
      continuityModel: ContinuityModel;
      triggerType: ReincarnationTriggerType;
      timelineId: string;
      playerConfirmed: boolean;
      finalLifeNotes: string;
      idempotencyKey?: string;
      aiBypassAttempt?: unknown;
    }
  ): { status: number; ok: boolean; error?: string; data?: { reincarnation: ReincarnationRecord; archivedPastLife: PastLifeProfile } } {
    if (input.aiBypassAttempt !== undefined) {
      this.logAudit({
        accountId: ctx.account.accountId,
        action: 'REINCARNATION_REJECTED',
        targetId: input.previousCharacterId,
        status: 'REJECTED',
        detail: 'Chặn yêu cầu luân hồi có tham số giả mạo từ client/AI.',
      });
      return { status: 400, ok: false, error: 'Payload không hợp lệ (nghi vấn vượt quyền client/AI).' };
    }
    if (!input.playerConfirmed) {
      return {
        status: 400,
        ok: false,
        error: 'Luân hồi bắt buộc có xác nhận chủ động từ người chơi (playerConfirmed = true).',
      };
    }

    const charRow = this.db.db
      .prepare('SELECT account_id, full_name FROM mp_characters WHERE character_id = ?')
      .get(input.previousCharacterId) as { account_id: string; full_name: string } | undefined;

    if (charRow && charRow.account_id !== ctx.account.accountId) {
      this.logAudit({
        accountId: ctx.account.accountId,
        action: 'REINCARNATION_FORBIDDEN',
        targetId: input.previousCharacterId,
        status: 'REJECTED',
        detail: 'Người chơi khác cố luân hồi nhân vật không thuộc sở hữu.',
      });
      return { status: 403, ok: false, error: 'Từ chối: bạn không sở hữu nhân vật tiền nhiệm này.' };
    }

    const idem = input.idempotencyKey?.trim() || `reinc_srv_${crypto.randomUUID().slice(0, 12)}`;
    const dup = this.db.db
      .prepare('SELECT reincarnation_id FROM reincarnation_records WHERE idempotency_key = ?')
      .get(idem);
    if (dup) {
      return { status: 409, ok: false, error: 'Trùng khóa idempotencyKey luân hồi.' };
    }

    const now = new Date().toISOString();
    const newCharacterId = `char_reinc_${crypto.randomUUID().slice(0, 10)}`;
    const pastLifeId = `plife_${input.previousCharacterId}_${Date.now().toString(36)}`;
    const continuityId = `cont_${ctx.account.accountId}_${Date.now().toString(36)}`;

    const archivedPastLife: PastLifeProfile = {
      pastLifeId,
      characterId: input.previousCharacterId,
      continuityId,
      ownerPlayerId: ctx.account.accountId,
      fullName: charRow?.full_name || input.previousCharacterName,
      gender: 'Không xác định',
      appearanceSummary: 'Hồ sơ lưu trữ nguyên bản sau luân hồi.',
      familySummary: 'Được bảo toàn không ghi đè.',
      bloodlineId: null,
      bloodlineLabel: 'Hồ sơ cá nhân',
      eraId: 'era_current_player_term',
      eraLabel: 'Niên Khóa Ánh Trăng Đen 1248',
      birthPlace: 'Thế giới phù thủy',
      hogwartsHouse: null,
      occupation: 'Phù thủy',
      magicalAbilities: [],
      relationships: [],
      majorEvents: [],
      achievements: [],
      mistakes: [],
      secrets: [],
      endOfLifeCause: input.finalLifeNotes.trim() || 'Hoàn tất vòng đời theo xác nhận.',
      timelineId: input.timelineId || 'tl_root_canon_1991',
      timelineRelation:
        (input.timelineId || 'tl_root_canon_1991') === 'tl_root_canon_1991'
          ? 'SAME_TIMELINE'
          : 'ALTERNATE_HISTORY_BRANCH',
      journalId: `jrnl_${pastLifeId}`,
      status: 'COMPLETED',
      privacyScope: 'PRIVATE_OWNER',
      isPlayerCharacterOrigin: true,
      worldMinutesStart: 0,
      worldMinutesEnd: 100,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    const reincarnation: ReincarnationRecord = {
      reincarnationId: `reinc_${crypto.randomUUID().slice(0, 12)}`,
      ownerPlayerId: ctx.account.accountId,
      previousCharacterId: input.previousCharacterId,
      previousCharacterName: archivedPastLife.fullName,
      previousPastLifeId: pastLifeId,
      newCharacterId,
      newCharacterName: input.newCharacterName.trim() || 'Hậu Duệ Ánh Trăng Mới',
      continuityId,
      continuityModel: input.continuityModel,
      triggerType: input.triggerType,
      timelineId: archivedPastLife.timelineId,
      playerConfirmed: true,
      finalLifeNotes: input.finalLifeNotes.trim(),
      inheritedLegacyIds: [],
      relationBetweenLives: `Tiếp nối ${archivedPastLife.fullName} → ${input.newCharacterName.trim()}`,
      idempotencyKey: idem,
      createdAt: now,
    };

    this.db.runInTransaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO past_lives (
            past_life_id, character_id, continuity_id, owner_account_id, full_name,
            era_id, timeline_id, timeline_relation, status, privacy_scope, payload_json,
            version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(
          archivedPastLife.pastLifeId,
          archivedPastLife.characterId,
          archivedPastLife.continuityId,
          ctx.account.accountId,
          archivedPastLife.fullName,
          archivedPastLife.eraId,
          archivedPastLife.timelineId,
          archivedPastLife.timelineRelation,
          archivedPastLife.status,
          archivedPastLife.privacyScope,
          JSON.stringify(archivedPastLife),
          now,
          now
        );

      this.db.db
        .prepare(
          `INSERT INTO reincarnation_records (
            reincarnation_id, idempotency_key, owner_account_id, previous_character_id,
            previous_past_life_id, new_character_id, continuity_id, continuity_model,
            trigger_type, timeline_id, player_confirmed, payload_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(
          reincarnation.reincarnationId,
          idem,
          ctx.account.accountId,
          reincarnation.previousCharacterId,
          reincarnation.previousPastLifeId,
          reincarnation.newCharacterId,
          reincarnation.continuityId,
          reincarnation.continuityModel,
          reincarnation.triggerType,
          reincarnation.timelineId,
          JSON.stringify(reincarnation),
          now
        );

      // Tạo 1 mảnh ký ức LOCKED cho nhân vật mới
      const mem: CrossLifeMemory = {
        memoryId: `mem_reinc_${pastLifeId}`,
        ownerPlayerId: ctx.account.accountId,
        targetCharacterId: newCharacterId,
        pastLifeId,
        title: `Dư âm từ ${archivedPastLife.fullName}`,
        fragmentSummary: 'Ký ức mơ hồ cần tự khám phá.',
        fullVerifiedNarrative: input.finalLifeNotes.trim() || 'Dư âm đời trước.',
        sourceOrigin: `Luân hồi ${reincarnation.reincarnationId}`,
        discoveryTrigger: 'DEJA_VU',
        unlockConditionSummary: 'Mở dần qua gameplay.',
        state: 'LOCKED',
        authenticity: 'AUTHENTIC',
        completenessPct: 0,
        reliabilityScore: 85,
        timelineId: archivedPastLife.timelineId,
        timelineRelation: archivedPastLife.timelineRelation,
        discoveredAtIso: null,
        discoveredGameMinutes: null,
        gameplayImpactNote: null,
        playerChoiceResponse: 'UNDECIDED',
        privacyScope: 'PRIVATE_OWNER',
      };
      this.db.db
        .prepare(
          `INSERT INTO cross_life_memories (
            memory_id, owner_account_id, target_character_id, past_life_id, title,
            state, authenticity, timeline_id, privacy_scope, payload_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          mem.memoryId,
          ctx.account.accountId,
          mem.targetCharacterId,
          mem.pastLifeId,
          mem.title,
          mem.state,
          mem.authenticity,
          mem.timelineId,
          mem.privacyScope,
          JSON.stringify(mem),
          now
        );

      this.logAudit({
        accountId: ctx.account.accountId,
        action: 'CONFIRM_REINCARNATION',
        targetId: reincarnation.reincarnationId,
        status: 'ALLOWED',
        detail: `Luân hồi giữ nguyên hồ sơ cũ (${archivedPastLife.characterId}) -> tạo ID mới (${newCharacterId}).`,
      });
    });

    return { status: 200, ok: true, data: { reincarnation, archivedPastLife } };
  }

  queryJournal(
    ctx: VerifiedSessionContext,
    input: {
      pastLifeId?: string;
      eraId?: string;
      timelineId?: string;
      searchQuery?: string;
      page?: number;
      pageSize?: number;
    }
  ): {
    status: number;
    ok: boolean;
    error?: string;
    data?: {
      items: PastLifeJournalEntry[];
      page: number;
      pageSize: number;
      totalItems: number;
      totalPages: number;
    };
  } {
    // RBAC check nếu yêu cầu pastLifeId cụ thể
    if (input.pastLifeId && input.pastLifeId !== 'all') {
      const life = this.db.db
        .prepare('SELECT owner_account_id, privacy_scope FROM past_lives WHERE past_life_id = ?')
        .get(input.pastLifeId) as { owner_account_id: string; privacy_scope: string } | undefined;
      if (
        life &&
        life.owner_account_id !== ctx.account.accountId &&
        life.privacy_scope !== 'PUBLIC_HISTORICAL' &&
        life.privacy_scope !== 'WORLD_CANON'
      ) {
        return {
          status: 403,
          ok: false,
          error: 'Từ chối truy cập nhật ký tiền kiếp riêng tư của người chơi khác.',
        };
      }
    }

    const page = Math.max(1, Math.floor(input.page ?? 1));
    const pageSize = Math.min(20, Math.max(1, Math.floor(input.pageSize ?? 5)));
    const conditions: string[] = [
      "(owner_account_id = ? OR privacy_scope IN ('PUBLIC_HISTORICAL', 'WORLD_CANON'))",
    ];
    const params: Array<string | number> = [ctx.account.accountId];

    if (input.pastLifeId && input.pastLifeId !== 'all') {
      conditions.push('past_life_id = ?');
      params.push(input.pastLifeId);
    }
    if (input.eraId && input.eraId !== 'all') {
      conditions.push('era_id = ?');
      params.push(input.eraId);
    }
    if (input.timelineId && input.timelineId !== 'all') {
      conditions.push('timeline_id = ?');
      params.push(input.timelineId);
    }
    if (input.searchQuery?.trim()) {
      conditions.push('(title LIKE ? OR content LIKE ? OR source_origin LIKE ?)');
      const pat = `%${input.searchQuery.trim()}%`;
      params.push(pat, pat, pat);
    }

    const whereSql = conditions.join(' AND ');
    const countRow = this.db.db
      .prepare(`SELECT COUNT(*) AS cnt FROM past_life_journal_entries WHERE ${whereSql}`)
      .get(...params) as { cnt: number };
    const totalItems = Number(countRow?.cnt ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const offset = (Math.min(page, totalPages) - 1) * pageSize;

    const rows = this.db.db
      .prepare(
        `SELECT * FROM past_life_journal_entries WHERE ${whereSql} ORDER BY occurred_game_minutes DESC LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize, offset) as unknown as JournalRow[];

    const items: PastLifeJournalEntry[] = rows.map((r) => ({
      entryId: r.entry_id,
      pastLifeId: r.past_life_id,
      characterId: r.character_id,
      ownerPlayerId: r.owner_account_id,
      section: r.section as PastLifeJournalEntry['section'],
      title: r.title,
      content: r.content,
      eraId: r.era_id,
      timelineId: r.timeline_id,
      eventCategory: r.event_category,
      sourceOrigin: r.source_origin,
      sourceRecordId: null,
      authenticity: r.authenticity as PastLifeJournalEntry['authenticity'],
      isBookmarked: Boolean(r.is_bookmarked),
      privacyScope: r.privacy_scope as PastLifePrivacyScope,
      occurredGameMinutes: Number(r.occurred_game_minutes),
      createdAt: r.created_at,
    }));

    return {
      status: 200,
      ok: true,
      data: {
        items,
        page: Math.min(page, totalPages),
        pageSize,
        totalItems,
        totalPages,
      },
    };
  }

  respondLegacy(
    ctx: VerifiedSessionContext,
    input: {
      legacyId: string;
      characterId: string;
      decision: 'ACCEPT_INHERITANCE' | 'DECLINE_LEGACY';
      expectedVersion?: number;
    }
  ): { status: number; ok: boolean; error?: string; data?: LegacyRecord } {
    const row = this.db.db
      .prepare('SELECT * FROM legacy_records WHERE legacy_id = ?')
      .get(input.legacyId) as LegacyRow | undefined;
    if (!row) return { status: 404, ok: false, error: 'Không tìm thấy di sản.' };
    if (row.owner_account_id !== ctx.account.accountId) {
      return { status: 403, ok: false, error: 'Không có quyền thao tác trên di sản của người khác.' };
    }
    if (typeof input.expectedVersion === 'number' && Number(row.version) !== input.expectedVersion) {
      return { status: 409, ok: false, error: `Xung đột phiên bản di sản (hiện tại v${row.version}).` };
    }

    const legacy = JSON.parse(row.payload_json) as LegacyRecord;
    if (
      input.decision === 'ACCEPT_INHERITANCE' &&
      (legacy.category === 'HISTORICAL_LEGACY' || legacy.privacyScope === 'PUBLIC_HISTORICAL')
    ) {
      return { status: 403, ok: false, error: 'Không thể chiếm hữu riêng Di sản Lịch Sử Thế Giới.' };
    }

    const now = new Date().toISOString();
    const updated: LegacyRecord = {
      ...legacy,
      accessState: input.decision === 'DECLINE_LEGACY' ? 'DECLINED' : 'INHERITED',
      claimedByCharacterId: input.decision === 'DECLINE_LEGACY' ? null : input.characterId,
      updatedAt: now,
    };

    const nextVersion = Number(row.version) + 1;
    this.db.runInTransaction(() => {
      this.db.db
        .prepare(
          `UPDATE legacy_records
           SET access_state = ?, claimed_by_character_id = ?, payload_json = ?, version = ?, updated_at = ?
           WHERE legacy_id = ?`
        )
        .run(
          updated.accessState,
          updated.claimedByCharacterId,
          JSON.stringify(updated),
          nextVersion,
          now,
          updated.legacyId
        );

      this.logAudit({
        accountId: ctx.account.accountId,
        action: input.decision,
        targetId: updated.legacyId,
        status: 'ALLOWED',
        detail: `${input.decision} -> ${updated.accessState}`,
      });
    });

    return { status: 200, ok: true, data: updated };
  }

  updatePrivacy(
    ctx: VerifiedSessionContext,
    input: {
      pastLifeId: string;
      privacyScope: PastLifePrivacyScope;
      expectedVersion?: number;
    }
  ): { status: number; ok: boolean; error?: string; data?: PastLifeProfile } {
    const row = this.db.db
      .prepare('SELECT * FROM past_lives WHERE past_life_id = ?')
      .get(input.pastLifeId) as PastLifeRow | undefined;
    if (!row) return { status: 404, ok: false, error: 'Không tìm thấy hồ sơ tiền kiếp.' };
    if (row.owner_account_id !== ctx.account.accountId) {
      return { status: 403, ok: false, error: 'Từ chối thay đổi quyền riêng tư tiền kiếp của người khác.' };
    }
    if (typeof input.expectedVersion === 'number' && Number(row.version) !== input.expectedVersion) {
      return { status: 409, ok: false, error: `Xung đột phiên bản (hiện tại v${row.version}).` };
    }

    const now = new Date().toISOString();
    const nextVersion = Number(row.version) + 1;
    const pl = JSON.parse(row.payload_json) as PastLifeProfile;
    const updated: PastLifeProfile = {
      ...pl,
      privacyScope: input.privacyScope,
      version: nextVersion,
      updatedAt: now,
    };

    this.db.runInTransaction(() => {
      this.db.db
        .prepare(
          `UPDATE past_lives
           SET privacy_scope = ?, payload_json = ?, version = ?, updated_at = ?
           WHERE past_life_id = ?`
        )
        .run(input.privacyScope, JSON.stringify(updated), nextVersion, now, updated.pastLifeId);

      this.logAudit({
        accountId: ctx.account.accountId,
        action: 'UPDATE_PAST_LIFE_PRIVACY',
        targetId: updated.pastLifeId,
        status: 'ALLOWED',
        detail: `Cập nhật quyền riêng tư -> ${input.privacyScope}`,
      });
    });

    if (input.privacyScope === 'PUBLIC_HISTORICAL' || input.privacyScope === 'SHARED_FAMILY') {
      this.hooks.onPastLifeUpdated?.({
        privacyScope: input.privacyScope,
        pastLifeId: updated.pastLifeId,
        action: 'UPDATE_PRIVACY',
        actorName: ctx.account.displayName,
        summary: `${ctx.account.displayName} đã chia sẻ hồ sơ "${updated.fullName}" (${input.privacyScope}).`,
        version: nextVersion,
      });
    }

    return { status: 200, ok: true, data: updated };
  }

  createAndListBackups(
    ctx: VerifiedSessionContext,
    characterId: string,
    label?: string
  ): { status: number; ok: boolean; data: { backupId: string; checksum: string; createdAt: string } } {
    const overview = this.getOverview(ctx, characterId);
    const snapshotJson = JSON.stringify(overview);
    const checksum = checksumOf(snapshotJson);
    const backupId = `pl_bak_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();

    this.db.runInTransaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO past_life_backups (
            backup_id, owner_account_id, character_id, label, checksum, snapshot_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          backupId,
          ctx.account.accountId,
          characterId,
          label?.trim() || 'Sao lưu trạng thái Tiền Kiếp',
          checksum,
          snapshotJson,
          now
        );

      this.logAudit({
        accountId: ctx.account.accountId,
        action: 'CREATE_SERVER_BACKUP',
        targetId: backupId,
        status: 'ALLOWED',
        detail: `Sao lưu ${checksum}`,
      });
    });

    return { status: 200, ok: true, data: { backupId, checksum, createdAt: now } };
  }

  verifyBackup(
    ctx: VerifiedSessionContext,
    backupId: string
  ): { status: number; ok: boolean; error?: string; data?: { backupId: string; checksumValid: boolean; pastLivesCount: number } } {
    const row = this.db.db
      .prepare('SELECT * FROM past_life_backups WHERE backup_id = ?')
      .get(backupId) as BackupRow | undefined;
    if (!row) return { status: 404, ok: false, error: 'Không tìm thấy bản sao lưu.' };
    if (row.owner_account_id !== ctx.account.accountId) {
      return { status: 403, ok: false, error: 'Không có quyền truy cập bản sao lưu của người khác.' };
    }
    const checksumValid = checksumOf(row.snapshot_json) === row.checksum;
    const parsed = JSON.parse(row.snapshot_json) as { pastLives: unknown[] };
    return {
      status: 200,
      ok: true,
      data: {
        backupId: row.backup_id,
        checksumValid,
        pastLivesCount: parsed.pastLives.length,
      },
    };
  }
}
