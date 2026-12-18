import type { NPCManager } from '../npc/npcManager';
import type { RelationshipManager } from '../relationship/relationshipManager';
import type { WizardCharacter } from '../types/character';
import type {
  ConsequenceChain,
  ConsequenceChainNode,
  DestinyCategory,
  DestinyPath,
  DestinyProfile,
  DestinyTimelineStore,
  FatePossibility,
  HabitAndAccumulationRecord,
  TimelineBranch,
} from '../types/destinyTimeline';
import {
  CONSEQUENCE_CHAIN_BLUEPRINTS,
  DESTINY_PATH_TEMPLATES,
  FATE_POSSIBILITY_TEMPLATES,
} from './destinyCatalog';

export interface DestinyEngineDeps {
  npcManager: NPCManager;
  relationshipManager: RelationshipManager;
}

/**
 * DestinyEngine — Quản lý Vận Mệnh mở (Destiny), Khả Năng Tương Lai (Fate)
 * và Chuỗi Hậu Quả Dài Hạn (Consequence Chains + Accumulation + Long-Term Memory).
 * Nguyên tắc:
 * - Destiny KHÔNG khóa cứng tương lai; người chơi có quyền đổi hướng/từ bỏ/đặt mục tiêu mới.
 * - Mọi tiến hóa Destiny đều có provenance (nguồn gốc) rõ ràng.
 * - Hoạt động 100% bằng quy tắc nội bộ (0 lượt gọi AI bắt buộc).
 */
export class DestinyEngine {
  private readonly deps: DestinyEngineDeps;

  constructor(deps: DestinyEngineDeps) {
    this.deps = deps;
  }

