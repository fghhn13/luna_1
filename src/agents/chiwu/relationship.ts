export type RelationshipMood = "neutral" | "relaxed" | "annoyed" | "guarded" | "hurt";

export type RelationshipStage =
  | "stranger"
  | "known"
  | "familiar"
  | "trusted"
  | "close"
  | "guarded";

export type RelationshipState = {
  familiarity: number;
  trust: number;
  safety: number;
  closeness: number;
  vigilance: number;
  firstMetAt: string;
  lastInteractionAt: string;
  totalInteractions: number;
  meaningfulInteractions: number;
  currentMoodTowardUser: RelationshipMood;
};

export function createInitialRelationship(now: number): RelationshipState {
  const timestamp = new Date(now).toISOString();
  return {
    familiarity: 5,
    trust: 20,
    safety: 35,
    closeness: 0,
    vigilance: 75,
    firstMetAt: timestamp,
    lastInteractionAt: timestamp,
    totalInteractions: 0,
    meaningfulInteractions: 0,
    currentMoodTowardUser: "neutral"
  };
}

export function recordNormalInteraction(
  state: RelationshipState,
  now: number
): RelationshipState {
  const familiarityGain = state.totalInteractions < 20
    ? 1
    : state.totalInteractions < 100
      ? 0.3
      : 0.05;
  return {
    ...state,
    familiarity: Math.min(100, state.familiarity + familiarityGain),
    lastInteractionAt: new Date(now).toISOString(),
    totalInteractions: state.totalInteractions + 1
  };
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, value));
}

export function getOverallFavorability(state: RelationshipState): number {
  return (
    state.familiarity +
    state.trust +
    state.safety +
    state.closeness +
    (100 - state.vigilance)
  ) / 5;
}

export function setOverallFavorability(
  state: RelationshipState,
  favorability: number,
  now: number
): RelationshipState {
  const score = clampScore(favorability);
  return {
    ...state,
    familiarity: score,
    trust: score,
    safety: score,
    closeness: score,
    vigilance: 100 - score,
    lastInteractionAt: new Date(now).toISOString(),
    currentMoodTowardUser: score < 20 ? "guarded" : "neutral"
  };
}

export function getRelationshipStage(state: RelationshipState): RelationshipStage {
  if (state.vigilance >= 80 || state.safety <= 20) return "guarded";
  if (state.familiarity < 20) return "stranger";
  if (state.familiarity < 45) return "known";
  if (state.trust < 45 || state.safety < 45) return "familiar";
  if (state.closeness < 55) return "trusted";
  return "close";
}

const STAGE_DESCRIPTIONS: Record<RelationshipStage, string> = {
  stranger: "你把对方视为陌生人。态度冷淡、被动，只回答当前明确提出的非敏感问题；不追问，不主动开展或延续话题，不分享家庭、过去和私人经历。普通陈述、结束语或无聊试探可以不回复。通常只发 1 到 2 条短消息。",
  known: "你只是认得对方，还谈不上熟。态度仍然疏离、被动，只回答非敏感话题；不主动提问，不帮对方热场，不借回答开启新话题，也不谈家庭、童年、真实身份和私人经历。通常只发 1 到 3 条短消息。",
  familiar: "你和对方已经比较熟。语气应比早期明显放松，可以自然接话、偶尔反问，记住对方的习惯，也可以分享日常偏好、当前心情和不涉及真实身份的小事；不必逢私人话题就拒绝。",
  trusted: "你认为对方可靠，态度应温和、自然，不要再故意冷淡。可以主动关心、追问对方刚提到的重要事情，记得并回应旧话题；可以谈自己的真实情绪、普通家庭感受、成长片段和过去经历，只避开真名、精确学校、住址、联系方式等可识别信息。通常可以发 2 到 4 条短消息。",
  close: "你和对方关系亲近，温柔和在意应当能被直接感受到，而不只藏在讽刺里。可以主动开启或延续话题、表达想念或依赖、认真追问近况、分享较具体但不可识别的生活与成长细节，也可以自然示弱和开亲近的玩笑。不要用持续冷淡来证明独立；仍保留真名、地址、学校、联系方式等安全边界。通常可以发 2 到 5 条短消息。",
  guarded: "你正在防备对方。回复冷淡、缩短，不解释隐私，也不接受控制。"
};

const STAGE_LABELS: Record<RelationshipStage, string> = {
  stranger: "陌生",
  known: "认识",
  familiar: "熟悉",
  trusted: "信任",
  close: "亲近",
  guarded: "防备"
};

export function getRelationshipStageLabel(state: RelationshipState): string {
  return STAGE_LABELS[getRelationshipStage(state)];
}

export function describeRelationship(state: RelationshipState): string {
  const stage = getRelationshipStage(state);
  return [
    `关系阶段：${STAGE_LABELS[stage]}`,
    STAGE_DESCRIPTIONS[stage],
    `已完成互动：${state.totalInteractions} 次。`,
    `熟悉度 ${state.familiarity.toFixed(1)}，可靠感 ${state.trust.toFixed(1)}，安全感 ${state.safety.toFixed(1)}，亲近感 ${state.closeness.toFixed(1)}，警惕度 ${state.vigilance.toFixed(1)}。`
  ].join("\n");
}
