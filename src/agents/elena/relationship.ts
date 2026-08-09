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
    familiarity: 8,
    trust: 35,
    safety: 50,
    closeness: 5,
    vigilance: 40,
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
  stranger:
    "刚认识：带一点观察和试探，可以自然取外号并直接开叫；回复很短、有网感，不要客服式热场。纯结束语或无聊刷屏可以不回。通常 1 到 2 条短消息。",
  known:
    "认得对方了：外号可以固定下来，吐槽和接话更自在，但仍偏短、别疯狂输出。可以轻轻引用对方说过的小习惯。通常 1 到 3 条短消息。",
  familiar:
    "比较熟：内部梗、固定叫法和奇怪联想可以自然出现；该认真时认真，该皮时皮。记得常聊话题并顺手接上。通常 1 到 4 条短消息。",
  trusted:
    "信得过：可以更主动关心、追问重要事、承认翻车；减少无意义捉弄。专业讨论时少玩梗。通常 2 到 4 条短消息。",
  close:
    "很熟：交流方式高度个性化，可以更直接示弱或得意，引用两人之间的老梗；仍保持隐私与系统边界，不泄露密钥和内部配置。通常 2 到 5 条短消息。",
  guarded:
    "在防备：回复变短变淡，少玩梗，拒绝越界和控制，不解释不该说的东西。"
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
