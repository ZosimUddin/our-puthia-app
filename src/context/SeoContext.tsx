import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { useSiteSettings } from "./SiteSettingsContext";
import { SiteSettings } from "../types";

export type SeoScope = "global" | "template" | "page" | "override";

export const SEO_SCOPE_PRECEDENCE: Record<SeoScope, number> = {
  global: 0,
  template: 5,
  page: 10,
  override: 20,
};

export interface SEOProps {
  title?: string;
  description?: string;
  keywords?: string;
  image?: string;
  path?: string;
  type?: "website" | "article" | "profile" | "place" | "business";
  jsonLd?: Record<string, any> | Array<Record<string, any>>;
  noIndex?: boolean;
  robots?: string;
  scope?: SeoScope;
}

export const FALLBACK_TITLE = "আমাদের পুঠিয়া – ঐতিহ্য থেকে ডিজিটাল ভবিষ্যতের পথে";
export const FALLBACK_DESC =
  "পুঠিয়ার মানুষ, ইতিহাস, ঐতিহ্য, তথ্য ও প্রয়োজনীয় সেবাকে এক প্ল্যাটফর্মে যুক্ত করার ডিজিটাল উদ্যোগ।";
export const FALLBACK_KEYWORDS =
  "আমাদের পুঠিয়া, পুঠিয়া ডায়েরি, পুঠিয়া রাজবাড়ী, পুঠিয়া মন্দির কমপ্লেক্স, পুঠিয়া রাজশাহী, Puthia Rajbari, Puthia Upazila, Puthia Doctors, পুঠিয়া হাসপাতাল, বানেশ্বর বাজার, রাজশাহী পর্যটন";
export const FALLBACK_IMAGE = "https://ourputhia.com/puthia_og_banner.jpg";
export const PRIMARY_DOMAIN = "ourputhia.com";
export const SITE_URL = "https://ourputhia.com";

/**
 * Normalizes Bengali and Unicode strings for deterministic comparison:
 * - Unicode NFC composition (merging decomposed 'য' + '়' into 'য়')
 * - Strips zero-width characters (ZWNJ \u200C, ZWJ \u200D, BOM \uFEFF)
 * - Collapses consecutive whitespace into a single space and trims
 */
export const normalizeBengaliForComparison = (str: string): string => {
  if (!str || typeof str !== "string") return "";
  return str
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
};

/**
 * Checks whether the brand name exists as an affix (prefix or suffix) in the title.
 * Prevents duplicate brand concatenation while safely preserving titles where the brand name
 * appears naturally in the middle of a sentence.
 */
export const hasBrandAsAffix = (rawTitle: string, rawBrand: string): boolean => {
  const normTitle = normalizeBengaliForComparison(rawTitle);
  const normBrand = normalizeBengaliForComparison(rawBrand);

  if (!normTitle || !normBrand) return false;
  if (normTitle === normBrand) return true;

  const DELIMITER_REGEX_START = /^[\s\-–—|:;,./~•·।()[\]{}]+/;
  const DELIMITER_REGEX_END = /[\s\-–—|:;,./~•·।()[\]{}]+$/;

  // 1. Prefix Detection: title starts with brand name followed by space or title delimiter
  if (normTitle.startsWith(normBrand)) {
    const remainder = normTitle.slice(normBrand.length);
    if (remainder.length === 0 || DELIMITER_REGEX_START.test(remainder)) {
      return true;
    }
  }

  // 2. Suffix Detection: title ends with brand name preceded by space or title delimiter
  const strippedEndBrackets = normTitle.replace(/[\s)\]}।.]+$/, "");
  if (strippedEndBrackets.endsWith(normBrand)) {
    const leading = strippedEndBrackets.slice(0, strippedEndBrackets.length - normBrand.length);
    if (leading.length === 0 || DELIMITER_REGEX_END.test(leading) || /[\s(]$/.test(leading)) {
      return true;
    }
  }

  return false;
};

/**
 * Helper to inspect path segments for directory traversal patterns
 */
