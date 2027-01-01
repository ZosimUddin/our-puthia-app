import { collection, addDoc, serverTimestamp, doc, getDoc, setDoc } from "firebase/firestore";
import { auth, db } from "../firebase";
import { logAuditActivity } from "./auditLogger";

export interface EmailDispatchResult {
  ok: boolean;
  sent?: boolean;
  sentCount?: number;
  matchedRecipients?: number;
  failedCount?: number;
  skippedDisabled?: boolean;
  skippedSynthetic?: boolean;
  alreadyVerified?: boolean;
  alreadySent?: boolean;
  reason?: string;
  providerError?: string;
  error?: string;
}

export interface WelcomeEmailData {
  to: string;
  name: string;
  phone?: string;
  stars?: number;
}

export interface PasswordResetEmailData {
  to: string;
  name?: string;
  resetLink?: string;
}

export interface SecurityAlertEmailData {
  to: string;
  name?: string;
  time?: string;
  device?: string;
  location?: string;
  reason?: string;
  securityLink?: string;
}

export interface ProfileReminderEmailData {
  to: string;
  name?: string;
  profileLink?: string;
}

export interface AnnouncementEmailData {
  to: string;
  name?: string;
  title: string;
  details: string;
  effectiveDate?: string;
  websiteLink?: string;
}

export interface EmailSettings {
  welcomeEmailEnabled: boolean;
  senderName: string;
  senderEmail: string;
  replyToEmail: string;
  supportEmail: string;
  websiteUrl: string;
  subjectTemplate: string;
  includeStarBonus: boolean;
  welcomeBonusStars: number;

  // Email Verification Config
  verificationEmailEnabled: boolean;
  verificationSubject: string;
  verificationButtonText: string;

  // Password Reset Email Config
  passwordResetEmailEnabled: boolean;
  passwordResetSubject: string;
  passwordResetButtonText: string;

  // Security Alert / Unusual Login Email Config
  securityAlertEmailEnabled: boolean;
  securityAlertSubject: string;
  securityAlertButtonText: string;

  // Profile Completion Reminder Email Config
  profileReminderEmailEnabled: boolean;
  profileReminderSubject: string;
  profileReminderButtonText: string;

  // Announcement & Website Update Email Config
  announcementEmailEnabled: boolean;
  announcementDefaultTitle: string;
  announcementDefaultDetails: string;
  announcementButtonText: string;

  // Urgent Blood Donation Alert Email Config
  bloodAlertEmailEnabled: boolean;
  bloodAlertSubject: string;
  bloodAlertButtonText: string;

  lastUpdated?: string;
  updatedBy?: string;
}

export const DEFAULT_EMAIL_SETTINGS: EmailSettings = {
  welcomeEmailEnabled: true,
  senderName: "আমাদের পুঠিয়া টিম",
  senderEmail: "support@ourputhia.com",
  replyToEmail: "support@ourputhia.com",
  supportEmail: "support@ourputhia.com",
  websiteUrl: "https://ourputhia.com",
  subjectTemplate: "আমাদের পুঠিয়া পরিবারে আপনাকে স্বাগতম! 💚",
  includeStarBonus: true,
  welcomeBonusStars: 20,

  verificationEmailEnabled: true,
  verificationSubject: "আপনার “আমাদের পুঠিয়া” অ্যাকাউন্টের ইমেইল যাচাই করুন ✉️",
  verificationButtonText: "ইমেইল ভেরিফাই করুন",

  passwordResetEmailEnabled: true,
  passwordResetSubject: "আমাদের পুঠিয়া | পাসওয়ার্ড পরিবর্তনের অনুরোধ",
  passwordResetButtonText: "পাসওয়ার্ড রিসেট করুন",

  securityAlertEmailEnabled: true,
  securityAlertSubject: "সতর্কতা: আপনার “আমাদের পুঠিয়া” অ্যাকাউন্টে নতুন বা অস্বাভাবিক লগইন কার্যক্রম শনাক্ত করা হয়েছে 🛡️",
  securityAlertButtonText: "অ্যাকাউন্টের নিরাপত্তা দেখুন",

  profileReminderEmailEnabled: true,
  profileReminderSubject: "আপনার “আমাদের পুঠিয়া” প্রোফাইল সম্পূর্ণ করুন 👤💚",
  profileReminderButtonText: "আমার প্রোফাইল সম্পূর্ণ করুন",

  announcementEmailEnabled: true,
  announcementDefaultTitle: "আমাদের পুঠিয়া পোর্টালে নতুন নাগরিক সেবা ও ফিচার সংযোজন",
  announcementDefaultDetails: "সম্মানিত নাগরিকগণের সুবিধার জন্য 'আমাদের পুঠিয়া' প্ল্যাটফর্মে রিয়েল-টাইম ব্লাড ইনভেন্টরি ট্র্যাকার ও জরুরি হটলাইন সেবা যুক্ত করা হয়েছে।",
  announcementButtonText: "ওয়েবসাইটে দেখুন",

  bloodAlertEmailEnabled: true,
  bloodAlertSubject: "🚨 জরুরি {bloodGroup} রক্তের প্রয়োজন — আমাদের পুঠিয়া",
  bloodAlertButtonText: "আমি রক্ত দিতে চাই"
};

/**
 * Retrieves email settings from Firestore or returns default configuration
 */
export async function getEmailSettings(): Promise<EmailSettings> {
  try {
    const snap = await getDoc(doc(db, "site_settings", "email_config"));
    if (snap.exists()) {
      return { ...DEFAULT_EMAIL_SETTINGS, ...snap.data() } as EmailSettings;
    }
  } catch (err) {
    console.warn("Could not fetch email settings, using defaults:", err);
  }
  return DEFAULT_EMAIL_SETTINGS;
}

/**
 * Updates email configuration settings in Firestore
 */
export async function updateEmailSettings(
  settings: Partial<EmailSettings>,
  adminUser?: { name?: string; email?: string }
): Promise<void> {
  try {
    const docRef = doc(db, "site_settings", "email_config");
    await setDoc(
      docRef,
      {
        ...settings,
        lastUpdated: new Date().toISOString(),
        updatedBy: adminUser?.name || adminUser?.email || "অ্যাডমিনিস্ট্রেটর"
      },
      { merge: true }
    );

    await logAuditActivity({
      action: "ইমেইল সেটিংস কনফিগারেশন আপডেট",
      details: `ওয়েলকাম: ${settings.welcomeEmailEnabled ? "অন" : "অফ"}, ঘোষণা: ${settings.announcementEmailEnabled ? "অন" : "অফ"}`,
      category: "system",
      severity: "info",
      customUser: adminUser?.name || "অ্যাডমিনিস্ট্রেটর"
    });
  } catch (error) {
    console.error("Error updating email settings:", error);
    throw error;
  }
}

/**
 * Generates an extraordinarily beautiful, mobile-responsive HTML welcome email template for 'Our Puthia'
 * Matching the exact wording, branding, and styling requested by the user.
 */
