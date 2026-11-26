import type { DirectAttachmentKind } from './direct.entity';
import { link, type DirectEvent, type IncomingAttachment } from './instagram-events';

/**
 * Разбор ответов Conversations API Instagram (26.11.2026): по ним CRM
 * подтягивает переписки, о которых Meta не прислала уведомление (чаты в
 * «Запросах», пропущенные вебхуки). Сообщения превращаются в те же события,
 * что и из уведомлений, — дальше их обрабатывает один и тот же код.
 */

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);
const id = (value: unknown): string | null => (typeof value === 'string' || typeof value === 'number' ? String(value) : null);
const list = (value: unknown): unknown[] => (isObject(value) && Array.isArray(value.data) ? value.data : Array.isArray(value) ? value : []);

/** Время Meta: ISO с «+0000» или unix-секунды (числом или строкой). */
export function parseTime(value: unknown): Date | null {
  if (typeof value === 'number' || (typeof value === 'string' && /^\d{9,13}$/.test(value))) {
    const n = Number(value);
    const at = new Date(n < 1e12 ? n * 1000 : n);
    return Number.isNaN(at.getTime()) ? null : at;
  }
  if (typeof value !== 'string') return null;
  const at = new Date(value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(at.getTime()) ? null : at;
}

/** GET /me/conversations?platform=instagram → переписки и когда в них писали. */
export function parseConversations(json: unknown): { id: string; updatedAt: Date }[] {
  return list(isObject(json) ? json.data : null).flatMap(raw => {
    if (!isObject(raw)) return [];
    const conversationId = id(raw.id);
    const updatedAt = parseTime(raw.updated_time);
    return conversationId && updatedAt ? [{ id: conversationId, updatedAt }] : [];
  });
}

/** GET /{conversation}?fields=messages → id и время сообщений (Instagram отдаёт 20 последних). */
export function parseMessageRefs(json: unknown): { id: string; createdAt: Date }[] {
  return list(isObject(json) ? json.messages : null).flatMap(raw => {
    if (!isObject(raw)) return [];
    const messageId = id(raw.id);
    const createdAt = parseTime(raw.created_time);
    return messageId && createdAt ? [{ id: messageId, createdAt }] : [];
  });
}

const linked = (kind: DirectAttachmentKind, url: string | null, title: string | null = null): IncomingAttachment => ({ kind, url, title });

function attachmentOf(raw: unknown): IncomingAttachment | null {
  if (!isObject(raw)) return null;
  if (isObject(raw.image_data)) return linked('image', link(raw.image_data.url));
  if (isObject(raw.video_data)) return linked('video', link(raw.video_data.url));
  const mime = String(raw.mime_type || '');
  const url = link(raw.file_url);
  if (mime.startsWith('audio/')) return linked('audio', url);
  if (mime.startsWith('image/')) return linked('image', url);
  if (mime.startsWith('video/')) return linked('video', url);
  return url ? linked('file', url, text(raw.name)) : linked('unsupported', null);
}

/** GET /{message}?fields=id,created_time,from,to,message,… → событие «сообщение». */
export function syncedEvent(accountId: string, raw: unknown): DirectEvent | null {
  if (!isObject(raw)) return null;
  const externalId = id(raw.id);
  const sentAt = parseTime(raw.created_time);
  const from = isObject(raw.from) ? id(raw.from.id) : null;
  const to = list(raw.to).map(r => (isObject(r) ? id(r.id) : null)).find((v): v is string => !!v) ?? null;
  if (!externalId || !sentAt || !from || !to) return null;

  const outgoing = from === accountId;
  const attachments = list(raw.attachments).map(attachmentOf).filter((a): a is IncomingAttachment => a !== null);
  for (const share of list(raw.shares)) if (isObject(share)) attachments.push(linked('share', link(share.link), text(share.name)));
  const story = isObject(raw.story) ? (isObject(raw.story.mention) ? raw.story.mention : isObject(raw.story.reply_to) ? raw.story.reply_to : null) : null;
  if (story) attachments.push(linked('story', link(story.link)));
  const body = text(raw.message);
  if (!body && !attachments.length) attachments.push(linked('unsupported', null));

  return {
    kind: 'message',
    outgoing,
    accountId,
    contactId: outgoing ? to : from,
    externalId,
    sentAt,
    text: body,
    attachments,
    replyToId: null,
  };
}
