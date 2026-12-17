import { getConfig } from '@/server/config';
import { DEFAULT_LOCALE, DIRECTION, type Locale } from '@/i18n/locale';
import { getTranslator } from '@/i18n/translate';
import type { Dispatcher, DispatchOutcome } from '@/server/agent/executor';
import {
  ResendError,
  createBroadcast,
  isSuppressed,
  listContacts,
  redact,
  sendBroadcastNow,
  type ResendConfig,
  type Fetcher,
} from './resend';

/**
 * The live Resend dispatcher (Broadcasts — the marketing channel).
 *
 * Every check below runs immediately before the send, against the provider's
 * own state rather than ours. Any doubt at all refuses:
 *
 *   - the recipient must be exactly the configured allowlisted test mailbox;
 *   - the segment must contain that address and nothing else;
 *   - the address must not be suppressed or blacklisted at the provider.
 *
 * A refusal here is FAILED, not UNKNOWN: nothing was attempted. UNKNOWN is
 * reserved for the case where a request may actually have taken effect.
 */

/** Escapes everything that could be read as markup. The body is plain text we authored. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Plain-text body to simple, escaped HTML. No tracking pixel, no remote asset.
 *
 * Direction is set on the document *and* repeated as an inline `direction` and
 * `text-align` on each block. Mail clients are not browsers: Gmail's web view
 * strips the <html> element entirely and keeps only the body markup, so an
 * attribute there alone is not enough to make an Arabic message read right to
 * left. The inline styles are what actually survive.
 *
 * Fonts are named, not fetched: an Arabic webfont would be a remote asset in
 * an email, which is exactly what this renderer refuses to emit.
 */
export function renderBroadcastHtml(params: {
  body: string;
  restaurantName: string;
  locale?: Locale;
}): string {
  const locale = params.locale ?? DEFAULT_LOCALE;
  const dir = DIRECTION[locale];
  const align = dir === 'rtl' ? 'right' : 'left';
  const t = getTranslator(locale);

  const blockStyle = `margin:0 0 14px;direction:${dir};text-align:${align};`;
  const paragraphs = params.body
    .split(/\n{2,}/)
    .map((block) => `<p style="${blockStyle}">${escapeHtml(block).replace(/\n/g, '<br />')}</p>`)
    .join('\n');

  const serif =
    dir === 'rtl'
      ? "'Noto Naskh Arabic','Geeza Pro','Traditional Arabic',Georgia,serif"
      : "Georgia,'Times New Roman',serif";

  return [
    '<!doctype html>',
    `<html lang="${locale}" dir="${dir}"><body style="margin:0;padding:24px;background:#f8f3e9;`,
    `font-family:${serif};color:#222923;direction:${dir};text-align:${align};">`,
    `<div dir="${dir}" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #dfe2d9;`,
    `border-radius:10px;padding:24px;direction:${dir};text-align:${align};">`,
    `<p style="margin:0 0 18px;font-size:20px;direction:${dir};text-align:${align};">`,
    escapeHtml(params.restaurantName),
    '</p>',
    paragraphs,
    // Resend substitutes this placeholder with the per-contact unsubscribe
    // link and refuses a broadcast without one. Deliberately unescaped — it is
    // a provider token, not interpolated content.
    `<p style="margin:18px 0 0;font-size:13px;color:#6b705f;direction:${dir};text-align:${align};">`,
    escapeHtml(t('email.footer.optInNotice', { venue: params.restaurantName })),
    `<a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color:#6b705f;">${escapeHtml(
      t('email.footer.unsubscribe'),
    )}</a>.`,
    '</p>',
    '</div></body></html>',
  ].join('');
}

