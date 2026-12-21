import { 
  doc, 
  setDoc
} from 'firebase/firestore';
import { auth, db } from '../firebase';

// 1. Comprehensive Notification Types as per specification
export type NotificationType =
  | 'reaction'                    // ❤️ Reaction
  | 'comment'                     // 💬 Comment
  | 'reply'                       // ↩️ Reply
  | 'friend_request'              // 👤 Friend Request
  | 'friend_request_accepted'     // ✅ Friend Request Accepted
  | 'follow'                      // ➕ Follow
  | 'mention'                     // 👀 Mention
  | 'message'                     // 📩 Message
  | 'group_activity'              // 👥 Group Activity (post, comment, join, announcement)
  | 'page_activity'               // 📄 Page Activity (post, live, event)
  | 'reel_interaction'            // 🎬 Reel Interaction (reaction, comment)
  | 'story_interaction'           // 📸 Story Interaction (reaction, reply, mention)
  | 'live'                        // 🔴 Live Broadcast (started, invited)
  | 'event'                       // 📅 Event (invite, reminder)
  | 'birthday'                    // 🎂 Birthday
  | 'marketplace'                 // 🛒 Marketplace (approved, buyer msg, sold)
  | 'moderation'                  // 🚩 Report / Moderation Warning
  | 'security_alert'              // 🛡️ Security Alert (login, password, verification)
  | 'system_notification';        // ⚙️ System Announcement / Maintenance

export type NotificationPriority = 'critical' | 'high' | 'normal' | 'low';

export interface NotificationActionData {
  [key: string]: any;
  postId?: string;
  postTitle?: string;
  commentId?: string;
  commentText?: string;
  replyId?: string;
  conversationId?: string;
  messagePreview?: string;
  groupId?: string;
  groupName?: string;
  pageId?: string;
  pageName?: string;
  reelId?: string;
  storyId?: string;
  liveId?: string;
  liveTitle?: string;
  eventId?: string;
  eventTitle?: string;
  marketplaceId?: string;
  itemTitle?: string;
  itemPrice?: string;
  reactionEmoji?: string;
  securityDetails?: {
    device?: string;
    location?: string;
    ip?: string;
    action?: string;
  };
  deepLink?: string;
  aggregateCount?: number;
  aggregateActors?: { id: string; name: string; avatar: string }[];
}

export interface AppNotificationRecord {
  id: string;
  userId: string;                   // Recipient UID
  actorId: string;                  // Creator UID
  actorName: string;
  actorAvatar: string;
  type: NotificationType;
  priority: NotificationPriority;
  targetId: string;
  targetType: string;
  title?: string;
  message: string;
  read: boolean;
  isPinned?: boolean;
  actionStatus?: 'pending' | 'accepted' | 'declined' | 'following';
  actionData?: NotificationActionData;
  createdAt: number;
  expiresAt?: number;
  idempotencyKey?: string;
}

export interface UserNotificationPreferences {
  reactions: boolean;
  comments: boolean;
  replies: boolean;
  friendRequests: boolean;
  followers: boolean;
  mentions: boolean;
  messages: boolean;
  messagePreviewPrivacy: boolean; // Hide message text preview
  groups: boolean;
  pages: boolean;
  marketplace: boolean;
  storiesAndReels: boolean;
  liveStreams: boolean;
  events: boolean;
  moderationAlerts: boolean;
  securityAlerts: boolean;         // Always TRUE (Locked)
  soundEnabled: boolean;
  pushEnabled: boolean;
  inAppBannerEnabled: boolean;
  dndEnabled: boolean;
  dndStartTime?: string;           // "22:00"
  dndEndTime?: string;             // "07:00"
}

export const DEFAULT_NOTIFICATION_PREFERENCES: UserNotificationPreferences = {
  reactions: true,
  comments: true,
  replies: true,
  friendRequests: true,
  followers: true,
  mentions: true,
  messages: true,
  messagePreviewPrivacy: false,
  groups: true,
  pages: true,
  marketplace: true,
  storiesAndReels: true,
  liveStreams: true,
  events: true,
  moderationAlerts: true,
  securityAlerts: true,            // Non-modifiable
  soundEnabled: true,
  pushEnabled: true,
  inAppBannerEnabled: true,
  dndEnabled: false,
  dndStartTime: "22:00",
  dndEndTime: "07:00"
};