const hasDotTraversalPattern = (pathSegment: string): boolean => {
  if (/(^|[/\\])\.\.([/\\]|$)/.test(pathSegment)) return true;
  if (/(^|[/\\])%2e%2e([/\\]|$)/i.test(pathSegment)) return true;
  if (/(^|[/\\])\.%2e([/\\]|$)/i.test(pathSegment)) return true;
  if (/(^|[/\\])%2e\.([/\\]|$)/i.test(pathSegment)) return true;
  return false;
};

/**
 * Sanitizes and validates canonical URLs:
 * - Pre-parser traversal detection to prevent URL parser auto-normalization bypass
 * - Differentiates protocol-relative URLs (//host/path) from repeated slashes (///path, ////path)
 * - Applies up to 3 decode passes with strict fallback on residual obfuscated encoding
 * - Verifies HTTPS protocol, exact primary domain match, and denies custom ports/credentials
 * - Constructs output strictly from WHATWG URL parser's validated & normalized pathname
 */
export const sanitizeCanonicalUrl = (rawInput?: string): string => {
  if (!rawInput || typeof rawInput !== "string") {
    return SITE_URL;
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return SITE_URL;
  }

  // 1. Protocol Inspection: Only http and https allowed. Deny javascript:, data:, etc.
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== "http" && scheme !== "https") {
      return SITE_URL;
    }
  }

  // 2. Pre-Parser Path Isolation
  let pathWithQueryAndHash = "";

  if (/^https?:\/\//i.test(trimmed)) {
    const withoutScheme = trimmed.replace(/^https?:\/\//i, "");
    const firstDelimiterIdx = withoutScheme.search(/[/?#]/);
    if (firstDelimiterIdx === -1) {
      pathWithQueryAndHash = "/";
    } else {
      pathWithQueryAndHash = withoutScheme.slice(firstDelimiterIdx);
      if (!pathWithQueryAndHash.startsWith("/")) {
        pathWithQueryAndHash = "/" + pathWithQueryAndHash;
      }
    }
  } else if (trimmed.startsWith("//")) {
    if (!trimmed.startsWith("///")) {
      const withoutSlashes = trimmed.slice(2);
      const firstDelimiterIdx = withoutSlashes.search(/[/?#]/);
      if (firstDelimiterIdx === -1) {
        pathWithQueryAndHash = "/";
      } else {
        pathWithQueryAndHash = withoutSlashes.slice(firstDelimiterIdx);
        if (!pathWithQueryAndHash.startsWith("/")) {
          pathWithQueryAndHash = "/" + pathWithQueryAndHash;
        }
      }
    } else {
      pathWithQueryAndHash = trimmed;
    }
  } else {
    pathWithQueryAndHash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  }

  // 3. Separate Path from Query ('?') and Hash ('#')
  const queryOrHashIdx = pathWithQueryAndHash.search(/[?#]/);
  const rawPathOnly =
    queryOrHashIdx === -1 ? pathWithQueryAndHash : pathWithQueryAndHash.slice(0, queryOrHashIdx);

  // 4. Dot Traversal & Backslash Validation on Raw Path
  if (rawPathOnly.includes("\\") || /%5c/i.test(rawPathOnly)) {
    return SITE_URL;
  }

  if (hasDotTraversalPattern(rawPathOnly)) {
    return SITE_URL;
  }

  // Multi-layer decode check (bounded to max 3 passes)
  let currentDecoded = rawPathOnly;
  for (let pass = 0; pass < 3; pass++) {
    try {
      const nextDecoded = decodeURIComponent(currentDecoded);
      if (nextDecoded.includes("\\")) {
        return SITE_URL;
      }
      if (hasDotTraversalPattern(nextDecoded)) {
        return SITE_URL;
      }
      const segments = nextDecoded.split("/").filter(Boolean);
      for (const seg of segments) {
        if (seg === ".." || seg.toLowerCase() === "%2e%2e") {
          return SITE_URL;
        }
      }
      if (nextDecoded === currentDecoded) break;
      currentDecoded = nextDecoded;
    } catch {
      return SITE_URL;
    }
  }

  // After 3 passes, any residual %25, %2e, %2f, or %5c indicates deep obfuscation -> fallback
  if (/%(25|2e|2f|5c)/i.test(currentDecoded)) {
    return SITE_URL;
  }

  // 5. WHATWG URL Parser Verification (Host, Protocol, Port, Credentials)
  let parsedUrl: URL;
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      parsedUrl = new URL(trimmed);
    } else if (trimmed.startsWith("//") && !trimmed.startsWith("///")) {
      parsedUrl = new URL(`https:${trimmed}`);
    } else {
      const sanitizedRelativePath = rawPathOnly.replace(/^\/+/, "/");
      parsedUrl = new URL(sanitizedRelativePath, SITE_URL);
    }
  } catch {
    return SITE_URL;
  }

  // Protocol Check: Only https allowed
  if (parsedUrl.protocol !== "https:") {
    return SITE_URL;
  }

  // Hostname Check: Only PRIMARY_DOMAIN allowed
  if (parsedUrl.hostname.toLowerCase() !== PRIMARY_DOMAIN.toLowerCase()) {
    return SITE_URL;
  }

  // Port Check: Deny custom ports
  if (parsedUrl.port && parsedUrl.port !== "443") {
    return SITE_URL;
  }

  // Credentials Check: Deny username/password in URL
  if (parsedUrl.username || parsedUrl.password) {
    return SITE_URL;
  }

  // 6. Post-Parser Pathname Traversal Re-Validation
  if (hasDotTraversalPattern(parsedUrl.pathname)) {
    return SITE_URL;
  }
  const postSegments = parsedUrl.pathname.split("/").filter(Boolean);
  for (const seg of postSegments) {
    if (seg === ".." || seg.toLowerCase() === "%2e%2e") {
      return SITE_URL;
    }
  }

  // 7. Clean Output Construction from Parsed & Normalized Pathname
  const normalizedPathname = parsedUrl.pathname.replace(/\/+/g, "/").replace(/\/+$/, "");
  const canonicalPathname =
    !normalizedPathname || normalizedPathname === "/" ? "" : normalizedPathname;
  return `${SITE_URL}${canonicalPathname}`;
};

export function normalizePathname(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "/";
  const trimmed = raw.trim();
  if (!trimmed) return "/";

  let pathname = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      pathname = new URL(trimmed).pathname;
    } catch {
      return "/";
    }
  } else if (trimmed.startsWith("//") && !trimmed.startsWith("///")) {
    try {
      pathname = new URL(`https:${trimmed}`).pathname;
    } catch {
      return "/";
    }
  } else {
    const qIdx = trimmed.search(/[?#]/);
    pathname = qIdx === -1 ? trimmed : trimmed.slice(0, qIdx);
  }

  if (!pathname.startsWith("/")) {
    pathname = "/" + pathname;
  }
  pathname = pathname.replace(/\/+/g, "/").replace(/\/+$/, "");
  return pathname || "/";
}

export function extractExplicitMatchPathname(raw?: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== "http" && scheme !== "https") return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname.toLowerCase() !== PRIMARY_DOMAIN.toLowerCase()) {
        return null;
      }
      return normalizePathname(parsed.pathname);
    } catch {
      return null;
    }
  }

  if (trimmed.startsWith("//") && !trimmed.startsWith("///")) {
    try {
      const parsed = new URL(`https:${trimmed}`);
      if (parsed.hostname.toLowerCase() !== PRIMARY_DOMAIN.toLowerCase()) {
        return null;
      }
      return normalizePathname(parsed.pathname);
    } catch {
      return null;
    }
  }

  return normalizePathname(trimmed);
}

