import type { MessageType, ReceiptStatus } from "@prisma/client";

export interface SocketAuthData {
  userId: string;
  sessionId: string;
}

export interface SendMessagePayload {
  conversationId: string;
  clientMessageId?: string;
  type?: MessageType;
  text?: string;
  replyToId?: string;
}

export interface MessageAckPayload {
  conversationId: string;
  messageIds: string[];
}

export interface TypingPayload {
  conversationId: string;
}

export interface ConversationRoomPayload {
  conversationId: string;
}

export interface SocketAckResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
}

export interface MessageReceiptEvent {
  conversationId: string;
  messageIds: string[];
  userId: string;
  status: ReceiptStatus;
  timestamp: string;
}

export interface ServerToClientEvents {
  "message:new": (message: Record<string, unknown>) => void;
  "message:updated": (message: Record<string, unknown>) => void;
  "message:deleted": (payload: { conversationId: string; messageId: string }) => void;
  "message:delivered": (payload: MessageReceiptEvent) => void;
  "message:read": (payload: MessageReceiptEvent) => void;
  "typing:start": (payload: { conversationId: string; userId: string }) => void;
  "typing:stop": (payload: { conversationId: string; userId: string }) => void;
  "presence:online": (payload: { userId: string }) => void;
  "presence:offline": (payload: { userId: string; lastSeenAt: string }) => void;
  "session:revoked": (payload: { sessionId: string; reason: string }) => void;
}

export interface ClientToServerEvents {
  "conversation:join": (
    payload: ConversationRoomPayload,
    ack?: (res: SocketAckResponse) => void
  ) => void;
  "conversation:leave": (
    payload: ConversationRoomPayload,
    ack?: (res: SocketAckResponse) => void
  ) => void;
  "message:send": (
    payload: SendMessagePayload,
    ack?: (res: SocketAckResponse) => void
  ) => void;
  "message:delivered": (
    payload: MessageAckPayload,
    ack?: (res: SocketAckResponse) => void
  ) => void;
  "message:read": (
    payload: MessageAckPayload,
    ack?: (res: SocketAckResponse) => void
  ) => void;
  "typing:start": (payload: TypingPayload) => void;
  "typing:stop": (payload: TypingPayload) => void;
}