export function generateWelcomeEmailHtml(data: {
  name: string;
  email: string;
  phone?: string;
  stars?: number;
  appUrl?: string;
  senderName?: string;
  supportEmail?: string;
}): string {
  const appUrl = escapeEmailHtmlText(sanitizePreviewUrl(data.appUrl));
  const userName = escapeEmailHtmlText(data.name || "সম্মানিত নাগরিক");
  const senderName = escapeEmailHtmlText(data.senderName || "আমাদের পুঠিয়া টিম");
  const supportEmail = escapeEmailHtmlText(data.supportEmail || "support@ourputhia.com");

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>আমাদের পুঠিয়া পরিবারে আপনাকে স্বাগতম</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'SolaimanLipi', 'Hind Siliguri', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; color: #1e293b; line-height: 1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 32px 12px;">
    <tr>
      <td align="center">
        <!-- Main Container Card -->
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 28px; overflow: hidden; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.06); border: 1px solid #e2e8f0;">
          
          <!-- Premium Header Banner -->
          <tr>
            <td style="background: linear-gradient(135deg, #005a3e 0%, #007a55 50%, #004d33 100%); padding: 42px 30px 36px; text-align: center; color: #ffffff; position: relative;">
              <div style="display: inline-block; background-color: #ffffff; width: 72px; height: 72px; border-radius: 24px; line-height: 72px; margin-bottom: 16px; box-shadow: 0 8px 20px rgba(0,0,0,0.2);">
                <span style="font-size: 36px; line-height: 72px;">🏛️</span>
              </div>
              <h1 style="margin: 0; font-size: 28px; font-weight: 900; color: #ffffff; letter-spacing: -0.5px;">আমাদের পুঠিয়া</h1>
              <p style="margin: 8px 0 0; font-size: 13px; color: #a7f3d0; font-weight: 600; letter-spacing: 0.5px;">ঐতিহ্য ও আধুনিকতার ডিজিটাল নাগরিক প্ল্যাটফর্ম</p>
            </td>
          </tr>

          <!-- Main Email Body -->
          <tr>
            <td style="padding: 36px 32px 28px;">
              <div style="margin-bottom: 22px;">
                <h2 style="margin: 0 0 6px; font-size: 22px; font-weight: 800; color: #0f172a;">
                  প্রিয় ${userName},
                </h2>
                <div style="display: inline-block; background: #ecfdf5; border: 1px solid #a7f3d0; padding: 6px 14px; border-radius: 20px; font-size: 15px; font-weight: 800; color: #047857; margin-top: 4px;">
                  আমাদের পুঠিয়া পরিবারে আপনাকে স্বাগতম! 💚
                </div>
              </div>

              <p style="margin: 0 0 18px; font-size: 15px; line-height: 1.7; color: #334155;">
                আমাদের সঙ্গে যুক্ত হওয়ার জন্য আপনাকে অসংখ্য ধন্যবাদ। পুঠিয়ার মানুষ, ঐতিহ্য, সংস্কৃতি ও কমিউনিটির সঙ্গে সংযুক্ত থাকার এই যাত্রায় আপনাকে পাশে পেয়ে আমরা আনন্দিত।
              </p>

              <table role="presentation" width="100%" style="background: linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%); border-left: 4px solid #007a55; border-radius: 14px; margin: 20px 0 24px; box-shadow: 0 2px 6px rgba(0,0,0,0.02);">
                <tr>
                  <td style="padding: 16px 20px;">
                    <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #065f46; font-weight: 600;">
                      “আমাদের পুঠিয়া শুধু একটি ওয়েবসাইট নয়—এটি আমাদের এলাকার মানুষের সঙ্গে যুক্ত থাকার একটি সুন্দর উদ্যোগ।”
                    </p>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 28px; font-size: 15px; line-height: 1.7; color: #334155;">
                আশা করি, আমাদের এই প্ল্যাটফর্ম আপনার ভালো লাগবে এবং আপনি এখানকার বিভিন্ন সুবিধা উপভোগ করবেন।
              </p>

              <table role="presentation" width="100%" style="margin: 28px 0 32px;">
                <tr>
                  <td align="center">
                    <a href="${appUrl}/profile?edit=true" target="_blank" style="display: inline-block; background: linear-gradient(135deg, #007a55 0%, #005a3e 100%); color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 16px 36px; border-radius: 50px; box-shadow: 0 6px 18px rgba(0, 122, 85, 0.35); text-align: center; letter-spacing: 0.3px;">
                      👉 এখনই প্রোফাইল সম্পন্ন করুন ও সেবা দেখুন
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.7; color: #334155;">
                আপনার নতুন যাত্রা সুন্দর হোক। আমাদের পুঠিয়া পরিবারের সঙ্গে থাকুন, নিজের এলাকার সঙ্গে যুক্ত থাকুন। 💚
              </p>

              <div style="margin-bottom: 28px; padding-bottom: 24px; border-bottom: 1px dashed #cbd5e1;">
                <p style="margin: 0; font-size: 14px; color: #64748b;">আন্তরিক শুভেচ্ছান্তে,</p>
                <h4 style="margin: 4px 0 0; font-size: 16px; font-weight: 800; color: #007a55;">${senderName}</h4>
              </div>

              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 18px; padding: 20px 22px;">
                <p style="margin: 0 0 12px; font-size: 13px; font-weight: 700; color: #334155;">
                  যেকোনো মতামত, অভিযোগ বা প্রয়োজনে আমাদের সাথে যোগাযোগ করতে পারেন:
                </p>
                <table role="presentation" width="100%">
                  <tr>
                    <td style="padding: 4px 0; font-size: 13px; color: #475569;">
                      📧 <strong>ইমেইল:</strong> <a href="mailto:${supportEmail}" style="color: #007a55; text-decoration: none; font-weight: 600;">${supportEmail}</a>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 4px 0; font-size: 13px; color: #475569;">
                      🌐 <strong>ওয়েবসাইট:</strong> <a href="${appUrl}" target="_blank" style="color: #007a55; text-decoration: none; font-weight: 600;">${appUrl}</a>
                    </td>
                  </tr>
                </table>
                <div style="margin-top: 14px; padding-top: 12px; border-top: 1px solid #e2e8f0; font-size: 13px; font-weight: 700; color: #047857;">
                  🌿 সুস্থ থাকুন, সুন্দর থাকুন, পুঠিয়ার সাথেই থাকুন।
                </div>
              </div>
            </td>
          </tr>

          <tr>
            <td style="background-color: #f8fafc; padding: 22px 28px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
              <p style="margin: 0; font-weight: 500;">
                © 2026 আমাদের পুঠিয়া। সর্বস্বত্ব সংরক্ষিত।
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Generates an elegant, high-security HTML Password Reset email matching user's exact requested wording.
 */
