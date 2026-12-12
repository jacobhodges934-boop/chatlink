import { z } from "zod";

// ── Protocol constants ──────────────────────────────────────────────────────
export const MAX_WS_FRAME_BYTES = 4 * 1024 * 1024;
export const MAX_SEND_TEXT_LENGTH = 512 * 1024;
export const MAX_CHAT_MESSAGE_LENGTH = 2 * 1024 * 1024;
export const MAX_ERROR_MESSAGE_LENGTH = 4096;
export const MAX_MESSAGES_PER_CHAT = 500;
export const MAX_REQUEST_ID_LENGTH = 128;
export const PROTOCOL_VERSION = 2;

// ── Base schemas ─────────────────────────────────────────────────────────────
export const RequestIdSchema = z.string().max(MAX_REQUEST_ID_LENGTH);
export const SendTextSchema = z.string().min(1).max(MAX_SEND_TEXT_LENGTH);
const WireVersionField = { protocolVersion: z.literal(PROTOCOL_VERSION) } as const;

export const AiTabSchema = z.object({
  tabId: z.number().int().positive(),
  url: z.string().url().max(8192),
  title: z.string().max(1024),
  platform: z.string().max(128),
  active: z.boolean(),
  windowId: z.number().int(),
  readiness: z.enum(["ready", "busy", "no_input", "refresh", "loading", "sign_in"]).optional(),
});

export const ChatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(MAX_CHAT_MESSAGE_LENGTH),
  messageId: z.string().max(256).optional(),
});

export const PlatformErrorStateSchema = z.object({
  detected: z.boolean(),
  message: z.string().max(MAX_ERROR_MESSAGE_LENGTH).optional(),
  element: z.string().max(512).optional(),
  code: z.string().max(128).optional(),
  ruleId: z.string().max(128).optional(),
  source: z.string().max(256).optional(),
  retryable: z.boolean().optional(),
});

export const ChatContentSchema = z.object({
  tabId: z.number().int().positive(),
  platform: z.string().max(128),
  url: z.string().max(8192),
  title: z.string().max(1024),
  messages: z.array(ChatMessageSchema).max(MAX_MESSAGES_PER_CHAT),
  extractedAt: z.string(),
  isGenerating: z.boolean().optional(),
  errorState: PlatformErrorStateSchema.optional(),
  totalMessageCount: z.number().int().nonnegative().optional(),
  extractionMeta: z.object({
    confidence: z.enum(["high", "medium", "low"]),
    matchedTier: z.number().int().min(1).max(3),
    adapter: z.string().max(128),
  }).optional(),
});

export const PageContentSchema = z.object({
  tabId: z.number().int().positive(),
  platform: z.string().max(128),
  url: z.string().max(8192),
  title: z.string().max(1024),
  text: z.string().max(MAX_CHAT_MESSAGE_LENGTH * 5),
  extractedAt: z.string(),
});

export const ClaudeArtifactSchema = z.object({
  type: z.string().max(64),
  title: z.string().max(1024),
  content: z.string().max(MAX_CHAT_MESSAGE_LENGTH * 5),
});

export const ArtifactsContentSchema = z.object({
  tabId: z.number().int().positive(),
  platform: z.string().max(128),
  url: z.string().max(8192),
  title: z.string().max(1024),
  artifacts: z.array(ClaudeArtifactSchema),
  count: z.number().int().nonnegative(),
  extractedAt: z.string(),
  note: z.string().nullable().optional(),
});

export const DomDumpElementSchema = z.object({
  kind: z.string().max(64),
  tag: z.string().max(64),
  selector: z.string().max(512).optional(),
  visible: z.boolean().optional(),
  disabled: z.boolean().optional(),
  text: z.string().max(240).optional(),
  attrs: z.record(z.string(), z.string().max(512)).optional(),
});

export const DomDumpContentSchema = z.object({
  tabId: z.number().int().positive(),
  platform: z.string().max(128).optional(),
  url: z.string().max(8192),
  title: z.string().max(1024),
  cfgName: z.string().max(128).optional().nullable(),
  total: z.number().int().nonnegative(),
  shown: z.number().int().nonnegative(),
  elements: z.array(DomDumpElementSchema).max(200),
  samples: z.array(z.object({}).passthrough()).optional(),
});

