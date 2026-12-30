import React, { useId, useLayoutEffect, useMemo, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useIsPresent } from "motion/react";
import {
  SEOProps,
  SeoScope,
  extractExplicitMatchPathname,
  hasBrandAsAffix,
  normalizeBengaliForComparison,
  normalizePathname,
  sanitizeCanonicalUrl,
  useSeoRegistry,
} from "../context/SeoContext";

export type { SEOProps, SeoScope };
export {
  normalizeBengaliForComparison,
  hasBrandAsAffix,
  sanitizeCanonicalUrl,
};

export const SEO: React.FC<SEOProps> = ({
  title,
  description,
  keywords,
  image,
  path,
  type,
  jsonLd,
  noIndex,
  robots,
  scope = "page",
}) => {
  const seoRegistry = useSeoRegistry();
  const location = useLocation();
  const isPresent = useIsPresent();
  const instanceId = useId();
  const mountedPathnameRef = useRef<string | null>(null);

  const currentRouterPathname = normalizePathname(location.pathname);

  if (mountedPathnameRef.current === null && isPresent) {
    mountedPathnameRef.current = currentRouterPathname;
  }

  const explicitMatchPath = extractExplicitMatchPathname(path);
  const hasExplicitPath = explicitMatchPath !== null;
  const matchPathname =
    scope === "global"
      ? "*"
      : explicitMatchPath ?? mountedPathnameRef.current ?? currentRouterPathname;

  const jsonLdSignature = useMemo(() => {
    if (!jsonLd) return "";
    try {
      return JSON.stringify(jsonLd);
    } catch {
      return "";
    }
  }, [jsonLd]);

  // Keep central controller synchronized with active router pathname (ignoring exiting AnimatePresence subtrees)
  useLayoutEffect(() => {
    if (!seoRegistry || !isPresent) return;
    seoRegistry.setActivePathname(currentRouterPathname);
  }, [seoRegistry, isPresent, currentRouterPathname]);

  // Register metadata into centralized registry with stable instance ID and token-guarded cleanup
  useLayoutEffect(() => {
    if (!seoRegistry) return;

    if (!isPresent) {
      seoRegistry.unregisterSeo(instanceId);
      return;
    }

    const token = seoRegistry.registerSeo({
      instanceId,
      scope,
      matchPathname,
      hasExplicitPath,
      props: {
        title,
        description,
        keywords,
        image,
        path,
        type,
        jsonLd,
        noIndex,
        robots,
      },
    });

    return () => {
      seoRegistry.unregisterSeo(instanceId, token);
    };
  }, [
    seoRegistry,
    instanceId,
    isPresent,
    scope,
    matchPathname,
    hasExplicitPath,
    title,
    description,
    keywords,
    image,
    path,
    type,
    noIndex,
    robots,
    jsonLdSignature,
  ]);

  return null;
};

export default SEO;