export function generatePasswordResetEmailHtml(data: {
  name?: string;
  email: string;
  resetLink?: string;
  appUrl?: string;
  senderName?: string;
  buttonText?: string;
}): string {
  const rawAppUrl = sanitizePreviewUrl(data.appUrl);
  const appUrl = escapeEmailHtmlText(rawAppUrl);
  const userName = escapeEmailHtmlText(data.name || "ব্যবহারকারী");
  const resetLink = escapeEmailHtmlText(sanitizePreviewUrl(data.resetLink, `${rawAppUrl}/forgot-password`));
  const senderName = escapeEmailHtmlText(data.senderName || "আমাদের পুঠিয়া টিম");
  const buttonText = escapeEmailHtmlText(data.buttonText || "পাসওয়ার্ড রিসেট করুন");

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>আমাদের পুঠিয়া | পাসওয়ার্ড পরিবর্তনের অনুরোধ</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f3f6f4; font-family: 'Hind Siliguri', 'SolaimanLipi', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1e293b; line-height: 1.65;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f3f6f4; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 20px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);">
          <tr>
            <td style="padding: 24px 28px 18px; border-bottom: 1px solid #eef2ef; background-color: #ffffff;">
              <p style="margin: 0; font-size: 14px; font-weight: 800; color: #0e7a46;">আমাদের পুঠিয়া</p>
              <h1 style="margin: 6px 0 0; font-size: 24px; font-weight: 900; color: #0f172a; line-height: 1.3;">পাসওয়ার্ড রিসেট করুন</h1>
            </td>
          </tr>

          <tr>
            <td style="padding: 26px 28px 24px;">
              <p style="margin: 0 0 14px; font-size: 16px; font-weight: 700; color: #0f172a;">
                প্রিয় ${userName},
              </p>

              <p style="margin: 0 0 14px; font-size: 15px; color: #334155;">
                আপনার <strong>Our Puthia</strong> অ্যাকাউন্টের পাসওয়ার্ড পরিবর্তনের অনুরোধ পাওয়া গেছে।
              </p>

              <p style="margin: 0 0 22px; font-size: 15px; color: #334155;">
                আপনার অ্যাকাউন্টের নিরাপত্তা নিশ্চিত করতে নিচের বাটনে ক্লিক করে নতুন পাসওয়ার্ড সেট করুন।
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #edf7f1; border: 1px solid #ccebd8; border-radius: 16px; margin: 0 0 24px;">
                <tr>
                  <td align="center" style="padding: 22px 18px;">
                    <p style="margin: 0 0 14px; font-size: 15px; font-weight: 800; color: #0f172a;">
                      পাসওয়ার্ড পরিবর্তন করতে
                    </p>
                    <a href="${resetLink}" target="_blank" style="display: inline-block; background-color: #0e7a46; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 14px 32px; border-radius: 10px;">
                      ${buttonText}
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 10px; font-size: 15px; font-weight: 800; color: #0f172a;">
                নিরাপত্তা সংক্রান্ত গুরুত্বপূর্ণ তথ্য:
              </p>
              <ul style="margin: 0 0 22px; padding-left: 20px; font-size: 14px; color: #334155;">
                <li style="margin-bottom: 6px;">এই অনুরোধ আপনি না করে থাকলে ইমেইলটি উপেক্ষা করুন।</li>
                <li style="margin-bottom: 6px;">আপনার পাসওয়ার্ড বা রিসেট লিংক অন্য কারও সঙ্গে শেয়ার করবেন না।</li>
                <li>নিরাপত্তার জন্য রিসেট লিংকটি সীমিত সময়ের জন্য কার্যকর থাকবে।</li>
              </ul>

              <p style="margin: 0 0 4px; font-size: 14px; color: #475569;">ধন্যবাদান্তে,</p>
              <p style="margin: 0; font-size: 15px; font-weight: 800; color: #0f172a;">${senderName}</p>
            </td>
          </tr>

          <tr>
            <td style="background-color: #f8faf9; padding: 18px 28px; text-align: center; border-top: 1px solid #e2e8f0;">
              <p style="margin: 0 0 4px; font-size: 13px; font-weight: 700; color: #475569;">
                আমাদের পুঠিয়া | Our Puthia
              </p>
              <p style="margin: 0; font-size: 12px;">
                <a href="${appUrl}" target="_blank" style="color: #0e7a46; text-decoration: none; font-weight: 600;">${appUrl}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Converts a raw browser User-Agent string into a clean human-readable Bengali device/browser label.
 */
export function formatFriendlyDeviceName(rawUa?: string): string {
  const ua = String(rawUa || "").trim();
  if (!ua) return "ওয়েব ব্রাউজার / মোবাইল";
  if (!/Mozilla\/|AppleWebKit\/|KHTML|Gecko\/|Chrome\/|Safari\/|Firefox\/|Edg\//i.test(ua)) {
    return ua.slice(0, 80);
  }

  let os = "অজানা ডিভাইস";
  const androidMatch = ua.match(/Android\s*([0-9]+)?/i);
  if (androidMatch) {
    os = androidMatch[1] ? `Android ${androidMatch[1]} মোবাইল` : "Android মোবাইল";
  } else if (/iPhone/i.test(ua)) {
    os = "iPhone";
  } else if (/iPad/i.test(ua)) {
    os = "iPad";
  } else if (/Windows NT 10/i.test(ua)) {
    os = "Windows 10/11 পিসি";
  } else if (/Windows/i.test(ua)) {
    os = "Windows পিসি";
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = "Mac কম্পিউটার";
  } else if (/CrOS/i.test(ua)) {
    os = "Chromebook";
  } else if (/Linux/i.test(ua)) {
    os = "Linux কম্পিউটার";
  }

  let browser = "ওয়েব ব্রাউজার";
  if (/Edg\//i.test(ua)) {
    browser = "Microsoft Edge";
  } else if (/OPR\/|Opera/i.test(ua)) {
    browser = "Opera";
  } else if (/SamsungBrowser/i.test(ua)) {
    browser = "Samsung Internet";
  } else if (/Firefox\/|FxiOS/i.test(ua)) {
    browser = "Mozilla Firefox";
  } else if (/FBAN|FBAV|Instagram/i.test(ua)) {
    browser = "ইন-অ্যাপ ব্রাউজার";
  } else if (/Chrome\/|CriOS/i.test(ua)) {
    browser = "Google Chrome";
  } else if (/Safari\//i.test(ua)) {
    browser = "Safari";
  }

  return `${os} · ${browser}`;
}

/**
 * Generates an extraordinarily beautiful, mobile-responsive HTML Security Alert email template
 */
