import { CHAT_MAX_IMAGES, type ChatImagePayload } from "@/lib/chat-turn";
import { randomUUID, type UuidCrypto } from "@/lib/uuid";

/** Identidad del turno creada en cliente antes de tocar estado o red. */
export function createChatTurnId(source: UuidCrypto = globalThis.crypto): string {
  return randomUUID(source);
}

export interface FailedChatTurn {
  retryText: string;
  turnId: string;
  images?: readonly ChatImagePayload[];
}

export interface ChatSendPlan {
  turnId: string;
  appendUserMessage: boolean;
  images: ChatImagePayload[];
}

/**
 * Decide la identidad de un envío antes de tocar estado o red.
 *
 * Un retry explícito (o reenviar el mismo texto mientras ese fallo sigue activo)
 * conserva turnId y TODAS sus fotos efímeras (F28); un envío ya completado recibe
 * identidad nueva.
 */
export function planChatSend(args: {
  message: string;
  images?: readonly ChatImagePayload[];
  retryTurnId?: string;
  failedTurn: FailedChatTurn | null;
  candidateTurnId: string;
}): ChatSendPlan {
  const failedTurn =
    args.failedTurn &&
    (args.retryTurnId === args.failedTurn.turnId ||
      (!args.retryTurnId && args.message === args.failedTurn.retryText))
      ? args.failedTurn
      : null;

  return {
    turnId: args.retryTurnId ?? failedTurn?.turnId ?? args.candidateTurnId,
    appendUserMessage: args.retryTurnId == null && failedTurn == null,
    // Mismo criterio que con una foto (`failed.image ?? args.image`): las del fallo mandan.
    images: [
      ...(failedTurn?.images?.length ? failedTurn.images : (args.images ?? [])),
    ],
  };
}

/**
 * F28 · cuántas de las fotos recién elegidas caben hasta el tope. Se quedan las
 * primeras; `overflow` dispara el aviso inline «Máximo 4 fotos».
 */
export function planPhotoSelection<T>(
  currentCount: number,
  incoming: readonly T[],
  max: number = CHAT_MAX_IMAGES,
): { accepted: T[]; overflow: boolean } {
  const room = Math.max(0, max - currentCount);
  return {
    accepted: incoming.slice(0, room),
    overflow: incoming.length > room,
  };
}
