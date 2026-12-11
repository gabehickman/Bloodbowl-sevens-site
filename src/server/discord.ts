/**
 * Posting to a Discord channel through a webhook (Channel settings → Integrations → Webhooks →
 * New Webhook → Copy Webhook URL). The commissioner pastes the URL on the Commissioner page, or the
 * server sets DISCORD_WEBHOOK_URL. Coaches who add their Discord user ID get @mentioned when
 * something needs them.
 */

export interface DiscordMessage {
  title: string;
  description: string;
  /** Link for the title (left out when the site's address is unknown). */
  url?: string | null;
  color?: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  /** Discord user IDs to ping. Only these are pinged, whatever the text says. */
  mention?: string[];
}

/** Sends one webhook request; throws if Discord refuses it. */
export type DiscordTransport = (url: string, body: unknown) => Promise<void>;

export const COLORS = { gold: 0xd6a83a, green: 0x2e6a2c, red: 0x9c1f1f, blue: 0x1d3f8f, grey: 0x6b5638 } as const;

const WEBHOOK = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d{5,25}\/[\w-]{20,100}$/;
export const validWebhook = (s: unknown): s is string => typeof s === 'string' && WEBHOOK.test(s.trim());
/** Discord user IDs ("snowflakes") are 17 to 20 digits. */
export const validDiscordId = (s: unknown): s is string => typeof s === 'string' && /^\d{17,20}$/.test(s);
/** The webhook URL without its secret token, safe to show on the page. */
export const maskWebhook = (url: string) => url.replace(/\/[\w-]+$/, '/••••••');
export const mentionOf = (id: string) => `<@${id}>`;

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The webhook request body for a message. */
export function discordPayload(msg: DiscordMessage, username: string, now = new Date()) {
  const ids = [...new Set(msg.mention ?? [])].filter(validDiscordId);
  return {
    username: cut(username, 80),
    content: ids.length ? ids.map(mentionOf).join(' ') : undefined,
    allowed_mentions: { parse: [] as string[], users: ids },
    embeds: [{
      title: cut(msg.title, 256),
      description: cut(msg.description, 4000),
      url: msg.url ?? undefined,
      color: msg.color ?? COLORS.gold,
      fields: msg.fields?.slice(0, 10).map((f) => ({ name: cut(f.name, 256), value: cut(f.value || '—', 1024), inline: f.inline })),
      timestamp: now.toISOString(),
    }],
  };
}

/** The real transport: a POST to the webhook, retried once if Discord says to slow down. */
export function fetchTransport(fetchImpl: typeof fetch = fetch, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))): DiscordTransport {
  return async (url, body) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (res.ok) return;
      if (res.status === 429 && attempt === 0) {
        const data = await res.json().catch(() => ({})) as { retry_after?: number };
        await wait(Math.min(5000, Math.max(250, (data.retry_after ?? 1) * 1000)));
        continue;
      }
      const text = await res.text().catch(() => '');
      throw new Error(`Discord answered ${res.status}${text ? `: ${cut(text, 200)}` : ''}`);
    }
  };
}