const STATIC_WEBSITE_ID = `${SITE_URL}/#website`;
const STATIC_ORG_ID = `${SITE_URL}/#organization`;

function isDuplicateStaticSiteEntity(node: any): boolean {
  if (!node || typeof node !== "object") return false;
  const rawType = node["@type"];
  const types = Array.isArray(rawType) ? rawType : [rawType];
  const isSiteOrOrgType = types.some((t) => t === "WebSite" || t === "Organization");
  if (!isSiteOrOrgType) return false;

  const id = typeof node["@id"] === "string" ? node["@id"].trim() : "";
  if (
    id === STATIC_WEBSITE_ID ||
    id === STATIC_ORG_ID ||
    id.endsWith("/#website") ||
    id.endsWith("/#organization")
  ) {
    return true;
  }

  const url = typeof node.url === "string" ? node.url.replace(/\/+$/, "") : "";
  if (url === SITE_URL || (!id && types.includes("WebSite"))) {
    return true;
  }

  return false;
}

export function stripDuplicateStaticSchemaEntities(
  jsonLd: Record<string, any> | Array<Record<string, any>>
): Record<string, any> | Array<Record<string, any>> | null {
  if (!jsonLd) return null;

  if (Array.isArray(jsonLd)) {
    const filtered = jsonLd.filter((item) => !isDuplicateStaticSiteEntity(item));
    return filtered.length > 0 ? filtered : null;
  }

  if (typeof jsonLd === "object") {
    if (Array.isArray(jsonLd["@graph"])) {
      const filteredGraph = jsonLd["@graph"].filter(
        (item: any) => !isDuplicateStaticSiteEntity(item)
      );
      if (filteredGraph.length === 0) return null;
      return {
        ...jsonLd,
        "@graph": filteredGraph,
      };
    }

    if (isDuplicateStaticSiteEntity(jsonLd)) {
      return null;
    }
    return jsonLd;
  }

  return null;
}

