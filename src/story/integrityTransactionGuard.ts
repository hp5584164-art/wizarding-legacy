import type { StorageAdapter } from '../storage/storageAdapter';
import type {
  PersonalStoryStore,
  RuntimeStoryEvent,
  SharedWorldStoryStore,
  StateAuditLogEntry,
  StoryChoiceDef,
  StoryEventTemplate,
} from '../types/storyEvent';
import type { StorageOperationResult } from '../types/worldEngine';

export interface AtomicWriteEntry {
  key: string;
  value: string;
}

/**
 * IntegrityTransactionGuard — Lớp kiểm tra toàn vẹn dữ liệu, giao dịch nguyên tử (rollback nếu lỗi),
 * chống gửi lặp bằng idempotency key và xác thực quyền/điều kiện ngay trong client-side Storage & World Engine (§18).
 * Sẵn sàng chuẩn hóa đồng bộ với backend trong Prompt 10.
 */
export class IntegrityTransactionGuard {
  private readonly adapter: StorageAdapter;

  constructor(adapter: StorageAdapter) {
    this.adapter = adapter;
  }

  /**
   * Thực thi nhiều thao tác ghi như một transaction nguyên tử:
   * - Lưu ảnh chụp trước khi ghi.
   * - Nếu bất kỳ khóa nào ghi thất bại, tự động rollback các khóa đã ghi trước đó.
   */
  async executeAtomicWrites(
    writes: AtomicWriteEntry[]
  ): Promise<StorageOperationResult<void>> {
    if (writes.length === 0) {
      return { ok: true };
    }

    const backups: Array<{ key: string; prevValue: string | null }> = [];
    for (const w of writes) {
      const existing = await this.adapter.getItem(w.key);
      if (!existing.ok) {
        return {
          ok: false,
          error: existing.error || `Không thể đọc bản sao lưu giao dịch cho khóa ${w.key}.`,
        };
      }
      backups.push({ key: w.key, prevValue: existing.data ?? null });
    }

    const writtenKeys: string[] = [];
    try {
      for (const w of writes) {
        const res = await this.adapter.setItem(w.key, w.value);
        if (!res.ok) {
          throw new Error(res.error || `Lỗi ghi dữ liệu cho khóa ${w.key}.`);
        }
        writtenKeys.push(w.key);
      }
      return { ok: true };
    } catch (err) {
      // Rollback ngược thứ tự
      for (let i = writtenKeys.length - 1; i >= 0; i -= 1) {
        const key = writtenKeys[i];
        const snap = backups.find((b) => b.key === key);
        if (snap) {
          if (snap.prevValue === null) {
            await this.adapter.removeItem(key);
          } else {
            await this.adapter.setItem(key, snap.prevValue);
          }
        }
      }
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Giao dịch bị hủy và khôi phục trạng thái cũ: ${err.message}`
            : 'Giao dịch thất bại; đã khôi phục trạng thái cũ.',
      };
    }
  }

  /**
   * Xác thực yêu cầu lựa chọn sự kiện theo mô hình Server-Authoritative (§18):
   * - Không tin dữ liệu hậu quả gửi từ client; chỉ tra cứu từ catalog chính thức.
   * - Kiểm tra quyền sở hữu, scope (personal vs shared_world), trạng thái sự kiện và chống idempotency trùng.
   */
  validateChoiceSubmission(input: {
    actorPlayerId: string;
    characterOwnerId: string;
    template: StoryEventTemplate | undefined;
    runtimeEvent: RuntimeStoryEvent | undefined;
    requestedChoiceId: string;
    idempotencyKey?: string;
    personalStore: PersonalStoryStore;
    sharedStore: SharedWorldStoryStore;
    forbidClientCustomConsequences?: unknown;
  }): { ok: true; choice: StoryChoiceDef } | { ok: false; error: string; duplicateIdempotent?: boolean } {
    if (!input.actorPlayerId || input.actorPlayerId !== input.characterOwnerId) {
      return {
        ok: false,
        error: 'Từ chối thực hiện lựa chọn: không đúng chủ sở hữu nhân vật.',
      };
    }

    if (input.forbidClientCustomConsequences !== undefined) {
      return {
        ok: false,
        error: 'Từ chối gói tin không hợp lệ: client không được phép tự gửi hậu quả tùy ý.',
      };
    }

    if (input.idempotencyKey) {
      const seenPersonal = input.personalStore.processedIdempotencyKeys.includes(
        input.idempotencyKey
      );
      const seenShared = input.sharedStore.processedIdempotencyKeys.includes(
        input.idempotencyKey
      );
      if (seenPersonal || seenShared) {
        return {
          ok: false,
          duplicateIdempotent: true,
          error: 'Thao tác này đã được xử lý trước đó (chống gửi lặp idempotency).',
        };
      }
    }

    if (!input.template || !input.runtimeEvent) {
      return {
        ok: false,
        error: 'Sự kiện không tồn tại hoặc chưa được mở khóa hợp lệ.',
      };
    }

    if (
      input.runtimeEvent.currentState !== 'AVAILABLE' &&
      input.runtimeEvent.currentState !== 'ACTIVE'
    ) {
      return {
        ok: false,
        error: `Sự kiện "${input.template.title}" hiện ở trạng thái "${input.runtimeEvent.currentState}", không thể tiếp nhận lựa chọn.`,
      };
    }

    const officialChoice = input.template.choices.find(
      (c) => c.choiceId === input.requestedChoiceId
    );
    if (!officialChoice) {
      return {
        ok: false,
        error: 'Lựa chọn không tồn tại trong định nghĩa chính thức của sự kiện.',
      };
    }

    // Chặn tuyệt đối sự kiện cá nhân cố gắng ghi đè Shared World State
    if (input.template.scope === 'personal') {
      const triesMutateShared = officialChoice.consequences.some(
        (c) =>
          Boolean(c.setSharedWorldFlags && Object.keys(c.setSharedWorldFlags).length > 0) ||
          Boolean(c.sharedContributionPoints && c.sharedContributionPoints > 0)
      );
      if (triesMutateShared) {
        return {
          ok: false,
          error: 'Vi phạm phân tách phạm vi: sự kiện cá nhân không được phép sửa đổi Thế giới Chung.',
        };
      }
    }

    return { ok: true, choice: officialChoice };
  }

  appendAuditEntry(
    log: StateAuditLogEntry[],
    entry: Omit<StateAuditLogEntry, 'auditId' | 'timestamp'>
  ): StateAuditLogEntry[] {
    const next: StateAuditLogEntry = {
      ...entry,
      auditId: `aud_${entry.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    };
    return [...log, next].slice(-80);
  }
}