export function resendDispatcher(
  config: ResendConfig,
  options: { restaurantName: string; fetcher?: Fetcher },
): Dispatcher {
  // The message carries the language it was approved in; the dispatcher never
  // re-decides it, so an operator switching their own interface cannot change
  // the direction of a message a guest has already been promised.
  const fetcher = options.fetcher ?? fetch;

  return {
    label: `Resend (segment ${config.segmentId})`,
    live: true,

    async send(message, hooks): Promise<DispatchOutcome> {
      const recipient = message.to.trim().toLowerCase();

      // --- Gate 1: the operator's allowlist, checked locally. --------------
      if (recipient !== config.testRecipient) {
        return {
          status: 'FAILED',
          code: 'RECIPIENT_NOT_ALLOWLISTED',
          message: 'Recipient is not the configured test mailbox. Nothing was sent.',
        };
      }

      if (!getConfig().liveSendingAllowed) {
        return {
          status: 'FAILED',
          code: 'LIVE_SENDING_DISABLED',
          message: 'Live sending is not enabled. Nothing was sent.',
        };
      }

      try {
        // --- Gate 2: the segment is exactly the one address. ---------------
        const contacts = await listContacts(config, fetcher);

        if (contacts.length === 0) {
          return {
            status: 'FAILED',
            code: 'SEGMENT_EMPTY',
            message: 'The configured segment has no contacts. Nothing was sent.',
          };
        }
        if (contacts.length > 1) {
          // The decisive safeguard: a broadcast goes to a whole segment, so more
          // than one member means more than one person would receive this.
          return {
            status: 'FAILED',
            code: 'SEGMENT_HAS_EXTRA_RECIPIENTS',
            message: `The configured segment holds ${contacts.length} contacts; it must hold exactly the test mailbox. Nothing was sent.`,
          };
        }

        const only = contacts[0]!;
        if (only.email !== config.testRecipient) {
          return {
            status: 'FAILED',
            code: 'SEGMENT_RECIPIENT_MISMATCH',
            message: 'The only contact in the segment is not the configured test mailbox. Nothing was sent.',
          };
        }
        if (only.unsubscribed) {
          return {
            status: 'FAILED',
            code: 'RECIPIENT_SUPPRESSED',
            message: 'The test mailbox is unsubscribed at the provider. Suppression is never overridden.',
          };
        }

        // --- Gate 3: provider-side suppression list. -----------------------
        if (await isSuppressed(config, recipient, fetcher)) {
          return {
            status: 'FAILED',
            code: 'RECIPIENT_SUPPRESSED',
            message: 'The test mailbox is on the provider suppression list. Nothing was sent.',
          };
        }

        // --- Create, record the id, then send. -----------------------------
        const broadcastId = await createBroadcast(
          config,
          {
            name: `DineLoop follow-up ${new Date().toISOString()}`,
            subject: message.subject,
            htmlContent: renderBroadcastHtml({
              body: message.body,
              restaurantName: options.restaurantName,
              locale: message.locale,
            }),
            senderName: options.restaurantName,
          },
          fetcher,
        );

        // Stored before the send, so a timeout afterwards is reconcilable.
        await hooks?.onProviderId?.(broadcastId);

        try {
          await sendBroadcastNow(config, broadcastId, fetcher);
        } catch (error) {
          if (error instanceof ResendError && error.ambiguous) {
            return {
              status: 'UNKNOWN',
              code: error.code,
              message: `${error.message} Broadcast ${broadcastId} may or may not have been sent — reconcile before retrying.`,
            };
          }
          throw error;
        }

        // 200 means the provider accepted the send request. Acceptance is not
        // delivery, and is never reported as such.
        return { status: 'ACCEPTED', providerId: broadcastId, providerCampaignId: broadcastId };
      } catch (error) {
        if (error instanceof ResendError) {
          return error.ambiguous
            ? { status: 'UNKNOWN', code: error.code, message: error.message }
            : { status: 'FAILED', code: error.code, message: error.message };
        }
        return { status: 'FAILED', code: 'PROVIDER_ERROR', message: redact(String(error)) };
      }
    },
  };
}
