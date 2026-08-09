import dotenv from "dotenv";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import pino from "pino";
import { WebSocket, WebSocketServer } from "ws";
import { createAgent } from "./agent.js";
import { loadConfig } from "./config.js";
import { authorize, extractMessageContent } from "./policy.js";
import { splitReply } from "./message.js";
import { combineBufferedTexts, SessionMessageBuffer } from "./session-message-buffer.js";
import type { OneBotMessageEvent } from "./types.js";
import { resolveImagesForVision } from "./vision.js";

dotenv.config({ path: [".env", ".env.agent"], quiet: true });
const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL });
const agent = createAgent(config, log);
const server = createServer((_request, response) => {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ status: "ok" }));
});

const wss = new WebSocketServer({ noServer: true });

type BufferedOneBotMessage = {
  ws: WebSocket;
  event: OneBotMessageEvent;
  text: string;
  imageUrls: string[];
};

async function processBufferedMessages(
  sessionId: string,
  items: BufferedOneBotMessage[]
): Promise<void> {
  try {
    const latest = items.at(-1);
    if (!latest) return;
    const { ws, event } = latest;
    const groupId = event.group_id === undefined ? undefined : String(event.group_id);
    const text = combineBufferedTexts(items.map((item) => item.text));
    const imageUrls = [...new Set(items.flatMap((item) => item.imageUrls))];
    const images = config.visionEnabled && imageUrls.length > 0
      ? await resolveImagesForVision(imageUrls, {
          enabled: config.visionFetchBase64,
          timeoutMs: config.VISION_FETCH_TIMEOUT_MS,
          maxImages: config.VISION_MAX_IMAGES
        })
      : [];
    if (images.length === 0 && imageUrls.length > 0 && config.visionEnabled) {
      log.warn({ sessionId, count: imageUrls.length }, "failed to resolve images for vision");
    }
    const reply = await agent.reply({
      text,
      userId: String(event.user_id),
      groupId,
      sessionId,
      ...(images.length > 0 ? { images } : {})
    });
    const deliveryMessages = typeof reply === "string"
      ? splitReply(reply).map((part) => ({ text: part, delayBeforeMs: 0 }))
      : reply.messages;
    if (typeof reply !== "string" && reply.skipped) {
      log.info({ sessionId }, "agent chose not to reply");
      return;
    }
    const action = groupId ? "send_group_msg" : "send_private_msg";
    for (const delivery of deliveryMessages) {
      if (delivery.delayBeforeMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delivery.delayBeforeMs));
      }
      const params = groupId
        ? { group_id: groupId, message: delivery.text }
        : { user_id: String(event.user_id), message: delivery.text };
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ action, params, echo: randomUUID() }));
      }
    }
  } catch (error) {
    log.error({ err: error, sessionId }, "failed to process buffered OneBot messages");
  }
}

const messageBuffer = new SessionMessageBuffer<BufferedOneBotMessage>({
  idleMs: config.CHIWU_BATCH_IDLE_MS,
  maxWaitMs: config.CHIWU_BATCH_MAX_WAIT_MS,
  maxMessages: config.CHIWU_BATCH_MAX_MESSAGES,
  maxCharacters: config.CHIWU_BATCH_MAX_CHARACTERS,
  getText: (item) => item.text,
  onFlush: processBufferedMessages
});

server.on("upgrade", (request, socket, head) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  const auth = request.headers.authorization;
  const token = url.searchParams.get("access_token") ??
    (auth?.startsWith("Bearer ") ? auth.slice(7) : undefined);
  if (url.pathname !== config.ONEBOT_PATH || token !== config.ONEBOT_ACCESS_TOKEN) {
    socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  wss.handleUpgrade(request, socket, head, (ws) => wss.emit("connection", ws, request));
});

wss.on("connection", (ws) => {
  log.info("NapCat OneBot connection established");
  ws.on("message", (data) => {
    try {
      const event = JSON.parse(data.toString()) as Partial<OneBotMessageEvent> & { echo?: unknown };
      if (event.echo !== undefined || event.post_type !== "message") return;
      const messageEvent = event as OneBotMessageEvent;
      if (!authorize(messageEvent, config)) {
        log.warn({ userId: String(messageEvent.user_id), groupId: messageEvent.group_id }, "message denied");
        return;
      }
      const extracted = extractMessageContent(messageEvent.message);
      if (!extracted.text && extracted.imageUrls.length === 0) return;
      const groupId = messageEvent.group_id === undefined ? undefined : String(messageEvent.group_id);
      const sessionId = groupId
        ? `group:${groupId}:user:${messageEvent.user_id}`
        : `private:${messageEvent.user_id}`;
      messageBuffer.add(
        sessionId,
        {
          ws,
          event: messageEvent,
          text: extracted.text || "[图片]",
          imageUrls: extracted.imageUrls
        },
        extracted.text.trim().startsWith("/")
      );
    } catch (error) {
      log.error({ err: error }, "failed to buffer OneBot event");
    }
  });
  ws.on("close", () => log.warn("NapCat OneBot connection closed"));
});

server.listen(config.ONEBOT_PORT, config.ONEBOT_HOST, () => {
  log.info({ host: config.ONEBOT_HOST, port: config.ONEBOT_PORT, path: config.ONEBOT_PATH }, "bridge listening");
});
