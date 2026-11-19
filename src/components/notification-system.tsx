
export type NotificationType = "success" | "error" | "warning" | "info";

export interface NotificationOptions {
  type: NotificationType;
  title?: string;
  message: string;
  duration?: number;
}

export interface AppNotification extends NotificationOptions {
  id: number;
}

type NotificationListener = (
  notifications: AppNotification[]
) => void;

let notifications: AppNotification[] = [];
let nextNotificationId = 1;

const listeners = new Set<NotificationListener>();

function notifyListeners() {
  const snapshot = [...notifications];

  listeners.forEach((listener) => {
    listener(snapshot);
  });
}

export function getNotifications(): AppNotification[] {
  return [...notifications];
}

export function subscribeToNotifications(
  listener: NotificationListener
): () => void {
  listeners.add(listener);

  listener(getNotifications());

  return () => {
    listeners.delete(listener);
  };
}

export function notify(
  options: NotificationOptions
): number {
  const id = nextNotificationId++;

  const notification: AppNotification = {
    id,
    type: options.type,
    title: options.title,
    message: options.message,
    duration: options.duration,
  };

  notifications = [...notifications, notification];

  notifyListeners();

  return id;
}

export function dismissNotification(id: number): void {
  const updatedNotifications = notifications.filter(
    (notification) => notification.id !== id
  );

  if (updatedNotifications.length === notifications.length) {
    return;
  }

  notifications = updatedNotifications;

  notifyListeners();
}

export function clearNotifications(): void {
  if (notifications.length === 0) {
    return;
  }

  notifications = [];

  notifyListeners();
}
