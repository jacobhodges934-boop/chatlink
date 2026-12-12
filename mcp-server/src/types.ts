export type ChatLinkErrorCode =
  | "BRIDGE_NOT_READY"
  | "EXTENSION_DISCONNECTED"
  | "CONTENT_SCRIPT_MISSING"
  | "INPUT_NOT_FOUND"
  | "SUBMISSION_NOT_CONFIRMED"
  | "REQUEST_TIMEOUT"
  | "INVALID_REQUEST"
  | "TAB_NOT_FOUND"
  | "TAB_BUSY"
  | "AMBIGUOUS_TARGET"
  | "TARGET_CHANGED"
  | "NEW_CHAT_NOT_CONFIRMED"
  | "DRAFT_PRESENT"
  | "TASK_NOT_FOUND"
  | "TASK_CONFLICT"
  | "TURN_NOT_CONFIRMED"
  | "FINAL_READ_FAILED"
  | "REQUEST_FAILED"
  | "BRIDGE_START_FAILED"
  | "UNKNOWN_ERROR"
  | "INVALID_PROTOCOL_MESSAGE"
  | "PROTOCOL_VERSION_MISMATCH"
  | "INVALID_RESPONSE";

export interface StructuredError {
  code: ChatLinkErrorCode;
  stage: string;
  message: string;
  requestId?: string;
  retryable: boolean;
  details?: unknown;
}

export class ChatLinkError extends Error {
  readonly code: ChatLinkErrorCode;
  readonly stage: string;
  readonly requestId?: string;
  readonly retryable: boolean;
  readonly details?: unknown;

  constructor(error: StructuredError) {
    super(error.message);
    this.name = "ChatLinkError";
    this.code = error.code;
    this.stage = error.stage;
    this.requestId = error.requestId;
    this.retryable = error.retryable;
    this.details = error.details;
  }

  toJSON(): StructuredError {
    return {
      code: this.code,
      stage: this.stage,
      message: this.message,
      requestId: this.requestId,
      retryable: this.retryable,
      details: this.details,
    };
  }
}



// ── Re-export inferred types from protocol schemas (runtime validation source of truth) ───
export type { ServerMessage, ExtensionMessage, AiTab, ChatMessage, ChatContent, PageContent, ArtifactsContent, ClaudeArtifact } from "./protocol.js";
