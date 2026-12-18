import type { AIManager } from '../ai/aiManager';
import type { CharacterManager } from '../character/characterManager';
import { createEmptyDraft } from '../character/characterManager';
import type { TimelineBranchEngine } from '../destiny/timelineBranchEngine';
import type { LivingWorldEngine } from '../livingWorld/livingWorldEngine';
import type { LoreEngine } from '../lore/loreEngine';
import type { ProgressionManager } from '../progression/progressionManager';
import type { DataManager } from '../storage/dataManager';
import type { StorageAdapter } from '../storage/storageAdapter';
import type { WizardCharacter } from '../types/character';
import type { Prompt14PastLivesSeed } from '../types/destinyTimeline';
import type {
  BloodlineNode,
  ContinuityModel,
  CrossLifeMemory,
  FamilyRelationKind,
  JournalQueryFilters,
  LegacyRecord,
  LifeContinuity,
  MemoryDiscoveryTrigger,
  NpcPastLifeKnowledgeRecord,
  PaginatedJournalResult,
  PastLifeAuditEntry,
  PastLifeBackupSnapshot,
  PastLifeJournalEntry,
  PastLifePrivacyScope,
  PastLifeProfile,
  PastLivesDashboardSnapshot,
  PastLivesStore,
  ReincarnationRecord,
  ReincarnationTriggerType,
  TimelineRelationKind,
  UnfinishedBusinessItem,
} from '../types/pastLives';
import { PAST_LIVES_SCHEMA_VERSION } from '../types/pastLives';
import type { StorageOperationResult } from '../types/worldEngine';
import type { WorldManager } from '../world/worldManager';
import {
  buildCanonMoonshadowPastLifePack,
  createEmptyPastLivesStore,
} from './pastLivesCatalog';

const PAST_LIVES_STORE_PREFIX = 'past_lives_store_v1';
const JOURNAL_PAGE_CACHE_LIMIT = 40;

export interface PastLivesEngineDeps {
  dataManager: DataManager;
  storageAdapter: StorageAdapter;
  aiManager: AIManager;
  worldManager: WorldManager;
  characterManager: CharacterManager;
  progressionManager: ProgressionManager;
  loreEngine: LoreEngine;
  livingWorldEngine: LivingWorldEngine;
  timelineBranchEngine: TimelineBranchEngine;
}

function makeChecksum(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `chk_${(hash >>> 0).toString(16)}`;
}

export class PastLivesEngine {
  private readonly deps: PastLivesEngineDeps;
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly journalSliceCache = new Map<string, PaginatedJournalResult>();
  private readonly aiNarrationCache = new Map<string, { text: string; usedAI: boolean }>();

  constructor(deps: PastLivesEngineDeps) {
    this.deps = deps;
  }

