import type { VerifiedSessionContext } from './mpAuth';
import type { MpDatabase } from './mpDatabase';
import { assertNoApiKeyLeakInPayload } from './mpDatabase';
import type { ChroniclesSaveState, HogwartsHouseId } from '../src/types/chronicles1991';
import { computeSaveChecksum } from '../src/chronicles1991/chronicles1991Engine';

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

const VALID_HOUSES = new Set<HogwartsHouseId>([
  'gryffindor',
  'slytherin',
  'ravenclaw',
  'hufflepuff',
]);

export interface ChroniclesBroadcastHooks {
  onChroniclesUpdated?: (payload: {
    scope: 'house_points' | 'canon_divergence' | 'save_sync';
    actorName: string;
    summary: string;
    version: number;
  }) => void;
}

export class MpChroniclesEngine {
  private readonly database: MpDatabase;
  private hooks: ChroniclesBroadcastHooks = {};

  constructor(database: MpDatabase) {
    this.database = database;
  }

  setBroadcastHooks(hooks: ChroniclesBroadcastHooks): void {
    this.hooks = hooks;
  }

  private logAudit(
    accountId: string | null,
    action: string,
    targetId: string,
    status: string,
    detail: string
  ): void {
    this.database.db
      .prepare(`
        INSERT INTO chronicles_audit_logs (audit_id, account_id, action, target_id, status, detail, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(uid('caud'), accountId, action, targetId, status, detail, new Date().toISOString());
  }

  getOverview(ctx: VerifiedSessionContext | null) {
    const canonRows = this.database.db
      .prepare(`
        SELECT canon_event_id, title, original_canon_outcome, current_status, modified_summary,
               timeline_id, divergence_level, version, updated_at
        FROM chronicles_canon_events
        ORDER BY rowid ASC
      `)
      .all() as Array<{
      canon_event_id: string;
      title: string;
      original_canon_outcome: string;
      current_status: string;
      modified_summary: string | null;
      timeline_id: string;
      divergence_level: number;
      version: number;
      updated_at: string;
    }>;

    const houseTotals: Record<HogwartsHouseId, number> = {
      gryffindor: 0,
      slytherin: 0,
      ravenclaw: 0,
      hufflepuff: 0,
    };
    const sumRows = this.database.db
      .prepare(`SELECT house_id, COALESCE(SUM(delta), 0) AS total FROM chronicles_house_points GROUP BY house_id`)
      .all() as Array<{ house_id: string; total: number }>;
    for (const r of sumRows) {
      if (VALID_HOUSES.has(r.house_id as HogwartsHouseId)) {
        houseTotals[r.house_id as HogwartsHouseId] = Math.max(0, Number(r.total));
      }
    }

    const recentLedger = this.database.db
      .prepare(`
        SELECT entry_id, house_id, delta, reason, awarded_by, valid_event_id, world_timestamp, created_at
        FROM chronicles_house_points
        ORDER BY created_at DESC
        LIMIT 15
      `)
      .all();

    const recentDivergences = this.database.db
      .prepare(`
        SELECT divergence_id, canon_event_id, actor_name, intervention_type, cause, consequence,
               divergence_level, timeline_id, created_at
        FROM chronicles_world_divergence
        ORDER BY created_at DESC
        LIMIT 15
      `)
      .all();

    let mySaves: Array<{
      saveId: string;
      slotName: string;
      characterId: string;
      phase: string;
      houseId: string | null;
      divergenceLevel: number;
      checksum: string;
      version: number;
      updatedAt: string;
    }> = [];

    if (ctx) {
      const saveRows = this.database.db
        .prepare(`
          SELECT save_id, slot_name, character_id, phase, house_id, divergence_level, checksum, version, updated_at
          FROM chronicles_saves
          WHERE account_id = ?
          ORDER BY updated_at DESC
        `)
        .all(ctx.account.accountId) as Array<{
        save_id: string;
        slot_name: string;
        character_id: string;
        phase: string;
        house_id: string | null;
        divergence_level: number;
        checksum: string;
        version: number;
        updated_at: string;
      }>;
      mySaves = saveRows.map((s) => ({
        saveId: s.save_id,
        slotName: s.slot_name,
        characterId: s.character_id,
        phase: s.phase,
        houseId: s.house_id,
        divergenceLevel: Number(s.divergence_level),
        checksum: s.checksum,
        version: Number(s.version),
        updatedAt: s.updated_at,
      }));
    }

    return {
      canonEvents: canonRows.map((c) => ({
        canonEventId: c.canon_event_id,
        title: c.title,
        originalCanonOutcome: c.original_canon_outcome,
        currentStatus: c.current_status,
        modifiedSummary: c.modified_summary,
        timelineId: c.timeline_id,
        divergenceLevel: Number(c.divergence_level),
        version: Number(c.version),
        updatedAt: c.updated_at,
      })),
      houseTotals,
      recentLedger,
      recentDivergences,
      mySaves,
    };
  }

  syncSaveSlot(
    ctx: VerifiedSessionContext,
    input: { save: ChroniclesSaveState; expectedVersion?: number }
  ): { status: number; ok: boolean; error?: string; data?: { saveId: string; version: number; checksum: string } } {
    try {
      assertNoApiKeyLeakInPayload(input);
    } catch (err) {
      return { status: 400, ok: false, error: err instanceof Error ? err.message : 'Payload từ chối.' };
    }

    const save = input?.save;
    if (!save || !save.saveId || !save.student?.characterId || !save.checksum) {
      return { status: 400, ok: false, error: 'Dữ liệu Save Chronicles 1991 không hợp lệ.' };
    }

    const { checksum, ...rest } = save;
    const expectedSum = computeSaveChecksum(rest);
    if (expectedSum !== checksum) {
      this.logAudit(ctx.account.accountId, 'SYNC_SAVE', save.saveId, 'REJECTED', 'Sai checksum');
      return { status: 400, ok: false, error: 'Checksum bản lưu không hợp lệ — máy chủ từ chối ghi đè.' };
    }

    try {
      const result = this.database.runInTransaction(() => {
        const existing = this.database.db
          .prepare(`SELECT account_id, version FROM chronicles_saves WHERE save_id = ?`)
          .get(save.saveId) as { account_id: string; version: number } | undefined;

        if (existing && existing.account_id !== ctx.account.accountId) {
          this.logAudit(ctx.account.accountId, 'SYNC_SAVE', save.saveId, 'DENIED', 'Cross-account write attempt');
          return { status: 403, ok: false as const, error: 'Không có quyền ghi đè bản lưu của người chơi khác.' };
        }

        if (existing && typeof input.expectedVersion === 'number' && existing.version !== input.expectedVersion) {
          return {
            status: 409,
            ok: false as const,
            error: `Xung đột phiên bản lưu (hiện tại v${existing.version}, yêu cầu v${input.expectedVersion}).`,
          };
        }

        const now = new Date().toISOString();
        const nextVersion = existing ? existing.version + 1 : 1;
        if (existing) {
          this.database.db
            .prepare(`
              UPDATE chronicles_saves
              SET slot_name = ?, phase = ?, house_id = ?, divergence_level = ?,
                  checksum = ?, payload_json = ?, version = ?, updated_at = ?
              WHERE save_id = ? AND account_id = ?
            `)
            .run(
              save.slotName,
              save.phase,
              save.student.houseId,
              save.highestDivergenceLevel,
              save.checksum,
              JSON.stringify(save),
              nextVersion,
              now,
              save.saveId,
              ctx.account.accountId
            );
        } else {
          this.database.db
            .prepare(`
              INSERT INTO chronicles_saves (
                save_id, account_id, character_id, slot_name, phase, house_id,
                divergence_level, checksum, payload_json, version, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            `)
            .run(
              save.saveId,
              ctx.account.accountId,
              save.student.characterId,
              save.slotName,
              save.phase,
              save.student.houseId,
              save.highestDivergenceLevel,
              save.checksum,
              JSON.stringify(save),
              now
            );
        }

        this.logAudit(ctx.account.accountId, 'SYNC_SAVE', save.saveId, 'OK', `Synced v${nextVersion}`);
        return {
          status: 200,
          ok: true as const,
          data: { saveId: save.saveId, version: nextVersion, checksum: save.checksum },
        };
      });
      return result;
    } catch (err) {
      return { status: 500, ok: false, error: err instanceof Error ? err.message : 'Lỗi máy chủ lưu trữ.' };
    }
  }

  loadSaveSlot(
    ctx: VerifiedSessionContext,
    saveId: string
  ): { status: number; ok: boolean; error?: string; data?: { save: ChroniclesSaveState; version: number } } {
    const row = this.database.db
      .prepare(`SELECT account_id, payload_json, version FROM chronicles_saves WHERE save_id = ?`)
      .get(saveId) as { account_id: string; payload_json: string; version: number } | undefined;

    if (!row) {
      return { status: 404, ok: false, error: 'Không tìm thấy bản lưu trên máy chủ.' };
    }
    if (row.account_id !== ctx.account.accountId) {
      this.logAudit(ctx.account.accountId, 'LOAD_SAVE', saveId, 'DENIED', 'Cross-account read attempt');
      return { status: 403, ok: false, error: 'Bạn không có quyền truy cập bản lưu riêng tư của người chơi khác.' };
    }
    try {
      const save = JSON.parse(row.payload_json) as ChroniclesSaveState;
      const { checksum, ...rest } = save;
      if (computeSaveChecksum(rest) !== checksum) {
        return { status: 500, ok: false, error: 'Dữ liệu bản lưu trên máy chủ sai checksum.' };
      }
      return { status: 200, ok: true, data: { save, version: Number(row.version) } };
    } catch {
      return { status: 500, ok: false, error: 'Bản lưu JSON hỏng.' };
    }
  }

  divergeCanonEvent(
    ctx: VerifiedSessionContext,
    input: {
      canonEventId: string;
      interventionType: 'MODIFIED' | 'PREVENTED' | 'REPLACED';
      cause: string;
      consequence: string;
      divergenceLevel: number;
      timelineId?: string;
      expectedVersion?: number;
      idempotencyKey?: string;
    }
  ) {
    try {
      assertNoApiKeyLeakInPayload(input);
    } catch (err) {
      return { status: 400, ok: false, error: err instanceof Error ? err.message : 'Payload không hợp lệ.' };
    }

    const cleanCause = (input.cause || '').trim();
    const cleanCons = (input.consequence || '').trim();
    if (!input.canonEventId || !cleanCause || !cleanCons) {
      return { status: 400, ok: false, error: 'Thiếu thông tin sự kiện, nguyên nhân hoặc hậu quả biến đổi.' };
    }
    if (!['MODIFIED', 'PREVENTED', 'REPLACED'].includes(input.interventionType)) {
      return { status: 400, ok: false, error: 'Loại can thiệp lịch sử không hợp lệ.' };
    }
    const level = Math.max(1, Math.min(5, Math.round(Number(input.divergenceLevel) || 3)));
    const idem = (input.idempotencyKey || '').trim() || uid('idem_cdiv');

    try {
      const out = this.database.runInTransaction(() => {
        const dup = this.database.db
          .prepare(`SELECT divergence_id FROM chronicles_world_divergence WHERE idempotency_key = ?`)
          .get(idem) as { divergence_id: string } | undefined;
        if (dup) {
          return { status: 409, ok: false as const, error: 'Yêu cầu can thiệp Canon đã được xử lý (idempotency conflict).' };
        }

        const evt = this.database.db
          .prepare(`SELECT canon_event_id, title, version FROM chronicles_canon_events WHERE canon_event_id = ?`)
          .get(input.canonEventId) as { canon_event_id: string; title: string; version: number } | undefined;
        if (!evt) {
          return { status: 404, ok: false as const, error: 'Không tìm thấy sự kiện Canon 1991 mục tiêu.' };
        }

        if (typeof input.expectedVersion === 'number' && evt.version !== input.expectedVersion) {
          return {
            status: 409,
            ok: false as const,
            error: `Xung đột đồng bộ Canon (phiên bản hiện tại v${evt.version}, yêu cầu v${input.expectedVersion}).`,
          };
        }

        const now = new Date().toISOString();
        const nextVersion = evt.version + 1;
        const timelineId =
          (input.timelineId || '').trim() ||
          (level >= 3 ? `tl_shared_1991_${input.canonEventId}` : 'tl_root_canon_1991');

        // Lưu ý: Không bao giờ ghi đè cột original_canon_outcome!
        this.database.db
          .prepare(`
            UPDATE chronicles_canon_events
            SET current_status = ?, modified_summary = ?, timeline_id = ?,
                divergence_level = ?, version = ?, updated_at = ?
            WHERE canon_event_id = ?
          `)
          .run(input.interventionType, cleanCons, timelineId, level, nextVersion, now, input.canonEventId);

        const divergenceId = uid('cdiv');
        this.database.db
          .prepare(`
            INSERT INTO chronicles_world_divergence (
              divergence_id, idempotency_key, canon_event_id, account_id, actor_name,
              intervention_type, cause, consequence, divergence_level, timeline_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            divergenceId,
            idem,
            input.canonEventId,
            ctx.account.accountId,
            ctx.account.displayName,
            input.interventionType,
            cleanCause,
            cleanCons,
            level,
            timelineId,
            now
          );

        this.logAudit(
          ctx.account.accountId,
          'DIVERGE_CANON',
          input.canonEventId,
          'OK',
          `Level ${level} (${input.interventionType}): ${cleanCons}`
        );

        return {
          status: 200,
          ok: true as const,
          data: {
            divergenceId,
            canonEventId: input.canonEventId,
            title: evt.title,
            timelineId,
            divergenceLevel: level,
            version: nextVersion,
          },
        };
      });

      if (out.ok && out.data) {
        this.hooks.onChroniclesUpdated?.({
          scope: 'canon_divergence',
          actorName: ctx.account.displayName,
          summary: `${out.data.title} chuyển sang ${input.interventionType} (Cấp ${out.data.divergenceLevel})`,
          version: out.data.version,
        });
      }
      return out;
    } catch (err) {
      return { status: 500, ok: false, error: err instanceof Error ? err.message : 'Lỗi cập nhật Canon.' };
    }
  }

  awardHousePoints(
    ctx: VerifiedSessionContext,
    input: {
      houseId: HogwartsHouseId;
      delta: number;
      reason: string;
      awardedBy: string;
      validEventId: string;
      worldTimestamp?: string;
      idempotencyKey?: string;
    }
  ) {
    if (!VALID_HOUSES.has(input.houseId)) {
      return { status: 400, ok: false, error: 'Nhà Hogwarts không hợp lệ.' };
    }
    const delta = Math.round(Number(input.delta));
    if (!Number.isFinite(delta) || delta === 0 || delta < -50 || delta > 50) {
      return { status: 400, ok: false, error: 'Biến động điểm Nhà phải nằm trong khoảng [-50, 50] và khác 0.' };
    }
    const cleanReason = (input.reason || '').trim();
    const cleanAwarder = (input.awardedBy || '').trim();
    const cleanEventId = (input.validEventId || '').trim();
    if (!cleanReason || !cleanAwarder || !cleanEventId) {
      this.logAudit(ctx.account.accountId, 'AWARD_HOUSE_POINTS', input.houseId, 'REJECTED', 'Thiếu validEventId/awardedBy/reason');
      return {
        status: 400,
        ok: false,
        error: 'Từ chối điểm Nhà: bắt buộc có validEventId, lý do rõ ràng và người trao hợp lệ.',
      };
    }

    const idem = (input.idempotencyKey || '').trim() || uid('idem_hp');
    try {
      const out = this.database.runInTransaction(() => {
        const dup = this.database.db
          .prepare(`SELECT entry_id FROM chronicles_house_points WHERE idempotency_key = ?`)
          .get(idem) as { entry_id: string } | undefined;
        if (dup) {
          return { status: 409, ok: false as const, error: 'Giao dịch điểm Nhà bị trùng lặp (idempotency).' };
        }

        const now = new Date().toISOString();
        const entryId = uid('hpled');
        this.database.db
          .prepare(`
            INSERT INTO chronicles_house_points (
              entry_id, idempotency_key, house_id, delta, reason, awarded_by,
              valid_event_id, account_id, world_timestamp, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            entryId,
            idem,
            input.houseId,
            delta,
            cleanReason,
            cleanAwarder,
            cleanEventId,
            ctx.account.accountId,
            input.worldTimestamp || now,
            now
          );

        const sumRow = this.database.db
          .prepare(`SELECT COALESCE(SUM(delta), 0) AS total FROM chronicles_house_points WHERE house_id = ?`)
          .get(input.houseId) as { total: number };
        const total = Math.max(0, Number(sumRow.total));

        this.logAudit(
          ctx.account.accountId,
          'AWARD_HOUSE_POINTS',
          input.houseId,
          'OK',
          `${delta > 0 ? '+' : ''}${delta} điểm bởi ${cleanAwarder} (${cleanEventId})`
        );

        return {
          status: 200,
          ok: true as const,
          data: { entryId, houseId: input.houseId, delta, newTotal: total },
        };
      });

      if (out.ok && out.data) {
        this.hooks.onChroniclesUpdated?.({
          scope: 'house_points',
          actorName: cleanAwarder,
          summary: `${input.houseId.toUpperCase()} ${delta > 0 ? '+' : ''}${delta}: ${cleanReason}`,
          version: out.data.newTotal,
        });
      }
      return out;
    } catch (err) {
      return { status: 500, ok: false, error: err instanceof Error ? err.message : 'Lỗi ghi điểm Nhà.' };
    }
  }
}