export interface NotificationAuditLog {
  id: string;
  adminId: string;
  adminName: string;
  notificationType: string;
  targetAudience: string;
  title: string;
  message: string;
  priority: NotificationPriority;
  recipientCount: number;
  deliveryStatus: 'sent' | 'partial' | 'failed';
  createdAt: number;
  reason?: string;
}

export class NotificationService {
  private recentEventsCache = new Map<string, number>();

  /**
   * Sound Chime Generator for web browser
   */
  public playNotificationSound(priority: NotificationPriority = 'normal') {
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (priority === 'critical') {
        // High alert double tone
        osc.frequency.setValueAtTime(880, audioCtx.currentTime);
        osc.frequency.setValueAtTime(1100, audioCtx.currentTime + 0.1);
        gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.35);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.35);
      } else {
        // Gentle modern chime
        osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
        osc.frequency.exponentialRampToValueAtTime(880, audioCtx.currentTime + 0.15); // A5
        gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.3);
      }
    } catch (e) {
      // Audio context might be restricted before user gesture
    }
  }

  /**
   * Cross-platform safe browser/mobile notification dispatcher.
   * Always prefers ServiceWorkerRegistration.showNotification() because mobile browsers
   * (e.g., Android Chrome) throw "Illegal constructor" for `new Notification()`.
   */
  public async showSafeBrowserNotification(
    title: string,
    options: NotificationOptions & {
      url?: string;
      vibrate?: number[] | number;
      requireInteraction?: boolean;
      [key: string]: any;
    } = {}
  ): Promise<{ ok: boolean; method?: 'sw' | 'window'; error?: string }> {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return { ok: false, error: 'আপনার ব্রাউজার পুশ নোটিফিকেশন সাপোর্ট করে না।' };
    }

    if (Notification.permission !== 'granted') {
      return { ok: false, error: 'ব্রাউজারে নোটিফিকেশন পারমিশন বন্ধ আছে। দয়া করে সেটিংস থেকে অন করুন।' };
    }

    const origin = window.location.origin;
    const deepUrl = options.url || (options.data as any)?.url || '/';

    let resolvedIcon = options.icon;
    if (!resolvedIcon || resolvedIcon.includes('pwa-192x192.png') || resolvedIcon.includes('icon-192.png')) {
      resolvedIcon = `${origin}/logo.png`;
    } else if (!resolvedIcon.startsWith('http')) {
      resolvedIcon = new URL(resolvedIcon, origin).href;
    }

    const resolvedBadge = `${origin}/badge-72x72.png`;

    const notifOptions: any = {
      ...options,
      icon: resolvedIcon,
      badge: resolvedBadge,
      vibrate: options.vibrate || [200, 100, 200, 100, 200],
      body: options.body || '',
      tag: options.tag || `notif_${Date.now()}`,
      requireInteraction: options.requireInteraction || false,
      data: {
        ...(options.data || {}),
        url: deepUrl,
      },
    };

    const isPreviewHost =
      Boolean((import.meta as any).env?.DEV) ||
      window.location.hostname.includes('localhost') ||
      window.location.hostname.includes('127.0.0.1') ||
      window.location.hostname.includes('ais-dev') ||
      window.location.hostname.includes('ais-pre') ||
      window.location.hostname.includes('webcontainer') ||
      window.location.hostname.includes('.run.app');

    // 1. Prefer ServiceWorkerRegistration.showNotification() (required on Android/mobile Chrome)
    if ('serviceWorker' in navigator) {
      try {
        let reg: ServiceWorkerRegistration | undefined = await navigator.serviceWorker.getRegistration();

        if (!reg) {
          const allRegs = await navigator.serviceWorker.getRegistrations().catch(() => []);
          reg = allRegs.find((r) => Boolean(r.active && r.showNotification)) || allRegs[0];
        }

        if (!reg) {
          reg = await Promise.race<ServiceWorkerRegistration | undefined>([
            navigator.serviceWorker.ready,
            new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1500)),
          ]);
        }

        if (!reg && !isPreviewHost) {
          try {
            const registered = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
              scope: '/firebase-cloud-messaging-push-scope',
            });
            if (registered.active) {
              reg = registered;
            } else {
              const sw = registered.installing || registered.waiting;
              if (sw) {
                await new Promise<void>((resolve) => {
                  const timer = setTimeout(resolve, 2000);
                  sw.addEventListener('statechange', () => {
                    if (sw.state === 'activated' || sw.state === 'redundant') {
                      clearTimeout(timer);
                      resolve();
                    }
                  });
                });
              }
              reg = registered.active ? registered : undefined;
            }
          } catch (regErr) {
            console.warn('Fallback SW registration skipped:', regErr);
          }
        }

        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, notifOptions);
          return { ok: true, method: 'sw' };
        }
      } catch (swErr) {
        console.warn('Service worker notification attempt failed:', swErr);
      }
    }

    // 2. Fallback to window.Notification ONLY on browsers that allow the constructor (desktop)
    try {
      const n = new Notification(title, notifOptions);
      n.onclick = () => {
        window.focus();
        if (deepUrl) {
          window.location.href = deepUrl;
        }
      };
      return { ok: true, method: 'window' };
    } catch (e: any) {
      const msg = String(e?.message || e || '');
      if (msg.toLowerCase().includes('illegal constructor') || msg.toLowerCase().includes('showNotification'.toLowerCase())) {
        return {
          ok: false,
          error: 'এই মোবাইল ব্রাউজারে পুশ দেখাতে সার্ভিস ওয়ার্কার সক্রিয় থাকা প্রয়োজন। অনুগ্রহ করে পেজটি একবার রিলোড করে আবার চেষ্টা করুন।',
        };
      }
      return { ok: false, error: msg || 'নোটিফিকেশন প্রদর্শনে ত্রুটি হয়েছে।' };
    }
  }

  /**
   * Web Push Notification trigger (Displays in Phone System Notification Bar)
   */
  public async triggerBrowserPushNotification(
    title: string,
    options: NotificationOptions & {
      url?: string;
      vibrate?: number[] | number;
      requireInteraction?: boolean;
      [key: string]: any;
    }
  ) {
    const res = await this.showSafeBrowserNotification(title, options);
    if (!res.ok) {
      console.warn('Browser push notification skipped:', res.error);
    }
  }

  /**
   * Resolve Deep Link Destination for seamless routing
   */
  public resolveDeepLink(type: NotificationType, targetId: string, actionData?: NotificationActionData): string {
    switch (type) {
      case 'reaction':
      case 'comment':
      case 'reply':
      case 'mention':
        return `/adda?post=${targetId}${actionData?.commentId ? `&comment=${actionData.commentId}` : ''}`;
      case 'friend_request':
      case 'friend_request_accepted':
      case 'follow':
        return `/profile?uid=${targetId}`;
      case 'message':
        return `/chat?user=${targetId}`;
      case 'group_activity':
        return `/group/${targetId}`;
      case 'page_activity':
        return `/page/${targetId}`;
      case 'reel_interaction':
        return `/adda?tab=reels&reel=${targetId}`;
      case 'story_interaction':
        return `/adda?story=${targetId}`;
      case 'live':
        return `/live`;
      case 'event':
        return `/events?event=${targetId}`;
      case 'marketplace':
        return `/marketplace/item/${targetId}`;
      case 'moderation':
        return `/moderation/appeals?id=${targetId}`;
      case 'security_alert':
        return `/profile?tab=security`;
      case 'system_notification':
      default:
        return `/notifications`;
    }
  }

  /**
   * Check if User is in Do Not Disturb Mode
   */
  private isInDndTime(prefs: UserNotificationPreferences): boolean {
    if (!prefs.dndEnabled || !prefs.dndStartTime || !prefs.dndEndTime) return false;
    const now = new Date();
    const currentMin = now.getHours() * 60 + now.getMinutes();

    const [startH, startM] = prefs.dndStartTime.split(':').map(Number);
    const [endH, endM] = prefs.dndEndTime.split(':').map(Number);
    const startMin = startH * 60 + startM;
    const endMin = endH * 60 + endM;

    if (startMin <= endMin) {
      return currentMin >= startMin && currentMin <= endMin;
    } else {
      // Over midnight
      return currentMin >= startMin || currentMin <= endMin;
    }
  }

  /**
   * Local UI preference cache reader (used only for current user's own local DND/sound UI settings,
   * never as a security or recipient delivery authority).
   */
  public getUserPreferences(userId: string): UserNotificationPreferences {
    try {
      const key = `adda_notif_prefs_${userId}`;
      const cached = localStorage.getItem(key);
      if (cached) {
        return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...JSON.parse(cached), securityAlerts: true };
      }
    } catch {}
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }

  /**
   * Save User Notification Preferences
   */
  public async saveUserPreferences(userId: string, prefs: Partial<UserNotificationPreferences>) {
    const updated: UserNotificationPreferences = {
      ...this.getUserPreferences(userId),
      ...prefs,
      securityAlerts: true // Strictly locked
    };
    try {
      localStorage.setItem(`adda_notif_prefs_${userId}`, JSON.stringify(updated));
      await setDoc(doc(db, "notification_preferences", userId), updated, { merge: true });
    } catch (e) {
      console.warn("Preferences cloud sync error:", e);
    }
    return updated;
  }

  /**
   * MAIN NOTIFICATION DISPATCHER (Server-Authoritative Flow via POST /api/notifications/dispatch)
   */
  public async dispatchNotification(params: {
    recipientId: string;
    actorId: string;
    actorName: string;
    actorAvatar: string;
    type: NotificationType;
    priority?: NotificationPriority;
    targetId: string;
    targetType: string;
    title?: string;
    message: string;
    actionData?: NotificationActionData;
  }): Promise<AppNotificationRecord | null> {
    const {
      recipientId,
      actorId,
      actorName,
      actorAvatar,
      type,
      priority = 'normal',
      targetId,
      targetType,
      title,
      message,
      actionData = {}
    } = params;

    if (!recipientId || recipientId === 'guest' || recipientId === 'all_community_users') {
      return null;
    }

    // Rule 1: Never notify self for standard social events (security_alert and explicit self-tests are allowed)
    if (recipientId === actorId && type !== 'security_alert' && !actionData?.isTest) {
      return null;
    }

    // Client-side rapid burst guard before hitting network
    const idempotencyKey = `${actorId || 'self'}_${type}_${targetId}`;
    const lastEventTime = this.recentEventsCache.get(idempotencyKey);
    const now = Date.now();

    if (lastEventTime && now - lastEventTime < 25000 && type === 'reaction') {
      return null;
    }
    this.recentEventsCache.set(idempotencyKey, now);

    const deepLink = this.resolveDeepLink(type, targetId, actionData);
    const enrichedActionData: NotificationActionData = {
      ...actionData,
      deepLink
    };

    const currentUser = auth.currentUser;
    if (!currentUser) {
      console.warn("Notification dispatch skipped: user is not authenticated.");
      return null;
    }

    let completeRecord: AppNotificationRecord | null = null;

    try {
      const idToken = await currentUser.getIdToken();
      const response = await fetch('/api/notifications/dispatch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`
        },
        body: JSON.stringify({
          recipientId,
          actorName,
          actorAvatar,
          type,
          priority,
          targetId: targetId || 'general',
          targetType: targetType || 'system',
          title: title || this.getDefaultTitle(type),
          message,
          actionData: enrichedActionData,
          idempotencyKey
        })
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        console.warn("Server notification dispatch rejected:", response.status, errBody?.code || errBody?.error);
        return null;
      }

      const payload = await response.json();
      if (!payload || payload.status === 'skipped' || !payload.notification) {
        return null;
      }

      const srv = payload.notification;
      const createdAtMs = typeof srv.createdAt === 'number'
        ? srv.createdAt
        : typeof srv.createdAt === 'string'
          ? (Date.parse(srv.createdAt) || now)
          : now;
      const expiresAtMs = typeof srv.expiresAt === 'number'
        ? srv.expiresAt
        : typeof srv.expiresAt === 'string'
          ? (Date.parse(srv.expiresAt) || (now + 30 * 24 * 60 * 60 * 1000))
          : (now + 30 * 24 * 60 * 60 * 1000);

      completeRecord = {
        id: srv.id,
        userId: srv.recipientId || srv.userId || recipientId,
        actorId: srv.actorId || currentUser.uid,
        actorName: srv.actorName || actorName,
        actorAvatar: srv.actorAvatar || actorAvatar,
        type: (srv.type as NotificationType) || type,
        priority: (srv.priority as NotificationPriority) || priority,
        targetId: srv.targetId || targetId,
        targetType: srv.targetType || targetType,
        title: srv.title || title || this.getDefaultTitle(type),
        message: srv.message || message,
        read: Boolean(srv.read),
        isPinned: Boolean(srv.isPinned),
        actionStatus: type === 'friend_request' ? 'pending' : undefined,
        actionData: srv.actionData || enrichedActionData,
        createdAt: createdAtMs,
        expiresAt: expiresAtMs,
        idempotencyKey
      };

      // Trigger background FCM push when applicable using authenticated token
      fetch('/api/fcm/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`
        },
        body: JSON.stringify({
          recipientId,
          title: completeRecord.title || 'আমাদের পুঠিয়া নোটিফিকেশন',
          body: completeRecord.message,
          icon: completeRecord.actorAvatar || '/pwa-192x192.png',
          type,
          priority: completeRecord.priority,
          data: {
            ...enrichedActionData,
            deepLink,
            url: deepLink,
            actorId: completeRecord.actorId,
            actorName: completeRecord.actorName,
            actorAvatar: completeRecord.actorAvatar
          },
          url: deepLink
        })
      }).catch(() => {});
    } catch (err) {
      console.warn("Notification dispatch network error:", err);
      return null;
    }

    // Only emit local UI event if the notification is for the current user (e.g. security alert / self test)
    if (typeof window !== 'undefined' && completeRecord && recipientId === currentUser.uid) {
      window.dispatchEvent(new CustomEvent('adda_new_notification', { detail: completeRecord }));
      const prefs = this.getUserPreferences(currentUser.uid);
      const inDnd = this.isInDndTime(prefs);
      if (!inDnd && prefs.soundEnabled) {
        this.playNotificationSound(completeRecord.priority);
      }
    }

    return completeRecord;
  }

  /**
   * Smart Grouping: E.g., "রহিম এবং আরও ২৪ জন..."
   */
  public groupNotifications(notifs: AppNotificationRecord[]): AppNotificationRecord[] {
    const groupedMap = new Map<string, AppNotificationRecord[]>();

    notifs.forEach(notif => {
      // Only group reactions and comments on same target
      if (['reaction', 'comment'].includes(notif.type) && notif.targetId) {
        const groupKey = `${notif.type}_${notif.targetId}`;
        const existing = groupedMap.get(groupKey) || [];
        existing.push(notif);
        groupedMap.set(groupKey, existing);
      }
    });

    const result: AppNotificationRecord[] = [];
    const processedGroupKeys = new Set<string>();

    notifs.forEach(notif => {
      if (['reaction', 'comment'].includes(notif.type) && notif.targetId) {
        const groupKey = `${notif.type}_${notif.targetId}`;
        if (processedGroupKeys.has(groupKey)) return;

        const cluster = groupedMap.get(groupKey);
        if (cluster && cluster.length > 1) {
          processedGroupKeys.add(groupKey);
          const lead = cluster[0];
          const otherCount = cluster.length - 1;
          const emoji = lead.actionData?.reactionEmoji || (lead.type === 'reaction' ? '❤️' : '💬');

          const groupedTitle = lead.type === 'reaction' 
            ? `${lead.actorName} এবং আরও ${this.toBengaliNumber(otherCount)} জন আপনার পোস্টে রিঅ্যাক্ট করেছেন ${emoji}`
            : `${lead.actorName} এবং আরও ${this.toBengaliNumber(otherCount)} জন আপনার পোস্টে মন্তব্য করেছেন 💬`;

          result.push({
            ...lead,
            actorName: `${lead.actorName} +${otherCount}`,
            message: groupedTitle,
            actionData: {
              ...lead.actionData,
              aggregateCount: cluster.length,
              aggregateActors: cluster.map(c => ({ id: c.actorId, name: c.actorName, avatar: c.actorAvatar }))
            }
          });
          return;
        }
      }
      result.push(notif);
    });

    return result;
  }

  /**
   * Admin Broadcast System Notification (Server-Authoritative Flow via POST /api/admin/notifications/broadcast)
   */
  public async broadcastAdminAnnouncement(params: {
    adminId: string;
    adminName: string;
    title: string;
    message: string;
    priority: NotificationPriority;
    targetAudience: 'all' | 'verified' | 'moderators' | 'citizens' | 'business' | 'donors' | 'premium';
    reason?: string;
    deepLink?: string;
    imageUrl?: string;
  }): Promise<{ success: boolean; deliveredCount: number; auditId: string }> {
    const { title, message, priority, targetAudience, reason, deepLink, imageUrl } = params;

    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error("ব্রডকাস্ট পাঠানোর জন্য লগইন করা আবশ্যক।");
    }

    const idToken = await currentUser.getIdToken();
    const response = await fetch('/api/admin/notifications/broadcast', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${idToken}`
      },
      body: JSON.stringify({
        title: title || 'জরুরি সিস্টেম ঘোষণা',
        message,
        priority,
        targetAudience,
        reason: reason || 'Official Broadcast',
        deepLink,
        imageUrl
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.success) {
      throw new Error(data?.error || "ব্রডকাস্ট নোটিফিকেশন পাঠানো সম্ভব হয়নি।");
    }

    return {
      success: true,
      deliveredCount: typeof data.deliveredCount === 'number' ? data.deliveredCount : 0,
      auditId: typeof data.auditId === 'string' ? data.auditId : ''
    };
  }

  private getDefaultTitle(type: NotificationType): string {
    switch (type) {
      case 'reaction': return 'নতুন প্রতিক্রিয়া ❤️';
      case 'comment': return 'নতুন মন্তব্য 💬';
      case 'reply': return 'মন্তব্যের উত্তর ↩️';
      case 'friend_request': return 'বন্ধুর অনুরোধ 👤';
      case 'friend_request_accepted': return 'অনুরোধ গৃহীত হয়েছে ✅';
      case 'follow': return 'নতুন ফলোয়ার ➕';
      case 'mention': return 'আপনাকে মেনশন করা হয়েছে 👀';
      case 'message': return 'নতুন বার্তা 📩';
      case 'group_activity': return 'গ্রুপ আপডেট 👥';
      case 'page_activity': return 'পেজ আপডেট 📄';
      case 'reel_interaction': return 'রিল আপডেট 🎬';
      case 'story_interaction': return 'স্টোরি আপডেট 📸';
      case 'live': return 'লাইভ শুরু হয়েছে 🔴';
      case 'event': return 'ইভেন্ট আমন্ত্রণ 📅';
      case 'marketplace': return 'মার্কেটপ্লেস আপডেট 🛒';
      case 'moderation': return 'মডারেশন নোটিশ 🚩';
      case 'security_alert': return 'নিরাপত্তা সতর্কতা 🛡️';
      case 'system_notification': return 'সিস্টেম নোটিশ ⚙️';
      default: return 'নোটিফিকেশন';
    }
  }

  private toBengaliNumber(num: number): string {
    const bengaliDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
    return num.toString().split('').map(digit => {
      const parsed = parseInt(digit);
      return isNaN(parsed) ? digit : bengaliDigits[parsed];
    }).join('');
  }
}

export const notificationService = new NotificationService();

// Legacy export for backward compatibility
export const sendNotification = async (
  recipientId: string,
  actorId: string,
  actorName: string,
  actorAvatar: string,
  type: string,
  targetId: string,
  targetType: string,
  message: string
) => {
  return notificationService.dispatchNotification({
    recipientId,
    actorId,
    actorName,
    actorAvatar,
    type: (type.toLowerCase() as NotificationType) || 'system_notification',
    targetId,
    targetType,
    message
  });
};
