import { GAME_CONFIG } from '../config/systemConfig';
import type {
  MemoryBuildResult,
  MemoryEvent,
  MemoryFact,
  WorldMemoryLayers,
} from '../types/worldEngine';

function estimateTokens(text: string): number {
  if (!text) {
    return 0;
  }
  // Ước lượng an toàn cho tiếng Việt (UTF-16 / dấu thanh tốn nhiều token hơn tiếng Anh)
  return Math.ceil(text.length / 3);
}

/**
 * MemoryManager phân tách các tầng ngữ cảnh và xây dựng gói ngữ cảnh tối ưu
 * theo giới hạn token, không gửi toàn bộ lịch sử hội thoại và không tự ý xóa dữ liệu cốt lõi.
 */
export class MemoryManager {
  private layersByPlayer = new Map<string, WorldMemoryLayers>();

  private getOrCreateLayers(playerId: string): WorldMemoryLayers {
    const existing = this.layersByPlayer.get(playerId);
    if (existing) {
      return existing;
    }
    const fresh: WorldMemoryLayers = {
      currentContext: '',
      longTermFacts: [],
      recentEvents: [],
      characterData: null,
      worldData: null,
    };
    this.layersByPlayer.set(playerId, fresh);
    return fresh;
  }

  setCurrentContext(playerId: string, contextText: string): void {
    const layers = this.getOrCreateLayers(playerId);
    layers.currentContext = contextText.trim();
  }

  addLongTermFact(
    playerId: string,
    factText: string,
    importance: 'critical' | 'normal' = 'critical'
  ): MemoryFact {
    const layers = this.getOrCreateLayers(playerId);
    const fact: MemoryFact = {
      id: `fact_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: factText.trim(),
      importance,
      createdAt: new Date().toISOString(),
    };
    layers.longTermFacts.push(fact);
    return fact;
  }

  addRecentEvent(playerId: string, summary: string): MemoryEvent {
    const layers = this.getOrCreateLayers(playerId);
    const event: MemoryEvent = {
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      summary: summary.trim(),
      timestamp: new Date().toISOString(),
    };
    layers.recentEvents.push(event);
    // Giữ tối đa 30 sự kiện gần đây trong RAM để phù hợp thiết bị 2GB RAM
    if (layers.recentEvents.length > 30) {
      layers.recentEvents = layers.recentEvents.slice(-30);
    }
    return event;
  }

  setCharacterSnapshot(
    playerId: string,
    characterData: Record<string, string | number | boolean> | null
  ): void {
    const layers = this.getOrCreateLayers(playerId);
    layers.characterData = characterData ? { ...characterData } : null;
  }

  setWorldSnapshot(
    playerId: string,
    worldData: Record<string, string | number | boolean> | null
  ): void {
    const layers = this.getOrCreateLayers(playerId);
    layers.worldData = worldData ? { ...worldData } : null;
  }

  getLayersSnapshot(playerId: string): WorldMemoryLayers {
    const layers = this.getOrCreateLayers(playerId);
    return {
      currentContext: layers.currentContext,
      longTermFacts: [...layers.longTermFacts],
      recentEvents: [...layers.recentEvents],
      characterData: layers.characterData ? { ...layers.characterData } : null,
      worldData: layers.worldData ? { ...layers.worldData } : null,
    };
  }

  clearPlayerMemory(playerId: string): void {
    this.layersByPlayer.delete(playerId);
  }

  /**
   * Tổng hợp ngữ cảnh tối thiểu cần thiết cho yêu cầu AI hiện tại.
   * Luôn giữ nguyên longTermFacts quan trọng; chỉ cắt bớt recentEvents cũ nhất nếu sát ngưỡng token.
   */
  buildContextForPrompt(
    playerId: string,
    options?: {
      maxInputTokens?: number;
      includeCharacter?: boolean;
      includeWorld?: boolean;
      includeEvents?: boolean;
    }
  ): MemoryBuildResult {
    const layers = this.getOrCreateLayers(playerId);
    const maxInputTokens =
      options?.maxInputTokens ?? GAME_CONFIG.MEMORY.DEFAULT_MAX_INPUT_TOKENS;

    const sections: string[] = [];
    let usedTokens = 0;

    // 1. Dữ liệu lâu dài (không bao giờ tự ý xóa bỏ)
    const criticalFacts = layers.longTermFacts.filter((f) => f.importance === 'critical');
    const normalFacts = layers.longTermFacts.filter((f) => f.importance === 'normal');
    const orderedFacts = [...criticalFacts, ...normalFacts];

    let includedFactCount = 0;
    if (orderedFacts.length > 0) {
      const factLines = orderedFacts.map((f) => `- ${f.text}`);
      const block = `[Sự thật lâu dài]\n${factLines.join('\n')}`;
      usedTokens += estimateTokens(block);
      sections.push(block);
      includedFactCount = orderedFacts.length;
    }

    const criticalFactsOverBudget = usedTokens > maxInputTokens;

    // 2. Dữ liệu nhân vật (chỉ gửi khi cần)
    if (options?.includeCharacter !== false && layers.characterData) {
      const block = `[Nhân vật]\n${JSON.stringify(layers.characterData)}`;
      const cost = estimateTokens(block);
      if (usedTokens + cost <= maxInputTokens) {
        sections.push(block);
        usedTokens += cost;
      }
    }

    // 3. Dữ liệu thế giới (chỉ gửi khi cần)
    if (options?.includeWorld !== false && layers.worldData) {
      const block = `[Thế giới]\n${JSON.stringify(layers.worldData)}`;
      const cost = estimateTokens(block);
      if (usedTokens + cost <= maxInputTokens) {
        sections.push(block);
        usedTokens += cost;
      }
    }

    // 4. Ngữ cảnh hiện tại
    if (layers.currentContext) {
      const block = `[Ngữ cảnh hiện tại]\n${layers.currentContext}`;
      sections.push(block);
      usedTokens += estimateTokens(block);
    }

    // 5. Sự kiện gần đây (ưu tiên sự kiện mới nhất trong phần token còn lại)
    let includedEventCount = 0;
    let droppedEventCount = 0;
    if (options?.includeEvents !== false && layers.recentEvents.length > 0) {
      const chosen: string[] = [];
      for (let i = layers.recentEvents.length - 1; i >= 0; i -= 1) {
        const line = `- ${layers.recentEvents[i].summary}`;
        const cost = estimateTokens(line);
        if (usedTokens + cost <= maxInputTokens) {
          chosen.unshift(line);
          usedTokens += cost;
          includedEventCount += 1;
        } else {
          droppedEventCount += 1;
        }
      }
      if (chosen.length > 0) {
        sections.push(`[Sự kiện gần đây]\n${chosen.join('\n')}`);
      }
    }

    const compiledContext = sections.join('\n\n');
    return {
      compiledContext,
      estimatedInputTokens: estimateTokens(compiledContext),
      maxInputTokens,
      includedFactCount,
      includedEventCount,
      droppedEventCount,
      criticalFactsOverBudget,
    };
  }
}
