export interface OneBotMessageSegment {
  type: string;
  data: Record<string, unknown>;
}

export interface OneBotMessageEvent {
  post_type: "message";
  message_type: "private" | "group";
  sub_type?: string;
  self_id: string | number;
  user_id: string | number;
  group_id?: string | number;
  message_id: string | number;
  raw_message?: string;
  message: string | OneBotMessageSegment[];
}

export interface AgentRequest {
  text: string;
  sessionId: string;
  userId: string;
  groupId?: string;
  /** HTTPS or data-URL images for vision-capable adapters. */
  images?: string[];
}

export interface AgentReplyMessage {
  text: string;
  delayBeforeMs: number;
}

export interface AgentReplyPlan {
  kind: "message_plan";
  skipped: boolean;
  messages: AgentReplyMessage[];
}

export type AgentReply = string | AgentReplyPlan;

export interface AgentAdapter {
  reply(request: AgentRequest): Promise<AgentReply>;
}
