import { Response } from "express";

const subscribers = new Map<string, Set<Response>>();

export function subscribeQueue(sessionId: string, res: Response): () => void {
  let clients = subscribers.get(sessionId);
  if (!clients) {
    clients = new Set<Response>();
    subscribers.set(sessionId, clients);
  }
  clients.add(res);

  return () => {
    const set = subscribers.get(sessionId);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) {
      subscribers.delete(sessionId);
    }
  };
}

export function broadcastQueueEvent(sessionId: string, event: string, payload: unknown): void {
  const clients = subscribers.get(sessionId);
  if (!clients || clients.size === 0) return;

  const message = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    if (res.writableEnded || res.destroyed) {
      clients.delete(res);
      continue;
    }
    try {
      res.write(message);
    } catch {
      clients.delete(res);
    }
  }
  if (clients.size === 0) {
    subscribers.delete(sessionId);
  }
}

export function getSubscriberCount(sessionId: string): number {
  return subscribers.get(sessionId)?.size ?? 0;
}