export function generateSecurityAlertEmailHtml(data: {
  name?: string;
  email: string;
  time?: string;
  device?: string;
  location?: string;
  appUrl?: string;
  securityLink?: string;
  senderName?: string;
  buttonText?: string;
}): string {
  const rawAppUrl = sanitizePreviewUrl(data.appUrl);
  const appUrl = escapeEmailHtmlText(rawAppUrl);
  const userName = escapeEmailHtmlText(data.name || data.email.split("@")[0] || "ব্যবহারকারী");
  const securityLink = escapeEmailHtmlText(sanitizePreviewUrl(data.securityLink, `${rawAppUrl}/account-security`));
  const senderName = escapeEmailHtmlText(data.senderName || "আমাদের পুঠিয়া নিরাপত্তা টিম");
  const buttonText = escapeEmailHtmlText(data.buttonText || "অ্যাকাউন্টের নিরাপত্তা দেখুন");
  const loginTime = escapeEmailHtmlText(
    data.time ||
      `${new Date().toLocaleString("bn-BD", {
        timeZone: "Asia/Dhaka",
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      })} (বাংলাদেশ সময়)`
  );
  const loginDevice = escapeEmailHtmlText(
    formatFriendlyDeviceName(
      data.device || (typeof window !== "undefined" ? window.navigator.userAgent : "")
    )
  );
  const loginLocation = escapeEmailHtmlText(data.location || "রিয়েল-টাইমে শনাক্ত করা হবে");

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>লগইন নিরাপত্তা সতর্কতা - আমাদের পুঠিয়া</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'SolaimanLipi', 'Hind Siliguri', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; color: #1e293b; line-height: 1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 28px; overflow: hidden; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.06); border: 1px solid #e2e8f0;">
          <tr>
            <td style="background: linear-gradient(135deg, #991b1b 0%, #b91c1c 50%, #7f1d1d 100%); padding: 38px 30px 34px; text-align: center; color: #ffffff;">
              <div style="display: inline-block; background-color: #ffffff; width: 68px; height: 68px; border-radius: 22px; line-height: 68px; margin-bottom: 14px; box-shadow: 0 6px 18px rgba(0,0,0,0.2);">
                <span style="font-size: 34px; line-height: 68px;">🛡️</span>
              </div>
              <h1 style="margin: 0; font-size: 26px; font-weight: 900; color: #ffffff; letter-spacing: -0.5px;">আমাদের পুঠিয়া</h1>
              <p style="margin: 6px 0 0; font-size: 13px; color: #fecaca; font-weight: 600;">অ্যাকাউন্ট নিরাপত্তা ও পর্যবেক্ষণ</p>
            </td>
          </tr>

          <tr>
            <td style="padding: 36px 32px 28px;">
              <h2 style="margin: 0 0 16px; font-size: 20px; font-weight: 800; color: #0f172a;">
                প্রিয় ${userName},
              </h2>

              <p style="margin: 0 0 20px; font-size: 15px; line-height: 1.7; color: #334155;">
                আপনার <strong>“আমাদের পুঠিয়া”</strong> অ্যাকাউন্টে একটি নতুন বা অস্বাভাবিক লগইন কার্যক্রম শনাক্ত করা হয়েছে।
              </p>

              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 18px; padding: 20px 22px; margin-bottom: 24px;">
                <h3 style="margin: 0 0 14px; font-size: 15px; font-weight: 800; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 8px;">
                  📋 লগইনের বিবরণ
                </h3>
                <table role="presentation" width="100%">
                  <tr>
                    <td style="padding: 6px 0; font-size: 14px; color: #475569;">
                      ⏰ <strong>সময়:</strong> <span style="color: #0f172a; font-weight: 600;">${loginTime}</span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; font-size: 14px; color: #475569;">
                      📱 <strong>ডিভাইস:</strong> <span style="color: #0f172a; font-weight: 600;">${loginDevice}</span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; font-size: 14px; color: #475569;">
                      📍 <strong>আনুমানিক অবস্থান:</strong> <span style="color: #0f172a; font-weight: 600;">${loginLocation}</span>
                    </td>
                  </tr>
                </table>
              </div>

              <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.7; color: #475569;">
                আপনি যদি নিজেই লগইন করে থাকেন, তাহলে এই বার্তাটি উপেক্ষা করতে পারেন।
              </p>

              <p style="margin: 0 0 24px; font-size: 14px; line-height: 1.7; color: #b91c1c; font-weight: 600;">
                আপনি যদি এই কার্যক্রম চিনতে না পারেন, তাহলে দ্রুত আপনার অ্যাকাউন্টের নিরাপত্তা পরীক্ষা করুন এবং প্রয়োজনে পাসওয়ার্ড পরিবর্তন করুন।
              </p>

              <table role="presentation" width="100%" style="margin: 24px 0 28px;">
                <tr>
                  <td align="center">
                    <a href="${securityLink}" target="_blank" style="display: inline-block; background: linear-gradient(135deg, #dc2626 0%, #991b1b 100%); color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 16px 38px; border-radius: 50px; box-shadow: 0 6px 18px rgba(220, 38, 38, 0.35); text-align: center; letter-spacing: 0.3px;">
                      👉 ${buttonText}
                    </a>
                  </td>
                </tr>
              </table>

              <div style="background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 14px; padding: 14px 18px; margin-bottom: 24px;">
                <p style="margin: 0; font-size: 13px; line-height: 1.6; color: #047857; font-weight: 600;">
                  🔒 আপনার ব্যক্তিগত তথ্য ও অ্যাকাউন্টের নিরাপত্তা রক্ষায় আমরা সচেষ্ট।
                </p>
              </div>

              <div style="margin-top: 26px; padding-top: 20px; border-top: 1px dashed #cbd5e1;">
                <p style="margin: 0; font-size: 14px; color: #64748b;">শুভেচ্ছান্তে,</p>
                <h4 style="margin: 4px 0 0; font-size: 16px; font-weight: 800; color: #991b1b;">${senderName}</h4>
                <p style="margin: 6px 0 0; font-size: 13px;">
                  🌐 <a href="${appUrl}" target="_blank" style="color: #007a55; text-decoration: none; font-weight: 600;">${appUrl}</a>
                </p>
              </div>
            </td>
          </tr>

          <tr>
            <td style="background-color: #f8fafc; padding: 22px 28px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
              <p style="margin: 0; font-weight: 500;">
                © 2026 আমাদের পুঠিয়া। সর্বস্বত্ব সংরক্ষিত।
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Generates an extraordinarily beautiful, mobile-responsive HTML Profile Completion Reminder email template
 */
export function generateProfileReminderEmailHtml(data: {
  name?: string;
  email: string;
  appUrl?: string;
  profileLink?: string;
  senderName?: string;
  buttonText?: string;
}): string {
  const rawAppUrl = sanitizePreviewUrl(data.appUrl);
  const appUrl = escapeEmailHtmlText(rawAppUrl);
  const userName = escapeEmailHtmlText(data.name || data.email.split("@")[0] || "ব্যবহারকারী");
  const profileLink = escapeEmailHtmlText(sanitizePreviewUrl(data.profileLink, `${rawAppUrl}/profile?edit=true`));
  const senderName = escapeEmailHtmlText(data.senderName || "আমাদের পুঠিয়া টিম");
  const buttonText = escapeEmailHtmlText(data.buttonText || "আমার প্রোফাইল সম্পূর্ণ করুন");

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>প্রোফাইল সম্পূর্ণ করুন - আমাদের পুঠিয়া</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'SolaimanLipi', 'Hind Siliguri', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; color: #1e293b; line-height: 1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 28px; overflow: hidden; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.06); border: 1px solid #e2e8f0;">
          <tr>
            <td style="background: linear-gradient(135deg, #005a3e 0%, #007a55 50%, #004d33 100%); padding: 38px 30px 34px; text-align: center; color: #ffffff;">
              <div style="display: inline-block; background-color: #ffffff; width: 68px; height: 68px; border-radius: 22px; line-height: 68px; margin-bottom: 14px; box-shadow: 0 6px 18px rgba(0,0,0,0.18);">
                <span style="font-size: 34px; line-height: 68px;">👤</span>
              </div>
              <h1 style="margin: 0; font-size: 26px; font-weight: 900; color: #ffffff; letter-spacing: -0.5px;">আমাদের পুঠিয়া</h1>
              <p style="margin: 6px 0 0; font-size: 13px; color: #a7f3d0; font-weight: 600;">নাগরিক প্রোফাইল ও কমিউনিটি পরিচিতি</p>
            </td>
          </tr>

          <tr>
            <td style="padding: 36px 32px 28px;">
              <h2 style="margin: 0 0 14px; font-size: 20px; font-weight: 800; color: #0f172a;">
                প্রিয় ${userName},
              </h2>

              <p style="margin: 0 0 18px; font-size: 15px; line-height: 1.7; color: #334155;">
                “আমাদের পুঠিয়া” পরিবারের সঙ্গে থাকার জন্য ধন্যবাদ! 💚
              </p>

              <p style="margin: 0 0 22px; font-size: 15px; line-height: 1.7; color: #334155;">
                আপনার প্রোফাইলের কিছু তথ্য এখনো যোগ করা বাকি রয়েছে। প্রোফাইলটি সম্পূর্ণ করলে অন্যরা আপনাকে সহজে চিনতে পারবেন এবং আমাদের কমিউনিটিতে আপনার পরিচিতি আরও সুন্দরভাবে তুলে ধরতে পারবেন।
              </p>

              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 18px; padding: 20px 22px; margin-bottom: 26px;">
                <h4 style="margin: 0 0 12px; font-size: 14px; font-weight: 800; color: #0f172a;">
                  আপনি চাইলে যোগ করতে পারেন:
                </h4>
                <table role="presentation" width="100%">
                  <tr>
                    <td style="padding: 6px 0; font-size: 14px; color: #475569;">
                      🖼️ আপনার প্রোফাইল ছবি
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; font-size: 14px; color: #475569;">
                      ✍️ আপনার পরিচিতি ও সংক্ষিপ্ত বিবরণ
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; font-size: 14px; color: #475569;">
                      ✨ আপনার পছন্দসই অন্যান্য প্রোফাইল তথ্য
                    </td>
                  </tr>
                </table>
              </div>

              <table role="presentation" width="100%" style="margin: 24px 0 28px;">
                <tr>
                  <td align="center">
                    <a href="${profileLink}" target="_blank" style="display: inline-block; background: linear-gradient(135deg, #007a55 0%, #005a3e 100%); color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 16px 38px; border-radius: 50px; box-shadow: 0 6px 18px rgba(0, 122, 85, 0.35); text-align: center; letter-spacing: 0.3px;">
                      👉 ${buttonText}
                    </a>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 14px; margin-bottom: 22px;">
                <tr>
                  <td style="padding: 14px 18px;">
                    <p style="margin: 0; font-size: 13px; line-height: 1.6; color: #166534; font-weight: 600;">
                      🔒 আপনার ব্যক্তিগত তথ্যের নিয়ন্ত্রণ আপনার হাতেই থাকবে। শুধু যে তথ্যগুলো শেয়ার করতে স্বাচ্ছন্দ্যবোধ করেন, সেগুলোই যোগ করুন।
                    </p>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.7; color: #334155; font-weight: 600;">
                আপনার অংশগ্রহণে আমাদের পুঠিয়া আরও প্রাণবন্ত হয়ে উঠুক!
              </p>

              <div style="margin-top: 26px; padding-top: 20px; border-top: 1px dashed #cbd5e1;">
                <p style="margin: 0; font-size: 14px; color: #64748b;">শুভেচ্ছান্তে,</p>
                <h4 style="margin: 4px 0 0; font-size: 16px; font-weight: 800; color: #007a55;">${senderName}</h4>
                <p style="margin: 6px 0 0; font-size: 13px;">
                  🌐 <a href="${appUrl}" target="_blank" style="color: #007a55; text-decoration: none; font-weight: 600;">${appUrl}</a>
                </p>
              </div>
            </td>
          </tr>

          <tr>
            <td style="background-color: #f8fafc; padding: 22px 28px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
              <p style="margin: 0; font-weight: 500;">
                © 2026 আমাদের পুঠিয়া। সর্বস্বত্ব সংরক্ষিত।
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Generates an extraordinarily beautiful, mobile-responsive HTML Official Announcement / Website Update email template
 * matching user's exact requested wording.
 */
export function generateAnnouncementEmailHtml(data: {
  name?: string;
  email: string;
  title: string;
  details: string;
  effectiveDate?: string;
  appUrl?: string;
  websiteLink?: string;
  senderName?: string;
  buttonText?: string;
}): string {
  const rawAppUrl = sanitizePreviewUrl(data.appUrl);
  const appUrl = escapeEmailHtmlText(rawAppUrl);
  const userName = escapeEmailHtmlText(data.name || data.email.split("@")[0] || "সম্মানিত ব্যবহারকারী");
  const websiteLink = escapeEmailHtmlText(sanitizePreviewUrl(data.websiteLink, rawAppUrl));
  const senderName = escapeEmailHtmlText(data.senderName || "আমাদের পুঠিয়া টিম");
  const buttonText = escapeEmailHtmlText(data.buttonText || "ওয়েবসাইটে দেখুন");
  const effectiveDate = escapeEmailHtmlText(data.effectiveDate || new Date().toLocaleDateString("bn-BD"));
  const safeTitle = escapeEmailHtmlText(data.title || "গুরুত্বপূর্ণ ঘোষণা");
  const safeDetails = escapeEmailHtmlText(data.details || "");

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle} - আমাদের পুঠিয়া</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'SolaimanLipi', 'Hind Siliguri', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; color: #1e293b; line-height: 1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 32px 12px;">
    <tr>
      <td align="center">
        <!-- Main Container Card -->
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 28px; overflow: hidden; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.06); border: 1px solid #e2e8f0;">
          
          <!-- Emerald Header Banner -->
          <tr>
            <td style="background: linear-gradient(135deg, #005a3e 0%, #007a55 50%, #004d33 100%); padding: 38px 30px 34px; text-align: center; color: #ffffff;">
              <div style="display: inline-block; background-color: #ffffff; width: 68px; height: 68px; border-radius: 22px; line-height: 68px; margin-bottom: 14px; box-shadow: 0 6px 18px rgba(0,0,0,0.18);">
                <span style="font-size: 34px; line-height: 68px;">📢</span>
              </div>
              <h1 style="margin: 0; font-size: 26px; font-weight: 900; color: #ffffff; letter-spacing: -0.5px;">আমাদের পুঠিয়া</h1>
              <p style="margin: 6px 0 0; font-size: 13px; color: #a7f3d0; font-weight: 600;">গুরুত্বপূর্ণ ওয়েবসাইট আপডেট ও ঘোষণা</p>
            </td>
          </tr>

          <!-- Main Email Body -->
          <tr>
            <td style="padding: 36px 32px 28px;">
              
              <!-- Greeting -->
              <h2 style="margin: 0 0 14px; font-size: 20px; font-weight: 800; color: #0f172a;">
                প্রিয় ${userName},
              </h2>

              <!-- Paragraph 1 -->
              <p style="margin: 0 0 16px; font-size: 15px; line-height: 1.7; color: #334155;">
                “আমাদের পুঠিয়া” ওয়েবসাইটের পক্ষ থেকে আপনাকে জানাই আন্তরিক শুভেচ্ছা।
              </p>

              <!-- Paragraph 2 -->
              <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.7; color: #334155;">
                আমাদের ওয়েবসাইটের গুরুত্বপূর্ণ আপডেট, নতুন সুবিধা এবং প্রয়োজনীয় পরিবর্তন সম্পর্কে আপনাকে অবহিত রাখতে এই বার্তাটি পাঠানো হয়েছে।
              </p>

              <!-- Announcement Details Card -->
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 20px; padding: 24px 22px; margin-bottom: 26px; box-shadow: 0 2px 8px rgba(0,0,0,0.02);">
                
                <!-- Title Header -->
                <div style="margin-bottom: 16px; padding-bottom: 12px; border-bottom: 1px solid #e2e8f0;">
                  <span style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: #007a55; letter-spacing: 0.5px; display: block; margin-bottom: 4px;">
                    ঘোষণার শিরোনাম:
                  </span>
                  <h3 style="margin: 0; font-size: 18px; font-weight: 800; color: #0f172a; line-height: 1.5;">
                    ${safeTitle}
                  </h3>
                </div>

                <!-- Details body -->
                <div style="margin-bottom: 16px;">
                  <span style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: #64748b; letter-spacing: 0.5px; display: block; margin-bottom: 6px;">
                    বিস্তারিত তথ্য:
                  </span>
                  <div style="font-size: 14px; line-height: 1.8; color: #334155; white-space: pre-line;">
                    ${safeDetails}
                  </div>
                </div>

                <!-- Effective Date -->
                <div style="background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 12px; padding: 10px 14px; display: inline-block;">
                  <span style="font-size: 12px; font-weight: 700; color: #047857;">
                    📅 <strong>কার্যকর হওয়ার তারিখ:</strong> ${effectiveDate}
                  </span>
                </div>

              </div>

              <!-- Notice -->
              <p style="margin: 0 0 22px; font-size: 14px; line-height: 1.7; color: #475569;">
                বিস্তারিত জানতে আমাদের ওয়েবসাইট ভিজিট করুন।
              </p>

              <!-- Prominent CTA Button -->
              <table role="presentation" width="100%" style="margin: 24px 0 28px;">
                <tr>
                  <td align="center">
                    <a href="${websiteLink}" target="_blank" style="display: inline-block; background: linear-gradient(135deg, #007a55 0%, #005a3e 100%); color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 16px 40px; border-radius: 50px; box-shadow: 0 6px 18px rgba(0, 122, 85, 0.35); text-align: center; letter-spacing: 0.3px;">
                      👉 ${buttonText}
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Appreciation message -->
              <p style="margin: 0 0 24px; font-size: 14px; line-height: 1.7; color: #334155; font-weight: 600;">
                আপনাদের সহযোগিতা ও ভালোবাসাই আমাদের এগিয়ে যাওয়ার অনুপ্রেরণা।
              </p>

              <!-- Signoff -->
              <div style="margin-top: 26px; padding-top: 20px; border-top: 1px dashed #cbd5e1;">
                <p style="margin: 0; font-size: 14px; color: #64748b;">ধন্যবাদান্তে,</p>
                <h4 style="margin: 4px 0 0; font-size: 16px; font-weight: 800; color: #007a55;">${senderName}</h4>
                <p style="margin: 6px 0 0; font-size: 13px;">
                  🌐 <a href="${appUrl}" target="_blank" style="color: #007a55; text-decoration: none; font-weight: 600;">${appUrl}</a>
                </p>
              </div>

            </td>
          </tr>

          <!-- Footer Section -->
          <tr>
            <td style="background-color: #f8fafc; padding: 22px 28px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
              <p style="margin: 0 0 6px; font-weight: 500;">
                এই ইমেইলটি ওয়েবসাইটের গুরুত্বপূর্ণ তথ্য জানানোর জন্য পাঠানো হয়েছে।
              </p>
              <p style="margin: 0; font-size: 11px; color: #94a3b8;">
                © 2026 আমাদের পুঠিয়া। সর্বস্বত্ব সংরক্ষিত।
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function escapeEmailHtmlText(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizePreviewUrl(raw: string | undefined, fallback = "https://ourputhia.com"): string {
  const candidate = (raw || "").trim();
  if (!candidate) return fallback;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // Fallback
  }
  return fallback;
}

export function generateVerificationEmailHtml(data: {
  name?: string;
  email: string;
  verifyLink?: string;
  appUrl?: string;
  senderName?: string;
  buttonText?: string;
}): string {
  const appUrl = sanitizePreviewUrl(data.appUrl);
  const safeUrl = escapeEmailHtmlText(appUrl);
  const safeName = escapeEmailHtmlText(data.name || data.email.split("@")[0] || "সম্মানিত নাগরিক");
  const safeEmail = escapeEmailHtmlText(data.email || "user@example.com");
  const safeLink = escapeEmailHtmlText(sanitizePreviewUrl(data.verifyLink, `${appUrl}/auth/action?mode=verifyEmail&lang=bn`));
  const safeBtn = escapeEmailHtmlText(data.buttonText || "ইমেইল ভেরিফাই করুন");
  const safeSender = escapeEmailHtmlText(data.senderName || "আমাদের পুঠিয়া টিম");

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ইমেইল ঠিকানা যাচাই করুন - আমাদের পুঠিয়া</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f3f6f4; font-family: 'Hind Siliguri', 'SolaimanLipi', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1e293b; line-height: 1.65;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f3f6f4; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 22px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);">
          <tr>
            <td style="background: linear-gradient(135deg, #005a3e 0%, #007a55 60%, #004d33 100%); padding: 28px 28px 24px; text-align: center; color: #ffffff;">
              <p style="margin: 0; font-size: 13px; font-weight: 800; color: #a7f3d0;">আমাদের পুঠিয়া • অ্যাকাউন্ট নিরাপত্তা</p>
              <h1 style="margin: 8px 0 0; font-size: 24px; font-weight: 900; color: #ffffff;">✉️ ইমেইল ঠিকানা যাচাই করুন</h1>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px;">
              <p style="margin: 0 0 12px; font-size: 16px; font-weight: 800; color: #0f172a;">প্রিয় ${safeName},</p>
              <p style="margin: 0 0 14px; font-size: 15px; color: #334155;">
                “আমাদের পুঠিয়া” পোর্টালে আপনার ইমেইল ঠিকানা (<strong>${safeEmail}</strong>) যাচাই করার জন্য নিচের বাটনে ক্লিক করুন।
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #edf7f1; border: 1px solid #ccebd8; border-radius: 16px; margin: 22px 0;">
                <tr>
                  <td align="center" style="padding: 22px 18px;">
                    <a href="${safeLink}" target="_blank" style="display: inline-block; background-color: #0e7a46; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 14px 34px; border-radius: 12px;">
                      ✅ ${safeBtn}
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 16px; font-size: 13px; color: #475569;">
                আপনি যদি এই অ্যাকাউন্ট তৈরি বা ইমেইল পরিবর্তনের অনুরোধ না করে থাকেন, তাহলে এই বার্তাটি উপেক্ষা করুন।
              </p>
              <p style="margin: 0 0 4px; font-size: 14px; color: #64748b;">শুভেচ্ছান্তে,</p>
              <p style="margin: 0; font-size: 15px; font-weight: 800; color: #007a55;">${safeSender}</p>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f8fafc; padding: 18px 28px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
              <a href="${safeUrl}" target="_blank" style="color: #0e7a46; text-decoration: none; font-weight: 700;">${safeUrl}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function generateBloodAlertEmailHtml(data: {
  donorName?: string;
  bloodGroup: string;
  patientName: string;
  units: string;
  hospital: string;
  neededTime: string;
  contactName: string;
  contactPhone: string;
  reason?: string;
  appUrl?: string;
  buttonText?: string;
}): string {
  const safeDonor = escapeEmailHtmlText(data.donorName || "সম্মানিত রক্তদাতা");
  const safeGroup = escapeEmailHtmlText(data.bloodGroup || "B+");
  const safePatient = escapeEmailHtmlText(data.patientName || "জরুরি রোগী");
  const safeUnits = escapeEmailHtmlText(data.units || "১ ব্যাগ");
  const safeHospital = escapeEmailHtmlText(data.hospital || "পুঠিয়া উপজেলা স্বাস্থ্য কমপ্লেক্স");
  const safeTime = escapeEmailHtmlText(data.neededTime || "অতি জরুরি");
  const safeContact = escapeEmailHtmlText(data.contactName || "যোগাযোগকারী");
  const safePhone = escapeEmailHtmlText(data.contactPhone || "01700000000");
  const cleanTel = (data.contactPhone || "").replace(/[^\d+]/g, "");
  const safeReason = escapeEmailHtmlText(data.reason || "");
  const safeButton = escapeEmailHtmlText(data.buttonText || "আমি রক্ত দিতে চাই");
  const appUrl = data.appUrl || "https://ourputhia.com";

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>জরুরি রক্তদান অ্যালার্ট — আমাদের পুঠিয়া</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8f5f5; font-family: 'Hind Siliguri', 'SolaimanLipi', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #1e293b; line-height: 1.65;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f8f5f5; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 22px; overflow: hidden; border: 1px solid #fecdd3; box-shadow: 0 10px 28px rgba(190, 18, 60, 0.08);">
          <tr>
            <td style="background: linear-gradient(135deg, #b91c1c 0%, #dc2626 60%, #991b1b 100%); padding: 26px 28px; color: #ffffff;">
              <p style="margin: 0; font-size: 13px; font-weight: 800; color: #fecaca;">আমাদের পুঠিয়া • ব্লাড ডোনার নেটওয়ার্ক</p>
              <h1 style="margin: 8px 0 0; font-size: 24px; font-weight: 900; color: #ffffff; line-height: 1.3;">🚨 জরুরি রক্তের প্রয়োজন (${safeGroup})</h1>
            </td>
          </tr>
          <tr>
            <td style="padding: 26px 28px 24px;">
              <p style="margin: 0 0 12px; font-size: 16px; font-weight: 800; color: #0f172a;">প্রিয় ${safeDonor},</p>
              <p style="margin: 0 0 18px; font-size: 15px; color: #334155;">
                পুঠিয়ায় একজন রোগীর জন্য জরুরি ভিত্তিতে <strong style="color: #dc2626;">${safeGroup}</strong> গ্রুপের রক্তের প্রয়োজন হয়েছে। আপনার এক ব্যাগ রক্ত বাঁচাতে পারে একটি মূল্যবান জীবন।
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #fff1f2; border: 1px solid #fecdd3; border-radius: 16px; margin: 0 0 22px;">
                <tr>
                  <td style="padding: 18px 20px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size: 14px; color: #1e293b;">
                      <tr><td style="padding: 5px 0; font-weight: 700; color: #64748b; width: 38%;">রক্তের গ্রুপ:</td><td style="padding: 5px 0; font-weight: 900; color: #dc2626; font-size: 16px;">${safeGroup} (${safeUnits})</td></tr>
                      <tr><td style="padding: 5px 0; font-weight: 700; color: #64748b;">রোগীর নাম:</td><td style="padding: 5px 0; font-weight: 800; color: #0f172a;">${safePatient}</td></tr>
                      <tr><td style="padding: 5px 0; font-weight: 700; color: #64748b;">হাসপাতাল / স্থান:</td><td style="padding: 5px 0; font-weight: 800; color: #0f172a;">${safeHospital}</td></tr>
                      <tr><td style="padding: 5px 0; font-weight: 700; color: #64748b;">প্রয়োজনের সময়:</td><td style="padding: 5px 0; font-weight: 800; color: #0f172a;">${safeTime}</td></tr>
                      <tr><td style="padding: 5px 0; font-weight: 700; color: #64748b;">যোগাযোগ:</td><td style="padding: 5px 0; font-weight: 800; color: #0f172a;">${safeContact} (${safePhone})</td></tr>
                      ${safeReason ? `<tr><td style="padding: 5px 0; font-weight: 700; color: #64748b; vertical-align: top;">বিবরণ:</td><td style="padding: 5px 0; color: #334155;">${safeReason}</td></tr>` : ""}
                    </table>
                  </td>
                </tr>
              </table>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin: 0 0 22px;">
                <tr>
                  <td align="center">
                    ${cleanTel.length >= 6 ? `<a href="tel:${escapeEmailHtmlText(cleanTel)}" style="display: inline-block; background-color: #dc2626; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 13px 26px; border-radius: 12px; margin: 4px 6px;">📞 সরাসরি কল করুন</a>` : ""}
                    <a href="${escapeEmailHtmlText(appUrl)}/blood-donor" target="_blank" style="display: inline-block; background-color: #0e7a46; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 800; padding: 13px 26px; border-radius: 12px; margin: 4px 6px;">🩸 ${safeButton}</a>
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 4px; font-size: 14px; color: #475569;">মানবতার পাশে থাকার জন্য ধন্যবাদ,</p>
              <p style="margin: 0; font-size: 15px; font-weight: 800; color: #0f172a;">আমাদের পুঠিয়া টিম</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function callUnifiedEmailApi(payload: Record<string, unknown>): Promise<EmailDispatchResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return { ok: false, error: "সেশন পাওয়া যায়নি। অনুগ্রহ করে লগইন করুন।" };
  }

  try {
    const idToken = await currentUser.getIdToken();
    const res = await fetch("/api/send-email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        reason: data?.reason,
        providerError: data?.providerError,
        error: data?.error || data?.providerError || `সার্ভার ত্রুটি (${res.status})`
      };
    }
    return { ok: Boolean(data?.ok), ...data };
  } catch (err: any) {
    return { ok: false, error: err?.message || "সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।" };
  }
}

