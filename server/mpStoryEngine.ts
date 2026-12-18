import crypto from 'node:crypto';
import type {
  ConsequenceExecutionRecord,
  StoryChoiceDefinition,
  StoryChoiceRecord,
  StoryFlagRecord,
  StorylineDefinition,
} from '../src/types/canonStory';
import { CANON_STORYLINE_CATALOG } from '../src/story/canonStoryCatalog';
import type { VerifiedSessionContext } from './mpAuth';
import type { MpDatabase } from './mpDatabase';

export interface StoryBroadcastHooks {
  onStoryUpdated?: (payload: {
    scope: 'PERSONAL_STORY' | 'SHARED_STORY' | 'WORLD_STORY';
    storylineId: string;
    actorName: string;
    summary: string;
    version: number;
  }) => void;
}

export interface ServerWorldStoryStateRow {
  storylineId: string;
  status: string;
  activeOutcomeSummary: string | null;
  divergedFromCanon: boolean;
  lastChoiceSummary: string | null;
  contributorCount: number;
  version: number;
  updatedAt: string;
}

export class MpStoryEngine {
  private readonly db: MpDatabase;
  private hooks: StoryBroadcastHooks = {};

  constructor(database: MpDatabase) {
    this.db = database;
  }

  setBroadcastHooks(hooks: StoryBroadcastHooks): void {
    this.hooks = hooks;
  }

