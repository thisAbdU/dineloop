import type { MessageKey } from './en';
import type { Translator } from './translate';

/**
 * A message the server has decided on but not yet worded.
 *
 * Domain code builds rows — the attention queue, a guest timeline — long
 * before a locale is known, and it must not bake an English sentence into
 * them. It emits a key and its parameters instead; the page renders them.
 *
 * A bare string is content the restaurant or a guest wrote: a complaint
 * comment, an offer's terms. It is passed through untranslated, and should be
 * rendered with dir="auto" so it reads in its own direction.
 */
export type MessageParams = Record<string, string | number | Message>;
export type Message = { key: MessageKey; params?: MessageParams } | string;

export const msg = (key: MessageKey, params?: MessageParams): Message => ({ key, params });

/**
 * A parameter may itself be a message, so "Source: unsubscribe link" is one
 * sentence with one translated noun inside it rather than two fragments glued
 * together in whichever order English happened to use.
 */
export function render(t: Translator, message: Message): string {
  if (typeof message === 'string') return message;
  const params = message.params
    ? Object.fromEntries(
        Object.entries(message.params).map(([name, value]) => [
          name,
          typeof value === 'object' || typeof value === 'string' ? resolve(t, value) : value,
        ]),
      )
    : undefined;
  return t(message.key, params);
}

function resolve(t: Translator, value: string | Message): string {
  return typeof value === 'string' ? value : render(t, value);
}

/** True when the text came from a person rather than the dictionary. */
export const isUserText = (message: Message): message is string => typeof message === 'string';