function isSyntheticEmailAddress(email: string): boolean {
  const lower = (email || "").trim().toLowerCase();
  return !lower || lower.endsWith("@puthiadiary.com") || lower.endsWith("@ourputhia.com");
}

/**
 * Sends a real Bengali email verification link via Resend + Firebase Admin OOB generator.
 */
export async function sendVerificationEmail(options?: {
  testMode?: boolean;
  testEmail?: string;
  name?: string;
}): Promise<EmailDispatchResult> {
  const res = await callUnifiedEmailApi({
    type: "verify_email",
    mode: options?.testMode ? "test" : "single",
    ...(options?.testEmail ? { testEmail: options.testEmail.trim().toLowerCase() } : {}),
    ...(options?.name ? { name: options.name.trim() } : {})
  });

  if (res.ok && res.sent) {
    logAuditActivity({
      action: options?.testMode
        ? `টেস্ট ভেরিফিকেশন ইমেইল পাঠানো হয়েছে (${options.testEmail})`
        : "ইমেইল ভেরিফিকেশন লিংক পাঠানো হয়েছে",
      details: `প্রোভাইডার: Resend`,
      category: "security",
      severity: "info",
      customUser: options?.testMode ? "অ্যাডমিনিস্ট্রেটর" : "সিস্টেম বট"
    }).catch(() => {});
  }

  return res;
}