  private logAudit(
    accountId: string | null,
    action: string,
    targetId: string,
    status: string,
    detail: string
  ): void {
    this.db.db
      .prepare(
        `INSERT INTO story_audit_logs (audit_id, account_id, action, target_id, status, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        `saud_${crypto.randomUUID().slice(0, 12)}`,
        accountId,
        action,
        targetId,
        status,
        detail,
        new Date().toISOString()
      );
  }

  listStorylinesOverview(ctx: VerifiedSessionContext | null, characterId: string | null): {
    storylines: Array<{
      storylineId: string;
      title: string;
      category: string;
      scope: string;
      eraId: string;
      canonReference: StorylineDefinition['canonReference'];
      worldState: ServerWorldStoryStateRow | null;
      personalProgress: Record<string, unknown> | null;
    }>;
    worldFlags: StoryFlagRecord[];
  } {
    const metaRows = this.db.db
      .prepare('SELECT payload_json FROM canon_storylines_meta ORDER BY storyline_id ASC')
      .all() as Array<{ payload_json: string }>;

    const defs: StorylineDefinition[] =
      metaRows.length > 0
        ? metaRows.map((r) => JSON.parse(r.payload_json) as StorylineDefinition)
        : CANON_STORYLINE_CATALOG;

    const worldRows = this.db.db
      .prepare(
        `SELECT storyline_id, status, diverged_from_canon, payload_json, version, updated_at
         FROM story_progress WHERE scope IN ('WORLD_STORY', 'SHARED_STORY')`
      )
      .all() as Array<{
      storyline_id: string;
      status: string;
      diverged_from_canon: number;
      payload_json: string;
      version: number;
      updated_at: string;
    }>;

    const worldMap = new Map<string, ServerWorldStoryStateRow>();
    for (const r of worldRows) {
      const parsed = JSON.parse(r.payload_json) as Partial<ServerWorldStoryStateRow>;
      worldMap.set(r.storyline_id, {
        storylineId: r.storyline_id,
        status: r.status,
        activeOutcomeSummary: parsed.activeOutcomeSummary ?? null,
        divergedFromCanon: Boolean(r.diverged_from_canon),
        lastChoiceSummary: parsed.lastChoiceSummary ?? null,
        contributorCount: parsed.contributorCount ?? 0,
        version: Number(r.version),
        updatedAt: r.updated_at,
      });
    }

    const personalMap = new Map<string, Record<string, unknown>>();
    if (ctx && characterId) {
      const pRows = this.db.db
        .prepare(
          `SELECT storyline_id, payload_json, version, status, diverged_from_canon, updated_at
           FROM story_progress WHERE scope = 'PERSONAL_STORY' AND owner_account_id = ? AND character_id = ?`
        )
        .all(ctx.account.accountId, characterId) as Array<{
        storyline_id: string;
        payload_json: string;
        version: number;
        status: string;
        diverged_from_canon: number;
        updated_at: string;
      }>;
      for (const pr of pRows) {
        personalMap.set(pr.storyline_id, {
          ...JSON.parse(pr.payload_json),
          status: pr.status,
          divergedFromCanon: Boolean(pr.diverged_from_canon),
          version: Number(pr.version),
          updatedAt: pr.updated_at,
        });
      }
    }

    const worldFlagRows = this.db.db
      .prepare(
        `SELECT flag_key, scope, storyline_id, value_json, updated_at
         FROM story_flags WHERE scope IN ('WORLD_SCOPE', 'TIMELINE_SCOPE')`
      )
      .all() as Array<{
      flag_key: string;
      scope: string;
      storyline_id: string;
      value_json: string;
      updated_at: string;
    }>;

    const worldFlags: StoryFlagRecord[] = worldFlagRows.map((fr) => ({
      scope: fr.scope as StoryFlagRecord['scope'],
      key: fr.flag_key.replace(/^(WORLD_SCOPE|TIMELINE_SCOPE)::/, ''),
      value: JSON.parse(fr.value_json) as string | number | boolean,
      sourceStorylineId: fr.storyline_id,
      sourceChoiceId: 'server_sync',
      updatedAtGameMinutes: 0,
      updatedAtIso: fr.updated_at,
    }));

    return {
      storylines: defs.map((d) => ({
        storylineId: d.storylineId,
        title: d.title,
        category: d.category,
        scope: d.scope,
        eraId: d.eraId,
        canonReference: d.canonReference,
        worldState: worldMap.get(d.storylineId) ?? null,
        personalProgress: personalMap.get(d.storylineId) ?? null,
      })),
      worldFlags,
    };
  }

  /**
   * Thực thi lựa chọn cốt truyện phía server với:
   * - Kiểm tra sở hữu nhân vật (RBAC / Ownership)
   * - Chặn client gửi custom consequence payload
   * - Chặn choiceId giả mạo hoặc confirmationRequired chưa xác nhận
   * - Chống trùng lặp idempotency_key
   * - Optimistic Concurrency Check (expectedVersion) cho WORLD_STORY / SHARED_STORY
   * - Bảo vệ Canon Reference bất biến
   */
  submitStoryChoice(
    ctx: VerifiedSessionContext,
    input: {
      characterId: string;
      storylineId: string;
      sceneId: string;
      choiceId: string;
      confirmedByPlayer: boolean;
      expectedVersion?: number;
      idempotencyKey?: string;
      clientCustomConsequences?: unknown;
      characterOwnedSkillLevels?: Record<string, number>;
      characterInventoryItems?: string[];
    }
  ): {
    status: number;
    ok: boolean;
    error?: string;
    requiresConfirmation?: boolean;
    data?: {
      choiceRecord: StoryChoiceRecord;
      worldState: ServerWorldStoryStateRow | null;
      personalVersion: number;
      immediateSummaries: string[];
    };
  } {
    if (input.clientCustomConsequences !== undefined) {
      this.logAudit(
        ctx.account.accountId,
        'submit_story_choice',
        input.storylineId,
        'rejected_forged_payload',
        'Client gửi kèm clientCustomConsequences không hợp lệ.'
      );
      return {
        status: 400,
        ok: false,
        error: 'Từ chối dữ liệu: client không được tự gửi hậu quả cốt truyện.',
      };
    }

    if (!input.characterId) {
      return { status: 400, ok: false, error: 'Thiếu characterId hợp lệ.' };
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
      this.logAudit(
        ctx.account.accountId,
        'submit_story_choice',
        input.characterId,
        'forbidden_cross_player',
        `Tài khoản ${ctx.account.username} cố thao tác cốt truyện của nhân vật ${input.characterId}`
      );
      return {
        status: 403,
        ok: false,
        error: 'Từ chối: không được sửa tiến trình cốt truyện của người chơi khác.',
      };
    }

    const metaRow = this.db.db
      .prepare('SELECT payload_json FROM canon_storylines_meta WHERE storyline_id = ?')
      .get(input.storylineId) as { payload_json: string } | undefined;

    const def: StorylineDefinition | undefined = metaRow
      ? (JSON.parse(metaRow.payload_json) as StorylineDefinition)
      : CANON_STORYLINE_CATALOG.find((s) => s.storylineId === input.storylineId);

    if (!def) {
      return { status: 404, ok: false, error: 'Tuyến truyện không tồn tại.' };
    }

    const scene = def.chapters
      .flatMap((c) => c.scenes)
      .find((sc) => sc.sceneId === input.sceneId);
    if (!scene) {
      return { status: 404, ok: false, error: 'Cảnh truyện không tồn tại trong tuyến truyện này.' };
    }

    const choice: StoryChoiceDefinition | undefined = scene.choices.find(
      (c) => c.choiceId === input.choiceId
    );
    if (!choice) {
      this.logAudit(
        ctx.account.accountId,
        'submit_story_choice',
        input.sceneId,
        'rejected_invalid_choice',
        `ChoiceId không hợp lệ: ${input.choiceId}`
      );
      return { status: 400, ok: false, error: 'Lựa chọn không hợp lệ cho cảnh hiện tại.' };
    }

    if (choice.confirmationRequired && !input.confirmedByPlayer) {
      return {
        status: 400,
        ok: false,
        requiresConfirmation: true,
        error:
          choice.confirmationWarning ||
          'Lựa chọn trọng yếu yêu cầu xác nhận từ người chơi (confirmedByPlayer: true).',
      };
    }

    // Kiểm tra yêu cầu kỹ năng / vật phẩm phía server nếu được khai báo
    if (choice.requirements?.requiredSkills && choice.requirements.requiredSkills.length > 0) {
      for (const reqSk of choice.requirements.requiredSkills) {
        const lvl = input.characterOwnedSkillLevels?.[reqSk.skillId] ?? 0;
        if (lvl < reqSk.minLevel) {
          return {
            status: 400,
            ok: false,
            error:
              choice.requirements.blockedReasonHint ||
              `Chưa đạt yêu cầu kỹ năng ${reqSk.skillId} cấp ${reqSk.minLevel}.`,
          };
        }
      }
    }
    if (choice.requirements?.requiredItems && choice.requirements.requiredItems.length > 0) {
      const inv = input.characterInventoryItems ?? [];
      for (const reqIt of choice.requirements.requiredItems) {
        if (!inv.includes(reqIt)) {
          return {
            status: 400,
            ok: false,
            error: choice.requirements.blockedReasonHint || `Thiếu vật phẩm ${reqIt}.`,
          };
        }
      }
    }

    const idemKey =
      input.idempotencyKey ||
      `mp_story_${ctx.account.accountId}_${input.characterId}_${input.storylineId}_${input.sceneId}_${input.choiceId}`;

    const dupChoice = this.db.db
      .prepare('SELECT payload_json FROM story_choice_records WHERE idempotency_key = ?')
      .get(idemKey) as { payload_json: string } | undefined;
    if (dupChoice) {
      return {
        status: 409,
        ok: false,
        error: 'Lựa chọn đã được ghi nhận trước đó (chống trùng idempotency).',
      };
    }

    const isWorldOrShared = def.scope === 'WORLD_STORY' || def.scope === 'SHARED_STORY';
    const progressKey = isWorldOrShared
      ? `${def.scope}:${def.storylineId}`
      : `PERSONAL_STORY:${ctx.account.accountId}:${input.characterId}:${def.storylineId}`;

    const existingProgRow = this.db.db
      .prepare('SELECT payload_json, version, status FROM story_progress WHERE progress_key = ?')
      .get(progressKey) as { payload_json: string; version: number; status: string } | undefined;

    if (
      isWorldOrShared &&
      typeof input.expectedVersion === 'number' &&
      existingProgRow &&
      Number(existingProgRow.version) !== input.expectedVersion
    ) {
      return {
        status: 409,
        ok: false,
        error: `Xung đột phiên bản Thế Giới Chung (expected v${input.expectedVersion}, hiện tại v${existingProgRow.version}).`,
      };
    }

    const now = new Date().toISOString();
    const diverged = choice.consequences.some(
      (c) =>
        (c.destinySeed && c.destinySeed.divergenceWeight > 0) ||
        c.setFlags?.some((f) => f.scope === 'TIMELINE_SCOPE' || f.scope === 'WORLD_SCOPE')
    );

    const immediateSummaries = choice.consequences.map((c) => c.publicDescription);
    const recordId = `mprec_${crypto.randomUUID().slice(0, 10)}`;
    const choiceRecord: StoryChoiceRecord = {
      recordId,
      idempotencyKey: idemKey,
      playerId: ctx.account.accountId,
      characterId: input.characterId,
      storylineId: def.storylineId,
      chapterId: scene.chapterId,
      sceneId: scene.sceneId,
      choiceId: choice.choiceId,
      choiceLabel: choice.label,
      choiceType: choice.choiceType,
      confirmedByPlayer: Boolean(input.confirmedByPlayer),
      gameMinutes: 0,
      timestampIso: now,
      consequenceIds: choice.consequences.map((c) => c.consequenceId),
      worldStateDivergedFromCanon: diverged,
    };

    let updatedWorldState: ServerWorldStoryStateRow | null = null;
    let personalVersion = 1;
    let broadcastInfo: {
      scope: 'WORLD_STORY' | 'SHARED_STORY';
      storylineId: string;
      actorName: string;
      summary: string;
      version: number;
    } | null = null;

    this.db.runInTransaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO story_choice_records (
             record_id, idempotency_key, account_id, character_id, storyline_id,
             scene_id, choice_id, choice_label, confirmed, diverged, payload_json, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          recordId,
          idemKey,
          ctx.account.accountId,
          input.characterId,
          def.storylineId,
          scene.sceneId,
          choice.choiceId,
          choice.label,
          input.confirmedByPlayer ? 1 : 0,
          diverged ? 1 : 0,
          JSON.stringify(choiceRecord),
          now
        );

      const insertCons = this.db.db.prepare(`
        INSERT INTO consequence_executions (
          execution_id, idempotency_key, account_id, character_id, storyline_id,
          consequence_id, category, display_state, is_permanent, reversible, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const upsertFlag = this.db.db.prepare(`
        INSERT INTO story_flags (
          flag_key, scope, owner_account_id, character_id, storyline_id, value_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(flag_key) DO UPDATE SET
          value_json = excluded.value_json,
          storyline_id = excluded.storyline_id,
          updated_at = excluded.updated_at
      `);

      for (const cons of choice.consequences) {
        const execId = `mpcex_${crypto.randomUUID().slice(0, 10)}`;
        const execRec: ConsequenceExecutionRecord = {
          executionId: execId,
          idempotencyKey: `${idemKey}::${cons.consequenceId}`,
          consequenceId: cons.consequenceId,
          storylineId: def.storylineId,
          choiceId: choice.choiceId,
          category: cons.category,
          displayState: cons.delayGameMinutes ? 'PENDING' : 'RESOLVED',
          isPermanent: cons.isPermanent,
          reversible: cons.reversible,
          conflictGroupKey: cons.conflictGroupKey,
          priority: cons.priority,
          triggerAtGameMinutes: 0,
          expiresAtGameMinutes: null,
          manifestedAtGameMinutes: cons.delayGameMinutes ? null : 0,
          rolledBackAtGameMinutes: null,
          hiddenUntilManifested: Boolean(cons.hiddenUntilManifested),
          publicDescription: cons.publicDescription,
          verifiableCause: cons.verifiableCause,
          definitionSnapshot: cons,
        };
        insertCons.run(
          execId,
          execRec.idempotencyKey,
          ctx.account.accountId,
          input.characterId,
          def.storylineId,
          cons.consequenceId,
          cons.category,
          execRec.displayState,
          cons.isPermanent ? 1 : 0,
          cons.reversible ? 1 : 0,
          JSON.stringify(execRec),
          now
        );

        if (cons.setFlags) {
          for (const sf of cons.setFlags) {
            // Bảo vệ phạm vi: PERSONAL_STORY không được ghi đè WORLD_SCOPE trên server trừ khi storyline có canonStatus WORLD_FORKABLE
            const effectiveScope =
              sf.scope === 'WORLD_SCOPE' &&
              !isWorldOrShared &&
              def.canonReference.canonStatus !== 'WORLD_FORKABLE'
                ? 'CHARACTER_SCOPE'
                : sf.scope;
            const compositeKey =
              effectiveScope === 'WORLD_SCOPE' || effectiveScope === 'TIMELINE_SCOPE'
                ? `${effectiveScope}::${sf.key}`
                : `${effectiveScope}:${ctx.account.accountId}:${input.characterId}::${sf.key}`;
            upsertFlag.run(
              compositeKey,
              effectiveScope,
              effectiveScope === 'WORLD_SCOPE' ? null : ctx.account.accountId,
              effectiveScope === 'WORLD_SCOPE' ? null : input.characterId,
              def.storylineId,
              JSON.stringify(sf.value),
              now
            );
          }
        }
      }

      if (isWorldOrShared) {
        const prev = existingProgRow
          ? (JSON.parse(existingProgRow.payload_json) as Partial<ServerWorldStoryStateRow>)
          : {};
        const nextVersion = existingProgRow ? Number(existingProgRow.version) + 1 : 1;
        const nextStatus = choice.completesStoryline ? (diverged ? 'BRANCHED' : 'COMPLETED') : 'IN_PROGRESS';
        updatedWorldState = {
          storylineId: def.storylineId,
          status: nextStatus,
          activeOutcomeSummary: immediateSummaries[0] || choice.endingTitle || choice.label,
          divergedFromCanon: diverged || Boolean(prev.divergedFromCanon),
          lastChoiceSummary: `${charRow.full_name}: ${choice.label}`,
          contributorCount: (prev.contributorCount ?? 0) + 1,
          version: nextVersion,
          updatedAt: now,
        };
        broadcastInfo = {
          scope: def.scope === 'WORLD_STORY' ? 'WORLD_STORY' : 'SHARED_STORY',
          storylineId: def.storylineId,
          actorName: charRow.full_name,
          summary: updatedWorldState.lastChoiceSummary || choice.label,
          version: updatedWorldState.version,
        };
        this.db.db
          .prepare(
            `INSERT INTO story_progress (
               progress_key, storyline_id, scope, owner_account_id, character_id,
               status, current_chapter_id, current_scene_id, ending_title, diverged_from_canon,
               payload_json, version, updated_at
             ) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(progress_key) DO UPDATE SET
               status = excluded.status,
               current_scene_id = excluded.current_scene_id,
               ending_title = excluded.ending_title,
               diverged_from_canon = excluded.diverged_from_canon,
               payload_json = excluded.payload_json,
               version = excluded.version,
               updated_at = excluded.updated_at`
          )
          .run(
            progressKey,
            def.storylineId,
            def.scope,
            nextStatus,
            scene.chapterId,
            choice.nextSceneId,
            choice.endingTitle ?? null,
            updatedWorldState.divergedFromCanon ? 1 : 0,
            JSON.stringify(updatedWorldState),
            nextVersion,
            now
          );
      } else {
        const nextVersion = existingProgRow ? Number(existingProgRow.version) + 1 : 1;
        personalVersion = nextVersion;
        const nextStatus = choice.completesStoryline ? (diverged ? 'BRANCHED' : 'COMPLETED') : 'IN_PROGRESS';
        this.db.db
          .prepare(
            `INSERT INTO story_progress (
               progress_key, storyline_id, scope, owner_account_id, character_id,
               status, current_chapter_id, current_scene_id, ending_title, diverged_from_canon,
               payload_json, version, updated_at
             ) VALUES (?, ?, 'PERSONAL_STORY', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(progress_key) DO UPDATE SET
               status = excluded.status,
               current_scene_id = excluded.current_scene_id,
               ending_title = excluded.ending_title,
               diverged_from_canon = excluded.diverged_from_canon,
               payload_json = excluded.payload_json,
               version = excluded.version,
               updated_at = excluded.updated_at`
          )
          .run(
            progressKey,
            def.storylineId,
            ctx.account.accountId,
            input.characterId,
            nextStatus,
            scene.chapterId,
            choice.nextSceneId,
            choice.endingTitle ?? null,
            diverged ? 1 : 0,
            JSON.stringify({
              lastChoiceId: choice.choiceId,
              endingTitle: choice.endingTitle ?? null,
              immediateSummaries,
            }),
            nextVersion,
            now
          );
      }

      this.logAudit(
        ctx.account.accountId,
        'submit_story_choice',
        `${def.storylineId}:${choice.choiceId}`,
        'success',
        `${charRow.full_name} chọn "${choice.label}"`
      );
    });

    if (broadcastInfo && this.hooks.onStoryUpdated) {
      this.hooks.onStoryUpdated(broadcastInfo);
    }

    return {
      status: 200,
      ok: true,
      data: {
        choiceRecord,
        worldState: updatedWorldState,
        personalVersion,
        immediateSummaries,
      },
    };
  }

