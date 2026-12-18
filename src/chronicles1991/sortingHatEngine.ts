import type { AIManager } from '../ai/aiManager';
import type { HallPastLifeRecord } from '../pastLives/hallOfPastLivesStore';
import type { APIKeyManager } from '../storage/apiKeyManager';
import {
  HOUSE_LABELS_VI,
  type ChroniclesStudentProfile,
  type HogwartsHouseId,
  type SortingCeremonyResult,
  type SortingMonologueBeats,
  type SortingQuestion,
  type SortingQuestionOption,
} from '../types/chronicles1991';
import { SORTING_QUESTIONS_1991 } from './canon1991Catalog';

const HOUSES: HogwartsHouseId[] = ['gryffindor', 'slytherin', 'ravenclaw', 'hufflepuff'];

const HOUSE_AXIS_BONUS_KEY: Record<HogwartsHouseId, keyof ChroniclesStudentProfile['personalityAxes']> = {
  gryffindor: 'courage',
  slytherin: 'ambition',
  ravenclaw: 'curiosity',
  hufflepuff: 'loyalty',
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export interface SortingEvaluationInput {
  questions?: SortingQuestion[];
  answers: Record<string, string>;
  student: ChroniclesStudentProfile;
  pastLives?: HallPastLifeRecord[];
}

export interface SortingPolishDeps {
  aiManager?: AIManager;
  apiKeyManager?: APIKeyManager;
  playerId: string;
  allowAICall?: boolean;
}

function getHouseLeadFromOption(opt: SortingQuestionOption): HogwartsHouseId {
  let best: HogwartsHouseId = 'gryffindor';
  let bestW = -Infinity;
  for (const h of HOUSES) {
    if (opt.weights[h] > bestW) {
      bestW = opt.weights[h];
      best = h;
    }
  }
  return best;
}

/**
 * Bộ máy chấm điểm phân loại đa trục cục bộ (gọn nhẹ, tức thì, 0 AI calls).
 * - Không cho người chơi tự bấm chọn Nhà; Mũ tự phân tích động cơ, đánh đổi,
 *   lựa chọn bản lề và sự nhất quán xuyên suốt chuỗi tình huống.
 */
export function evaluateSortingPsychology(
  input: SortingEvaluationInput
): { ok: true; result: SortingCeremonyResult } | { ok: false; error: string } {
  const questions = input.questions ?? SORTING_QUESTIONS_1991;
  const answers = input.answers;

  if (Object.keys(answers).length < questions.length) {
    return {
      ok: false,
      error: `Cần hoàn thành đầy đủ ${questions.length} tình huống phân loại trước khi đội Chiếc Mũ Phân Loại.`,
    };
  }

  const weightedScores: Record<HogwartsHouseId, number> = {
    gryffindor: 0,
    slytherin: 0,
    ravenclaw: 0,
    hufflepuff: 0,
  };
  const pivotalScores: Record<HogwartsHouseId, number> = {
    gryffindor: 0,
    slytherin: 0,
    ravenclaw: 0,
    hufflepuff: 0,
  };
  const leadCounts: Record<HogwartsHouseId, number> = {
    gryffindor: 0,
    slytherin: 0,
    ravenclaw: 0,
    hufflepuff: 0,
  };

  const chosenLeads: HogwartsHouseId[] = [];
  const chosenOptions: Array<{ q: SortingQuestion; opt: SortingQuestionOption; lead: HogwartsHouseId }> = [];

  for (const q of questions) {
    const pickedId = answers[q.questionId];
    const opt = q.options.find((o) => o.optionId === pickedId);
    if (!opt) {
      return {
        ok: false,
        error: `Phản hồi cho tình huống "${q.dimension}" không hợp lệ.`,
      };
    }

    const mult = q.weightMultiplier ?? 1;
    const isPivotal = Boolean(q.isPivotal);
    const lead = getHouseLeadFromOption(opt);
    leadCounts[lead] += 1;
    chosenLeads.push(lead);
    chosenOptions.push({ q, opt, lead });

    for (const h of HOUSES) {
      const add = opt.weights[h] * mult;
      weightedScores[h] += add;
      if (isPivotal) {
        pivotalScores[h] += add;
      }
    }
  }

  // Cộng điểm phụ rất nhỏ (0..1.2) từ trục tính cách nền của nhân vật để giải quyết đồng điểm hiếm
  const baselineTieNudge: Record<HogwartsHouseId, number> = {
    gryffindor: ((input.student.personalityAxes.courage ?? 50) / 100) * 1.2,
    slytherin: ((input.student.personalityAxes.ambition ?? 50) / 100) * 1.2,
    ravenclaw: ((input.student.personalityAxes.curiosity ?? 50) / 100) * 1.2,
    hufflepuff: ((input.student.personalityAxes.loyalty ?? 50) / 100) * 1.2,
  };

  const houseScores: Record<HogwartsHouseId, number> = {
    gryffindor: round1(weightedScores.gryffindor),
    slytherin: round1(weightedScores.slytherin),
    ravenclaw: round1(weightedScores.ravenclaw),
    hufflepuff: round1(weightedScores.hufflepuff),
  };

  // Đếm mức độ nhất quán qua việc chuyển đổi thiên hướng giữa các tình huống
  let switches = 0;
  for (let i = 1; i < chosenLeads.length; i++) {
    if (chosenLeads[i] !== chosenLeads[i - 1]) switches += 1;
  }
  const maxLeadCount = Math.max(...HOUSES.map((h) => leadCounts[h]));
  const consistencyScore = Math.max(
    15,
    Math.min(100, Math.round((maxLeadCount / questions.length) * 100))
  );

  // Xếp hạng ban đầu theo tổng điểm có trọng số
  const ranked = [...HOUSES].sort((a, b) => weightedScores[b] - weightedScores[a]);
  const top1 = ranked[0];
  const top2 = ranked[1];
  const topScore = weightedScores[top1];
  const margin = round1(topScore - weightedScores[top2]);

  // Phát hiện giằng co / đa thiên hướng: khoảng cách sát <= 3.5 điểm hoặc dao động qua >= 5 lần đổi hướng
  const hesitationHouses = ranked.filter((h) => topScore - weightedScores[h] <= 3.5);
  const hesitationFlag = margin <= 3.5 || switches >= 5;
  const secondaryHouse: HogwartsHouseId | null =
    weightedScores[top2] > 0 ? top2 : null;

  let assignedHouse: HogwartsHouseId = top1;
  let mode: SortingCeremonyResult['mode'] = 'standard_sorting';
  let tieBreakerNote: string | null = null;

  // Nếu có thế cân bằng hoặc khoảng cách sát giữa top1 & top2 -> giải quyết bằng lựa chọn bản lề cuối chuỗi + nhất quán
  if (margin <= 3.5 && top2 !== top1) {
    mode = 'tie_breaker_sorting';
    const piv1 = pivotalScores[top1];
    const piv2 = pivotalScores[top2];
    const lastChoice = chosenOptions[chosenOptions.length - 1];

    if (Math.abs(piv1 - piv2) >= 0.5) {
      assignedHouse = piv1 >= piv2 ? top1 : top2;
      tieBreakerNote = `Giằng co sát (${round1(weightedScores[top1])} vs ${round1(weightedScores[top2])} điểm) được phân định qua các tình huống bản lề cuối chuỗi nghiêng về ${HOUSE_LABELS_VI[assignedHouse].name}.`;
    } else if (leadCounts[top1] !== leadCounts[top2]) {
      assignedHouse = leadCounts[top1] > leadCounts[top2] ? top1 : top2;
      tieBreakerNote = `Xét độ nhất quán xuyên suốt ${questions.length} lựa chọn (${leadCounts[assignedHouse]}/${questions.length} tình huống nghiêng về ${HOUSE_LABELS_VI[assignedHouse].name}).`;
    } else if (lastChoice && (lastChoice.lead === top1 || lastChoice.lead === top2)) {
      assignedHouse = lastChoice.lead;
      tieBreakerNote = `Phản ứng cuối cùng dưới áp lực tại tình huống bản lề đã ngả cán cân sang ${HOUSE_LABELS_VI[assignedHouse].name}.`;
    } else {
      assignedHouse =
        weightedScores[top1] + baselineTieNudge[top1] >=
        weightedScores[top2] + baselineTieNudge[top2]
          ? top1
          : top2;
      tieBreakerNote = `Phân định tinh tế dựa trên trục tâm thế cốt lõi (${HOUSE_AXIS_BONUS_KEY[assignedHouse]}) nghiêng về ${HOUSE_LABELS_VI[assignedHouse].name}.`;
    }
  }

  // Tính phân bố phần trăm (tổng đúng 100%)
  const totalSum = Math.max(
    1,
    HOUSES.reduce((acc, h) => acc + houseScores[h], 0)
  );
  const rawPct = HOUSES.map((h) => ({
    h,
    val: Math.round((houseScores[h] / totalSum) * 100),
  }));
  const pctSum = rawPct.reduce((s, x) => s + x.val, 0);
  if (pctSum !== 100) {
    const target = rawPct.find((x) => x.h === assignedHouse) ?? rawPct[0];
    target.val = Math.max(0, target.val + (100 - pctSum));
  }
  const housePercentages: Record<HogwartsHouseId, number> = {
    gryffindor: rawPct.find((x) => x.h === 'gryffindor')?.val ?? 25,
    slytherin: rawPct.find((x) => x.h === 'slytherin')?.val ?? 25,
    ravenclaw: rawPct.find((x) => x.h === 'ravenclaw')?.val ?? 25,
    hufflepuff: rawPct.find((x) => x.h === 'hufflepuff')?.val ?? 25,
  };

  // Trích xuất các đặc điểm tâm lý nổi bật từ câu trả lời thực tế
  const traitSet = new Set<string>();
  const priorityOptions = chosenOptions.filter(
    (entry) => entry.lead === assignedHouse || entry.q.isPivotal
  );
  for (const entry of [...priorityOptions, ...chosenOptions]) {
    if (entry.opt.traitNote) {
      traitSet.add(entry.opt.traitNote);
    }
    if (traitSet.size >= 4) break;
  }
  const dominantTraits = Array.from(traitSet).slice(0, 4);

  const assignedMeta = HOUSE_LABELS_VI[assignedHouse];
  const secondaryMeta = secondaryHouse ? HOUSE_LABELS_VI[secondaryHouse] : null;

  // Dư âm tinh tế từ Sổ Lưu Niệm Tiền Kiếp (CHỈ gợi mở không khí, KHÔNG ép Nhà)
  const latestPastLife = input.pastLives && input.pastLives.length > 0 ? input.pastLives[0] : null;
  const pastLivesEcho = latestPastLife
    ? `Trong làn sương ký ức xa xăm từng thoáng qua cái tên ${latestPastLife.name} (${latestPastLife.house}), nhưng ta không để quá khứ trói buộc bước chân hôm nay của con.`
    : null;

  const reasoningSummary =
    hesitationFlag && secondaryHouse && secondaryMeta && secondaryHouse !== assignedHouse
      ? `Dù tâm trí thể hiện sự giằng co đáng kể với ${secondaryMeta.name} (${housePercentages[secondaryHouse]}%), các lựa chọn đánh đổi bản lề và động cơ sâu xa cho thấy ${input.student.firstName} thuộc về ${assignedMeta.name} (${housePercentages[assignedHouse]}%): ${dominantTraits.slice(0, 2).join(', ').toLowerCase()}.`
      : `Xuyên suốt ${questions.length} phép thử đánh đổi (độ nhất quán ${consistencyScore}%), ${input.student.firstName} thể hiện rõ bản chất ${assignedMeta.name} (${housePercentages[assignedHouse]}%): ${dominantTraits.slice(0, 2).join(', ').toLowerCase()}.`;

  const monologueBeats = buildDeterministicThreeBeatMonologue({
    studentName: input.student.firstName,
    assignedHouse,
    secondaryHouse,
    hesitationFlag,
    consistencyScore,
    dominantTraits,
    tieBreakerNote,
    pastLivesEcho,
    pivotalChoiceText:
      chosenOptions[chosenOptions.length - 1]?.opt.psychologicalAxis ??
      assignedMeta.motto,
  });

  const hatMonologue = `${monologueBeats.beat1Listen}\n\n${monologueBeats.beat2Conflict}\n\n${monologueBeats.beat3Verdict}`;

  return {
    ok: true,
    result: {
      completedAt: new Date().toISOString(),
      mode,
      scores: { ...houseScores },
      houseScores,
      housePercentages,
      hesitationHouses: hesitationHouses.length > 0 ? hesitationHouses : [assignedHouse],
      secondaryHouse,
      hesitationFlag,
      consistencyScore,
      dominantTraits,
      reasoningSummary,
      tieBreakerNote,
      pastLivesEcho,
      monologueBeats,
      hatMonologue,
      assignedHouse,
      confirmedImmutable: true,
      locked: true,
    },
  };
}

function buildDeterministicThreeBeatMonologue(params: {
  studentName: string;
  assignedHouse: HogwartsHouseId;
  secondaryHouse: HogwartsHouseId | null;
  hesitationFlag: boolean;
  consistencyScore: number;
  dominantTraits: string[];
  tieBreakerNote: string | null;
  pastLivesEcho: string | null;
  pivotalChoiceText: string;
}): SortingMonologueBeats {
  const assignedMeta = HOUSE_LABELS_VI[params.assignedHouse];
  const secondaryMeta =
    params.secondaryHouse && params.secondaryHouse !== params.assignedHouse
      ? HOUSE_LABELS_VI[params.secondaryHouse]
      : null;

  const beat1Listen =
    `“Hmm... đừng vội nín thở, ${params.studentName}. Ta đang lắng nghe nhịp đập thật sự phía sau lớp vỏ điềm tĩnh kia. ` +
    `${params.pastLivesEcho ? `${params.pastLivesEcho} ` : ''}` +
    `Điều ta thấy đầu tiên không phải điều con muốn người khác nghe, mà là bản năng khiến con không lùi bước: ${params.dominantTraits[0]?.toLowerCase() ?? assignedMeta.motto.toLowerCase()}.”`;

  const beat2Conflict =
    params.hesitationFlag && secondaryMeta
      ? `“Thú vị thay... trong đầu con đang có sự giằng co rất thật! Một nửa tâm trí con nghiêng về khí chất ${secondaryMeta.name} (${params.dominantTraits[2]?.toLowerCase() ?? secondaryMeta.motto.toLowerCase()}), nhưng khi đặt lên bàn cân phải trả giá ở những khoảnh khắc bản lề (${params.pivotalChoiceText.toLowerCase()}), bản chất ${assignedMeta.name} mới là thứ giữ tay đũa của con vững vàng. ${params.tieBreakerNote ?? ''}”`.trim()
      : `“Hiếm thấy một tâm trí trẻ nào lại giữ được mạch nhất quán rõ ràng đến vậy (${params.consistencyScore}%). Dù giữa chừng con vẫn cân nhắc thiệt hơn và bảo vệ những gì mình coi trọng${secondaryMeta ? ` không kém gì tố chất ${secondaryMeta.name}` : ''}, động cơ cốt lõi của con chưa từng lệch hướng khỏi ${assignedMeta.motto.toLowerCase()}.”`;

  const beat3Verdict = `“Không còn gì phải nghi ngờ nữa! Nơi con thuộc về, nơi tôi luyện con trọn vẹn nhất suốt bảy năm tại Hogwarts chính là... ${assignedMeta.name.toUpperCase()}!”`;

  return {
    beat1Listen,
    beat2Conflict,
    beat3Verdict,
    polishedByAI: false,
  };
}

/**
 * Trau chuốt câu chữ 3 nhịp độc thoại bằng Gemini (CHỈ khi người chơi bật AI và đã chốt sẵn nhà).
 * Nếu AI tắt, thiếu key, lỗi mạng, hết quota hoặc trả về kết quả lệch Nhà đã chốt -> fallback ngay bản cục bộ.
 */
export async function polishSortingMonologueWithAI(
  lockedResult: SortingCeremonyResult,
  student: ChroniclesStudentProfile,
  deps: SortingPolishDeps
): Promise<SortingMonologueBeats> {
  const baseBeats = lockedResult.monologueBeats;
  if (!deps.allowAICall || !deps.aiManager || !deps.apiKeyManager) {
    return baseBeats;
  }
  if (!deps.apiKeyManager.loadApiKey()) {
    return baseBeats;
  }

  const assignedMeta = HOUSE_LABELS_VI[lockedResult.assignedHouse];
  const secondaryMeta = lockedResult.secondaryHouse
    ? HOUSE_LABELS_VI[lockedResult.secondaryHouse]
    : null;

  try {
    const res = await deps.aiManager.execute({
      taskType: 'standard_ai',
      playerId: deps.playerId,
      maxOutputTokens: 420,
      prompt: [
        `Bạn là giọng nói của Chiếc Mũ Phân Loại tại Đại Sảnh Đường Hogwarts năm 1991.`,
        `NHIỆM VỤ: Chỉ trau chuốt lại văn phong 3 nhịp độc thoại tiếng Việt dưới đây sao cho giàu không khí thế giới phù thủy nhưng TUYỆT ĐỐI KHÔNG được thay đổi kết luận Nhà đã khóa.`,
        `Học sinh: ${student.firstName}.`,
        `NHÀ ĐÃ KHÓA BẤT BIẾN (assignedHouse): ${assignedMeta.name}.`,
        `Nhà giằng co phụ (secondaryHouse): ${secondaryMeta ? secondaryMeta.name : 'Không đáng kể'} (hesitationFlag=${lockedResult.hesitationFlag}).`,
        `Đặc điểm tâm lý nổi bật: ${lockedResult.dominantTraits.join('; ')}.`,
        `Cơ sở phân loại đã chốt: ${lockedResult.reasoningSummary}`,
        `YÊU CẦU ĐỊNH DẠNG JSON THUẦN (không markdown): {"beat1":"...","beat2":"...","beat3":"..."}`,
        `BẮT BUỘC: "beat3" phải xướng tên chính xác "${assignedMeta.name.toUpperCase()}!" ở cuối và KHÔNG được nhắc tới bất kỳ tên Nhà nào khác như là kết quả cuối cùng.`,
      ].join('\n'),
    });

    if (!res.ok || !res.text.trim()) {
      return baseBeats;
    }

    const jsonMatch = res.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return baseBeats;
    const parsed = JSON.parse(jsonMatch[0]) as {
      beat1?: unknown;
      beat2?: unknown;
      beat3?: unknown;
    };

    const b1 = typeof parsed.beat1 === 'string' ? parsed.beat1.trim() : '';
    const b2 = typeof parsed.beat2 === 'string' ? parsed.beat2.trim() : '';
    const b3 = typeof parsed.beat3 === 'string' ? parsed.beat3.trim() : '';

    if (b1.length < 20 || b2.length < 20 || b3.length < 15) {
      return baseBeats;
    }

    // Chốt chặn an toàn tuyệt đối: Beat 3 BẮT BUỘC phải chứa đúng tên Nhà đã khóa, không được nhắc nhà khác làm phán quyết
    const otherHouses = HOUSES.filter((h) => h !== lockedResult.assignedHouse).map(
      (h) => HOUSE_LABELS_VI[h].name.toLowerCase()
    );
    const b3Lower = b3.toLowerCase();
    if (
      !b3Lower.includes(assignedMeta.name.toLowerCase()) ||
      otherHouses.some((oh) => b3Lower.includes(oh))
    ) {
      return baseBeats;
    }

    return {
      beat1Listen: b1.slice(0, 500),
      beat2Conflict: b2.slice(0, 600),
      beat3Verdict: b3.slice(0, 320),
      polishedByAI: true,
    };
  } catch {
    return baseBeats;
  }
}
