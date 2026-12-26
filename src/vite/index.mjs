// @ts-check
/**
 * `@ummgames/dev/vite`: the build plugins every game shares. Each is configured by its options
 * and reads nothing from the game itself. See docs/build.md and docs/portal.md.
 */
export {
  HEADERS_FILE,
  HSTS,
  hashedAsset,
  headers,
  headersFile,
  IMMUTABLE_CACHE,
  MAX_HEADER_RULES,
  PERMISSIONS_POLICY,
  pickImmutable,
  REFERRER_POLICY,
  scriptPolicy,
  securityHeaders,
  unhashedUnderAssets,
  WEB_ANALYTICS,
} from './headers.mjs'
export {
  APPLE_TOUCH_ICON,
  APPLE_TOUCH_SIZE,
  appIcon,
  appleTouchIconPng,
  parseIconSvg,
  pathPoints,
  rasterize,
  rasterizeCard,
  SHARE_CARD,
  SHARE_CARD_SIZE,
  shareCardPng,
} from './icon.mjs'
export {
  collectLicences,
  fallbackName,
  LICENCES_MODULE,
  licences,
  licencesHtml,
  licencesText,
} from './licences.mjs'
export { DARK_READER_LOCK, hasDarkReaderLock } from './night-mode.mjs'
export { NOT_FOUND_FILE, notFoundHtml, notFoundPage } from './not-found.mjs'
export { encodePng } from './png.mjs'
export {
  CRAZYGAMES_LIMITS,
  CRAZYGAMES_MOBILE_BYTES,
  CRAZYGAMES_SDK_URL,
  checkPortalBuild,
  countNames,
  leaksOver,
  NO_SELECT_CSS,
  noSelectCss,
  orphanChunks,
  overLimits,
  PORTAL_MODE,
  PORTAL_NAMES,
  portalAssets,
  portalCheck,
  portalLeaks,
  portalNoSelect,
  portalPrune,
  portalSdk,
  portalSiteOnly,
  publicFiles,
  SITE_FILES,
  stripSiteOnly,
} from './portal.mjs'
export { foreignRequest, refuseForeign } from './same-origin.mjs'
export {
  devSplash,
  injectSplash,
  SPLASH_CSS,
  SPLASH_PORTRAIT,
  SPLASH_PORTRAIT_FILE,
  SPLASH_WORDS,
  splashMarkup,
  splashWords,
} from './splash.mjs'
