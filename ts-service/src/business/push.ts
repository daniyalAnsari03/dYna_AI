import webpush from "web-push";
import { isPushAddress, type Push } from "./notices.js";

/** Web push with the keys of this service. The push services ask for a contact: the address of the app. */
export function webPush({ publicKey, privateKey, contact }: { publicKey: string; privateKey: string; contact: string }): Push {
  const vapidDetails = { subject: contact, publicKey, privateKey };
  return async (device, message, { seconds, urgent }) => {
    if (!isPushAddress(device.endpoint)) return "gone";
    try {
      await webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify(message),
        { vapidDetails, TTL: seconds, urgency: urgent ? "high" : "normal", timeout: 10_000 });
      return "sent";
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      return status === 404 || status === 410 ? "gone" : "failed";
    }
  };
}
