import type { WorldEngine } from '../engine/worldEngine';
import {
  BASE_ATTRIBUTE_META,
  MAGIC_CAPABILITY_META,
  PROGRESSION_CONFIG,
  SKILL_BRANCHES,
} from '../progression/progressionCatalog';
import { checkSkillUnlockEligibility } from '../progression/progressionEngine';
import type { WizardCharacter } from '../types/character';
import type {
  AIProgressionTaskType,
  CharacterProgression,
  ProgressionChangeSource,
  SkillBranchId,
} from '../types/progression';

const SOURCE_LABELS: Record<ProgressionChangeSource, string> = {
  initial_creation: 'Khởi tạo nhân vật',
  practice: 'Luyện tập',
  study: 'Nghiên cứu',
  experience: 'Trải nghiệm',
  success: 'Thành công',
  failure: 'Thất bại',
  habit: 'Thói quen',
  life_event: 'Biến cố',
  engine_balance: 'Cân bằng hệ thống',
};

const RARITY_LABELS: Record<'common' | 'uncommon' | 'rare', string> = {
  common: 'Phổ thông',
  uncommon: 'Ít gặp',
  rare: 'Hiếm',
};

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Vẽ biểu đồ mạng nhện SVG 8 đỉnh nhẹ (0 thư viện ngoài, tối ưu RAM 2GB).
 */
export function renderAttributesRadarSvg(progression: CharacterProgression): string {
  const cx = 165;
  const cy = 148;
  const maxR = 92;
  const count = BASE_ATTRIBUTE_META.length;

  const getPoint = (index: number, value: number): { x: number; y: number } => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
    const ratio = Math.max(0.05, Math.min(1, value / PROGRESSION_CONFIG.MAX_STAT_CAP));
    return {
      x: cx + Math.cos(angle) * maxR * ratio,
      y: cy + Math.sin(angle) * maxR * ratio,
    };
  };

  const ringLevels = [25, 50, 75, 100];
  const ringsSvg = ringLevels
    .map((lvl) => {
      const pts = BASE_ATTRIBUTE_META.map((_, i) => {
        const p = getPoint(i, lvl);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      }).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="rgba(168, 138, 92, 0.24)" stroke-width="1"/>`;
    })
    .join('');

  const axesSvg = BASE_ATTRIBUTE_META.map((meta, i) => {
    const outer = getPoint(i, 100);
    const labelPt = getPoint(i, 123);
    const current = progression.attributes[meta.key]?.currentValue ?? 0;
    const anchor =
      Math.abs(labelPt.x - cx) < 12 ? 'middle' : labelPt.x > cx ? 'start' : 'end';
    return `
      <line x1="${cx}" y1="${cy}" x2="${outer.x.toFixed(1)}" y2="${outer.y.toFixed(1)}" stroke="rgba(168, 138, 92, 0.25)" stroke-width="1"/>
      <text x="${labelPt.x.toFixed(1)}" y="${(labelPt.y + 3).toFixed(1)}" text-anchor="${anchor}" fill="#e6dcc6" font-size="10.5" font-weight="600">
        ${escapeHtml(meta.shortLabel)} (${current})
      </text>
    `;
  }).join('');

  const potentialPoints = BASE_ATTRIBUTE_META.map((meta, i) => {
    const p = getPoint(i, progression.attributes[meta.key]?.potentialValue ?? 70);
    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }).join(' ');

  const currentPoints = BASE_ATTRIBUTE_META.map((meta, i) => {
    const p = getPoint(i, progression.attributes[meta.key]?.currentValue ?? 10);
    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }).join(' ');

  const dotsSvg = BASE_ATTRIBUTE_META.map((meta, i) => {
    const p = getPoint(i, progression.attributes[meta.key]?.currentValue ?? 10);
    return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.4" fill="#f2d485" stroke="#18130f" stroke-width="1"/>`;
  }).join('');

  return `
    <svg viewBox="0 0 330 296" class="radar-chart-svg" role="img" aria-label="Biểu đồ 8 thuộc tính cơ bản">
      ${ringsSvg}
      ${axesSvg}
      <polygon points="${potentialPoints}" fill="rgba(122, 166, 198, 0.08)" stroke="rgba(122, 166, 198, 0.55)" stroke-width="1.3" stroke-dasharray="4 3"/>
      <polygon points="${currentPoints}" fill="rgba(223, 184, 88, 0.26)" stroke="#dfb858" stroke-width="2"/>
      ${dotsSvg}
    </svg>
  `;
}

