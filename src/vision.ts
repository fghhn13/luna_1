const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;

function guessMimeType(url: string, contentType?: string | null): string {
  const header = contentType?.split(";")[0]?.trim().toLowerCase();
  if (header?.startsWith("image/")) return header;
  const lower = url.toLowerCase();
  if (lower.includes(".png")) return "image/png";
  if (lower.includes(".webp")) return "image/webp";
  if (lower.includes(".gif")) return "image/gif";
  return "image/jpeg";
}

export async function resolveImageForVision(
  url: string,
  options: {
    enabled: boolean;
    timeoutMs: number;
    maxBytes?: number;
  }
): Promise<string | undefined> {
  if (!options.enabled) return url;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return url;
    const buffer = Buffer.from(await response.arrayBuffer());
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    if (buffer.byteLength === 0 || buffer.byteLength > maxBytes) return url;
    const mime = guessMimeType(url, response.headers.get("content-type"));
    return `data:${mime};base64,${buffer.toString("base64")}`;
  } catch {
    return url;
  } finally {
    clearTimeout(timeout);
  }
}

export async function resolveImagesForVision(
  urls: string[],
  options: {
    enabled: boolean;
    timeoutMs: number;
    maxImages: number;
    maxBytes?: number;
  }
): Promise<string[]> {
  const limited = urls.slice(0, options.maxImages);
  const resolved: string[] = [];
  for (const url of limited) {
    const value = await resolveImageForVision(url, options);
    if (value) resolved.push(value);
  }
  return resolved;
}