  buildInitialDestinyProfile(
    character: WizardCharacter,
    timelineId: string,
    nowIso: string
  ): DestinyProfile {
    const pathsById: Record<string, DestinyPath> = {};
    const traitsText = `${character.personality.prominentTraits} ${character.personality.ambitions} ${character.past.compiledBiography} ${character.background.familyNote}`.toLowerCase();

    for (const tpl of DESTINY_PATH_TEMPLATES) {
      let baseAffinity = 22;
      if (tpl.pathId === 'dest_arcane_scholar' && /sách|học|nghiên cứu|cổ|tò mò/.test(traitsText)) {
        baseAffinity = 44;
      } else if (tpl.pathId === 'dest_mirror_guardian' && /bảo vệ|dũng|công|bí ẩn/.test(traitsText)) {
        baseAffinity = 40;
      } else if (tpl.pathId === 'dest_bloodline_reconciler' && character.secrets.familySecret.text) {
        baseAffinity = 38;
      } else if (tpl.pathId === 'dest_shadow_diplomat' && /giao|thị trấn|bạn|hòa/.test(traitsText)) {
        baseAffinity = 36;
      }

      pathsById[tpl.pathId] = {
        pathId: tpl.pathId,
        category: tpl.category,
        title: tpl.title,
        summary: tpl.summary,
        status: baseAffinity >= 36 ? 'POTENTIAL' : 'POTENTIAL',
        affinityScore: baseAffinity,
        requiredConditionsSummary: tpl.requiredConditionsSummary,
        requiredMinLevel: tpl.requiredMinLevel,
        requiredFlags: tpl.requiredFlags ? [...tpl.requiredFlags] : undefined,
        opportunities: [...tpl.opportunities],
        risks: [...tpl.risks],
        relatedDecisions: [],
        relatedNpcIds: [...tpl.relatedNpcIds],
        relatedEventIds: [...tpl.relatedEventIds],
        updatedAt: nowIso,
      };
    }

    // Gợi ý hướng mở ban đầu theo xu hướng cao nhất nhưng vẫn để người chơi tự chọn/đổi
    const ranked = Object.values(pathsById).sort((a, b) => b.affinityScore - a.affinityScore);
    const firstActive = ranked[0];
    if (firstActive) {
      firstActive.status = 'ACTIVE';
    }

    return {
      destinyId: `dest_${character.identity.characterId}_${timelineId}`,
      characterId: character.identity.characterId,
      ownerPlayerId: character.identity.ownerPlayerId,
      timelineId,
      currentPrimaryDirectionId: firstActive?.pathId ?? null,
      secondaryDirectionIds: ranked.slice(1, 3).map((p) => p.pathId),
      redefinedDirections: [],
      pathsById,
      evolutionLog: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  buildInitialFatePossibilities(timelineId: string, nowIso: string): FatePossibility[] {
    return FATE_POSSIBILITY_TEMPLATES.map((tpl) => ({
      possibilityId: tpl.possibilityId,
      title: tpl.title,
      possibleOutcome: tpl.possibleOutcome,
      timelineId,
      requiredConditionsSummary: tpl.requiredConditionsSummary,
      requiredFlags: [...tpl.requiredFlags],
      requiredMinDecisions: tpl.requiredMinDecisions,
      requiredNpcTrust: tpl.requiredNpcTrust ? [...tpl.requiredNpcTrust] : undefined,
      contextualLikelihood: tpl.baseLikelihood,
      influencingFactors: [
        {
          factorType: 'world_state',
          label: 'Mạch lịch sử hiện tại',
          contributionNote: 'Đánh giá dựa trên trạng thái nhánh timeline đang hoạt động.',
        },
      ],
      triggerConditions: tpl.triggerConditions,
      relatedDecisionIds: [],
      consequenceChainIds: [...tpl.consequenceChainIds],
      availability: 'DORMANT',
      playerCanIntervene: true,
      interventionNote: tpl.interventionNote,
      updatedAt: nowIso,
    }));
  }

  /**
   * Người chơi chủ động chọn hướng vận mệnh chính hoặc đổi hướng mới (bảo toàn quyền tự quyết §3.3).
   */
  selectOrSwitchPrimaryDirection(input: {
    profile: DestinyProfile;
    pathId: string;
    reason: string;
    gameMinutes: number;
    nowIso: string;
  }): { ok: boolean; error?: string } {
    const target = input.profile.pathsById[input.pathId];
    if (!target) {
      return { ok: false, error: `Không tìm thấy hướng vận mệnh "${input.pathId}".` };
    }
    if (target.status === 'UNAVAILABLE') {
      return {
        ok: false,
        error: `Hướng "${target.title}" hiện chưa mở khóa điều kiện (${target.requiredConditionsSummary}).`,
      };
    }

    const prevId = input.profile.currentPrimaryDirectionId;
    if (prevId && prevId !== input.pathId && input.profile.pathsById[prevId]) {
      const prevPath = input.profile.pathsById[prevId];
      if (prevPath.status === 'ACTIVE') {
        prevPath.status = 'POTENTIAL';
      }
    }

    const beforeStatus = target.status;
    target.status = 'ACTIVE';
    target.playerOverrideNote = input.reason;
    target.updatedAt = input.nowIso;
    input.profile.currentPrimaryDirectionId = target.pathId;
    input.profile.updatedAt = input.nowIso;

    input.profile.evolutionLog.push({
      entryId: `dev_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
      timestampIso: input.nowIso,
      gameMinutes: input.gameMinutes,
      timelineId: input.profile.timelineId,
      sourceType: 'player_choice',
      sourceId: target.pathId,
      reason: `Người chơi chủ động lựa chọn theo đuổi: ${input.reason}`,
      beforeStatus,
      afterStatus: 'ACTIVE',
      deltaAlignment: 10,
    });

    return { ok: true };
  }

  /**
   * Người chơi chủ động từ bỏ một con đường vận mệnh (kể cả hướng từng đặt làm chính).
   */
  abandonDestinyPath(input: {
    profile: DestinyProfile;
    pathId: string;
    reason: string;
    gameMinutes: number;
    nowIso: string;
  }): { ok: boolean; error?: string } {
    const target = input.profile.pathsById[input.pathId];
    if (!target) {
      return { ok: false, error: `Không tìm thấy hướng vận mệnh "${input.pathId}".` };
    }
    const beforeStatus = target.status;
    target.status = 'ABANDONED';
    target.playerOverrideNote = input.reason || 'Người chơi chủ động từ bỏ hướng này.';
    target.updatedAt = input.nowIso;

    if (input.profile.currentPrimaryDirectionId === input.pathId) {
      input.profile.currentPrimaryDirectionId = null;
    }
    input.profile.secondaryDirectionIds = input.profile.secondaryDirectionIds.filter(
      (id) => id !== input.pathId
    );
    input.profile.updatedAt = input.nowIso;

    input.profile.evolutionLog.push({
      entryId: `dev_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
      timestampIso: input.nowIso,
      gameMinutes: input.gameMinutes,
      timelineId: input.profile.timelineId,
      sourceType: 'player_choice',
      sourceId: target.pathId,
      reason: `Người chơi từ bỏ định hướng: ${target.playerOverrideNote}`,
      beforeStatus,
      afterStatus: 'ABANDONED',
      deltaAlignment: -target.affinityScore,
    });

    return { ok: true };
  }

  /**
   * Người chơi tự định nghĩa một con đường vận mệnh mới đi ngược hoặc vượt ngoài khuôn mẫu có sẵn.
   */
  redefineCustomDestiny(input: {
    profile: DestinyProfile;
    title: string;
    category: DestinyCategory;
    motivation: string;
    gameMinutes: number;
    nowIso: string;
  }): { ok: boolean; customPath?: DestinyPath; error?: string } {
    const cleanTitle = input.title.trim();
    const cleanMotivation = input.motivation.trim();
    if (cleanTitle.length < 4 || cleanMotivation.length < 5) {
      return {
        ok: false,
        error: 'Tên hướng vận mệnh mới (>= 4 ký tự) và động lực (>= 5 ký tự) không được để trống.',
      };
    }

    const customId = `dest_custom_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`;
    const newPath: DestinyPath = {
      pathId: customId,
      category: input.category,
      title: cleanTitle,
      summary: cleanMotivation,
      status: 'ACTIVE',
      affinityScore: 55,
      requiredConditionsSummary: 'Tự định hướng bởi ý chí của nhân vật.',
      opportunities: ['Tự mở lối đi riêng không phụ thuộc kỳ vọng gia đình/xã hội'],
      risks: ['Có thể vấp phải sự hoài nghi từ những người quen nếp cũ'],
      relatedDecisions: [],
      relatedNpcIds: [],
      relatedEventIds: [],
      playerOverrideNote: cleanMotivation,
      updatedAt: input.nowIso,
    };

    input.profile.pathsById[customId] = newPath;
    input.profile.redefinedDirections.push({
      customId,
      title: cleanTitle,
      category: input.category,
      motivation: cleanMotivation,
      createdAt: input.nowIso,
    });
    if (input.profile.currentPrimaryDirectionId && input.profile.pathsById[input.profile.currentPrimaryDirectionId]) {
      const old = input.profile.pathsById[input.profile.currentPrimaryDirectionId];
      if (old.status === 'ACTIVE') old.status = 'POTENTIAL';
    }
    input.profile.currentPrimaryDirectionId = customId;
    input.profile.updatedAt = input.nowIso;

    input.profile.evolutionLog.push({
      entryId: `dev_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
      timestampIso: input.nowIso,
      gameMinutes: input.gameMinutes,
      timelineId: input.profile.timelineId,
      sourceType: 'player_choice',
      sourceId: customId,
      reason: `Người chơi kiến tạo vận mệnh mới: "${cleanTitle}" (${cleanMotivation})`,
      beforeStatus: 'POTENTIAL',
      afterStatus: 'ACTIVE',
      deltaAlignment: 55,
    });

    return { ok: true, customPath: newPath };
  }

  /**
   * Tiến hóa Destiny theo ngữ cảnh & nguồn gốc minh bạch (§3.4) — không ngẫu nhiên vô cớ.
   */
  evolveDestinyFromSignal(input: {
    profile: DestinyProfile;
    pathId: string;
    sourceType: DestinyProfile['evolutionLog'][number]['sourceType'];
    sourceId: string;
    reason: string;
    affinityDelta: number;
    markAchieved?: boolean;
    gameMinutes: number;
    nowIso: string;
  }): void {
    const path = input.profile.pathsById[input.pathId];
    if (!path || path.status === 'ABANDONED') {
      // Tôn trọng lựa chọn từ bỏ của người chơi
      return;
    }

    const beforeStatus = path.status;
    path.affinityScore = Math.max(0, Math.min(100, path.affinityScore + input.affinityDelta));
    if (input.sourceId && !path.relatedDecisions.includes(input.sourceId)) {
      path.relatedDecisions.push(input.sourceId);
    }

    if (input.markAchieved) {
      path.status = 'ACHIEVED';
    } else if (path.status === 'UNAVAILABLE' && path.affinityScore >= 25) {
      path.status = 'POTENTIAL';
    }

    path.updatedAt = input.nowIso;
    input.profile.updatedAt = input.nowIso;

    input.profile.evolutionLog = [
      ...input.profile.evolutionLog,
      {
        entryId: `dev_${input.gameMinutes}_${Math.random().toString(36).slice(2, 6)}`,
        timestampIso: input.nowIso,
        gameMinutes: input.gameMinutes,
        timelineId: input.profile.timelineId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        reason: input.reason,
        beforeStatus,
        afterStatus: path.status,
        deltaAlignment: input.affinityDelta,
      },
    ].slice(-60);
  }

  /**
   * Đánh giá Fate & Possibility theo quy tắc xác định (không random hóa thay thế logic).
   */
  evaluateFatePossibilities(input: {
    possibilities: FatePossibility[];
    flags: Record<string, string | number | boolean>;
    decisionsCount: number;
    reputationDelta?: number;
    nowIso: string;
  }): FatePossibility[] {
    for (const pos of input.possibilities) {
      if (pos.availability === 'MANIFESTED' || pos.availability === 'AVERTED') {
        continue;
      }
      const requiredMet = pos.requiredFlags.every((f) => Boolean(input.flags[f]));
      const minDecOk =
        typeof pos.requiredMinDecisions === 'number'
          ? input.decisionsCount >= pos.requiredMinDecisions
          : true;

      let likelihood = pos.contextualLikelihood;
      const factors: FatePossibility['influencingFactors'] = [];

      if (requiredMet && minDecOk) {
        pos.availability = 'READY_TO_TRIGGER';
        likelihood = Math.min(95, Math.max(70, likelihood));
        factors.push({
          factorType: 'decision',
          label: 'Điều kiện cốt lõi đã hội tụ',
          contributionNote: 'Các quyết định và dấu mốc cờ cần thiết đều đã thỏa mãn.',
        });
      } else if (input.decisionsCount > 0) {
        pos.availability = 'EMERGING';
        factors.push({
          factorType: 'world_state',
          label: 'Đang tích lũy điều kiện',
          contributionNote: pos.requiredConditionsSummary,
        });
      }

      if (typeof input.reputationDelta === 'number' && input.reputationDelta !== 0) {
        factors.push({
          factorType: 'relationship',
          label: 'Ảnh hưởng danh tiếng & quan hệ',
          contributionNote: `Biến động uy tín (${input.reputationDelta > 0 ? '+' : ''}${input.reputationDelta}) tác động tới khả năng xảy ra.`,
        });
      }

      pos.contextualLikelihood = likelihood;
      if (factors.length > 0) {
        pos.influencingFactors = factors;
      }
      pos.updatedAt = input.nowIso;
    }
    return input.possibilities;
  }

  /**
   * Người chơi chủ động can thiệp để ngăn chặn hoặc xác nhận một khả năng Fate (§4.3).
   */
  interveneInFatePossibility(input: {
    possibilities: FatePossibility[];
    possibilityId: string;
    action: 'AVERT' | 'CONFIRM_MANIFEST';
    note: string;
    nowIso: string;
  }): { ok: boolean; error?: string } {
    const pos = input.possibilities.find((p) => p.possibilityId === input.possibilityId);
    if (!pos) {
      return { ok: false, error: 'Không tìm thấy khả năng vận mệnh cần can thiệp.' };
    }
    if (!pos.playerCanIntervene) {
      return { ok: false, error: 'Khả năng này không cho phép can thiệp trực tiếp.' };
    }
    pos.availability = input.action === 'AVERT' ? 'AVERTED' : 'MANIFESTED';
    pos.interventionNote = input.note || pos.interventionNote;
    pos.updatedAt = input.nowIso;
    return { ok: true };
  }

  /**
   * Ghi nhận hành động lặp lại & tích lũy có ngữ cảnh, mức độ nghiêm trọng và thời gian (§5.4).
   */
  recordAccumulatedAction(input: {
    store: DestinyTimelineStore;
    habitKey: string;
    label: string;
    sourceId: string;
    summary: string;
    severity: 'low' | 'medium' | 'high';
    gameMinutes: number;
    nowIso: string;
  }): HabitAndAccumulationRecord {
    const existing = input.store.habitsByKey[input.habitKey];
    const severityPoints = input.severity === 'high' ? 3 : input.severity === 'medium' ? 2 : 1;

    // Kiểm tra ngữ cảnh thời gian: hành động liên tiếp gần nhau có trọng số cộng hưởng cao hơn
    const recentBoost =
      existing && existing.recentContexts.some((c) => input.gameMinutes - c.gameMinutes <= 360)
        ? 1
        : 0;

    const next: HabitAndAccumulationRecord = existing ?? {
      habitKey: input.habitKey,
      label: input.label,
      severityWeightTotal: 0,
      occurrenceCount: 0,
      recentContexts: [],
      formedTendency: null,
      updatedAtIso: input.nowIso,
    };

    next.occurrenceCount += 1;
    next.severityWeightTotal += severityPoints + recentBoost;
    next.recentContexts = [
      ...next.recentContexts,
      {
        sourceId: input.sourceId,
        summary: input.summary,
        severity: input.severity,
        gameMinutes: input.gameMinutes,
      },
    ].slice(-8);

    if (next.severityWeightTotal >= 6 || next.occurrenceCount >= 3) {
      next.formedTendency = `Xu hướng rõ rệt: ${input.label} (đã lặp ${next.occurrenceCount} lần, trọng số ${next.severityWeightTotal}).`;
    }
    next.updatedAtIso = input.nowIso;
    input.store.habitsByKey[input.habitKey] = next;
    return next;
  }

  /**
   * Khởi tạo Consequence Chain từ Blueprint (Sequential, Conditional, Parallel, Converging, Delayed).
   */
  spawnConsequenceChainFromBlueprint(input: {
    store: DestinyTimelineStore;
    chainBlueprintId: string;
    originDecisionId: string;
    originEventId: string;
    timelineId: string;
    gameMinutes: number;
    nowIso: string;
  }): ConsequenceChain | null {
    const bp = CONSEQUENCE_CHAIN_BLUEPRINTS.find((b) => b.chainId === input.chainBlueprintId);
    if (!bp) return null;

    // Tránh nhân bản vô hạn cùng một chain trên cùng timeline & originDecisionId
    const dedupId = `${bp.chainId}::${input.timelineId}`;
    if (input.store.consequenceChainsById[dedupId]) {
      return input.store.consequenceChainsById[dedupId];
    }

    const nodes: ConsequenceChainNode[] = bp.nodes.map((n) => ({
      nodeId: n.nodeId,
      parentConsequenceId: n.parentConsequenceId,
      childConsequenceIds: [...n.childConsequenceIds],
      executionOrder: n.executionOrder,
      targetScope: n.targetScope,
      triggerConditionSummary: n.triggerConditionSummary,
      requiredFlags: n.requiredFlags ? [...n.requiredFlags] : undefined,
      requiredMinDelayMinutes: n.requiredMinDelayMinutes,
      requiredParentNodeIds: n.requiredParentNodeIds ? [...n.requiredParentNodeIds] : undefined,
      description: n.description,
      npcMemoryHook: n.npcMemoryHook ? { ...n.npcMemoryHook } : undefined,
      relationshipShift: n.relationshipShift ? { ...n.relationshipShift } : undefined,
      factionOrFamilyImpact: n.factionOrFamilyImpact ? { ...n.factionOrFamilyImpact } : undefined,
      setFlags: n.setFlags ? n.setFlags.map((f) => ({ ...f })) : undefined,
      unlockStorylineId: n.unlockStorylineId,
      dependencyState: 'WAITING',
      executedAtGameMinutes: null,
      executedAtIso: null,
    }));

    const chain: ConsequenceChain = {
      chainId: dedupId,
      title: bp.title,
      pattern: bp.pattern,
      originDecisionId: input.originDecisionId,
      originEventId: input.originEventId,
      branchReferenceTimelineId: input.timelineId,
      completionState: 'ACTIVE',
      nodes,
      createdAtGameMinutes: input.gameMinutes,
      createdAtIso: input.nowIso,
      updatedAtIso: input.nowIso,
    };

    input.store.consequenceChainsById[dedupId] = chain;
    return chain;
  }

  /**
   * Đánh giá và thực thi các bước hợp lệ trong Consequence Chains trên timeline hiện tại (§5.3, §5.5 & §8.3):
   * - Hỗ trợ Sequential, Conditional, Parallel, Converging, Delayed.
   * - Ghi ký ức NPC theo từng Timeline (không gộp ký ức giữa hai timeline khác nhau!).
   * - Chỉ đồng bộ sang NPCManager/RelationshipManager khi là timeline đang kích hoạt chính của nhân vật.
   */
  async evaluateAndAdvanceChains(input: {
    actorPlayerId: string;
    character: WizardCharacter;
    store: DestinyTimelineStore;
    timeline: TimelineBranch;
    gameMinutes: number;
    nowIso: string;
    syncToLiveNpcManagers?: boolean;
  }): Promise<{ executedNodesCount: number; newlyUnlockedStoryIds: string[] }> {
    let executedNodesCount = 0;
    const newlyUnlockedStoryIds: string[] = [];

    const allChains = Object.values(input.store.consequenceChainsById).filter(
      (c) => c.branchReferenceTimelineId === input.timeline.timelineId && c.completionState === 'ACTIVE'
    );

    const staticNpcs = input.syncToLiveNpcManagers
      ? await this.deps.npcManager.listStaticProfiles()
      : [];
    const npcById = new Map(staticNpcs.map((n) => [n.npcId, n]));

    for (const chain of allChains) {
      // Bảo vệ chống vòng lặp vô hạn bằng max iterations theo số node
      const maxSteps = chain.nodes.length * 2;
      let progressed = true;
      let iter = 0;

      while (progressed && iter < maxSteps) {
        progressed = false;
        iter += 1;

        for (const node of chain.nodes) {
          if (node.dependencyState === 'EXECUTED' || node.dependencyState === 'SKIPPED') {
            continue;
          }

          // Kiểm tra điều kiện cha (Sequential & Converging)
          const parentIdsToCheck: string[] = [];
          if (node.parentConsequenceId) parentIdsToCheck.push(node.parentConsequenceId);
          if (node.requiredParentNodeIds) {
            for (const p of node.requiredParentNodeIds) {
              if (!parentIdsToCheck.includes(p)) parentIdsToCheck.push(p);
            }
          }

          let earliestParentDoneMin = chain.createdAtGameMinutes;
          let parentsSatisfied = true;
          for (const pid of parentIdsToCheck) {
            const parentNode = chain.nodes.find((x) => x.nodeId === pid);
            if (!parentNode || parentNode.dependencyState !== 'EXECUTED') {
              parentsSatisfied = false;
              break;
            }
            if (
              parentNode.executedAtGameMinutes !== null &&
              parentNode.executedAtGameMinutes > earliestParentDoneMin
            ) {
              earliestParentDoneMin = parentNode.executedAtGameMinutes;
            }
          }
          if (!parentsSatisfied) continue;

          // Kiểm tra độ trễ thời gian (Delayed Chain)
          if (
            typeof node.requiredMinDelayMinutes === 'number' &&
            input.gameMinutes - earliestParentDoneMin < node.requiredMinDelayMinutes
          ) {
            continue;
          }

          // Kiểm tra điều kiện cờ trên Timeline (Conditional Chain)
          if (node.requiredFlags && node.requiredFlags.length > 0) {
            const flagsOk = node.requiredFlags.every((fk) =>
              Boolean(input.timeline.overrides.storyFlagsByKey[fk])
            );
            if (!flagsOk) continue;
          }

          // Thực thi nút hậu quả
          node.dependencyState = 'EXECUTED';
          node.executedAtGameMinutes = input.gameMinutes;
          node.executedAtIso = input.nowIso;
          executedNodesCount += 1;
          progressed = true;

          if (node.setFlags) {
            for (const sf of node.setFlags) {
              input.timeline.overrides.storyFlagsByKey[sf.key] = sf.value;
            }
          }

          if (node.factionOrFamilyImpact) {
            input.timeline.overrides.organizationOverridesById[node.factionOrFamilyImpact.entityId] = {
              orgId: node.factionOrFamilyImpact.entityId,
              postureNote: node.factionOrFamilyImpact.impactSummary,
            };
          }

          if (node.unlockStorylineId) {
            newlyUnlockedStoryIds.push(node.unlockStorylineId);
          }

          // Ghi ký ức NPC cô lập theo từng Timeline (§8.2 & §8.3)
          if (node.npcMemoryHook) {
            const memList =
              input.timeline.overrides.npcTimelineMemoriesByNpcId[node.npcMemoryHook.npcId] ?? [];
            memList.push({
              memoryId: `tlmem_${input.gameMinutes}_${node.nodeId}`,
              summary: node.npcMemoryHook.memorySummary,
              emotionAfter: 'Tò mò',
              sourceDecisionId: chain.originDecisionId,
              gameMinutes: input.gameMinutes,
              timelineId: input.timeline.timelineId,
            });
            input.timeline.overrides.npcTimelineMemoriesByNpcId[node.npcMemoryHook.npcId] =
              memList.slice(-24);

            // Đồng bộ vào persistent NPCMemoryContainer chỉ khi thuộc timeline hiện tại đang chơi
            if (input.syncToLiveNpcManagers) {
              await this.deps.npcManager.recordStoryEventOutcomeForNpc({
                npcId: node.npcMemoryHook.npcId,
                characterId: input.character.identity.characterId,
                characterName: input.character.identity.fullName,
                locationId: 'loc_acad_great_hall',
                summary: `[Timeline ${input.timeline.timelineName}] ${node.npcMemoryHook.memorySummary}`,
                emotionAfter: 'Tò mò',
                valenceDelta: 6,
                gameMinutes: input.gameMinutes,
              });
            }
          }

          if (node.relationshipShift) {
            const pairKey = `${input.character.identity.characterId}->${node.relationshipShift.npcId}`;
            const prevRel = input.timeline.overrides.relationshipOverridesByPair[pairKey];
            input.timeline.overrides.relationshipOverridesByPair[pairKey] = {
              pairKey,
              trustDelta: (prevRel?.trustDelta ?? 0) + (node.relationshipShift.trustDelta ?? 0),
              affectionDelta:
                (prevRel?.affectionDelta ?? 0) + (node.relationshipShift.affectionDelta ?? 0),
              tensionDelta:
                (prevRel?.tensionDelta ?? 0) + (node.relationshipShift.tensionDelta ?? 0),
              note: node.description,
            };

            if (input.syncToLiveNpcManagers) {
              const npcProfile = npcById.get(node.relationshipShift.npcId);
              if (npcProfile) {
                await this.deps.relationshipManager.applyStoryConsequenceToPair({
                  actorPlayerId: input.actorPlayerId,
                  ownerPlayerId: input.character.identity.ownerPlayerId,
                  character: input.character,
                  npc: npcProfile,
                  deltas: {
                    trust: node.relationshipShift.trustDelta ?? 0,
                    affection: node.relationshipShift.affectionDelta ?? 0,
                    respect: node.relationshipShift.respectDelta ?? 0,
                    tension: node.relationshipShift.tensionDelta ?? 0,
                  },
                  memorySummary: node.description,
                  eventId: chain.originEventId,
                  locationId: 'loc_acad_great_hall',
                  gameMinutes: input.gameMinutes,
                  verification: 'inferred',
                  emotionAtTime: 'Tò mò',
                });
              }
            }
          }
        }
      }

      if (chain.nodes.every((n) => n.dependencyState === 'EXECUTED' || n.dependencyState === 'SKIPPED')) {
        chain.completionState = 'COMPLETED';
      }
      chain.updatedAtIso = input.nowIso;
    }

    return { executedNodesCount, newlyUnlockedStoryIds };
  }
}
