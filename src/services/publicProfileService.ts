import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase';

/**
 * Sanitized public-only user profile fields safe for unauthenticated read.
 * NEVER include phone, email, address, village, fcmTokens, lastFcmToken,
 * nidNumber, password, permissions, walletBalance, or block/ban flags.
 */
export interface PublicProfileDoc {
  uid: string;
  name: string;
  displayName?: string;
  username?: string;
  nickname?: string;
  photoURL?: string;
  photoUrl?: string;
  avatarUrl?: string;
  coverURL?: string;
  coverUrl?: string;
  bio?: string;
  statusNote?: string;
  union?: string;
  upazila?: string;
  occupation?: string;
  profession?: string;
  education?: string;
  badges?: string[];
  stars?: number;
  points?: number;
  roleLabel?: string;
  isVerified?: boolean;
  verified?: boolean;
  accountVerifiedAwarded?: boolean;
  profileCompleteAwarded?: boolean;
  authorBadge?: boolean;
  isBloodDonor?: boolean;
  bloodGroup?: string;
  isOnline?: boolean;
  lastSeen?: number;
  followersCount?: number;
  followingCount?: number;
  friendsCount?: number;
  postCount?: number;
  profileViews?: number;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Sanitized public-only blood donor fields safe for unauthenticated read.
 * NEVER include phone, address, email, or nidOrId.
 */
export interface PublicBloodDonorDoc {
  id: string;
  userId?: string;
  name: string;
  bloodGroup: string;
  area?: string;
  union?: string;
  lastDonation?: string;
  isAvailable: boolean;
  donationsCount?: number;
  totalDonations?: number;
  verificationStatus?: string;
  verified?: boolean;
  status?: string;
  createdAt?: string | number | Record<string, unknown>;
  updatedAt?: string;
}

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'সুপার অ্যাডমিন',
  admin: 'অ্যাডমিন',
  moderator: 'মডারেটর',
  editor: 'এডিটর',
  staff: 'টিম সদস্য',
  merchant: 'মার্চেন্ট',
  doctor: 'ডাক্তার',
  donor: 'রক্তদাতা',
  user: 'নাগরিক',
  citizen: 'নাগরিক',
};

function stripUndefined<T extends Record<string, any>>(obj: T): Partial<T> {
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) clean[k] = v;
  }
  return clean as Partial<T>;
}

function capStr(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  return val.trim().slice(0, maxLen);
}

/**
 * Builds a strictly sanitized public profile document from a user profile object.
 */
