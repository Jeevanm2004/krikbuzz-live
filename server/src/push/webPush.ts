import * as webpush from 'web-push';
import { config } from '../config.js';
import { pool } from '../db/pool.js';

export interface WicketPushPayload {
  title: string;
  body: string;
  matchId: string;
  seq: number;
  url: string;
}

let activePublicKey: string | null = null;
let configured = false;

export function initWebPush(): void {
  if (configured) return;
  if (config.vapidPublicKey && config.vapidPrivateKey) {
    webpush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);
    activePublicKey = config.vapidPublicKey;
    configured = true;
    return;
  }

  // Fallback ephemeral keys so local runs without .env VAPID keys still support Web Push tests cleanly
  const generated = webpush.generateVAPIDKeys();
  webpush.setVapidDetails(config.vapidSubject, generated.publicKey, generated.privateKey);
  activePublicKey = generated.publicKey;
  configured = true;
  console.warn('VAPID keys not set in env; using ephemeral in-memory keys (set VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY in .env for persistence).');
}

export function getVapidPublicKey(): string | null {
  if (!configured) initWebPush();
  return activePublicKey;
}

export async function sendWicketPushNotifications(
  matchId: string,
  payload: WicketPushPayload
): Promise<{ sent: number; removed: number }> {
  if (!configured) initWebPush();

  const { rows } = await pool.query(
    `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE match_id = $1`,
    [matchId]
  );
  if (rows.length === 0) return { sent: 0, removed: 0 };

  const jsonPayload = JSON.stringify(payload);
  let sent = 0;
  let removed = 0;

  const results = await Promise.allSettled(
    rows.map(async (row) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: String(row.endpoint),
            keys: {
              p256dh: String(row.p256dh),
              auth: String(row.auth)
            }
          },
          jsonPayload,
          { TTL: 60 }
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        // Clean up expired or revoked browser subscriptions automatically
        if (statusCode === 404 || statusCode === 410) {
          await pool.query(`DELETE FROM push_subscriptions WHERE id = $1`, [row.id]);
          removed += 1;
        }
      }
    })
  );

  void results;
  return { sent, removed };
}
