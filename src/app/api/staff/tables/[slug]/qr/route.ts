import QRCode from 'qrcode';
import { requireStaff } from '@/server/auth/guards';
import { getConfig } from '@/server/config';
import { findTableBySlug } from '@/server/domain/menu';
import { notFound, toErrorResponse } from '@/server/http/errors';

/**
 * The printable QR for one table, rendered server-side.
 *
 * Staff only: the image is not secret, but the list of table slugs should not
 * be walkable by an anonymous visitor. The encoded URL comes from
 * APP_BASE_URL, so what staff print is what the config says.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    await requireStaff();

    const { slug } = await params;
    const table = await findTableBySlug(slug);
    if (!table) throw notFound('That table was not found.');

    const url = new URL(`/r/${table.slug}`, getConfig().APP_BASE_URL).toString();
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });

    return new Response(svg, {
      headers: { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