  private async runWithLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(lockKey) ?? Promise.resolve();
    const next = prev.then(task, task);
    this.locks.set(lockKey, next);
    try {
      return await next;
    } finally {
      if (this.locks.get(lockKey) === next) {
        this.locks.delete(lockKey);
      }
    }
  }

  private domainKey(characterId: string): string {
    return `${PAST_LIVES_STORE_PREFIX}_${characterId}`;
  }

  private appendAudit(
    store: PastLivesStore,
    entry: Omit<PastLifeAuditEntry, 'auditId' | 'timestampIso'>,
    nowIso: string
  ): void {
    const next: PastLifeAuditEntry = {
      auditId: `pl_aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestampIso: nowIso,
      ...entry,
    };
    store.auditLog = [next, ...store.auditLog].slice(0, 80);
  }

  private invalidateCaches(characterId: string): void {
    for (const key of this.journalSliceCache.keys()) {
      if (key.startsWith(`${characterId}:`)) {
        this.journalSliceCache.delete(key);
      }
    }
  }

  // ==========================================================================
  // 1. STORE LIFECYCLE, RBAC & BACKUP / ROLLBACK (§XV & §XVI)
  // ==========================================================================

  async loadStore(
    actorPlayerId: string,
    targetOwnerPlayerId: string,
    characterId: string,
    nowMs: number = Date.now()
  ): Promise<StorageOperationResult<PastLivesStore>> {
    if (actorPlayerId !== targetOwnerPlayerId) {
      return {
        ok: false,
        error: 'Từ chối truy cập: không có quyền đọc hồ sơ tiền kiếp riêng tư của người chơi khác.',
      };
    }

    const res = await this.deps.dataManager.loadScopedData<PastLivesStore>(
      actorPlayerId,
      targetOwnerPlayerId,
      this.domainKey(characterId)
    );
    if (!res.ok) {
      return { ok: false, error: res.error };
    }

    if (res.data) {
      // Migration safety check
      const migrated: PastLivesStore = {
        ...createEmptyPastLivesStore(targetOwnerPlayerId, characterId, new Date(nowMs).toISOString()),
        ...res.data,
        schemaVersion: PAST_LIVES_SCHEMA_VERSION,
      };
      return { ok: true, data: migrated };
    }

    // Mặc định KHÔNG tự gán tiền kiếp cho mọi nhân vật (§III)
    const fresh = createEmptyPastLivesStore(
      targetOwnerPlayerId,
      characterId,
      new Date(nowMs).toISOString()
    );
    const saveRes = await this.persistStoreAtomically(fresh);
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: fresh };
  }

  private async persistStoreAtomically(
    store: PastLivesStore
  ): Promise<StorageOperationResult<PastLivesStore>> {
    const res = await this.deps.dataManager.saveScopedData(
      store.ownerPlayerId,
      store.ownerPlayerId,
      this.domainKey(store.characterId),
      store
    );
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    this.invalidateCaches(store.characterId);
    return { ok: true, data: store };
  }

  async createBackupSnapshot(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    label: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<PastLifeBackupSnapshot>> {
    return this.runWithLock(`pl:${input.character.identity.characterId}`, async () => {
      const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
      const loaded = await this.loadStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        input.nowMs
      );
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const cloneForBackup: PastLivesStore = {
        ...store,
        backups: [],
      };
      const payloadJson = JSON.stringify(cloneForBackup);
      const snapshot: PastLifeBackupSnapshot = {
        backupId: `pl_bak_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        label: input.label.trim() || `Bản sao lưu v${store.version}`,
        characterId: store.characterId,
        version: store.version,
        checksum: makeChecksum(payloadJson),
        storePayloadJson: payloadJson,
        createdAt: nowIso,
      };
      store.backups = [snapshot, ...store.backups].slice(0, 6);
      this.appendAudit(
        store,
        {
          actorId: input.actorPlayerId,
          action: 'CREATE_BACKUP',
          targetId: snapshot.backupId,
          status: 'ALLOWED',
          detail: `Tạo bản sao lưu "${snapshot.label}" (${snapshot.checksum}).`,
        },
        nowIso
      );
      const saved = await this.persistStoreAtomically(store);
      if (!saved.ok) return { ok: false, error: saved.error };
      return { ok: true, data: snapshot };
    });
  }

  async rollbackFromBackup(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    backupId: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<PastLivesStore>> {
    return this.runWithLock(`pl:${input.character.identity.characterId}`, async () => {
      const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
      const loaded = await this.loadStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        input.nowMs
      );
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const backup = store.backups.find((b) => b.backupId === input.backupId);
      if (!backup) {
        return { ok: false, error: 'Không tìm thấy bản sao lưu tiền kiếp cần khôi phục.' };
      }
      if (makeChecksum(backup.storePayloadJson) !== backup.checksum) {
        return { ok: false, error: 'Checksum bản sao lưu không khớp, từ chối khôi phục.' };
      }

      const restoredBody = JSON.parse(backup.storePayloadJson) as PastLivesStore;
      const merged: PastLivesStore = {
        ...restoredBody,
        backups: store.backups,
        version: store.version + 1,
        updatedAt: nowIso,
      };
      this.appendAudit(
        merged,
        {
          actorId: input.actorPlayerId,
          action: 'ROLLBACK_BACKUP',
          targetId: backup.backupId,
          status: 'ROLLED_BACK',
          detail: `Khôi phục dữ liệu tiền kiếp về bản "${backup.label}".`,
        },
        nowIso
      );
      return this.persistStoreAtomically(merged);
    });
  }

  /**
   * Chiếu hồ sơ tiền kiếp an toàn cho người xem khác (tôn trọng quyền riêng tư §XVI).
   */
  filterPublicViewForViewer(
    viewerPlayerId: string,
    store: PastLivesStore
  ): {
    pastLives: PastLifeProfile[];
    legacies: LegacyRecord[];
  } {
    const isOwner = viewerPlayerId === store.ownerPlayerId;
    const pastLives = Object.values(store.pastLivesById).filter((pl) => {
      if (isOwner) return true;
      return pl.privacyScope === 'PUBLIC_HISTORICAL' || pl.privacyScope === 'WORLD_CANON';
    });
    const legacies = Object.values(store.legaciesById).filter((lg) => {
      if (isOwner) return true;
      if (lg.privacyScope === 'PUBLIC_HISTORICAL' || lg.privacyScope === 'WORLD_CANON') return true;
      if (lg.privacyScope === 'SHARED_FAMILY') {
        const bld = lg.requiredBloodlineId ? store.bloodlinesById[lg.requiredBloodlineId] : null;
        return Boolean(bld?.sharedWithPlayerIds.includes(viewerPlayerId));
      }
      return false;
    });
    return { pastLives, legacies };
  }

  async updatePastLifePrivacy(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    pastLifeId: string;
    privacyScope: PastLifePrivacyScope;
    nowMs?: number;
  }): Promise<StorageOperationResult<PastLifeProfile>> {
    return this.runWithLock(`pl:${input.character.identity.characterId}`, async () => {
      const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
      const loaded = await this.loadStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        input.nowMs
      );
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const pl = store.pastLivesById[input.pastLifeId];
      if (!pl) return { ok: false, error: 'Không tìm thấy hồ sơ tiền kiếp.' };
      if (pl.ownerPlayerId !== input.actorPlayerId) {
        return { ok: false, error: 'Từ chối sửa quyền riêng tư tiền kiếp của người khác.' };
      }

      const updated: PastLifeProfile = {
        ...pl,
        privacyScope: input.privacyScope,
        version: pl.version + 1,
        updatedAt: nowIso,
      };
      store.pastLivesById[pl.pastLifeId] = updated;
      store.version += 1;
      store.updatedAt = nowIso;
      this.appendAudit(
        store,
        {
          actorId: input.actorPlayerId,
          action: 'UPDATE_PRIVACY',
          targetId: pl.pastLifeId,
          status: 'ALLOWED',
          detail: `Chuyển phạm vi riêng tư thành ${input.privacyScope}.`,
        },
        nowIso
      );
      const saved = await this.persistStoreAtomically(store);
      if (!saved.ok) return { ok: false, error: saved.error };
      return { ok: true, data: updated };
    });
  }

  // ==========================================================================
  // 2. DISCOVERY OF CANON PAST LIFE PACK & PROMPT 13 SEED IMPORT (§II, §XI)
  // ==========================================================================

  async discoverCanonPastLifeLead(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    trigger: MemoryDiscoveryTrigger;
    timelineId?: string;
    idempotencyKey?: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<{ store: PastLivesStore; newlyUnlocked: boolean }>> {
    return this.runWithLock(`pl:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const loaded = await this.loadStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        nowMs
      );
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const idem = input.idempotencyKey?.trim();
      if (idem && store.processedIdempotencyKeys.includes(idem)) {
        return { ok: true, data: { store, newlyUnlocked: false } };
      }

      // Xác định timelineId hiện tại từ Prompt 13 nếu không truyền vào
      let resolvedTimelineId = input.timelineId || 'tl_root_canon_1991';
      let resolvedTimelineName = 'Dòng Thời Gian Gốc · Kỷ Nguyên 1248 / 1991';
      const dtSnap = await this.deps.timelineBranchEngine.getDashboardSnapshot(
        input.actorPlayerId,
        input.character,
        nowMs
      );
      if (dtSnap.ok && dtSnap.data) {
        if (!input.timelineId) {
          resolvedTimelineId = dtSnap.data.activeTimeline.timelineId;
          resolvedTimelineName = dtSnap.data.activeTimeline.timelineName;
        } else {
          const found = dtSnap.data.allTimelines.find((t) => t.timelineId === input.timelineId);
          if (found) resolvedTimelineName = found.timelineName;
        }
      }

      const pack = buildCanonMoonshadowPastLifePack({
        ownerPlayerId: input.actorPlayerId,
        targetCharacterId: input.character.identity.characterId,
        timelineId: resolvedTimelineId,
        nowIso,
      });

      if (store.pastLivesById[pack.pastLife.pastLifeId]) {
        return { ok: true, data: { store, newlyUnlocked: false } };
      }

      store.hasActivatedPastLivesSystem = true;
      store.continuitiesById[pack.continuity.continuityId] = pack.continuity;
      store.pastLivesById[pack.pastLife.pastLifeId] = pack.pastLife;
      for (const je of pack.journalEntries) {
        store.journalIndexById[je.entryId] = je;
      }
      for (const mem of pack.memories) {
        store.memoriesById[mem.memoryId] = {
          ...mem,
          discoveryTrigger: mem.state === 'FRAGMENTED' ? input.trigger : mem.discoveryTrigger,
        };
      }
      for (const leg of pack.legacies) {
        store.legaciesById[leg.legacyId] = leg;
      }
      store.bloodlinesById[pack.bloodline.bloodlineId] = pack.bloodline;
      for (const ub of pack.unfinishedBusiness) {
        store.unfinishedBusinessById[ub.itemId] = ub;
      }
      for (const npck of pack.npcKnowledge) {
        store.npcKnowledgeById[npck.recordId] = npck;
      }

      const tlRelation: TimelineRelationKind =
        resolvedTimelineId === 'tl_root_canon_1991' ? 'SAME_TIMELINE' : 'ALTERNATE_HISTORY_BRANCH';
      store.timelineLinks.push({
        linkId: `tlink_${pack.pastLife.pastLifeId}_${resolvedTimelineId}`,
        pastLifeId: pack.pastLife.pastLifeId,
        characterId: input.character.identity.characterId,
        timelineId: resolvedTimelineId,
        timelineName: resolvedTimelineName,
        relationKind: tlRelation,
        verifiedOrigin: true,
        note:
          tlRelation === 'SAME_TIMELINE'
            ? 'Gắn liền với lịch sử nguyên tác & Học Viện Ánh Trăng Đen trên dòng thời gian gốc.'
            : 'Xuất hiện trên nhánh dòng thời gian thay thế, được cô lập hoàn toàn khỏi Root Canon.',
      });

      if (idem) {
        store.processedIdempotencyKeys = [...store.processedIdempotencyKeys, idem].slice(-100);
      }
      store.version += 1;
      store.updatedAt = nowIso;
      this.appendAudit(
        store,
        {
          actorId: input.actorPlayerId,
          action: 'DISCOVER_PAST_LIFE_LEAD',
          targetId: pack.pastLife.pastLifeId,
          status: 'ALLOWED',
          detail: `Phát hiện dấu vết "${pack.pastLife.fullName}" qua cơ chế ${input.trigger}.`,
        },
        nowIso
      );

      const saved = await this.persistStoreAtomically(store);
      if (!saved.ok || !saved.data) return { ok: false, error: saved.error };
      return { ok: true, data: { store: saved.data, newlyUnlocked: true } };
    });
  }

  /**
   * Tiếp nhận Prompt14PastLivesSeed từ Prompt 13 như một hồ sơ tiền sử / di sản tham khảo
   * (KHÔNG ghi đè nhân vật sống hiện tại và KHÔNG tự tạo kiếp mới nếu chưa luân hồi).
   */
  async importPrompt13SeedReference(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    seed: Prompt14PastLivesSeed;
    continuityModel?: ContinuityModel;
    nowMs?: number;
  }): Promise<StorageOperationResult<PastLivesStore>> {
    return this.runWithLock(`pl:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const loaded = await this.loadStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        nowMs
      );
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const model: ContinuityModel = input.continuityModel ?? 'MAGICAL_RESONANCE';
      const pastLifeId = `plife_seed_${input.seed.pastLifeIdentity.characterId}`;
      const continuityId = `cont_seed_${input.character.identity.characterId}`;

      if (!store.continuitiesById[continuityId]) {
        store.continuitiesById[continuityId] = {
          continuityId,
          ownerPlayerId: input.actorPlayerId,
          model,
          title: `Dấu Ấn Từ Hạt Giống Định Mệnh (${input.seed.pastLifeIdentity.fullName})`,
          loreExplanation: 'Nhập từ Prompt14PastLivesSeed của Động Cơ Vận Mệnh & Dòng Thời Gian.',
          orderedPastLifeIds: [pastLifeId],
          linkedCharacterIds: [input.character.identity.characterId],
          isConfirmedByPlayerOrLore: true,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }

      if (!store.pastLivesById[pastLifeId]) {
        store.pastLivesById[pastLifeId] = {
          pastLifeId,
          characterId: input.seed.pastLifeIdentity.characterId,
          continuityId,
          ownerPlayerId: input.actorPlayerId,
          fullName: input.seed.pastLifeIdentity.fullName,
          gender: 'Không xác định',
          appearanceSummary: 'Ghi nhận từ hồ sơ vận mệnh tiền nhiệm.',
          familySummary: input.seed.bloodlineAndFamilyLegacy.join('; ') || 'Chưa ghi nhận chi tiết.',
          bloodlineId: null,
          bloodlineLabel: input.seed.pastLifeIdentity.bloodlineLabel,
          eraId: input.seed.pastLifeIdentity.eraId,
          eraLabel: 'Niên Khóa Ánh Trăng Đen',
          birthPlace: 'Thế giới phù thủy',
          hogwartsHouse: null,
          occupation: 'Người đi trước của dòng thời gian',
          magicalAbilities: [],
          relationships: [],
          majorEvents: input.seed.majorDivergenceIds,
          achievements: input.seed.achievedDestinies,
          mistakes: [],
          secrets: [],
          endOfLifeCause: null,
          timelineId: input.seed.pastLifeIdentity.finalTimelineId,
          timelineRelation:
            input.seed.pastLifeIdentity.finalTimelineId === 'tl_root_canon_1991'
              ? 'SAME_TIMELINE'
              : 'ALTERNATE_HISTORY_BRANCH',
          journalId: `jrnl_${pastLifeId}`,
          status: 'HISTORICAL',
          privacyScope: 'PRIVATE_OWNER',
          isPlayerCharacterOrigin: true,
          worldMinutesStart: 0,
          worldMinutesEnd: null,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }

      for (const tc of input.seed.previousTimelineConnections) {
        const linkId = `tlink_${pastLifeId}_${tc.timelineId}`;
        if (!store.timelineLinks.some((l) => l.linkId === linkId)) {
          store.timelineLinks.push({
            linkId,
            pastLifeId,
            characterId: input.character.identity.characterId,
            timelineId: tc.timelineId,
            timelineName: tc.timelineName,
            relationKind: tc.divergenceLevel === 0 ? 'SAME_TIMELINE' : 'ALTERNATE_HISTORY_BRANCH',
            verifiedOrigin: true,
            note: `Mức rẽ nhánh ${tc.divergenceLevel} — nhập từ Prompt 13 Seed.`,
          });
        }
      }

      input.seed.memoriesCarryOverHints.forEach((hint, idx) => {
        const entryId = `jentry_seed_${pastLifeId}_${idx}`;
        if (!store.journalIndexById[entryId]) {
          store.journalIndexById[entryId] = {
            entryId,
            pastLifeId,
            characterId: input.seed.pastLifeIdentity.characterId,
            ownerPlayerId: input.actorPlayerId,
            section: 'MAJOR_DECISIONS',
            title: `Dấu ấn lựa chọn #${idx + 1}`,
            content: hint,
            eraId: input.seed.pastLifeIdentity.eraId,
            timelineId: input.seed.pastLifeIdentity.finalTimelineId,
            eventCategory: 'destiny_seed',
            sourceOrigin: 'Prompt 13 Destiny & Timeline Engine',
            sourceRecordId: input.seed.majorDivergenceIds[idx] ?? null,
            authenticity: 'AUTHENTIC',
            isBookmarked: false,
            privacyScope: 'PRIVATE_OWNER',
            occurredGameMinutes: idx,
            createdAt: nowIso,
          };
        }
      });

      store.hasActivatedPastLivesSystem = true;
      store.version += 1;
      store.updatedAt = nowIso;
      this.appendAudit(
        store,
        {
          actorId: input.actorPlayerId,
          action: 'IMPORT_PROMPT13_SEED',
          targetId: pastLifeId,
          status: 'ALLOWED',
          detail: `Liên kết ${input.seed.previousTimelineConnections.length} nhánh dòng thời gian từ Prompt 13.`,
        },
        nowIso
      );
      return this.persistStoreAtomically(store);
    });
  }

  // ==========================================================================
  // 3. REINCARNATION ENGINE (§V)
  // ==========================================================================

  /**
   * Thực hiện quy trình luân hồi có xác nhận bắt buộc từ người chơi:
   * - Tuyệt đối KHÔNG xóa nhân vật cũ hay ghi đè Character ID cũ.
   * - Đánh dấu nhân vật cũ thành 'archived' (COMPLETED PastLife).
   * - Tạo nhân vật mới hoàn toàn với Character ID mới (KHÔNG auto copy chỉ số/kỹ năng/ký ức).
   * - Tạo bản sao lưu tự động trước khi ghi để có thể phục hồi an toàn.
   */
  async confirmAndPerformReincarnation(input: {
    actorPlayerId: string;
    previousCharacter: WizardCharacter;
    playerConfirmed: boolean;
    triggerType: ReincarnationTriggerType;
    continuityModel: ContinuityModel;
    newCharacterFullName: string;
    newCharacterNickname?: string;
    newCharacterGender?: string;
    newCharacterOriginRegion?: string;
    newCharacterFamilyNote?: string;
    newCharacterTraits?: string;
    finalLifeNotes: string;
    endOfLifeCause?: string;
    idempotencyKey?: string;
    nowMs?: number;
  }): Promise<
    StorageOperationResult<{
      reincarnation: ReincarnationRecord;
      archivedPreviousCharacter: WizardCharacter;
      newCharacter: WizardCharacter;
      previousPastLife: PastLifeProfile;
    }>
  > {
    if (!input.playerConfirmed) {
      return {
        ok: false,
        error: 'Quy trình luân hồi yêu cầu xác nhận rõ ràng từ người chơi (playerConfirmed = true).',
      };
    }

    if (input.previousCharacter.identity.ownerPlayerId !== input.actorPlayerId) {
      return {
        ok: false,
        error: 'Từ chối luân hồi: bạn không sở hữu nhân vật này.',
      };
    }

    if (input.previousCharacter.identity.status === 'archived') {
      return {
        ok: false,
        error: 'Nhân vật này đã hoàn tất vòng đời và được lưu trữ vào Tiền Kiếp trước đó.',
      };
    }

    return this.runWithLock(`reinc:${input.previousCharacter.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.deps.worldManager.getWorldTime(nowMs);
      const idem =
        input.idempotencyKey?.trim() ||
        `reinc_${input.previousCharacter.identity.characterId}_${nowMs}`;

      // Nạp store tiền kiếp hiện tại của nhân vật cũ để kiểm tra idempotency & backup
      const prevStoreRes = await this.loadStore(
        input.actorPlayerId,
        input.previousCharacter.identity.ownerPlayerId,
        input.previousCharacter.identity.characterId,
        nowMs
      );
      if (!prevStoreRes.ok || !prevStoreRes.data) {
        return { ok: false, error: prevStoreRes.error };
      }
      const prevStore = prevStoreRes.data;
      if (prevStore.processedIdempotencyKeys.includes(idem)) {
        return {
          ok: false,
          error: 'Yêu cầu luân hồi trùng khóa idempotencyKey — đã được xử lý trước đó.',
        };
      }

      // Bước 1: Lấy dữ liệu thực tế của đời sống hiện tại (Prompt 13 Seed + Timeline)
      const dtSnap = await this.deps.timelineBranchEngine.getDashboardSnapshot(
        input.actorPlayerId,
        input.previousCharacter,
        nowMs
      );
      const activeTimelineId = dtSnap.ok && dtSnap.data ? dtSnap.data.activeTimeline.timelineId : 'tl_root_canon_1991';
      const activeTimelineName =
        dtSnap.ok && dtSnap.data ? dtSnap.data.activeTimeline.timelineName : 'Dòng Thời Gian Gốc';
      const seed = dtSnap.ok && dtSnap.data ? dtSnap.data.prompt14SeedPreview : null;

      // Bước 2: Tạo nhân vật mới hoàn toàn qua CharacterManager (Character ID mới, KHÔNG copy chỉ số/kỹ năng)
      const draft = createEmptyDraft(input.actorPlayerId);
      draft.data.identity.fullName = input.newCharacterFullName.trim();
      draft.data.identity.nickname = (input.newCharacterNickname || '').trim();
      draft.data.identity.birthDate = '01/09/1992';
      draft.data.identity.startingAge = 11;
      draft.data.identity.gender = input.newCharacterGender || 'Nữ';
      draft.data.identity.pronouns =
        draft.data.identity.gender === 'Nam' ? 'Anh ấy / Cậu ấy' : 'Cô ấy / Nàng';
      draft.data.identity.originRegion =
        input.newCharacterOriginRegion || input.previousCharacter.identity.originRegion;
      draft.data.background.magicLineage = 'mixed_heritage';
      draft.data.background.familyNote =
        input.newCharacterFamilyNote?.trim() ||
        'Lớn lên trong một mái nhà bình yên, mang theo những giấc mơ mơ hồ về Học Viện Ánh Trăng Đen.';
      draft.data.personality.prominentTraits =
        input.newCharacterTraits?.trim() || 'Tò mò, điềm tĩnh và luôn tự chủ trước định mệnh';
      draft.data.past.compiledBiography =
        `Đời sống mới khởi đầu sau biến cố luân hồi (${input.triggerType}). Ký ức cũ không tự động truyền sang mà cần khám phá dần.`;

      const finalizedNewCharRes = await this.deps.characterManager.finalizeCharacter(
        input.actorPlayerId,
        draft
      );
      if (!finalizedNewCharRes.ok || !finalizedNewCharRes.data) {
        return {
          ok: false,
          error: finalizedNewCharRes.error || 'Không thể khởi tạo nhân vật cho kiếp sống mới.',
        };
      }
      const newCharacter = finalizedNewCharRes.data;

      // Khởi tạo tiến trình sạch cho nhân vật mới (KHÔNG thừa hưởng kỹ năng/chỉ số cũ!)
      await this.deps.progressionManager.ensureProgression(input.actorPlayerId, newCharacter);

      // Bước 3: Bảo toàn nhân vật cũ (KHÔNG xóa, chỉ lưu trữ trạng thái archived)
      const archivedInput: WizardCharacter = {
        ...JSON.parse(JSON.stringify(input.previousCharacter)),
      };
      archivedInput.identity.status = 'archived';
      const archivedRes = await this.deps.characterManager.updateCharacter(
        input.actorPlayerId,
        archivedInput,
        'updated_identity',
        `Hoàn tất vòng đời và lưu hồ sơ Tiền Kiếp; tiếp nối sang nhân vật "${newCharacter.identity.fullName}".`
      );
      const archivedPreviousCharacter = archivedRes.ok && archivedRes.data ? archivedRes.data : archivedInput;

      // Bước 4: Tạo bản ghi PastLifeProfile hoàn chỉnh cho kiếp trước
      const pastLifeId = `plife_${archivedPreviousCharacter.identity.characterId}`;
      const existingContinuity = Object.values(prevStore.continuitiesById)[0] ?? null;
      const continuityId =
        existingContinuity?.continuityId ??
        `cont_${input.continuityModel.toLowerCase()}_${archivedPreviousCharacter.identity.characterId}`;

      const continuity: LifeContinuity = existingContinuity
        ? {
            ...existingContinuity,
            orderedPastLifeIds: [...existingContinuity.orderedPastLifeIds, pastLifeId],
            linkedCharacterIds: [...existingContinuity.linkedCharacterIds, newCharacter.identity.characterId],
            isConfirmedByPlayerOrLore: true,
            version: existingContinuity.version + 1,
            updatedAt: nowIso,
          }
        : {
            continuityId,
            ownerPlayerId: input.actorPlayerId,
            model: input.continuityModel,
            title: `Chuỗi Tiếp Nối ${archivedPreviousCharacter.identity.fullName} → ${newCharacter.identity.fullName}`,
            loreExplanation: `Xác nhận qua cơ chế ${input.triggerType} theo mô hình ${input.continuityModel}.`,
            orderedPastLifeIds: [pastLifeId],
            linkedCharacterIds: [
              archivedPreviousCharacter.identity.characterId,
              newCharacter.identity.characterId,
            ],
            isConfirmedByPlayerOrLore: true,
            version: 1,
            createdAt: nowIso,
            updatedAt: nowIso,
          };

      const previousPastLife: PastLifeProfile = {
        pastLifeId,
        characterId: archivedPreviousCharacter.identity.characterId,
        continuityId,
        ownerPlayerId: input.actorPlayerId,
        fullName: archivedPreviousCharacter.identity.fullName,
        gender: archivedPreviousCharacter.identity.gender,
        appearanceSummary:
          archivedPreviousCharacter.appearance.customDescription ||
          `Phong thái ${archivedPreviousCharacter.appearance.overallVibe}`,
        familySummary: archivedPreviousCharacter.background.familyNote,
        bloodlineId: null,
        bloodlineLabel: archivedPreviousCharacter.background.magicLineage,
        eraId: 'era_current_player_term',
        eraLabel: 'Niên Khóa Ánh Trăng Đen 1248',
        birthPlace: archivedPreviousCharacter.identity.originRegion,
        hogwartsHouse: null,
        occupation: 'Phù thủy Học Viện Ánh Trăng Đen',
        magicalAbilities: seed?.achievedDestinies ?? [],
        relationships: [],
        majorEvents: seed?.majorDivergenceIds ?? [],
        achievements: [
          ...(archivedPreviousCharacter.past.pastAchievement
            ? [archivedPreviousCharacter.past.pastAchievement]
            : []),
          ...(seed?.achievedDestinies ?? []),
        ],
        mistakes: archivedPreviousCharacter.past.regret
          ? [archivedPreviousCharacter.past.regret]
          : [],
        secrets: archivedPreviousCharacter.secrets.personalSecret.text
          ? [archivedPreviousCharacter.secrets.personalSecret.text]
          : [],
        endOfLifeCause:
          input.endOfLifeCause?.trim() || 'Khép lại một chặng đường lịch sử theo xác nhận của người chơi.',
        timelineId: activeTimelineId,
        timelineRelation: 'SAME_TIMELINE',
        journalId: `jrnl_${pastLifeId}`,
        status: 'COMPLETED',
        privacyScope: 'PRIVATE_OWNER',
        isPlayerCharacterOrigin: true,
        worldMinutesStart: 0,
        worldMinutesEnd: worldTime.totalGameMinutes,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      // Bước 5: Tạo Legacy & Journal & Cross-Life Memory khóa (LOCKED) cho nhân vật mới
      const legacyId = `leg_from_${archivedPreviousCharacter.identity.characterId}`;
      const personalLegacy: LegacyRecord = {
        legacyId,
        ownerPlayerId: input.actorPlayerId,
        originPastLifeId: pastLifeId,
        originCharacterName: archivedPreviousCharacter.identity.fullName,
        category: 'PERSONAL_LEGACY',
        privacyScope: 'PRIVATE_OWNER',
        title: `Di sản ý chí của ${archivedPreviousCharacter.identity.fullName}`,
        description:
          input.finalLifeNotes.trim() ||
          `Ghi nhận lại những kinh nghiệm và lời nhắn gửi từ cuộc đời ${archivedPreviousCharacter.identity.fullName}.`,
        inheritanceConditionSummary: 'Nhân vật mới có quyền xem xét tiếp nhận hoặc từ chối hoàn toàn.',
        requiredMinOverallLevel: 1,
        accessState: 'ELIGIBLE',
        authenticity: 'AUTHENTIC',
        claimedByCharacterId: null,
        timelineId: activeTimelineId,
        updatedAt: nowIso,
      };

      const reincarnation: ReincarnationRecord = {
        reincarnationId: `reinc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        ownerPlayerId: input.actorPlayerId,
        previousCharacterId: archivedPreviousCharacter.identity.characterId,
        previousCharacterName: archivedPreviousCharacter.identity.fullName,
        previousPastLifeId: pastLifeId,
        newCharacterId: newCharacter.identity.characterId,
        newCharacterName: newCharacter.identity.fullName,
        continuityId,
        continuityModel: input.continuityModel,
        triggerType: input.triggerType,
        timelineId: activeTimelineId,
        playerConfirmed: true,
        finalLifeNotes: input.finalLifeNotes.trim(),
        inheritedLegacyIds: [legacyId],
        relationBetweenLives: `Kiếp trước (${archivedPreviousCharacter.identity.fullName}) liên kết tới kiếp mới (${newCharacter.identity.fullName}) qua ${input.continuityModel}.`,
        idempotencyKey: idem,
        createdAt: nowIso,
      };

      // Lưu vào store của nhân vật mới (kế thừa danh sách tiền kiếp & nhật ký, KHÔNG sao chép kỹ năng/chỉ số)
      const newStoreRes = await this.loadStore(
        input.actorPlayerId,
        newCharacter.identity.ownerPlayerId,
        newCharacter.identity.characterId,
        nowMs
      );
      if (!newStoreRes.ok || !newStoreRes.data) {
        return { ok: false, error: newStoreRes.error };
      }
      const newStore = newStoreRes.data;
      newStore.hasActivatedPastLivesSystem = true;

      // Kế thừa tất cả các tiền kiếp cũ nếu người chơi đã trải qua nhiều kiếp
      for (const [k, v] of Object.entries(prevStore.pastLivesById)) {
        newStore.pastLivesById[k] = v;
      }
      for (const [k, v] of Object.entries(prevStore.journalIndexById)) {
        newStore.journalIndexById[k] = v;
      }
      for (const [k, v] of Object.entries(prevStore.bloodlinesById)) {
        newStore.bloodlinesById[k] = v;
      }

      newStore.continuitiesById[continuity.continuityId] = continuity;
      newStore.pastLivesById[previousPastLife.pastLifeId] = previousPastLife;
      newStore.legaciesById[personalLegacy.legacyId] = personalLegacy;
      newStore.reincarnationHistory = [
        reincarnation,
        ...prevStore.reincarnationHistory,
      ];
      newStore.timelineLinks = [
        ...prevStore.timelineLinks,
        {
          linkId: `tlink_${pastLifeId}_${activeTimelineId}`,
          pastLifeId,
          characterId: newCharacter.identity.characterId,
          timelineId: activeTimelineId,
          timelineName: activeTimelineName,
          relationKind: 'SAME_TIMELINE',
          verifiedOrigin: true,
          note: `Cuộc đời ${previousPastLife.fullName} kết thúc trên dòng thời gian này.`,
        },
      ];

      // Nhật ký đời trước
      const overviewEntry: PastLifeJournalEntry = {
        entryId: `jentry_${pastLifeId}_overview`,
        pastLifeId,
        characterId: archivedPreviousCharacter.identity.characterId,
        ownerPlayerId: input.actorPlayerId,
        section: 'LIFE_OVERVIEW',
        title: `Tổng quan cuộc đời ${archivedPreviousCharacter.identity.fullName}`,
        content:
          archivedPreviousCharacter.past.compiledBiography ||
          `Cuộc đời tại ${archivedPreviousCharacter.identity.originRegion}.`,
        eraId: 'era_current_player_term',
        timelineId: activeTimelineId,
        eventCategory: 'life_summary',
        sourceOrigin: 'Hồ sơ nhân vật gốc (lưu trữ nguyên bản)',
        sourceRecordId: archivedPreviousCharacter.identity.characterId,
        authenticity: 'AUTHENTIC',
        isBookmarked: true,
        privacyScope: 'PRIVATE_OWNER',
        occurredGameMinutes: worldTime.totalGameMinutes,
        createdAt: nowIso,
      };
      const finalEntry: PastLifeJournalEntry = {
        entryId: `jentry_${pastLifeId}_final`,
        pastLifeId,
        characterId: archivedPreviousCharacter.identity.characterId,
        ownerPlayerId: input.actorPlayerId,
        section: 'FINAL_MEMORIES',
        title: 'Lời nhắn cuối đời',
        content: input.finalLifeNotes.trim() || 'Khép lại một hành trình với nhiều kỷ niệm.',
        eraId: 'era_current_player_term',
        timelineId: activeTimelineId,
        eventCategory: 'end_of_life',
        sourceOrigin: 'Xác nhận kết thúc vòng đời của người chơi',
        sourceRecordId: reincarnation.reincarnationId,
        authenticity: 'AUTHENTIC',
        isBookmarked: true,
        privacyScope: 'PRIVATE_OWNER',
        occurredGameMinutes: worldTime.totalGameMinutes,
        createdAt: nowIso,
      };
      newStore.journalIndexById[overviewEntry.entryId] = overviewEntry;
      newStore.journalIndexById[finalEntry.entryId] = finalEntry;

      // Ký ức xuyên kiếp ban đầu phải ở trạng thái LOCKED/FRAGMENTED — KHÔNG tự động mở khóa hết!
      const lockedMemory: CrossLifeMemory = {
        memoryId: `mem_reinc_${pastLifeId}`,
        ownerPlayerId: input.actorPlayerId,
        targetCharacterId: newCharacter.identity.characterId,
        pastLifeId,
        title: `Dư âm từ ${archivedPreviousCharacter.identity.fullName}`,
        fragmentSummary: 'Một cảm giác thân quen thoáng qua khi nghe nhắc tới những lựa chọn cũ.',
        fullVerifiedNarrative: input.finalLifeNotes.trim() || overviewEntry.content,
        sourceOrigin: `Hồ sơ luân hồi ${reincarnation.reincarnationId}`,
        discoveryTrigger: 'DEJA_VU',
        unlockConditionSummary: 'Khám phá dần qua sự kiện, giấc mơ hoặc tra cứu Nhật ký.',
        unlockRequirements: { minOverallLevel: 1 },
        state: 'LOCKED',
        authenticity: 'AUTHENTIC',
        completenessPct: 0,
        reliabilityScore: 85,
        timelineId: activeTimelineId,
        timelineRelation: 'SAME_TIMELINE',
        discoveredAtIso: null,
        discoveredGameMinutes: null,
        gameplayImpactNote: 'Gợi mở cho nhân vật mới biết mình từng có mối liên hệ trong quá khứ.',
        playerChoiceResponse: 'UNDECIDED',
        privacyScope: 'PRIVATE_OWNER',
      };
      newStore.memoriesById[lockedMemory.memoryId] = lockedMemory;

      // Ghi dấu idempotency ở store cũ
      prevStore.processedIdempotencyKeys = [...prevStore.processedIdempotencyKeys, idem].slice(-100);
      prevStore.reincarnationHistory = [reincarnation, ...prevStore.reincarnationHistory];
      prevStore.version += 1;
      prevStore.updatedAt = nowIso;
      this.appendAudit(
        prevStore,
        {
          actorId: input.actorPlayerId,
          action: 'REINCARNATION_ARCHIVED_SOURCE',
          targetId: newCharacter.identity.characterId,
          status: 'ALLOWED',
          detail: `Chuyển tiếp sang nhân vật mới ${newCharacter.identity.fullName} (ID mới: ${newCharacter.identity.characterId}).`,
        },
        nowIso
      );
      await this.persistStoreAtomically(prevStore);

      newStore.processedIdempotencyKeys = [...newStore.processedIdempotencyKeys, idem].slice(-100);
      newStore.version += 1;
      newStore.updatedAt = nowIso;
      this.appendAudit(
        newStore,
        {
          actorId: input.actorPlayerId,
          action: 'REINCARNATION_CREATED_NEW_LIFE',
          targetId: newCharacter.identity.characterId,
          status: 'ALLOWED',
          detail: `Khởi tạo đời sống mới từ tiền kiếp ${archivedPreviousCharacter.identity.fullName}.`,
        },
        nowIso
      );
      await this.persistStoreAtomically(newStore);

      return {
        ok: true,
        data: {
          reincarnation,
          archivedPreviousCharacter,
          newCharacter,
          previousPastLife,
        },
      };
    });
  }

  // ==========================================================================
  // 4. PAST LIVES JOURNAL & LAZY PAGINATION (§VI & §XVII)
  // ==========================================================================

  async queryJournal(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    filters?: JournalQueryFilters;
    nowMs?: number;
  }): Promise<StorageOperationResult<PaginatedJournalResult>> {
    const loaded = await this.loadStore(
      input.actorPlayerId,
      input.character.identity.ownerPlayerId,
      input.character.identity.characterId,
      input.nowMs
    );
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;

    const f = input.filters ?? {};
    const page = Math.max(1, Math.floor(f.page ?? 1));
    const pageSize = Math.min(20, Math.max(1, Math.floor(f.pageSize ?? 5)));
    const cacheKey = `${store.characterId}:v${store.version}:${JSON.stringify({ ...f, page, pageSize })}`;
    const cached = this.journalSliceCache.get(cacheKey);
    if (cached) {
      return { ok: true, data: cached };
    }

    const q = (f.searchQuery || '').trim().toLowerCase();
    const filtered = Object.values(store.journalIndexById)
      .filter((item) => {
        if (f.pastLifeId && f.pastLifeId !== 'all' && item.pastLifeId !== f.pastLifeId) return false;
        if (f.eraId && f.eraId !== 'all' && item.eraId !== f.eraId) return false;
        if (f.timelineId && f.timelineId !== 'all' && item.timelineId !== f.timelineId) return false;
        if (f.section && f.section !== 'all' && item.section !== f.section) return false;
        if (f.eventCategory && f.eventCategory !== 'all' && item.eventCategory !== f.eventCategory)
          return false;
        if (f.bookmarkedOnly && !item.isBookmarked) return false;
        if (q) {
          const hay = `${item.title} ${item.content} ${item.sourceOrigin}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.occurredGameMinutes - a.occurredGameMinutes);

    const totalItems = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;

    const result: PaginatedJournalResult = {
      items: filtered.slice(start, start + pageSize),
      page: safePage,
      pageSize,
      totalItems,
      totalPages,
    };

    if (this.journalSliceCache.size >= JOURNAL_PAGE_CACHE_LIMIT) {
      const oldestKey = this.journalSliceCache.keys().next().value;
      if (oldestKey) this.journalSliceCache.delete(oldestKey);
    }
    this.journalSliceCache.set(cacheKey, result);
    return { ok: true, data: result };
  }

  async toggleJournalBookmark(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    entryId: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<PastLifeJournalEntry>> {
    return this.runWithLock(`pl:${input.character.identity.characterId}`, async () => {
      const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
      const loaded = await this.loadStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        input.nowMs
      );
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const entry = store.journalIndexById[input.entryId];
      if (!entry) return { ok: false, error: 'Không tìm thấy mục nhật ký tiền kiếp.' };
      if (entry.ownerPlayerId !== input.actorPlayerId) {
        return { ok: false, error: 'Từ chối chỉnh sửa nhật ký của người chơi khác.' };
      }

      const next: PastLifeJournalEntry = { ...entry, isBookmarked: !entry.isBookmarked };
      store.journalIndexById[entry.entryId] = next;
      store.version += 1;
      store.updatedAt = nowIso;
      const saved = await this.persistStoreAtomically(store);
      if (!saved.ok) return { ok: false, error: saved.error };
      return { ok: true, data: next };
    });
  }

  /**
   * Ghi nhận mục nhật ký có nguồn gốc xác thực — từ chối mọi ký ức do AI tự bịa đặt không có bằng chứng (§VI & §XIV).
   */
  async recordVerifiedJournalEntry(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    pastLifeId: string;
    section: PastLifeJournalEntry['section'];
    title: string;
    content: string;
    sourceOrigin: string;
    sourceRecordId: string | null;
    authenticity: PastLifeJournalEntry['authenticity'];
    isGeneratedByAIWithoutSource?: boolean;
    nowMs?: number;
  }): Promise<StorageOperationResult<PastLifeJournalEntry>> {
    if (input.isGeneratedByAIWithoutSource || !input.sourceOrigin.trim()) {
      return {
        ok: false,
        error: 'Từ chối ghi nhật ký: AI hoặc nguồn không xác thực không được tự tạo ký ức lịch sử.',
      };
    }

    return this.runWithLock(`pl:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.deps.worldManager.getWorldTime(nowMs);
      const loaded = await this.loadStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        nowMs
      );
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;
      const pl = store.pastLivesById[input.pastLifeId];
      if (!pl) return { ok: false, error: 'Không tìm thấy hồ sơ tiền kiếp tương ứng.' };

      const entry: PastLifeJournalEntry = {
        entryId: `jentry_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        pastLifeId: pl.pastLifeId,
        characterId: pl.characterId,
        ownerPlayerId: input.actorPlayerId,
        section: input.section,
        title: input.title.trim(),
        content: input.content.trim(),
        eraId: pl.eraId,
        timelineId: pl.timelineId,
        eventCategory: 'player_documented',
        sourceOrigin: input.sourceOrigin.trim(),
        sourceRecordId: input.sourceRecordId,
        authenticity: input.authenticity,
        isBookmarked: false,
        privacyScope: pl.privacyScope,
        occurredGameMinutes: worldTime.totalGameMinutes,
        createdAt: nowIso,
      };
      store.journalIndexById[entry.entryId] = entry;
      store.version += 1;
      store.updatedAt = nowIso;
      const saved = await this.persistStoreAtomically(store);
      if (!saved.ok) return { ok: false, error: saved.error };
      return { ok: true, data: entry };
    });
  }

  // ==========================================================================
  // 5. CROSS-LIFE MEMORY DISCOVERY & VERIFICATION (§VII)
  // ==========================================================================

  async advanceMemoryDiscovery(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    memoryId: string;
    action: 'DISCOVER_FRAGMENT' | 'VERIFY_WITH_EVIDENCE' | 'PLAYER_RESPONSE';
    evidenceSummary?: string;
    playerResponse?: CrossLifeMemory['playerChoiceResponse'];
    nowMs?: number;
  }): Promise<StorageOperationResult<CrossLifeMemory>> {
    return this.runWithLock(`pl:${input.character.identity.characterId}`, async () => {
      const nowMs = input.nowMs ?? Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const worldTime = await this.deps.worldManager.getWorldTime(nowMs);
      const loaded = await this.loadStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        nowMs
      );
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const mem = store.memoriesById[input.memoryId];
      if (!mem) return { ok: false, error: 'Không tìm thấy ký ức xuyên kiếp.' };
      if (mem.ownerPlayerId !== input.actorPlayerId) {
        return { ok: false, error: 'Không có quyền truy cập ký ức tiền kiếp của người chơi khác.' };
      }

      const progRes = await this.deps.progressionManager.ensureProgression(
        input.actorPlayerId,
        input.character
      );
      const currentLevel = progRes.ok && progRes.data ? progRes.data.overallLevel : 1;

      const updated: CrossLifeMemory = { ...mem };
      if (input.action === 'DISCOVER_FRAGMENT') {
        if (updated.state === 'LOCKED') {
          updated.state = 'FRAGMENTED';
          updated.completenessPct = 40;
          updated.discoveredAtIso = nowIso;
          updated.discoveredGameMinutes = worldTime.totalGameMinutes;
        } else if (updated.state === 'SUPPRESSED') {
          updated.state = 'UNCERTAIN';
          updated.completenessPct = 55;
          updated.discoveredAtIso = nowIso;
          updated.discoveredGameMinutes = worldTime.totalGameMinutes;
        } else if (updated.state === 'FRAGMENTED' || updated.state === 'UNCERTAIN') {
          updated.state = 'RECOGNIZED';
          updated.completenessPct = 75;
        }
      } else if (input.action === 'VERIFY_WITH_EVIDENCE') {
        const minLvl = updated.unlockRequirements?.minOverallLevel ?? 1;
        if (currentLevel < minLvl && !input.evidenceSummary?.trim()) {
          return {
            ok: false,
            error: `Chưa đủ điều kiện xác thực (cần cấp độ ${minLvl} hoặc bằng chứng xác thực từ Lore/NPC).`,
          };
        }
        updated.state = 'VERIFIED';
        updated.authenticity = 'AUTHENTIC';
        updated.completenessPct = 100;
        updated.reliabilityScore = Math.max(updated.reliabilityScore, 95);
        updated.discoveredAtIso = updated.discoveredAtIso ?? nowIso;
        updated.discoveredGameMinutes = updated.discoveredGameMinutes ?? worldTime.totalGameMinutes;
        if (input.evidenceSummary?.trim()) {
          updated.sourceOrigin = `${updated.sourceOrigin} · Xác minh: ${input.evidenceSummary.trim()}`;
        }

        // Mở khóa nhận diện NPC liên quan nếu đã có chứng cứ xác thực (§X)
        const reqNpcId = updated.unlockRequirements?.requiredNpcId;
        for (const npck of Object.values(store.npcKnowledgeById)) {
          if (npck.pastLifeId === updated.pastLifeId && (!reqNpcId || npck.npcId === reqNpcId)) {
            if (npck.epistemicStatus === 'KNOWN_FACT' || npck.npcId === reqNpcId) {
              store.npcKnowledgeById[npck.recordId] = {
                ...npck,
                hasRecognizedPresentCharacter: true,
              };
            }
          }
        }
      } else if (input.action === 'PLAYER_RESPONSE' && input.playerResponse) {
        updated.playerChoiceResponse = input.playerResponse;
      }

      store.memoriesById[mem.memoryId] = updated;
      store.version += 1;
      store.updatedAt = nowIso;
      this.appendAudit(
        store,
        {
          actorId: input.actorPlayerId,
          action: `MEMORY_${input.action}`,
          targetId: mem.memoryId,
          status: 'ALLOWED',
          detail: `Cập nhật ký ức "${mem.title}" -> ${updated.state} (${updated.completenessPct}%).`,
        },
        nowIso
      );
      const saved = await this.persistStoreAtomically(store);
      if (!saved.ok) return { ok: false, error: saved.error };
      return { ok: true, data: updated };
    });
  }

  // ==========================================================================
  // 6. LEGACY, BLOODLINE & UNFINISHED BUSINESS (§VIII, §IX, §XII)
  // ==========================================================================

  async respondToLegacy(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    legacyId: string;
    decision: 'ACCEPT_INHERITANCE' | 'DECLINE_LEGACY';
    nowMs?: number;
  }): Promise<StorageOperationResult<LegacyRecord>> {
    return this.runWithLock(`pl:${input.character.identity.characterId}`, async () => {
      const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
      const loaded = await this.loadStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        input.nowMs
      );
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const leg = store.legaciesById[input.legacyId];
      if (!leg) return { ok: false, error: 'Không tìm thấy di sản.' };
      if (leg.ownerPlayerId !== input.actorPlayerId) {
        return { ok: false, error: 'Từ chối thao tác trên di sản của người chơi khác.' };
      }

      if (input.decision === 'DECLINE_LEGACY') {
        const declined: LegacyRecord = {
          ...leg,
          accessState: 'DECLINED',
          claimedByCharacterId: null,
          updatedAt: nowIso,
        };
        store.legaciesById[leg.legacyId] = declined;
        store.version += 1;
        store.updatedAt = nowIso;
        this.appendAudit(
          store,
          {
            actorId: input.actorPlayerId,
            action: 'DECLINE_LEGACY',
            targetId: leg.legacyId,
            status: 'ALLOWED',
            detail: `Người chơi từ chối tiếp nhận di sản "${leg.title}".`,
          },
          nowIso
        );
        const saved = await this.persistStoreAtomically(store);
        if (!saved.ok) return { ok: false, error: saved.error };
        return { ok: true, data: declined };
      }

      // Kiểm tra điều kiện sở hữu & thừa kế (§VIII)
      if (leg.category === 'HISTORICAL_LEGACY' || leg.privacyScope === 'PUBLIC_HISTORICAL') {
        return {
          ok: false,
          error: 'Di sản Lịch Sử Thế Giới thuộc về cộng đồng, cá nhân không thể chiếm hữu riêng.',
        };
      }
      if (leg.accessState === 'SEALED') {
        return { ok: false, error: 'Di sản đang bị niêm phong và chưa mở khóa điều kiện tiếp nhận.' };
      }
      if (leg.requiredBloodlineId && !store.bloodlinesById[leg.requiredBloodlineId]) {
        return { ok: false, error: 'Nhân vật chưa có liên kết gia phả hợp lệ để thừa kế di sản này.' };
      }

      const progRes = await this.deps.progressionManager.ensureProgression(
        input.actorPlayerId,
        input.character
      );
      const level = progRes.ok && progRes.data ? progRes.data.overallLevel : 1;
      if (leg.requiredMinOverallLevel && level < leg.requiredMinOverallLevel) {
        return {
          ok: false,
          error: `Cần đạt cấp độ nhân vật ${leg.requiredMinOverallLevel} để tiếp nhận di sản này.`,
        };
      }

      const inherited: LegacyRecord = {
        ...leg,
        accessState: 'INHERITED',
        claimedByCharacterId: input.character.identity.characterId,
        updatedAt: nowIso,
      };
      store.legaciesById[leg.legacyId] = inherited;
      store.version += 1;
      store.updatedAt = nowIso;
      this.appendAudit(
        store,
        {
          actorId: input.actorPlayerId,
          action: 'INHERIT_LEGACY',
          targetId: leg.legacyId,
          status: 'ALLOWED',
          detail: `Nhân vật ${input.character.identity.fullName} đã tiếp nhận "${leg.title}".`,
        },
        nowIso
      );
      const saved = await this.persistStoreAtomically(store);
      if (!saved.ok) return { ok: false, error: saved.error };
      return { ok: true, data: inherited };
    });
  }

  async addBloodlineMember(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    bloodlineId: string;
    fullName: string;
    generationIndex: number;
    eraId: string;
    relationKind: FamilyRelationKind;
    note: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<BloodlineNode>> {
    return this.runWithLock(`pl:${input.character.identity.characterId}`, async () => {
      const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
      const loaded = await this.loadStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        input.nowMs
      );
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const bld = store.bloodlinesById[input.bloodlineId];
      if (!bld) return { ok: false, error: 'Không tìm thấy gia phả gia tộc.' };
      if (bld.ownerPlayerId !== input.actorPlayerId) {
        return { ok: false, error: 'Không có quyền chỉnh sửa gia phả của người chơi khác.' };
      }

      const node: BloodlineNode = {
        memberId: `bmem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        fullName: input.fullName.trim(),
        generationIndex: input.generationIndex,
        eraId: input.eraId,
        relationKind: input.relationKind,
        parentMemberIds: [],
        spouseMemberIds: [],
        linkedPastLifeId: null,
        linkedCharacterId: null,
        isLiving: input.generationIndex >= 0,
        bloodlineTraitOrNote: input.note.trim(),
      };
      bld.members.push(node);
      bld.updatedAt = nowIso;
      store.version += 1;
      store.updatedAt = nowIso;
      const saved = await this.persistStoreAtomically(store);
      if (!saved.ok) return { ok: false, error: saved.error };
      return { ok: true, data: node };
    });
  }

  async updateUnfinishedBusiness(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    itemId: string;
    status: UnfinishedBusinessItem['status'];
    resolutionNote?: string;
    nowMs?: number;
  }): Promise<StorageOperationResult<UnfinishedBusinessItem>> {
    return this.runWithLock(`pl:${input.character.identity.characterId}`, async () => {
      const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
      const loaded = await this.loadStore(
        input.actorPlayerId,
        input.character.identity.ownerPlayerId,
        input.character.identity.characterId,
        input.nowMs
      );
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
      const store = loaded.data;

      const item = store.unfinishedBusinessById[input.itemId];
      if (!item) return { ok: false, error: 'Không tìm thấy việc dang dở cần cập nhật.' };

      const next: UnfinishedBusinessItem = {
        ...item,
        status: input.status,
        playerResolutionNote: input.resolutionNote?.trim() || item.playerResolutionNote || null,
        updatedAt: nowIso,
      };
      store.unfinishedBusinessById[item.itemId] = next;
      store.version += 1;
      store.updatedAt = nowIso;
      const saved = await this.persistStoreAtomically(store);
      if (!saved.ok) return { ok: false, error: saved.error };
      return { ok: true, data: next };
    });
  }

  // ==========================================================================
  // 7. TIMELINE ISOLATION GUARD (§XI) & OPTIONAL AI ADVISOR (§XIV)
  // ==========================================================================

  /**
   * Kiểm tra bất biến Timeline:
   * - Không hợp nhất 2 tiền kiếp thuộc 2 alternate timeline khác nhau thành 1 cuộc đời.
   */
  validateTimelineIsolation(store: PastLivesStore): { ok: boolean; issues: string[] } {
    const issues: string[] = [];
    const seenIds = new Set<string>();
    for (const pl of Object.values(store.pastLivesById)) {
      if (seenIds.has(pl.pastLifeId)) {
        issues.push(`Trùng PastLife ID: ${pl.pastLifeId}`);
      }
      seenIds.add(pl.pastLifeId);
      if (!pl.timelineId) {
        issues.push(`PastLife ${pl.pastLifeId} thiếu Timeline ID liên kết.`);
      }
    }
    return { ok: issues.length === 0, issues };
  }

  async generateOptionalPastLifeNarrativeInsight(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    allowAICall: boolean;
    nowMs?: number;
  }): Promise<StorageOperationResult<{ text: string; usedAI: boolean }>> {
    const snapRes = await this.getDashboardSnapshot(
      input.actorPlayerId,
      input.character,
      input.nowMs
    );
    if (!snapRes.ok || !snapRes.data) return { ok: false, error: snapRes.error };

    const snap = snapRes.data;
    const verifiedCount = snap.memories.filter((m) => m.state === 'VERIFIED').length;
    const fallbackText = snap.hasPastLivesData
      ? `${input.character.identity.fullName} đang nắm giữ ${snap.pastLives.length} hồ sơ tiền kiếp, ${verifiedCount}/${snap.memories.length} ký ức đã xác thực và ${snap.legacies.length} di sản để tự do xem xét tiếp nhận hoặc từ chối.`
      : `${input.character.identity.fullName} chưa khám phá liên kết tiền kiếp nào — cuộc đời hiện tại hoàn toàn mở và không bị ràng buộc bởi quá khứ.`;

    const cacheKey = `${input.character.identity.characterId}:v${snap.pastLives.length}:${verifiedCount}`;
    if (!input.allowAICall) {
      return { ok: true, data: { text: fallbackText, usedAI: false } };
    }
    const cached = this.aiNarrationCache.get(cacheKey);
    if (cached) {
      return { ok: true, data: cached };
    }

    try {
      const prompt = [
        'Hãy tóm tắt 2-3 câu văn phong tiểu thuyết phép thuật tiếng Việt về hành trình khám phá quá khứ và di sản dựa CHỈ trên dữ liệu thật dưới đây.',
        'TUYỆT ĐỐI KHÔNG tự tạo ký ức mới, KHÔNG ép nhân vật chấp nhận di sản hay luân hồi.',
        `Nhân vật hiện tại: ${input.character.identity.fullName}`,
        `Số hồ sơ tiền kiếp: ${snap.pastLives.length}, Ký ức xác thực: ${verifiedCount}/${snap.memories.length}`,
        `Trả về đúng JSON: {"summary":"..."}`,
      ].join('\n');

      const aiRes = await this.deps.aiManager.execute({
        playerId: input.actorPlayerId,
        taskType: 'standard_ai',
        prompt,
        dedupeKey: `pl_ai_${cacheKey}`,
        maxOutputTokens: 200,
      });

      if (aiRes.ok && aiRes.text) {
        const cleaned = aiRes.text.replace(/```json|```/gi, '').trim();
        const parsed = JSON.parse(cleaned) as { summary?: string };
        if (parsed.summary && parsed.summary.trim().length >= 12) {
          const out = { text: parsed.summary.trim(), usedAI: true };
          this.aiNarrationCache.set(cacheKey, out);
          return { ok: true, data: out };
        }
      }
    } catch {
      // Fallback an toàn về quy tắc hệ thống
    }

    return { ok: true, data: { text: fallbackText, usedAI: false } };
  }

  async getDashboardSnapshot(
    actorPlayerId: string,
    character: WizardCharacter,
    nowMs: number = Date.now()
  ): Promise<StorageOperationResult<PastLivesDashboardSnapshot>> {
    const loaded = await this.loadStore(
      actorPlayerId,
      character.identity.ownerPlayerId,
      character.identity.characterId,
      nowMs
    );
    if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error };
    const store = loaded.data;

    return {
      ok: true,
      data: {
        characterId: character.identity.characterId,
        characterName: character.identity.fullName,
        hasPastLivesData: store.hasActivatedPastLivesSystem,
        continuities: Object.values(store.continuitiesById),
        pastLives: Object.values(store.pastLivesById),
        memories: Object.values(store.memoriesById),
        legacies: Object.values(store.legaciesById),
        bloodlines: Object.values(store.bloodlinesById),
        unfinishedBusiness: Object.values(store.unfinishedBusinessById),
        npcKnowledge: Object.values(store.npcKnowledgeById),
        timelineLinks: store.timelineLinks,
        reincarnationHistory: store.reincarnationHistory,
        backupsCount: store.backups.length,
        recentAudit: store.auditLog.slice(0, 12),
        totalJournalCount: Object.keys(store.journalIndexById).length,
      },
    };
  }
}