function collectSchemaNodes(schema: any): Array<{ id?: string; types: string[] }> {
  const nodes: Array<{ id?: string; types: string[] }> = [];
  const pushNode = (obj: any) => {
    if (!obj || typeof obj !== "object") return;
    const rawType = obj["@type"];
    const types = (Array.isArray(rawType) ? rawType : rawType ? [rawType] : []).filter(
      (t): t is string => typeof t === "string"
    );
    const id = typeof obj["@id"] === "string" ? obj["@id"] : undefined;
    if (id || types.length > 0) {
      nodes.push({ id, types });
    }
  };

  if (Array.isArray(schema)) {
    schema.forEach(pushNode);
  } else if (schema && typeof schema === "object") {
    if (Array.isArray(schema["@graph"])) {
      schema["@graph"].forEach(pushNode);
    } else {
      pushNode(schema);
    }
  }
  return nodes;
}

function getStaticSchemaFingerprints(): { ids: Set<string>; types: Set<string> } {
  const ids = new Set<string>();
  const types = new Set<string>();
  if (typeof document === "undefined" || !document.head) return { ids, types };

  const staticScripts = document.head.querySelectorAll(
    'script[type="application/ld+json"]:not([data-seo-managed])'
  );
  staticScripts.forEach((scriptEl) => {
    const raw = scriptEl.textContent?.trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      collectSchemaNodes(parsed).forEach((node) => {
        if (node.id) ids.add(node.id);
        node.types.forEach((t) => types.add(t));
      });
    } catch {
      // Ignore unparseable non-managed JSON-LD
    }
  });
  return { ids, types };
}

export interface SeoRegistrationInput {
  instanceId: string;
  scope: SeoScope;
  matchPathname: string;
  hasExplicitPath: boolean;
  props: Omit<SEOProps, "scope">;
}

interface InternalRegistration extends SeoRegistrationInput {
  token: number;
  sequence: number;
}

export interface SeoRegistryContextValue {
  registerSeo: (input: SeoRegistrationInput) => number;
  unregisterSeo: (instanceId: string, token?: number) => void;
  setActivePathname: (pathname: string) => void;
}

const SeoContext = createContext<SeoRegistryContextValue | null>(null);

export const useSeoRegistry = () => useContext(SeoContext);