// ── Envelope schemas (discriminated unions, strict) ──────────────────────────
export const ServerMessageSchema = z.discriminatedUnion("type", [
  z.object({ ...WireVersionField, type: z.literal("list_ai_tabs"), requestId: RequestIdSchema, probe: z.boolean().optional() }).strict(),
  z.object({ ...WireVersionField, type: z.literal("open_conversation"), requestId: RequestIdSchema, url: z.string().url().max(8192) }).strict(),
  z.object({ ...WireVersionField, type: z.literal("list_all_tabs"), requestId: RequestIdSchema }).strict(),
  z.object({ ...WireVersionField, type: z.literal("get_chat"), requestId: RequestIdSchema, tabId: z.number().int().positive().optional(), sinceIndex: z.number().int().nonnegative().optional() }).strict(),
  z.object({ ...WireVersionField, type: z.literal("get_page"), requestId: RequestIdSchema, tabId: z.number().int().positive().optional() }).strict(),
  z.object({ ...WireVersionField, type: z.literal("get_artifacts"), requestId: RequestIdSchema, tabId: z.number().int().positive().optional(), includeLinks: z.boolean().optional(), maxLinks: z.number().int().positive().max(100).optional() }).strict(),
  z.object({ ...WireVersionField, type: z.literal("send_message"), requestId: RequestIdSchema, tabId: z.number().int().positive().optional(), text: SendTextSchema, platform: z.string().max(128).optional(), operationId: z.string().max(128).optional(), confirmation: z.enum(["dispatch", "confirmed"]).optional(), startNewChat: z.boolean().optional(), expectedUrl: z.string().url().max(8192).optional() }).strict(),
  z.object({ ...WireVersionField, type: z.literal("dom_dump"), requestId: RequestIdSchema, tabId: z.number().int().positive().optional() }).strict(),
]);

export const ExtensionMessageSchema = z.discriminatedUnion("type", [
  z.object({ ...WireVersionField, type: z.literal("connected"), version: z.string().max(64) }).strict(),
  z.object({ ...WireVersionField, type: z.literal("ping") }).strict(),
  z.object({ ...WireVersionField, type: z.literal("conversation_opened"), requestId: RequestIdSchema, tab: AiTabSchema }).strict(),
  z.object({ ...WireVersionField, type: z.literal("ai_tabs_result"), requestId: RequestIdSchema, tabs: z.array(AiTabSchema) }).strict(),
  z.object({ ...WireVersionField, type: z.literal("all_tabs_result"), requestId: RequestIdSchema, tabs: z.array(AiTabSchema) }).strict(),
  z.object({ ...WireVersionField, type: z.literal("chat_result"), requestId: RequestIdSchema, content: ChatContentSchema }).strict(),
  z.object({ ...WireVersionField, type: z.literal("page_result"), requestId: RequestIdSchema, content: PageContentSchema }).strict(),
  z.object({ ...WireVersionField, type: z.literal("artifacts_result"), requestId: RequestIdSchema, content: ArtifactsContentSchema }).strict(),
  z.object({ ...WireVersionField, type: z.literal("send_message_result"), requestId: RequestIdSchema, success: z.boolean(), sent: z.boolean().optional(), platform: z.string().max(128).optional(), method: z.string().max(64).optional(), confirmationSignal: z.string().max(128).optional(), url: z.string().url().max(8192).optional() }).strict(),
  z.object({ ...WireVersionField, type: z.literal("error"), requestId: RequestIdSchema, message: z.string().max(MAX_ERROR_MESSAGE_LENGTH), code: z.string().max(64).optional(), stage: z.string().max(128).optional(), retryable: z.boolean().optional(), details: z.unknown().optional() }).strict(),
  z.object({ ...WireVersionField, type: z.literal("tab_closed"), tabId: z.number().int().positive() }).strict(),
  z.object({ ...WireVersionField, type: z.literal("tab_navigated"), tabId: z.number().int().positive(), url: z.string().max(8192).optional() }).strict(),
  z.object({ ...WireVersionField, type: z.literal("dom_dump_result"), requestId: RequestIdSchema, content: DomDumpContentSchema }).strict(),
]);

// ── Response shape schemas (passthrough for flexible matching) ────────────────
export const OpenedTabSchema = z.object({ tab: AiTabSchema });
export const AiTabsResultSchema = z.object({ tabs: z.array(AiTabSchema) }).passthrough();
export const ChatResultSchema = z.object({ content: ChatContentSchema }).passthrough();
export const PageResultSchema = z.object({ content: PageContentSchema }).passthrough();
export const ArtifactsResultSchema = z.object({ content: ArtifactsContentSchema }).passthrough();
export const SendMessageResultSchema = z.object({ success: z.boolean(), platform: z.string().optional(), method: z.string().optional(), confirmationSignal: z.string().optional(), url: z.string().url().max(8192).optional() }).passthrough();
export const DomDumpResultSchema = z.object({ content: DomDumpContentSchema }).passthrough();

// ── Inferred types ────────────────────────────────────────────────────────────
export type ServerMessage = z.infer<typeof ServerMessageSchema>;
export type ExtensionMessage = z.infer<typeof ExtensionMessageSchema>;
export type AiTab = z.infer<typeof AiTabSchema>;
export type ChatMessage = z.infer<typeof ChatMessageSchema>;
export type ChatContent = z.infer<typeof ChatContentSchema>;
export type PageContent = z.infer<typeof PageContentSchema>;
export type ArtifactsContent = z.infer<typeof ArtifactsContentSchema>;
export type ClaudeArtifact = z.infer<typeof ClaudeArtifactSchema>;
export type DomDumpContent = z.infer<typeof DomDumpContentSchema>;
