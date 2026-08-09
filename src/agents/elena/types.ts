export type ElenaTextContent = {
  type: "text";
  text: string;
};

export type ElenaImageUrlContent = {
  type: "image_url";
  image_url: {
    url: string;
  };
};

export type ElenaContentPart = ElenaTextContent | ElenaImageUrlContent;

export type ElenaMessage = {
  role: "system" | "user" | "assistant";
  content: string | ElenaContentPart[];
};

export interface ElenaClient {
  complete(messages: ElenaMessage[]): Promise<string>;
}

export function buildElenaUserContent(
  text: string,
  images: string[] = []
): string | ElenaContentPart[] {
  if (images.length === 0) return text;
  return [
    { type: "text", text: text || "（用户发来了图片/表情）请查看并按 Elena 的语气简短回应。" },
    ...images.map((url) => ({
      type: "image_url" as const,
      image_url: { url }
    }))
  ];
}
