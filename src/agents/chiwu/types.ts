export type ChiwuMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export interface ChiwuClient {
  complete(messages: ChiwuMessage[]): Promise<string>;
}