/**
 * Sends a welcome email directly via Resend (/api/send-email) with detailed diagnostics.
 */
export async function sendWelcomeEmailDetailed(
  data: WelcomeEmailData & { testMode?: boolean }
): Promise<EmailDispatchResult> {
  const recipientEmail = (data.to || "").trim().toLowerCase();
  if (!data.testMode && isSyntheticEmailAddress(recipientEmail)) {
    return { ok: true, sent: false, skippedSynthetic: true };
  }

  const res = await callUnifiedEmailApi({
    type: "welcome",
    mode: data.testMode ? "test" : "single",
    ...(data.testMode ? { testEmail: recipientEmail } : {}),
    name: data.name?.trim() || "সম্মানিত নাগরিক"
  });

  if (res.ok && res.sent) {
    logAuditActivity({
      action: `স্বাগতম ইমেইল পাঠানো হয়েছে (${recipientEmail})`,
      details: `প্রাপক: ${data.name || recipientEmail}, প্রোভাইডার: Resend`,
      category: "user",
      severity: "info",
      customUser: data.testMode ? "অ্যাডমিনিস্ট্রেটর" : "সিস্টেম বট"
    }).catch(() => {});
  }

  return res;
}

/**
 * Sends a welcome email directly via Resend (boolean wrapper for registration/login hooks).
 */
