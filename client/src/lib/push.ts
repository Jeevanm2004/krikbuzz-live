import { api } from './api';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replaceAll('-', '+').replaceAll('_', '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeWicketPush(
  matchId: string
): Promise<{ mode: 'web-push' | 'in-tab'; message: string }> {
  if ('Notification' in window && Notification.permission === 'default') {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      return {
        mode: 'in-tab',
        message: 'Browser notification permission denied — using in-app wicket banners.'
      };
    }
  }

  if (!isWebPushSupported() || Notification.permission !== 'granted') {
    return {
      mode: 'in-tab',
      message: 'In-app wicket alerts enabled (background Web Push requires HTTPS/supported browser).'
    };
  }

  try {
    const keyRes = await api.getVapidPublicKey();
    if (!keyRes.enabled || !keyRes.publicKey) {
      return { mode: 'in-tab', message: 'In-tab wicket notifications enabled.' };
    }

    const reg = await navigator.serviceWorker.ready;
    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      const appServerKey = urlBase64ToUint8Array(keyRes.publicKey);
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer
      });
    }

    await api.subscribePush(matchId, subscription.toJSON());
    return {
      mode: 'web-push',
      message: 'Background wicket push enabled (alerts even when tab is closed).'
    };
  } catch {
    return {
      mode: 'in-tab',
      message: 'In-tab wicket notifications enabled (push service unavailable in this browser context).'
    };
  }
}

export async function unsubscribeWicketPush(matchId: string): Promise<void> {
  const subscription = await getActivePushSubscription();
  if (!subscription) return;
  try {
    await api.unsubscribePush(matchId, subscription.endpoint);
  } catch {
    // ignore offline unsubscribe error
  }
}