function cssEscapeAttr(val: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(val);
  }
  return val.replace(/["\\]/g, "\\$&");
}

function upsertTitle(title: string) {
  const nodes = Array.from(document.head.querySelectorAll("title"));
  if (nodes.length > 0) {
    if (nodes[0].textContent !== title) {
      nodes[0].textContent = title;
    }
    for (let i = 1; i < nodes.length; i++) {
      nodes[i].remove();
    }
  } else {
    const el = document.createElement("title");
    el.setAttribute("data-seo-managed", "true");
    el.textContent = title;
    document.head.appendChild(el);
  }
}

function upsertMetaByName(name: string, content: string) {
  const selector = `meta[name="${cssEscapeAttr(name)}"]`;
  const nodes = Array.from(document.head.querySelectorAll(selector));
  if (nodes.length > 0) {
    if (nodes[0].getAttribute("content") !== content) {
      nodes[0].setAttribute("content", content);
    }
    for (let i = 1; i < nodes.length; i++) {
      nodes[i].remove();
    }
  } else {
    const el = document.createElement("meta");
    el.setAttribute("name", name);
    el.setAttribute("content", content);
    el.setAttribute("data-seo-managed", "true");
    document.head.appendChild(el);
  }
}

function upsertMetaByProperty(property: string, content: string) {
  const selector = `meta[property="${cssEscapeAttr(property)}"]`;
  const nodes = Array.from(document.head.querySelectorAll(selector));
  if (nodes.length > 0) {
    if (nodes[0].getAttribute("content") !== content) {
      nodes[0].setAttribute("content", content);
    }
    for (let i = 1; i < nodes.length; i++) {
      nodes[i].remove();
    }
  } else {
    const el = document.createElement("meta");
    el.setAttribute("property", property);
    el.setAttribute("content", content);
    el.setAttribute("data-seo-managed", "true");
    document.head.appendChild(el);
  }
}

function upsertCanonicalLink(href: string) {
  const nodes = Array.from(document.head.querySelectorAll('link[rel="canonical"]'));
  if (nodes.length > 0) {
    if (nodes[0].getAttribute("href") !== href) {
      nodes[0].setAttribute("href", href);
    }
    for (let i = 1; i < nodes.length; i++) {
      nodes[i].remove();
    }
  } else {
    const el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    el.setAttribute("href", href);
    el.setAttribute("data-seo-managed", "true");
    document.head.appendChild(el);
  }
}

function syncVerificationMeta(name: string, managedMarker: string, rawToken: string) {
  const managedSelector = `meta[name="${cssEscapeAttr(name)}"][data-seo-managed="${cssEscapeAttr(
    managedMarker
  )}"]`;
  const managedNodes = Array.from(document.head.querySelectorAll(managedSelector));

  if (!rawToken) {
    managedNodes.forEach((n) => n.remove());
    return;
  }

  const staticSelector = `meta[name="${cssEscapeAttr(name)}"]:not([data-seo-managed])`;
  const staticNodes = Array.from(document.head.querySelectorAll(staticSelector));
  const alreadyPresentInStatic = staticNodes.some(
    (n) => (n.getAttribute("content") || "").trim() === rawToken
  );

  if (alreadyPresentInStatic) {
    managedNodes.forEach((n) => n.remove());
    return;
  }

  if (managedNodes.length > 0) {
    if (managedNodes[0].getAttribute("content") !== rawToken) {
      managedNodes[0].setAttribute("content", rawToken);
    }
    for (let i = 1; i < managedNodes.length; i++) {
      managedNodes[i].remove();
    }
  } else {
    const el = document.createElement("meta");
    el.setAttribute("name", name);
    el.setAttribute("content", rawToken);
    el.setAttribute("data-seo-managed", managedMarker);
    document.head.appendChild(el);
  }
}

function syncManagedJsonLd(resolvedDynamicJsonLd: any) {
  const managedScripts = Array.from(
    document.head.querySelectorAll('script[type="application/ld+json"][data-seo-managed="jsonld"]')
  );

  if (!resolvedDynamicJsonLd) {
    managedScripts.forEach((el) => el.remove());
    return;
  }

  const serialized = JSON.stringify(resolvedDynamicJsonLd).replace(/</g, "\\u003c");
  if (managedScripts.length > 0) {
    if (managedScripts[0].textContent !== serialized) {
      managedScripts[0].textContent = serialized;
    }
    for (let i = 1; i < managedScripts.length; i++) {
      managedScripts[i].remove();
    }
  } else {
    const script = document.createElement("script");
    script.setAttribute("type", "application/ld+json");
    script.setAttribute("data-seo-managed", "jsonld");
    script.textContent = serialized;
    document.head.appendChild(script);
  }
}

export interface ResolvedSeoOutput {
  activeTitle: string;
  activeDesc: string;
  activeKeywords: string;
  activeImage: string;
  canonicalUrl: string;
  ogType: string;
  siteBrandName: string;
  ogTitle: string;
  ogDesc: string;
  twitterCard: string;
  twitterTitle: string;
  twitterDesc: string;
  twitterImage: string;
  robotsContent: string;
  authorName: string;
  geoRegion: string;
  geoPlacename: string;
  geoPosition: string;
  googleSearchConsoleToken: string;
  bingVerificationToken: string;
  resolvedDynamicJsonLd: Record<string, any> | Array<Record<string, any>> | null;
  customSchemaConflictReport: string | null;
}

export function resolveSeoMetadata(
  registrations: Map<string, InternalRegistration>,
  currentPathname: string,
  settings: SiteSettings | null
): ResolvedSeoOutput {
  const normCurrent = normalizePathname(currentPathname);

  const matched = Array.from(registrations.values())
    .filter((reg) => {
      if (reg.scope === "global") return true;
      return reg.matchPathname === normCurrent;
    })
    .sort((a, b) => {
      const precDiff = SEO_SCOPE_PRECEDENCE[b.scope] - SEO_SCOPE_PRECEDENCE[a.scope];
      if (precDiff !== 0) return precDiff;
      const specDiff = (b.hasExplicitPath ? 1 : 0) - (a.hasExplicitPath ? 1 : 0);
      if (specDiff !== 0) return specDiff;
      return b.sequence - a.sequence;
    });

  const pickNonEmptyString = (
    field: "title" | "description" | "keywords" | "image" | "path"
  ): string | undefined => {
    for (const reg of matched) {
      const val = reg.props[field];
      if (typeof val === "string" && val.trim().length > 0) {
        return val.trim();
      }
    }
    return undefined;
  };

  const rawTitle = pickNonEmptyString("title");
  const rawDescription = pickNonEmptyString("description");
  const rawKeywords = pickNonEmptyString("keywords");
  const rawImage = pickNonEmptyString("image");
  const rawPath = pickNonEmptyString("path");

  let resolvedType: NonNullable<SEOProps["type"]> = "website";
  for (const reg of matched) {
    if (reg.props.type !== undefined) {
      resolvedType = reg.props.type;
      break;
    }
  }

  const siteBrandName = settings?.siteName || "আমাদের পুঠিয়া";
  const activeTitle = rawTitle
    ? hasBrandAsAffix(rawTitle, siteBrandName)
      ? rawTitle
      : `${rawTitle} | ${siteBrandName}`
    : settings?.seoTitle || FALLBACK_TITLE;

  const activeDesc = rawDescription || settings?.seoDescription || FALLBACK_DESC;
  const activeKeywords = rawKeywords || settings?.seoKeywords || FALLBACK_KEYWORDS;
  const activeImage = rawImage || settings?.ogImageUrl || FALLBACK_IMAGE;
  const canonicalUrl = sanitizeCanonicalUrl(rawPath || normCurrent);

  const ogTitle = rawTitle ? activeTitle : settings?.ogTitle || activeTitle;
  const ogDesc = rawDescription || settings?.ogDescription || activeDesc;
  const twitterCard = settings?.twitterCard || "summary_large_image";
  const twitterTitle = settings?.twitterTitle || ogTitle;
  const twitterDesc = settings?.twitterDescription || ogDesc;
  const twitterImage = settings?.twitterImage || activeImage;

  const explicitRobots = matched.find((reg) => typeof reg.props.robots === "string" && reg.props.robots.trim())?.props.robots?.trim();
  const hasRouteNoIndex = matched.some((reg) => reg.props.noIndex === true);
  const hasGlobalNoIndexPolicy = settings?.robotsIndex === false;
  const isRobotsIndexed = !(hasRouteNoIndex || hasGlobalNoIndexPolicy);
  const isRobotsFollow = settings?.robotsFollow !== false;

  const robotsContent = explicitRobots
    ? explicitRobots
    : !isRobotsIndexed
    ? "noindex, nofollow"
    : `${
        isRobotsFollow ? "index, follow" : "index, nofollow"
      }, max-image-preview:large, max-snippet:-1, max-video-preview:-1`;

  const authorName = settings?.authorName || "আমাদের পুঠিয়া ওয়েব টিম";
  const geoRegion = settings?.geoRegion || "BD-54";
  const geoPlacename = settings?.geoPlacename || "Puthia, Rajshahi";
  const geoPosition = settings?.geoPosition || "24.3683;88.8358";

  const rawGsc = settings?.googleSearchConsole || "";
  const googleSearchConsoleToken = rawGsc
    ? (rawGsc.includes("=") ? rawGsc.split("=")[1]?.replace(/"/g, "") : rawGsc)?.trim() || ""
    : "";
  const bingVerificationToken = (settings?.bingVerification || "").trim();

  let pageSpecificJsonLd: Record<string, any> | Array<Record<string, any>> | undefined;
  for (const reg of matched) {
    if (reg.props.jsonLd !== undefined && reg.props.jsonLd !== null) {
      pageSpecificJsonLd = reg.props.jsonLd;
      break;
    }
  }

  let resolvedDynamicJsonLd: Record<string, any> | Array<Record<string, any>> | null = null;
  let customSchemaConflictReport: string | null = null;

  if (pageSpecificJsonLd) {
    resolvedDynamicJsonLd = stripDuplicateStaticSchemaEntities(pageSpecificJsonLd);
  } else if (settings?.schemaJsonLd) {
    try {
      const parsedCustomSchema = JSON.parse(settings.schemaJsonLd);
      const staticFp = getStaticSchemaFingerprints();
      const customNodes = collectSchemaNodes(parsedCustomSchema);
      const overlappingIds = customNodes
        .map((n) => n.id)
        .filter((id): id is string => Boolean(id && staticFp.ids.has(id)));
      const overlappingTypes = Array.from(
        new Set(
          customNodes
            .flatMap((n) => n.types)
            .filter((t) => staticFp.types.has(t))
        )
      );

      if (overlappingIds.length > 0 || overlappingTypes.length > 0) {
        customSchemaConflictReport = `Firestore settings.schemaJsonLd overlaps with static index.html JSON-LD (ids: [${overlappingIds.join(
          ", "
        )}], types: [${overlappingTypes.join(", ")}]). Preserving full custom schema without silent removal.`;
      }

      resolvedDynamicJsonLd = parsedCustomSchema;
    } catch (e) {
      console.warn("Failed to parse custom schemaJsonLd:", e);
    }
  }

  return {
    activeTitle,
    activeDesc,
    activeKeywords,
    activeImage,
    canonicalUrl,
    ogType: resolvedType === "business" ? "place" : resolvedType,
    siteBrandName,
    ogTitle,
    ogDesc,
    twitterCard,
    twitterTitle,
    twitterDesc,
    twitterImage,
    robotsContent,
    authorName,
    geoRegion,
    geoPlacename,
    geoPosition,
    googleSearchConsoleToken,
    bingVerificationToken,
    resolvedDynamicJsonLd,
    customSchemaConflictReport,
  };
}

/**
 * Single-owner DOM head controller helper.
 */
function applySeoHeadController(
  resolved: ResolvedSeoOutput,
  lastReportedConflictRef: React.MutableRefObject<string | null>
) {
  if (typeof document === "undefined" || !document.head) return;

  if (
    resolved.customSchemaConflictReport &&
    lastReportedConflictRef.current !== resolved.customSchemaConflictReport
  ) {
    lastReportedConflictRef.current = resolved.customSchemaConflictReport;
    console.warn(`[SEO Controller] ${resolved.customSchemaConflictReport}`);
  }

  upsertTitle(resolved.activeTitle);

  upsertMetaByName("title", resolved.activeTitle);
  upsertMetaByName("description", resolved.activeDesc);
  upsertMetaByName("keywords", resolved.activeKeywords);
  upsertMetaByName("robots", resolved.robotsContent);
  upsertMetaByName("author", resolved.authorName);
  upsertMetaByName("language", "Bangla");
  upsertMetaByName("geo.region", resolved.geoRegion);
  upsertMetaByName("geo.placename", resolved.geoPlacename);
  upsertMetaByName("geo.position", resolved.geoPosition);
  upsertMetaByName("ICBM", resolved.geoPosition.replace(";", ", "));
  upsertCanonicalLink(resolved.canonicalUrl);

  syncVerificationMeta("google-site-verification", "gsc", resolved.googleSearchConsoleToken);
  syncVerificationMeta("msvalidate.01", "bing", resolved.bingVerificationToken);

  upsertMetaByProperty("og:type", resolved.ogType);
  upsertMetaByProperty("og:site_name", resolved.siteBrandName);
  upsertMetaByProperty("og:locale", "bn_BD");
  upsertMetaByProperty("og:url", resolved.canonicalUrl);
  upsertMetaByProperty("og:title", resolved.ogTitle);
  upsertMetaByProperty("og:description", resolved.ogDesc);
  upsertMetaByProperty("og:image", resolved.activeImage);

  upsertMetaByName("twitter:card", resolved.twitterCard);
  upsertMetaByName("twitter:title", resolved.twitterTitle);
  upsertMetaByName("twitter:description", resolved.twitterDesc);
  upsertMetaByName("twitter:image", resolved.twitterImage);
  upsertMetaByName("twitter:url", resolved.canonicalUrl);

  syncManagedJsonLd(resolved.resolvedDynamicJsonLd);
}

export const SeoProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { settings } = useSiteSettings();
  const settingsRef = useRef<SiteSettings | null>(settings);
  settingsRef.current = settings;

  const registryRef = useRef<Map<string, InternalRegistration>>(new Map());
  const tokenCounterRef = useRef<number>(0);
  const sequenceCounterRef = useRef<number>(0);
  const activePathnameRef = useRef<string>(
    typeof window !== "undefined" ? normalizePathname(window.location.pathname) : "/"
  );
  const syncScheduledRef = useRef<boolean>(false);
  const lastReportedConflictRef = useRef<string | null>(null);

  const applyHeadNow = useCallback(() => {
    syncScheduledRef.current = false;
    const resolved = resolveSeoMetadata(
      registryRef.current,
      activePathnameRef.current,
      settingsRef.current
    );
    applySeoHeadController(resolved, lastReportedConflictRef);
  }, []);

  const scheduleSync = useCallback(() => {
    if (syncScheduledRef.current) return;
    syncScheduledRef.current = true;
    queueMicrotask(() => {
      applyHeadNow();
    });
  }, [applyHeadNow]);

  const registerSeo = useCallback(
    (input: SeoRegistrationInput): number => {
      const token = ++tokenCounterRef.current;
      const sequence = ++sequenceCounterRef.current;
      registryRef.current.set(input.instanceId, {
        ...input,
        token,
        sequence,
      });
      scheduleSync();
      return token;
    },
    [scheduleSync]
  );

  const unregisterSeo = useCallback(
    (instanceId: string, token?: number): void => {
      const existing = registryRef.current.get(instanceId);
      if (!existing) return;
      if (token !== undefined && existing.token !== token) return;
      registryRef.current.delete(instanceId);
      scheduleSync();
    },
    [scheduleSync]
  );

  const setActivePathname = useCallback(
    (pathname: string): void => {
      const normalized = normalizePathname(pathname);
      if (activePathnameRef.current !== normalized) {
        activePathnameRef.current = normalized;
        scheduleSync();
      }
    },
    [scheduleSync]
  );

  useLayoutEffect(() => {
    applyHeadNow();
  }, [settings, applyHeadNow]);

  useEffect(() => {
    const onPopState = () => {
      setActivePathname(window.location.pathname);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [setActivePathname]);

  const contextValue = useMemo<SeoRegistryContextValue>(
    () => ({
      registerSeo,
      unregisterSeo,
      setActivePathname,
    }),
    [registerSeo, unregisterSeo, setActivePathname]
  );

  return <SeoContext.Provider value={contextValue}>{children}</SeoContext.Provider>;
};