export async function sendWelcomeEmail(data: WelcomeEmailData): Promise<boolean> {
  const res = await sendWelcomeEmailDetailed(data);
  return Boolean(res.ok && res.sent);
}

/**
 * Queues a customized password reset email fallback to the Firestore 'mail' collection.
 */
export async function sendPasswordResetCustomEmail(data: PasswordResetEmailData): Promise<boolean> {
  const recipientEmail = (data.to || "").trim().toLowerCase();

  if (!recipientEmail || recipientEmail.endsWith("@puthiadiary.com")) {
    return false;
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(recipientEmail)) {
    return false;
  }

  try {
    const config = await getEmailSettings();

    if (!config.passwordResetEmailEnabled) {
      return false;
    }

    const userName = data.name || recipientEmail.split("@")[0] || "সম্মানিত নাগরিক";
    const appUrl = config.websiteUrl || "https://ourputhia.com";
    const subject = config.passwordResetSubject || "আপনার “আমাদের পুঠিয়া” অ্যাকাউন্টের পাসওয়ার্ড রিসেট করুন";
    const resetLink = data.resetLink || `${appUrl}/forgot-password`;

    const htmlContent = generatePasswordResetEmailHtml({
      name: userName,
      email: recipientEmail,
      resetLink,
      appUrl,
      senderName: config.senderName,
      buttonText: config.passwordResetButtonText || "নতুন পাসওয়ার্ড সেট করুন"
    });

    const plainText = `প্রিয় ${userName},

আপনার “আমাদের পুঠিয়া” (${recipientEmail}) অ্যাকাউন্টের পাসওয়ার্ড রিসেট করার জন্য অনুরোধ করা হয়েছে।

নিরাপদে নতুন পাসওয়ার্ড সেট করতে নিচের লিংকটিতে যান:
${resetLink}

শুভেচ্ছান্তে,
${config.senderName}
🌐 ${appUrl}`;

    await addDoc(collection(db, "mail"), {
      to: [recipientEmail],
      from: config.senderEmail ? `"${config.senderName}" <${config.senderEmail}>` : undefined,
      replyTo: config.replyToEmail || config.senderEmail,
      message: {
        subject,
        text: plainText,
        html: htmlContent
      },
      type: "password_reset_email",
      recipientName: userName,
      recipientEmail,
      createdAt: serverTimestamp(),
      status: "pending"
    });

    return true;
  } catch (error) {
    console.warn("Could not queue password reset email:", error);
    return false;
  }
}

