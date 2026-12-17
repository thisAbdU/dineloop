import type { ReactNode } from 'react';

/**
 * Substitutes a React node into one placeholder of an already-translated
 * message.
 *
 * The alternative — splitting a sentence into "We could not find that order.
 * Open it from" + <Link> + "." — fixes English word order into the markup, and
 * Arabic does not put the clause there. Translating the whole sentence and
 * replacing the placeholder keeps word order a property of the translation.
 */
export function withNode(message: string, placeholder: string, node: ReactNode): ReactNode[] {
  const token = `{${placeholder}}`;
  const [before, ...rest] = message.split(token);
  if (rest.length === 0) return [message];
  return [before, <span key="slot">{node}</span>, rest.join(token)];
}