export class CharacterProgressionRenderer {
  private readonly engine: WorldEngine;
  private selectedBranch: SkillBranchId | 'all' = 'all';
  private aiLoadingTask: AIProgressionTaskType | null = null;
  private aiAnalysisResult: {
    characterId: string;
    task: AIProgressionTaskType;
    text: string;
    fromCache: boolean;
    error?: string;
  } | null = null;

  constructor(engine: WorldEngine) {
    this.engine = engine;
  }

  private getTaskTitle(task: AIProgressionTaskType): string {
    switch (task) {
      case 'explain_capabilities':
        return 'Phân tích bức tranh năng lực hiện tại';
      case 'describe_aptitudes':
        return 'Diễn giải thiên phú & mặt đánh đổi';
      case 'suggest_growth_path':
        return 'Gợi ý hướng rèn luyện phù hợp';
      case 'summarize_progress':
        return 'Tóm tắt hành trình phát triển';
    }
  }

  renderHtml(character: WizardCharacter, progression: CharacterProgression): string {
    const overallPct = Math.min(
      100,
      Math.round((progression.overallXp / Math.max(1, progression.overallXpToNext)) * 100)
    );
    const sessionPct = Math.min(
      100,
      Math.round((progression.sessionXpEarned / Math.max(1, progression.sessionXpCap)) * 100)
    );
    const unlockedCount = progression.skills.filter((s) => s.unlocked).length;

    const filteredSkills =
      this.selectedBranch === 'all'
        ? progression.skills
        : progression.skills.filter((s) => s.branchId === this.selectedBranch);

    const activeAiPanel =
      this.aiAnalysisResult && this.aiAnalysisResult.characterId === character.identity.characterId
        ? this.aiAnalysisResult
        : null;

    return `
      <div class="progression-wrap">
        <div class="profile-section-box progression-summary-banner">
          <div class="progression-level-grid">
            <div class="summary-metric">
              <div class="summary-metric-label">Cấp độ tổng quát</div>
              <div class="summary-metric-value" style="color: var(--gold-bright);">Cấp ${progression.overallLevel}</div>
              <div class="field-hint">${progression.overallXp} / ${progression.overallXpToNext} XP (${overallPct}%)</div>
              <div class="stat-bar-track" style="margin-top:6px;">
                <div class="stat-bar-fill is-gold" style="width:${overallPct}%"></div>
              </div>
            </div>

            <div class="summary-metric">
              <div class="summary-metric-label">Nhịp cân bằng phiên này</div>
              <div class="summary-metric-value">${progression.sessionXpEarned} / ${progression.sessionXpCap} XP</div>
              <div class="field-hint">Chống cày vô hạn, bảo toàn cân bằng</div>
              <div class="stat-bar-track" style="margin-top:6px;">
                <div class="stat-bar-fill is-teal" style="width:${sessionPct}%"></div>
              </div>
            </div>

            <div class="summary-metric">
              <div class="summary-metric-label">Kỹ năng &amp; Thành tựu</div>
              <div class="summary-metric-value">${unlockedCount} / ${progression.skills.length} kỹ năng</div>
              <div class="field-hint">${progression.achievements.length} thành tựu · 9 nhánh học thuật</div>
            </div>
          </div>
          <p class="field-hint" style="margin-top:10px;">
            Mọi chỉ số và kỹ năng chỉ phát triển qua luyện tập, học tập và biến cố thực tế trong World Engine — không tự tăng theo thời gian chờ và không thể đạt tối đa ngay lúc khởi tạo.
          </p>
        </div>

        <div class="profile-section-box">
          <h4>Thuộc Tính Nền Tảng (Thang 1 – ${PROGRESSION_CONFIG.MAX_STAT_CAP})</h4>
          <div class="attributes-split-layout">
            <div class="radar-card">
              ${renderAttributesRadarSvg(progression)}
              <div class="radar-legend">
                <span><i class="legend-dot is-current"></i> Giá trị hiện tại</span>
                <span><i class="legend-dot is-potential"></i> Tiềm năng bẩm sinh</span>
              </div>
            </div>

            <div class="stat-rows-list">
              ${BASE_ATTRIBUTE_META.map((meta) => {
                const attr = progression.attributes[meta.key];
                const curPct = Math.min(100, Math.round((attr.currentValue / attr.growthCap) * 100));
                const potPct = Math.min(100, Math.round((attr.potentialValue / attr.growthCap) * 100));
                return `
                  <div class="stat-row-item">
                    <div class="stat-row-head">
                      <strong>${escapeHtml(attr.label)}</strong>
                      <span class="stat-row-numbers">
                        <b>${attr.currentValue}</b> / Tiềm năng ${attr.potentialValue} · Trần ${attr.growthCap}
                      </span>
                    </div>
                    <div class="stat-bar-track" title="${escapeHtml(attr.description)}">
                      <div class="stat-bar-potential" style="width:${potPct}%"></div>
                      <div class="stat-bar-fill is-gold" style="width:${curPct}%"></div>
                    </div>
                    <div class="stat-row-meta">
                      <span>${escapeHtml(attr.description)}</span>
                      <span>Nguồn gần nhất: ${escapeHtml(SOURCE_LABELS[attr.lastChangeSource])}</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>

        <div class="profile-section-box">
          <h4>Năng Lực Phép Thuật (Phân tách Bẩm sinh &amp; Rèn luyện)</h4>
          <p class="field-hint" style="margin-bottom:10px;">
            <strong>Tiềm năng phép thuật</strong> là ngưỡng cảm ứng bẩm sinh; các năng lực còn lại phải rèn luyện lâu dài để nâng cao.
          </p>
          <div class="magic-cap-grid">
            ${MAGIC_CAPABILITY_META.map((meta) => {
              const cap = progression.magicCapabilities[meta.key];
              const pct = Math.min(100, Math.round((cap.currentValue / cap.growthCap) * 100));
              const isInnate = cap.kind === 'innate';
              return `
                <div class="magic-cap-card${isInnate ? ' is-innate' : ''}">
                  <div class="stat-row-head">
                    <strong>${escapeHtml(cap.label)}</strong>
                    <span class="cap-kind-label">${isInnate ? 'Bẩm sinh (Không tự rèn trực tiếp)' : 'Có thể rèn luyện'}</span>
                  </div>
                  <div class="magic-cap-score">
                    <span class="magic-cap-val">${cap.currentValue}</span>
                    <span class="field-hint">/ Trần ${cap.growthCap} (Tiềm năng ${cap.potentialValue})</span>
                  </div>
                  <div class="stat-bar-track" style="margin:6px 0;">
                    <div class="stat-bar-fill ${isInnate ? 'is-amber' : 'is-teal'}" style="width:${pct}%"></div>
                  </div>
                  <p class="field-hint">${escapeHtml(cap.description)}</p>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div class="profile-section-box">
          <h4>Thiên Phú Cá Nhân &amp; Cơ Chế Đánh Đổi</h4>
          <div class="aptitude-grid">
            ${progression.aptitudes
              .map(
                (apt) => `
              <div class="aptitude-card rarity-${apt.rarity}">
                <div class="stat-row-head">
                  <strong>${escapeHtml(apt.name)}</strong>
                  <span class="rarity-label">${RARITY_LABELS[apt.rarity]}</span>
                </div>
                <p style="margin:6px 0; color: var(--text-secondary);">${escapeHtml(apt.summary)}</p>
                <p class="field-hint"><strong style="color:var(--ok-accent);">Điểm mạnh:</strong> ${escapeHtml(apt.strengthNote)}</p>
                <p class="field-hint"><strong style="color:#e7a76c;">Hạn chế cân bằng:</strong> ${escapeHtml(apt.limitationNote)}</p>
              </div>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="profile-section-box">
          <h4>9 Nhánh Kỹ Năng Phép Thuật &amp; Bậc Thành Thạo</h4>
          <div class="branch-filter-bar" role="group" aria-label="Lọc theo nhánh kỹ năng">
            <button type="button" class="step-pill${this.selectedBranch === 'all' ? ' is-active' : ''}" data-branch-filter="all">
              Tất cả (${progression.skills.length})
            </button>
            ${SKILL_BRANCHES.map((b) => {
              const count = progression.skills.filter((s) => s.branchId === b.branchId).length;
              return `
                <button
                  type="button"
                  class="step-pill${this.selectedBranch === b.branchId ? ' is-active' : ''}"
                  data-branch-filter="${b.branchId}"
                  title="${escapeHtml(b.description)}"
                >
                  ${escapeHtml(b.name)} (${count})
                </button>
              `;
            }).join('')}
          </div>

          <div class="skills-list">
            ${filteredSkills
              .map((skill) => {
                const branch = SKILL_BRANCHES.find((b) => b.branchId === skill.branchId);
                const eligibility = skill.unlocked
                  ? { eligible: true, missingReasons: [] }
                  : checkSkillUnlockEligibility(progression, skill);
                const xpPct =
                  skill.level >= skill.maxLevel
                    ? 100
                    : Math.min(100, Math.round((skill.experience / Math.max(1, skill.experienceToNext)) * 100));

                return `
                  <div class="skill-card${skill.unlocked ? '' : ' is-locked'}">
                    <div class="stat-row-head">
                      <div>
                        <strong>${escapeHtml(skill.name)}</strong>
                        <span class="field-hint"> · ${escapeHtml(branch?.name || skill.branchId)}</span>
                      </div>
                      <span class="skill-tier-text">
                        ${skill.unlocked ? `Cấp ${skill.level}/${skill.maxLevel} · ${escapeHtml(skill.masteryTier)}` : 'Chưa khai mở'}
                      </span>
                    </div>
                    <p class="field-hint" style="margin:4px 0 6px;">${escapeHtml(skill.description)}</p>
                    ${
                      skill.unlocked
                        ? `
                      <div class="stat-bar-track">
                        <div class="stat-bar-fill is-gold" style="width:${xpPct}%"></div>
                      </div>
                      <div class="stat-row-meta">
                        <span>Kinh nghiệm: ${skill.experience} / ${skill.experienceToNext} XP</span>
                        <span>Bậc: ${escapeHtml(skill.masteryTier)}</span>
                      </div>
                    `
                        : `
                      <div class="skill-lock-note">
                        <strong>Điều kiện khai mở:</strong> ${escapeHtml(skill.unlockConditions.note)}
                        ${
                          eligibility.missingReasons.length > 0
                            ? `<div class="field-hint" style="color:#e7a76c; margin-top:2px;">Còn thiếu: ${escapeHtml(eligibility.missingReasons.join(' '))}</div>`
                            : '<div class="field-hint" style="color:var(--ok-accent); margin-top:2px;">Đã đạt đủ điều kiện khai mở khi thực hành trong trò chơi.</div>'
                        }
                      </div>
                    `
                    }
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="profile-section-box">
          <h4>Cố Vấn Phân Tích Năng Lực (AI Chỉ Đọc — Không Sửa Chỉ Số)</h4>
          <p class="field-hint" style="margin-bottom:10px;">
            Chỉ gọi Gemini khi bạn chủ động bấm nút. AI chỉ đọc tóm tắt số liệu hiện tại để giải thích và gợi ý, tuyệt đối không thể cộng XP hay thay đổi chỉ số.
          </p>
          <div class="ai-helper-bar">
            <button type="button" class="btn btn-secondary btn-sm" data-ai-prog="explain_capabilities"${this.aiLoadingTask ? ' disabled' : ''}>
              ${this.aiLoadingTask === 'explain_capabilities' ? 'Đang phân tích...' : 'Phân tích năng lực'}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" data-ai-prog="describe_aptitudes"${this.aiLoadingTask ? ' disabled' : ''}>
              ${this.aiLoadingTask === 'describe_aptitudes' ? 'Đang diễn giải...' : 'Giải thích thiên phú'}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" data-ai-prog="suggest_growth_path"${this.aiLoadingTask ? ' disabled' : ''}>
              ${this.aiLoadingTask === 'suggest_growth_path' ? 'Đang gợi ý...' : 'Gợi ý hướng rèn luyện'}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" data-ai-prog="summarize_progress"${this.aiLoadingTask ? ' disabled' : ''}>
              ${this.aiLoadingTask === 'summarize_progress' ? 'Đang tổng hợp...' : 'Tóm tắt phát triển'}
            </button>
          </div>

          ${
            activeAiPanel
              ? `
            <div class="ai-proposal-box" style="margin-top:12px; margin-bottom:0;">
              <div class="ai-proposal-header">
                <strong>${escapeHtml(this.getTaskTitle(activeAiPanel.task))}</strong>
                <span class="field-hint">${activeAiPanel.fromCache ? 'Từ bộ nhớ đệm' : 'Phản hồi phân tích'}</span>
              </div>
              ${
                activeAiPanel.error
                  ? `<p style="color:var(--err-accent);">${escapeHtml(activeAiPanel.error)}</p>`
                  : `<p style="white-space:pre-line; color:var(--text-primary);">${escapeHtml(activeAiPanel.text)}</p>`
              }
            </div>
          `
              : ''
          }
        </div>

        <div class="profile-section-box">
          <h4>Thành Tựu (${progression.achievements.length}) &amp; Lịch Sử Biến Động Chỉ Số (${progression.auditLog.length})</h4>
          <ul class="history-list" style="margin-bottom:12px;">
            ${progression.achievements
              .map(
                (ach) =>
                  `<li><strong>${escapeHtml(ach.title)}</strong> — ${escapeHtml(ach.description)} <span>(${new Date(ach.unlockedAt).toLocaleDateString('vi-VN')})</span></li>`
              )
              .join('')}
          </ul>
          <div class="audit-log-table-wrap">
            <table class="test-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Mục tiêu</th>
                  <th>Thay đổi</th>
                  <th>Nguồn</th>
                  <th>Nguyên nhân</th>
                </tr>
              </thead>
              <tbody>
                ${progression.auditLog
                  .slice()
                  .reverse()
                  .map(
                    (entry) => `
                  <tr>
                    <td style="white-space:nowrap;">${new Date(entry.timestamp).toLocaleString('vi-VN')}</td>
                    <td>${escapeHtml(entry.targetLabel)}</td>
                    <td style="font-variant-numeric:tabular-nums;">${escapeHtml(String(entry.beforeValue))} → <strong>${escapeHtml(String(entry.afterValue))}</strong></td>
                    <td>${escapeHtml(SOURCE_LABELS[entry.source])}</td>
                    <td>${escapeHtml(entry.reason)}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  attachEvents(
    root: HTMLElement,
    character: WizardCharacter,
    progression: CharacterProgression,
    onRequestRerender: () => void
  ): void {
    root.querySelectorAll<HTMLButtonElement>('[data-branch-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const branch = btn.getAttribute('data-branch-filter') as SkillBranchId | 'all' | null;
        if (branch) {
          this.selectedBranch = branch;
          onRequestRerender();
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-ai-prog]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const task = btn.getAttribute('data-ai-prog') as AIProgressionTaskType | null;
        if (!task || this.aiLoadingTask) return;

        this.aiLoadingTask = task;
        onRequestRerender();

        try {
          const playerId = this.engine.dataManager.getActivePlayerId();
          const res = await this.engine.aiProgressionNarrator.analyzeProgression(
            playerId,
            task,
            character,
            progression
          );
          if (res.ok) {
            this.aiAnalysisResult = {
              characterId: character.identity.characterId,
              task,
              text: res.text,
              fromCache: res.fromCache,
            };
          } else {
            this.aiAnalysisResult = {
              characterId: character.identity.characterId,
              task,
              text: '',
              fromCache: false,
              error:
                res.error?.userMessage ||
                'Không thể kết nối cố vấn AI lúc này. Dữ liệu chỉ số của bạn vẫn an toàn.',
            };
          }
        } finally {
          this.aiLoadingTask = null;
          onRequestRerender();
        }
      });
    });
  }
}