/**
 * Sends a security alert email via Resend (/api/send-email) with detailed diagnostics.
 */
export async function sendSecurityAlertEmailDetailed(
  data: SecurityAlertEmailData & { testMode?: boolean }
): Promise<EmailDispatchResult> {
  const recipientEmail = (data.to || "").trim().toLowerCase();
  if (!data.testMode && isSyntheticEmailAddress(recipientEmail)) {
    return { ok: true, sent: false, skippedSynthetic: true };
  }

  const device = formatFriendlyDeviceName(
    data.device || (typeof window !== "undefined" ? window.navigator.userAgent : "")
  );

  const res = await callUnifiedEmailApi({
    type: "security_alert",
    mode: data.testMode ? "test" : "single",
    ...(data.testMode ? { testEmail: recipientEmail } : {}),
    name: data.name?.trim() || "সম্মানিত ব্যবহারকারী",
    ...(data.time ? { time: data.time } : {}),
    device,
    ...(data.location ? { location: data.location } : {}),
    ...(data.reason ? { reason: data.reason } : {})
  });

  if (res.ok && res.sent) {
    logAuditActivity({
      action: `নিরাপত্তা সতর্কতা ইমেইল পাঠানো হয়েছে (${recipientEmail})`,
      details: `প্রাপক: ${data.name || recipientEmail}, ডিভাইস: ${device}`,
      category: "security",
      severity: "warning",
      customUser: data.testMode ? "অ্যাডমিনিস্ট্রেটর" : "নিরাপত্তা ইঞ্জিন"
    }).catch(() => {});
  }

  return res;
}

/**
 * Sends a security alert email directly via Resend (boolean wrapper).
 */
export async function sendSecurityAlertEmail(data: SecurityAlertEmailData): Promise<boolean> {
  const res = await sendSecurityAlertEmailDetailed(data);
  return Boolean(res.ok && res.sent);
}

/**
 * Sends a profile completion reminder test or live broadcast via Resend (/api/send-email).
 */
export async function sendProfileReminderEmailDetailed(
  data: Partial<ProfileReminderEmailData> & { testMode?: boolean; broadcast?: boolean }
): Promise<EmailDispatchResult> {
  const isTest = !data.broadcast;
  const recipientEmail = (data.to || "").trim().toLowerCase();

  const res = await callUnifiedEmailApi({
    type: "profile_reminder",
    mode: isTest ? "test" : "broadcast",
    ...(isTest ? { testEmail: recipientEmail } : {}),
    ...(data.name ? { name: data.name.trim() } : {})
  });

  if (res.ok && (res.sentCount || 0) > 0) {
    logAuditActivity({
      action: isTest
        ? `টেস্ট প্রোফাইল রিমাইন্ডার পাঠানো হয়েছে (${recipientEmail})`
        : `প্রোফাইল রিমাইন্ডার ব্রডকাস্ট সম্পন্ন (${res.sentCount} জন)`,
      details: `মোট প্রাপক: ${res.matchedRecipients || res.sentCount || 1}, প্রোভাইডার: Resend`,
      category: "user",
      severity: "info",
      customUser: "অ্যাডমিনিস্ট্রেটর"
    }).catch(() => {});
  }

  return res;
}

export async function sendProfileReminderEmail(data: ProfileReminderEmailData): Promise<boolean> {
  const res = await sendProfileReminderEmailDetailed({ ...data, testMode: true });
  return Boolean(res.ok && (res.sentCount || 0) > 0);
}

export async function sendProfileReminderBroadcast(): Promise<EmailDispatchResult> {
  return sendProfileReminderEmailDetailed({ broadcast: true });
}

/**
 * Sends an announcement/campaign test or live broadcast via Resend (/api/send-email).
 */
export async function sendAnnouncementEmailDetailed(
  data: Partial<AnnouncementEmailData> & { testMode?: boolean; broadcast?: boolean }
): Promise<EmailDispatchResult> {
  const isTest = !data.broadcast;
  const recipientEmail = (data.to || "").trim().toLowerCase();

  const res = await callUnifiedEmailApi({
    type: "announcement",
    mode: isTest ? "test" : "broadcast",
    ...(isTest ? { testEmail: recipientEmail } : {}),
    ...(data.name ? { name: data.name.trim() } : {}),
    ...(data.title ? { title: data.title } : {}),
    ...(data.details ? { details: data.details } : {}),
    ...(data.effectiveDate ? { effectiveDate: data.effectiveDate } : {}),
    ...(data.websiteLink ? { websiteLink: data.websiteLink } : {})
  });

  if (res.ok && (res.sentCount || 0) > 0) {
    logAuditActivity({
      action: isTest
        ? `টেস্ট ঘোষণা ইমেইল পাঠানো হয়েছে (${recipientEmail})`
        : `অফিসিয়াল ঘোষণা ব্রডকাস্ট সম্পন্ন (${res.sentCount} জন)`,
      details: `শিরোনাম: ${data.title || "ওয়েবসাইট ঘোষণা"}, প্রেরিত: ${res.sentCount || 1}`,
      category: "content",
      severity: "info",
      customUser: "অ্যাডমিনিস্ট্রেটর"
    }).catch(() => {});
  }

  return res;
}

export async function sendAnnouncementEmail(data: AnnouncementEmailData): Promise<boolean> {
  const res = await sendAnnouncementEmailDetailed({ ...data, testMode: true });
  return Boolean(res.ok && (res.sentCount || 0) > 0);
}

export async function sendAnnouncementBroadcast(data?: {
  title?: string;
  details?: string;
  effectiveDate?: string;
  websiteLink?: string;
}): Promise<EmailDispatchResult> {
  return sendAnnouncementEmailDetailed({ ...(data || {}), broadcast: true });
}