export function buildPublicProfilePayload(uid: string, raw: Record<string, any>): Partial<PublicProfileDoc> {
  const name = capStr(raw.name || raw.displayName || raw.fullName, 100) || 'সম্মানিত নাগরিক';
  const photo = capStr(raw.photoURL || raw.photoUrl || raw.avatarUrl || raw.photo || raw.avatar, 1500) || '';
  const cover = capStr(raw.coverURL || raw.coverUrl || raw.coverImage, 1500);
  const roleStr = typeof raw.role === 'string' ? raw.role.toLowerCase() : 'user';
  const badges = Array.isArray(raw.badges)
    ? raw.badges.filter((b): b is string => typeof b === 'string').slice(0, 20).map((b) => b.slice(0, 60))
    : undefined;

  return stripUndefined({
    uid,
    name,
    displayName: name,
    username: capStr(raw.username, 60)?.toLowerCase(),
    nickname: capStr(raw.nickname, 60),
    photoURL: photo,
    photoUrl: photo,
    avatarUrl: photo,
    coverURL: cover,
    coverUrl: cover,
    bio: capStr(raw.bio, 500),
    statusNote: capStr(raw.statusNote, 200),
    union: capStr(raw.union || raw.unionName, 80),
    upazila: capStr(raw.upazila, 80) || 'পুঠিয়া',
    occupation: capStr(raw.occupation, 100),
    profession: capStr(raw.profession, 100),
    education: capStr(raw.education, 150),
    badges,
    stars: typeof raw.stars === 'number' && Number.isFinite(raw.stars) ? raw.stars : undefined,
    points: typeof raw.points === 'number' && Number.isFinite(raw.points) ? raw.points : undefined,
    roleLabel: ROLE_LABELS[roleStr] || 'নাগরিক',
    isVerified: raw.isVerified === true || raw.verified === true || raw.verificationStatus === 'verified' ? true : undefined,
    verified: raw.verified === true || raw.isVerified === true || raw.verificationStatus === 'verified' ? true : undefined,
    accountVerifiedAwarded: typeof raw.accountVerifiedAwarded === 'boolean' ? raw.accountVerifiedAwarded : undefined,
    profileCompleteAwarded: typeof raw.profileCompleteAwarded === 'boolean' ? raw.profileCompleteAwarded : undefined,
    authorBadge: typeof raw.authorBadge === 'boolean' ? raw.authorBadge : undefined,
    isBloodDonor: typeof raw.isBloodDonor === 'boolean' ? raw.isBloodDonor : undefined,
    bloodGroup: capStr(raw.bloodGroup, 10),
    isOnline: typeof raw.isOnline === 'boolean' ? raw.isOnline : undefined,
    lastSeen: typeof raw.lastSeen === 'number' && Number.isFinite(raw.lastSeen) ? raw.lastSeen : undefined,
    followersCount: typeof raw.followersCount === 'number' ? raw.followersCount : undefined,
    followingCount: typeof raw.followingCount === 'number' ? raw.followingCount : undefined,
    friendsCount: typeof raw.friendsCount === 'number' ? raw.friendsCount : undefined,
    postCount: typeof raw.postCount === 'number' ? raw.postCount : undefined,
    profileViews: typeof raw.profileViews === 'number' ? raw.profileViews : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt.slice(0, 40) : undefined,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Syncs the sanitized public profile to `publicProfiles/{uid}`.
 * Safe to call non-blockingly on login, registration, and profile edits.
 */
export async function syncPublicProfile(uid: string, rawProfile: Record<string, any>): Promise<void> {
  if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) return;
  try {
    const payload = buildPublicProfilePayload(uid, rawProfile);
    await setDoc(doc(db, 'publicProfiles', uid), payload, { merge: true });
  } catch (err) {
    // Non-blocking: don't disrupt UX if rules/network reject optional verification fields
    console.warn('[publicProfileService] syncPublicProfile notice:', err);
    try {
      const minimal = buildPublicProfilePayload(uid, {
        name: rawProfile.name || rawProfile.displayName,
        username: rawProfile.username,
        photoURL: rawProfile.photoURL || rawProfile.photoUrl || rawProfile.avatarUrl,
        bio: rawProfile.bio,
        union: rawProfile.union || rawProfile.unionName,
        upazila: rawProfile.upazila,
        isBloodDonor: rawProfile.isBloodDonor,
        bloodGroup: rawProfile.bloodGroup,
        isOnline: rawProfile.isOnline,
        lastSeen: rawProfile.lastSeen,
      });
      await setDoc(doc(db, 'publicProfiles', uid), minimal, { merge: true });
    } catch {
      // Silently swallow fallback notice
    }
  }
}

/**
 * Builds a strictly sanitized public blood donor payload (NO phone, address, email, or nidOrId).
 */
export function buildPublicBloodDonorPayload(
  id: string,
  raw: Record<string, any>
): Partial<PublicBloodDonorDoc> {
  return stripUndefined({
    id,
    userId: capStr(raw.userId, 128),
    name: capStr(raw.name, 100) || 'রক্তদাতা',
    bloodGroup: capStr(raw.bloodGroup || raw.group, 10) || 'O+',
    area: capStr(raw.area || raw.union || raw.location, 100) || 'পুঠিয়া',
    union: capStr(raw.union || raw.unionName, 80),
    lastDonation: capStr(raw.lastDonation || raw.lastDonated || raw.lastDonate, 80),
    isAvailable: raw.isAvailable !== false && raw.status !== 'unavailable',
    donationsCount: typeof raw.donationsCount === 'number' ? raw.donationsCount : undefined,
    totalDonations: typeof raw.totalDonations === 'number' ? raw.totalDonations : undefined,
    verificationStatus: capStr(raw.verificationStatus, 30),
    verified: raw.verified === true || raw.verificationStatus === 'verified' ? true : undefined,
    status: capStr(raw.status, 30),
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Syncs sanitized blood donor metadata (NO phone/address) to `public_blood_donors/{id}`.
 */
export async function syncPublicBloodDonor(id: string, raw: Record<string, any>): Promise<void> {
  if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return;
  try {
    const payload = buildPublicBloodDonorPayload(id, raw);
    await setDoc(doc(db, 'public_blood_donors', id), payload, { merge: true });
  } catch (err) {
    console.warn('[publicProfileService] syncPublicBloodDonor notice:', err);
  }
}

export async function deletePublicBloodDonor(id: string): Promise<void> {
  if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return;
  try {
    await deleteDoc(doc(db, 'public_blood_donors', id));
  } catch (err) {
    console.warn('[publicProfileService] deletePublicBloodDonor notice:', err);
  }
}
