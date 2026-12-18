import { GAME_CONFIG } from '../config/systemConfig';
import type {
  QueueItemStatus,
  QueueStatusSnapshot,
  RequestPriority,
} from '../types/worldEngine';

export interface EnqueueOptions<T> {
  requestId: string;
  taskLabel: string;
  dedupeKey: string | null;
  priority: RequestPriority;
  independent?: boolean;
  executor: (signal: AbortSignal) => Promise<T>;
}

interface InternalQueueTask<T = unknown> {
  requestId: string;
  taskLabel: string;
  dedupeKey: string | null;
  priority: RequestPriority;
  status: QueueItemStatus;
  createdAt: number;
  controller: AbortController;
  executor: (signal: AbortSignal) => Promise<T>;
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

const PRIORITY_WEIGHT: Record<RequestPriority, number> = {
  high: 3,
  normal: 2,
  background: 1,
};

/**
 * RequestQueue chống quá tải và chống gửi yêu cầu trùng lặp:
 * - Giới hạn số request đồng thời (mặc định 1 yêu cầu AI quan trọng/phiên).
 * - Gộp (deduplicate) các yêu cầu trùng nội dung và ngữ cảnh đang chờ/đang chạy.
 * - Giới hạn kích thước hàng đợi tối đa, tránh phình vô hạn.
 * - Ưu tiên tác vụ tương tác cao, kèm chống bỏ đói tác vụ nền theo thời gian chờ.
 */
export class RequestQueue {
  private readonly maxConcurrent: number;
  private readonly maxQueueSize: number;
  private pending: InternalQueueTask[] = [];
  private running: InternalQueueTask[] = [];
  private deduplicatedCount = 0;
  private listeners = new Set<(snapshot: QueueStatusSnapshot) => void>();
  private activeAttempt = 0;
  private maxAttempts = 1;

  constructor(
    maxConcurrent: number = GAME_CONFIG.QUEUE.MAX_CONCURRENT_CRITICAL,
    maxQueueSize: number = GAME_CONFIG.QUEUE.MAX_QUEUE_SIZE
  ) {
    this.maxConcurrent = maxConcurrent;
    this.maxQueueSize = maxQueueSize;
  }

  subscribe(listener: (snapshot: QueueStatusSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setAttemptProgress(attempt: number, maxAttempts: number): void {
    this.activeAttempt = attempt;
    this.maxAttempts = maxAttempts;
    this.emit();
  }

  getSnapshot(): QueueStatusSnapshot {
    const active = this.running[0] ?? null;
    return {
      queuedCount: this.pending.length,
      runningCount: this.running.length,
      activeRequestId: active ? active.requestId : null,
      activeTaskLabel: active ? active.taskLabel : null,
      activeAttempt: this.activeAttempt,
      maxAttempts: this.maxAttempts,
      deduplicatedCount: this.deduplicatedCount,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {
        // Cô lập lỗi listener để không ảnh hưởng hàng đợi
      }
    });
  }

  enqueue<T>(options: EnqueueOptions<T>): {
    promise: Promise<T>;
    deduplicated: boolean;
    rejectedQueueFull: boolean;
  } {
    if (!options.independent && options.dedupeKey) {
      const existing =
        this.running.find((t) => t.dedupeKey === options.dedupeKey) ||
        this.pending.find((t) => t.dedupeKey === options.dedupeKey);

      if (existing) {
        this.deduplicatedCount += 1;
        this.emit();
        return {
          promise: existing.promise as Promise<T>,
          deduplicated: true,
          rejectedQueueFull: false,
        };
      }
    }

    if (this.pending.length >= this.maxQueueSize) {
      return {
        promise: Promise.reject(new Error('QUEUE_FULL')),
        deduplicated: false,
        rejectedQueueFull: true,
      };
    }

    let resolveFn!: (value: T) => void;
    let rejectFn!: (reason?: unknown) => void;
    const promise = new Promise<T>((resolve, reject) => {
      resolveFn = resolve;
      rejectFn = reject;
    });

    const task: InternalQueueTask<T> = {
      requestId: options.requestId,
      taskLabel: options.taskLabel,
      dedupeKey: options.dedupeKey,
      priority: options.priority,
      status: 'queued',
      createdAt: Date.now(),
      controller: new AbortController(),
      executor: options.executor,
      promise,
      resolve: resolveFn,
      reject: rejectFn,
    };

    this.pending.push(task as InternalQueueTask);
    this.sortPending();
    this.emit();
    this.pump();

    return {
      promise,
      deduplicated: false,
      rejectedQueueFull: false,
    };
  }

  private sortPending(): void {
    const now = Date.now();
    this.pending.sort((a, b) => {
      // Tăng điểm ưu tiên nhẹ nếu tác vụ chờ quá 15 giây để tránh bị bỏ đói
      const ageBonusA = now - a.createdAt > 15000 ? 1.5 : 0;
      const ageBonusB = now - b.createdAt > 15000 ? 1.5 : 0;
      const scoreA = PRIORITY_WEIGHT[a.priority] + ageBonusA;
      const scoreB = PRIORITY_WEIGHT[b.priority] + ageBonusB;
      if (scoreB !== scoreA) {
        return scoreB - scoreA;
      }
      return a.createdAt - b.createdAt;
    });
  }

  private pump(): void {
    while (this.running.length < this.maxConcurrent && this.pending.length > 0) {
      const next = this.pending.shift();
      if (!next) {
        break;
      }
      if (next.status === 'cancelled') {
        continue;
      }
      this.runTask(next);
    }
  }

  private runTask(task: InternalQueueTask): void {
    task.status = 'running';
    this.running.push(task);
    this.activeAttempt = 1;
    this.emit();

    task
      .executor(task.controller.signal)
      .then((result) => {
        task.status = 'completed';
        task.resolve(result);
      })
      .catch((err) => {
        if (task.controller.signal.aborted) {
          task.status = 'cancelled';
        } else {
          task.status = 'failed';
        }
        task.reject(err);
      })
      .finally(() => {
        this.running = this.running.filter((t) => t.requestId !== task.requestId);
        if (this.running.length === 0) {
          this.activeAttempt = 0;
          this.maxAttempts = 1;
        }
        this.emit();
        this.pump();
      });
  }

  cancelRequest(requestId: string): boolean {
    const runningTask = this.running.find((t) => t.requestId === requestId);
    if (runningTask) {
      runningTask.status = 'cancelled';
      runningTask.controller.abort();
      this.emit();
      return true;
    }

    const pendingIdx = this.pending.findIndex((t) => t.requestId === requestId);
    if (pendingIdx !== -1) {
      const [removed] = this.pending.splice(pendingIdx, 1);
      removed.status = 'cancelled';
      removed.controller.abort();
      removed.reject(new Error('USER_ABORT'));
      this.emit();
      return true;
    }

    return false;
  }

  cancelAll(): void {
    const pendingCopy = [...this.pending];
    this.pending = [];
    for (const task of pendingCopy) {
      task.status = 'cancelled';
      task.controller.abort();
      task.reject(new Error('USER_ABORT'));
    }

    for (const runningTask of this.running) {
      runningTask.status = 'cancelled';
      runningTask.controller.abort();
    }
    this.emit();
  }
}