  listCharacterChoiceJournal(
    ctx: VerifiedSessionContext,
    characterId: string,
    page: number = 1,
    pageSize: number = 10
  ): {
    status: number;
    ok: boolean;
    error?: string;
    data?: {
      items: StoryChoiceRecord[];
      page: number;
      totalPages: number;
      total: number;
    };
  } {
    const charRow = this.db.db
      .prepare('SELECT account_id FROM mp_characters WHERE character_id = ?')
      .get(characterId) as { account_id: string } | undefined;
    if (!charRow) {
      return { status: 404, ok: false, error: 'Nhân vật không tồn tại.' };
    }
    if (charRow.account_id !== ctx.account.accountId) {
      return { status: 403, ok: false, error: 'Không được phép đọc nhật ký riêng tư của người chơi khác.' };
    }

    const safeSize = Math.max(1, Math.min(20, pageSize));
    const safePage = Math.max(1, page);
    const totalRow = this.db.db
      .prepare('SELECT COUNT(*) AS cnt FROM story_choice_records WHERE account_id = ? AND character_id = ?')
      .get(ctx.account.accountId, characterId) as { cnt: number };
    const total = Number(totalRow?.cnt ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / safeSize));
    const offset = (safePage - 1) * safeSize;

    const rows = this.db.db
      .prepare(
        `SELECT payload_json FROM story_choice_records
         WHERE account_id = ? AND character_id = ?
         ORDER BY created_at DESC LIMIT ? OFFSET ?`
      )
      .all(ctx.account.accountId, characterId, safeSize, offset) as Array<{ payload_json: string }>;

    return {
      status: 200,
      ok: true,
      data: {
        items: rows.map((r) => JSON.parse(r.payload_json) as StoryChoiceRecord),
        page: safePage,
        totalPages,
        total,
      },
    };
  }
}
