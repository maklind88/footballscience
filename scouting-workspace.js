import { renderWorkspaceTopCardIdentity } from "./src/modules/platform/workspace-top-card.mjs";
import { getTopIconSvg } from "./top-icons.js";
import { squadName, squadPortrait } from "./src/modules/scouting/scouting-lineup.mjs";
import { renderScoutingComparisonSelection, syncScoutingComparisonSelection } from "./src/modules/scouting/scouting-comparison-selection.mjs";
import {
  getScoutingCountryFilterOptions,
  getScoutingCountryId,
  getScoutingDatabaseCountries,
  getScoutingRecordCountryTokens,
  normalizeScoutingCountryFilters,
  renderScoutingDatabaseCountries,
} from "./src/modules/scouting/scouting-player-country.mjs";
import { closeScoutingCountryPicker, renderScoutingCountryPicker } from "./src/modules/scouting/scouting-country-picker.mjs";
import { readScoutingVersionedBenchmark } from "./src/modules/scouting/scouting-versioned-benchmarks.mjs";
import { confirmPlatformAction } from "./src/core/platform-confirm-dialog.mjs";
import {
  handleScoutingModuleChange,
  handleScoutingModuleClick,
  handleScoutingModuleInput,
  handleScoutingModuleSubmit,
  handleScoutingWorkspaceClick,
  bindScoutingDragAndDrop as bindScoutingDragAndDropRouter,
  createScoutingComparisonActions,
  createScoutingDatabaseActions,
  createScoutingDatabaseBackgroundController,
  createScoutingDatabaseCapabilityService,
  createScoutingDatabaseLoader,
  createScoutingDatabasePagingRenderer,
  createScoutingDatabaseRefreshController,
  createScoutingDatabaseResultsService,
  createScoutingDatabaseSourcePolicy,
  createScoutingWorkerRequestManager,
  createScoutingFavoritesActions,
  createScoutingMiniRadarService,
  createScoutingMyTeamPitchService,
  createScoutingMyTeamRecordService,
  createScoutingMyTeamSpiderController,
  createScoutingPostRenderController,
  createScoutingProfileDecisionService,
  createScoutingProfileMarketService,
  createScoutingProfileOverviewController,
  createScoutingProfileSpiderService,
  createScoutingProfileTimelineService,
  createScoutingTabController,
  readScoutingSquadPlayers,
  renderScoutingProfileTabNavigation,
  renderScoutingProfileTabPanel,
  resolveScoutingRoleModelDefaults,
  scoutingSquadStorageKey,
  createScoutingApiProfileService,
  createFootballScienceDbApiClient,
  createFootballScienceDbProfileService,
  createFootballScienceDbQualityService,
  createFootballScienceDbScoutingAdapter,
  createFootballScienceDbScoutingModels,
  createScoutingListsActions,
  createScoutingMyTeamActions,
  createScoutingProfileActions,
  createScoutingProfileModalController,
  createScoutingReportsActions,
  createScoutingShadowXiActions,
  createScoutingDatasetImportClient,
  createScoutingImportArtifactClient,
  createScoutingImportDatabaseBuilder,
  createScoutingImportParserClient,
  createScoutingImportPreviewService,
  calculateScoutingSourceBufferChecksum,
  SCOUTING_FSDB_GENDER_SEGMENT_OPTIONS as SCOUTING_FSDB_GENDER_SEGMENT_POLICY_OPTIONS,
  normalizeScoutingComparisonLab,
  buildScoutingPersonClusters,
  renderScoutingDatabaseFilterBar,
  renderScoutingActiveContentByTab,
  resetAllScoutingDatabaseFilters,
  resetScoutingDatabaseFilterFields,
} from "./src/modules/scouting/index.mjs";
import {
  getScoutingAdvancedDatabaseFiltersOpen,
  getScoutingDatabaseAdvancedMode,
  getScoutingDatabaseApiRefreshTimer,
  getScoutingDatabaseFilterDebounceTimer,
  getScoutingDatabaseMetricFilterOpen,
  getScoutingDatabaseMetricFilterQuery,
  getScoutingDatabaseResultsFrame,
  getScoutingDatabaseSearchDraft,
  setScoutingAdvancedDatabaseFiltersOpen as setScoutingAdvancedDatabaseFiltersOpenState,
  setScoutingDatabaseAdvancedMode as setScoutingDatabaseAdvancedModeState,
  setScoutingDatabaseApiRefreshTimer,
  setScoutingDatabaseFilterDebounceTimer,
  setScoutingDatabaseMetricFilterOpen,
  setScoutingDatabaseMetricFilterQuery,
  setScoutingDatabaseResultsFrame,
  setScoutingDatabaseSearchDraft,
} from "./src/modules/scouting/scouting-database-state.mjs";
import { createScoutingImportHelpers } from "./src/modules/scouting/scouting-import-helpers.mjs";
import { createScoutingPerformanceMonitor } from "./src/modules/scouting/scouting-performance.mjs";
import {
  scoutingFallbackSpiderProfiles,
  scoutingRoleSpiderProfiles,
} from "./src/modules/scouting/scouting-role-spider-profiles.mjs";
import { scoutingAdditionalRoleSpiderProfiles } from "./src/modules/scouting/scouting-role-additional-profiles.mjs";
import {
  scoutingRoleCategoryById,
  scoutingRoleCategoryProfiles,
  scoutingRoleScoringProfiles,
} from "./src/modules/scouting/scouting-role-scoring-profiles.mjs";
import { createScoutingDatabaseFilterService } from "./src/modules/scouting/scouting-database-filter-service.mjs";

let activeContext = null;
let scoutingTabs = [];
let scoutingShadowSlots = [];
let scoutingCoreMetricOptions = [];
let scoutingStatusOptions = [];
let scoutingPriorityOptions = [];
let scoutingDatabaseLoader = null;
let scoutingDatabaseWorker = null;
let scoutingDatabaseWorkerPreloadPromise = null;
let scoutingDatabaseWorkerFullPreloadPromise = null;
let scoutingDatabaseWorkerFullReady = false;
const scoutingDatabaseWorkerFullIdleDelayMs = 2500;
let scoutingDatabaseError = "";
let scoutingDatabaseOptionCache = null;
let scoutingDatabaseOptionLoadPromise = null;
let scoutingDatabaseCapabilitySnapshot = null;
let scoutingDatabaseLiveSearchTimer = 0;
const scoutingSearchShortcutBoundRoots = new WeakSet();
let scoutingPercentileCache = new Map();
let scoutingMetricAliasCache = new Map();
let scoutingRoleProfileCache = new Map();
let scoutingRecordIntelligenceCache = new Map();
let scoutingRecordSearchCorpusCache = new Map();
let scoutingMetricIndexCache = { database: null, byId: new Map() };
let scoutingRecordIdLookupCache = new Map();
let scoutingRecordNameLookupCache = new Map();
let scoutingRecordPersonLookupCache = new Map();
let scoutingKnownRecordLookupCache = new Map();
let scoutingKnownRecordLookupFingerprint = "";
let scoutingRecordLookupFingerprint = "";
let scoutingShadowFavoriteSearchQuery = "";
let scoutingReportBuilderOpen = false;
let scoutingComparisonReportTitle = "";
let scoutingReportsExpandedPanels = new Set();
let scoutingOpenRecordActionMenuId = "";
let scoutingRoleModelBuilderOpen = false;
let scoutingRoleModelEditId = "";
let scoutingSavedViewsOpen = false;
let scoutingSavedViewNameDraft = "";
let scoutingSettingsPanel = "";
let scoutingComparisonMetricMenuOpen = false;
let scoutingComparisonMetricFilterQuery = "";
let scoutingComparisonCandidatesOpen = false;
let scoutingComparisonPlayerSearchQuery = "";
let scoutingLeagueQualityCache = new Map();
let scoutingDeferredTabSurfaceRenderId = 0;
const scoutingDeferredTabSurfaceDelayMs = 240;
let scoutingFilteredDatabaseCache = {
  key: "",
  records: [],
};
let scoutingFilteredDatabaseNavigationCache = {
  key: "",
  ids: [],
  indexById: new Map(),
};
const scoutingDatabaseFilterService = createScoutingDatabaseFilterService({
  matchesRecordCountry: (record, countries) => getScoutingRecordCountryTokens(
    getScoutingRecordPassportCountry(record), getScoutingRecordBirthCountry(record)
  ).some((token) => countries.has(getScoutingCountryId(token))),
  getScoutingDatabase,
  ensureScoutingState,
  normalizeScoutingDatabaseFilters,
  normalizeScoutingText,
  ensureScoutingRecordLookupsReady,
  getScoutingRoleProfileById,
  getScoutingRoleCategoryGroup,
  normalizeScoutingRecordIds,
  getScoutingTargetedRecordIds,
  getScoutingAllShadowRecordIds,
  getScoutingApiOffset,
  groupScoutingDatabaseRecordsByPerson,
  getScoutingRecordLeague,
  getScoutingRecordTeam,
  getScoutingRecordSeason,
  scoutingPositionMatchesFilter,
  getScoutingRecordMinutes,
  getScoutingRecordAge,
  getScoutingMetricValue,
  getScoutingRoleFitScore,
  getScoutingComparablePercentile,
  getScoutingRoleMetricFloor,
  getScoutingRecordId,
  getScoutingPositionGroup,
  getScoutingSampleConfidenceScore,
  getScoutingIntelligenceProfile,
  getScoutingMarketInfo,
  isScoutingHighDealProbability,
  doesScoutingRecordMatchSearchQuery,
  getScoutingMetric,
  getFilteredDatabaseCache: () => scoutingFilteredDatabaseCache,
  setFilteredDatabaseCache: (cache) => {
    scoutingFilteredDatabaseCache = cache;
  },
  getRecordLookupFingerprint: () => scoutingRecordLookupFingerprint,
  getMarketIntelVersion: () => scoutingMarketIntelVersion,
});
const { getFilteredScoutingDatabaseRecords } = scoutingDatabaseFilterService;
const scoutingPerformanceMonitor = createScoutingPerformanceMonitor({
  windowRef: typeof globalThis !== "undefined" ? globalThis.window : null,
  performanceRef: typeof globalThis !== "undefined" ? globalThis.performance : null,
});
let scoutingMarketIntelVersion = 0;
let preferredScoutingShadowSlotId = "";
let scoutingImportedDatabaseLoaded = false;
let scoutingImportDraft = null;
let scoutingImportPdfParserPromise = null;
let scoutingImportOperationController = null;
let scoutingMyTeamSelectedPlayerId = "";
let scoutingIntelligenceCacheVersion = 0;
let scoutingImportHistoryCache = { status: "idle", imports: [], error: "", promise: null };
let scoutingOppositionFilters = { team: "", season: "all", minMinutes: 450 };
let scoutingOppositionLatestSnapshot = null;
let scoutingDataQualitySummaryCache = { key: "", value: null };
const SCOUTING_API_ACCESS_TOKEN_MAX_LENGTH = 6000;
const scoutingDatabaseWorkerRequestManager = createScoutingWorkerRequestManager({
  clearTimeout: (timer) => globalThis.window.clearTimeout(timer),
  onTimeout: ({ pendingCount, requestId, timeoutMs, type }) => {
    console.warn("[scouting-worker-timeout]", {
      pendingCount,
      requestId,
      timeoutMs,
      type,
    });
  },
  setTimeout: (callback, delayMs) => globalThis.window.setTimeout(callback, delayMs),
  windowRef: typeof globalThis !== "undefined" ? globalThis.window : null,
});
const scoutingWorkerRecordHydrationQueue = new Set();
const scoutingWorkerRecordHydrationInFlight = new Set();
let scoutingWorkerRecordHydrationTimer = 0;
const scoutingImportedDatabaseStorageKey = "football-scouting-imported-database-v1";
const scoutingImportLastUploadStorageKey = "football-scouting-last-import-summary-v1";
const scoutingImportSupportedSourceTypes = Object.freeze([
  { id: "xlsx", label: "Excel", extensions: [".xlsx", ".xlsm", ".xlsb", ".xls"], parser: "xlsx", supportsSheets: true },
  { id: "csv", label: "CSV / TSV", extensions: [".csv", ".tsv", ".txt"], parser: "csv", supportsSheets: false },
  { id: "json", label: "JSON", extensions: [".json"], parser: "json", supportsSheets: false },
  { id: "pdf", label: "PDF", extensions: [".pdf"], parser: "pdf", supportsSheets: false },
]);
const scoutingImportSourcePresets = Object.freeze([
  {
    id: "wyscout",
    sourceSystem: "wyscout",
    label: "Apply Wyscout",
    map: {
      player: ["player", "player name", "full name", "name", "player name latin"],
      team: ["team", "club", "squad", "club name"],
      league: ["league", "competition", "comp", "league name", "competition name"],
      season: ["season", "season label", "season year", "year"],
      position: ["position", "positions", "pos", "best role", "primary position"],
      age: ["age", "player age"],
      dateOfBirth: ["date of birth", "dob", "birth date", "birthday", "dateofbirth"],
      matches: ["matches", "apps", "appearances"],
      minutes: ["minutes", "mins", "minutes played", "played min"],
      birthCountry: ["birth country", "country of birth", "birthplace"],
      passportCountry: ["passport country", "nationality", "passport"],
      imageUrl: ["image", "image url", "photo", "photo url", "avatar", "headshot", "headshot url", "player image"],
      height: ["height", "height cm", "player height"],
      weight: ["weight", "weight kg", "player weight"],
      playerIdentityId: ["player id", "playerid", "id", "player id (wyscout)", "wyscout player id"],
      sourceIdentityId: ["source id", "source player id", "external id", "external_id"],
      wyscoutId: ["wyscout id", "wyscout_id", "wyscoutid", "wyscout player id"],
      sourceRecordId: ["record id", "source record id", "record", "wyscout record id", "player season id"],
    },
  },
  {
    id: "fbref",
    sourceSystem: "fbref",
    label: "Apply FBref",
    map: {
      player: ["player", "player name", "name", "player short"],
      team: ["squad", "team", "club", "team name"],
      league: ["league", "competition", "comp", "competition name", "division"],
      season: ["season", "year", "comp season", "season year"],
      position: ["position", "pos", "positions", "primary position"],
      age: ["age", "age (years)"],
      dateOfBirth: ["date of birth", "dob", "birth date", "birthday"],
      matches: ["matches", "apps", "appearances", "played"],
      minutes: ["minutes", "mins", "minutes played", "min"],
      birthCountry: ["birth country", "country of birth"],
      passportCountry: ["nation", "nationality", "country"],
      imageUrl: ["image", "image url", "photo", "photo url"],
      height: ["height", "height cm", "height(cm)"],
      weight: ["weight", "weight kg", "weight(kg)"],
      playerIdentityId: ["player id", "fbref id", "fbref_id", "player_id", "id"],
      sourceIdentityId: ["source id", "external id", "external_id"],
      fbrefId: ["fbref id", "fbref_id", "fbref player id", "fbref player_id"],
      sourceRecordId: ["record id", "source record id", "match id", "player season id"],
    },
  },
  {
    id: "transfermarkt",
    sourceSystem: "transfermarkt",
    label: "Apply Transfermarkt",
    map: {
      player: ["player", "player name", "name", "name with accents"],
      team: ["team", "club", "club name", "squad"],
      league: ["league", "league name", "competition", "division"],
      season: ["season", "season label", "year"],
      position: ["position", "positions", "main position", "pos"],
      age: ["age", "age in years"],
      dateOfBirth: ["date of birth", "dob", "birthday", "born"],
      matches: ["appearances", "apps", "matches"],
      minutes: ["minutes", "mins", "minutes played"],
      birthCountry: ["citizenship", "nationality", "country"],
      passportCountry: ["nationality", "country"],
      imageUrl: ["image", "image url", "photo", "player image", "image_url"],
      height: ["height", "height (cm)", "height cm", "player height"],
      weight: ["weight", "weight (kg)", "weight kg", "player weight"],
      playerIdentityId: ["player id", "tm id", "tm player id", "transfermarkt id", "transfermarkt_id", "id"],
      sourceIdentityId: ["source id", "external id", "external_id", "transfermarkt source id"],
      transfermarktId: ["transfermarkt id", "transfermarkt_id", "tm id", "tm_id", "transfermarkt player id", "player_id"],
      sourceRecordId: ["record id", "source record id", "season record id", "player season id"],
    },
  },
  {
    id: "generic",
    sourceSystem: "file-import",
    label: "Apply Generic CSV/JSON/PDF",
    map: {
      player: ["player", "player name", "name"],
      team: ["team", "club", "squad"],
      league: ["league", "competition", "division", "tournament"],
      season: ["season", "year"],
      position: ["position", "positions", "pos"],
      age: ["age"],
      dateOfBirth: ["date of birth", "dob", "birth date", "birthday", "date"],
      matches: ["matches", "apps", "appearances"],
      minutes: ["minutes", "mins", "played", "played min"],
      birthCountry: ["birth country", "country of birth", "birth place", "birthplace"],
      passportCountry: ["passport country", "nationality", "passport", "nation"],
      imageUrl: ["image", "image url", "photo", "avatar", "headshot", "player image"],
      height: ["height", "height cm", "height(m)"],
      weight: ["weight", "weight kg", "weight(kg)"],
      playerIdentityId: ["player identity id", "player id", "playerid", "source player id", "id"],
      sourceIdentityId: ["source identity id", "source id", "external id", "external_id"],
      wyscoutId: ["wyscout id", "wyscout_id", "wyscoutid"],
      fbrefId: ["fbref id", "fbref_id", "fbrefid"],
      transfermarktId: ["transfermarkt id", "transfermarkt_id", "transfermarktid", "tm id", "tm_id"],
      federationId: ["federation id", "federation_id", "federationid"],
      playerSourceId: ["player source id", "player_id", "player id", "source_player_id", "external_id"],
      sourceRecordId: ["record id", "source record id", "source_record_id", "season record id", "row id"],
    },
  },
]);
const SCOUTING_API_DATABASE_PAGE_LIMIT = 20;
const SCOUTING_DATABASE_PAGE_SIZE = 20;
const SCOUTING_ADVANCED_PANEL_RECORD_LIMIT = 4;
const SCOUTING_STANDALONE_FSDB_DATABASE_ENABLED = false;
const SCOUTING_FSDB_GENDER_SEGMENT_OPTIONS = SCOUTING_FSDB_GENDER_SEGMENT_POLICY_OPTIONS;
const scoutingDatabaseSourcePolicy = createScoutingDatabaseSourcePolicy({
  normalizeText: normalizeScoutingText,
  segmentOptions: SCOUTING_FSDB_GENDER_SEGMENT_OPTIONS,
  standaloneFootballScienceDbEnabled: SCOUTING_STANDALONE_FSDB_DATABASE_ENABLED,
});
const scoutingDatabaseCapabilityService = createScoutingDatabaseCapabilityService({
  fetchStatus: ({ signal } = {}) => fetchScoutingApi({ action: "status" }, { signal }),
});
const scoutingImportArtifactClient = createScoutingImportArtifactClient({
  cryptoRef: typeof globalThis !== "undefined" ? globalThis.crypto : null,
  getSupabaseClient: getScoutingSupabaseClient,
  onProgress: updateScoutingImportProgress,
  sendAction: sendScoutingApiAction,
});
const scoutingImportParserClient = createScoutingImportParserClient({
  createWorker: () => typeof Worker === "function"
    ? new Worker(`scouting-import-parser-worker.js?v=${getScoutingAssetVersion()}`)
    : null,
});
const scoutingDatasetImportClient = createScoutingDatasetImportClient({
  artifactClient: scoutingImportArtifactClient,
  onProgress: updateScoutingImportProgress,
  sendAction: sendScoutingApiAction,
  stageConcurrency: 3,
});
const scoutingImportSupportedFileExts = Object.freeze(
  scoutingImportSupportedSourceTypes
    .flatMap((sourceType) => sourceType.extensions)
    .map((extension) => normalizeScoutingText(extension, 16).toLowerCase())
    .join(",")
);
const scoutingImportHelpers = createScoutingImportHelpers({
  supportedSourceTypes: scoutingImportSupportedSourceTypes,
  normalizeText: normalizeScoutingText,
  normalizeDateValue: normalizeScoutingDateValue,
  normalizeIdentityPart: normalizeScoutingIdentityPart,
  normalizeLeague: normalizeScoutingLeague,
  getImportDraft: () => scoutingImportDraft,
  getPdfParserPromise: () => scoutingImportPdfParserPromise,
  setPdfParserPromise: (promise) => { scoutingImportPdfParserPromise = promise; },
  windowRef: window,
  documentRef: document,
});
const {
  buildScoutingImportCollectionHash,
  buildScoutingImportHash,
  buildScoutingImportRecordId,
  buildScoutingPlayerSourceId,
  buildScoutingRecordSourceId,
  buildScoutingScopedId,
  detectScoutingImportDelimiter,
  ensureScoutingPdfParserLoaded,
  getScoutingImportHeadersForBatch,
  getScoutingImportIdentityCandidates,
  getScoutingImportMergeKey,
  getScoutingImportMetricDirection,
  getScoutingImportMetricHeaders,
  getScoutingImportMetricQuality,
  getScoutingImportSheetsForBatch,
  getScoutingImportSourceFromFile,
  getScoutingImportSourceSystem,
  isScoutingVerifiedImportIdentityKey,
  normalizeScoutingImportText,
  parseScoutingJsonRows,
  parseScoutingMetricValue,
  parseScoutingPdfSource,
  parseScoutingSeparatedLine,
  parseScoutingSeparatedRows,
  parseScoutingTextRowsToRecords,
  readScoutingText,
} = scoutingImportHelpers;
const scoutingStatusFallbackOptions = [
  { value: "new", label: "Longlist" },
  { value: "monitoring", label: "Monitoring" },
  { value: "shortlist", label: "Shortlist" },
  { value: "contacted", label: "Contacted" },
  { value: "negotiation", label: "Negotiation" },
  { value: "signed", label: "Signed" },
  { value: "rejected", label: "Rejected" },
  { value: "archived", label: "Archived" },
];
const scoutingPriorityFallbackOptions = [
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];
const scoutingRecordIndex = Object.freeze({
  id: 0,
  player: 1,
  team: 2,
  teamWithinTimeframe: 3,
  league: 4,
  season: 5,
  position: 6,
  age: 7,
  matches: 8,
  minutes: 9,
  birthCountry: 10,
  passportCountry: 11,
  height: 12,
  weight: 13,
  metrics: 14,
  sourceSystem: 15,
  playerSourceId: 16,
  sourceRecordId: 17,
  imageUrl: 18,
  playerIdentityId: 19,
  sourceTrace: 20,
  metricQuality: 21,
  dateOfBirth: 22,
});
const scoutingImportDatabaseBuilder = createScoutingImportDatabaseBuilder({
  buildCollectionHash: buildScoutingImportCollectionHash,
  buildPlayerSourceId: buildScoutingPlayerSourceId,
  buildRecordSourceId: buildScoutingRecordSourceId,
  getImportColumnId: getScoutingImportColumnId,
  getImportHeadersForBatch: getScoutingImportHeadersForBatch,
  getImportIdentityCandidates: getScoutingImportIdentityCandidates,
  getImportMergeKey: getScoutingImportMergeKey,
  getImportMetricDirection: getScoutingImportMetricDirection,
  getImportMetricHeaders: getScoutingImportMetricHeaders,
  getImportMetricQuality: getScoutingImportMetricQuality,
  getImportSheetsForBatch: getScoutingImportSheetsForBatch,
  getImportSourceSystem: getScoutingImportSourceSystem,
  getRecordCanonicalPersonKey: getScoutingRecordCanonicalPersonKey,
  getRecordLeague: getScoutingRecordLeague,
  getRecordMetricValueCount: getScoutingRecordMetricValueCount,
  getRecordMinutes: getScoutingRecordMinutes,
  getRecordName: getScoutingRecordName,
  getRecordPlayerIdentityId: getScoutingRecordPlayerIdentityId,
  getRecordSeason: getScoutingRecordSeason,
  getRecordStrongPersonKey: getScoutingRecordStrongPersonKey,
  getRecordTeam: getScoutingRecordTeam,
  isVerifiedImportIdentityKey: isScoutingVerifiedImportIdentityKey,
  normalizeDateValue: normalizeScoutingDateValue,
  normalizeLeague: normalizeScoutingLeague,
  normalizeText: normalizeScoutingText,
  parseMetricValue: parseScoutingMetricValue,
  recordIndex: scoutingRecordIndex,
});
const scoutingImportPreviewService = createScoutingImportPreviewService({
  getDatabase: getScoutingDatabase,
  getImportMergeKey: getScoutingImportMergeKey,
  getManualStateSummary: getScoutingImportManualStateSummary,
  getMetricQuality: getScoutingMetricQuality,
  getMetricValue: getScoutingMetricValue,
  getRecordAge: getScoutingRecordAge,
  getRecordBirthCountry: getScoutingRecordBirthCountry,
  getRecordCanonicalPersonKey: getScoutingRecordCanonicalPersonKey,
  getRecordDateOfBirth: getScoutingRecordDateOfBirth,
  getRecordLeague: getScoutingRecordLeague,
  getRecordMinutes: getScoutingRecordMinutes,
  getRecordName: getScoutingRecordName,
  getRecordPassportCountry: getScoutingRecordPassportCountry,
  getRecordPlayerIdentityId: getScoutingRecordPlayerIdentityId,
  getRecordPosition: getScoutingRecordPosition,
  getRecordSeason: getScoutingRecordSeason,
  getRecordSourceTrace: getScoutingRecordSourceTrace,
  getRecordStrongPersonKey: getScoutingRecordStrongPersonKey,
  getRecordTeam: getScoutingRecordTeam,
  normalizeIdentityPart: normalizeScoutingIdentityPart,
  normalizeMetricQuality: normalizeScoutingMetricQuality,
  normalizeText: normalizeScoutingText,
  recordIndex: scoutingRecordIndex,
});
const footballScienceDbScoutingAdapter = createFootballScienceDbScoutingAdapter({
  normalizeDateValue: normalizeScoutingDateValue,
  normalizeText: normalizeScoutingText,
  now: () => Date.now(),
  recordIndex: scoutingRecordIndex,
});
const footballScienceDbScoutingModels = createFootballScienceDbScoutingModels({
  normalizeText: normalizeScoutingText,
});
const footballScienceDbQualityService = createFootballScienceDbQualityService({
  fetchApi: fetchFootballScienceDbApi,
  normalizeSummary: normalizeFootballScienceDbQualitySummary,
  renderWorkspace: renderScoutingWorkspace,
});
const scoutingDatabasePagingRenderer = createScoutingDatabasePagingRenderer({
  ensureState: ensureScoutingState,
  escapeHtml,
  normalizeDatabaseFilters: normalizeScoutingDatabaseFilters,
  pageSize: SCOUTING_DATABASE_PAGE_SIZE,
});
const scoutingDatabaseResultsService = createScoutingDatabaseResultsService({
  apiPageLimit: SCOUTING_API_DATABASE_PAGE_LIMIT,
  ensureState: ensureScoutingState,
  getDatabase: getScoutingDatabase,
  getDatabasePage: getScoutingDatabasePage,
  getDatabasePageOffset: getScoutingDatabasePageOffset,
  getFilteredDatabaseCacheKey: () => scoutingFilteredDatabaseCache.key,
  getFilteredRecords: getFilteredScoutingDatabaseRecords,
  getFootballScienceDbGenderSegmentLabel,
  hydrateNavigationCache: hydrateScoutingFilteredDatabaseNavigationCache,
  isAdvancedDatabaseMode: isScoutingDatabaseAdvancedMode,
  normalizeDatabaseFilters: normalizeScoutingDatabaseFilters,
  normalizeText: normalizeScoutingText,
  pageSize: SCOUTING_DATABASE_PAGE_SIZE,
  renderRecordCard: renderScoutingRecordCard,
});
const scoutingDatabaseBackgroundController = createScoutingDatabaseBackgroundController({
  ensureState: ensureScoutingState,
  getAdvancedFiltersOpen: getScoutingAdvancedDatabaseFiltersOpen,
  getDatabaseError: () => scoutingDatabaseError,
  hasOpenOverlay: hasOpenScoutingOverlay,
  isDatabaseLoaded: isScoutingDatabaseLoaded,
  isDatabaseLoading: isScoutingDatabaseLoading,
  isWorkerDatabaseActive: isScoutingWorkerDatabaseActive,
  normalizeDatabaseFilters: normalizeScoutingDatabaseFilters,
  prewarmFullWorker: prewarmFullScoutingDatabaseWorker,
  prewarmWorker: prewarmScoutingDatabaseWorker,
  queueDatabaseLoad: queueScoutingDatabaseLoad,
  renderActiveTabSurfaceOrWorkspace: renderScoutingLoadedDatabaseSurface,
  scheduleDatabaseRefresh: scheduleScoutingDatabaseRefresh,
  windowRef: typeof globalThis !== "undefined" ? globalThis.window : null,
});
function syncScoutingDatabaseRefreshStatus({ revision = 0, status = "" } = {}) {
  const panel = ui.scoutingWorkspace?.querySelector(".scouting-database-panel");
  const summary = panel?.querySelector("[data-scouting-result-summary]");
  const searchForm = ui.scoutingWorkspace?.querySelector("[data-scouting-database-search-form]");
  const searchStatus = searchForm?.querySelector("[data-scouting-search-status]");
  if (!panel) {
    return;
  }
  const currentRevision = Number(panel.dataset.scoutingRefreshRevision) || 0;
  if (revision < currentRevision) {
    return;
  }
  panel.dataset.scoutingRefreshRevision = String(revision);
  if (status === "loading") {
    panel.setAttribute("aria-busy", "true");
    searchForm?.classList.add("is-searching");
    if (summary) {
      summary.textContent = "Updating results...";
    }
    if (searchStatus) {
      searchStatus.textContent = "Searching players";
    }
    return;
  }
  panel.removeAttribute("aria-busy");
  searchForm?.classList.remove("is-searching");
  if (searchStatus) {
    searchStatus.textContent = status === "fallback" ? "Search could not refresh" : "Search results updated";
  }
  if (status === "fallback" && summary) {
    summary.textContent = "Could not refresh. Showing the previous results.";
  }
}
const scoutingDatabaseRefreshController = createScoutingDatabaseRefreshController({
  applyWorkerDatabase: applyScoutingWorkerDatabase,
  cancelAnimationFrame: (frame) => window.cancelAnimationFrame(frame),
  clearTimeout: (timer) => window.clearTimeout(timer),
  createAbortController: () => new AbortController(),
  ensureState: ensureScoutingState,
  getApiRefreshTimer: getScoutingDatabaseApiRefreshTimer,
  getResultsFrame: getScoutingDatabaseResultsFrame,
  isApiDatabaseActive: isScoutingApiDatabaseActive,
  isFootballScienceDbDatabaseActive,
  isWorkerDatabaseActive: isScoutingWorkerDatabaseActive,
  loadApiDatabase: loadScoutingDatabaseWithApi,
  loadFootballScienceDbDatabase,
  onRefreshStatus: syncScoutingDatabaseRefreshStatus,
  renderResults: renderScoutingDatabaseResults,
  requestAnimationFrame: (callback) => window.requestAnimationFrame(callback),
  requestWorkerQuery: requestScoutingDatabaseWorkerQuery,
  setApiRefreshTimer: setScoutingDatabaseApiRefreshTimer,
  setResultsFrame: setScoutingDatabaseResultsFrame,
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  startPerformance: startScoutingPerformance,
});
const scoutingProfileModalController = createScoutingProfileModalController({
  captureReturnPosition: captureScoutingDatabaseProfileReturn,
  clearTimeout: (timer) => window.clearTimeout(timer),
  documentRef: typeof globalThis !== "undefined" ? globalThis.document : null,
  ensureFocusObserver: ensureScoutingProfileFocusObserver,
  ensureState: ensureScoutingState,
  focusElementWithoutScroll: focusScoutingElementWithoutScroll,
  getProfileBackdrop: () => ui.scoutingWorkspace?.querySelector(".scouting-profile-backdrop") || null,
  getProfileModal: () => ui.scoutingWorkspace?.querySelector("[data-scouting-profile-modal]") || null,
  hasProfileModal: () => Boolean(ui.scoutingWorkspace?.querySelector("[data-scouting-profile-modal]")),
  needsPostOpenOverview: () => Boolean(ui.scoutingWorkspace?.querySelector('[data-scouting-profile-modal][aria-busy="true"]')),
  isProfileInteractionActive: () => Boolean(ui.scoutingWorkspace?.querySelector(".scouting-profile-action-menu[open]")),
  normalizeText: normalizeScoutingText,
  now: () => Date.now(),
  queueProfileHydration: queueFootballScienceDbProfileHydration,
  refreshSummaryMetrics: refreshScoutingWorkspaceSummaryMetrics,
  renderProfileModal: renderScoutingProfileModalIntoDom,
  renderWorkspace: renderScoutingWorkspace,
  restoreReturnPosition: restoreScoutingDatabaseProfileReturn,
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  writeState: writeScoutingState,
});
const scoutingTabController = createScoutingTabController({
  cancelDatabaseBackgroundTimers: cancelScoutingDatabaseBackgroundTimers,
  clearReportsExpandedPanels: () => {
    if (scoutingReportsExpandedPanels.size) {
      scoutingReportsExpandedPanels = new Set();
    }
  },
  ensureState: ensureScoutingState,
  getTabs: () => scoutingTabs,
  renderActiveTabSurfaceOrWorkspace: renderScoutingActiveTabSurfaceOrWorkspace,
  resetScrollPosition: resetScoutingTabScrollPosition,
  resetDatabaseTransientUi: () => {
    setScoutingDatabaseSearchDraft(null);
    syncScoutingUniversalSearchDom(ensureScoutingState().databaseFilters?.query || "");
    setScoutingAdvancedDatabaseFiltersOpenState(false);
    setScoutingDatabaseMetricFilterOpen(false);
    setScoutingDatabaseMetricFilterQuery("");
  },
  resetShadowSelection: (state) => {
    preferredScoutingShadowSlotId = "";
    state.shadowXi.selectedSlotId = "";
  },
  startPerformance: startScoutingPerformance,
  scheduleTabSurfaceRender: scheduleScoutingTabSurfaceRender,
  shouldDeferTabSurfaceRender: (tabId) => tabId === "database",
  syncTabButtonsDom: syncScoutingTabButtonsDom,
  writeState: writeScoutingState,
});
const scoutingMiniRadarService = createScoutingMiniRadarService({
  getRoleLabel: getScoutingRecordBestRoleLabel,
  escapeHtml,
  getBenchmarkMode: getScoutingActiveBenchmarkMode,
  getRadarTemplate: getScoutingRadarTemplate,
  getRecordById: getScoutingRecordById,
  getRecordId: getScoutingRecordId,
  getRoot: () => ui.scoutingWorkspace,
  getTemplatePercentile: getScoutingTemplatePercentile,
  normalizeText: normalizeScoutingText,
});
const scoutingProfileSpiderService = createScoutingProfileSpiderService({
  ensureState: ensureScoutingState,
  escapeHtml,
  formatNumber: formatScoutingNumber,
  getCoreMetricOptions: () => scoutingCoreMetricOptions,
  getMetricQuality: getScoutingMetricQuality,
  getMetricValue: getScoutingMetricValue,
  getRecordMinutes: getScoutingRecordMinutes,
  getRecordSeason: getScoutingRecordSeason,
  getRecordsForPlayer: getScoutingRecordsForPlayer,
  getRoleFitScore: getScoutingRoleFitScore,
  getSeasonSortValue: getScoutingSeasonSortValue,
  normalizeText: normalizeScoutingText,
  recordIndex: scoutingRecordIndex,
});
const scoutingProfileOverviewController = createScoutingProfileOverviewController({
  ensureState: ensureScoutingState,
  escapeHtml,
  formatNumber: formatScoutingNumber,
  getIntelligenceProfile: getScoutingIntelligenceProfile,
  getProfileModal: () => ui.scoutingWorkspace?.querySelector("[data-scouting-profile-modal]") || null,
  getProfileRows: (record) => getScoutingRecordsForPlayer(record).slice(0, 10),
  getRecordById: getScoutingRecordById,
  getRoleFitLabel: getScoutingRoleFitLabel,
  getRoleFitScore: getScoutingRoleFitScore,
  getRoleFitTier: getScoutingRoleFitTier,
  getShadowSlotRecordIds: getScoutingShadowSlotRecordIds,
  getShadowSlots: () => scoutingShadowSlots,
  normalizeProfileTab: normalizeScoutingProfileTab,
  normalizeRoleProfileId: normalizeScoutingRoleProfileId,
  normalizeText: normalizeScoutingText,
  renderDossier: renderScoutingProfileDossier,
  renderShell: renderScoutingFootballScienceDbPanel,
  setTimeout: (callback, delayMs) => {
    if (typeof globalThis.window?.setTimeout === "function") {
      return globalThis.window.setTimeout(callback, delayMs);
    }
    return globalThis.setTimeout(callback, delayMs);
  },
  windowRef: typeof globalThis !== "undefined" ? globalThis.window : null,
});
const scoutingProfileMarketService = createScoutingProfileMarketService({
  ensureState: ensureScoutingState,
  findTargetByRecordId: findScoutingTargetByRecordId,
  getBestSignal: getScoutingBestSignal,
  getComparablePlayers: getScoutingComparablePlayers,
  getDecisionGate: getScoutingDecisionGate,
  getIntelligenceProfile: getScoutingIntelligenceProfile,
  getPlayerDataReadiness: getScoutingPlayerDataReadiness,
  getPositionGroup: getScoutingPositionGroup,
  getProfileRecommendation: getScoutingProfileRecommendation,
  getRecordAge: getScoutingRecordAge,
  getRecordId: getScoutingRecordId,
  getRecordMinutes: getScoutingRecordMinutes,
  getRecordName: getScoutingRecordName,
  getRecordPosition: getScoutingRecordPosition,
  getRecordTeam: getScoutingRecordTeam,
  getRecordsForPlayer: getScoutingRecordsForPlayer,
  getRoleFitLabel: getScoutingRoleFitLabel,
  getRoleFitScore: getScoutingRoleFitScore,
  getSeasonInsights: getScoutingSeasonInsights,
  getShadowSlotRecordIds: getScoutingShadowSlotRecordIds,
  getShadowSlots: () => scoutingShadowSlots,
  isRecordFavorited: isScoutingRecordFavorited,
  normalizeText: normalizeScoutingText,
});
const scoutingProfileDecisionService = createScoutingProfileDecisionService({
  ensureState: ensureScoutingState,
  escapeHtml,
  findTargetByRecordId: findScoutingTargetByRecordId,
  getIntelligenceProfile: getScoutingIntelligenceProfile,
  getMarketIntelligence: getScoutingMarketIntelligence,
  getRecordDateOfBirth: getScoutingRecordDateOfBirth,
  getRecordId: getScoutingRecordId,
  getRecordNationalityMeta: getScoutingRecordNationalityMeta,
  getRecordPlayerIdentityId: getScoutingRecordPlayerIdentityId,
  getRecordPlayerSourceId: getScoutingRecordPlayerSourceId,
  getRecordSourceTrace: getScoutingRecordSourceTrace,
  getRecordsForPlayer: getScoutingRecordsForPlayer,
  normalizeText: normalizeScoutingText,
});
const scoutingProfileTimelineService = createScoutingProfileTimelineService({
  canEdit: canEditScoutingWorkspace,
  ensureState: ensureScoutingState,
  escapeHtml,
  findTargetByRecordId: findScoutingTargetByRecordId,
  getContactLogForRecord: getScoutingContactLogForRecord,
  getContactTypeOptions: getScoutingContactTypeOptions,
  getContractStatusLabel: getScoutingContractStatusLabel,
  getMarketInfo: getScoutingMarketInfo,
  getRecordId: getScoutingRecordId,
  getReportsForTarget: getScoutingReportsForTarget,
  getShadowRecordMeta: getScoutingShadowRecordMeta,
  getShadowSlotRecordIds: getScoutingShadowSlotRecordIds,
  getShadowSlots: () => scoutingShadowSlots,
  getShadowTagOptions: getScoutingShadowTagOptions,
  getStatusOptions: getScoutingStatusOptions,
  isRecordFavorited: isScoutingRecordFavorited,
  normalizeText: normalizeScoutingText,
});
const scoutingMyTeamPitchService = createScoutingMyTeamPitchService({
  ensureState: ensureScoutingState,
  getMyTeamState: getScoutingMyTeamState,
  normalizeFormation: normalizeScoutingFormation,
  normalizeSlotPlayerIds: normalizeScoutingMyTeamSlotPlayerIds,
  normalizeText: normalizeScoutingText,
});
const scoutingMyTeamRecordService = createScoutingMyTeamRecordService({
  areNamesInitialSurnameMatch: areScoutingNamesInitialSurnameMatch,
  ensureRecordLookupsReady: ensureScoutingRecordLookupsReady,
  getActiveDatabaseRecords: () => globalThis.window?.__footballScienceScoutingDatabase?.records,
  getCandidateSourceState: () => (activeContext ? activeContext.ensureState() : null),
  getDatabase: getScoutingDatabase,
  getImportedDatabaseRecords: () => globalThis.window?.__footballScienceImportedScoutingDatabase?.records,
  getKnownRecordCount: () => scoutingKnownRecordLookupCache.size,
  getKnownRecords: () => scoutingKnownRecordLookupCache,
  getPlayerId: getScoutingMyTeamPlayerId,
  getPlayerSnapshots: () => getScoutingPlayerSnapshots(ensureScoutingState()),
  getPositionGroup: getScoutingPositionGroup,
  getRecordAge: getScoutingRecordAge,
  getRecordId: getScoutingRecordId,
  getRecordLookupFingerprint: () => scoutingRecordLookupFingerprint,
  getRecordMinutes: getScoutingRecordMinutes,
  getRecordName: getScoutingRecordName,
  getRecordSeasonYearValue: getScoutingRecordSeasonYearValue,
  getRecordTeam: getScoutingRecordTeam,
  getSnapshotFallbackRecord: getScoutingSnapshotFallbackRecord,
  normalizePersonNameForMatch: normalizeScoutingPersonNameForMatch,
  normalizeText: normalizeScoutingText,
});
const scoutingMyTeamSpiderController = createScoutingMyTeamSpiderController({
  canUseWorker: () => typeof Worker === "function",
  clearRecordMatchCache: () => scoutingMyTeamRecordService.clearMatchCache(),
  findRecordForPlayer: findScoutingRecordForMyTeamPlayer,
  getInitialSurnameAlias: getScoutingInitialSurnameAlias,
  getPlayerById: getScoutingMyTeamPlayerById,
  getRoot: () => ui.scoutingWorkspace,
  getSlotById: (slotId) => scoutingShadowSlots.find((item) => item.id === normalizeScoutingText(slotId, 40)) || null,
  getWorkerQueryFromState: getScoutingWorkerQueryFromState,
  isDatabaseLoaded: isScoutingDatabaseLoaded,
  normalizePersonNameForMatch: normalizeScoutingPersonNameForMatch,
  normalizeText: normalizeScoutingText,
  registerWorkerRecord: (candidate) => {
    const id = getScoutingRecordId(candidate);
    if (id) {
      scoutingKnownRecordLookupCache.set(id, candidate);
      rememberScoutingRecordSnapshot(candidate, ensureScoutingState(), { includeAnalysis: false });
    }
  },
  renderSpiderButton: renderScoutingMyTeamSpiderButton,
  requestWorkerQuery: searchScoutingComparisonDatabase,
  writeState: writeScoutingState,
});
const scoutingPostRenderController = createScoutingPostRenderController({
  bindDragAndDrop: bindScoutingDragAndDrop,
  bindMyTeamSpiderShells: bindScoutingMyTeamSpiderShells,
  bindRecordMiniRadarShells: bindScoutingRecordMiniRadarShells,
  ensureState: ensureScoutingState,
  focusProfileModal: focusScoutingProfileModal,
  isAdvancedDatabaseMode: isScoutingDatabaseAdvancedMode,
  loadImportHistory: loadScoutingImportHistory,
  normalizeProfileTab: normalizeScoutingProfileTab,
  queueProfileHydration: queueFootballScienceDbProfileHydration,
  queueProfileModalFocus: queueScoutingProfileModalFocus,
  scheduleDatabaseAutoLoad: scheduleScoutingDatabaseAutoLoad,
  scheduleDatabaseWorkerPrewarm: scheduleScoutingDatabaseWorkerPrewarm,
  shouldFocusProfileModal: shouldFocusScoutingProfileModal,
});
const footballScienceDbProfileService = createFootballScienceDbProfileService({
  fetchApi: fetchFootballScienceDbApi,
  getFootballScienceDbMeta: getScoutingRecordFootballScienceDbMeta,
  getRecordById: getScoutingRecordById,
  getRecordId: getScoutingRecordId,
  getRecordPlayerSourceId: getScoutingRecordPlayerSourceId,
  normalizeProfile: normalizeFootballScienceDbProfile,
  normalizeText: normalizeScoutingText,
  openRecordProfile: openScoutingRecordProfile,
  playerToRecord: footballSciencePlayerToScoutingRecord,
  registerRecord: (record) => {
    const recordId = getScoutingRecordId(record);
    if (!recordId) {
      return "";
    }
    scoutingKnownRecordLookupCache.set(recordId, record);
    rememberScoutingRecordSnapshot(record, ensureScoutingState(), { includeAnalysis: false });
    return recordId;
  },
  renderProfilePanel: renderFootballScienceDbProfilePanelIntoDom,
  renderWorkspace: renderScoutingWorkspace,
  requestAnimationFrame: (callback) => window.requestAnimationFrame(callback),
  setQualityError: (message) => footballScienceDbQualityService.setError(message),
});
const scoutingApiProfileService = createScoutingApiProfileService({
  fetchApi: fetchScoutingApi,
  registerProfile: (recordId, profile) => {
    if (!getScoutingRecordSourceTrace(profile?.record).versionedBenchmarks) return;
    scoutingKnownRecordLookupCache.set(recordId, profile.record);
    scoutingMiniRadarService.resetCache();
    scoutingRecordIntelligenceCache.clear();
    const state = ensureScoutingState();
    if (state.selectedRecordId === recordId && ui.scoutingWorkspace?.querySelector("[data-scouting-profile-modal]")) {
      renderScoutingProfileModalIntoDom(recordId);
    }
  },
  isActive: isScoutingApiDatabaseActive,
  normalizeText: normalizeScoutingText,
  renderPanel: renderScoutingProfileApiPanelIntoDom,
  shouldRender: (recordId) => {
    const id = normalizeScoutingText(recordId, 160);
    const state = ensureScoutingState();
    return state.selectedRecordId === id && normalizeScoutingProfileTab(state.profileTab) === "history";
  },
});
const footballScienceDbApiClient = createFootballScienceDbApiClient({
  fetchRef: (...args) => fetch(...args),
  getAccessToken: getScoutingApiAccessToken,
});
const scoutingCountryCodeByName = Object.freeze({
  afghanistan: "AF",
  albania: "AL",
  algeria: "DZ",
  argentina: "AR",
  australia: "AU",
  austria: "AT",
  belgium: "BE",
  bosnia: "BA",
  "bosnia and herzegovina": "BA",
  brazil: "BR",
  bulgaria: "BG",
  canada: "CA",
  chile: "CL",
  china: "CN",
  colombia: "CO",
  croatia: "HR",
  czech: "CZ",
  czechia: "CZ",
  denmark: "DK",
  england: "GB",
  estonia: "EE",
  ethiopia: "ET",
  finland: "FI",
  france: "FR",
  georgia: "GE",
  germany: "DE",
  ghana: "GH",
  greece: "GR",
  hungary: "HU",
  iceland: "IS",
  ireland: "IE",
  israel: "IL",
  italy: "IT",
  japan: "JP",
  korea: "KR",
  kenya: "KE",
  latvia: "LV",
  lithuania: "LT",
  luxembourg: "LU",
  arg: "AR",
  aus: "AU",
  aut: "AT",
  bel: "BE",
  bih: "BA",
  bra: "BR",
  can: "CA",
  chi: "CL",
  chn: "CN",
  col: "CO",
  cro: "HR",
  cze: "CZ",
  den: "DK",
  eng: "GB",
  esp: "ES",
  fin: "FI",
  fra: "FR",
  ger: "DE",
  gha: "GH",
  gre: "GR",
  hun: "HU",
  isl: "IS",
  irl: "IE",
  isr: "IL",
  ita: "IT",
  jpn: "JP",
  kor: "KR",
  mex: "MX",
  mexico: "MX",
  mar: "MA",
  morocco: "MA",
  ned: "NL",
  netherlands: "NL",
  nzl: "NZ",
  "new zealand": "NZ",
  nga: "NG",
  nigeria: "NG",
  nor: "NO",
  norway: "NO",
  par: "PY",
  paraguay: "PY",
  per: "PE",
  peru: "PE",
  pol: "PL",
  poland: "PL",
  por: "PT",
  portugal: "PT",
  qat: "QA",
  qatar: "QA",
  rou: "RO",
  romania: "RO",
  rus: "RU",
  russia: "RU",
  sco: "GB",
  scotland: "GB",
  srb: "RS",
  serbia: "RS",
  svk: "SK",
  slovakia: "SK",
  svn: "SI",
  slovenia: "SI",
  rsa: "ZA",
  "south africa": "ZA",
  ksa: "SA",
  swe: "SE",
  "south korea": "KR",
  spain: "ES",
  sweden: "SE",
  sui: "CH",
  switzerland: "CH",
  tur: "TR",
  turkey: "TR",
  ukr: "UA",
  ukraine: "UA",
  uru: "UY",
  uruguay: "UY",
  usa: "US",
  "united states": "US",
  "united kingdom": "GB",
  wales: "GB",
  "ivory coast": "CI",
  tunis: "TN",
});
const scoutingLeagueQualityProfiles = Object.freeze([
  { patterns: ["nwsl", "wsl", "women's super league", "fa women's super league", "ligue 1", "ligue i"], factor: 1 },
  { patterns: ["superliga", "d1", "division 1", "ligue 1 feminine", "damallsvenskan", "bundesliga", "serie a", "süper lig", "seriea"], factor: 0.98 },
  { patterns: ["scotland swpl", "women's cup", "cup", "playoff", "division 2", "second division", "u23"], factor: 0.9 },
]);
const scoutingDefaultLeagueQualityFactor = 1;
const scoutingLeagueQualityFactorBounds = Object.freeze({
  min: 0.6,
  max: 1.25,
});
const scoutingWorkflowStatusOptions = Object.freeze([
  { value: "new", label: "Longlist" },
  { value: "monitoring", label: "Monitoring" },
  { value: "shortlist", label: "Shortlist" },
  { value: "contacted", label: "Contacted" },
  { value: "negotiation", label: "Negotiation" },
  { value: "signed", label: "Signed" },
  { value: "rejected", label: "Rejected" },
  { value: "archived", label: "Archived" },
]);
const scoutingProfileTabs = Object.freeze([
  { value: "overview", label: "Overview" },
  { value: "performance", label: "Performance" },
  { value: "squad", label: "Squad fit" },
  { value: "market", label: "Market" },
  { value: "contacts", label: "Contacts" },
  { value: "reports", label: "Reports" },
  { value: "history", label: "History" },
]);
let scoutingEventDeps = null;
let scoutingComparisonActions = null;
let scoutingDatabaseActions = null;
let scoutingFavoritesActions = null;
let scoutingListsActions = null;
let scoutingMyTeamActions = null;
let scoutingProfileActions = null;
let scoutingReportsActions = null;
let scoutingShadowXiActions = null;
function setScoutingContext(context) {
  activeContext = context;
  scoutingTabs = context.tabs || [];
  scoutingShadowSlots = context.shadowSlots || [];
  scoutingCoreMetricOptions = context.coreMetricOptions || [];
  scoutingStatusOptions = context.scoutingStatusOptions || scoutingStatusFallbackOptions;
  scoutingPriorityOptions = context.scoutingPriorityOptions || scoutingPriorityFallbackOptions;
}
function ensureScoutingState() {
  const state = activeContext.ensureState();
  hydrateScoutingDurableState(state);
  return state;
}
function writeScoutingState(options = {}) {
  const perf = startScoutingPerformance("state.write", {
    syncCentral: options.syncCentral !== false,
    syncShadowBoard: options.syncShadowBoard !== false,
  });
  try {
    if (options.syncShadowBoard !== false) {
      const previousHydrationState = scoutingDurableHydrating;
      scoutingDurableHydrating = true;
      try {
        syncScoutingActiveShadowBoard();
      } finally {
        scoutingDurableHydrating = previousHydrationState;
      }
    }
    const result = activeContext.writeState(options);
    persistScoutingDurableState(activeContext.ensureState());
    return result;
  } finally {
    perf.end();
  }
}
let scoutingDeferredStateWriteTimer = 0;
function deferScoutingStateWrite(options = {}, beforeWrite = null, delayMs = 120) {
  window.clearTimeout(scoutingDeferredStateWriteTimer);
  scoutingDeferredStateWriteTimer = window.setTimeout(() => {
    scoutingDeferredStateWriteTimer = 0;
    if (typeof beforeWrite === "function") {
      beforeWrite();
    }
    writeScoutingState(options);
  }, Math.max(0, Math.floor(Number(delayMs) || 0)));
}
function canEditScoutingWorkspace() {
  return activeContext.canEdit();
}
function getScoutingCurrentUser() {
  return activeContext?.getCurrentUser?.() || activeContext?.currentUser || null;
}
function getScoutingConfirmationScope() {
  return `${getScoutingCurrentUser()?.id || ""}:${window.footballScienceCentralState?.getReadScope?.() || ""}`;
}
function canAdministerScoutingData() {
  const user = getScoutingCurrentUser();
  return normalizeScoutingText(user?.role || user?.platformRole || user?.platform_role, 40).toLowerCase() === "admin";
}
function getScoutingSupabaseClient() {
  const authStore = window.platformAuthStore;
  return typeof authStore?.getSupabaseClient === "function" ? authStore.getSupabaseClient() : authStore?.supabase || null;
}
function updateScoutingImportProgress(progress = {}) {
  if (!scoutingImportDraft) {
    return;
  }
  scoutingImportDraft = {
    ...scoutingImportDraft,
    importProgress: {
      phase: normalizeScoutingText(progress.phase, 40),
      label: normalizeScoutingText(progress.label, 160),
      completed: Math.max(0, Math.floor(Number(progress.completed) || 0)),
      total: Math.max(0, Math.floor(Number(progress.total) || 0)),
    },
    databaseUploadStatus: normalizeScoutingText(progress.label, 160) || scoutingImportDraft.databaseUploadStatus || "",
  };
  const progressRoot = ui.scoutingWorkspace?.querySelector("[data-scouting-import-progress]");
  if (!progressRoot) {
    return;
  }
  const label = scoutingImportDraft.importProgress.label;
  const completed = scoutingImportDraft.importProgress.completed;
  const total = scoutingImportDraft.importProgress.total;
  const progressElement = progressRoot.querySelector("progress");
  const counter = progressRoot.querySelector("[data-scouting-import-progress-counter]");
  const statusDetail = ui.scoutingWorkspace?.querySelector(".scouting-import-status p");
  const labelElement = progressRoot.querySelector("[data-scouting-import-progress-label]");
  if (labelElement) labelElement.textContent = label;
  if (counter) {
    counter.textContent = total ? `${completed}/${total}` : "";
    counter.hidden = !total;
  }
  if (progressElement) {
    const progressPct = total ? Math.round((Math.min(completed, total) / total) * 100) : 0;
    progressElement.value = progressPct;
    progressElement.textContent = `${progressPct}%`;
    progressElement.hidden = !total;
  }
  if (statusDetail) statusDetail.textContent = label;
}
function startScoutingPerformance(label, detail = {}) {
  return scoutingPerformanceMonitor.start(label, detail);
}
function recordScoutingPerformance(label, detail = {}) {
  return scoutingPerformanceMonitor.record(label, detail);
}
function escapeHtml(value) {
  return activeContext.escapeHtml(value);
}
function normalizeScoutingText(value, maxLength = 160) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}
function normalizeScoutingIdentityPart(value = "", maxLength = 160) {
  return normalizeScoutingText(value, maxLength)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function normalizeScoutingDateValue(value = "") {
  const raw = normalizeScoutingText(value, 40);
  if (!raw) {
    return "";
  }
  const iso = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) {
    return `${iso[1]}-${String(iso[2]).padStart(2, "0")}-${String(iso[3]).padStart(2, "0")}`;
  }
  const european = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (european) {
    return `${european[3]}-${String(european[2]).padStart(2, "0")}-${String(european[1]).padStart(2, "0")}`;
  }
  const parsed = Date.parse(raw);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return raw;
}
function normalizeScoutingShadowBoardVisibility(value = "") {
  const normalized = normalizeScoutingText(value, 40).toLowerCase();
  return ["private", "colleague", "team", "all"].includes(normalized) ? normalized : "private";
}
function getScoutingShadowBoardVisibilityOptions() {
  return [
    { value: "private", label: "Only me" },
    { value: "colleague", label: "Shared with colleague" },
    { value: "team", label: "Shared with team" },
    { value: "all", label: "Shared with all" },
  ];
}
function getScoutingShadowBoardVisibilityLabel(value = "") {
  const normalized = normalizeScoutingShadowBoardVisibility(value);
  return getScoutingShadowBoardVisibilityOptions().find((option) => option.value === normalized)?.label || "Only me";
}
function cloneScoutingShadowSlotMap(slots = {}) {
  return Object.fromEntries(
    Object.entries(slots && typeof slots === "object" ? slots : {})
      .map(([slotId, recordIds]) => [normalizeScoutingText(slotId, 40), normalizeScoutingRecordIds(Array.isArray(recordIds) ? recordIds : recordIds ? [recordIds] : [])])
      .filter(([slotId, recordIds]) => slotId && recordIds.length)
  );
}
function cloneScoutingShadowMetaMap(meta = {}) {
  return Object.fromEntries(
    Object.entries(meta && typeof meta === "object" ? meta : {})
      .map(([key, value]) => [normalizeScoutingText(key, 220), value && typeof value === "object" ? { ...value } : {}])
      .filter(([key]) => key)
  );
}
function cloneScoutingShadowPositionMap(positions = {}) {
  return Object.fromEntries(
    Object.entries(positions && typeof positions === "object" ? positions : {})
      .map(([formation, formationPositions]) => [
        normalizeScoutingFormation(formation),
        Object.fromEntries(
          Object.entries(formationPositions && typeof formationPositions === "object" ? formationPositions : {})
            .map(([slotId, value]) => {
              const x = Number(value?.x);
              const y = Number(value?.y);
              return [normalizeScoutingText(slotId, 40), { x: Number.isFinite(x) ? x : 50, y: Number.isFinite(y) ? y : 50 }];
            })
            .filter(([slotId]) => slotId)
        ),
      ])
      .filter(([formation]) => formation)
  );
}
function buildScoutingShadowBoardFromCurrent(state = ensureScoutingState(), base = {}) {
  const now = new Date().toISOString();
  const id = normalizeScoutingText(base.id || state.shadowXi?.activeBoardId, 100) || "default-shadow-xi";
  return {
    id,
    name: normalizeScoutingText(base.name, 100) || "My Shadow XI",
    visibility: normalizeScoutingShadowBoardVisibility(base.visibility),
    ownerName: normalizeScoutingText(base.ownerName, 120) || "You",
    formation: normalizeScoutingFormation(state.shadowXi?.formation),
    slots: cloneScoutingShadowSlotMap(state.shadowXi?.slots),
    positions: cloneScoutingShadowPositionMap(state.shadowXi?.positions),
    meta: cloneScoutingShadowMetaMap(state.shadowXi?.meta),
    createdAt: normalizeScoutingText(base.createdAt, 40) || now,
    updatedAt: now,
  };
}
function getScoutingShadowBoards(state = ensureScoutingState()) {
  const sourceBoards = Array.isArray(state.shadowXi?.boards) ? state.shadowXi.boards : [];
  const boards = sourceBoards
    .map((board) => ({
      id: normalizeScoutingText(board?.id, 100),
      name: normalizeScoutingText(board?.name, 100) || "Shadow XI",
      visibility: normalizeScoutingShadowBoardVisibility(board?.visibility),
      ownerName: normalizeScoutingText(board?.ownerName, 120) || "You",
      formation: normalizeScoutingFormation(board?.formation),
      slots: cloneScoutingShadowSlotMap(board?.slots),
      positions: cloneScoutingShadowPositionMap(board?.positions),
      meta: cloneScoutingShadowMetaMap(board?.meta),
      createdAt: normalizeScoutingText(board?.createdAt, 40) || new Date().toISOString(),
      updatedAt: normalizeScoutingText(board?.updatedAt, 40) || normalizeScoutingText(board?.createdAt, 40) || new Date().toISOString(),
    }))
    .filter((board) => board.id);
  const activeId = normalizeScoutingText(state.shadowXi?.activeBoardId, 100) || boards[0]?.id || "default-shadow-xi";
  if (!boards.some((board) => board.id === activeId)) {
    boards.unshift(buildScoutingShadowBoardFromCurrent(state, { id: activeId, name: "My Shadow XI" }));
  }
  return boards;
}
function syncScoutingActiveShadowBoard() {
  const state = ensureScoutingState();
  if (!state?.shadowXi) {
    return;
  }
  const activeId = normalizeScoutingText(state.shadowXi.activeBoardId, 100) || "default-shadow-xi";
  const boards = getScoutingShadowBoards(state);
  const existing = boards.find((board) => board.id === activeId);
  const activeBoard = buildScoutingShadowBoardFromCurrent(state, existing || { id: activeId, name: "My Shadow XI" });
  state.shadowXi.activeBoardId = activeBoard.id;
  state.shadowXi.boards = boards.map((board) => (board.id === activeBoard.id ? activeBoard : board));
  if (!state.shadowXi.boards.some((board) => board.id === activeBoard.id)) {
    state.shadowXi.boards.unshift(activeBoard);
  }
}
function setScoutingActiveShadowBoard(boardId) {
  const state = ensureScoutingState();
  syncScoutingActiveShadowBoard();
  const board = getScoutingShadowBoards(state).find((item) => item.id === normalizeScoutingText(boardId, 100));
  if (!board) {
    return;
  }
  state.shadowXi.activeBoardId = board.id;
  state.shadowXi.formation = board.formation || "4-3-3";
  state.shadowXi.slots = cloneScoutingShadowSlotMap(board.slots);
  state.shadowXi.positions = cloneScoutingShadowPositionMap(board.positions);
  state.shadowXi.meta = cloneScoutingShadowMetaMap(board.meta);
  state.shadowXi.selectedSlotId = "";
  writeScoutingState({ syncShadowBoard: false });
  refreshScoutingWorkspaceAfterShadowMutation({ preserveFocus: true });
}
function createScoutingShadowBoard(name = "") {
  const state = ensureScoutingState();
  if (!canEditScoutingWorkspace()) {
    return;
  }
  syncScoutingActiveShadowBoard();
  const boards = getScoutingShadowBoards(state);
  const now = new Date().toISOString();
  const board = {
    id: `shadow-xi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: normalizeScoutingText(name, 100) || `Shadow XI ${boards.length + 1}`,
    visibility: "private",
    ownerName: "You",
    formation: normalizeScoutingFormation(state.shadowXi?.formation),
    slots: {},
    positions: {},
    meta: {},
    createdAt: now,
    updatedAt: now,
  };
  state.shadowXi.boards = [...boards, board];
  state.shadowXi.activeBoardId = board.id;
  state.shadowXi.formation = board.formation;
  state.shadowXi.slots = {};
  state.shadowXi.positions = {};
  state.shadowXi.meta = {};
  state.shadowXi.selectedSlotId = "";
  writeScoutingState({ syncShadowBoard: false });
  refreshScoutingWorkspaceAfterShadowMutation({ preserveFocus: true });
}
function setScoutingShadowBoardVisibility(boardId, visibility) {
  const state = ensureScoutingState();
  if (!canEditScoutingWorkspace()) {
    return;
  }
  syncScoutingActiveShadowBoard();
  const id = normalizeScoutingText(boardId, 100);
  state.shadowXi.boards = getScoutingShadowBoards(state).map((board) =>
    board.id === id
      ? {
          ...board,
          visibility: normalizeScoutingShadowBoardVisibility(visibility),
          updatedAt: new Date().toISOString(),
        }
      : board
  );
  writeScoutingState({ syncShadowBoard: false });
  refreshScoutingWorkspaceAfterShadowMutation({ preserveFocus: true });
}

function normalizeScoutingLeague(value = "") {
  const normalized = normalizeScoutingText(value, 180);
  if (!normalized) {
    return "";
  }
  const fixedCountry = normalized.replace(/^scottland\b/i, "Scotland").replace(/\bSWPL\s*\d+\b/i, "SWPL").trim();
  if (/^Scotland\s+SWPL\b/i.test(fixedCountry)) {
    return "Scotland SWPL";
  }
  return fixedCountry;
}
function getScoutingLeagueQualityFactor(value = "") {
  const normalized = normalizeScoutingLeague(value).toLowerCase();
  if (!normalized) {
    return scoutingDefaultLeagueQualityFactor;
  }
  if (scoutingLeagueQualityCache.has(normalized)) {
    return scoutingLeagueQualityCache.get(normalized);
  }
  const profile = scoutingLeagueQualityProfiles.find((item) => item.patterns.some((pattern) => normalized.includes(pattern)));
  const factor = profile ? profile.factor : scoutingDefaultLeagueQualityFactor;
  scoutingLeagueQualityCache.set(normalized, factor);
  return factor;
}
function getScoutingLeagueQualityFactorForMetric(record, metricId, benchmarkMode = "position") {
  const leagueFactor = getScoutingLeagueQualityFactor(getScoutingRecordLeague(record));
  const normalizedMode = normalizeScoutingBenchmarkMode(benchmarkMode);
  const sampleMode = normalizedMode === "all" ? "position" : normalizedMode || "position";
  const sample = getScoutingBenchmarkSampleSize(record, metricId, sampleMode);
  const sampleFactor = Number.isFinite(sample)
    ? sample >= 40
      ? 1
      : sample >= 24
        ? 0.93
        : sample >= 16
          ? 0.88
          : sample >= 10
            ? 0.82
            : sample >= 6
              ? 0.76
              : 0.7
    : 0.7;
  return Math.max(scoutingLeagueQualityFactorBounds.min, Math.min(scoutingLeagueQualityFactorBounds.max, leagueFactor * sampleFactor));
}
function getScoutingLeagueAdjustedPercentile(record, metricId) {
  const percentile = getScoutingBenchmarkPercentile(record, metricId, "position", "metric");
  if (!Number.isFinite(percentile)) {
    return null;
  }
  const factor = getScoutingLeagueQualityFactorForMetric(record, metricId, "position");
  return applyScoutingLeagueQualityDampening(percentile, record, factor);
}
function applyScoutingLeagueQualityDampening(percentile, record, factor = null) {
  if (!Number.isFinite(percentile)) {
    return null;
  }
  const safeFactor = Number.isFinite(factor)
    ? Math.max(scoutingLeagueQualityFactorBounds.min, Math.min(scoutingLeagueQualityFactorBounds.max, factor))
    : Math.max(scoutingLeagueQualityFactorBounds.min, Math.min(scoutingLeagueQualityFactorBounds.max, getScoutingLeagueQualityFactor(getScoutingRecordLeague(record))));
  return Math.max(1, Math.min(99, Math.round(50 + (percentile - 50) * safeFactor)));
}
function getScoutingImportLastUploadSummary() {
  try {
    const raw = window.localStorage?.getItem(scoutingImportLastUploadStorageKey);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
function setScoutingImportLastUploadSummary(summary = {}) {
  if (!window.localStorage) {
    return;
  }
  try {
    const safe = typeof summary === "object" && summary ? summary : {};
    window.localStorage.setItem(scoutingImportLastUploadStorageKey, JSON.stringify(safe));
  } catch {}
}
function formatScoutingImportSummaryStatus(summary = {}) {
  if (summary.status === "published") {
    return "Published";
  }
  if (summary.status === "failed") {
    return "Failed";
  }
  if (summary.status === "importing" || summary.status === "started") {
    return "Uploading";
  }
  return "Pending";
}
function formatScoutingImportSummaryDate(value = "") {
  const stamp = normalizeScoutingText(value, 120);
  if (!stamp) {
    return "";
  }
  const parsed = new Date(stamp);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  return parsed.toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
function getScoutingImportLastUploadMarkup() {
  const summary = scoutingImportDraft?.lastUploadSummary || getScoutingImportLastUploadSummary();
  if (!summary || (!summary.status && !summary.fileName)) {
    return `
      <div class="scouting-import-last-upload">
        <span>Latest scouting player database upload</span>
        <strong>No uploads yet</strong>
      </div>
    `;
  }
  const uploadedAt = formatScoutingImportSummaryDate(summary.updatedAt || summary.createdAt || summary.startedAt);
  const rows = Number.isFinite(Number(summary.rowCount)) ? Number(summary.rowCount).toLocaleString("en-US") : "0";
  const metrics = Number.isFinite(Number(summary.metricCount)) ? Number(summary.metricCount).toLocaleString("en-US") : "0";
  const status = formatScoutingImportSummaryStatus(summary);
  const databaseStored = summary.databaseStored ? " · Database updated" : summary.databaseStored === false ? " · Local only" : "";
  const sourceFile = normalizeScoutingText(summary.fileName || "", 140) || "Unknown file";
  const batch = normalizeScoutingText(summary.batchId || "", 110);
  const batchText = batch ? ` · batch ${batch}` : "";
  return `
    <div class="scouting-import-last-upload">
      <span>${escapeHtml("Latest scouting player database upload")}</span>
      <strong>${escapeHtml(sourceFile)}</strong>
      <p>${escapeHtml(`${status}${uploadedAt ? ` · ${uploadedAt}` : ""} · ${rows} rows · ${metrics} metrics${databaseStored}${batchText}`)}</p>
    </div>
  `;
}
function normalizeScoutingRecordIds(values = []) {
  const seen = new Set();
  return (Array.isArray(values) ? values : [])
    .map((value) => normalizeScoutingText(value, 160))
    .filter((value) => {
      if (!value || seen.has(value)) {
        return false;
      }
      seen.add(value);
      return true;
    });
}
function normalizeScoutingPlayerSnapshot(snapshot = {}) {
  const recordId = normalizeScoutingText(snapshot.recordId || snapshot.id, 160);
  if (!recordId) {
    return null;
  }
  return {
    recordId,
    name: normalizeScoutingText(snapshot.name, 180),
    club: normalizeScoutingText(snapshot.club || snapshot.team, 180),
    position: normalizeScoutingText(snapshot.position, 120),
    age: normalizeScoutingText(snapshot.age, 20),
    minutes: normalizeScoutingText(snapshot.minutes, 24),
    birthCountry: normalizeScoutingText(snapshot.birthCountry, 120),
    passportCountry: normalizeScoutingText(snapshot.passportCountry || snapshot.nationality, 120),
    nationalityCode: normalizeScoutingText(snapshot.nationalityCode, 20),
    nationalityLabel: normalizeScoutingText(snapshot.nationalityLabel, 120),
    dateOfBirth: normalizeScoutingText(snapshot.dateOfBirth, 40),
    height: normalizeScoutingText(snapshot.height, 40),
    weight: normalizeScoutingText(snapshot.weight, 40),
    imageUrl: normalizeScoutingText(snapshot.imageUrl, 300),
    league: normalizeScoutingText(snapshot.league, 180),
    season: normalizeScoutingText(snapshot.season, 80),
    bestRole: normalizeScoutingText(snapshot.bestRole || snapshot.role, 120),
    fit: normalizeScoutingText(snapshot.fit, 40),
    signalLabel: normalizeScoutingText(snapshot.signalLabel, 120),
    signalPercentile: normalizeScoutingText(snapshot.signalPercentile, 20),
    summary: normalizeScoutingText(snapshot.summary, 700),
    facts: (Array.isArray(snapshot.facts) ? snapshot.facts : [])
      .map(normalizeScoutingPlayerSnapshotFact)
      .filter(Boolean)
      .slice(0, 14),
    metrics: (Array.isArray(snapshot.metrics) ? snapshot.metrics : [])
      .map(normalizeScoutingPlayerSnapshotMetric)
      .filter(Boolean)
      .slice(0, 12),
    updatedAt: normalizeScoutingText(snapshot.updatedAt, 40) || new Date().toISOString(),
  };
}
function normalizeScoutingPlayerSnapshotFact(fact = {}) {
  const label = normalizeScoutingText(fact.label || fact.key, 80);
  const value = normalizeScoutingText(fact.value ?? fact.text, 220);
  if (!label || !value) {
    return null;
  }
  return {
    label,
    value,
    tone: normalizeScoutingText(fact.tone, 40),
  };
}
function normalizeScoutingPlayerSnapshotMetric(metric = {}) {
  const label = normalizeScoutingText(metric.label || metric.name, 120);
  const value = normalizeScoutingText(metric.value ?? metric.rawValue, 80);
  const percentile = normalizeScoutingText(metric.percentile ?? metric.score, 20);
  if (!label || (!value && !percentile)) {
    return null;
  }
  return {
    label,
    value,
    percentile,
    quality: normalizeScoutingText(metric.quality, 40),
    group: normalizeScoutingText(metric.group || metric.profile, 120),
  };
}
function getScoutingPlayerSnapshots(state = null) {
  const sourceState = state || (activeContext ? ensureScoutingState() : null);
  const snapshots = sourceState?.playerSnapshots && typeof sourceState.playerSnapshots === "object" ? sourceState.playerSnapshots : {};
  return Object.fromEntries(
    Object.values(snapshots)
      .map(normalizeScoutingPlayerSnapshot)
      .filter(Boolean)
      .map((snapshot) => [snapshot.recordId, snapshot])
  );
}
function formatScoutingSnapshotPhysicalValue(value, unit) {
  const text = normalizeScoutingText(value, 40);
  if (!text) {
    return "";
  }
  return /[a-z]/i.test(text) ? text : `${text} ${unit}`;
}
function formatScoutingSnapshotMetricValue(value) {
  if (value === null || value === undefined || value === "") {
    return "";
  }
  return formatScoutingNumber(value, "");
}
function createScoutingSnapshotFacts(record, options = {}) {
  const minutes = getScoutingRecordMinutes(record);
  const age = getScoutingRecordAge(record);
  const nationality = options.nationality || getScoutingRecordNationalityMeta(record);
  const leagueSeason = [getScoutingRecordLeague(record), getScoutingRecordSeason(record)].filter(Boolean).join(" / ");
  return [
    { label: "Club", value: getScoutingRecordTeam(record) },
    { label: "Position", value: getScoutingRecordPosition(record) },
    { label: "Age", value: Number.isFinite(age) ? `${formatScoutingNumber(age)} yrs` : "" },
    { label: "Nationality", value: [nationality.code, nationality.label].filter(Boolean).join(" / ") },
    { label: "League", value: leagueSeason },
    { label: "Minutes", value: minutes ? formatScoutingNumber(minutes) : "" },
    { label: "Best role", value: options.bestRole || "" },
    { label: "Role fit", value: Number.isFinite(options.roleFit) ? `P${Math.round(options.roleFit)}` : "" },
    { label: "Date of birth", value: getScoutingRecordDateOfBirth(record) },
    { label: "Height", value: formatScoutingSnapshotPhysicalValue(record?.[scoutingRecordIndex.height], "cm") },
    { label: "Weight", value: formatScoutingSnapshotPhysicalValue(record?.[scoutingRecordIndex.weight], "kg") },
  ].map(normalizeScoutingPlayerSnapshotFact).filter(Boolean);
}
function createScoutingSnapshotMetrics(record, template = [], signal = null) {
  const profileLabel = normalizeScoutingText(template.profileLabel, 120) || getScoutingRecordBestRoleLabel(record);
  const rows = getScoutingRoleMetricRows(record, template)
    .filter((row) => Number.isFinite(row.percentile))
    .sort((first, second) => (second.weightedScore || 0) - (first.weightedScore || 0))
    .slice(0, 8)
    .map((row) => ({
      label: row.metric?.label || row.label || row.metricId,
      value: formatScoutingSnapshotMetricValue(row.value),
      percentile: String(Math.round(row.percentile)),
      quality: row.quality,
      group: profileLabel,
    }));
  const bestSignal = signal && Number.isFinite(signal.percentile)
    ? [
        {
          label: signal.metric?.label || "Best signal",
          value: formatScoutingSnapshotMetricValue(signal.value),
          percentile: String(Math.round(signal.percentile)),
          quality: signal.quality,
          group: "Best signal",
        },
      ]
    : [];
  const signalLabel = normalizeScoutingText(bestSignal[0]?.label, 120).toLowerCase();
  return [...bestSignal, ...rows.filter((row) => normalizeScoutingText(row.label, 120).toLowerCase() !== signalLabel)]
    .map(normalizeScoutingPlayerSnapshotMetric)
    .filter(Boolean)
    .slice(0, 12);
}
function createScoutingPlayerSnapshot(record, options = {}) {
  if (!record) {
    return null;
  }
  const recordId = getScoutingRecordId(record);
  if (!recordId) {
    return null;
  }
  const includeAnalysis = options.includeAnalysis !== false;
  const roleFit = includeAnalysis ? getScoutingRoleFitScore(record) : null;
  const signal = includeAnalysis ? getScoutingBestSignal(record) : null;
  const template = includeAnalysis ? getScoutingRadarTemplate(record) : [];
  const bestRole = includeAnalysis ? getScoutingRecordBestRoleLabel(record) : "";
  const nationality = getScoutingRecordNationalityMeta(record);
  const signalPercentile = Number.isFinite(signal?.percentile) ? Math.round(signal.percentile) : null;
  const summary = includeAnalysis
    ? [
        bestRole ? `Best role: ${bestRole}` : "",
        Number.isFinite(roleFit) ? `Role fit P${Math.round(roleFit)}` : "",
        signal?.metric?.label && Number.isFinite(signalPercentile) ? `Best signal: ${signal.metric.label} P${signalPercentile}` : "",
      ].filter(Boolean).join(". ")
    : "";
  return normalizeScoutingPlayerSnapshot({
    recordId,
    name: getScoutingRecordName(record),
    club: getScoutingRecordTeam(record),
    position: getScoutingRecordPosition(record),
    age: String(getScoutingRecordAge(record) || ""),
    minutes: String(getScoutingRecordMinutes(record) || ""),
    birthCountry: getScoutingRecordBirthCountry(record),
    passportCountry: getScoutingRecordPassportCountry(record),
    nationalityCode: nationality.code,
    nationalityLabel: nationality.label,
    dateOfBirth: getScoutingRecordDateOfBirth(record),
    height: formatScoutingSnapshotPhysicalValue(record?.[scoutingRecordIndex.height], "cm"),
    weight: formatScoutingSnapshotPhysicalValue(record?.[scoutingRecordIndex.weight], "kg"),
    imageUrl: getScoutingRecordImageUrl(record),
    league: getScoutingRecordLeague(record),
    season: getScoutingRecordSeason(record),
    bestRole,
    fit: Number.isFinite(roleFit) ? `P${roleFit}` : "",
    signalLabel: signal?.metric?.label || "",
    signalPercentile: Number.isFinite(signalPercentile) ? String(signalPercentile) : "",
    summary,
    facts: createScoutingSnapshotFacts(record, { nationality, bestRole, roleFit }),
    metrics: includeAnalysis ? createScoutingSnapshotMetrics(record, template, signal) : [],
  });
}
function mergeScoutingSnapshotValue(value, previousValue) {
  if (Array.isArray(value)) {
    return value.length ? value : Array.isArray(previousValue) ? previousValue : [];
  }
  return value || previousValue || "";
}
function rememberScoutingRecordSnapshot(record, state = ensureScoutingState(), options = {}) {
  const snapshot = createScoutingPlayerSnapshot(record, options);
  if (!snapshot) {
    return null;
  }
  const snapshots = getScoutingPlayerSnapshots(state);
  const previous = snapshots[snapshot.recordId] || {};
  state.playerSnapshots = {
    ...snapshots,
    [snapshot.recordId]: Object.fromEntries(
      Object.entries({
        ...previous,
        ...snapshot,
        updatedAt: new Date().toISOString(),
      }).map(([key, value]) => [key, mergeScoutingSnapshotValue(value, previous[key])])
    ),
  };
  return state.playerSnapshots[snapshot.recordId];
}
function getScoutingRecordSnapshot(recordId, state = null) {
  const id = normalizeScoutingText(recordId, 160);
  return id ? getScoutingPlayerSnapshots(state)[id] || null : null;
}
function getScoutingSnapshotFallbackRecord(recordId, state = null) {
  const snapshot = getScoutingRecordSnapshot(recordId, state);
  if (!snapshot) {
    return null;
  }
  const record = [];
  record[scoutingRecordIndex.id] = snapshot.recordId;
  record[scoutingRecordIndex.player] = snapshot.name || "Saved player";
  record[scoutingRecordIndex.team] = snapshot.club || "";
  record[scoutingRecordIndex.teamWithinTimeframe] = snapshot.club || "";
  record[scoutingRecordIndex.league] = snapshot.league || "";
  record[scoutingRecordIndex.season] = snapshot.season || "";
  record[scoutingRecordIndex.position] = snapshot.position || "";
  record[scoutingRecordIndex.age] = snapshot.age || "";
  record[scoutingRecordIndex.matches] = "";
  record[scoutingRecordIndex.minutes] = snapshot.minutes || "";
  record[scoutingRecordIndex.birthCountry] = snapshot.birthCountry || "";
  record[scoutingRecordIndex.passportCountry] = snapshot.passportCountry || "";
  record[scoutingRecordIndex.imageUrl] = snapshot.imageUrl || "";
  record[scoutingRecordIndex.metrics] = {};
  return record;
}
function resetScoutingComputedCaches() {
  scoutingPercentileCache = new Map();
  scoutingMiniRadarService.resetCache();
  scoutingRecordSearchCorpusCache = new Map();
  scoutingMetricAliasCache = new Map();
  scoutingRoleProfileCache = new Map();
  scoutingRecordIntelligenceCache = new Map();
  scoutingMetricIndexCache = { database: null, byId: new Map() };
  scoutingRecordIdLookupCache = new Map();
  scoutingRecordNameLookupCache = new Map();
  scoutingRecordPersonLookupCache = new Map();
  scoutingRecordLookupFingerprint = "";
  scoutingMarketIntelVersion = 0;
  scoutingApiProfileService.resetCache();
  footballScienceDbProfileService.resetCache();
  scoutingProfileOverviewController.clearInProgress();
  scoutingDataQualitySummaryCache = { key: "", value: null };
  scoutingFilteredDatabaseNavigationCache = {
    key: "",
    ids: [],
    indexById: new Map(),
  };
  scoutingFilteredDatabaseCache = {
    key: "",
    records: [],
  };
}

function hydrateScoutingFilteredDatabaseNavigationCache(records = [], cacheKey = "") {
  if (!Array.isArray(records) || !cacheKey) {
    scoutingFilteredDatabaseNavigationCache = {
      key: cacheKey || "",
      ids: [],
      indexById: new Map(),
    };
    return scoutingFilteredDatabaseNavigationCache;
  }
  if (scoutingFilteredDatabaseNavigationCache.key === cacheKey) {
    return scoutingFilteredDatabaseNavigationCache;
  }
  const indexById = new Map();
  const ids = [];
  for (let i = 0; i < records.length; i += 1) {
    const recordId = getScoutingRecordId(records[i]);
    if (!recordId) {
      continue;
    }
    if (indexById.has(recordId)) {
      continue;
    }
    indexById.set(recordId, ids.length);
    ids.push(recordId);
  }
  scoutingFilteredDatabaseNavigationCache = {
    key: cacheKey,
    ids,
    indexById,
  };
  return scoutingFilteredDatabaseNavigationCache;
}

function touchScoutingIntelligenceCache() {
  scoutingIntelligenceCacheVersion += 1;
  scoutingRecordIntelligenceCache = new Map();
}
function cloneScoutingList(list = {}) {
  const name = normalizeScoutingText(list.name, 80) || "Scouting List";
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return {
    id: normalizeScoutingText(list.id, 120) || `scouting-list-${slug || "list"}-${Date.now()}`,
    name,
    recordIds: normalizeScoutingRecordIds(list.recordIds),
  };
}
function cloneScoutingSavedView(view = {}) {
  const name = normalizeScoutingText(view.name, 80) || "Saved view";
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return {
    id: normalizeScoutingText(view.id, 120) || `scouting-view-${slug || "view"}-${Date.now()}`,
    name,
    filters: normalizeScoutingDatabaseFilters(view.filters),
    createdAt: normalizeScoutingText(view.createdAt, 40) || new Date().toISOString(),
  };
}
function cloneScoutingTargetState(target = {}) {
  return {
    id: normalizeScoutingText(target.id, 120) || `scouting-target-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    recordId: normalizeScoutingText(target.recordId, 160),
    name: normalizeScoutingText(target.name, 180),
    club: normalizeScoutingText(target.club, 180),
    position: normalizeScoutingText(target.position, 80),
    age: normalizeScoutingText(target.age, 20),
    status: normalizeScoutingTargetStatus(target.status),
    priority: normalizeScoutingTargetPriority(target.priority),
    fit: normalizeScoutingText(target.fit, 40),
    notes: normalizeScoutingText(target.notes, 900),
    slotId: normalizeScoutingText(target.slotId, 40),
    owner: normalizeScoutingText(target.owner, 80),
    nextAction: normalizeScoutingText(target.nextAction, 220),
    nextActionDate: normalizeScoutingDateText(target.nextActionDate),
    lastContact: normalizeScoutingDateText(target.lastContact),
    decisionDeadline: normalizeScoutingDateText(target.decisionDeadline),
    createdAt: normalizeScoutingText(target.createdAt, 40) || new Date().toISOString(),
    updatedAt: normalizeScoutingText(target.updatedAt, 40) || normalizeScoutingText(target.createdAt, 40) || new Date().toISOString(),
  };
}
function cloneScoutingMarketIntelState(value = {}) {
  return Object.entries(value && typeof value === "object" && !Array.isArray(value) ? value : {}).reduce((next, [recordId, info]) => {
    const id = normalizeScoutingText(recordId || info?.recordId, 160);
    if (id) {
      next[id] = normalizeScoutingMarketInfo(id, info || {});
    }
    return next;
  }, {});
}
function cloneScoutingReportsState(reports = []) {
  return Array.isArray(reports) ? reports.map(normalizeScoutingReport) : [];
}

const scoutingDurableStateStorageKey = "football-scouting-durable-state-v1";
let scoutingDurableHydrating = false;
const scoutingDurableHydrationCache = new WeakMap();

function getScoutingDurableScopeKey() {
  const context = activeContext || {};
  const team =
    normalizeScoutingText(context.teamName, 80) ||
    normalizeScoutingText(context.teamLabel, 80) ||
    normalizeScoutingText(context.clubName, 80) ||
    "default-team";
  return normalizeScoutingText(team, 80).toLowerCase();
}

function readScoutingDurableStateRaw() {
  if (!window.localStorage) return "";
  try {
    return window.localStorage.getItem(scoutingDurableStateStorageKey) || "{}";
  } catch (error) {
    return "";
  }
}

function readScoutingDurableStateStore(rawValue = null) {
  if (!window.localStorage) return {};
  try {
    const raw = typeof rawValue === "string" ? rawValue : readScoutingDurableStateRaw();
    const parsed = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    return {};
  }
}

function writeScoutingDurableStateStore(store) {
  if (!window.localStorage) return null;
  try {
    const serialized = JSON.stringify(store || {});
    window.localStorage.setItem(scoutingDurableStateStorageKey, serialized);
    return serialized;
  } catch (error) {
    // Local storage can fail in private mode. The central write still runs.
    return null;
  }
}

function mergeScoutingItemsById(currentItems = [], durableItems = [], cloneItem = (item) => item) {
  const itemsById = new Map();
  durableItems.forEach((item) => {
    const cloned = cloneItem(item);
    const id = normalizeScoutingText(cloned?.id, 160);
    if (id) itemsById.set(id, cloned);
  });
  currentItems.forEach((item) => {
    const cloned = cloneItem(item);
    const id = normalizeScoutingText(cloned?.id, 160);
    if (id) itemsById.set(id, cloned);
  });
  return Array.from(itemsById.values());
}

function cloneScoutingStateObject(value = {}) {
  return value && typeof value === "object" ? JSON.parse(JSON.stringify(value)) : {};
}

function normalizeScoutingDurableStateSlice(state = {}) {
  const shadowClone =
    typeof cloneScoutingShadowXi === "function" ? cloneScoutingShadowXi(state.shadowXi || {}) : cloneScoutingStateObject(state.shadowXi);
  const myTeamClone =
    typeof cloneScoutingMyTeam === "function" ? cloneScoutingMyTeam(state.myTeam || {}) : cloneScoutingStateObject(state.myTeam);
  return {
    savedViews: Array.isArray(state.savedViews) ? state.savedViews.map(cloneScoutingSavedView) : [],
    favoriteRecordIds: normalizeScoutingRecordIds(state.favoriteRecordIds),
    contactLog: Array.isArray(state.contactLog) ? state.contactLog.map(normalizeScoutingContactLogEntry) : [],
    comparisonLab: normalizeScoutingComparisonLab(state.comparisonLab || {}),
    compareRecordIds: normalizeScoutingRecordIds(state.compareRecordIds),
    targets: Array.isArray(state.targets) ? state.targets.map(cloneScoutingTargetState) : [],
    marketIntel: cloneScoutingMarketIntelState(state.marketIntel),
    reports: cloneScoutingReportsState(state.reports),
    lists: Array.isArray(state.lists) ? state.lists.map(cloneScoutingList) : [],
    shadowXi: shadowClone,
    myTeam: myTeamClone,
    playerSnapshots: state.playerSnapshots && typeof state.playerSnapshots === "object" ? { ...state.playerSnapshots } : {},
  };
}

function hydrateScoutingDurableState(state) {
  if (!state || scoutingDurableHydrating) return state;
  const scopeKey = getScoutingDurableScopeKey();
  const storageRaw = readScoutingDurableStateRaw();
  const cachedHydration = scoutingDurableHydrationCache.get(state);
  if (cachedHydration?.scopeKey === scopeKey && cachedHydration.storageRaw === storageRaw) {
    return state;
  }
  scoutingDurableHydrating = true;
  try {
    const store = readScoutingDurableStateStore(storageRaw);
    const durable = normalizeScoutingDurableStateSlice(store[scopeKey] || {});

    state.savedViews = mergeScoutingItemsById(
      Array.isArray(state.savedViews) ? state.savedViews : [],
      durable.savedViews,
      cloneScoutingSavedView,
    );
    state.favoriteRecordIds = normalizeScoutingRecordIds([
      ...(Array.isArray(durable.favoriteRecordIds) ? durable.favoriteRecordIds : []),
      ...(Array.isArray(state.favoriteRecordIds) ? state.favoriteRecordIds : []),
    ]);
    state.contactLog = mergeScoutingItemsById(
      Array.isArray(state.contactLog) ? state.contactLog : [],
      durable.contactLog,
      normalizeScoutingContactLogEntry,
    ).sort((a, b) => normalizeScoutingText(b.createdAt, 40).localeCompare(normalizeScoutingText(a.createdAt, 40)));
    state.lists = mergeScoutingItemsById(
      Array.isArray(state.lists) ? state.lists : [],
      durable.lists,
      cloneScoutingList,
    );
    state.compareRecordIds = normalizeScoutingRecordIds([
      ...(Array.isArray(durable.compareRecordIds) ? durable.compareRecordIds : []),
      ...(Array.isArray(state.compareRecordIds) ? state.compareRecordIds : []),
    ]).slice(0, 5);
    state.targets = mergeScoutingItemsById(
      Array.isArray(state.targets) ? state.targets : [],
      durable.targets,
      cloneScoutingTargetState,
    ).sort((a, b) => normalizeScoutingText(b.updatedAt || b.createdAt, 40).localeCompare(normalizeScoutingText(a.updatedAt || a.createdAt, 40)));
    state.reports = mergeScoutingItemsById(
      Array.isArray(state.reports) ? state.reports : [],
      durable.reports,
      normalizeScoutingReport,
    ).sort((a, b) => normalizeScoutingText(b.createdAt, 40).localeCompare(normalizeScoutingText(a.createdAt, 40)));
    state.marketIntel = {
      ...(durable.marketIntel || {}),
      ...(state.marketIntel && typeof state.marketIntel === "object" ? cloneScoutingMarketIntelState(state.marketIntel) : {}),
    };
    const currentComparisonLab = normalizeScoutingComparisonLab(state.comparisonLab || {});
    state.comparisonLab = !currentComparisonLab.playerIds.some(Boolean) && store[scopeKey]?.comparisonLab
      ? durable.comparisonLab : currentComparisonLab;
    const hasShadowData =
      state.shadowXi &&
      (Object.keys(state.shadowXi.slots || {}).length ||
        Object.keys(state.shadowXi.positions || {}).length ||
        (Array.isArray(state.shadowXi.boards) && state.shadowXi.boards.length));
    const hasMyTeamData =
      state.myTeam &&
      (Object.keys(state.myTeam.slots || {}).length ||
        Object.keys(state.myTeam.positions || {}).length ||
        (Array.isArray(state.myTeam.players) && state.myTeam.players.length));
    state.shadowXi = hasShadowData ? cloneScoutingStateObject(state.shadowXi) : durable.shadowXi;
    state.myTeam = hasMyTeamData ? cloneScoutingStateObject(state.myTeam) : durable.myTeam;
    state.playerSnapshots = {
      ...(durable.playerSnapshots || {}),
      ...(state.playerSnapshots && typeof state.playerSnapshots === "object" ? state.playerSnapshots : {}),
    };
    scoutingDurableHydrationCache.set(state, { scopeKey, storageRaw });
  } finally {
    scoutingDurableHydrating = false;
  }
  return state;
}

function persistScoutingDurableState(state) {
  if (!state || scoutingDurableHydrating) return;
  const scopeKey = getScoutingDurableScopeKey();
  const store = readScoutingDurableStateStore();
  store[scopeKey] = normalizeScoutingDurableStateSlice(state);
  const storageRaw = writeScoutingDurableStateStore(store);
  if (typeof storageRaw === "string") {
    scoutingDurableHydrationCache.set(state, { scopeKey, storageRaw });
  }
}
function normalizeScoutingDatabaseFilters(filters = {}) {
  const minMinutes = Number(filters.minMinutes);
  const maxMinutes = Number(filters.maxMinutes);
  const metricId = normalizeScoutingText(filters.metricId, 120);
  const metricIds = Array.isArray(filters.metricIds)
    ? filters.metricIds.map((item) => normalizeScoutingText(item, 120)).filter((item) => item && item !== "all")
    : metricId && metricId !== "all"
      ? [metricId]
      : [];
  return {
    query: normalizeScoutingText(filters.query, 120),
    league: normalizeScoutingLeague(filters.league) || "all",
    team: normalizeScoutingText(filters.team, 160) || "all",
    countries: normalizeScoutingCountryFilters(filters.countries ?? filters.country),
    season: normalizeScoutingText(filters.season, 80) || "all",
    position: normalizeScoutingText(filters.position, 40) || "all",
    minMinutes: Number.isFinite(minMinutes) && minMinutes >= 0 ? Math.round(minMinutes) : 0,
    minMinutesIntentional: Boolean(filters.minMinutesIntentional),
    maxMinutes: Number.isFinite(maxMinutes) && maxMinutes >= 0 ? Math.round(maxMinutes) : 0,
    minAge: normalizeScoutingText(filters.minAge, 12),
    maxAge: normalizeScoutingText(filters.maxAge, 12),
    metricId: metricIds[0] || metricId || "all",
    metricIds: Array.from(new Set(metricIds)).slice(0, 20),
    metricMin: normalizeScoutingText(filters.metricMin, 12),
    roleProfileId: normalizeScoutingRoleProfileId(filters.roleProfileId, "all"),
    benchmarkMode: normalizeScoutingBenchmarkMode(filters.benchmarkMode),
    roleFitMin: normalizeScoutingText(filters.roleFitMin, 12),
    roleFloorMin: normalizeScoutingText(filters.roleFloorMin, 12),
    signalMode: normalizeScoutingText(filters.signalMode, 40) || "all",
    marketStatus: normalizeScoutingText(filters.marketStatus, 40) || "all",
    sortMetricId: normalizeScoutingText(filters.sortMetricId, 120) || "minutes",
    source: scoutingDatabaseSourcePolicy.normalizeFilterSource(filters.source),
    fsdbGenderSegment: normalizeFootballScienceDbGenderSegment(filters.fsdbGenderSegment || filters.genderSegment),
    fsdbCursor: normalizeScoutingText(filters.fsdbCursor, 400),
    fsdbCursorStack: Array.isArray(filters.fsdbCursorStack)
      ? filters.fsdbCursorStack.map((cursor) => normalizeScoutingText(cursor, 400)).filter(Boolean).slice(0, 50)
      : [],
    offset: Math.max(0, Math.floor(Number(filters.offset) || 0)),
  };
}
const platformModuleLoader = {
  loadScript(...args) {
    return activeContext.platformModuleLoader.loadScript(...args);
  },
};
const ui = {
  get scoutingWorkspace() {
    return activeContext.ui.scoutingWorkspace;
  },
};
function getScoutingDatabase() {
  const activeFilters = normalizeScoutingDatabaseFilters(ensureScoutingState().databaseFilters);
  const selectedSource = activeFilters.source;
  const activeDatabase = window.__footballScienceScoutingDatabase;
  if (selectedSource === "fsdb") {
    const databaseSegment = normalizeFootballScienceDbGenderSegment(activeDatabase?.page?.genderSegment);
    if (
      scoutingDatabaseSourcePolicy.isFootballScienceDbDatabase(activeDatabase) &&
      activeFilters.fsdbGenderSegment &&
      databaseSegment === activeFilters.fsdbGenderSegment &&
      Array.isArray(activeDatabase.records) &&
      Array.isArray(activeDatabase.metrics)
    ) {
      rememberScoutingDatabaseRecords(activeDatabase);
      return activeDatabase;
    }
    return null;
  }
  const activeScoutingDatabase = activeDatabase;
  if (
    !scoutingDatabaseSourcePolicy.isFootballScienceDbDatabase(activeScoutingDatabase) &&
    activeScoutingDatabase &&
    Array.isArray(activeScoutingDatabase.records) &&
    Array.isArray(activeScoutingDatabase.metrics)
  ) {
    rememberScoutingDatabaseRecords(activeScoutingDatabase);
    return activeScoutingDatabase;
  }
  if (!scoutingImportedDatabaseLoaded) {
    scoutingImportedDatabaseLoaded = true;
    try {
      const stored = window.localStorage?.getItem(scoutingImportedDatabaseStorageKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && Array.isArray(parsed.records) && Array.isArray(parsed.metrics)) {
          window.__footballScienceImportedScoutingDatabase = parsed;
        }
      }
    } catch {}
  }
  const importedDatabase = window.__footballScienceImportedScoutingDatabase;
  if (importedDatabase && Array.isArray(importedDatabase.records) && Array.isArray(importedDatabase.metrics)) {
    rememberScoutingDatabaseRecords(importedDatabase);
    return importedDatabase;
  }
  return null;
}
function isScoutingDatabaseLoaded() {
  const database = getScoutingDatabase();
  return Boolean(database && database.source !== "ui-import");
}
function isScoutingApiDatabaseActive() {
  return scoutingDatabaseSourcePolicy.isApiDatabase(getScoutingDatabase());
}
function isScoutingWorkerDatabaseActive() {
  return scoutingDatabaseSourcePolicy.isWorkerDatabase(getScoutingDatabase());
}
function isFootballScienceDbDatabaseActive() {
  return scoutingDatabaseSourcePolicy.isFootballScienceDbDatabase(getScoutingDatabase());
}
function isScoutingPagedDatabaseActive() {
  return scoutingDatabaseSourcePolicy.isPagedDatabase(getScoutingDatabase());
}
function getScoutingAssetVersion() {
  return encodeURIComponent(window.__assetVersion || "dev");
}
function normalizeScoutingApiAccessToken(value = "") {
  const token = String(value || "").trim();
  if (!token || token.length > SCOUTING_API_ACCESS_TOKEN_MAX_LENGTH) {
    return "";
  }
  return token;
}
function normalizeFootballScienceDbGenderSegment(value = "") {
  return scoutingDatabaseSourcePolicy.normalizeFootballScienceDbGenderSegment(value);
}
function getFootballScienceDbGenderSegmentOption(value = "") {
  return scoutingDatabaseSourcePolicy.getFootballScienceDbGenderSegmentOption(value);
}
function getFootballScienceDbGenderSegmentLabel(value = "", options = {}) {
  return scoutingDatabaseSourcePolicy.getFootballScienceDbGenderSegmentLabel(value, options);
}
async function getScoutingApiAccessToken(options = {}) {
  if (window.platformAuthReadyPromise instanceof Promise) {
    try {
      await window.platformAuthReadyPromise;
    } catch {
      // Keep the local scouting database fallback available if auth boot is not ready.
    }
  }
  const authStore = window.platformAuthStore;
  if (typeof authStore?.getAccessToken !== "function") {
    return "";
  }
  try {
    if (options.forceRefresh && typeof authStore.refreshAccessToken === "function") {
      const refreshedToken = normalizeScoutingApiAccessToken(await authStore.refreshAccessToken());
      if (refreshedToken) {
        return refreshedToken;
      }
    }
    return normalizeScoutingApiAccessToken(await authStore.getAccessToken());
  } catch {
    return "";
  }
}
function requestScoutingSignIn() {
  const authStore = window.platformAuthStore;
  const supabase = typeof authStore?.getSupabaseClient === "function" ? authStore.getSupabaseClient() : null;
  if (typeof supabase?.auth?.signOut === "function") {
    supabase.auth.signOut({ scope: "local" }).catch(() => {}).finally(() => window.location.reload());
    return true;
  }
  if (typeof authStore?.clearCurrentUser === "function") {
    authStore.clearCurrentUser();
    window.location.reload();
    return true;
  }
  window.location.reload();
  return true;
}
function getScoutingApiQueryFromState() {
  const state = ensureScoutingState();
  const filters = normalizeScoutingDatabaseFilters(state.databaseFilters);
  const existingDatabase = getScoutingDatabase();
  const offset = getScoutingApiOffset(filters.offset);
  const includeTotal = offset === 0;
  const hasPagedMetrics =
    ["api", "worker"].includes(existingDatabase?.source) && Array.isArray(existingDatabase?.metrics) && existingDatabase.metrics.length > 0;
  return {
    action: "snapshot",
    query: filters.query || "",
    league: filters.league === "all" ? "" : filters.league,
    team: filters.team === "all" ? "" : filters.team,
    countries: filters.countries.join(","),
    season: filters.season === "all" ? "" : filters.season,
    position: filters.position === "all" ? "" : filters.position,
    minMinutes: filters.minMinutes || 0,
    maxMinutes: filters.maxMinutes || 0,
    minAge: filters.minAge || "",
    maxAge: filters.maxAge || "",
    metricId: filters.metricIds?.[0] || filters.metricId || "",
    metricIds: Array.isArray(filters.metricIds) && filters.metricIds.length ? filters.metricIds.join(",") : "",
    metricMin: filters.metricMin || "",
    sortMetricId: filters.sortMetricId,
    offset,
    includeTotal: includeTotal ? "1" : "0",
    includeMetrics: hasPagedMetrics ? "0" : "1",
    includeBenchmarks: isScoutingDatabaseAdvancedMode() || filters.roleProfileId !== "all" || filters.signalMode !== "all" ||
      filters.roleFitMin || filters.roleFloorMin || !["minutes", "matches", "age"].includes(filters.sortMetricId) ? "1" : "0",
    limit: SCOUTING_API_DATABASE_PAGE_LIMIT,
  };
}
function getScoutingWorkerQueryFromState() {
  const options = getScoutingDatabase()?.options;
  const hasWorkerOptions =
    Array.isArray(options?.leagues) &&
    Array.isArray(options?.teams) &&
    Array.isArray(options?.countryTokens) && !getScoutingDatabase()?.page?.preview &&
    Array.isArray(options?.seasons) &&
    Array.isArray(options?.positions);
  return {
    ...getScoutingApiQueryFromState(),
    includeOptions: hasWorkerOptions ? "0" : "1",
  };
}
function shouldUseScoutingWorkerPreviewFirst(filters = normalizeScoutingDatabaseFilters(ensureScoutingState().databaseFilters)) {
  const metricMin = Number(filters.metricMin);
  return (
    filters.source !== "fsdb" &&
    !filters.query &&
    filters.league === "all" &&
    filters.team === "all" &&
    !filters.countries.length &&
    filters.season === "all" &&
    filters.position === "all" &&
    !filters.minMinutes &&
    !filters.maxMinutes &&
    !filters.minAge &&
    !filters.maxAge &&
    (!Array.isArray(filters.metricIds) || filters.metricIds.length === 0) &&
    (!filters.metricId || filters.metricId === "all") &&
    (!Number.isFinite(metricMin) || metricMin <= 0) &&
    (!filters.roleProfileId || filters.roleProfileId === "all") &&
    !filters.roleFitMin &&
    !filters.roleFloorMin &&
    (!filters.signalMode || filters.signalMode === "all") &&
    (!filters.marketStatus || filters.marketStatus === "all") &&
    (!filters.sortMetricId || filters.sortMetricId === "minutes") &&
    getScoutingApiOffset(filters.offset) === 0
  );
}
function getScoutingApiOffset(value) {
  const offset = Math.floor(Number(value));
  return Number.isFinite(offset) && offset >= 0 ? offset : 0;
}
function getScoutingDatabaseLiveSearchQuery(fallbackQuery = "") {
  const searchDraft = getScoutingDatabaseSearchDraft();
  if (searchDraft !== null) {
    return normalizeScoutingText(searchDraft, 120);
  }
  const searchInput = ui.scoutingWorkspace?.querySelector("[data-scouting-database-search-input]");
  const liveQuery = normalizeScoutingText(searchInput?.value, 120);
  return liveQuery || normalizeScoutingText(fallbackQuery, 120);
}
function getScoutingDatabasePageOffset(totalRecordCount = 0) {
  const rawOffset = getScoutingApiOffset((ensureScoutingState().databaseFilters || {}).offset);
  const total = Math.max(0, Math.floor(Number(totalRecordCount) || 0));
  if (!total) {
    return 0;
  }
  const lastPageStart = Math.max(0, Math.floor((total - 1) / SCOUTING_DATABASE_PAGE_SIZE) * SCOUTING_DATABASE_PAGE_SIZE);
  return Math.max(0, Math.min(rawOffset, lastPageStart));
}
async function fetchScoutingApi(query = {}, options = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim()) {
      params.set(key, String(value));
    }
  });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = await getScoutingApiAccessToken({ forceRefresh: attempt > 0 });
    if (!token) {
      return { ok: false, status: 401, reason: "Scouting API requires an authenticated session." };
    }
    try {
      const response = await fetch(`/api/scouting${params.toString() ? `?${params.toString()}` : ""}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: options.signal,
      });
      const text = await response.text();
      let result = {};
      if (text) {
        try {
          result = JSON.parse(text);
        } catch {
          result = { reason: text.slice(0, 240) };
        }
      }
      if (response.status === 401 && attempt === 0) {
        continue;
      }
      if (!response.ok || result?.ok === false) {
        return {
          ok: false,
          status: response.status,
          reason: result?.reason || result?.message || `Scouting API failed (${response.status}).`,
        };
      }
      return { ok: true, status: response.status, result };
    } catch (error) {
      if (error?.name === "AbortError") {
        throw error;
      }
      return { ok: false, status: 0, reason: error?.message || "Scouting API could not be reached." };
    }
  }
  return { ok: false, status: 401, reason: "Scouting API requires a fresh authenticated session." };
}
function mapScoutingPositionToFootballScienceDbGroup(position = "") {
  return footballScienceDbScoutingAdapter.mapPositionToGroup(position);
}
function getFootballScienceDbQueryFromState() {
  const state = ensureScoutingState();
  const filters = normalizeScoutingDatabaseFilters(state.databaseFilters);
  return {
    action: "players",
    query: filters.query || "",
    currentTeam: filters.team === "all" ? "" : filters.team,
    currentCompetition: filters.league === "all" ? "" : filters.league,
    positionGroup: filters.position === "all" ? "" : mapScoutingPositionToFootballScienceDbGroup(filters.position),
    genderSegment: filters.fsdbGenderSegment,
    cursor: filters.fsdbCursor || "",
    includeTotal: filters.fsdbCursor ? "0" : "1",
    limit: SCOUTING_API_DATABASE_PAGE_LIMIT,
  };
}
async function fetchFootballScienceDbApi(query = {}, options = {}) {
  return footballScienceDbApiClient.fetchApi(query, options);
}
function calculateScoutingAgeFromBirthDate(dateOfBirth = "", birthYear = null) {
  return footballScienceDbScoutingAdapter.calculateAgeFromBirthDate(dateOfBirth, birthYear);
}
function getFootballScienceDbReadiness(player = {}) {
  return footballScienceDbScoutingAdapter.getReadiness(player);
}
function footballSciencePlayerToScoutingRecord(player = {}) {
  return footballScienceDbScoutingAdapter.playerToScoutingRecord(player);
}
function applyFootballScienceDbDatabase(result = {}) {
  if (!Array.isArray(result.players)) {
    return null;
  }
  const existing = window.__footballScienceScoutingDatabase;
  const page = result.page && typeof result.page === "object" ? result.page : {};
  const filters = normalizeScoutingDatabaseFilters(ensureScoutingState().databaseFilters);
  const database = {
    source: "fsdb",
    importedAt: new Date().toISOString(),
    metrics: Array.isArray(existing?.metrics) && existing.source !== "fsdb" ? existing.metrics : [],
    records: result.players.map(footballSciencePlayerToScoutingRecord),
    options: existing?.options || null,
    page: {
      mode: "fsdb",
      limit: Math.max(1, Math.floor(Number(page.limit) || SCOUTING_API_DATABASE_PAGE_LIMIT)),
      cursor: normalizeScoutingText(filters.fsdbCursor, 400),
      genderSegment: filters.fsdbGenderSegment,
      nextCursor: normalizeScoutingText(page.nextCursor, 400),
      returned: Math.max(0, Math.floor(Number(page.returned) || 0)),
      total: Number.isFinite(Number(page.total)) ? Math.max(0, Math.floor(Number(page.total))) : null,
      hasMore: Boolean(page.hasMore),
    },
  };
  window.__footballScienceScoutingDatabase = database;
  resetScoutingComputedCaches();
  rememberScoutingDatabaseRecords(database);
  queueFootballScienceDbQualityLoad();
  return database;
}
async function loadFootballScienceDbDatabase(options = {}) {
  const query = getFootballScienceDbQueryFromState();
  if (!normalizeFootballScienceDbGenderSegment(query.genderSegment)) {
    throw new Error("Choose Women's or Men's players before loading Football Science DB.");
  }
  const response = await fetchFootballScienceDbApi(query, { signal: options.signal });
  if (!response.ok) {
    throw new Error(response.reason || "Football Science DB is not available.");
  }
  const database = applyFootballScienceDbDatabase(response.result || {});
  if (!database) {
    throw new Error(response.result?.reason || "Football Science DB returned no players.");
  }
  return database;
}
function normalizeFootballScienceDbQualityNumber(value) {
  return footballScienceDbScoutingModels.normalizeQualityNumber(value);
}
function normalizeFootballScienceDbQualityPlayer(player = {}) {
  return footballScienceDbScoutingModels.normalizeQualityPlayer(player);
}
function normalizeFootballScienceDbQualitySummary(summary = {}) {
  return footballScienceDbScoutingModels.normalizeQualitySummary(summary);
}
async function loadFootballScienceDbQuality(options = {}) {
  return footballScienceDbQualityService.load(options);
}
function queueFootballScienceDbQualityLoad(options = {}) {
  return footballScienceDbQualityService.queueLoad(options);
}
function normalizeFootballScienceDbReview(review = {}) {
  return footballScienceDbScoutingModels.normalizeReview(review);
}
function normalizeFootballScienceDbProfile(result = {}) {
  return footballScienceDbScoutingModels.normalizeProfile(result);
}
function getFootballScienceDbProfileCacheKeys(record = {}) {
  return footballScienceDbProfileService.getCacheKeys(record);
}
function getFootballScienceDbProfileCacheEntry(record = {}) {
  return footballScienceDbProfileService.getCacheEntry(record);
}
function setFootballScienceDbProfileCacheEntry(record = {}, entry = {}) {
  return footballScienceDbProfileService.setCacheEntry(record, entry);
}
function getFootballScienceDbProfileQueryFromRecord(record = {}) {
  return footballScienceDbProfileService.getQueryFromRecord(record);
}
function registerFootballScienceDbProfileRecord(record, profile = null) {
  return footballScienceDbProfileService.registerProfileRecord(record, profile);
}
function getFootballScienceDbMetricHighlights(profile = {}, limit = 6) {
  const highlights = [];
  for (const stat of profile.stats || []) {
    Object.entries(stat.metrics || {}).forEach(([key, rawValue]) => {
      const value = rawValue && typeof rawValue === "object" && !Array.isArray(rawValue) ? rawValue.value : rawValue;
      const number = Number(value);
      if (!Number.isFinite(number)) {
        return;
      }
      const label = rawValue && typeof rawValue === "object" && !Array.isArray(rawValue)
        ? normalizeScoutingText(rawValue.label || key, 90)
        : normalizeScoutingText(key, 90);
      highlights.push({
        label: label || "Metric",
        value: number,
        season: stat.season,
      });
    });
  }
  return highlights.slice(0, limit);
}
function renderFootballScienceDbReviewReasons(review = {}) {
  const reasons = Array.isArray(review.reasons) ? review.reasons : [];
  if (!reasons.length) {
    return `<div class="scouting-fsdb-review-pills"><span>Identity checks clear</span></div>`;
  }
  return `
    <div class="scouting-fsdb-review-pills">
      ${reasons
        .slice(0, 6)
        .map((reason) => `<span class="is-${escapeHtml(reason.priority || "medium")}">${escapeHtml(reason.label)}</span>`)
        .join("")}
    </div>
  `;
}
function renderFootballScienceDbProfileCollection(items = [], emptyLabel = "No rows yet.", renderer = () => "") {
  if (!items.length) {
    return `<p class="scouting-muted">${escapeHtml(emptyLabel)}</p>`;
  }
  return `<div class="scouting-fsdb-profile-list">${items.slice(0, 5).map(renderer).join("")}</div>`;
}
function renderFootballScienceDbHydratedProfilePanel(record, profile) {
  const player = profile.player || {};
  const review = profile.review || {};
  const readiness = player.dataReadiness || getScoutingRecordFootballScienceDbReadiness(record) || { label: "Identity only", spiderReady: false, statsReady: false };
  const metricHighlights = getFootballScienceDbMetricHighlights(profile);
  const spiderReady = Boolean(readiness.spiderReady);
  return `
    <section class="scouting-profile-section scouting-fsdb-profile" data-scouting-profile-fsdb-panel>
      <div class="scouting-panel-head">
        <div>
          <p class="placeholder-tag">Source enrichment profile</p>
          <h3>${escapeHtml(player.fullName || player.name || getScoutingRecordName(record))}</h3>
        </div>
        <span>${escapeHtml(review.label || readiness.label || "Review")}</span>
      </div>
      <div class="scouting-profile-facts">
        <span><strong>${escapeHtml(String(player.sourceLinkCount || profile.sourceLinks.length || 0))}</strong> sources</span>
        <span><strong>${escapeHtml(String(player.rosterEntryCount || profile.rosters.length || 0))}</strong> roster rows</span>
        <span><strong>${escapeHtml(String(player.seasonStatCount || profile.stats.length || 0))}</strong> stat seasons</span>
        <span><strong>${escapeHtml(String(player.metricCount || metricHighlights.length || 0))}</strong> metrics</span>
      </div>
      ${renderFootballScienceDbReviewReasons(review)}
      <div class="scouting-fsdb-profile-grid">
        <article>
          <span>Identity</span>
          <strong>${escapeHtml(readiness.label || "Identity only")}</strong>
          <p>${escapeHtml([
            player.currentTeam || "No club",
            player.currentCompetition || "No competition",
            player.nationality || player.birthCountry || "No nationality",
          ].join(" / "))}</p>
        </article>
        <article>
          <span>Football Science Spider</span>
          <strong>${escapeHtml(spiderReady ? "Ready" : "Locked")}</strong>
          <p>${escapeHtml(spiderReady ? "Enough FS DB metric depth for a Spider layer." : "Needs trusted season stats and at least four metrics.")}</p>
        </article>
      </div>
      <div class="scouting-fsdb-profile-columns">
        <section>
          <span>Sources</span>
          ${renderFootballScienceDbProfileCollection(profile.sourceLinks, "No source links attached yet.", (link) => `
            <article>
              <strong>${escapeHtml(link.sourceSystem || "source")}</strong>
              <em>${escapeHtml([link.verifiedStatus || "unverified", `${link.confidence || 0}%`].join(" / "))}</em>
              ${link.sourceUrl ? `<a href="${escapeHtml(link.sourceUrl)}" target="_blank" rel="noreferrer">Open source</a>` : `<p>${escapeHtml(link.sourceEntityId || "No source URL")}</p>`}
            </article>
          `)}
        </section>
        <section>
          <span>Roster history</span>
          ${renderFootballScienceDbProfileCollection(profile.rosters, "No roster rows yet.", (roster) => `
            <article>
              <strong>${escapeHtml(roster.season || "Unknown season")}</strong>
              <em>${escapeHtml([roster.team || "No team", roster.competition || "No competition"].join(" / "))}</em>
              <p>${escapeHtml([roster.position, roster.rosterStatus].filter(Boolean).join(" / ") || "Roster detail pending")}</p>
            </article>
          `)}
        </section>
        <section>
          <span>Season stats</span>
          ${renderFootballScienceDbProfileCollection(profile.stats, "No season stats yet.", (stat) => `
            <article>
              <strong>${escapeHtml(stat.season || "Unknown season")}</strong>
              <em>${escapeHtml([stat.team || "No team", `${Math.round(stat.minutes || 0).toLocaleString("en-US")} min`].join(" / "))}</em>
              <p>${escapeHtml(`${stat.metricCount || Object.keys(stat.metrics || {}).length} metrics${stat.position ? ` / ${stat.position}` : ""}`)}</p>
            </article>
          `)}
        </section>
      </div>
      ${
        metricHighlights.length
          ? `<div class="scouting-fsdb-metric-pills">
              ${metricHighlights.map((metric) => `<span><strong>${escapeHtml(metric.label)}</strong>${escapeHtml(formatScoutingNumber(metric.value))}</span>`).join("")}
            </div>`
          : ""
      }
    </section>
  `;
}
function renderFootballScienceDbProfilePanelIntoDom(recordId) {
  const record = getScoutingRecordById(recordId);
  if (!record) {
    return;
  }
  const modal = ui.scoutingWorkspace?.querySelector("[data-scouting-profile-modal]");
  if (!modal) {
    return;
  }
  const existing = modal.querySelector("[data-scouting-profile-fsdb-panel]");
  const markup = renderScoutingFootballScienceDbPanel(record);
  if (existing) {
    existing.outerHTML = markup;
  }
}
async function hydrateFootballScienceDbProfileDetails(recordId, options = {}) {
  return footballScienceDbProfileService.hydrateDetails(recordId, options);
}
function queueFootballScienceDbProfileHydration(recordId, options = {}) {
  return footballScienceDbProfileService.queueHydration(recordId, options);
}
async function openFootballScienceDbProfileFromQueue(options = {}) {
  return footballScienceDbProfileService.openFromQueue(options);
}
async function sendScoutingApiAction(payload = {}, options = {}) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = await getScoutingApiAccessToken({ forceRefresh: attempt > 0 });
    if (!token) {
      return { ok: false, status: 401, reason: "Scouting API requires an authenticated session." };
    }
    try {
      const response = await fetch("/api/scouting", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
        signal: options.signal,
      });
      const text = await response.text();
      let result = {};
      if (text) {
        try {
          result = JSON.parse(text);
        } catch {
          result = { reason: text.slice(0, 240) };
        }
      }
      if (response.status === 401 && attempt === 0) {
        continue;
      }
      if (!response.ok || result?.ok === false) {
        return {
          ok: false,
          status: response.status,
          reason: result?.reason || result?.message || `Scouting API failed (${response.status}).`,
        };
      }
      return { ok: true, status: response.status, result };
    } catch (error) {
      if (error?.name === "AbortError") {
        throw error;
      }
      return { ok: false, status: 0, reason: error?.message || "Scouting API could not be reached." };
    }
  }
  return { ok: false, status: 401, reason: "Scouting API requires a fresh authenticated session." };
}
function applyScoutingApiDatabase(result = {}) {
  const existing = getScoutingDatabase();
  if (!result.enabled || !Array.isArray(result.records)) {
    return null;
  }
  const nextMetrics = Array.isArray(result.metrics) ? result.metrics : Array.isArray(existing?.metrics) ? existing.metrics : [];
  const nextOptions = result.options || existing?.options || null;
  const database = {
    source: "api",
    sourceRows: Math.max(0, Math.floor(Number(result.rowCount || result.sourceRows) || 0)),
    importedAt: result.importedAt || new Date().toISOString(),
    metrics: nextMetrics,
    records: result.records,
    options: nextOptions,
    page: result.page || null,
  };
  window.__footballScienceScoutingDatabase = database;
  scoutingDatabaseOptionCache = null;
  resetScoutingComputedCaches();
  rememberScoutingDatabaseRecords(database);
  return database;
}
function applyScoutingWorkerDatabase(result = {}) {
  const existing = getScoutingDatabase();
  if (!Array.isArray(result.records)) {
    return null;
  }
  const database = {
    source: "worker",
    sourceRows: Math.max(0, Math.floor(Number(result.sourceRows || existing?.sourceRows) || 0)),
    importedAt: result.importedAt || existing?.importedAt || new Date().toISOString(),
    fileName: result.fileName || existing?.fileName || "",
    sheets: Array.isArray(result.sheets) ? result.sheets : Array.isArray(existing?.sheets) ? existing.sheets : [],
    metrics: Array.isArray(result.metrics) ? result.metrics : Array.isArray(existing?.metrics) ? existing.metrics : [],
    records: result.records,
    options: result.options || existing?.options || null,
    page: result.page || null,
  };
  window.__footballScienceScoutingDatabase = database;
  scoutingDatabaseOptionCache = null;
  resetScoutingComputedCaches();
  rememberScoutingDatabaseRecords(database);
  queueScoutingWorkerRecordHydration(getScoutingCompareRecordIds());
  return database;
}
function dedupeScoutingRecords(records = [], existingIds = new Set()) {
  const deduped = [];
  const seen = new Set(existingIds);
  for (const record of Array.isArray(records) ? records : []) {
    const recordId = getScoutingRecordId(record);
    if (!recordId || seen.has(recordId)) {
      continue;
    }
    seen.add(recordId);
    deduped.push(record);
  }
  return { deduped, seen };
}
function getScoutingDatabasePage() {
  const page = getScoutingDatabase()?.page;
  return page && typeof page === "object" && !Array.isArray(page)
    ? {
        limit: Math.max(1, Math.floor(Number(page.limit) || 750)),
        offset: Math.max(0, Math.floor(Number(page.offset) || 0)),
        returned: Math.max(0, Math.floor(Number(page.returned) || 0)),
        nextOffset: Number.isFinite(page.nextOffset) ? Math.max(0, Math.floor(page.nextOffset)) : null,
        cursor: normalizeScoutingText(page.cursor, 400),
        nextCursor: normalizeScoutingText(page.nextCursor, 400),
        total: Number.isFinite(page.total) ? Math.max(0, Math.floor(page.total)) : null,
        hasMore: Boolean(page.hasMore),
      }
    : null;
}
function getScoutingDatabaseTotalCount(database = getScoutingDatabase()) {
  const total = database?.page?.total;
  if (Number.isFinite(total) && total >= 0) {
    return Math.max(0, Math.floor(total));
  }
  return Array.isArray(database?.records) ? database.records.length : 0;
}
function renderScoutingDatabasePagingControls(paging = {}) {
  return scoutingDatabasePagingRenderer.render(paging);
}
function renderScoutingImportHistoryPanel() {
  const canEdit = canAdministerScoutingData();
  const imports = Array.isArray(scoutingImportHistoryCache.imports) ? scoutingImportHistoryCache.imports : [];
  const body =
    scoutingImportHistoryCache.status === "loading"
      ? `<p>Loading latest scouting player database imports...</p>`
      : scoutingImportHistoryCache.error
        ? `<p>${escapeHtml(scoutingImportHistoryCache.error)}</p>`
        : imports.length
          ? `
            <div class="scouting-import-history-list">
              ${imports
                .slice(0, 8)
                .map((item) => {
                  const status = normalizeScoutingText(item.status, 40) || "unknown";
                  const versionStatus = normalizeScoutingText(item.datasetVersionStatus, 40);
                  const rows = Number.isFinite(Number(item.rowCount)) ? Number(item.rowCount).toLocaleString("en-US") : "0";
                  const date = formatScoutingImportSummaryDate(item.publishedAt || item.updatedAt || item.createdAt);
                  return `
                    <article class="scouting-import-history-item">
                      <div>
                        <strong>${escapeHtml(item.sourceFileName || "Scouting player database import")}</strong>
                        <span>${escapeHtml(`${versionStatus || status}${item.versionNumber ? ` · v${item.versionNumber}` : ""}${date ? ` · ${date}` : ""} · ${rows} rows`)}</span>
                      </div>
                      ${
                        canEdit && item.id && item.datasetVersionId && ["superseded", "rolled_back"].includes(versionStatus)
                          ? `<button type="button" class="scouting-secondary-button" data-rollback-scouting-import="${escapeHtml(item.id)}">Rollback</button>`
                          : ""
                      }
                    </article>
                  `;
                })
                .join("")}
            </div>
          `
          : `<p>No import history yet.</p>`;
  return `
    <div class="scouting-side-panel scouting-import-history-panel" data-scouting-import-history-panel>
      <div class="scouting-panel-head">
        <div>
          <p class="placeholder-tag">Data operations</p>
          <h3>Import history</h3>
        </div>
        <button type="button" class="scouting-secondary-button" data-refresh-scouting-import-history>Refresh</button>
      </div>
      ${body}
    </div>
  `;
}
function renderScoutingImportHistoryPanelIntoDom() {
  const container =
    ui.scoutingWorkspace?.querySelector("[data-scouting-settings-data-tools]") ||
    ui.scoutingWorkspace?.querySelector(".scouting-database-side");
  if (!container) {
    return;
  }
  const existing = container.querySelector("[data-scouting-import-history-panel]");
  if (existing) {
    existing.outerHTML = renderScoutingImportHistoryPanel();
  } else {
    container.insertAdjacentHTML("beforeend", renderScoutingImportHistoryPanel());
  }
}
function loadScoutingImportHistory({ force = false } = {}) {
  if (!canAdministerScoutingData()) {
    return;
  }
  if (scoutingImportHistoryCache.promise && !force) {
    return;
  }
  if (scoutingImportHistoryCache.status === "ready" && !force) {
    renderScoutingImportHistoryPanelIntoDom();
    return;
  }
  scoutingImportHistoryCache = { ...scoutingImportHistoryCache, status: "loading", error: "" };
  renderScoutingImportHistoryPanelIntoDom();
  const promise = fetchScoutingApi({ action: "importHistory", limit: 12 })
    .then((response) => {
      if (!response.ok) {
        throw new Error(response.reason || "Could not load import history.");
      }
      scoutingImportHistoryCache = {
        status: "ready",
        imports: Array.isArray(response.result?.imports) ? response.result.imports : [],
        error: "",
        promise: null,
      };
    })
    .catch((error) => {
      scoutingImportHistoryCache = {
        status: "error",
        imports: [],
        error: error?.message || "Could not load import history.",
        promise: null,
      };
    })
    .finally(renderScoutingImportHistoryPanelIntoDom);
  scoutingImportHistoryCache.promise = promise;
}
function renderScoutingProfileApiPanel(profile = null, status = "loading", error = "") {
  if (status === "loading") {
    return `
      <section class="scouting-profile-section" data-scouting-profile-api-panel>
        <p class="placeholder-tag">Master player record</p>
        <h3>Loading season history...</h3>
      </section>
    `;
  }
  if (error) {
    return `
      <section class="scouting-profile-section" data-scouting-profile-api-panel>
        <p class="placeholder-tag">Master player record</p>
        <h3>Season history unavailable</h3>
        <p>${escapeHtml(error)}</p>
      </section>
    `;
  }
  const seasons = Array.isArray(profile?.seasons) ? profile.seasons : [];
  const summary = profile?.profileSummary && typeof profile.profileSummary === "object" ? profile.profileSummary : {};
  const player = profile?.player && typeof profile.player === "object" ? profile.player : {};
  const footballScienceDb = profile?.footballScienceDb && typeof profile.footballScienceDb === "object" && !Array.isArray(profile.footballScienceDb)
    ? profile.footballScienceDb
    : null;
  const fsdbProfile = footballScienceDb?.profile && typeof footballScienceDb.profile === "object" ? footballScienceDb.profile : null;
  const fsdbPlayer = fsdbProfile?.player && typeof fsdbProfile.player === "object" ? fsdbProfile.player : null;
  const fsdbReadiness = fsdbPlayer?.dataReadiness && typeof fsdbPlayer.dataReadiness === "object" ? fsdbPlayer.dataReadiness : null;
  const fsdbLinkStatus = normalizeScoutingText(footballScienceDb?.linkStatus, 40);
  const fsdbResolvedName = normalizeScoutingText(fsdbPlayer?.fullName || fsdbPlayer?.name, 180);
  const fsdbPanel = footballScienceDb
    ? `
      <div class="scouting-season-timeline">
        <article class="scouting-season-timeline-item">
          <strong>${escapeHtml(fsdbLinkStatus === "linked" ? "Source enrichment linked" : fsdbLinkStatus === "ambiguous" ? "Source enrichment needs review" : "Source enrichment not linked")}</strong>
          <span>${escapeHtml(
            fsdbLinkStatus === "linked"
              ? `${fsdbResolvedName || "Resolved player"} · ${fsdbReadiness?.label || "Identity ready"}`
              : footballScienceDb.reason || footballScienceDb.matchMethod || "No safe identity match yet"
          )}</span>
          <em>${escapeHtml(
            fsdbLinkStatus === "linked" && footballScienceDb.initialOnlyScoutingName && fsdbResolvedName
              ? `Initial-only scouting name resolved as ${fsdbResolvedName}`
              : fsdbLinkStatus === "linked"
                ? `${fsdbPlayer?.sourceLinkCount || 0} source links · ${fsdbPlayer?.metricCount || 0} metrics`
                : "No automatic merge is made without stronger identity evidence"
          )}</em>
        </article>
      </div>
    `
    : "";
  return `
    <section class="scouting-profile-section" data-scouting-profile-api-panel>
      <div class="scouting-panel-head">
        <div>
          <p class="placeholder-tag">Master player record</p>
          <h3>${escapeHtml(player.canonicalName || getScoutingRecordName(profile?.record))}</h3>
        </div>
        <span>${escapeHtml(summary.playerIdentityId || player.playerIdentityId || "Identity pending")}</span>
      </div>
      <div class="scouting-profile-facts">
        <span><strong>${escapeHtml(String(summary.seasonCount || seasons.length || 0))}</strong> seasons</span>
        <span><strong>${escapeHtml(Number(summary.totalMinutes || 0).toLocaleString("en-US"))}</strong> total minutes</span>
        <span><strong>${escapeHtml(String(summary.quality?.trusted || 0))}</strong> trusted metrics</span>
      </div>
      ${fsdbPanel}
      <div class="scouting-season-timeline">
        ${
          seasons.length
            ? seasons
                .slice(0, 8)
                .map((seasonRecord) => {
                  const minutes = Number(seasonRecord?.[scoutingRecordIndex.minutes] || 0).toLocaleString("en-US");
                  const position = normalizeScoutingText(seasonRecord?.[scoutingRecordIndex.position], 80);
                  return `
                    <article class="scouting-season-timeline-item">
                      <strong>${escapeHtml(getScoutingRecordSeason(seasonRecord) || "Unknown season")}</strong>
                      <span>${escapeHtml(`${getScoutingRecordTeam(seasonRecord) || "Unknown club"} · ${getScoutingRecordLeague(seasonRecord) || "Unknown league"}`)}</span>
                      <em>${escapeHtml(`${minutes} minutes · ${position || "Position unknown"}`)}</em>
                    </article>
                  `;
                })
                .join("")
            : `<p>No linked seasons yet.</p>`
        }
      </div>
    </section>
  `;
}
function renderScoutingProfileApiPanelIntoDom(recordId, profile = null, status = "loading", error = "") {
  const modal = ui.scoutingWorkspace?.querySelector("[data-scouting-profile-modal]");
  if (!modal) {
    return;
  }
  const existing = modal.querySelector("[data-scouting-profile-api-panel]");
  const markup = renderScoutingProfileApiPanel(profile, status, error);
  if (existing) {
    existing.outerHTML = markup;
  } else {
    modal.insertAdjacentHTML("beforeend", markup);
  }
}
function hydrateScoutingProfileApiDetails(recordId) {
  return scoutingApiProfileService.hydrateDetails(recordId);
}
async function loadScoutingDatabaseWithApi(options = {}) {
  const query = getScoutingApiQueryFromState();
  const response = await fetchScoutingApi(query, { signal: options.signal });
  if (options.signal?.aborted) throw new DOMException("Scouting database load was cancelled.", "AbortError");
  if (!response.ok) {
    throw new Error(response.reason || "Scouting API is not available.");
  }
  const database = applyScoutingApiDatabase(response.result || {});
  if (!database) {
    throw new Error(response.result?.reason || "Scouting database API is not enabled.");
  }
  if (!database.options) {
    void loadScoutingDatabaseFilterOptions().then(() => {
      if (ui.scoutingWorkspace) {
        renderScoutingWorkspace({ preserveFocus: true });
      }
    });
  }
  return database;
}
async function loadScoutingPreferredDatabase(options = {}) {
  const capability = await scoutingDatabaseCapabilityService.load({ signal: options.signal });
  scoutingDatabaseCapabilitySnapshot = capability;
  if (capability.available && capability.ready) {
    try {
      return await loadScoutingDatabaseWithApi(options);
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      scoutingDatabaseCapabilitySnapshot = {
        ...capability,
        degraded: true,
        fallbackReason: error?.message || "The active server dataset could not be loaded.",
      };
    }
  }
  return loadScoutingDatabaseWithWorker({ previewFirst: true, signal: options.signal });
}
function loadScoutingDatabaseFilterOptions() {
  if (!isScoutingApiDatabaseActive()) {
    return Promise.resolve(scoutingDatabaseOptionCache || { leagues: ["all"], teams: ["all"], seasons: ["all"], positions: ["ALL"] });
  }
  if (scoutingDatabaseOptionCache) {
    return Promise.resolve(scoutingDatabaseOptionCache);
  }
  if (scoutingDatabaseOptionLoadPromise) {
    return scoutingDatabaseOptionLoadPromise;
  }
  const promise = fetchScoutingApi({ action: "options" })
    .then((response) => {
      if (!response.ok) {
        throw new Error(response.reason || "Could not load scouting database filter options.");
      }
      const payload = response.result || {};
      const rawOptions = payload.options || {};
      const leagues = Array.isArray(rawOptions.leagues) ? rawOptions.leagues.filter(Boolean) : [];
      const teams = Array.isArray(rawOptions.teams) ? rawOptions.teams.filter(Boolean) : [];
      const seasons = Array.isArray(rawOptions.seasons) ? rawOptions.seasons.filter(Boolean) : [];
      const positions = Array.isArray(rawOptions.positions) ? rawOptions.positions.filter(Boolean) : [];
      const normalized = {
        countryTokens: Array.isArray(rawOptions.countryTokens) ? rawOptions.countryTokens : [],
        countries: getScoutingCountryFilterOptions(rawOptions.countryTokens),
        leagues: [...new Set(leagues.map((item) => normalizeScoutingLeague(item)).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b))),
        teams: [...new Set(teams.map((item) => String(item).trim()).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b))),
        seasons: [...new Set(seasons.map((item) => String(item).trim()).filter(Boolean))].sort((a, b) => String(b).localeCompare(String(a))),
        positions: [...new Set(positions.map((item) => String(item).trim()).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b))),
      };
      scoutingDatabaseOptionCache = normalized;
      const loadedDatabase = getScoutingDatabase();
      if (loadedDatabase && loadedDatabase.source === "api" && !loadedDatabase.options) {
        loadedDatabase.options = normalized;
      }
      return normalized;
    })
    .catch((error) => {
      scoutingDatabaseOptionLoadPromise = null;
      scoutingDatabaseOptionCache = scoutingDatabaseOptionCache || {
        leagues: ["all"],
        teams: ["all"],
        seasons: ["all"],
        positions: ["ALL"],
      };
      return scoutingDatabaseOptionCache;
    })
    .finally(() => {
      scoutingDatabaseOptionLoadPromise = null;
    });
  scoutingDatabaseOptionLoadPromise = promise;
  return promise;
}
async function stageScoutingExcelImport(database = {}, options = {}) {
  return scoutingDatasetImportClient.stage({
    database,
    file: scoutingImportDraft?.sourceFile,
    checksumSha256: scoutingImportDraft?.sourceChecksumSha256 || "",
    signal: options.signal,
    metadata: {
      source: "scouting player database",
      sourceSystem: scoutingImportDraft?.sourceSystem || getScoutingImportSourceSystem(),
      importedAt: database.importedAt || new Date().toISOString(),
      importedFrom: scoutingImportDraft?.sourceTypeLabel || scoutingImportDraft?.sourceSystem || "file-import",
      seasonOverride: scoutingImportDraft?.seasonOverride || "",
      columnMapping: scoutingImportDraft?.map || {},
    },
  });
}
async function publishScoutingDatasetVersion(datasetVersionId = "", options = {}) {
  return scoutingDatasetImportClient.publish(datasetVersionId, options);
}
function loadScoutingDatabaseWithScript(options = {}) {
  if (options.signal?.aborted) {
    return Promise.reject(new DOMException("Scouting database load was cancelled.", "AbortError"));
  }
  return platformModuleLoader
    .loadScript("scouting-import-data", "scouting-import-data.js", {
      id: "scoutingImportDataScript",
      required: true,
      async: true,
    })
    .then(() => {
      if (options.signal?.aborted) {
        throw new DOMException("Scouting database load was cancelled.", "AbortError");
      }
      return getScoutingDatabase();
    });
}
function rejectPendingScoutingDatabaseWorkerRequests(error) {
  scoutingDatabaseWorkerRequestManager.rejectAll(error);
}
function getOrCreateScoutingDatabaseWorker() {
  if (scoutingDatabaseWorker) {
    return scoutingDatabaseWorker;
  }
  if (typeof Worker !== "function") {
    return null;
  }
  const worker = new Worker(`scouting-database-worker.js?v=${getScoutingAssetVersion()}`);
  scoutingDatabaseWorker = worker;
  worker.onmessage = (event) => {
    scoutingDatabaseWorkerRequestManager.handleMessage(event.data || {});
  };
  worker.onerror = (error) => {
    if (scoutingDatabaseWorker === worker) {
      scoutingDatabaseWorker = null;
      scoutingDatabaseWorkerFullReady = false;
    }
    worker.terminate();
    rejectPendingScoutingDatabaseWorkerRequests(error);
  };
  return worker;
}
function requestScoutingDatabaseWorkerQuery(options = {}) {
  const worker = getOrCreateScoutingDatabaseWorker();
  if (!worker) {
    return Promise.reject(new Error("Scouting player database worker is unavailable."));
  }
  const timeoutMs = Math.max(1000, Math.floor(Number(options.timeoutMs) || 45000));
  return scoutingDatabaseWorkerRequestManager.request(
    worker,
    {
      type: options.type || "query",
      scriptUrl: `scouting-import-data.js?v=${getScoutingAssetVersion()}`,
      previewScriptUrl: `scouting-import-preview-data.js?v=${getScoutingAssetVersion()}`,
      query: options.query && typeof options.query === "object" ? options.query : getScoutingWorkerQueryFromState(),
      recordIds: Array.isArray(options.recordIds) ? options.recordIds : [],
    },
    { signal: options.signal, timeoutMs, type: options.type || "query" }
  );
}
function requestScoutingDatabaseWorkerRecords(recordIds = [], options = {}) {
  const ids = normalizeScoutingRecordIds(recordIds);
  if (!ids.length) {
    return Promise.resolve([]);
  }
  return requestScoutingDatabaseWorkerQuery({
    type: "recordsByIds",
    recordIds: ids,
    timeoutMs: options.timeoutMs || 8000,
  });
}
async function prewarmScoutingDatabaseWorker() {
  const filters = normalizeScoutingDatabaseFilters(ensureScoutingState().databaseFilters);
  if (
    ensureScoutingState().activeTab !== "database" ||
    filters.source === "fsdb" ||
    isScoutingDatabaseLoaded() ||
    isScoutingDatabaseLoading() ||
    typeof Worker !== "function"
  ) {
    return Promise.resolve(false);
  }
  if (scoutingDatabaseWorkerPreloadPromise) {
    return scoutingDatabaseWorkerPreloadPromise;
  }
  const useServer = await scoutingDatabaseCapabilityService.shouldUseServer().catch(() => null);
  if (useServer !== false) return false;
  if (ensureScoutingState().activeTab !== "database" || isScoutingDatabaseLoaded() || isScoutingDatabaseLoading()) return false;
  scoutingDatabaseWorkerPreloadPromise = requestScoutingDatabaseWorkerQuery({
    type: "preview",
    timeoutMs: 8000,
  })
    .then(() => {
      scheduleFullScoutingDatabaseWorkerPreload(scoutingDatabaseWorkerFullIdleDelayMs);
      return true;
    })
    .catch(() => false)
    .finally(() => {
      scoutingDatabaseWorkerPreloadPromise = null;
    });
  return scoutingDatabaseWorkerPreloadPromise;
}
function prewarmFullScoutingDatabaseWorker() {
  const filters = normalizeScoutingDatabaseFilters(ensureScoutingState().databaseFilters);
  if (ensureScoutingState().activeTab !== "database" || filters.source === "fsdb" || typeof Worker !== "function") {
    return Promise.resolve(false);
  }
  if (isScoutingApiDatabaseActive()) return Promise.resolve(false);
  if (scoutingDatabaseWorkerFullReady) {
    return Promise.resolve(true);
  }
  if (scoutingDatabaseWorkerFullPreloadPromise) {
    return scoutingDatabaseWorkerFullPreloadPromise;
  }
  scoutingDatabaseWorkerFullPreloadPromise = requestScoutingDatabaseWorkerQuery({
    type: "preload",
    timeoutMs: 45000,
  })
    .then(() => {
      scoutingDatabaseWorkerFullReady = true;
      if (isScoutingWorkerDatabaseActive()) {
        scheduleScoutingDatabaseWorkerFullRefresh(180);
      }
      return true;
    })
    .catch(() => false)
    .finally(() => {
      scoutingDatabaseWorkerFullPreloadPromise = null;
    });
  return scoutingDatabaseWorkerFullPreloadPromise;
}
function scheduleScoutingDatabaseWorkerPrewarm(delayMs = 180) {
  scoutingDatabaseBackgroundController.scheduleWorkerPrewarm(delayMs);
}
function scheduleFullScoutingDatabaseWorkerPreload(delayMs = 650) {
  scoutingDatabaseBackgroundController.scheduleFullWorkerPreload(delayMs);
}
function scheduleScoutingDatabaseWorkerFullRefresh(delayMs = 2500) {
  scoutingDatabaseBackgroundController.scheduleWorkerFullRefresh(delayMs);
}
function markScoutingWorkerPreviewDatabase(database = {}) {
  return {
    ...database,
    page:
      database.page && typeof database.page === "object" && !Array.isArray(database.page)
        ? { ...database.page, preview: true, pendingFull: true }
        : { preview: true, pendingFull: true },
  };
}
function loadFullScoutingDatabaseWithWorker(options = {}) {
  return requestScoutingDatabaseWorkerQuery({ signal: options.signal, timeoutMs: 45000 })
    .then((database) => {
      if (options.signal?.aborted) {
        throw new DOMException("Scouting database load was cancelled.", "AbortError");
      }
      const appliedDatabase = applyScoutingWorkerDatabase(database);
      if (!appliedDatabase) {
        throw new Error("Scouting player database worker returned no records.");
      }
      scoutingDatabaseWorkerFullReady = true;
      return appliedDatabase;
    })
    .catch((error) => {
      if (error?.name === "AbortError") throw error;
      return loadScoutingDatabaseWithScript(options);
    });
}
function loadScoutingDatabaseWithWorker(options = {}) {
  const filters = normalizeScoutingDatabaseFilters(ensureScoutingState().databaseFilters);
  if (options.previewFirst !== false && shouldUseScoutingWorkerPreviewFirst(filters) && !scoutingDatabaseWorkerFullReady) {
    return requestScoutingDatabaseWorkerQuery({
      signal: options.signal,
      type: "preview",
      timeoutMs: 8000,
    })
      .then((database) => {
        if (options.signal?.aborted) {
          throw new DOMException("Scouting database load was cancelled.", "AbortError");
        }
        const appliedDatabase = applyScoutingWorkerDatabase(markScoutingWorkerPreviewDatabase(database));
        if (!appliedDatabase) {
          throw new Error("Scouting player database preview returned no records.");
        }
        scheduleFullScoutingDatabaseWorkerPreload(scoutingDatabaseWorkerFullIdleDelayMs);
        return appliedDatabase;
      })
      .catch((error) => {
        if (error?.name === "AbortError") throw error;
        return loadFullScoutingDatabaseWithWorker(options);
      });
  }
  return loadFullScoutingDatabaseWithWorker(options);
}
function ensureScoutingDatabaseLoaded() {
  return getScoutingDatabaseLoader().ensureLoaded();
}
function queueScoutingDatabaseLoad(onReady = renderScoutingWorkspace) {
  return getScoutingDatabaseLoader().queueLoad(onReady);
}
function cancelScoutingDatabaseBackgroundTimers() {
  cancelScoutingDatabaseLiveSearch();
  scoutingDatabaseBackgroundController.cancel();
  scoutingDatabaseRefreshController.cancel();
}
function scheduleScoutingDatabaseAutoLoad(delayMs = 0) {
  scoutingDatabaseBackgroundController.scheduleAutoLoad(delayMs);
}
let scoutingServerSearchMetrics = [];
function getScoutingMetricOptions() {
  const database = getScoutingDatabase();
  const metrics = database?.metrics?.length ? database.metrics : scoutingServerSearchMetrics;
  return [...scoutingCoreMetricOptions, ...metrics];
}
function getScoutingStatusOptions() {
  const incoming = Array.isArray(scoutingStatusOptions) && scoutingStatusOptions.length ? scoutingStatusOptions : scoutingStatusFallbackOptions;
  return scoutingWorkflowStatusOptions.map((workflowOption) => {
    const customOption = incoming.find((option) => option.value === workflowOption.value);
    return {
      ...workflowOption,
      label: customOption?.label && customOption.label !== "New" ? customOption.label : workflowOption.label,
    };
  });
}
function getScoutingPriorityOptions() {
  return Array.isArray(scoutingPriorityOptions) && scoutingPriorityOptions.length
    ? scoutingPriorityOptions
    : scoutingPriorityFallbackOptions;
}
function getScoutingOptionMarkup(options, currentValue) {
  return options
    .map((option) => `<option value="${escapeHtml(option.value)}" ${option.value === currentValue ? "selected" : ""}>${escapeHtml(option.label)}</option>`)
    .join("");
}
function normalizeScoutingTargetStatus(value = "") {
  const normalized = normalizeScoutingText(value, 40);
  const options = getScoutingStatusOptions();
  return options.some((option) => option.value === normalized) ? normalized : options[0]?.value || "new";
}
function normalizeScoutingTargetPriority(value = "") {
  const normalized = normalizeScoutingText(value, 40);
  const options = getScoutingPriorityOptions();
  return options.some((option) => option.value === normalized) ? normalized : options[0]?.value || "normal";
}
function normalizeScoutingDateText(value = "") {
  const normalized = normalizeScoutingText(value, 20);
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized) ? normalized : "";
}
function getScoutingReportRecommendationOptions() {
  return [
    { value: "monitor", label: "Monitor" },
    { value: "sign", label: "Sign" },
    { value: "shortlist", label: "Shortlist" },
    { value: "reject", label: "Reject" },
    { value: "revisit", label: "Revisit" },
  ];
}
function getScoutingContactTypeOptions() {
  return [
    { value: "agent", label: "Agent" },
    { value: "club", label: "Club" },
    { value: "player", label: "Player" },
    { value: "internal", label: "Internal" },
    { value: "live-scout", label: "Live scout" },
    { value: "video-scout", label: "Video scout" },
  ];
}
function normalizeScoutingContactType(value = "") {
  const normalized = normalizeScoutingText(value, 40) || "internal";
  return getScoutingContactTypeOptions().some((option) => option.value === normalized) ? normalized : "internal";
}
function normalizeScoutingReportRecommendation(value = "") {
  const normalized = normalizeScoutingText(value, 40) || "monitor";
  return getScoutingReportRecommendationOptions().some((option) => option.value === normalized) ? normalized : "monitor";
}
function normalizeScoutingReportScore(value, fallback = 3) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(1, Math.min(5, Math.round(number))) : fallback;
}
function getScoutingShadowTagOptions() {
  return [
    { value: "first-choice", label: "1st choice" },
    { value: "backup", label: "Backup" },
    { value: "wildcard", label: "Wildcard" },
    { value: "u23", label: "U23" },
    { value: "value", label: "Value" },
    { value: "monitor", label: "Monitor" },
  ];
}
function normalizeScoutingShadowTag(value = "") {
  const normalized = normalizeScoutingText(value, 40) || "monitor";
  return getScoutingShadowTagOptions().some((option) => option.value === normalized) ? normalized : "monitor";
}
function getScoutingFormationOptions() {
  return ["4-3-3", "4-2-3-1", "3-4-3", "3-5-2", "4-4-2"];
}
function normalizeScoutingFormation(value = "") {
  const formation = normalizeScoutingText(value, 40);
  return getScoutingFormationOptions().includes(formation) ? formation : "4-3-3";
}
function getScoutingPitchFormationClass(formation = "") {
  return `scouting-formation-${normalizeScoutingFormation(formation).replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
}
function getScoutingShadowSlotPitchPosition(slot = {}, formation = "4-3-3") {
  const role = normalizeScoutingText(slot.label, 20).toUpperCase();
  const normalizedFormation = normalizeScoutingFormation(formation);
  const override = ensureScoutingState().shadowXi?.positions?.[normalizedFormation]?.[slot?.id];
  if (Number.isFinite(override?.x) && Number.isFinite(override?.y)) {
    return {
      x: Math.max(6, Math.min(94, Math.round(override.x * 10) / 10)),
      y: Math.max(6, Math.min(94, Math.round(override.y * 10) / 10)),
    };
  }
  const base = {
    GK: [50, 90],
    RB: [86, 70],
    RCB: [62, 74],
    LCB: [38, 74],
    LB: [14, 70],
    DMF: [50, 57],
    RCMF: [68, 44],
    LCMF: [32, 44],
    RW: [87, 23],
    CF: [50, 14],
    LW: [13, 23],
  };
  const formations = {
    "4-3-3": base,
    "4-2-3-1": {
      ...base,
      DMF: [42, 57],
      RCMF: [58, 57],
      LCMF: [50, 40],
      RW: [87, 29],
      LW: [13, 29],
      CF: [50, 14],
    },
    "3-4-3": {
      GK: [50, 91],
      RB: [88, 51],
      RCB: [68, 74],
      LCB: [32, 74],
      LB: [20, 51],
      DMF: [50, 76],
      RCMF: [63, 50],
      LCMF: [37, 50],
      RW: [86, 23],
      CF: [50, 14],
      LW: [14, 23],
    },
    "3-5-2": {
      GK: [50, 91],
      RB: [88, 51],
      RCB: [68, 74],
      LCB: [32, 74],
      LB: [12, 51],
      DMF: [50, 76],
      RCMF: [68, 51],
      LCMF: [32, 51],
      RW: [50, 37],
      CF: [63, 16],
      LW: [37, 16],
    },
    "4-4-2": {
      GK: [50, 90],
      RB: [86, 70],
      RCB: [62, 74],
      LCB: [38, 74],
      LB: [14, 70],
      DMF: [37, 16],
      RCMF: [60, 43],
      LCMF: [40, 43],
      RW: [87, 43],
      CF: [63, 16],
      LW: [13, 43],
    },
  };
  const coordinates = formations[normalizedFormation]?.[role] || base[role] || [Number(slot.x) || 50, Number(slot.y) || 50];
  return { x: coordinates[0], y: coordinates[1] };
}
const scoutingSquadBoardViews = new Map();
let scoutingMyTeamInspectedRole = "";
function setScoutingMyTeamInspectedRole(roleId) {
  if (ensureScoutingState().activeTab !== "my-team") return;
  const previousRole = scoutingMyTeamInspectedRole;
  scoutingMyTeamInspectedRole = roleId !== previousRole ? scoutingShadowSlots.find((slot) => slot.id === roleId)?.id || "" : "";
  renderScoutingActiveTabSurfaceOrWorkspace({ preserveFocus: false });
  const target = scoutingMyTeamInspectedRole
    ? ui.scoutingWorkspace?.querySelector("#scouting-position-heading")
    : ui.scoutingWorkspace?.querySelector(`[data-scouting-inspect-position="${escapeScoutingCssAttribute(previousRole)}"]`);
  target?.scrollIntoView({ block: scoutingMyTeamInspectedRole && window.matchMedia("(max-width: 980px)").matches ? "start" : "nearest", behavior: "instant" });
  target?.focus({ preventScroll: true });
}
function setScoutingSquadBoardView(view, roleId) {
  const { activeTab } = ensureScoutingState();
  if (!["my-team", "shadow-xi"].includes(activeTab) || !["pitch", "depth"].includes(view)) return;
  if (scoutingSquadBoardViews.get(activeTab) !== view) {
    scoutingSquadBoardViews.set(activeTab, view);
    renderScoutingActiveTabSurfaceOrWorkspace({ preserveFocus: false });
  }
  const role = scoutingShadowSlots.find((slot) => slot.id === roleId);
  const selector = role ? `[data-scouting-board-focus="${role.id}"]` : `.scouting-squad-board-switch [data-scouting-board-view="${view}"]`;
  const target = ui.scoutingWorkspace?.querySelector(selector);
  if (role) target?.scrollIntoView({ block: "nearest" });
  target?.focus({ preventScroll: true });
}
function renderScoutingPitchFormationToolbar(value, dataAttribute, canEdit) {
  return `
    <div class="scouting-pitch-toolbar">
      <label>
        <span>Formation</span>
        <select ${dataAttribute} ${canEdit ? "" : "disabled"}>
          ${getScoutingFormationOptions()
            .map((formation) => `<option value="${escapeHtml(formation)}" ${normalizeScoutingFormation(value) === formation ? "selected" : ""}>${escapeHtml(formation)}</option>`)
            .join("")}
        </select>
      </label>
    </div>
  `;
}
function getScoutingMyTeamState(state = ensureScoutingState()) {
  const source = state.myTeam && typeof state.myTeam === "object" ? state.myTeam : {};
  const slotIds = new Set(scoutingShadowSlots.map((slot) => slot.id));
  const formationIds = new Set(getScoutingFormationOptions());
  const normalizeSlotPlayerIds = (slotValue) => {
    const rawIds = Array.isArray(slotValue) ? slotValue : [slotValue];
    const seen = new Set();
    return rawIds
      .map((playerId) => normalizeScoutingText(playerId, 160))
      .filter((playerId) => {
        if (!playerId || seen.has(playerId)) {
          return false;
        }
        seen.add(playerId);
        return true;
      });
  };
  const normalizeSlotPositions = (positionsValue) => {
    if (!positionsValue || typeof positionsValue !== "object") {
      return {};
    }
    return Object.fromEntries(
      Object.entries(positionsValue)
        .map(([formationId, formationPositions]) => {
          const formation = normalizeScoutingFormation(formationId);
          if (!formationIds.has(formation) || !formationPositions || typeof formationPositions !== "object") {
            return null;
          }
          const normalizedPositions = Object.fromEntries(
            Object.entries(formationPositions)
              .map(([slotId, coordinates]) => {
                const normalizedSlotId = normalizeScoutingText(slotId, 40);
                const x = Number(coordinates?.x);
                const y = Number(coordinates?.y);
                if (!slotIds.has(normalizedSlotId) || !Number.isFinite(x) || !Number.isFinite(y)) {
                  return null;
                }
                return [
                  normalizedSlotId,
                  {
                    x: normalizeScoutingMyTeamPitchCoordinate(x),
                    y: normalizeScoutingMyTeamPitchCoordinate(y),
                  },
                ];
              })
              .filter(Boolean)
          );
          return Object.keys(normalizedPositions).length ? [formation, normalizedPositions] : null;
        })
        .filter(Boolean)
    );
  };
  state.myTeam = {
    formation: normalizeScoutingFormation(source.formation),
    slots: Object.fromEntries(
      Object.entries(source.slots && typeof source.slots === "object" ? source.slots : {})
        .map(([slotId, playerIds]) => [normalizeScoutingText(slotId, 40), normalizeSlotPlayerIds(playerIds)])
        .filter(([slotId, playerIds]) => slotIds.has(slotId) && playerIds.length)
    ),
    positions: normalizeSlotPositions(source.positions),
  };
  return state.myTeam;
}
function normalizeScoutingMyTeamSlotPlayerIds(slotValue) {
  const rawIds = Array.isArray(slotValue) ? slotValue : [slotValue];
  const seen = new Set();
  return rawIds
    .map((playerId) => normalizeScoutingText(playerId, 160))
    .filter((playerId) => {
      if (!playerId || seen.has(playerId)) {
        return false;
      }
      seen.add(playerId);
      return true;
    });
}
function getScoutingMyTeamPlayerId(player = {}) {
  return normalizeScoutingText(player.id || player.playerId || player.name, 160);
}
function getScoutingMyTeamPlayers() {
  return getScoutingInternalSquadPlayers().sort((a, b) => {
    const firstOrder = Number(a.rosterOrder ?? a.order ?? 999);
    const secondOrder = Number(b.rosterOrder ?? b.order ?? 999);
    return (Number.isFinite(firstOrder) ? firstOrder : 999) - (Number.isFinite(secondOrder) ? secondOrder : 999) || a.name.localeCompare(b.name);
  });
}
function getScoutingMyTeamPlayerById(playerId, players = getScoutingMyTeamPlayers()) {
  const id = normalizeScoutingText(playerId, 160);
  return players.find((player) => getScoutingMyTeamPlayerId(player) === id) || null;
}
function normalizeScoutingSquadRosterType(value = "") {
  return normalizeScoutingText(value, 80)
    .toLowerCase()
    .replace(/[_\s/]+/g, "-")
    .replace(/-+/g, "-");
}
function scoutingPlayerCountsInSquad(player = {}) {
  if (typeof player.countsInSquad === "boolean") {
    return player.countsInSquad;
  }
  if (typeof player.counts_in_squad === "boolean") {
    return player.counts_in_squad;
  }
  const rosterType = normalizeScoutingSquadRosterType(
    player.rosterType || player.roster_type || player.playerType || player.player_type || player.squadType || player.squad_type
  );
  if (["guest", "guest-player", "training-guest", "inactive-guest", "temporary", "temp", "trial", "trialist"].includes(rosterType)) {
    return false;
  }
  const rosterText = normalizeScoutingSquadRosterType(
    [player.status, player.availability, player.squadStatus, player.squad_status, player.temporaryGroup, player.trainingGroup]
      .filter(Boolean)
      .join(" ")
  );
  return !["guest", "training-guest", "inactive-guest", "temporary", "temp", "trial", "trialist"].some((token) => rosterText.includes(token));
}
function getScoutingRecordKnownFullNameAliases(record) {
  const recordName = getScoutingRecordName(record);
  return getScoutingMyTeamPlayers()
    .map((player) => normalizeScoutingText(player.name, 160))
    .filter((name) => name && areScoutingNamesInitialSurnameMatch(name, recordName));
}
function getScoutingMyTeamCandidateRecords() {
  return scoutingMyTeamRecordService.getCandidateRecords();
}
function hasScoutingMyTeamCandidateRecordSources(state = null) {
  return scoutingMyTeamRecordService.hasCandidateRecordSources(state);
}
function scoreScoutingMyTeamRecordMatch(player = {}, record = null) {
  return scoutingMyTeamRecordService.scoreRecordMatch(player, record);
}
function findScoutingRecordForMyTeamPlayer(player = {}) {
  return scoutingMyTeamRecordService.findRecordForPlayer(player);
}
function getScoutingMyTeamSlotPitchPosition(slot, formation = "4-3-3") {
  return scoutingMyTeamPitchService.getSlotPitchPosition(slot, formation);
}
function normalizeScoutingMyTeamPitchCoordinate(value) {
  return scoutingMyTeamPitchService.normalizePitchCoordinate(value);
}
function getScoutingMyTeamPointerPitchPosition(event, pitchElement) {
  return scoutingMyTeamPitchService.getPointerPitchPosition(event, pitchElement);
}
function previewScoutingMyTeamSlotPitchPosition(slotElement, coordinates) {
  scoutingMyTeamPitchService.previewSlotPitchPosition(slotElement, coordinates);
}
function getScoutingMyTeamAssignedIds(state = ensureScoutingState()) {
  return scoutingMyTeamPitchService.getAssignedIds(state);
}
function getScoutingMyTeamBestRoleLine(player = {}) {
  return normalizeScoutingText(
    player.bestRole || player.best_role || player.roleModel || player.tacticalRole || player.scoutingRole || player.primaryRole || player.position,
    120
  ) || "Best role pending";
}
function formatScoutingMyTeamAge(value) {
  const raw = normalizeScoutingText(value, 20);
  const number = Number(raw);
  return raw && Number.isFinite(number) && number > 0 ? `${Math.round(number)} yrs` : "";
}
function renderScoutingMyTeamInfoPanel(player = {}, slot = null) {
  const age = formatScoutingMyTeamAge(player.age) || "Age unknown";
  const status = normalizeScoutingText(player.status, 80) || "Current squad";
  const role = slot?.position || player.position || "Role";
  return `
    <aside class="scouting-my-team-info-panel" role="tooltip">
      <div>
        <strong>${escapeHtml(player.name || "Unnamed player")}</strong>
        <span>${escapeHtml(role)} baseline</span>
      </div>
      <div class="scouting-my-team-mini-spider" aria-hidden="true">
        <svg class="player-profile-scouting-spider" viewBox="0 0 220 220" role="img" aria-label="Player profile spider">
          <circle class="player-profile-scouting-ring" cx="110" cy="110" r="74" />
          <circle class="player-profile-scouting-ring" cx="110" cy="110" r="49" />
          <circle class="player-profile-scouting-ring" cx="110" cy="110" r="25" />
          <text class="player-profile-scouting-empty-text" x="110" y="108">No data</text>
          <text class="player-profile-scouting-empty-subtext" x="110" y="126">Profile spider</text>
        </svg>
      </div>
      <dl>
        <div><dt>Club</dt><dd>${escapeHtml(player.team || "Current squad")}</dd></div>
        <div><dt>Age</dt><dd>${escapeHtml(age)}</dd></div>
        <div><dt>Status</dt><dd>${escapeHtml(status)}</dd></div>
      </dl>
    </aside>
  `;
}
function renderScoutingMyTeamSpiderButton(player = {}, slot = null, options = {}) {
  const renderPanel = options.renderPanel !== false;
  const isOpen = Boolean(options.open);
  const age = formatScoutingMyTeamAge(player.age) || "Age unknown";
  const canMatchScoutingRecord = renderPanel && hasScoutingMyTeamCandidateRecordSources();
  const linkedRecord = canMatchScoutingRecord ? findScoutingRecordForMyTeamPlayer(player) : null;
  const role = linkedRecord ? getScoutingRecordBestRoleLabel(linkedRecord) : getScoutingMyTeamBestRoleLine(player);
  const status = normalizeScoutingText(player.status, 80) || "Current squad";
  const playerId = getScoutingMyTeamPlayerId(player);
  const dataStatus = linkedRecord
    ? `Linked to ${getScoutingRecordName(linkedRecord)}`
    : canMatchScoutingRecord
      ? "No scouting match yet"
      : "Open Database to match";
  return `
    <details class="scouting-my-team-spider-menu" data-scouting-my-team-spider-shell="${escapeHtml(playerId)}" data-scouting-my-team-spider-linked="${escapeHtml(linkedRecord ? getScoutingRecordId(linkedRecord) : "")}"${isOpen ? " open" : ""}>
      <summary aria-label="Open spider for ${escapeHtml(player.name || "player")}">◎</summary>
      ${
        renderPanel
          ? `<div class="scouting-my-team-spider-panel">
        <div>
          <span>Best profile fit</span>
          <strong>${escapeHtml(role || slot?.label || "No profile fit")}</strong>
          <small>${escapeHtml([linkedRecord ? getScoutingRecordName(linkedRecord) : player.team || "Current squad", age, status].filter(Boolean).join(" · "))}</small>
        </div>
        <div class="scouting-my-team-spider-visual">
          ${
            linkedRecord
              ? getScoutingRecordMiniRadarMarkup(linkedRecord)
              : `
                <svg class="player-profile-scouting-spider" viewBox="0 0 220 220" role="img" aria-label="Player spider">
                  <circle class="player-profile-scouting-ring" cx="110" cy="110" r="78" />
                  <circle class="player-profile-scouting-ring" cx="110" cy="110" r="52" />
                  <circle class="player-profile-scouting-ring" cx="110" cy="110" r="26" />
                  <text class="player-profile-scouting-empty-text" x="110" y="106">${canMatchScoutingRecord ? "No match" : "Database idle"}</text>
                  <text class="player-profile-scouting-empty-subtext" x="110" y="126">${canMatchScoutingRecord ? "Initial + surname" : "Open Database"}</text>
                </svg>
              `
          }
        </div>
        <dl>
          <div><dt>Position</dt><dd>${escapeHtml(slot?.label || player.position || "Unknown")}</dd></div>
          <div><dt>Fit</dt><dd>${escapeHtml(role || "No role model")}</dd></div>
          <div><dt>Data</dt><dd>${escapeHtml(dataStatus)}</dd></div>
        </dl>
      </div>`
          : ""
      }
    </details>
  `;
}
function renderScoutingMyTeamPlayerMenu(player = {}, slot = null) {
  if (!slot || !canEditScoutingWorkspace()) {
    return "";
  }
  const playerId = getScoutingMyTeamPlayerId(player);
  return `
    <details class="scouting-my-team-menu">
      <summary aria-label="Open actions for ${escapeHtml(player.name || "player")}">...</summary>
      <div>
        <button type="button" data-open-scouting-role-models>Role baseline</button>
        <button type="button" data-remove-scouting-my-team-slot="${escapeHtml(slot.id)}" data-remove-scouting-my-team-player="${escapeHtml(playerId)}">Remove player</button>
      </div>
    </details>
  `;
}
function renderScoutingPitchRecordMenu(record, slot, recordId) {
  if (!canEditScoutingWorkspace()) {
    return "";
  }
  return `
    <details class="scouting-my-team-menu scouting-shadow-player-menu">
      <summary aria-label="More actions for ${escapeHtml(getScoutingRecordName(record))}">...</summary>
      <div>
        <button type="button" data-open-scouting-record="${escapeHtml(recordId)}">Open profile</button>
        <button type="button" class="is-danger" data-remove-scouting-shadow-slot="${escapeHtml(slot.id)}" data-remove-scouting-shadow-record="${escapeHtml(recordId)}">
          <span aria-hidden="true">🗑</span>
          Remove player
        </button>
      </div>
    </details>
  `;
}
function renderScoutingPitchRecordProfileButton(record, recordId) {
  return `
    <button type="button" class="scouting-my-team-spider-menu scouting-shadow-profile-trigger" data-open-scouting-record="${escapeHtml(recordId)}" aria-label="Open profile for ${escapeHtml(getScoutingRecordName(record))}">
      ◎
    </button>
  `;
}
function renderScoutingPitchRecordCard(record, options = {}) {
  const recordId = getScoutingRecordId(record);
  const slot = options.slot || null;
  const draggable = canEditScoutingWorkspace() && slot;
  const dragAttributes = slot
    ? `draggable="${draggable ? "true" : "false"}" data-scouting-drag-shadow-record="${escapeHtml(recordId)}" data-scouting-shadow-slot="${escapeHtml(slot.id)}" data-scouting-shadow-drop-slot="${escapeHtml(slot.id)}"`
    : "";
  return `
    <article class="scouting-my-team-player scouting-shadow-player is-compact" ${dragAttributes}>
      ${renderScoutingRecordAvatar(record)}
      <div class="scouting-my-team-player-copy scouting-shadow-player-copy">
        <button type="button" class="scouting-shadow-player-name" data-open-scouting-record="${escapeHtml(recordId)}" title="${escapeHtml(getScoutingRecordName(record))}">
          ${escapeHtml(getScoutingRecordName(record))}
        </button>
        <em>${escapeHtml(getScoutingRecordBestRoleLabel(record) || getScoutingRecordPosition(record) || "Best role pending")}</em>
      </div>
      ${renderScoutingPitchRecordProfileButton(record, recordId)}
      ${slot ? renderScoutingPitchRecordMenu(record, slot, recordId) : ""}
    </article>
  `;
}
function renderScoutingMyTeamPlayerCard(player, options = {}) {
  const id = getScoutingMyTeamPlayerId(player);
  const compact = Boolean(options.compact);
  const slot = options.slot || null;
  const status = normalizeScoutingText(player.status, 80);
  const age = formatScoutingMyTeamAge(player.age);
  const metaLine = compact ? getScoutingMyTeamBestRoleLine(player) : [player.position, age].filter(Boolean).join(" / ");
  const alternatives = options.alternatives || [];
  const selected = !compact && scoutingMyTeamSelectedPlayerId === id;
  const showPlayerTools = compact && !options.inspectPosition;
  const menuMarkup = showPlayerTools ? renderScoutingMyTeamPlayerMenu(player, slot) : "";
  const spiderMarkup = showPlayerTools ? renderScoutingMyTeamSpiderButton(player, slot, { renderPanel: false }) : "";
  return `
    <article class="scouting-my-team-player${compact ? " is-compact" : ""}${selected ? " is-selected" : ""}" draggable="${canEditScoutingWorkspace() ? "true" : "false"}" data-scouting-drag-my-team-player="${escapeHtml(id)}" data-select-scouting-my-team-player="${escapeHtml(id)}">
      ${squadPortrait(player, escapeHtml)}
      <div class="scouting-my-team-player-copy">
        ${options.inspectPosition
          ? `<button type="button" class="scouting-position-player" data-scouting-inspect-position="${escapeHtml(slot.id)}" aria-expanded="${options.isInspected ? "true" : "false"}" ${options.isInspected ? 'aria-controls="scouting-position-inspector"' : ""} title="${escapeHtml([player, ...alternatives].map((p) => p.name).join(", "))}" aria-label="${escapeHtml(slot.label + ": " + player.name + ", position depth")}">
              <strong>${escapeHtml(player.name || "Unnamed player")}</strong>
              ${alternatives.length ? `<span class="scouting-lineup-next">${escapeHtml(squadName(alternatives[0].name))}${alternatives.length > 1 ? " +" + (alternatives.length - 1) : ""}</span>` : ""}
            </button>`
          : compact || !canEditScoutingWorkspace()
          ? `<strong title="${escapeHtml(player.name || "Unnamed player")}">${escapeHtml(player.name || "Unnamed player")}</strong>`
          : `<button type="button" class="scouting-unassigned-player-select" data-scouting-select-unassigned aria-pressed="${selected}"><strong>${escapeHtml(player.name || "Unnamed player")}</strong></button>`}
        ${options.inspectPosition ? "" : `<em>${escapeHtml(metaLine)}</em>`}
        ${!compact && status ? `<span class="scouting-bench-status">${escapeHtml(status)}</span>` : ""}
      </div>
      ${spiderMarkup}
      ${menuMarkup}
    </article>
  `;
}
function getScoutingMyTeamActions() {
  if (scoutingMyTeamActions) {
    return scoutingMyTeamActions;
  }
  scoutingMyTeamActions = createScoutingMyTeamActions({
    canEdit: canEditScoutingWorkspace,
    ensureState: ensureScoutingState,
    getMyTeamPlayerById: getScoutingMyTeamPlayerById,
    getMyTeamPlayerId: getScoutingMyTeamPlayerId,
    getMyTeamState: getScoutingMyTeamState,
    getSelectedPlayerId: () => scoutingMyTeamSelectedPlayerId,
    getShadowSlot: getScoutingShadowSlot,
    normalizeFormation: normalizeScoutingFormation,
    normalizePitchCoordinate: normalizeScoutingMyTeamPitchCoordinate,
    normalizeText: normalizeScoutingText,
    refreshWorkspaceAfterLocalMutation: refreshScoutingWorkspaceAfterLocalMutation,
    renderActiveTabSurfaceOrWorkspace: renderScoutingActiveTabSurfaceOrWorkspace,
    setSelectedPlayerId: (playerId) => {
      scoutingMyTeamSelectedPlayerId = playerId || "";
    },
    startPerformance: startScoutingPerformance,
    writeState: writeScoutingState,
  });
  return scoutingMyTeamActions;
}
function getScoutingTargetRecord(target) {
  return getScoutingRecordById(getScoutingTargetRecordId(target));
}
function getScoutingTargetRecordId(target) {
  return normalizeScoutingText(target?.recordId, 160);
}
function findScoutingTargetByRecordId(recordId, state = ensureScoutingState()) {
  const targetRecordId = getScoutingTargetRecordId({ recordId });
  return state.targets.find((target) => getScoutingTargetRecordId(target) === targetRecordId) || null;
}
function findScoutingTargetById(targetId, state = ensureScoutingState()) {
  const target = normalizeScoutingText(targetId, 120);
  return state.targets.find((entry) => normalizeScoutingText(entry.id, 120) === target) || null;
}
function getScoutingComparisonLab(state = ensureScoutingState()) {
  return normalizeScoutingComparisonLab(state.comparisonLab);
}
function renderScoutingComparePick(recordId, name, compact = false, state = ensureScoutingState(), menu = false) {
  return renderScoutingComparisonSelection(recordId, name, {
    canEdit: canEditScoutingWorkspace(), selectedIds: getScoutingComparisonLab(state).playerIds, compact, menu, escapeHtml,
  });
}
function toggleScoutingComparisonPlayer(recordId, name) {
  const selected = getScoutingComparisonLab().playerIds.includes(recordId);
  const actions = getScoutingComparisonActions();
  const result = selected ? actions.removePlayer(recordId, { quiet: true }) : actions.addPlayer(recordId, { quiet: true });
  if (result.changed && ensureScoutingState().activeTab === "comparison" && !ensureScoutingState().selectedRecordId) {
    renderScoutingActiveTabSurfaceOrWorkspace({ preserveFocus: true });
  }
  const status = ui.scoutingWorkspace?.querySelector("[data-scouting-compare-status]");
  if (status && (result.changed || result.status === "full")) {
    status.textContent = result.status === "full" ? "Compare is full. Remove a player before adding another." :
      `${name} ${selected ? "removed from" : "added to"} Compare`;
  }
  const visibleStatus = ui.scoutingWorkspace?.querySelector("[data-scouting-compare-limit]");
  if (visibleStatus) visibleStatus.hidden = result.status !== "full";
}
function setScoutingComparisonLab(patch = {}) {
  const state = ensureScoutingState();
  const currentLab = normalizeScoutingComparisonLab(state.comparisonLab);
  const hasPlayerIds = Object.prototype.hasOwnProperty.call(patch, "playerIds");
  const hasMetricIds = Object.prototype.hasOwnProperty.call(patch, "metricIds");
  const hasMetricId = Object.prototype.hasOwnProperty.call(patch, "metricId");
  const hasSlotId = Object.prototype.hasOwnProperty.call(patch, "slotId");
  state.comparisonLab = normalizeScoutingComparisonLab({
    slotId: hasSlotId ? patch.slotId : currentLab.slotId,
    playerIds: hasPlayerIds ? patch.playerIds : currentLab.playerIds,
    metricId: hasMetricId ? patch.metricId : currentLab.metricId,
    metricIds: hasMetricIds ? patch.metricIds : hasMetricId ? [patch.metricId] : currentLab.metricIds,
  });
  writeScoutingState();
  syncScoutingComparisonSelection(ui.scoutingWorkspace, state.comparisonLab.playerIds.filter(Boolean));
}
function syncScoutingComparisonLabFromDom() {
  const form = ui.scoutingWorkspace?.querySelector("[data-scouting-comparison-form]");
  if (!form || !canEditScoutingWorkspace()) {
    return;
  }
  const formData = new FormData(form);
  const metricIds = formData.getAll("metricIds").map((metricId) => normalizeScoutingText(metricId, 120)).filter(Boolean);
  if (!metricIds.length) {
    return;
  }
  const lab = getScoutingComparisonLab();
  if (metricIds.join("|") === (lab.metricIds || []).join("|")) {
    return;
  }
  setScoutingComparisonLab({
    metricId: metricIds[0],
    metricIds,
    playerIds: lab.playerIds,
  });
}
function renderScoutingComparisonWorkspace(options = { preserveFocus: true }) {
  if (ensureScoutingState().activeTab !== "comparison") return;
  syncScoutingComparisonLabFromDom();
  renderScoutingActiveTabSurfaceOrWorkspace(options);
}
async function hydrateScoutingComparisonPlayers(ids) {
  if (!ids.length || !(await scoutingDatabaseCapabilityService.shouldUseServer())) return;
  if (ensureScoutingState().activeTab !== "comparison") return;
  const selected = getScoutingComparisonLab().playerIds;
  const requests = ids.filter((id) => selected.includes(id) && !scoutingApiProfileService.getCacheEntry(id) &&
    !getScoutingRecordSourceTrace(getScoutingRecordById(id)).versionedBenchmarks);
  if (!requests.length) return;
  const profiles = await Promise.all(requests.map((id) => scoutingApiProfileService.hydrateDetails(id, { verifiedServer: true })));
  if (profiles.some((profile) => profile?.record) && !ensureScoutingState().selectedRecordId) {
    renderScoutingComparisonWorkspace({ preserveFocus: true });
  }
}
async function searchScoutingComparisonDatabase(options) {
  if (!(await scoutingDatabaseCapabilityService.shouldUseServer())) {
    return requestScoutingDatabaseWorkerQuery(options);
  }
  const response = await fetchScoutingApi({
    action: "search",
    query: options.query.query,
    limit: options.query.limit,
    includeTotal: "0",
    includeMetrics: getScoutingDatabase()?.metrics?.length || scoutingServerSearchMetrics.length ? "0" : "1",
  });
  if (!response.ok || response.result?.enabled !== true || !Array.isArray(response.result.records)) {
    throw new Error(response.reason || "Could not search the scouting database.");
  }
  if (Array.isArray(response.result.metrics)) scoutingServerSearchMetrics = response.result.metrics;
  return response.result;
}
function getScoutingComparisonActions() {
  if (scoutingComparisonActions) {
    return scoutingComparisonActions;
  }
  scoutingComparisonActions = createScoutingComparisonActions({
    canEdit: canEditScoutingWorkspace,
    clearTimeout: (timerId) => window.clearTimeout(timerId),
    focusPlayerSearch: () => ui.scoutingWorkspace?.querySelector("[data-scouting-comparison-player-search]")?.focus(),
    getAssetVersion: getScoutingAssetVersion,
    getComparisonLab: getScoutingComparisonLab,
    getDatabase: getScoutingDatabase,
    getPlayerSearchQuery: () => scoutingComparisonPlayerSearchQuery,
    getRecordById: getScoutingRecordById,
    getRecordId: getScoutingRecordId,
    getRecordLeague: getScoutingRecordLeague,
    getRecordName: getScoutingRecordName,
    getRecordNationality: getScoutingRecordNationality,
    getRecordPosition: getScoutingRecordPosition,
    getRecordTeam: getScoutingRecordTeam,
    getWorkerQueryFromState: () => ({ ...getScoutingWorkerQueryFromState(), countries: "" }),
    normalizeText: normalizeScoutingText,
    rememberRecordSnapshot: rememberScoutingRecordSnapshot,
    renderComparisonWorkspace: renderScoutingComparisonWorkspace,
    renderWorkspace: renderScoutingWorkspace,
    requestAnimationFrame: (callback) => window.requestAnimationFrame(callback),
    searchDatabase: searchScoutingComparisonDatabase,
    setCandidatesOpen: (open) => {
      scoutingComparisonCandidatesOpen = Boolean(open);
    },
    setComparisonLab: setScoutingComparisonLab,
    setPlayerSearchQuery: (query) => {
      scoutingComparisonPlayerSearchQuery = normalizeScoutingText(query, 120);
    },
    setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  });
  return scoutingComparisonActions;
}
function getScoutingComparisonCachedRecordById(recordId) {
  return getScoutingComparisonActions().getCachedRecordById(recordId);
}
function getScoutingComparisonSearchCache() {
  return getScoutingComparisonActions().getSearchCache();
}
function queueScoutingComparisonPlayerSearch(query = scoutingComparisonPlayerSearchQuery) {
  return getScoutingComparisonActions().queuePlayerSearch(query);
}
function addScoutingComparisonPlayer(recordId) {
  return getScoutingComparisonActions().addPlayer(recordId);
}
function removeScoutingComparisonPlayer(recordId) {
  return getScoutingComparisonActions().removePlayer(recordId);
}
function getScoutingRoleModels(state = ensureScoutingState()) {
  return Array.isArray(state.roleModels)
    ? state.roleModels.map((model) => ({
        ...model,
        id: normalizeScoutingText(model?.id, 120),
      }))
    : [];
}
function getScoutingReports(state = ensureScoutingState()) {
  return Array.isArray(state.reports)
    ? [...state.reports].sort((a, b) => (new Date(b.createdAt).getTime() || 0) - (new Date(a.createdAt).getTime() || 0))
    : [];
}
function getScoutingSavedViews(state = ensureScoutingState()) {
  return Array.isArray(state.savedViews) ? state.savedViews.map(cloneScoutingSavedView) : [];
}
function normalizeScoutingContactLogEntry(entry = {}) {
  const now = new Date().toISOString();
  return {
    id: normalizeScoutingText(entry.id, 120) || `scouting-contact-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    recordId: normalizeScoutingText(entry.recordId, 160),
    date: normalizeScoutingDateText(entry.date) || now.slice(0, 10),
    type: normalizeScoutingContactType(entry.type),
    contact: normalizeScoutingText(entry.contact, 120),
    outcome: normalizeScoutingText(entry.outcome, 160),
    nextStep: normalizeScoutingText(entry.nextStep, 180),
    notes: normalizeScoutingText(entry.notes, 700),
    createdAt: normalizeScoutingText(entry.createdAt, 40) || now,
  };
}
function getScoutingContactLog(state = ensureScoutingState()) {
  return Array.isArray(state.contactLog)
    ? state.contactLog.map(normalizeScoutingContactLogEntry).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)))
    : [];
}
function getScoutingContactLogForRecord(recordId, state = ensureScoutingState()) {
  const id = normalizeScoutingText(recordId, 160);
  return getScoutingContactLog(state).filter((entry) => entry.recordId === id);
}
function getScoutingProfileActions() {
  if (scoutingProfileActions) {
    return scoutingProfileActions;
  }
  scoutingProfileActions = createScoutingProfileActions({
    bumpMarketIntelVersion: () => {
      scoutingMarketIntelVersion += 1;
    },
    canEdit: canEditScoutingWorkspace,
    createTarget: createScoutingTarget,
    ensureState: ensureScoutingState,
    getContactLog: getScoutingContactLog,
    getMarketInfo: getScoutingMarketInfo,
    getRecordById: getScoutingRecordById,
    getTargets: getScoutingTargets,
    hasProfileModal: () => Boolean(ui.scoutingWorkspace?.querySelector(".scouting-profile-modal")),
    hydrateProfileApiDetails: hydrateScoutingProfileApiDetails,
    normalizeContactLogEntry: normalizeScoutingContactLogEntry,
    normalizeDateText: normalizeScoutingDateText,
    normalizeMarketInfo: normalizeScoutingMarketInfo,
    normalizeProfileTab: normalizeScoutingProfileTab,
    normalizeRoleProfileId: normalizeScoutingRoleProfileId,
    normalizeText: normalizeScoutingText,
    queueFootballScienceDbProfileHydration,
    requestAnimationFrame: (callback) => window.requestAnimationFrame(callback),
    renderProfileModal: renderScoutingProfileModalIntoDom,
    renderWorkspace: renderScoutingWorkspace,
    touchIntelligenceCache: touchScoutingIntelligenceCache,
    writeState: writeScoutingState,
  });
  return scoutingProfileActions;
}
function createScoutingContactLogEntry(recordId, entry = {}) {
  return getScoutingProfileActions().createContactLogEntry(recordId, entry);
}
function deleteScoutingContactLogEntry(contactId) {
  return getScoutingProfileActions().deleteContactLogEntry(contactId);
}
function normalizeScoutingReport(report = {}) {
  const now = new Date().toISOString();
  return {
    id: normalizeScoutingText(report.id, 120) || `scouting-report-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: normalizeScoutingText(report.title, 160) || "Scouting report",
    type: report.type === "opposition" ? "opposition" : "player",
    targetId: normalizeScoutingText(report.targetId, 120),
    summary: normalizeScoutingText(report.summary, 1200),
    recommendation: normalizeScoutingReportRecommendation(report.recommendation),
    confidence: normalizeScoutingReportScore(report.confidence, 3),
    technical: normalizeScoutingReportScore(report.technical, 3),
    tactical: normalizeScoutingReportScore(report.tactical, 3),
    physical: normalizeScoutingReportScore(report.physical, 3),
    psychological: normalizeScoutingReportScore(report.psychological, 3),
    scoutType: normalizeScoutingText(report.scoutType, 80) || "Video/live",
    createdAt: normalizeScoutingText(report.createdAt, 40) || now,
  };
}
function getScoutingReportsActions() {
  if (scoutingReportsActions) {
    return scoutingReportsActions;
  }
  scoutingReportsActions = createScoutingReportsActions({
    canEdit: canEditScoutingWorkspace,
    ensureState: ensureScoutingState,
    getExpandedPanels: () => scoutingReportsExpandedPanels,
    getRecordAge: getScoutingRecordAge,
    getRecordById: getScoutingRecordById,
    getRecordId: getScoutingRecordId,
    getRecordName: getScoutingRecordName,
    getRecordPosition: getScoutingRecordPosition,
    getRecordTeam: getScoutingRecordTeam,
    getReports: getScoutingReports,
    getRoleFitScore: getScoutingRoleFitScore,
    getTargets: getScoutingTargets,
    normalizeDateText: normalizeScoutingDateText,
    normalizeReportRecommendation: normalizeScoutingReportRecommendation,
    normalizeReportScore: normalizeScoutingReportScore,
    normalizeTargetPriority: normalizeScoutingTargetPriority,
    normalizeTargetStatus: normalizeScoutingTargetStatus,
    normalizeText: normalizeScoutingText,
    rememberRecordSnapshot: rememberScoutingRecordSnapshot,
    renderWorkspace: renderScoutingWorkspace,
    rerenderActiveContent: rerenderScoutingActiveContent,
    setExpandedPanels: (panels) => {
      scoutingReportsExpandedPanels = panels instanceof Set ? panels : new Set();
    },
    setReportBuilderOpen: (open) => {
      scoutingReportBuilderOpen = Boolean(open);
    },
    touchIntelligenceCache: touchScoutingIntelligenceCache,
    writeState: writeScoutingState,
  });
  return scoutingReportsActions;
}
function createScoutingReport(report = {}) {
  return getScoutingReportsActions().createReport(report);
}
function getScoutingMetric(metricId) {
  const id = normalizeScoutingText(metricId, 120);
  return getScoutingMetricOptions().find((metric) => metric.id === id) || null;
}
function getScoutingMetricIndex(metricId) {
  const database = getScoutingDatabase();
  if (!database) {
    return -1;
  }
  if (scoutingMetricIndexCache.database !== database) {
    scoutingMetricIndexCache = {
      database,
      byId: new Map((database.metrics || []).map((metric, index) => [metric.id, index])),
    };
  }
  const index = scoutingMetricIndexCache.byId.get(metricId);
  return Number.isInteger(index) ? index : -1;
}
function normalizeScoutingMetricAlias(value) {
  return normalizeScoutingText(value, 180)
    .toLowerCase()
    .replace(/%/g, " percent ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\bmins?\b/g, "minutes")
    .replace(/\s+/g, " ")
    .trim();
}
function getScoutingMetricIdByLabels(labels = []) {
  const cacheKey = labels.map((label) => normalizeScoutingMetricAlias(label)).filter(Boolean).join("|");
  if (cacheKey && scoutingMetricAliasCache.has(cacheKey)) {
    return scoutingMetricAliasCache.get(cacheKey);
  }
  const indexedMetrics = getScoutingMetricOptions().map((metric) => ({
    metric,
    corpus: [metric.id, metric.key, metric.label].map(normalizeScoutingMetricAlias).filter(Boolean),
  }));
  let resolvedMetricId = "";
  for (const label of labels) {
    const needle = normalizeScoutingMetricAlias(label);
    if (!needle) {
      continue;
    }
    const exactMatch = indexedMetrics.find((entry) => entry.corpus.some((value) => value === needle));
    if (exactMatch) {
      resolvedMetricId = exactMatch.metric.id;
      break;
    }
    const containsMatch = indexedMetrics.find((entry) =>
      entry.corpus.some((value) => value.includes(needle) || needle.includes(value))
    );
    if (containsMatch) {
      resolvedMetricId = containsMatch.metric.id;
      break;
    }
    const words = needle
      .split(" ")
      .filter((word) => word && !["per", "min", "mins", "minutes", "percent", "m"].includes(word));
    const wordMatch = words.length
      ? indexedMetrics.find((entry) => entry.corpus.some((value) => words.every((word) => value.includes(word))))
      : null;
    const match = wordMatch;
    if (match) {
      resolvedMetricId = match.metric.id;
      break;
    }
  }
  if (cacheKey) {
    scoutingMetricAliasCache.set(cacheKey, resolvedMetricId);
  }
  return resolvedMetricId;
}
function getScoutingRecordId(record) {
  return normalizeScoutingText(record?.[scoutingRecordIndex.id], 160);
}
function getScoutingRecordName(record) {
  return normalizeScoutingText(record?.[scoutingRecordIndex.player], 160) || "Unknown player";
}
function normalizeScoutingPersonNameForMatch(value = "", limit = 180) {
  return normalizeScoutingText(value, limit)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[.'’`´-]/g, " ")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}
function getScoutingPersonNameSignature(value = "") {
  const normalized = normalizeScoutingPersonNameForMatch(value);
  const tokens = normalized.split(" ").filter(Boolean);
  if (!tokens.length) {
    return { normalized: "", firstInitial: "", surname: "" };
  }
  const firstToken = tokens[0] || "";
  const surname = tokens[tokens.length - 1] || "";
  return {
    normalized,
    firstInitial: firstToken.slice(0, 1),
    surname,
  };
}
function getScoutingInitialSurnameAlias(value = "") {
  const signature = getScoutingPersonNameSignature(value);
  return signature.firstInitial && signature.surname ? `${signature.firstInitial} ${signature.surname}` : "";
}
function areScoutingNamesInitialSurnameMatch(firstName = "", secondName = "") {
  const first = getScoutingPersonNameSignature(firstName);
  const second = getScoutingPersonNameSignature(secondName);
  return Boolean(first.firstInitial && first.surname && first.firstInitial === second.firstInitial && first.surname === second.surname);
}
function getScoutingRecordNameAliasTerms(record) {
  const recordName = getScoutingRecordName(record);
  const normalizedName = normalizeScoutingPersonNameForMatch(recordName);
  const initialSurname = getScoutingInitialSurnameAlias(recordName);
  const terms = new Set([normalizedName, initialSurname, initialSurname ? initialSurname.replace(/\s+/g, ". ") : ""]);
  return [...terms].filter(Boolean);
}
function doesScoutingRecordMatchSearchQuery(record, query = "") {
  const normalizedQuery = normalizeScoutingPersonNameForMatch(query, 140);
  if (!normalizedQuery) {
    return true;
  }
  const corpus = normalizeScoutingPersonNameForMatch(getScoutingRecordSearchCorpus(record), 260);
  return corpus.includes(normalizedQuery) || areScoutingNamesInitialSurnameMatch(query, getScoutingRecordName(record));
}
function getScoutingRecordTeam(record) {
  return normalizeScoutingText(record?.[scoutingRecordIndex.team], 160);
}
function getScoutingRecordLeague(record) {
  return normalizeScoutingLeague(record?.[scoutingRecordIndex.league]);
}
function getScoutingRecordImageUrl(record) {
  return normalizeScoutingText(record?.[scoutingRecordIndex.imageUrl], 220);
}
function getScoutingRecordPlayerSourceId(record) {
  return normalizeScoutingText(record?.[scoutingRecordIndex.playerSourceId], 160);
}
function getScoutingRecordSourceSystem(record) {
  return normalizeScoutingText(record?.[scoutingRecordIndex.sourceSystem], 40) || "file-import";
}
function getScoutingRecordSourceId(record) {
  const trace = getScoutingRecordSourceTrace(record);
  const direct =
    normalizeScoutingText(record?.[scoutingRecordIndex.sourceRecordId], 160) ||
    normalizeScoutingText(trace.sourceRecordId || trace.source_record_id || trace.recordSourceId, 160);
  const sourceSystem = getScoutingRecordSourceSystem(record);
  if (direct) {
    return buildScoutingScopedId(direct, sourceSystem);
  }
  return buildScoutingScopedId(getScoutingRecordId(record) || getScoutingRecordMergeKey(record), sourceSystem);
}
function getScoutingRecordDateOfBirth(record) {
  return normalizeScoutingDateValue(record?.[scoutingRecordIndex.dateOfBirth]);
}
function getScoutingRecordPlayerIdentityId(record) {
  const stored =
    normalizeScoutingText(record?.[scoutingRecordIndex.playerIdentityId], 160) ||
    getScoutingRecordPlayerSourceId(record);
  if (stored) {
    return stored;
  }
  return buildScoutingImportRecordId(
    [
      normalizeScoutingIdentityPart(getScoutingRecordName(record)),
      normalizeScoutingIdentityPart(getScoutingRecordDateOfBirth(record)),
      normalizeScoutingIdentityPart(getScoutingRecordPassportCountry(record) || getScoutingRecordBirthCountry(record)),
    ].filter(Boolean).join("::"),
    "player",
    140
  );
}
function getScoutingRecordSourceTrace(record) {
  const trace = record?.[scoutingRecordIndex.sourceTrace];
  return trace && typeof trace === "object" && !Array.isArray(trace) ? trace : {};
}
function getScoutingRecordMergedSeasonRecords(record) {
  const trace = getScoutingRecordSourceTrace(record);
  return Array.isArray(trace.mergedSeasonRecords) ? trace.mergedSeasonRecords.filter(Boolean) : [];
}
function getScoutingRecordFootballScienceDbMeta(record) {
  const trace = getScoutingRecordSourceTrace(record);
  const fsdb = trace.footballScienceDb;
  return fsdb && typeof fsdb === "object" && !Array.isArray(fsdb) ? fsdb : null;
}
function getScoutingRecordFootballScienceDbReadiness(record) {
  const fsdb = getScoutingRecordFootballScienceDbMeta(record);
  const readiness = fsdb?.dataReadiness && typeof fsdb.dataReadiness === "object" && !Array.isArray(fsdb.dataReadiness)
    ? fsdb.dataReadiness
    : null;
  return readiness
    ? {
        label: normalizeScoutingText(readiness.label, 80) || "Identity only",
        spiderReady: Boolean(readiness.spiderReady),
        statsReady: Boolean(readiness.statsReady),
        rosterReady: Boolean(readiness.rosterReady),
        missing: Array.isArray(readiness.missing) ? readiness.missing.map((item) => normalizeScoutingText(item, 80)).filter(Boolean) : [],
      }
    : null;
}
function renderFootballScienceDbReadinessLine(record) {
  const readiness = getScoutingRecordFootballScienceDbReadiness(record);
  if (!readiness) {
    return "";
  }
  const spiderLabel = readiness.spiderReady ? "Spider ready" : readiness.statsReady ? "Spider needs metric depth" : "Spider needs stats";
  return `<small class="scouting-fit-line">${escapeHtml(`FS DB · ${readiness.label} · ${spiderLabel}`)}</small>`;
}
function getScoutingRecordBirthCountry(record) {
  return normalizeScoutingText(record?.[scoutingRecordIndex.birthCountry], 120);
}
function getScoutingRecordPassportCountry(record) {
  return normalizeScoutingText(record?.[scoutingRecordIndex.passportCountry], 120);
}
function getScoutingCountryCode(value = "") {
  const normalized = normalizeScoutingText(value, 120).toLowerCase();
  if (!normalized) {
    return "";
  }
  const tokens = normalized
    .split(/[;,/]/)
    .map((entry) => normalizeScoutingText(entry, 120).toLowerCase())
    .filter(Boolean);
  for (const token of tokens.length ? tokens : [normalized]) {
    const direct = scoutingCountryCodeByName[token];
    if (direct) {
      return direct;
    }
    const cleaned = token
      .replace(/\([^)]*\)/g, " ")
      .replace(/[^a-z0-9\s-]/g, " ")
      .trim()
      .replace(/\s+/g, " ");
    if (cleaned && scoutingCountryCodeByName[cleaned]) {
      return scoutingCountryCodeByName[cleaned];
    }
    const short = cleaned.replace(/\s/g, "");
    if (/^[a-z]{2}$/.test(short)) {
      return short.toUpperCase();
    }
  }
  return "";
}
function getScoutingCountryFlagEmoji(code = "") {
  const normalized = normalizeScoutingText(code, 2).toUpperCase();
  if (!/^[A-Z]{2}$/.test(normalized)) {
    return "";
  }
  const base = 127462;
  const first = normalized.codePointAt(0) - 65;
  const second = normalized.codePointAt(1) - 65;
  if (first < 0 || first > 25 || second < 0 || second > 25) {
    return "";
  }
  return String.fromCodePoint(base + first, base + second);
}
function getScoutingRecordNationality(record) {
  const nationality = getScoutingRecordNationalityMeta(record);
  return nationality.flag ? `${nationality.flag} ${nationality.code}` : nationality.code;
}
function getScoutingRecordNationalityMeta(record) {
  const passport = getScoutingRecordPassportCountry(record);
  const birth = getScoutingRecordBirthCountry(record);
  const source = passport || birth;
  const code = getScoutingCountryCode(source);
  const flag = getScoutingCountryFlagEmoji(code);
  const label = normalizeScoutingText(source, 160);
  const sourceCode = label.replace(/[^a-z0-9]/gi, "").toUpperCase();
  const displayCode = /^[A-Z]{2,3}$/.test(sourceCode) ? sourceCode : code;
  const fallback = displayCode || code || (label ? label.slice(0, 3).toUpperCase() : "N/A");
  return {
    label: label || "N/A",
    code: fallback,
    flag,
  };
}
function getScoutingRecordInitials(record) {
  const parts = getScoutingRecordName(record)
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase());
  if (!parts.length) {
    return "SP";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2);
  }
  return `${parts[0]}${parts[1]}`;
}
function renderScoutingRecordAvatar(record) {
  const imageUrl = getScoutingRecordImageUrl(record);
  const initials = getScoutingRecordInitials(record);
  return imageUrl
    ? `<span class="scouting-record-avatar">
          <img
            src="${escapeHtml(imageUrl)}"
            alt=""
            loading="lazy"
            onerror="this.style.display='none'; const fallback = this.nextElementSibling; if (fallback) { fallback.style.display = 'grid'; }"
          />
          <span class="scouting-record-avatar-fallback" aria-hidden="true">${escapeHtml(initials)}</span>
        </span>`
    : `<span class="scouting-record-avatar"><span class="scouting-record-avatar-fallback" aria-hidden="true">${escapeHtml(initials)}</span></span>`;
}
function getScoutingRecordBestRoleLabel(record) {
  const best = getScoutingRoleScores(record, 1)[0];
  if (best?.profile?.label) {
    return best.profile.label;
  }
  const fallbackProfile = getScoutingDefaultRoleProfile(record);
  return fallbackProfile?.label || "General";
}
function getScoutingComparablePercentile(record, metricId) {
  const calibratedPercentile = getScoutingCalibratedPercentile(record, metricId, "metric", getScoutingActiveBenchmarkMode());
  return Number.isFinite(calibratedPercentile) ? calibratedPercentile : getScoutingPercentile(record, metricId);
}
function getScoutingMiniRadarShortLabel(label = "") {
  return scoutingMiniRadarService.getShortLabel(label);
}
function getScoutingRecordMiniRadarMarkup(record) {
  return scoutingMiniRadarService.getMarkup(record);
}
function hydrateScoutingRecordMiniRadarShell(shell = null) {
  return scoutingMiniRadarService.hydrateShell(shell);
}
function bindScoutingRecordMiniRadarShells() {
  return scoutingMiniRadarService.bindShells();
}
async function hydrateScoutingMyTeamSpiderShell(shell = null) {
  return scoutingMyTeamSpiderController.hydrateShell(shell);
}
function bindScoutingMyTeamSpiderShells() {
  return scoutingMyTeamSpiderController.bindShells();
}
function getScoutingRecordSeason(record) {
  return normalizeScoutingText(record?.[scoutingRecordIndex.season], 80);
}
function getScoutingRecordPosition(record) {
  const value = normalizeScoutingText(record?.[scoutingRecordIndex.position], 80);
  if (!value) {
    return "";
  }
  return value
    .replace(/\s*[,/]+\s*/g, " / ")
    .replace(/\s{2,}/g, " ")
    .trim();
}
function normalizeScoutingOverviewPositionToken(token = "") {
  const compact = normalizeScoutingText(token, 40).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!compact) {
    return "";
  }
  if (["GK", "G", "GOALKEEPER"].includes(compact)) {
    return "GK";
  }
  if (["RCB", "LCB", "CB", "CBR", "CBL", "CENTREBACK", "CENTERBACK", "CENTRALDEFENDER"].includes(compact) || compact.endsWith("CB")) {
    return "CB";
  }
  if (["RB", "RWB", "RIGHTBACK", "RIGHTWINGBACK"].includes(compact)) {
    return "RB";
  }
  if (["LB", "LWB", "LEFTBACK", "LEFTWINGBACK"].includes(compact)) {
    return "LB";
  }
  if (["DM", "DMF", "CDM", "DEFENSIVEMIDFIELDER", "HOLDINGMIDFIELDER"].includes(compact)) {
    return "DM";
  }
  if (["RCM", "LCM", "CM", "RCMF", "LCMF", "CMF", "CENTRALMIDFIELDER", "CENTERMIDFIELDER"].includes(compact) || /C?MF$/.test(compact)) {
    return "CM";
  }
  if (["AM", "AMF", "CAM", "ATTACKINGMIDFIELDER"].includes(compact)) {
    return "AM";
  }
  if (["RW", "RWF", "RM", "RIGHTWINGER", "RIGHTMIDFIELDER"].includes(compact)) {
    return "RW";
  }
  if (["LW", "LWF", "LM", "LEFTWINGER", "LEFTMIDFIELDER"].includes(compact)) {
    return "LW";
  }
  if (["CF", "ST", "FW", "F", "STRIKER", "FORWARD", "CENTREFORWARD", "CENTERFORWARD"].includes(compact)) {
    return "FW";
  }
  return compact.slice(0, 6);
}
function getScoutingRecordOverviewPosition(record) {
  const raw = getScoutingRecordPosition(record);
  const tokens = raw
    .split(/\s*[\/,|;]\s*/)
    .map(normalizeScoutingOverviewPositionToken)
    .filter(Boolean);
  const unique = Array.from(new Set(tokens));
  return unique[0] || normalizeScoutingOverviewPositionToken(raw) || "N/A";
}
function getScoutingRecordAge(record) {
  const value = Number(record?.[scoutingRecordIndex.age]);
  return Number.isFinite(value) ? value : null;
}
function getScoutingRecordMinutes(record) {
  const value = Number(record?.[scoutingRecordIndex.minutes]);
  return Number.isFinite(value) ? value : 0;
}
function normalizeScoutingMetricQuality(value = "") {
  const normalized = normalizeScoutingText(value, 20).toLowerCase();
  return normalized === "trusted" || normalized === "estimated" || normalized === "missing" ? normalized : "trusted";
}
function getScoutingMetricRawEntry(record, metricId) {
  const id = normalizeScoutingText(metricId, 120);
  const metrics = record?.[scoutingRecordIndex.metrics];
  return Array.isArray(metrics)
    ? metrics[getScoutingMetricIndex(id)]
    : metrics && typeof metrics === "object"
      ? metrics[id]
      : null;
}
function getScoutingMetricValue(record, metricId) {
  const id = normalizeScoutingText(metricId, 120);
  if (!record) {
    return null;
  }
  if (id === "minutes") {
    return getScoutingRecordMinutes(record);
  }
  if (id === "matches") {
    const value = Number(record[scoutingRecordIndex.matches]);
    return Number.isFinite(value) ? value : null;
  }
  if (id === "age") {
    return getScoutingRecordAge(record);
  }
  const rawEntry = getScoutingMetricRawEntry(record, id);
  const rawValue = rawEntry && typeof rawEntry === "object" && !Array.isArray(rawEntry) ? rawEntry.value : rawEntry;
  const value = rawValue === null || rawValue === undefined || rawValue === "" ? NaN : Number(rawValue);
  return Number.isFinite(value) ? value : null;
}
function getScoutingMetricQuality(record, metricId) {
  const id = normalizeScoutingText(metricId, 120);
  if (!record) {
    return "missing";
  }
  if (id === "minutes" || id === "matches" || id === "age") {
    const value = getScoutingMetricValue(record, id);
    return Number.isFinite(value) ? "trusted" : "missing";
  }
  const rawEntry = getScoutingMetricRawEntry(record, id);
  if (rawEntry && typeof rawEntry === "object" && !Array.isArray(rawEntry)) {
    const value = Number(rawEntry.value);
    if (!Number.isFinite(value)) {
      return "missing";
    }
    return normalizeScoutingMetricQuality(rawEntry.quality);
  }
  const qualityMap = record?.[scoutingRecordIndex.metricQuality];
  if (qualityMap && typeof qualityMap === "object" && !Array.isArray(qualityMap) && qualityMap[id]) {
    return normalizeScoutingMetricQuality(qualityMap[id]);
  }
  return Number.isFinite(Number(rawEntry)) ? "trusted" : "missing";
}
function getScoutingMetricConfidenceFactor(record, metricId) {
  const quality = getScoutingMetricQuality(record, metricId);
  if (quality === "missing") {
    return 0;
  }
  let factor = quality === "estimated" ? 0.84 : 1;
  const minutes = getScoutingRecordMinutes(record);
  if (minutes > 0 && minutes < 180) {
    factor *= 0.72;
  } else if (minutes > 0 && minutes < 450) {
    factor *= 0.86;
  }
  return Math.max(0, Math.min(1, factor));
}
function getScoutingRecordMetricValueCount(record) {
  const metrics = record?.[scoutingRecordIndex.metrics];
  const values = Array.isArray(metrics) ? metrics : Object.values(metrics || {});
  return values.filter((entry) => {
    const value = entry && typeof entry === "object" && !Array.isArray(entry) ? entry.value : entry;
    return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
  }).length;
}
function getScoutingRecordLookupFingerprint(database = getScoutingDatabase()) {
  const records = Array.isArray(database?.records) ? database.records : [];
  return [
    normalizeScoutingText(database?.source, 40) || "local",
    normalizeScoutingText(database?.importedAt, 40),
    Array.isArray(database?.metrics) ? database.metrics.length : 0,
    records.length,
    records.length ? getScoutingRecordId(records[0]) : "",
    records.length ? getScoutingRecordId(records[records.length - 1]) : "",
  ].join("|");
}
function ensureScoutingRecordLookupsReady() {
  const database = getScoutingDatabase();
  const fingerprint = getScoutingRecordLookupFingerprint(database);
  if (!fingerprint || fingerprint === scoutingRecordLookupFingerprint) {
    return;
  }
  const records = Array.isArray(database?.records) ? database.records : [];
  const nextIdLookup = new Map();
  const nextNameLookup = new Map();
  const nextPersonLookup = new Map();
  const nextSearchCorpus = new Map();
  for (const record of records) {
    const recordId = getScoutingRecordId(record);
    if (recordId) {
      nextIdLookup.set(recordId, record);
      const searchCorpus = [
        getScoutingRecordName(record),
        ...getScoutingRecordNameAliasTerms(record),
        ...getScoutingRecordKnownFullNameAliases(record),
        getScoutingRecordTeam(record),
        getScoutingRecordLeague(record),
        getScoutingRecordSeason(record),
        getScoutingRecordPosition(record),
        ...getScoutingRoleLabelsForGroup(record),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (searchCorpus) {
        nextSearchCorpus.set(recordId, normalizeScoutingText(searchCorpus, 220).toLowerCase());
      }
    }
    const recordName = getScoutingRecordName(record).toLowerCase();
    if (!recordName) {
      continue;
    }
    const bucket = nextNameLookup.get(recordName);
    if (bucket) {
      bucket.push(record);
    } else {
      nextNameLookup.set(recordName, [record]);
    }
  }
  for (const bucket of nextNameLookup.values()) {
    bucket.sort((a, b) => getScoutingRecordSeason(b).localeCompare(getScoutingRecordSeason(a)) || getScoutingRecordMinutes(b) - getScoutingRecordMinutes(a));
  }
  buildScoutingDatabasePersonClusters(records).forEach((cluster) => {
    const sortedRecords = [...cluster.records].sort(
      (a, b) => getScoutingRecordSeasonYearValue(b) - getScoutingRecordSeasonYearValue(a) || getScoutingRecordMinutes(b) - getScoutingRecordMinutes(a)
    );
    const lookupKeys = new Set();
    cluster.records.forEach((record) => getScoutingRecordPersonLookupKeys(record).forEach((key) => lookupKeys.add(key)));
    lookupKeys.forEach((key) => {
      if (key) {
        nextPersonLookup.set(key, sortedRecords);
      }
    });
  });
  scoutingRecordIdLookupCache = nextIdLookup;
  scoutingRecordNameLookupCache = nextNameLookup;
  scoutingRecordPersonLookupCache = nextPersonLookup;
  scoutingRecordSearchCorpusCache = nextSearchCorpus;
  scoutingRecordLookupFingerprint = fingerprint;
}
function getScoutingRecordSearchCorpus(record) {
  const recordId = getScoutingRecordId(record);
  const cached = recordId ? scoutingRecordSearchCorpusCache.get(recordId) || "" : "";
  const mergedRows = getScoutingRecordMergedSeasonRecords(record);
  if (!mergedRows.length) {
    return cached;
  }
  const mergedCorpus = mergedRows
    .flatMap((seasonRecord) => [
      getScoutingRecordName(seasonRecord),
      ...getScoutingRecordNameAliasTerms(seasonRecord),
      ...getScoutingRecordKnownFullNameAliases(seasonRecord),
      getScoutingRecordTeam(seasonRecord),
      getScoutingRecordLeague(seasonRecord),
      getScoutingRecordSeason(seasonRecord),
      getScoutingRecordPosition(seasonRecord),
      ...getScoutingRoleLabelsForGroup(seasonRecord),
    ])
    .filter(Boolean)
    .join(" ");
  return normalizeScoutingText(`${cached} ${mergedCorpus}`, 800).toLowerCase();
}
function getScoutingRecordStoredIdentityId(record) {
  return normalizeScoutingText(record?.[scoutingRecordIndex.playerIdentityId], 160);
}
function getScoutingRecordPersonNameKey(record) {
  return normalizeScoutingIdentityPart(getScoutingRecordName(record).replace(/\./g, " "), 140);
}
function getScoutingRecordPersonNationalityKey(record) {
  const nationality = getScoutingRecordNationalityMeta(record);
  const code = nationality.code && nationality.code !== "N/A" ? nationality.code : "";
  return normalizeScoutingIdentityPart(code || nationality.label, 80);
}
function getScoutingRecordPersonAliasKey(record) {
  return normalizeScoutingIdentityPart(getScoutingInitialSurnameAlias(getScoutingRecordName(record)), 140);
}
function getScoutingRecordSoftPersonKey(record) {
  const aliasKey = getScoutingRecordPersonAliasKey(record) || getScoutingRecordPersonNameKey(record);
  const nationalityKey = getScoutingRecordPersonNationalityKey(record);
  const dob = normalizeScoutingIdentityPart(getScoutingRecordDateOfBirth(record), 40);
  return [aliasKey, nationalityKey, dob].filter(Boolean).join("|");
}
function getScoutingRecordPersonLookupKeys(record) {
  const keys = new Set();
  const strongKey = getScoutingRecordStrongPersonKey(record);
  const nameKey = getScoutingRecordPersonNameKey(record);
  const aliasKey = getScoutingRecordPersonAliasKey(record);
  const nationalityKey = getScoutingRecordPersonNationalityKey(record);
  const dob = normalizeScoutingIdentityPart(getScoutingRecordDateOfBirth(record), 40);
  if (strongKey) keys.add(`strong:${strongKey}`);
  if (nameKey && nationalityKey) keys.add(`name:${nameKey}:${nationalityKey}`);
  if (aliasKey && nationalityKey) keys.add(`alias:${aliasKey}:${nationalityKey}`);
  if (aliasKey && dob) keys.add(`aliasdob:${aliasKey}:${dob}`);
  if (nameKey && dob) keys.add(`namedob:${nameKey}:${dob}`);
  return Array.from(keys).filter(Boolean);
}
function getScoutingRecordCanonicalPersonKey(record) {
  const strongKey = getScoutingRecordStrongPersonKey(record);
  if (strongKey) {
    return strongKey;
  }
  const aliasKey = getScoutingRecordPersonAliasKey(record);
  const nameKey = getScoutingRecordPersonNameKey(record);
  const nationalityKey = getScoutingRecordPersonNationalityKey(record);
  const dob = normalizeScoutingIdentityPart(getScoutingRecordDateOfBirth(record), 40);
  return [
    aliasKey || nameKey || "unknown-player",
    nationalityKey || "unknown-nationality",
    dob || "unknown-dob",
  ].join("|");
}
function getScoutingRecordSeasonYearValue(record) {
  const season = getScoutingRecordSeason(record);
  const years = season.match(/\b(?:19|20)\d{2}\b/g);
  if (!years?.length) {
    return 0;
  }
  return Math.max(...years.map((year) => Number(year)).filter(Number.isFinite));
}
function getScoutingRecordStrongPersonKey(record) {
  const sourceSystem = normalizeScoutingIdentityPart(getScoutingRecordSourceSystem(record), 40);
  const sourcePlayerId = normalizeScoutingIdentityPart(getScoutingRecordPlayerSourceId(record), 160);
  const sourceTrace = getScoutingRecordSourceTrace(record);
  const identitySource = normalizeScoutingText(sourceTrace.identitySource, 40).toLowerCase();
  const verifiedIdentitySources = new Set(["football-science-db", "federationid", "wyscoutid", "fbrefid", "transfermarktid"]);
  const sourceIdIsVerified = verifiedIdentitySources.has(identitySource.replace(/[^a-z0-9-]/g, ""));
  if (sourcePlayerId && sourceIdIsVerified) {
    return `source:${sourceSystem}:${sourcePlayerId}`;
  }
  const nameKey = getScoutingRecordPersonNameKey(record);
  const nationalityKey = getScoutingRecordPersonNationalityKey(record);
  const dateOfBirth = normalizeScoutingIdentityPart(getScoutingRecordDateOfBirth(record), 40);
  if (nameKey && nationalityKey && dateOfBirth) {
    return `dob:${nameKey}:${dateOfBirth}:${nationalityKey}`;
  }
  const storedIdentityId = normalizeScoutingIdentityPart(getScoutingRecordStoredIdentityId(record), 160);
  if (storedIdentityId && sourceIdIsVerified) {
    return `identity:${sourceSystem}:${storedIdentityId}`;
  }
  return "";
}
function isScoutingHardPersonKey(key = "") {
  const normalized = normalizeScoutingText(key, 220).toLowerCase();
  return normalized.startsWith("source:") || normalized.startsWith("dob:");
}
function areScoutingNationalitiesCompatible(firstRecord, secondRecord) {
  const first = getScoutingRecordPersonNationalityKey(firstRecord);
  const second = getScoutingRecordPersonNationalityKey(secondRecord);
  return !first || !second || first === second;
}
function areScoutingBirthDatesCompatible(firstRecord, secondRecord) {
  const first = getScoutingRecordDateOfBirth(firstRecord);
  const second = getScoutingRecordDateOfBirth(secondRecord);
  return !first || !second || first === second;
}
function areScoutingAgesSeasonCompatible(firstRecord, secondRecord) {
  const firstAge = getScoutingRecordAge(firstRecord);
  const secondAge = getScoutingRecordAge(secondRecord);
  if (!Number.isFinite(firstAge) || !Number.isFinite(secondAge)) {
    return true;
  }
  const ageSpread = Math.abs(firstAge - secondAge);
  const firstYear = getScoutingRecordSeasonYearValue(firstRecord);
  const secondYear = getScoutingRecordSeasonYearValue(secondRecord);
  if (firstYear && secondYear) {
    const seasonSpread = Math.abs(firstYear - secondYear);
    return ageSpread <= Math.max(3, seasonSpread + 2);
  }
  return ageSpread <= 4;
}
function areScoutingClubSeasonSignalsCompatible(firstRecord, secondRecord) {
  const firstTeam = normalizeScoutingIdentityPart(getScoutingRecordTeam(firstRecord), 180);
  const secondTeam = normalizeScoutingIdentityPart(getScoutingRecordTeam(secondRecord), 180);
  if (!firstTeam || !secondTeam || firstTeam === secondTeam) {
    return true;
  }
  const firstSeason = normalizeScoutingIdentityPart(getScoutingRecordSeason(firstRecord), 80);
  const secondSeason = normalizeScoutingIdentityPart(getScoutingRecordSeason(secondRecord), 80);
  if (firstSeason && secondSeason && firstSeason === secondSeason) {
    const firstStrongKey = getScoutingRecordStrongPersonKey(firstRecord);
    const secondStrongKey = getScoutingRecordStrongPersonKey(secondRecord);
    const hasHardIdentityMatch = firstStrongKey && secondStrongKey && firstStrongKey === secondStrongKey;
    const hasBirthDateMatch =
      getScoutingRecordDateOfBirth(firstRecord) &&
      getScoutingRecordDateOfBirth(firstRecord) === getScoutingRecordDateOfBirth(secondRecord);
    if (!hasHardIdentityMatch && !hasBirthDateMatch) {
      return false;
    }
    const firstAge = getScoutingRecordAge(firstRecord);
    const secondAge = getScoutingRecordAge(secondRecord);
    if (Number.isFinite(firstAge) && Number.isFinite(secondAge) && Math.abs(firstAge - secondAge) > 1) {
      return false;
    }
  }
  return true;
}
function areScoutingPositionsCompatibleForWeakIdentity(firstRecord, secondRecord) {
  const firstGroup = getScoutingPositionGroup(firstRecord);
  const secondGroup = getScoutingPositionGroup(secondRecord);
  if (!firstGroup || !secondGroup || firstGroup === secondGroup) {
    return true;
  }
  if (firstGroup === "GK" || secondGroup === "GK") {
    return false;
  }
  return true;
}
function areScoutingRecordsLikelySamePerson(firstRecord, secondRecord) {
  if (!firstRecord || !secondRecord) {
    return false;
  }
  if (firstRecord === secondRecord) {
    return true;
  }
  const firstStrongKey = getScoutingRecordStrongPersonKey(firstRecord);
  const secondStrongKey = getScoutingRecordStrongPersonKey(secondRecord);
  if (firstStrongKey && secondStrongKey) {
    if (firstStrongKey === secondStrongKey) {
      return true;
    }
    if (isScoutingHardPersonKey(firstStrongKey) || isScoutingHardPersonKey(secondStrongKey)) {
      return false;
    }
  }
  const firstNameKey = getScoutingRecordPersonNameKey(firstRecord);
  const secondNameKey = getScoutingRecordPersonNameKey(secondRecord);
  if (
    firstNameKey !== secondNameKey &&
    !areScoutingNamesInitialSurnameMatch(getScoutingRecordName(firstRecord), getScoutingRecordName(secondRecord))
  ) {
    return false;
  }
  return (
    areScoutingNationalitiesCompatible(firstRecord, secondRecord) &&
    areScoutingBirthDatesCompatible(firstRecord, secondRecord) &&
    areScoutingAgesSeasonCompatible(firstRecord, secondRecord) &&
    areScoutingClubSeasonSignalsCompatible(firstRecord, secondRecord) &&
    areScoutingPositionsCompatibleForWeakIdentity(firstRecord, secondRecord)
  );
}
function getScoutingRepresentativeRecordScore(record, filters = {}) {
  const selectedSeason = normalizeScoutingText(filters.season, 80);
  const seasonYear = getScoutingRecordSeasonYearValue(record);
  const selectedSeasonBonus = selectedSeason && selectedSeason !== "all" && getScoutingRecordSeason(record) === selectedSeason ? 1000000000 : 0;
  const metricsScore = getScoutingRecordMetricValueCount(record) * 1000;
  const minutesScore = Math.min(9999, getScoutingRecordMinutes(record));
  return selectedSeasonBonus + seasonYear * 100000 + metricsScore + minutesScore;
}
function chooseScoutingRepresentativeRecord(records = [], filters = {}) {
  return [...records].sort((first, second) => {
    const scoreDelta = getScoutingRepresentativeRecordScore(second, filters) - getScoutingRepresentativeRecordScore(first, filters);
    if (scoreDelta) {
      return scoreDelta;
    }
    return getScoutingRecordName(first).localeCompare(getScoutingRecordName(second));
  })[0] || null;
}
function buildScoutingDatabasePersonClusters(records = []) {
  return buildScoutingPersonClusters(records, {
    getAliasKey: getScoutingRecordPersonAliasKey,
    getNameKey: getScoutingRecordPersonNameKey,
    getSoftKey: getScoutingRecordSoftPersonKey,
    getStrongKey: getScoutingRecordStrongPersonKey,
    isHardKey: isScoutingHardPersonKey,
    isSamePerson: areScoutingRecordsLikelySamePerson,
  });
}
function attachScoutingMergedSeasonRecords(record, records = []) {
  if (!record) {
    return null;
  }
  const mergedSeasonRecords = [...(Array.isArray(records) ? records : [])].sort((first, second) => {
    const seasonDelta = getScoutingRecordSeasonYearValue(second) - getScoutingRecordSeasonYearValue(first);
    if (seasonDelta) return seasonDelta;
    return getScoutingRecordMinutes(second) - getScoutingRecordMinutes(first);
  });
  const nextRecord = Array.isArray(record) ? record.slice() : { ...record };
  nextRecord[scoutingRecordIndex.sourceTrace] = {
    ...getScoutingRecordSourceTrace(record),
    personClusterKey: getScoutingRecordCanonicalPersonKey(record),
    mergedSeasonRecords,
    mergedSeasonCount: mergedSeasonRecords.length,
    mergedSeasonRecordIds: mergedSeasonRecords.map((seasonRecord) => getScoutingRecordId(seasonRecord)).filter(Boolean),
    seasonOptions: mergedSeasonRecords
      .map((seasonRecord) => getScoutingRecordSeason(seasonRecord))
      .filter((season, index, values) => season && values.indexOf(season) === index),
  };
  return nextRecord;
}
function groupScoutingDatabaseRecordsByPerson(records = [], filters = {}) {
  const clusters = buildScoutingDatabasePersonClusters(records);
  return clusters
    .map((cluster) => attachScoutingMergedSeasonRecords(chooseScoutingRepresentativeRecord(cluster.records, filters), cluster.records))
    .filter(Boolean);
}
function formatScoutingNumber(value, fallback = "n/a") {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  if (Math.abs(number) >= 100) {
    return Math.round(number).toLocaleString("en-US");
  }
  if (Number.isInteger(number)) {
    return number.toLocaleString("en-US");
  }
  return number.toLocaleString("en-US", { maximumFractionDigits: Math.abs(number) < 10 ? 2 : 1 });
}
function getScoutingPositionTokens(recordOrPosition) {
  const position = Array.isArray(recordOrPosition) ? getScoutingRecordPosition(recordOrPosition) : normalizeScoutingText(recordOrPosition, 80);
  return position
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .map((token) => token.trim())
    .filter(Boolean);
}
function scoutingPositionMatchesFilter(recordOrPosition, selectedPosition = "") {
  const position = normalizeScoutingText(selectedPosition, 40).toUpperCase();
  if (!position || position === "ALL") {
    return true;
  }
  const tokens = getScoutingPositionTokens(recordOrPosition);
  if (tokens.includes(position)) {
    return true;
  }
  return ["CB", "CMF", "DMF", "AMF", "WB", "WF", "MF"].includes(position) && tokens.some((token) => token.endsWith(position));
}
function getScoutingPositionGroup(recordOrPosition) {
  const tokens = getScoutingPositionTokens(recordOrPosition);
  if (tokens.some((token) => token.includes("GK"))) {
    return "GK";
  }
  if (tokens.some((token) => ["CB", "RCB", "LCB"].includes(token))) {
    return "CB";
  }
  if (tokens.some((token) => ["RB", "LB", "RWB", "LWB", "WB"].includes(token))) {
    return "FB";
  }
  if (tokens.some((token) => ["DMF", "CMF", "RCMF", "LCMF", "AMF", "MF"].includes(token))) {
    return "MID";
  }
  if (tokens.some((token) => ["RW", "LW", "RWF", "LWF", "WF", "W"].includes(token))) {
    return "WING";
  }
  if (tokens.some((token) => ["CF", "ST", "FW"].includes(token))) {
    return "CF";
  }
  return tokens[0] || "OTHER";
}
function getScoutingDatabaseOptions() {
  if (scoutingDatabaseOptionCache) {
    return scoutingDatabaseOptionCache;
  }
  const database = getScoutingDatabase();
  if (
    database?.options &&
    Array.isArray(database.options.leagues) &&
    Array.isArray(database.options.teams) &&
    Array.isArray(database.options.seasons) &&
    Array.isArray(database.options.positions)
  ) {
    scoutingDatabaseOptionCache = {
      countries: getScoutingCountryFilterOptions(database.options.countryTokens),
      leagues: database.options.leagues,
      teams: database.options.teams,
      seasons: database.options.seasons,
      positions: database.options.positions,
    };
    return scoutingDatabaseOptionCache;
  }
  const leagues = new Set();
  const teams = new Set();
  const seasons = new Set();
  const positions = new Set();
  const countryTokens = new Set();
  for (const record of database?.records || []) {
    const league = getScoutingRecordLeague(record);
    const team = getScoutingRecordTeam(record);
    const season = getScoutingRecordSeason(record);
    if (league) {
      leagues.add(league);
    }
    if (team) {
      teams.add(team);
    }
    if (season) {
      seasons.add(season);
    }
    getScoutingPositionTokens(record).forEach((token) => positions.add(token));
    getScoutingRecordCountryTokens(getScoutingRecordPassportCountry(record), getScoutingRecordBirthCountry(record))
      .forEach((token) => countryTokens.add(token));
  }
  scoutingDatabaseOptionCache = {
    countries: getScoutingCountryFilterOptions([...countryTokens]),
    leagues: [...leagues].sort((a, b) => a.localeCompare(b)),
    teams: [...teams].sort((a, b) => a.localeCompare(b)),
    seasons: [...seasons].sort((a, b) => String(b).localeCompare(String(a))),
    positions: [...positions].sort((a, b) => a.localeCompare(b)),
  };
  return scoutingDatabaseOptionCache;
}
function getScoutingImportColumnId(label = "") {
  return normalizeScoutingText(label, 120)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}
function findScoutingImportHeader(headers, labels = []) {
  const normalizedHeaders = headers.map((header) => ({
    header,
    normalized: normalizeScoutingText(header, 120).toLowerCase(),
  }));
  for (const label of labels) {
    const needle = normalizeScoutingText(label, 120).toLowerCase();
    const exact = normalizedHeaders.find((item) => item.normalized === needle);
    if (exact) {
      return exact.header;
    }
    const partial = normalizedHeaders.find((item) => item.normalized.includes(needle));
    if (partial) {
      return partial.header;
    }
  }
  return "";
}
function findScoutingImportExactHeader(headers, labels = []) {
  const normalizedLabels = new Set(labels.map((label) => normalizeScoutingText(label, 120).toLowerCase()));
  return headers.find((header) => normalizedLabels.has(normalizeScoutingText(header, 120).toLowerCase())) || "";
}
function getScoutingImportAutoMap(headers = []) {
  return {
    player: findScoutingImportHeader(headers, ["player", "player name", "name"]),
    team: findScoutingImportHeader(headers, ["team", "squad", "club"]),
    teamWithinTimeframe: findScoutingImportHeader(headers, ["team within selected timeframe", "team within timeframe"]),
    league: findScoutingImportHeader(headers, ["league", "competition"]),
    season: findScoutingImportHeader(headers, ["season", "year"]),
    position: findScoutingImportHeader(headers, ["position", "positions", "pos"]),
    age: findScoutingImportHeader(headers, ["age"]),
    dateOfBirth: findScoutingImportHeader(headers, ["date of birth", "birth date", "dob", "birthday"]),
    matches: findScoutingImportExactHeader(headers, ["matches", "apps", "appearances"]),
    minutes: findScoutingImportHeader(headers, ["minutes", "mins", "played"]),
    birthCountry: findScoutingImportHeader(headers, ["birth country", "country of birth"]),
    passportCountry: findScoutingImportHeader(headers, ["passport", "nationality"]),
    imageUrl: findScoutingImportHeader(headers, ["image", "image url", "photo", "photo url", "avatar", "headshot", "headshot url"]),
    height: findScoutingImportHeader(headers, ["height"]),
    weight: findScoutingImportHeader(headers, ["weight"]),
    playerIdentityId: findScoutingImportHeader(headers, [
      "player identity id",
      "player_identity_id",
      "playeridentityid",
      "identity id",
    ]),
    sourceIdentityId: findScoutingImportHeader(headers, [
      "source identity id",
      "source_identity_id",
      "source id",
      "external id",
      "external_id",
    ]),
    wyscoutId: findScoutingImportHeader(headers, ["wyscout id", "wyscout_id", "wyscoutid", "wyscout player id"]),
    fbrefId: findScoutingImportHeader(headers, ["fbref id", "fbref_id", "fbrefid", "fbref player id"]),
    transfermarktId: findScoutingImportHeader(headers, [
      "transfermarkt id",
      "transfermarkt_id",
      "transfermarktid",
      "tm id",
      "tm_id",
      "transfermarkt player id",
    ]),
    federationId: findScoutingImportHeader(headers, ["federation id", "federation_id", "federationid"]),
    playerSourceId: findScoutingImportHeader(headers, ["player source id", "player_id", "player id", "source_player_id", "external_id"]),
    sourceRecordId: findScoutingImportHeader(headers, ["record id", "source record id", "source_record_id", "season record id"]),
  };
}
function buildScoutingImportPresetMap(presetId = "", headers = [], map = {}) {
  const normalizedPresetId = normalizeScoutingText(presetId, 40);
  if (!normalizedPresetId) {
    return map || {};
  }
  const preset = scoutingImportSourcePresets.find((item) => normalizeScoutingText(item.id, 40) === normalizedPresetId);
  if (!preset) {
    return map || {};
  }
  const nextMap = {
    ...(map || {}),
  };
  const presetMap = preset.map || {};
  Object.entries(presetMap).forEach(([field, aliases]) => {
    const header = findScoutingImportHeader(headers, Array.isArray(aliases) ? aliases : []);
    if (header) {
      nextMap[field] = header;
    }
  });
  return nextMap;
}
function applyScoutingImportSourcePreset(presetId = "") {
  if (!canAdministerScoutingData() || !scoutingImportDraft) {
    return;
  }
  const selected = scoutingImportDraft.sheets?.find((sheet) => sheet.name === scoutingImportDraft.selectedSheet);
  if (!selected) {
    return;
  }
  const normalizedPresetId = normalizeScoutingText(presetId, 40);
  if (!normalizedPresetId) {
    return;
  }
  const preset = scoutingImportSourcePresets.find((item) => normalizeScoutingText(item.id, 40) === normalizedPresetId);
  if (!preset) {
    return;
  }
  scoutingImportDraft = {
    ...scoutingImportDraft,
    status: "ready",
    sourceSystem: preset.sourceSystem || scoutingImportDraft.sourceSystem,
    map: buildScoutingImportPresetMap(preset.id, selected.headers || [], scoutingImportDraft.map || {}),
    importPreview: null,
    preparedDatabase: null,
    serverValidation: null,
    datasetVersionId: "",
  };
  renderScoutingWorkspace({ preserveFocus: true });
}
function getScoutingImportStepState(draft = scoutingImportDraft) {
  if (!draft) {
    return { current: "upload", done: [] };
  }
  if (draft.status === "error") {
    const current = draft.serverValidation ? "validate" : draft.importPreview?.signature ? "validate" : draft.sheets?.length ? "preview" : "upload";
    const done = draft.importPreview?.signature ? ["upload", "preview"] : draft.sheets?.length ? ["upload"] : [];
    return { current, done, error: true };
  }
  if (draft.status === "loading") {
    return { current: "upload", done: [] };
  }
  if (draft.status === "cancelled") {
    return { current: "upload", done: [] };
  }
  if (draft.status === "preparing") {
    return { current: "preview", done: ["upload"] };
  }
  if (["staging", "blocked"].includes(draft.status)) {
    return { current: "validate", done: ["upload", "preview"], error: draft.status === "blocked" };
  }
  if (draft.status === "validated") {
    return { current: "publish", done: ["upload", "preview", "validate"] };
  }
  if (draft.status === "publishing") {
    return { current: "publish", done: ["upload", "preview", "validate"] };
  }
  if (draft.databaseStored || draft.status === "imported") {
    return { current: "publish", done: ["upload", "preview", "validate", "publish"] };
  }
  if (draft.importPreview?.signature) {
    return { current: "validate", done: ["upload", "preview"] };
  }
  return { current: "preview", done: ["upload"] };
}

function getScoutingImportPrimaryActionLabel(draft = scoutingImportDraft) {
  if (draft?.status === "validated") {
    return "Publish validated version";
  }
  if (draft?.importPreview?.signature) {
    return draft?.status === "blocked" ? "Validate again" : "Stage and validate";
  }
  return "Build import preview";
}

function getScoutingImportActionHelp(draft = scoutingImportDraft) {
  if (draft?.status === "validated") {
    return "Activates this exact version atomically. The current version remains available for rollback.";
  }
  if (draft?.importPreview?.signature) {
    return "Uploads the immutable source, stages every row, and runs server-side quality gates. Nothing becomes active yet.";
  }
  return "Builds a safe preview first. Nothing is published until you commit the preview.";
}

function renderScoutingImportStepTracker(draft = scoutingImportDraft) {
  const state = getScoutingImportStepState(draft);
  const steps = [
    { id: "upload", label: "Upload file", detail: draft?.fileName || "Choose workbook" },
    { id: "preview", label: "Review changes", detail: draft?.importPreview?.signature ? "Preview ready" : "Build preview" },
    {
      id: "validate",
      label: "Validate",
      detail: draft?.status === "validated" ? "All gates passed" : draft?.status === "blocked" ? "Blocked" : "Stage safely",
    },
    {
      id: "publish",
      label: "Publish",
      detail: draft?.databaseStored || draft?.status === "imported" ? "Version active" : "Explicit approval",
    },
  ];
  return `<div class="scouting-import-steps" aria-label="Scouting import progress">
    ${steps.map((step, index) => {
      const done = state.done.includes(step.id);
      const active = state.current === step.id;
      const error = active && state.error;
      return `<span class="scouting-import-step ${done ? "is-done" : ""} ${active ? "is-active" : ""} ${error ? "is-error" : ""}">
        <b>${done ? "✓" : index + 1}</b>
        <span>
          <strong>${escapeHtml(step.label)}</strong>
          <small>${escapeHtml(step.detail)}</small>
        </span>
      </span>`;
    }).join("")}
  </div>`;
}

function renderScoutingServerValidation(validation = null, progress = null) {
  const summary = validation?.summary || {};
  const checks = Array.isArray(validation?.checks) ? validation.checks : [];
  const total = Math.max(0, Number(progress?.total) || 0);
  const completed = Math.max(0, Math.min(total, Number(progress?.completed) || 0));
  const progressPct = total ? Math.round((completed / total) * 100) : 0;
  if (!checks.length && !progress?.label) return "";
  return `<section class="scouting-import-server-validation" aria-live="polite">
    ${progress?.label ? `<div class="scouting-import-progress" data-scouting-import-progress><span><strong data-scouting-import-progress-label>${escapeHtml(progress.label)}</strong><em data-scouting-import-progress-counter ${total ? "" : "hidden"}>${total ? escapeHtml(`${completed}/${total}`) : ""}</em></span><progress max="100" value="${progressPct}" ${total ? "" : "hidden"}>${progressPct}%</progress></div>` : ""}
    ${checks.length ? `<div class="scouting-import-validation-head"><div><span>Server validation</span><strong>${Number(summary.blockerCount) > 0 ? "Publication blocked" : "Ready to publish"}</strong></div><p>${escapeHtml(`${summary.rowCount || 0} rows · ${summary.metricCount || 0} metrics · ${summary.newRows || 0} new · ${summary.updatedRows || 0} updated · ${summary.unchangedRows || 0} unchanged`)}</p></div>
      <div class="scouting-import-validation-list">${checks.map((check) => `<article class="is-${escapeHtml(check.status || "failed")}"><span aria-hidden="true">${check.status === "passed" ? "✓" : "!"}</span><div><strong>${escapeHtml(check.message || check.validation_code || "Validation check")}</strong><small>${escapeHtml(check.validation_code || "")}</small></div></article>`).join("")}</div>` : ""}
  </section>`;
}

function setScoutingImportDraftFailure(error, fileName = "") {
  const message = error?.message || "Import failed before the workbook could be read.";
  scoutingImportDraft = {
    status: "error",
    fileName: normalizeScoutingText(fileName || "Uploaded file", 180),
    sourceSystem: getScoutingImportSourceSystem(),
    sourceTypeLabel: "Weekly database upload",
    error: message,
    databaseUploadError: message,
  };
  renderScoutingWorkspace({ preserveFocus: true });
}

function cancelScoutingImportOperation() {
  if (!canAdministerScoutingData() || !scoutingImportDraft) return;
  const cancellableStatuses = new Set(["loading", "preparing", "staging", "validating"]);
  if (!cancellableStatuses.has(scoutingImportDraft.status)) return;
  scoutingImportOperationController?.abort();
  scoutingImportOperationController = null;
  scoutingImportParserClient.cancel();
  const canResume = Boolean(scoutingImportDraft.sheets?.length);
  scoutingImportDraft = {
    ...scoutingImportDraft,
    status: canResume ? "ready" : "cancelled",
    importProgress: null,
    databaseUploadError: "",
    databaseUploadStatus: canResume
      ? "Operation cancelled. The file and mapping remain ready; no database version was activated."
      : "Import cancelled. No scouting data changed.",
  };
  renderScoutingWorkspace({ preserveFocus: true });
}

function queueScoutingImportPreview(fileName = "") {
  window.setTimeout(() => {
    const stillSameDraft = !fileName || scoutingImportDraft?.fileName === fileName;
    if (!stillSameDraft || scoutingImportDraft?.status !== "ready" || scoutingImportDraft?.importPreview?.signature) {
      return;
    }
    applyScoutingImportDraft();
  }, 0);
}

async function loadScoutingImportFile(file) {
  if (!canAdministerScoutingData()) {
    return;
  }
  if (!file) {
    return;
  }
  scoutingImportOperationController?.abort();
  scoutingImportParserClient.cancel();
  const operationController = new AbortController();
  scoutingImportOperationController = operationController;
  const sourceType = getScoutingImportSourceFromFile(file.name);
  scoutingImportDraft = {
    status: "loading",
    fileName: normalizeScoutingText(file.name, 180),
    sourceFile: file,
    sourceSystem: sourceType.id,
    error: "",
  };
  renderScoutingWorkspace({ preserveFocus: true });
  let shouldAutoPreview = false;
  let sourceChecksumSha256 = "";
  let sourceBuffer = null;
  const loadedFileName = normalizeScoutingText(file.name, 180);
  try {
    let sheets = [];
    if (typeof file.arrayBuffer === "function") {
      const sourceReadPerf = startScoutingPerformance("import.source-read", { bytes: file.size || 0 });
      sourceBuffer = await file.arrayBuffer();
      if (operationController.signal.aborted) throw new DOMException("Scouting import was cancelled.", "AbortError");
      sourceReadPerf.end();
      const sourceHashPerf = startScoutingPerformance("import.source-hash", { bytes: sourceBuffer.byteLength });
      sourceChecksumSha256 = await calculateScoutingSourceBufferChecksum(sourceBuffer, globalThis.crypto);
      if (operationController.signal.aborted) throw new DOMException("Scouting import was cancelled.", "AbortError");
      sourceHashPerf.end();
    }
    if (sourceType.parser === "xlsx") {
      try {
        if (!sourceBuffer) throw new Error("Could not read the selected Excel file.");
        const parsePerf = startScoutingPerformance("import.parse", { bytes: file.size || 0 });
        updateScoutingImportProgress({ phase: "parsing", label: "Reading workbook in background" });
        const parsed = await scoutingImportParserClient.parseXlsx(sourceBuffer, {
          signal: operationController.signal,
          maxRowsPerSheet: 50000,
          onProgress: ({ completed, total }) => updateScoutingImportProgress({
            phase: "parsing",
            label: "Reading workbook in background",
            completed,
            total,
          }),
        });
        if (!parsed?.ok) {
          throw new Error(parsed?.reason || "Could not parse the selected Excel file.");
        }
        sheets = Array.isArray(parsed.sheets) ? parsed.sheets : [];
        parsePerf.end({ sheets: sheets.length, rows: sheets.reduce((sum, sheet) => sum + (sheet.rows?.length || 0), 0) });
        if (!sheets.length) {
          throw new Error("No readable sheet found in the Excel workbook.");
        }
      } catch (error) {
        if (error?.name === "AbortError") return;
        throw new Error(error?.message || "Could not parse the selected Excel file. Try saving as .xlsx and retry.");
      }
    } else if (sourceType.parser === "json") {
      const payload = JSON.parse(await readScoutingText(file));
      const parsed = parseScoutingJsonRows(payload);
      if (parsed.headers.length) {
        sheets = [{ name: normalizeScoutingText(file.name, 120), rows: parsed.rows, headers: parsed.headers }];
      }
    } else if (sourceType.parser === "pdf") {
      sheets = await parseScoutingPdfSource(file, sourceType);
    } else {
      const rawText = await readScoutingText(file);
      const lines = rawText.split(/\r\n|\r|\n/);
      const delimiter = detectScoutingImportDelimiter(lines);
      const parsedRows = parseScoutingSeparatedRows(rawText, delimiter);
      const parsed = parseScoutingTextRowsToRecords(parsedRows);
      if (parsed.headers.length) {
        sheets = [{ name: normalizeScoutingText(file.name, 120), rows: parsed.rows, headers: parsed.headers }];
      }
    }
    if (operationController.signal.aborted) throw new DOMException("Scouting import was cancelled.", "AbortError");
    const selectedSheet = sheets[0]?.name || "";
    const selected = sheets.find((sheet) => sheet.name === selectedSheet);
    if (!sheets.length || !selected) {
      throw new Error("No readable data sheets/rows found in the selected file.");
    }
    scoutingImportDraft = {
      status: "ready",
      fileName: loadedFileName,
      sourceFile: file,
      sourceChecksumSha256,
      sourceSystem: sourceType.id,
      sourceTypeLabel: sourceType.label,
      sheets,
      selectedSheet,
      seasonOverride: "",
      map: getScoutingImportAutoMap(selected?.headers || []),
      error: "",
      databaseUploadStatus: "File loaded. Building import preview so you can review changes before publishing.",
    };
    shouldAutoPreview = true;
  } catch (error) {
    if (error?.name === "AbortError" || operationController.signal.aborted) return;
    scoutingImportDraft = {
      status: "error",
      fileName: loadedFileName,
      sourceFile: file,
      sourceSystem: sourceType.id,
      sourceTypeLabel: sourceType.label,
      error: error?.message || "Import failed.",
      databaseUploadError: error?.message || "Import failed.",
    };
  }
  renderScoutingWorkspace({ preserveFocus: true });
  if (shouldAutoPreview) {
    queueScoutingImportPreview(loadedFileName);
  }
}
function setScoutingImportDraftPatch(patch = {}) {
  if (!scoutingImportDraft) {
    return;
  }
  scoutingImportDraft = {
    ...scoutingImportDraft,
    ...patch,
    status: "ready",
    importPreview: null,
    preparedDatabase: null,
    serverValidation: null,
    datasetVersionId: "",
  };
  if (patch.selectedSheet) {
    const selected = scoutingImportDraft.sheets?.find((sheet) => sheet.name === patch.selectedSheet);
    scoutingImportDraft.map = getScoutingImportAutoMap(selected?.headers || []);
  }
  renderScoutingWorkspace({ preserveFocus: true });
}
function setScoutingImportMapField(field, value) {
  if (!scoutingImportDraft) {
    return;
  }
  scoutingImportDraft = {
    ...scoutingImportDraft,
    status: "ready",
    importPreview: null,
    preparedDatabase: null,
    serverValidation: null,
    datasetVersionId: "",
    map: {
      ...(scoutingImportDraft.map || {}),
      [field]: normalizeScoutingText(value, 120),
    },
  };
}
function getScoutingRecordMergeKey(record) {
  const personIdentityKey = getScoutingRecordStrongPersonKey(record) || getScoutingRecordCanonicalPersonKey(record) || getScoutingRecordPlayerIdentityId(record);
  return getScoutingImportMergeKey(
    normalizeScoutingText(record?.[scoutingRecordIndex.sourceSystem], 40) || "file-import",
    personIdentityKey,
    getScoutingRecordSeason(record),
    getScoutingRecordLeague(record),
    getScoutingRecordTeam(record)
  );
}
function getScoutingSlotPlayerCount(slots = {}) {
  return Object.values(slots && typeof slots === "object" ? slots : {}).reduce((sum, slot) => {
    const recordIds = Array.isArray(slot?.recordIds) ? slot.recordIds : [];
    return sum + recordIds.length;
  }, 0);
}
function getScoutingImportManualStateSummary(state = ensureScoutingState()) {
  const shadowXi = state?.shadowXi && typeof state.shadowXi === "object" ? state.shadowXi : {};
  const myTeam = state?.myTeam && typeof state.myTeam === "object" ? state.myTeam : {};
  return {
    savedViews: Array.isArray(state?.savedViews) ? state.savedViews.length : 0,
    favorites: normalizeScoutingRecordIds(state?.favoriteRecordIds).length,
    contacts: Array.isArray(state?.contactLog) ? state.contactLog.length : 0,
    lists: Array.isArray(state?.lists) ? state.lists.length : 0,
    targets: Array.isArray(state?.targets) ? state.targets.length : 0,
    reports: Array.isArray(state?.reports) ? state.reports.length : 0,
    comparePlayers: normalizeScoutingRecordIds(state?.compareRecordIds).length,
    shadowXiPlayers: getScoutingSlotPlayerCount(shadowXi.slots),
    myTeamPlayers: getScoutingSlotPlayerCount(myTeam.slots),
  };
}
async function buildScoutingImportPreview(database = {}, options = {}) {
  return scoutingImportPreviewService.build(database, options);
}
function renderScoutingImportDiffPreview(preview = null) {
  if (!preview?.signature) {
    return "";
  }
  const quality = preview.metricQualityCounts || {};
  const safety = preview.importSafety || {};
  const manual = preview.manualStatePreserved || {};
  const manualTotal =
    (manual.savedViews || 0) +
    (manual.favorites || 0) +
    (manual.contacts || 0) +
    (manual.lists || 0) +
    (manual.targets || 0) +
    (manual.reports || 0) +
    (manual.comparePlayers || 0) +
    (manual.shadowXiPlayers || 0) +
    (manual.myTeamPlayers || 0);
  return `
    <div class="scouting-import-diff-preview">
      <div class="scouting-import-safety is-${escapeHtml(safety.tone || "neutral")}">
        <strong>${escapeHtml(safety.label || "Import preview")}</strong>
        <p>${escapeHtml(safety.detail || "Review the changed rows before commit.")}</p>
      </div>
      <div class="scouting-import-diff-grid">
        <article><span>New</span><strong>${escapeHtml(preview.newRows || 0)}</strong></article>
        <article><span>Replace</span><strong>${escapeHtml(preview.replaceRows || 0)}</strong></article>
        <article><span>Unchanged</span><strong>${escapeHtml(preview.unchangedRows || 0)}</strong></article>
        <article><span>Deduped</span><strong>${escapeHtml(preview.duplicateRows || 0)}</strong></article>
        <article><span>Review flags</span><strong>${escapeHtml(preview.identityWarningRows || 0)}</strong></article>
        <article><span>Manual preserved</span><strong>${escapeHtml(manualTotal)}</strong></article>
      </div>
      <p>${escapeHtml(`Metric quality: ${quality.trusted || 0} trusted / ${quality.estimated || 0} estimated / ${quality.missing || 0} missing.`)}</p>
      <p>${escapeHtml(
        `Manual work stays intact: ${manual.favorites || 0} favorites, ${manual.lists || 0} lists, ${manual.contacts || 0} contacts, ${manual.targets || 0} pipeline targets, ${manual.reports || 0} reports, ${manual.shadowXiPlayers || 0} Shadow XI players and ${manual.myTeamPlayers || 0} My Team players.`
      )}</p>
      ${
        preview.identityWarnings?.length
          ? `<div class="scouting-import-risk-list">${preview.identityWarnings
              .map(
                (row) => `
                  <article>
                    <strong>${escapeHtml(`${row.labels.join(" + ")} · ${row.name || "Unknown player"}`)}</strong>
                    <p>${escapeHtml(row.detail || "Review identity before commit.")}</p>
                    <span>${escapeHtml(`${row.team || "No club"} · ${row.league || "No league"} · ${row.season || "No season"}`)}</span>
                  </article>
                `
              )
              .join("")}</div>`
          : ""
      }
      ${
        preview.duplicateSamples?.length
          ? `<div class="scouting-import-risk-list is-muted">${preview.duplicateSamples
              .map(
                (row) => `
                  <article>
                    <strong>${escapeHtml(`Deduped · ${row.name || "Unknown player"}`)}</strong>
                    <p>${escapeHtml(`Kept strongest row by metric coverage/minutes. Minutes kept: ${row.keptMinutes || 0}; dropped: ${row.droppedMinutes || 0}.`)}</p>
                    <span>${escapeHtml(`${row.team || "No club"} · ${row.league || "No league"} · ${row.season || "No season"}`)}</span>
                  </article>
                `
              )
              .join("")}</div>`
          : ""
      }
      ${
        preview.samples?.length
          ? `<div class="scouting-import-diff-list">${preview.samples
              .map((row) => `<span>${escapeHtml(`${row.operation.toUpperCase()} · ${row.name} · ${row.team || "No club"} · ${row.league || "No league"} · ${row.season || "No season"}`)}</span>`)
              .join("")}</div>`
          : `<p>${escapeHtml("No changed rows in this preview.")}</p>`
      }
    </div>
  `;
}
async function buildScoutingImportedDatabase(draft = scoutingImportDraft, options = {}) {
  return scoutingImportDatabaseBuilder.build(draft, options);
}
function setScoutingDatasetImportFailure(reason = "Scouting dataset import failed.", options = {}) {
  const message = normalizeScoutingText(reason, 400) || "Scouting dataset import failed.";
  const blocked = options.blocked === true;
  scoutingImportDraft = {
    ...(scoutingImportDraft || {}),
    status: blocked ? "blocked" : "error",
    databaseStored: false,
    databaseUploadError: message,
    databaseUploadStatus: blocked ? "Validation stopped publication" : "Import stopped safely",
    serverValidation: options.serverValidation || scoutingImportDraft?.serverValidation || null,
    lastUploadSummary: {
      ...(scoutingImportDraft?.lastUploadSummary || {}),
      status: blocked ? "blocked" : "failed",
      databaseStored: false,
      updatedAt: new Date().toISOString(),
      databaseUploadError: message,
    },
  };
  setScoutingImportLastUploadSummary(scoutingImportDraft.lastUploadSummary);
  renderScoutingWorkspace({ preserveFocus: true });
}
function finishScoutingDatasetImport(database = {}, result = {}) {
  delete window.__footballScienceImportedScoutingDatabase;
  delete window.__footballScienceScoutingDatabase;
  scoutingImportedDatabaseLoaded = true;
  try {
    window.localStorage?.removeItem(scoutingImportedDatabaseStorageKey);
  } catch {}
  scoutingDatabaseCapabilityService.invalidate();
  scoutingDatabaseCapabilitySnapshot = null;
  scoutingDatabaseOptionCache = null;
  clearScoutingDatabaseLoadState();
  resetScoutingComputedCaches();
  const versionId = result.datasetVersionId || scoutingImportDraft?.datasetVersionId || "";
  scoutingImportOperationController = null;
  scoutingImportDraft = {
    ...(scoutingImportDraft || {}),
    status: "imported",
    databaseStored: true,
    databaseUploadStatus: result.alreadyActive ? "This dataset version is already active" : "Scouting database version is active",
    databaseUploadError: "",
    datasetVersionId: versionId,
    sourceFile: null,
    sheets: [],
    preparedDatabase: null,
    importProgress: null,
    importedCount: database.records?.length || 0,
    metricCount: database.metrics?.length || 0,
    lastUploadSummary: {
      ...(scoutingImportDraft?.lastUploadSummary || {}),
      status: "published",
      databaseStored: true,
      batchId: result.importBatchId || scoutingImportDraft?.databaseImportBatchId || "",
      datasetVersionId: versionId,
      rowCount: database.records?.length || 0,
      metricCount: database.metrics?.length || 0,
      updatedAt: new Date().toISOString(),
    },
  };
  setScoutingImportLastUploadSummary(scoutingImportDraft.lastUploadSummary);
  void loadScoutingImportHistory();
  queueScoutingDatabaseLoad(renderScoutingLoadedDatabaseSurface);
  renderScoutingWorkspace({ preserveFocus: true });
}
async function applyScoutingImportDraft() {
  if (!canAdministerScoutingData()) {
    return;
  }
  const operationController = scoutingImportOperationController?.signal.aborted
    ? new AbortController()
    : scoutingImportOperationController || new AbortController();
  scoutingImportOperationController = operationController;
  const draftAtStart = scoutingImportDraft;
  if (!draftAtStart) return;
  const alreadyPrepared = Boolean(
    draftAtStart.preparedDatabase?.importSignature &&
    draftAtStart.preparedDatabase.importSignature === draftAtStart.importPreview?.signature
  );
  if (!alreadyPrepared) {
    scoutingImportDraft = {
      ...draftAtStart,
      status: "preparing",
      databaseUploadStatus: "Analyzing player rows without blocking the workspace",
      databaseUploadError: "",
      importProgress: { phase: "preparing", label: "Analyzing player rows", completed: 0, total: 0 },
    };
    renderScoutingWorkspace({ preserveFocus: true });
  }
  let database = null;
  try {
    const preparePerf = startScoutingPerformance("import.prepare", { fileName: draftAtStart.fileName });
    database = await buildScoutingImportedDatabase(
      { ...draftAtStart, status: alreadyPrepared ? draftAtStart.status : "preparing" },
      {
        signal: operationController.signal,
        onProgress: ({ completed, total }) => updateScoutingImportProgress({
          phase: "preparing",
          label: "Analyzing player rows",
          completed,
          total,
        }),
      }
    );
    preparePerf.end({ rows: database?.records?.length || 0, metrics: database?.metrics?.length || 0 });
  } catch (error) {
    if (error?.name === "AbortError" || operationController.signal.aborted) return;
    setScoutingDatasetImportFailure(error?.message || "Scouting import preview could not be prepared.");
    return;
  }
  if (
    operationController.signal.aborted ||
    scoutingImportDraft?.fileName !== draftAtStart.fileName ||
    scoutingImportDraft?.selectedSheet !== draftAtStart.selectedSheet
  ) {
    return;
  }
  if (!database?.records?.length) {
    const failedSummary = {
      status: "failed",
      fileName: scoutingImportDraft?.fileName || "Uploaded file",
      sourceSystem: scoutingImportDraft?.sourceSystem || getScoutingImportSourceSystem(),
      sourceTypeLabel: scoutingImportDraft?.sourceTypeLabel || "",
      rowCount: 0,
      metricCount: 0,
      season: scoutingImportDraft?.seasonOverride || "",
      startedAt: scoutingImportDraft?.startedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      databaseStored: false,
      databaseUploadError: "No importable player rows found. Check column mapping.",
    };
    scoutingImportDraft = {
      ...(scoutingImportDraft || {}),
      status: "error",
      error: "No importable player rows found. Check column mapping.",
      lastUploadSummary: failedSummary,
    };
    setScoutingImportLastUploadSummary(failedSummary);
    renderScoutingWorkspace({ preserveFocus: true });
    return;
  }
  updateScoutingImportProgress({
    phase: "previewing",
    label: "Comparing database changes",
    completed: 0,
    total: database.records.length,
  });
  const previewPerf = startScoutingPerformance("import.preview", { rows: database.records.length });
  let preview;
  try {
    preview = await buildScoutingImportPreview(database, {
      signal: operationController.signal,
      onProgress: ({ completed, total }) => {
        if (operationController.signal.aborted) return;
        updateScoutingImportProgress({
          phase: "previewing",
          label: "Comparing database changes",
          completed,
          total,
        });
      },
    });
    previewPerf.end({ newRows: preview.newRows, replaceRows: preview.replaceRows, unchangedRows: preview.unchangedRows });
  } catch (error) {
    if (error?.name === "AbortError" || operationController.signal.aborted) {
      previewPerf.end({ status: "cancelled" });
      return;
    }
    previewPerf.end({ status: "failed" });
    setScoutingDatasetImportFailure(error?.message || "Scouting import preview could not be prepared.");
    return;
  }
  const previewAccepted = scoutingImportDraft?.importPreview?.signature === database.importSignature;
  if (!previewAccepted) {
    scoutingImportDraft = {
      ...(scoutingImportDraft || {}),
      status: "ready",
      importPreview: preview,
      preparedDatabase: database,
      importProgress: null,
      databaseUploadStatus: "Preview ready. Review new, replaced, unchanged and flagged rows before publishing.",
      databaseUploadError: "",
      importedCount: database.records.length,
      metricCount: database.metrics.length,
    };
    renderScoutingWorkspace({ preserveFocus: true });
    return;
  }
  if (preview.criticalIdentityRows > 0 && scoutingImportDraft?.criticalImportOverrideSignature !== database.importSignature) {
    scoutingImportDraft = {
      ...(scoutingImportDraft || {}),
      status: "ready",
      importPreview: preview,
      preparedDatabase: database,
      criticalImportOverrideSignature: database.importSignature,
      databaseUploadStatus: "Critical identity review required. Check the flagged rows, then press commit again if this import is intentional.",
      databaseUploadError: "",
      importedCount: database.records.length,
      metricCount: database.metrics.length,
    };
    renderScoutingWorkspace({ preserveFocus: true });
    return;
  }
  const validatedVersionId = normalizeScoutingText(scoutingImportDraft?.datasetVersionId, 80);
  const serverValidationAccepted =
    scoutingImportDraft?.status === "validated" &&
    scoutingImportDraft?.serverValidation?.signature === database.importSignature &&
    validatedVersionId;
  if (serverValidationAccepted) {
    const importSignature = database.importSignature;
    scoutingImportDraft = {
      ...scoutingImportDraft,
      status: "publishing",
      databaseUploadStatus: "Activating validated database version",
      databaseUploadError: "",
    };
    renderScoutingWorkspace({ preserveFocus: true });
    void publishScoutingDatasetVersion(validatedVersionId, { signal: operationController.signal })
      .then((result) => {
        if (operationController.signal.aborted || scoutingImportDraft?.importPreview?.signature !== importSignature) return;
        if (!result?.ok) {
          setScoutingDatasetImportFailure(result?.reason || "Scouting dataset could not be published.");
          return;
        }
        finishScoutingDatasetImport(database, result);
      })
      .catch((error) => {
        if (error?.name === "AbortError" || operationController.signal.aborted) return;
        setScoutingDatasetImportFailure(error?.message);
      });
    return;
  }
  scoutingImportDraft = {
    ...scoutingImportDraft,
    status: "staging",
    databaseStored: false,
    databaseUploadStatus: "Preparing immutable source and staged dataset",
    databaseUploadError: "",
    serverValidation: null,
    lastUploadSummary: {
      status: "staging",
      fileName: database.fileName || "Uploaded file",
      sourceSystem: scoutingImportDraft?.sourceSystem || getScoutingImportSourceSystem(),
      sourceTypeLabel: scoutingImportDraft?.sourceTypeLabel || "",
      rowCount: database.records.length,
      metricCount: database.metrics.length,
      season: scoutingImportDraft?.seasonOverride || "",
      startedAt: new Date().toISOString(),
      batchId: "",
      databaseStored: false,
      importPreview: preview,
    },
    importedCount: database.records.length,
    metricCount: database.metrics.length,
  };
  const importSignature = database.importSignature;
  setScoutingImportLastUploadSummary(scoutingImportDraft.lastUploadSummary);
  void stageScoutingExcelImport(database, { signal: operationController.signal }).then((result) => {
    if (operationController.signal.aborted || scoutingImportDraft?.importPreview?.signature !== importSignature) return;
    if (result?.alreadyActive) {
      finishScoutingDatasetImport(database, result);
      return;
    }
    if (!result?.ok) {
      const serverValidation = result?.validation || result?.checks
        ? {
            signature: database.importSignature,
            summary: result.validation || {},
            checks: result.checks || [],
          }
        : null;
      setScoutingDatasetImportFailure(result?.reason, {
        blocked: result?.status === "blocked",
        serverValidation,
      });
      return;
    }
    const versionId = normalizeScoutingText(result.version?.id, 80);
    scoutingImportDraft = {
      ...(scoutingImportDraft || {}),
      status: "validated",
      databaseStored: false,
      databaseUploadStatus: "Validation passed. Review the checks, then publish this version.",
      databaseUploadError: "",
      datasetVersionId: versionId,
      databaseImportBatchId: result.version?.importBatchId || "",
      sourceArtifact: result.artifact || null,
      serverValidation: {
        signature: database.importSignature,
        summary: result.validation || {},
        checks: result.checks || [],
      },
      importedCount: database.records.length,
      metricCount: database.metrics.length,
      lastUploadSummary: {
        ...(scoutingImportDraft.lastUploadSummary || {}),
        status: "validated",
        databaseStored: false,
        batchId: result.version?.importBatchId || "",
        datasetVersionId: versionId,
        rowCount: database.records.length,
        updatedAt: new Date().toISOString(),
      },
    };
    setScoutingImportLastUploadSummary(scoutingImportDraft.lastUploadSummary);
    void loadScoutingImportHistory();
    renderScoutingWorkspace({ preserveFocus: true });
  }).catch((error) => {
    if (error?.name === "AbortError" || operationController.signal.aborted) return;
    setScoutingDatasetImportFailure(error?.message || "Scouting dataset staging failed.");
  });
  renderScoutingWorkspace();
}
function clearScoutingImportedDatabase() {
  if (!canAdministerScoutingData()) {
    return;
  }
  delete window.__footballScienceImportedScoutingDatabase;
  scoutingImportOperationController?.abort();
  scoutingImportOperationController = null;
  scoutingImportParserClient.cancel();
  scoutingImportedDatabaseLoaded = true;
  scoutingDatabaseOptionCache = null;
  resetScoutingComputedCaches();
  try {
    window.localStorage?.removeItem(scoutingImportedDatabaseStorageKey);
  } catch {}
  scoutingImportDraft = null;
  renderScoutingWorkspace();
}
function refreshScoutingAfterWorkerRecordHydration() {
  if (!ui.scoutingWorkspace) {
    return;
  }
  const state = ensureScoutingState();
  if (state.selectedRecordId && ui.scoutingWorkspace.querySelector("[data-scouting-profile-modal]")) {
    renderScoutingProfileModalIntoDom(state.selectedRecordId);
    return;
  }
  if (state.activeTab === "database") {
    if (ui.scoutingWorkspace.querySelector("[data-scouting-compare-set]")) {
      renderScoutingCompareSetPanelIntoDom();
    }
    return;
  }
  const updated = rerenderScoutingActiveContent({ preserveFocus: true });
  if (!updated) {
    renderScoutingWorkspace({ preserveFocus: true });
  }
}
function processScoutingWorkerRecordHydrationQueue() {
  scoutingWorkerRecordHydrationTimer = 0;
  if (!isScoutingWorkerDatabaseActive() || !scoutingWorkerRecordHydrationQueue.size) {
    return;
  }
  const ids = Array.from(scoutingWorkerRecordHydrationQueue).slice(0, 80);
  ids.forEach((id) => {
    scoutingWorkerRecordHydrationQueue.delete(id);
    scoutingWorkerRecordHydrationInFlight.add(id);
  });
  requestScoutingDatabaseWorkerRecords(ids)
    .then((records) => {
      if (records.length) {
        rememberScoutingDatabaseRecords({
          source: "worker-record-hydration",
          importedAt: getScoutingDatabase()?.importedAt || "",
          records,
        });
        refreshScoutingAfterWorkerRecordHydration();
      }
    })
    .catch(() => {})
    .finally(() => {
      ids.forEach((id) => scoutingWorkerRecordHydrationInFlight.delete(id));
      if (scoutingWorkerRecordHydrationQueue.size) {
        window.clearTimeout(scoutingWorkerRecordHydrationTimer);
        scoutingWorkerRecordHydrationTimer = window.setTimeout(processScoutingWorkerRecordHydrationQueue, 0);
      }
    });
}
function queueScoutingWorkerRecordHydration(recordIds = []) {
  if (!isScoutingWorkerDatabaseActive()) {
    return;
  }
  const ids = normalizeScoutingRecordIds(recordIds).filter((id) => {
    if (!id || scoutingWorkerRecordHydrationInFlight.has(id) || scoutingWorkerRecordHydrationQueue.has(id)) {
      return false;
    }
    return !scoutingRecordIdLookupCache.has(id) && !scoutingKnownRecordLookupCache.has(id);
  });
  if (!ids.length) {
    return;
  }
  ids.forEach((id) => scoutingWorkerRecordHydrationQueue.add(id));
  window.clearTimeout(scoutingWorkerRecordHydrationTimer);
  scoutingWorkerRecordHydrationTimer = window.setTimeout(processScoutingWorkerRecordHydrationQueue, 0);
}
function getScoutingRecordById(recordId) {
  ensureScoutingRecordLookupsReady();
  const id = normalizeScoutingText(recordId, 160);
  const record = scoutingApiProfileService.getCacheEntry(id)?.profile?.record
    || scoutingRecordIdLookupCache.get(id) || scoutingKnownRecordLookupCache.get(id)
    || scoutingComparisonActions?.getCachedRecordById(id);
  if (record) {
    return record;
  }
  queueScoutingWorkerRecordHydration([id]);
  return getScoutingSnapshotFallbackRecord(id) || null;
}
function rememberScoutingDatabaseRecords(database = {}) {
  const records = Array.isArray(database.records) ? database.records : [];
  if (!records.length) {
    return;
  }
  const firstId = normalizeScoutingText(records[0]?.[scoutingRecordIndex.id], 160);
  const lastId = normalizeScoutingText(records[records.length - 1]?.[scoutingRecordIndex.id], 160);
  const fingerprint = [
    normalizeScoutingText(database.source, 40),
    normalizeScoutingText(database.importedAt, 60),
    records.length,
    firstId,
    lastId,
  ].join("|");
  if (fingerprint && fingerprint === scoutingKnownRecordLookupFingerprint) {
    return;
  }
  for (const record of records) {
    const id = getScoutingRecordId(record);
    if (id) {
      scoutingKnownRecordLookupCache.set(id, record);
    }
  }
  scoutingKnownRecordLookupFingerprint = fingerprint;
}
function getScoutingRecordsForPlayer(record) {
  const profile = scoutingApiProfileService.getCacheEntry(getScoutingRecordId(record))?.profile;
  if (Array.isArray(profile?.seasons) && profile.seasons.length && getScoutingRecordSourceTrace(profile.record).versionedBenchmarks) {
    return profile.seasons;
  }
  ensureScoutingRecordLookupsReady();
  const mergedSeasonRecords = getScoutingRecordMergedSeasonRecords(record);
  if (mergedSeasonRecords.length) {
    return mergedSeasonRecords.filter((candidate) => areScoutingRecordsLikelySamePerson(record, candidate));
  }
  for (const key of getScoutingRecordPersonLookupKeys(record)) {
    const personRecords = scoutingRecordPersonLookupCache.get(key);
    if (personRecords?.length) {
      return personRecords.filter((candidate) => areScoutingRecordsLikelySamePerson(record, candidate));
    }
  }
  const name = getScoutingRecordName(record).toLowerCase();
  if (!name) {
    return [];
  }
  const directRecords = (scoutingRecordNameLookupCache.get(name) || [])
    .filter((candidate) => areScoutingRecordsLikelySamePerson(record, candidate))
    .slice();
  if (directRecords.length) {
    return directRecords;
  }
  return Array.from(scoutingRecordIdLookupCache.values())
    .filter((candidate) => areScoutingRecordsLikelySamePerson(record, candidate))
    .sort((a, b) => getScoutingRecordSeasonYearValue(b) - getScoutingRecordSeasonYearValue(a) || getScoutingRecordMinutes(b) - getScoutingRecordMinutes(a));
}
function getScoutingTargets(state = ensureScoutingState()) {
  return Array.isArray(state.targets) ? state.targets : [];
}
function getScoutingOppositionTeamOptions() {
  const database = getScoutingDatabase();
  if (!database) {
    return [];
  }
  const teams = new Set();
  for (const record of database.records || []) {
    const team = getScoutingRecordTeam(record);
    if (team) {
      teams.add(team);
    }
  }
  return [...teams].sort((a, b) => a.localeCompare(b));
}
function getScoutingOppositionSeasonOptions(team) {
  const database = getScoutingDatabase();
  if (!database) {
    return ["all"];
  }
  const normalizedTeam = normalizeScoutingText(team, 80);
  const seasons = new Set(["all"]);
  for (const record of database.records || []) {
    if (normalizedTeam && getScoutingRecordTeam(record) !== normalizedTeam) {
      continue;
    }
    const season = getScoutingRecordSeason(record);
    if (season) {
      seasons.add(season);
    }
  }
  return [...seasons].sort((a, b) => String(b).localeCompare(String(a)));
}
function getScoutingOppositionContext() {
  const teamOptions = getScoutingOppositionTeamOptions();
  const selectedTeam = teamOptions.includes(normalizeScoutingText(scoutingOppositionFilters.team, 80))
    ? normalizeScoutingText(scoutingOppositionFilters.team, 80)
    : "";
  const seasonOptions = getScoutingOppositionSeasonOptions(selectedTeam);
  const normalizedSeason = normalizeScoutingText(scoutingOppositionFilters.season, 40) || "all";
  const selectedSeason = seasonOptions.includes(normalizedSeason) ? normalizedSeason : "all";
  const minMinutes = Number(scoutingOppositionFilters.minMinutes);
  return {
    teamOptions,
    seasonOptions,
    selectedTeam,
    selectedSeason: selectedSeason || "all",
    minMinutes: Number.isFinite(minMinutes) && minMinutes >= 0 ? Math.max(0, Math.floor(minMinutes)) : 450,
  };
}
function setScoutingOppositionFilters(patch = {}) {
  const teamOptions = getScoutingOppositionTeamOptions();
  const nextTeam = teamOptions.includes(normalizeScoutingText(patch.team, 80)) ? normalizeScoutingText(patch.team, 80) : "";
  const seasonOptions = getScoutingOppositionSeasonOptions(nextTeam);
  const normalizedSeason = normalizeScoutingText(patch.season, 40);
  const nextSeason = seasonOptions.includes(normalizedSeason) ? normalizedSeason : "all";
  const min = Number(patch.minMinutes);
  scoutingOppositionFilters = {
    team: nextTeam,
    season: nextSeason,
    minMinutes: Number.isFinite(min) && min >= 0 ? Math.floor(min) : 450,
  };
  renderScoutingActiveContext({ preserveFocus: true });
}
function getScoutingOppositionTeamPlayers() {
  const context = getScoutingOppositionContext();
  const database = getScoutingDatabase();
  if (!database) {
    return [];
  }
  return (database.records || [])
    .filter((record) => {
      if (context.selectedTeam && getScoutingRecordTeam(record) !== context.selectedTeam) {
        return false;
      }
      if (context.selectedSeason !== "all" && getScoutingRecordSeason(record) !== context.selectedSeason) {
        return false;
      }
      return getScoutingRecordMinutes(record) >= context.minMinutes;
    })
    .sort((a, b) => (getScoutingRoleFitScore(b) || 0) - (getScoutingRoleFitScore(a) || 0));
}
function getScoutingOppositionThreatRows(records, metricLabels, fallbackLabel = "Role fit", limit = 4) {
  const metricId = getScoutingMetricIdByLabels(metricLabels);
  const fallbackMetricId = fallbackLabel === "Role fit" ? "minutes" : "";
  const finalMetricId = metricId || getScoutingMetric(fallbackMetricId)?.id || "";
  return records
    .map((record) => {
      const roleFit = getScoutingRoleFitScore(record);
      const percentile = finalMetricId ? getScoutingPercentile(record, finalMetricId) : null;
      const score = Number.isFinite(percentile) ? percentile : Number.isFinite(roleFit) ? roleFit : null;
      const metric = getScoutingMetric(finalMetricId);
      return score === null
        ? null
        : { record, score, metricLabel: metric?.label || fallbackLabel };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
function getScoutingOppositionMatchupRows(records, slotId, limit = 3) {
  const slot = getScoutingSlotById(slotId);
  if (!slot) {
    return [];
  }
  return records
    .filter((record) => {
      const positionTokens = getScoutingPositionTokens(record);
      return positionTokens.includes(slot.position) || positionTokens.includes(slot.label);
    })
    .map((record) => {
      const fit = getScoutingRoleFitScore(record);
      return Number.isFinite(fit) ? { record, fit } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.fit - a.fit)
    .slice(0, limit);
}
function getScoutingOppositionSummaryText() {
  const context = getScoutingOppositionContext();
  const players = getScoutingOppositionTeamPlayers();
  if (!players.length) {
    return `No opposition pool found for ${context.selectedTeam || "all teams"}${context.selectedSeason === "all" ? "" : ` (${context.selectedSeason})`}.`;
  }
  const attackRow = getScoutingOppositionThreatRows(players, ["xG", "Goals", "Shots"], "Role fit", 1)[0];
  const duelRow = getScoutingOppositionThreatRows(players, ["Duels", "Aerial duels"], "Role fit", 1)[0];
  return `${context.selectedTeam || "All teams"}${context.selectedSeason === "all" ? "" : ` (${context.selectedSeason})`}: ${
    players.length
  } profiles · top threat ${attackRow ? getScoutingRecordName(attackRow.record) : "unavailable"} (${attackRow ? attackRow.metricLabel : "Role fit"})${duelRow ? ` · duel threat ${getScoutingRecordName(duelRow.record)}` : ""}.`;
}
function getScoutingOppositionReportText() {
  const context = getScoutingOppositionContext();
  const players = getScoutingOppositionTeamPlayers();
  const teamLabel = context.selectedTeam || "All teams";
  const seasonLabel = context.selectedSeason === "all" ? "all seasons" : context.selectedSeason;
  const attackThreats = getScoutingOppositionThreatRows(players, ["xG", "Goals", "Shots"], "Role fit", 4);
  const creatorThreats = getScoutingOppositionThreatRows(players, ["xA", "Assists", "Key passes"], "Role fit", 4);
  const aerialThreats = getScoutingOppositionThreatRows(players, ["Aerial duels won", "Aerial duels"], "Role fit", 4);
  const slotThreats = scoutingShadowSlots
    .map((slot) => ({
      slot,
      records: getScoutingOppositionMatchupRows(players, slot.id, 2),
    }))
    .filter((entry) => entry.records.length);
  return [
    `Opposition scan: ${teamLabel} (${seasonLabel})`,
    `Players screened: ${players.length} · Min minutes: ${context.minMinutes}`,
    "",
    "Attack threat:",
    attackThreats.length
      ? attackThreats.map((entry) => `- ${getScoutingRecordName(entry.record)} · ${entry.metricLabel} ${formatScoutingNumber(entry.score)}`).join("\n")
      : "- No clear attack threat in this filter.",
    "",
    "Chance creation threat:",
    creatorThreats.length
      ? creatorThreats.map((entry) => `- ${getScoutingRecordName(entry.record)} · ${entry.metricLabel} ${formatScoutingNumber(entry.score)}`).join("\n")
      : "- No clear creator threat in this filter.",
    "",
    "Aerial / set-piece threat:",
    aerialThreats.length
      ? aerialThreats.map((entry) => `- ${getScoutingRecordName(entry.record)} · ${entry.metricLabel} ${formatScoutingNumber(entry.score)}`).join("\n")
      : "- No clear aerial threat in this filter.",
    "",
    "Role matchups:",
    slotThreats.length
      ? slotThreats
          .map(
            (entry) =>
              `${entry.slot.label} (${entry.slot.position}): ${entry.records
                .map((item) => `${getScoutingRecordName(item.record)} (${formatScoutingNumber(item.fit)})`)
                .join(", ")}`
          )
          .join("\n")
      : "- No role-specific matchups in this scope.",
    "",
    "Next action: Open profiles and assign pipeline status manually after scouting visit.",
  ].join("\n");
}
function renderScoutingActiveContext(options = {}) {
  if (ui.scoutingWorkspace?.id === "analysisRoomWorkspace") {
    return renderScoutingAnalysisRoomWorkspace(options);
  }
  return renderScoutingWorkspace(options);
}
function getScoutingTargetedRecordIds(state = ensureScoutingState()) {
  return getScoutingTargets(state)
    .map((target) => getScoutingTargetRecordId(target))
    .filter(Boolean)
    .filter((value, index, values) => values.indexOf(value) === index);
}
function createScoutingListBackedTarget(recordId, sourceLabel, sourceId, state = ensureScoutingState()) {
  const id = normalizeScoutingText(recordId, 160);
  if (!id) {
    return null;
  }
  const record = getScoutingRecordById(id);
  const snapshot = getScoutingRecordSnapshot(id, state);
  const roleFit = record ? getScoutingRoleFitScore(record) : null;
  const signal = record ? getScoutingBestSignal(record) : null;
  return {
    id: `scouting-list-backed-${normalizeScoutingText(sourceId, 80)}-${id}`,
    recordId: id,
    name: record ? getScoutingRecordName(record) : snapshot?.name || "Saved list player",
    club: record ? getScoutingRecordTeam(record) : snapshot?.club || "Saved list",
    position: record ? getScoutingRecordPosition(record) : snapshot?.position || "Unknown position",
    age: record ? String(getScoutingRecordAge(record) || "") : snapshot?.age || "",
    status: "longlist",
    priority: "normal",
    fit: Number.isFinite(roleFit) ? `P${roleFit}` : snapshot?.fit || "n/a",
    notes: `From ${normalizeScoutingText(sourceLabel, 80) || "saved list"}. Activate pipeline when this becomes a real recruitment case.`,
    slotId: "",
    owner: "",
    nextAction: "Activate pipeline",
    nextActionDate: "",
    lastContact: "",
    decisionDeadline: "",
    createdAt: snapshot?.updatedAt || new Date().toISOString(),
    updatedAt: snapshot?.updatedAt || new Date().toISOString(),
    isListBacked: true,
    sourceLabel,
    sourceId,
    signalLabel: signal?.metric?.label || snapshot?.signalLabel || "",
    signalPercentile: Number.isFinite(signal?.percentile) ? String(signal.percentile) : snapshot?.signalPercentile || "",
  };
}
function getScoutingListBackedTargets(state = ensureScoutingState()) {
  const existing = new Set(getScoutingTargetedRecordIds(state));
  const rows = [];
  const seen = new Set(existing);
  const addRow = (recordId, sourceLabel, sourceId) => {
    const id = normalizeScoutingText(recordId, 160);
    if (!id || seen.has(id)) {
      return;
    }
    const target = createScoutingListBackedTarget(id, sourceLabel, sourceId, state);
    if (target) {
      rows.push(target);
      seen.add(id);
    }
  };
  normalizeScoutingRecordIds(state.favoriteRecordIds).forEach((recordId) => addRow(recordId, "Favorites", "favorites"));
  (Array.isArray(state.lists) ? state.lists : []).forEach((list) => {
    normalizeScoutingRecordIds(list.recordIds).forEach((recordId) => addRow(recordId, list.name || "Scouting list", list.id || "list"));
  });
  return rows;
}
function getScoutingPipelineTargets(state = ensureScoutingState()) {
  return [...getScoutingTargets(state), ...getScoutingListBackedTargets(state)];
}
function getScoutingComparisonCandidatesForSlot(slotId) {
  const database = getScoutingDatabase();
  const slot = getScoutingShadowSlot(slotId);
  if (!slot) {
    return [];
  }
  return (database?.records || [])
    .filter((record) => getScoutingPositionTokens(record).includes(slot.position) || getScoutingPositionTokens(record).includes(slot.label))
    .sort((a, b) => (getScoutingRoleFitScore(b) || 0) - (getScoutingRoleFitScore(a) || 0));
}
function getScoutingSlotById(slotId) {
  return getScoutingShadowSlot(slotId);
}
function createScoutingTarget(record, target = {}) {
  return getScoutingReportsActions().createTarget(record, target);
}
function saveScoutingTarget(recordId, patch = {}) {
  return getScoutingReportsActions().saveTarget(recordId, patch);
}
function updateScoutingTarget(targetId, patch = {}) {
  return getScoutingReportsActions().updateTarget(targetId, patch);
}
function removeScoutingTarget(targetId) {
  return getScoutingReportsActions().removeTarget(targetId);
}
function getScoutingReportTargetOptionMarkup() {
  const state = ensureScoutingState();
  const records = getScoutingTargets(state)
    .map((target) => findScoutingTargetById(target.id, state))
    .filter(Boolean);
  return records
    .map((target) => `<option value="${escapeHtml(target.id)}">${escapeHtml(target.name || "Unknown target")} (${escapeHtml(target.club || "No club")})</option>`)
    .join("");
}
function getScoutingRoleModel(slotId = "", slotIndex = 0) {
  const models = getScoutingRoleModels();
  const model = models.find((entry) => {
    const normalizedSlotId = normalizeScoutingText(entry.slotId, 40);
    return normalizedSlotId === normalizeScoutingText(slotId, 40);
  });
  if (model) {
    return model;
  }
  return models[slotIndex] || null;
}
function normalizeScoutingRoleModelSignal(signal = {}, fallback = {}) {
  const rawSignal = typeof signal === "string" ? { metricId: signal } : signal || {};
  const fallbackMetricId = fallback.metricId || getScoutingMetricOptions()[0]?.id || "minutes";
  const metric = getScoutingMetric(rawSignal.metricId || rawSignal.id || fallbackMetricId) || getScoutingMetric(fallbackMetricId) || getScoutingMetricOptions()[0];
  if (!metric) {
    return null;
  }
  const minPercentile = Number(rawSignal.minPercentile ?? rawSignal.threshold ?? fallback.minPercentile ?? 70);
  const weight = Number(rawSignal.weight ?? fallback.weight ?? 3);
  return {
    metricId: normalizeScoutingText(metric.id, 120),
    minPercentile: Number.isFinite(minPercentile) ? Math.max(1, Math.min(99, Math.round(minPercentile))) : 70,
    weight: Number.isFinite(weight) ? Math.max(1, Math.min(5, Math.round(weight))) : 3,
    direction: normalizeScoutingText(rawSignal.direction || fallback.direction || "higher", 20).toLowerCase() === "lower" ? "lower" : "higher",
  };
}
function getScoutingRoleModelSignals(model = {}) {
  const rawSignals = Array.isArray(model?.metrics) && model.metrics.length
    ? model.metrics
    : model?.metricId
      ? [{ metricId: model.metricId, minPercentile: model.minPercentile, weight: 3, direction: model.direction || "higher" }]
      : [{ metricId: getScoutingMetricOptions()[0]?.id || "minutes", minPercentile: model?.minPercentile || 70, weight: 3, direction: "higher" }];
  const signalsByMetric = new Map();
  rawSignals.forEach((signal) => {
    const normalized = normalizeScoutingRoleModelSignal(signal, {
      metricId: model?.metricId,
      minPercentile: model?.minPercentile,
      direction: model?.direction,
    });
    if (normalized?.metricId && !signalsByMetric.has(normalized.metricId)) {
      signalsByMetric.set(normalized.metricId, normalized);
    }
  });
  return Array.from(signalsByMetric.values());
}
function getScoutingRoleModelSignalScore(record, signal = {}) {
  const percentile = getScoutingPercentile(record, signal.metricId);
  if (!Number.isFinite(percentile)) {
    return null;
  }
  return signal.direction === "lower" ? Math.max(0, Math.min(99, 100 - percentile)) : percentile;
}
function formatScoutingRoleModelSignal(signal = {}) {
  const metric = getScoutingMetric(signal.metricId);
  return `${metric?.label || signal.metricId} · ${signal.direction === "lower" ? "lower is better" : "higher is better"} · P${formatScoutingNumber(signal.minPercentile)} · x${formatScoutingNumber(signal.weight)}`;
}
function getScoutingRoleModelMatchScore(record, model) {
  const signals = getScoutingRoleModelSignals(model);
  if (!signals.length) {
    return 0;
  }
  let weightedScore = 0;
  let totalWeight = 0;
  let coveredSignals = 0;
  signals.forEach((signal) => {
    const signalScore = getScoutingRoleModelSignalScore(record, signal);
    if (!Number.isFinite(signalScore)) {
      return;
    }
    const weight = Math.max(1, Number(signal.weight) || 1);
    const threshold = Number(signal.minPercentile) || 70;
    const adjustedScore = signalScore >= threshold ? signalScore : Math.max(0, signalScore - (threshold - signalScore) * 0.75);
    weightedScore += adjustedScore * weight;
    totalWeight += weight;
    coveredSignals += 1;
  });
  if (!totalWeight) {
    return 0;
  }
  const coverageFactor = Math.max(0.55, coveredSignals / Math.max(1, signals.length));
  return Math.round((weightedScore / totalWeight) * coverageFactor);
}
function getScoutingRoleModelCandidates(model) {
  if (!model) {
    return [];
  }
  const slot = getScoutingSlotById(model.slotId) || getScoutingSlotById(scoutingShadowSlots[0]?.id || "");
  if (!slot) {
    return [];
  }
  const signals = getScoutingRoleModelSignals(model);
  if (!signals.length) {
    return [];
  }
  return (getScoutingDatabase()?.records || [])
    .filter((record) => getScoutingPositionTokens(record).includes(slot.position) || getScoutingPositionTokens(record).includes(slot.label))
    .map((record) => {
      const signalScores = signals
        .map((signal) => ({
          signal,
          score: getScoutingRoleModelSignalScore(record, signal),
        }))
        .filter((entry) => Number.isFinite(entry.score));
      const bestSignal = signalScores.sort((a, b) => b.score - a.score)[0] || null;
      return {
        record,
        score: getScoutingRoleModelMatchScore(record, model),
        percentile: bestSignal?.score ?? null,
        bestSignal: bestSignal?.signal || null,
        fit: getScoutingRoleFitScore(record),
      };
    })
    .filter((entry) => Number.isFinite(entry.score) && entry.score > 0)
    .sort((a, b) => (b.score || 0) - (a.score || 0) || (b.fit || 0) - (a.fit || 0));
}
function createScoutingRoleModel(model = {}) {
  const now = new Date().toISOString();
  const state = ensureScoutingState();
  const modelId = normalizeScoutingText(model.id, 120);
  const existingModel = getScoutingRoleModels(state).find((entry) => normalizeScoutingText(entry.id, 120) === modelId);
  const slot = getScoutingSlotById(model.slotId) || scoutingShadowSlots[0];
  const signals = getScoutingRoleModelSignals({
    metricId: model.metricId,
    minPercentile: model.minPercentile,
    metrics: model.metrics,
  });
  const primaryMetric = getScoutingMetric(signals[0]?.metricId || model.metricId) || getScoutingMetricOptions()[0];
  const nextModel = {
    id: modelId || `scouting-role-model-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: normalizeScoutingText(model.name, 120) || "Role model",
    slotId: normalizeScoutingText(slot?.id, 40),
    metricId: normalizeScoutingText(primaryMetric?.id, 120) || "minutes",
    minPercentile: Number.isFinite(Number(model.minPercentile)) ? Math.max(1, Math.min(99, Math.round(Number(model.minPercentile)))) : signals[0]?.minPercentile || 70,
    metrics: signals,
    searchIntent: normalizeScoutingText(model.searchIntent, 500),
    notes: normalizeScoutingText(model.notes, 900),
    createdAt: existingModel?.createdAt || now,
    updatedAt: now,
  };
  state.roleModels = [nextModel, ...getScoutingRoleModels(state).filter((entry) => entry.name).filter((entry) => entry.id !== nextModel.id)];
  if (scoutingRoleModelBuilderOpen) {
    scoutingRoleModelEditId = nextModel.id;
  }
  writeScoutingState();
  renderScoutingWorkspace();
  return nextModel.id;
}
function removeScoutingRoleModel(roleModelId) {
  const state = ensureScoutingState();
  const id = normalizeScoutingText(roleModelId, 120);
  if (!id) {
    return;
  }
  const nextRoleModels = getScoutingRoleModels(state).filter((entry) => normalizeScoutingText(entry.id, 120) !== id);
  if (nextRoleModels.length === getScoutingRoleModels(state).length) {
    return;
  }
  state.roleModels = nextRoleModels;
  if (scoutingRoleModelEditId === id) {
    scoutingRoleModelEditId = "";
  }
  writeScoutingState();
  renderScoutingWorkspace();
}
function createScoutingReportFromForm(title, type, targetId, summary) {
  return getScoutingReportsActions().createReportFromForm(title, type, targetId, summary);
}
function deleteScoutingReport(reportId) {
  return getScoutingReportsActions().deleteReport(reportId);
}
function getScoutingMetricValuesForGroup(metricId, positionGroup) {
  const metric = getScoutingMetric(metricId);
  if (!metric) {
    return [];
  }
  const cacheKey = `${positionGroup}:${metricId}`;
  if (scoutingPercentileCache.has(cacheKey)) {
    return scoutingPercentileCache.get(cacheKey);
  }
  const values = (getScoutingDatabase()?.records || [])
    .filter((record) => getScoutingPositionGroup(record) === positionGroup && getScoutingRecordMinutes(record) >= 450)
    .map((record) => getScoutingMetricValue(record, metricId))
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);
  scoutingPercentileCache.set(cacheKey, values);
  return values;
}
function getScoutingBenchmarkModeOptions() {
  return [
    { value: "position", label: "Same position group" },
    { value: "league-position", label: "Same league + position" },
    { value: "season-position", label: "Same season + position" },
    { value: "league-season-position", label: "Same league/season + position" },
    { value: "age-position", label: "Same age band + position" },
    { value: "all", label: "All players" },
  ];
}
function normalizeScoutingBenchmarkMode(value = "") {
  const normalized = normalizeScoutingText(value, 40) || "position";
  return getScoutingBenchmarkModeOptions().some((option) => option.value === normalized) ? normalized : "position";
}
function getScoutingActiveBenchmarkMode() {
  try {
    return normalizeScoutingBenchmarkMode(ensureScoutingState()?.databaseFilters?.benchmarkMode);
  } catch {
    return "position";
  }
}
function getScoutingBenchmarkAgeBand(record) {
  const age = getScoutingRecordAge(record);
  if (!Number.isFinite(age)) {
    return "unknown";
  }
  if (age <= 20) {
    return "u20";
  }
  if (age <= 23) {
    return "u23";
  }
  if (age <= 27) {
    return "prime";
  }
  return "senior";
}
function getScoutingBenchmarkValues(metricId, record, benchmarkMode = getScoutingActiveBenchmarkMode()) {
  const metric = getScoutingMetric(metricId);
  if (!metric || !record) {
    return [];
  }
  const normalizedMode = normalizeScoutingBenchmarkMode(benchmarkMode);
  const group = getScoutingPositionGroup(record);
  const league = getScoutingRecordLeague(record);
  const season = getScoutingRecordSeason(record);
  const ageBand = getScoutingBenchmarkAgeBand(record);
  const cacheParts = ["benchmark", normalizedMode, metricId];
  if (normalizedMode !== "all") {
    cacheParts.push(group);
  }
  if (normalizedMode === "league-position" || normalizedMode === "league-season-position") {
    cacheParts.push(league);
  }
  if (normalizedMode === "season-position" || normalizedMode === "league-season-position") {
    cacheParts.push(season);
  }
  if (normalizedMode === "age-position") {
    cacheParts.push(ageBand);
  }
  const cacheKey = cacheParts.join(":");
  if (scoutingPercentileCache.has(cacheKey)) {
    return scoutingPercentileCache.get(cacheKey);
  }
  const values = (getScoutingDatabase()?.records || [])
    .filter((candidate) => {
      if (getScoutingRecordMinutes(candidate) < 450) {
        return false;
      }
      if (normalizedMode !== "all" && getScoutingPositionGroup(candidate) !== group) {
        return false;
      }
      if ((normalizedMode === "league-position" || normalizedMode === "league-season-position") && getScoutingRecordLeague(candidate) !== league) {
        return false;
      }
      if ((normalizedMode === "season-position" || normalizedMode === "league-season-position") && getScoutingRecordSeason(candidate) !== season) {
        return false;
      }
      if (normalizedMode === "age-position" && getScoutingBenchmarkAgeBand(candidate) !== ageBand) {
        return false;
      }
      return true;
    })
    .map((candidate) => getScoutingMetricValue(candidate, metricId))
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);
  scoutingPercentileCache.set(cacheKey, values);
  return values;
}
function getScoutingRawPercentile(record, metricId, benchmarkMode = getScoutingActiveBenchmarkMode()) {
  const value = getScoutingMetricValue(record, metricId);
  const metric = getScoutingMetric(metricId);
  if (!Number.isFinite(value) || !metric) {
    return null;
  }
  const server = readScoutingVersionedBenchmark(getScoutingRecordSourceTrace(record), metricId, benchmarkMode);
  if (server || isScoutingApiDatabaseActive()) {
    return Number.isFinite(server?.rank) ? Math.max(1, Math.min(99, server.rank)) : null;
  }
  const values = getScoutingBenchmarkValues(metricId, record, benchmarkMode);
  if (values.length < 2) {
    return 50;
  }
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (values[middle] <= value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return Math.max(1, Math.min(99, Math.round((low / values.length) * 100)));
}
function getScoutingBenchmarkPercentile(record, metricId, benchmarkMode = getScoutingActiveBenchmarkMode(), desiredDirection = "metric") {
  const metric = getScoutingMetric(metricId);
  const direction = normalizeScoutingText(desiredDirection, 20).toLowerCase() === "metric"
    ? normalizeScoutingText(metric?.direction || "higher", 20).toLowerCase()
    : normalizeScoutingText(desiredDirection, 20).toLowerCase();
  const rawPercentile = getScoutingRawPercentile(record, metricId, benchmarkMode);
  if (!Number.isFinite(rawPercentile)) {
    return null;
  }
  return direction === "lower" ? Math.max(1, Math.min(99, 101 - rawPercentile)) : rawPercentile;
}
function getScoutingBenchmarkSampleSize(record, metricId, benchmarkMode = getScoutingActiveBenchmarkMode()) {
  const server = readScoutingVersionedBenchmark(getScoutingRecordSourceTrace(record), metricId, benchmarkMode);
  if (server || isScoutingApiDatabaseActive()) return server?.sample || 0;
  return getScoutingBenchmarkValues(metricId, record, benchmarkMode).length;
}
function getScoutingCalibratedPercentile(record, metricId, desiredDirection = "metric", benchmarkMode = getScoutingActiveBenchmarkMode()) {
  const normalizedMode = normalizeScoutingBenchmarkMode(benchmarkMode);
  const metricFactor =
    typeof getScoutingLeagueQualityFactorForMetric === "function"
      ? getScoutingLeagueQualityFactorForMetric(record, metricId, normalizedMode)
      : getScoutingLeagueQualityFactor(getScoutingRecordLeague(record));
  const broadPercentile = getScoutingBenchmarkPercentile(record, metricId, "position", desiredDirection);
  const localModes = normalizedMode === "position"
    ? ["league-season-position", "league-position", "season-position"]
    : [normalizedMode, "league-season-position", "league-position", "season-position"];
  const localCandidate = localModes
    .map((mode) => ({
      mode,
      sample: getScoutingBenchmarkSampleSize(record, metricId, mode),
      percentile: getScoutingBenchmarkPercentile(record, metricId, mode, desiredDirection),
    }))
    .find((candidate) => Number.isFinite(candidate.percentile) && candidate.sample >= (candidate.mode === "league-season-position" ? 8 : 12));
  if (!localCandidate) {
    return applyScoutingLeagueQualityDampening(broadPercentile, record, metricFactor);
  }
  const sampleWeight = Math.max(0.28, Math.min(0.76, (localCandidate.sample - 6) / 30));
  const blended = Number.isFinite(broadPercentile)
    ? localCandidate.percentile * sampleWeight + broadPercentile * (1 - sampleWeight)
    : localCandidate.percentile;
  return applyScoutingLeagueQualityDampening(blended, record, metricFactor);
}
function getScoutingDirectionalPercentile(record, metricId, desiredDirection = "higher", benchmarkMode = getScoutingActiveBenchmarkMode()) {
  const direction = normalizeScoutingText(desiredDirection, 20).toLowerCase();
  return getScoutingCalibratedPercentile(record, metricId, direction || "higher", benchmarkMode);
}
function getScoutingTemplatePercentile(record, item, benchmarkMode = getScoutingActiveBenchmarkMode()) {
  return getScoutingDirectionalPercentile(record, item?.metricId, item?.direction || item?.desiredDirection || "higher", benchmarkMode);
}
function getScoutingPercentile(record, metricId) {
  const value = getScoutingMetricValue(record, metricId);
  const metric = getScoutingMetric(metricId);
  if (!Number.isFinite(value) || !metric) {
    return null;
  }
  const server = readScoutingVersionedBenchmark(getScoutingRecordSourceTrace(record), metricId, "position");
  if (server || isScoutingApiDatabaseActive()) {
    if (!Number.isFinite(server?.rank)) return null;
    if (server.sample === 1) return 50;
    return Math.max(1, Math.min(99, metric.direction === "lower" ? 101 - server.rank : server.rank));
  }
  const values = getScoutingMetricValuesForGroup(metricId, getScoutingPositionGroup(record));
  if (values.length < 2) {
    return 50;
  }
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (values[middle] <= value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  let percentile = Math.round((low / values.length) * 100);
  if (metric.direction === "lower") {
    percentile = 101 - percentile;
  }
  return Math.max(1, Math.min(99, percentile));
}
function getScoutingComparisonPercentile(record, metricId) {
  const trace = getScoutingRecordSourceTrace(record);
  if (!trace.versionedBenchmarks && (scoutingDatabaseCapabilityService.getCached()?.ready || !getScoutingDatabase())) return null;
  return getScoutingPercentile(record, metricId);
}
function getScoutingRoleSignalProfile(profile = {}, record = null) {
  const profileGroups = Array.isArray(profile?.groups) ? profile.groups : ["OTHER"];
  const recordGroup = getScoutingPositionGroup(record);
  const group = profileGroups.includes(recordGroup) ? recordGroup : profileGroups[0] || "OTHER";
  return scoutingRoleScoringProfiles[group] || scoutingRoleScoringProfiles.OTHER;
}
function getScoutingRoleSignalAxis(profile = {}, item = {}, index = 0, record = null) {
  if (typeof index === "object" && index !== null && !Array.isArray(index) && record === null) {
    record = index;
    index = 0;
  }
  const signalProfile = getScoutingRoleSignalProfile(profile, record);
  const metricId = getScoutingMetricIdByLabels(item.labels || []);
  if (!metricId) {
    return null;
  }
  const direct = signalProfile?.axes?.find((axis) => axis.metricId === metricId);
  if (direct) {
    return direct;
  }
  const fallbackByMetricText = signalProfile?.axes?.find((axis) => normalizeScoutingText(axis.metricId, 120) === normalizeScoutingText(metricId, 120));
  if (fallbackByMetricText) {
    return fallbackByMetricText;
  }
  if (Array.isArray(signalProfile?.axes)) {
    return signalProfile.axes[index % signalProfile.axes.length] || null;
  }
  return null;
}
function getScoutingRoleSpiderProfiles() {
  return [...scoutingRoleSpiderProfiles, ...scoutingAdditionalRoleSpiderProfiles];
}
function getScoutingRoleProfileById(profileId) {
  const id = normalizeScoutingText(profileId, 120);
  return getScoutingRoleSpiderProfiles().find((profile) => profile.id === id) || null;
}
function getScoutingRoleCategoryGroup(roleProfileId = "") {
  return scoutingRoleCategoryById[normalizeScoutingText(roleProfileId, 120)] || "";
}
function getScoutingRoleAxisWeight(profile = {}, item = {}, index = 0, record = null) {
  if (typeof index === "object" && index !== null && !Array.isArray(index) && record === null) {
    record = index;
    index = 0;
  }
  const roleAxis = getScoutingRoleSignalAxis(profile, item, index, record);
  if (roleAxis?.weight && Number.isFinite(Number(roleAxis.weight))) {
    return Math.max(0.45, Math.min(1.85, Number(roleAxis.weight)));
  }
  const explicitWeight = Number(item.weight);
  if (Number.isFinite(explicitWeight) && explicitWeight > 0) {
    return Math.max(0.45, Math.min(1.85, explicitWeight));
  }
  const baseWeights = [1.34, 1.22, 1.08, 0.96, 0.86, 0.78, 0.72];
  const haystack = normalizeScoutingMetricAlias(
    [profile.id, profile.label, item.label, ...(Array.isArray(item.labels) ? item.labels : [])].filter(Boolean).join(" ")
  );
  const tokens = record ? getScoutingPositionTokens(record) : [];
  let multiplier = 1;
  if (/playmaker|connector|inverted|false nine/.test(haystack) && /pass|accuracy|receive|short|progressive|through|smart|final/.test(haystack)) {
    multiplier += 0.16;
  }
  if (/dribbler|winger|wide|carrier|mobile/.test(haystack) && /dribble|progressive runs|acceleration|carry|cross/.test(haystack)) {
    multiplier += 0.16;
  }
  if (/aerial|target|claiming/.test(haystack) && /aerial|long|head|box|exit/.test(haystack)) {
    multiplier += 0.18;
  }
  if (/worker|press|defensive|holding|no nonsense|cover/.test(haystack) && /defensive|interception|duel|block|foul/.test(haystack)) {
    multiplier += 0.15;
  }
  if (tokens.some((token) => ["LCB", "RCB"].includes(token)) && /progressive|dribble|pass|receive/.test(haystack)) {
    multiplier += 0.08;
  }
  if (tokens.some((token) => ["RB", "LB", "RWB", "LWB"].includes(token)) && /progressive runs|cross|acceleration|defensive/.test(haystack)) {
    multiplier += 0.08;
  }
  return Math.max(0.5, Math.min(1.75, (baseWeights[index] || 0.72) * multiplier));
}
function getScoutingDefaultRoleProfile(record) {
  const defaultProfileByGroup = {
    GK: "gk-playmaker",
    CB: "cb-playmaker",
    FB: "running-fullback",
    MID: "cm-playmaker",
    WING: "wide-winger-dribbler",
    CF: "target-forward",
    OTHER: "general-player",
  };
  return getScoutingRoleProfileById(defaultProfileByGroup[getScoutingPositionGroup(record)] || defaultProfileByGroup.OTHER);
}
function getScoutingRoleLabelsForGroup(record) {
  const group = getScoutingPositionGroup(record);
  return getScoutingRoleSpiderProfiles()
    .filter((profile) => profile.groups.includes(group))
    .map((profile) => profile.label);
}
function normalizeScoutingRoleProfileId(value = "", fallback = "all") {
  const normalized = normalizeScoutingText(value, 120);
  if (!normalized || normalized === "all" || normalized === "auto") {
    return fallback;
  }
  if (getScoutingRoleCategoryGroup(normalized)) {
    return normalized;
  }
  return getScoutingRoleProfileById(normalized) ? normalized : fallback;
}
function renderScoutingRoleProfileOptions(selectedValue = "all", options = {}) {
  const selected = normalizeScoutingRoleProfileId(selectedValue, options.auto ? "auto" : "all");
  const groups = [
    ["GK", "Målvakt"],
    ["CB", "Mittback"],
    ["FB", "Ytterback"],
    ["MID", "Central mittfältare"],
    ["WING", "Winge (yttermittfältare)"],
    ["CF", "Anfallare"],
  ];
  const allProfiles = getScoutingRoleSpiderProfiles();
  return `
    ${options.auto ? `<option value="auto" ${selected === "auto" ? "selected" : ""}>Auto best role</option>` : `<option value="all" ${selected === "all" ? "selected" : ""}>Auto best role</option>`}
    ${scoutingRoleCategoryProfiles
      .map((category) => `<option value="${escapeHtml(category.id)}" ${selected === category.id ? "selected" : ""}>${escapeHtml(category.label)}</option>`)
      .join("")}
    ${groups
      .map(([group, label]) => {
        const profileOptions = allProfiles
          .filter((profile) => profile.groups.includes(group))
          .map((profile) => `<option value="${escapeHtml(profile.id)}" ${selected === profile.id ? "selected" : ""}>${escapeHtml(profile.label)}</option>`)
          .join("");
        return profileOptions ? `<optgroup label="${escapeHtml(label)}">${profileOptions}</optgroup>` : "";
      })
      .join("")}
  `;
}
function buildScoutingRadarTemplateFromProfile(record, profile, benchmarkMode = getScoutingActiveBenchmarkMode()) {
  const cacheKey = `template:${getScoutingRecordId(record)}:${profile?.id || "none"}:${normalizeScoutingBenchmarkMode(benchmarkMode)}`;
  if (scoutingRoleProfileCache.has(cacheKey)) {
    const cachedTemplate = scoutingRoleProfileCache.get(cacheKey);
    return cachedTemplate || null;
  }
  const used = new Set();
  const missingMetricLabels = [];
  const axes = (profile.axes || [])
    .map((item, index) => {
      const metricId = getScoutingMetricIdByLabels(item.labels);
      if (!metricId || metricId === "minutes" || used.has(metricId)) {
        missingMetricLabels.push(item.label);
        return null;
      }
      used.add(metricId);
      const axis = getScoutingRoleSignalAxis(profile, item, index, record);
      return {
        ...item,
        metricId,
        direction: axis?.direction || item.direction || "higher",
        desiredDirection: axis?.direction || item.direction || item.desiredDirection || "higher",
        weight: getScoutingRoleAxisWeight(profile, item, index, record),
      };
    })
    .filter(Boolean);
  const rows = axes
    .map((item) => ({
      item,
      percentile: getScoutingTemplatePercentile(record, item, benchmarkMode),
      confidence: getScoutingMetricConfidenceFactor(record, item.metricId),
    }))
    .filter((row) => Number.isFinite(row.percentile));
  if (rows.length < 3) {
    scoutingRoleProfileCache.set(cacheKey, null);
    return null;
  }
  const weightedTotal = rows.reduce((sum, row) => sum + row.percentile * row.item.weight, 0);
  const totalWeight = rows.reduce((sum, row) => sum + row.item.weight, 0);
  axes.profileId = profile.id;
  axes.profileLabel = profile.label;
  axes.profileDescription = profile.description;
  axes.profileCoverage = rows.length / Math.max((profile.axes || []).length, 1);
  axes.profileScore = Math.round(weightedTotal / Math.max(totalWeight, 0.1));
  axes.profileExpectedAxes = (profile.axes || []).length;
  axes.profileMissingMetrics = missingMetricLabels;
  axes.profileConfidence = Math.round(
    (rows.reduce((sum, row) => sum + row.confidence, 0) / Math.max(rows.length, 1)) * axes.profileCoverage * 100
  );
  scoutingRoleProfileCache.set(cacheKey, axes);
  return axes;
}
function getScoutingRoleScores(record, limit = 6, benchmarkMode = getScoutingActiveBenchmarkMode()) {
  const cacheKey = `scores:${getScoutingRecordId(record)}:${normalizeScoutingBenchmarkMode(benchmarkMode)}`;
  if (scoutingRoleProfileCache.has(cacheKey)) {
    return scoutingRoleProfileCache.get(cacheKey).slice(0, limit);
  }
  const group = getScoutingPositionGroup(record);
  const scores = getScoutingRoleSpiderProfiles()
    .filter((profile) => profile.groups.includes(group))
    .map((profile) => {
      const template = buildScoutingRadarTemplateFromProfile(record, profile, benchmarkMode);
      return template
        ? {
            profile,
            template,
            score: template.profileScore,
            coverage: template.profileCoverage,
          }
        : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || b.coverage - a.coverage);
  scoutingRoleProfileCache.set(cacheKey, scores);
  return scores.slice(0, limit);
}
function getScoutingRadarTemplate(record, roleProfileId = "", benchmarkMode = getScoutingActiveBenchmarkMode()) {
  const explicitProfile = getScoutingRoleProfileById(roleProfileId);
  const roleCategoryGroup = getScoutingRoleCategoryGroup(roleProfileId);
  const recordGroup = getScoutingPositionGroup(record);
  if (roleCategoryGroup && roleCategoryGroup !== recordGroup) {
    return [];
  }
  if (explicitProfile && explicitProfile.groups.includes(recordGroup)) {
    const explicitTemplate = buildScoutingRadarTemplateFromProfile(record, explicitProfile, benchmarkMode);
    if (explicitTemplate) {
      return explicitTemplate;
    }
  }
  const defaultProfile = getScoutingDefaultRoleProfile(record);
  if (defaultProfile) {
    const defaultTemplate = buildScoutingRadarTemplateFromProfile(record, defaultProfile, benchmarkMode);
    if (defaultTemplate) {
      return defaultTemplate;
    }
  }
  return (
    buildScoutingRadarTemplateFromProfile(
      record,
      scoutingFallbackSpiderProfiles[getScoutingPositionGroup(record)] || scoutingFallbackSpiderProfiles.OTHER,
      benchmarkMode
    ) ||
    []
  );
}
function getScoutingRoleExplanation(record, template) {
  const metricRows = getScoutingRoleMetricRows(record, template).filter((row) => Number.isFinite(row.percentile));
  const roleScore = getScoutingWeightedScoreFromRows(metricRows);
  const strengths = [...metricRows].sort((a, b) => (b.weightedScore || 0) - (a.weightedScore || 0)).slice(0, 3);
  const watch = [...metricRows].sort((a, b) => a.percentile - b.percentile).slice(0, 2);
  const over = [...metricRows]
    .filter((row) => Number.isFinite(roleScore) && row.percentile >= roleScore + 10)
    .sort((a, b) => b.percentile - a.percentile)
    .slice(0, 2);
  return {
    title: template.profileLabel || "Role profile",
    summary: strengths.length
      ? `Profiles as ${template.profileLabel || "this role"} because weighted role signals are ${strengths.map((row) => `${row.label} (P${row.percentile}, w${formatScoutingNumber(row.weight)})`).join(", ")}.`
      : "Not enough comparable role signals yet.",
    strengths,
    watch,
    over,
  };
}
function renderScoutingRoleExplanation(record, template) {
  if (!template?.length) {
    return "";
  }
  const explanation = getScoutingRoleExplanation(record, template);
  return `
    <section class="scouting-role-explanation">
      <div>
        <span>Role explanation</span>
        <strong>${escapeHtml(explanation.title)}</strong>
        <p>${escapeHtml(explanation.summary)}</p>
      </div>
      <div class="scouting-role-explanation-grid">
        <article>
          <span>Strength drivers</span>
          ${explanation.strengths
            .map((row) => `<strong>${escapeHtml(row.label)} P${escapeHtml(row.percentile)} / w${escapeHtml(formatScoutingNumber(row.weight))}</strong>`)
            .join("")}
        </article>
        <article>
          <span>Watch points</span>
          ${explanation.watch
            .map((row) => `<strong>${escapeHtml(row.label)} P${escapeHtml(row.percentile)}</strong>`)
            .join("")}
          ${explanation.over.length ? `<strong>${escapeHtml(`Over role expectation: ${explanation.over.map((row) => `${row.label} P${row.percentile}`).join(", ")}`)}</strong>` : ""}
        </article>
      </div>
    </section>
  `;
}
function renderScoutingRoleFitStack(record) {
  const scores = getScoutingRoleScores(record, 5);
  if (!scores.length) {
    return "";
  }
  return `
    <section class="scouting-role-fit-stack">
      <header>
        <span>Multi-role fit</span>
        <strong>Alternative player types</strong>
      </header>
      <div>
        ${scores
          .map(
            (entry, index) => `
              <article>
                <span>${escapeHtml(index === 0 ? "Primary archetype" : "Alternative role")}</span>
                <strong>${escapeHtml(entry.profile.label)}</strong>
                <em>P${escapeHtml(entry.score)} / ${escapeHtml(Math.round(entry.coverage * 100))}% coverage</em>
              </article>
            `
          )
          .join("")}
      </div>
    </section>
  `;
}
function renderScoutingRadar(record, roleProfileId = "", precomputedTemplate = null, precomputedMetricRows = null) {
  const template = precomputedTemplate || getScoutingRadarTemplate(record, roleProfileId);
  if (!template.length) {
    const dataNeeds = getScoutingRoleDataNeeds(record, roleProfileId);
    return `
      <div class="scouting-radar-empty">
        <strong>No data</strong>
        <span>${escapeHtml(dataNeeds.length ? `Needs: ${dataNeeds.join(", ")}` : "Needs role-specific metric columns for this player type.")}</span>
      </div>
    `;
  }
  const metricRows = Array.isArray(precomputedMetricRows) ? precomputedMetricRows : getScoutingRoleMetricRows(record, template);
  if (getScoutingRecordSourceTrace(record).versionedBenchmarks && !metricRows.some((row) => Number.isFinite(row.percentile))) {
    return '<div class="scouting-radar-empty"><strong>No benchmark data</strong></div>';
  }
  const percentileByMetricId = new Map(metricRows.map((row) => [row.metricId, row.percentile]));
  const center = 110;
  const radius = 74;
  const angleOffset = -Math.PI / 2;
  const points = template.map((item, index) => {
    const percentile = percentileByMetricId.get(item.metricId) || 1;
    const angle = angleOffset + (index / template.length) * Math.PI * 2;
    const valueRadius = radius * (percentile / 100);
    return {
      x: center + Math.cos(angle) * valueRadius,
      y: center + Math.sin(angle) * valueRadius,
      labelX: center + Math.cos(angle) * (radius + 25),
      labelY: center + Math.sin(angle) * (radius + 25),
      axisX: center + Math.cos(angle) * radius,
      axisY: center + Math.sin(angle) * radius,
      label: item.label,
    };
  });
  const polygon = points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  return `
    <div class="scouting-radar-frame">
      <svg class="scouting-radar" viewBox="0 0 220 220" role="img" aria-label="Player spider profile">
        <circle class="scouting-radar-ring" cx="${center}" cy="${center}" r="${radius}" />
        <circle class="scouting-radar-ring" cx="${center}" cy="${center}" r="${radius * 0.66}" />
        <circle class="scouting-radar-ring" cx="${center}" cy="${center}" r="${radius * 0.33}" />
        ${points
          .map(
            (point) =>
              `<line class="scouting-radar-axis" x1="${center}" y1="${center}" x2="${point.axisX.toFixed(1)}" y2="${point.axisY.toFixed(1)}" />`
          )
          .join("")}
        <polygon class="scouting-radar-shape" points="${polygon}" />
        ${points
          .map(
            (point) => `
              <circle class="scouting-radar-dot" cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="3.2" />
              <text class="scouting-radar-label" x="${point.labelX.toFixed(1)}" y="${point.labelY.toFixed(1)}">${escapeHtml(point.label)}</text>
            `
          )
          .join("")}
      </svg>
    </div>
  `;
}
function renderScoutingRoleSpiderSummary(record, template = [], metricRows = []) {
  if (!template.length) {
    return "";
  }
  const roleScore = getScoutingWeightedScoreFromRows(metricRows);
  const overPerformance = metricRows
    .filter((row) => Number.isFinite(row.percentile) && Number.isFinite(roleScore) && row.percentile >= roleScore + 10)
    .sort((a, b) => b.percentile - a.percentile)
    .slice(0, 2);
  const dataNeeds = getScoutingRoleDataNeeds(record, template.profileId);
  return `
    <div class="scouting-radar-head scouting-radar-head-summary">
      <span>Role spider</span>
      <strong>${escapeHtml(template.profileLabel || "Player profile")}</strong>
      ${template.profileDescription ? `<small>${escapeHtml(template.profileDescription)}</small>` : ""}
      <small>${escapeHtml(
        overPerformance.length
          ? `Over expectation: ${overPerformance.map((row) => `${row.label} P${row.percentile}`).join(", ")}`
          : dataNeeds.length
            ? `Data needs: ${dataNeeds.join(", ")}`
            : `Weighted role fit ${Number.isFinite(roleScore) ? `P${roleScore}` : "n/a"}`
      )}</small>
    </div>
  `;
}
function renderScoutingTabButton(tab) {
  const icons = { "my-team": "player-profiles", "shadow-xi": "game-model", database: "scouting", lists: "gameplan", comparison: "transfer-room", reports: "analysis-room" };
  const state = ensureScoutingState();
  const active = state.activeTab === tab.id;
  const count = tab.id === "comparison" ? getScoutingComparisonLab(state).playerIds.filter(Boolean).length : 0;
  return `
    <button
      type="button"
      id="scouting-tab-${escapeHtml(tab.id)}"
      class="scouting-tab${active ? " is-active" : ""}"
      role="tab"
      data-scouting-tab="${escapeHtml(tab.id)}"
      aria-controls="scouting-active-panel"
      aria-selected="${active ? "true" : "false"}"
      ${tab.id === "comparison" ? 'aria-label="Compare"' : ""}
      tabindex="${active ? "0" : "-1"}"
    >
      ${getTopIconSvg(icons[tab.id])}${escapeHtml(tab.label)}${tab.id === "comparison" ? `<span class="scouting-compare-count" data-scouting-compare-count aria-hidden="true" ${count ? "" : "hidden"}>${count}</span>` : ""}
    </button>
  `;
}
function isScoutingRecordFavorited(recordId) {
  return ensureScoutingState().favoriteRecordIds.includes(normalizeScoutingText(recordId, 160));
}
function getScoutingShadowSlotRecordIds(slotId, state = ensureScoutingState()) {
  const slotValue = state.shadowXi?.slots?.[slotId];
  return normalizeScoutingRecordIds(Array.isArray(slotValue) ? slotValue : slotValue ? [slotValue] : []);
}
function getScoutingShadowSlotRecords(slotId, state = ensureScoutingState()) {
  return getScoutingShadowSlotRecordIds(slotId, state)
    .map((recordId) => getScoutingRecordById(recordId) || getScoutingSnapshotFallbackRecord(recordId, state) || getScoutingShadowFallbackRecord(slotId, recordId, state))
    .filter(Boolean);
}
function getScoutingStoredPlayerRecord(recordId, state = ensureScoutingState()) {
  const id = normalizeScoutingText(recordId, 160);
  if (!id) {
    return null;
  }
  const shadowSlotId = Object.keys(state?.shadowXi?.slots || {}).find((slotId) => getScoutingShadowSlotRecordIds(slotId, state).includes(id));
  const shadowFallback = shadowSlotId ? getScoutingShadowFallbackRecord(shadowSlotId, id, state) : null;
  const record = getScoutingRecordById(id) || getScoutingSnapshotFallbackRecord(id, state) || shadowFallback;
  if (record) {
    return record;
  }
  const fallbackRecord = [];
  fallbackRecord[scoutingRecordIndex.id] = id;
  fallbackRecord[scoutingRecordIndex.player] = "Saved player";
  fallbackRecord[scoutingRecordIndex.position] = "";
  fallbackRecord[scoutingRecordIndex.team] = "";
  fallbackRecord[scoutingRecordIndex.metrics] = {};
  return fallbackRecord;
}
function renderScoutingStoredPlayerButton(recordId, state = ensureScoutingState()) {
  const id = normalizeScoutingText(recordId, 160);
  if (!id) {
    return "";
  }
  const record = getScoutingStoredPlayerRecord(id, state);
  const name = record ? getScoutingRecordName(record) : "Saved player";
  const secondaryText = [getScoutingRecordPosition(record), getScoutingRecordTeam(record), getScoutingRecordSeason(record)].filter(Boolean).join(" / ");
  return `<div class="scouting-list-player-row"><button type="button" data-open-scouting-record="${escapeHtml(id)}">
    ${renderScoutingRecordAvatar(record)}
    <span class="scouting-list-identity"><strong>${escapeHtml(name)}</strong><span>${escapeHtml(secondaryText)}</span></span>
    </button>${renderScoutingComparePick(id, name, true, state)}</div>`;
}
function getScoutingShadowMetaKey(slotId, recordId) {
  return `${normalizeScoutingText(slotId, 40)}:${normalizeScoutingText(recordId, 160)}`;
}
function getScoutingShadowRecordMeta(slotId, recordId, state = ensureScoutingState()) {
  const meta = state.shadowXi?.meta && typeof state.shadowXi.meta === "object" ? state.shadowXi.meta : {};
  const value = meta[getScoutingShadowMetaKey(slotId, recordId)] || {};
  return {
    tag: normalizeScoutingShadowTag(value.tag),
    note: normalizeScoutingText(value.note, 180),
    updatedAt: normalizeScoutingText(value.updatedAt, 40),
    playerName: normalizeScoutingText(value.playerName, 180),
    team: normalizeScoutingText(value.team, 180),
    league: normalizeScoutingText(value.league, 180),
    season: normalizeScoutingText(value.season, 80),
    position: normalizeScoutingText(value.position, 120),
  };
}
function getScoutingShadowFallbackRecord(slotId, recordId, state = ensureScoutingState()) {
  const id = normalizeScoutingText(recordId, 160);
  if (!id) {
    return null;
  }
  const meta = getScoutingShadowRecordMeta(slotId, id, state);
  const record = [];
  record[scoutingRecordIndex.id] = id;
  record[scoutingRecordIndex.player] = meta.playerName || "Saved target";
  record[scoutingRecordIndex.team] = meta.team || "";
  record[scoutingRecordIndex.teamWithinTimeframe] = meta.team || "";
  record[scoutingRecordIndex.league] = meta.league || "";
  record[scoutingRecordIndex.season] = meta.season || "";
  record[scoutingRecordIndex.position] = meta.position || "";
  record[scoutingRecordIndex.age] = "";
  record[scoutingRecordIndex.matches] = "";
  record[scoutingRecordIndex.minutes] = 0;
  record[scoutingRecordIndex.metrics] = {};
  return record;
}
function setScoutingShadowRecordMeta(slotId, recordId, patch = {}) {
  return getScoutingShadowXiActions().setRecordMeta(slotId, recordId, patch);
}
function moveScoutingShadowRecord(slotId, recordId, direction) {
  return getScoutingShadowXiActions().moveRecord(slotId, recordId, direction);
}
function reorderScoutingShadowRecord(slotId, recordId, beforeRecordId = "") {
  return getScoutingShadowXiActions().reorderRecord(slotId, recordId, beforeRecordId);
}
function setScoutingTargetStatusByDrag(targetId, status) {
  if (!canEditScoutingWorkspace()) {
    return;
  }
  const safeStatus = normalizeScoutingTargetStatus(status);
  updateScoutingTarget(targetId, { status: safeStatus });
}
function bindScoutingDragAndDrop() {
  const root = ui.scoutingWorkspace;
  if (!root) {
    return;
  }
  const myTeamActions = getScoutingMyTeamActions();
  const shadowXiActions = getScoutingShadowXiActions();
  bindScoutingDragAndDropRouter(root, {
    addRecordToShadow: shadowXiActions.addRecordToShadow,
    assignMyTeamPlayerToSlot: myTeamActions.assignPlayerToSlot,
    canAdministerData: canAdministerScoutingData,
    canEdit: canEditScoutingWorkspace,
    getPointerPitchPosition: getScoutingMyTeamPointerPitchPosition,
    normalizeText: normalizeScoutingText,
    previewSlotPitchPosition: previewScoutingMyTeamSlotPitchPosition,
    removeMyTeamPlayerFromAllSlots: myTeamActions.removePlayerFromAllSlots,
    reorderShadowRecord: shadowXiActions.reorderRecord,
    setMyTeamSlotPitchPosition: myTeamActions.setSlotPitchPosition,
    setShadowSlotPitchPosition: shadowXiActions.setSlotPitchPosition,
    setTargetStatusByDrag: setScoutingTargetStatusByDrag,
  });
}
function getScoutingShadowCoverageScore(slotId, state = ensureScoutingState()) {
  const records = getScoutingShadowSlotRecords(slotId, state);
  if (!records.length) {
    return 0;
  }
  const fitAverage = records
    .map((record) => getScoutingRoleFitScore(record))
    .filter((score) => Number.isFinite(score))
    .reduce((sum, score, index, values) => (index === values.length - 1 ? (sum + score) / values.length : sum + score), 0);
  const depthBonus = Math.min(18, records.length * 6);
  return Math.round(Math.min(99, (Number.isFinite(fitAverage) ? fitAverage : 50) * 0.82 + depthBonus));
}
function getScoutingShadowSlot(slotId) {
  const id = normalizeScoutingText(slotId, 40);
  return scoutingShadowSlots.find((slot) => slot.id === id) || null;
}
function getSelectedScoutingShadowSlotId(state = ensureScoutingState()) {
  const selectedSlotId = normalizeScoutingText(state.shadowXi?.selectedSlotId || preferredScoutingShadowSlotId, 40);
  return scoutingShadowSlots.some((slot) => slot.id === selectedSlotId) ? selectedSlotId : "";
}
function getScoutingShadowSlotCounts(state = ensureScoutingState()) {
  return scoutingShadowSlots.reduce(
    (summary, slot) => {
      const count = getScoutingShadowSlotRecordIds(slot.id, state).length;
      if (count) {
        summary.filledSlots += 1;
        summary.playerCount += count;
      }
      return summary;
    },
    { filledSlots: 0, playerCount: 0 }
  );
}
function getScoutingRoleFitScore(record, roleProfileId = "") {
  const template = getScoutingRadarTemplate(record, roleProfileId);
  if (Number.isFinite(template.profileScore)) {
    return template.profileScore;
  }
  return getScoutingWeightedScoreFromRows(getScoutingRoleMetricRows(record, template));
}
function getScoutingRoleFitTier(score) {
  if (!Number.isFinite(score)) {
    return "unknown";
  }
  if (score >= 82) {
    return "elite";
  }
  if (score >= 70) {
    return "strong";
  }
  if (score >= 58) {
    return "monitor";
  }
  return "risk";
}
function getScoutingRoleFitLabel(score) {
  const tier = getScoutingRoleFitTier(score);
  if (tier === "elite") {
    return "Priority";
  }
  if (tier === "strong") {
    return "Strong fit";
  }
  if (tier === "monitor") {
    return "Monitor";
  }
  if (tier === "risk") {
    return "Risk";
  }
  return "No score";
}
function getScoutingRecommendationTone(label = "") {
  const normalized = normalizeScoutingText(label, 80);
  if (normalized === "strong fit") {
    return "strong-fit";
  }
  if (normalized === "potential fit") {
    return "potential-fit";
  }
  if (normalized === "watchlist") {
    return "watchlist";
  }
  return "no-signal";
}
function getScoutingRoleMetricRows(record, template = getScoutingRadarTemplate(record), benchmarkMode = getScoutingActiveBenchmarkMode()) {
  return (template || [])
    .map((item) => {
      const metric = getScoutingMetric(item.metricId);
      const percentile = getScoutingTemplatePercentile(record, item, benchmarkMode);
      const value = getScoutingMetricValue(record, item.metricId);
      const confidence = getScoutingMetricConfidenceFactor(record, item.metricId);
      const weight = Number.isFinite(Number(item.weight)) ? Number(item.weight) : 1;
      return {
        ...item,
        metric,
        value,
        percentile,
        confidence,
        weight,
        weightedScore: Number.isFinite(percentile) ? percentile * weight : null,
        quality: getScoutingMetricQuality(record, item.metricId),
      };
    })
    .filter((row) => row.metric && row.metric.id !== "minutes" && row.metricId !== "minutes");
}
function getScoutingWeightedScoreFromRows(rows = []) {
  const validRows = rows.filter((row) => Number.isFinite(row.percentile) && Number.isFinite(row.weight));
  if (!validRows.length) {
    return null;
  }
  const weightedTotal = validRows.reduce((sum, row) => sum + row.percentile * row.weight, 0);
  const totalWeight = validRows.reduce((sum, row) => sum + row.weight, 0);
  return Math.round(weightedTotal / Math.max(totalWeight, 0.1));
}
function getScoutingRoleMetricFloor(record, roleProfileId = "") {
  const rows = getScoutingRoleMetricRows(record, getScoutingRadarTemplate(record, roleProfileId)).filter((row) =>
    Number.isFinite(row.percentile)
  );
  if (!rows.length) {
    return null;
  }
  return Math.min(...rows.map((row) => row.percentile));
}
function getScoutingRoleMetricFloorLabel(floor) {
  if (!Number.isFinite(floor)) {
    return "No floor";
  }
  if (floor >= 65) {
    return "Complete profile";
  }
  if (floor >= 50) {
    return "Balanced enough";
  }
  if (floor >= 35) {
    return "One watch point";
  }
  return "Critical gap";
}
function getScoutingRoleDataNeeds(record, roleProfileId = "") {
  const profile =
    getScoutingRoleProfileById(roleProfileId) ||
    getScoutingDefaultRoleProfile(record) ||
    scoutingFallbackSpiderProfiles[getScoutingPositionGroup(record)] ||
    null;
  if (!profile) {
    return [];
  }
  return (profile.axes || [])
    .map((item) => {
      const metricId = getScoutingMetricIdByLabels(item.labels);
      const metric = metricId ? getScoutingMetric(metricId) : null;
      const value = metricId ? getScoutingMetricValue(record, metricId) : null;
      if (!metricId || !metric) {
        return `${item.label} column`;
      }
      if (!Number.isFinite(value)) {
        return metric.label || item.label;
      }
      return "";
    })
    .filter(Boolean)
    .slice(0, 6);
}
function getScoutingSampleConfidenceScore(record) {
  const minutes = getScoutingRecordMinutes(record);
  if (minutes >= 1800) {
    return 96;
  }
  if (minutes >= 1200) {
    return 88;
  }
  if (minutes >= 900) {
    return 80;
  }
  if (minutes >= 450) {
    return 66;
  }
  if (minutes >= 180) {
    return 48;
  }
  return minutes > 0 ? 34 : 22;
}
function getScoutingBenchmarkConfidenceScore(record, rows = []) {
  const samples = rows
    .map((row) => getScoutingBenchmarkSampleSize(record, row.metricId, "league-season-position"))
    .filter((value) => Number.isFinite(value));
  if (!samples.length) {
    return 44;
  }
  const average = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  if (average >= 40) {
    return 96;
  }
  if (average >= 24) {
    return 84;
  }
  if (average >= 12) {
    return 68;
  }
  return 50;
}
function getScoutingTrendDirectionLabel(delta, sampleWeight = 1) {
  if (!Number.isFinite(delta)) {
    return "No trend";
  }
  const weightedDelta = delta * Math.max(0.35, Math.min(1, sampleWeight));
  if (weightedDelta >= 7) {
    return `Rising +${formatScoutingNumber(delta)}`;
  }
  if (weightedDelta <= -7) {
    return `Dropping ${formatScoutingNumber(delta)}`;
  }
  return `Stable ${delta >= 0 ? "+" : ""}${formatScoutingNumber(delta)}`;
}
function getScoutingIntelligenceProfile(record, state = ensureScoutingState(), roleProfileId = "") {
  const roleProfile = getScoutingRoleProfileById(roleProfileId) || getScoutingDefaultRoleProfile(record);
  const recordId = getScoutingRecordId(record);
  const cacheKey = [
    recordId,
    normalizeScoutingBenchmarkMode(getScoutingActiveBenchmarkMode()),
    normalizeScoutingText(roleProfile?.id || roleProfileId, 120) || "auto",
    scoutingIntelligenceCacheVersion,
  ].join(":");
  if (scoutingRecordIntelligenceCache.has(cacheKey)) {
    return scoutingRecordIntelligenceCache.get(cacheKey);
  }
  const template = getScoutingRadarTemplate(record, roleProfile?.id || roleProfileId);
  const rows = getScoutingRoleMetricRows(record, template);
  const validRows = rows.filter((row) => Number.isFinite(row.percentile));
  const roleFitScore = getScoutingWeightedScoreFromRows(validRows);
  const bestRoleLabel = template?.profileLabel || roleProfile?.label || getScoutingRecordBestRoleLabel(record);
  const target = findScoutingTargetByRecordId(getScoutingRecordId(record), state);
  const dateOfBirth = getScoutingRecordDateOfBirth(record);
  const nationality = getScoutingRecordNationalityMeta(record);
  const identityId = getScoutingRecordPlayerIdentityId(record);
  const profileRows = getScoutingRecordsForPlayer(record);
  const seasons = profileRows.map((candidate) => getScoutingRecordSeason(candidate)).filter(Boolean);
  const uniqueSeasons = new Set(seasons);
  const seasonRecency = Math.min(100, uniqueSeasons.size * 24 + 20);
  const identitySignals = {
    flags: [
      !identityId ? "missing player identity id" : "",
      !dateOfBirth ? "missing date of birth" : "",
      !nationality?.code || nationality.code === "N/A" ? "missing nationality" : "",
    ].filter(Boolean),
  };
  const rawPositionRows = validRows
    .map((row) => ({
      ...row,
      rawPercentile: getScoutingBenchmarkPercentile(record, row.metricId, "position", row.direction || row.desiredDirection || "higher"),
      localPercentile: getScoutingBenchmarkPercentile(record, row.metricId, "league-season-position", row.direction || row.desiredDirection || "higher"),
      localSample: getScoutingBenchmarkSampleSize(record, row.metricId, "league-season-position"),
      leagueQualityFactor: typeof getScoutingLeagueQualityFactorForMetric === "function"
        ? getScoutingLeagueQualityFactorForMetric(record, row.metricId, getScoutingActiveBenchmarkMode())
        : getScoutingLeagueQualityFactor(getScoutingRecordLeague(record)),
    }))
    .filter((row) => Number.isFinite(row.rawPercentile));
  const rawRoleFitScore = getScoutingWeightedScoreFromRows(
    rawPositionRows.map((row) => ({
      ...row,
      percentile: row.rawPercentile,
    }))
  );
  const topDrivers = [...validRows].sort((a, b) => (b.weightedScore || 0) - (a.weightedScore || 0)).slice(0, 3);
  const weakDrivers = [...validRows].sort((a, b) => (a.percentile || 0) - (b.percentile || 0)).slice(0, 2);
  const dataNeeds = getScoutingRoleDataNeeds(record, roleProfile?.id || roleProfileId || template.profileId);
  const minutes = getScoutingRecordMinutes(record);
  const age = getScoutingRecordAge(record);
  const expectedAxes = Number.isFinite(Number(template?.profileExpectedAxes))
    ? Number(template.profileExpectedAxes)
    : Math.max((template?.length || 0), 1);
  const coverage = expectedAxes ? validRows.length / Math.max(expectedAxes, 1) : 0;
  const roleFloor = getScoutingRoleMetricFloor(record, roleProfileId);
  const trustedShare = validRows.length
    ? validRows.filter((row) => row.quality === "trusted").length / validRows.length
    : 0;
  const sampleShare = Math.min(1, uniqueSeasons.size / 3);
  const confidenceScore = Math.round(
    getScoutingSampleConfidenceScore(record) * 0.34 +
      Math.min(100, coverage * 100) * 0.26 +
      Math.round(trustedShare * 100) * 0.18 +
      getScoutingBenchmarkConfidenceScore(record, validRows) * 0.14 +
      sampleShare * 14 +
      seasonRecency * 0.08 +
      Math.max(0, (identitySignals.flags.length - 2) * -16)
  );
  const clampedConfidence = Math.max(1, Math.min(99, confidenceScore));
  const confidenceLabel = clampedConfidence >= 82 ? "High confidence" : clampedConfidence >= 66 ? "Medium confidence" : "Low confidence";
  const leagueFactors = rawPositionRows
    .map((row) => row.leagueQualityFactor)
    .filter((value) => Number.isFinite(value));
  const leagueFactor = leagueFactors.length
    ? leagueFactors.reduce((sum, value) => sum + value, 0) / leagueFactors.length
    : getScoutingLeagueQualityFactor(getScoutingRecordLeague(record));
  const localSampleAverage = rawPositionRows.length
    ? Math.round(rawPositionRows.reduce((sum, row) => sum + (row.localSample || 0), 0) / rawPositionRows.length)
    : 0;
  const calibrationDelta =
    Number.isFinite(roleFitScore) && Number.isFinite(rawRoleFitScore) ? Math.round(roleFitScore - rawRoleFitScore) : null;
  const valueAlert =
    Number.isFinite(roleFitScore) && roleFitScore >= 80 && minutes <= 900 && Number.isFinite(age) && age <= 23
      ? "Value case alert: high role fit, lower minutes and U23 profile."
      : "";
  const signalHeadline = topDrivers.length
    ? `${bestRoleLabel}: ${topDrivers.map((row) => `${row.label} P${row.percentile}`).join(" / ")}`
    : "No standout role signal yet";
  const confidenceDetail = `${Math.round(coverage * 100)}% role data coverage / ${validRows.length} weighted metrics / ${minutes ? `${formatScoutingNumber(minutes)} minutes` : "minutes missing"}.`;
  const roleFitConfidenceBonus = Number.isFinite(roleFitScore) && roleFitScore >= 82 ? 8 : 0;
  const minutesPenalty = minutes <= 180 ? 10 : minutes <= 450 ? 6 : 0;
  const identityPenalty = identitySignals.flags.length * 2;
  const riskReasons = [
    minutes < 450 ? "small sample" : "",
    dataNeeds.length ? `${dataNeeds.length} missing role metric${dataNeeds.length === 1 ? "" : "s"}` : "",
    leagueFactor < 0.94 ? "league-quality dampened" : "",
    validRows.some((row) => row.quality === "estimated") ? "estimated values present" : "",
    Number.isFinite(roleFloor) && roleFloor < 35 ? `critical role-floor gap P${roleFloor}` : "",
    weakDrivers[0] && weakDrivers[0].percentile < 35 ? `${weakDrivers[0].label} under role benchmark` : "",
    identitySignals.flags.length ? `identity signal: ${identitySignals.flags.slice(0, 2).join(", ")}` : "",
  ].filter(Boolean);
  const riskPenalty = riskReasons.length * 6;
  const samplePenalty = roleFloor < 35 ? 8 : roleFloor < 45 ? 4 : 0;
  const recommendationScore = Number.isFinite(roleFitScore)
    ? Math.max(1, Math.min(99, Math.round(roleFitScore * 0.62 + clampedConfidence * 0.24 + 12 + roleFitConfidenceBonus - minutesPenalty - identityPenalty - riskPenalty - samplePenalty)))
    : null;
  const isMinutesRiskLow = minutes > 250 && minutes < 2200;
  const recommendationLabel = !Number.isFinite(recommendationScore)
    ? "No signal"
    : recommendationScore >= 82 && roleFitScore >= 82 && isMinutesRiskLow
      ? "Strong fit"
      : recommendationScore >= 72 && clampedConfidence >= 66
        ? "Potential fit"
        : "Watchlist";
  const riskFlags = [
    weakDrivers[0] && weakDrivers[0].percentile < 30 ? `${weakDrivers[0].label} below role floor` : "",
    minutes > 0 && minutes <= 240 ? "very low minutes" : "",
    leagueFactor < 0.75 ? "low league sample quality" : "",
    identitySignals.flags.length ? `identity: ${identitySignals.flags.slice(0, 2).join(", ")}` : "",
    dataNeeds.length ? `${dataNeeds.length} missing role metric${dataNeeds.length === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  const intelligence = {
    roleFitScore,
    roleLabel: bestRoleLabel,
    signal: {
      headline: valueAlert || signalHeadline,
      detail: topDrivers.length
        ? `Weighted role drivers: ${topDrivers.map((row) => `${row.metric.label} (${row.label}, P${row.percentile})`).join(", ")}.`
        : "The player needs more role-specific data before a strong signal can be trusted.",
      drivers: topDrivers,
    },
    confidence: {
      score: clampedConfidence,
      label: confidenceLabel,
      detail: target ? `${confidenceDetail} Pipeline context included.` : confidenceDetail,
    },
    recommendation: {
      score: recommendationScore,
      label: recommendationLabel,
      detail: riskFlags.length ? `Signals: ${riskFlags.slice(0, 3).join(" · ")}` : "Stable role fit profile with limited risk flags.",
    },
    calibration: {
      benchmark: "league/season + position blended with broader position baseline",
      leagueFactor,
      localSampleAverage,
      rawRoleFitScore,
      delta: calibrationDelta,
      label:
        leagueFactor < 0.94
          ? "League-quality dampened"
          : localSampleAverage >= 24
            ? "Strong local benchmark"
            : localSampleAverage >= 12
              ? "Usable local benchmark"
              : "Broad benchmark fallback",
    },
    floor: {
      score: roleFloor,
      label: getScoutingRoleMetricFloorLabel(roleFloor),
    },
    risk: {
      label: riskReasons.length ? "Risk flags" : "Clean initial read",
      detail: riskReasons.length
        ? `Check ${riskReasons.join(", ")} before moving the player up.`
        : "No major data-quality, sample-size or league calibration red flag in this profile.",
      needs: dataNeeds,
    },
  };
  scoutingRecordIntelligenceCache.set(cacheKey, intelligence);
  return intelligence;
}
function getScoutingBestSignal(record) {
  return getScoutingMetricOptions()
    .map((metric) => ({
      metric,
      value: getScoutingMetricValue(record, metric.id),
      percentile: getScoutingComparablePercentile(record, metric.id),
      quality: getScoutingMetricQuality(record, metric.id),
      confidence: getScoutingMetricConfidenceFactor(record, metric.id),
    }))
    .filter((item) => Number.isFinite(item.value) && Number.isFinite(item.percentile))
    .filter((item) => !["minutes", "matches", "age"].includes(normalizeScoutingText(item.metric?.id, 120)))
    .map((item) => ({
      ...item,
      adjustedPercentile: Math.max(1, Math.min(99, Math.round(item.percentile * item.confidence))),
    }))
    .filter((item) => item.confidence > 0)
    .sort((a, b) => b.adjustedPercentile - a.adjustedPercentile || b.percentile - a.percentile)[0] || null;
}
function getScoutingAllShadowRecordIds(state = ensureScoutingState()) {
  return normalizeScoutingRecordIds(scoutingShadowSlots.flatMap((slot) => getScoutingShadowSlotRecordIds(slot.id, state)));
}
function getScoutingDecisionLensOptions() {
  return [
    { value: "all", label: "All players" },
    { value: "priority", label: "Priority fits P82+" },
    { value: "decision-ready", label: "Decision ready" },
    { value: "breakout", label: "U23 breakout" },
    { value: "value", label: "High fit / lower minutes" },
    { value: "favorites", label: "Favorites only" },
    { value: "pipeline", label: "Pipeline only" },
    { value: "shadow", label: "Shadow XI only" },
  ];
}
function getScoutingMarketStatusFilterOptions() {
  return [
    { value: "all", label: "All market statuses" },
    { value: "unknown", label: "Contract unknown" },
    { value: "under-contract", label: "Under contract" },
    { value: "option", label: "Option year" },
    { value: "free-agent", label: "Free agent" },
    { value: "loan", label: "Loan situation" },
    { value: "contacted", label: "Agent contacted" },
    { value: "budgeted", label: "Budget info added" },
    { value: "high-probability", label: "High deal probability" },
  ];
}
function getScoutingAdvancedFilterCount(filters = {}) {
  const hasMetricSelection = (Array.isArray(filters.metricIds) && filters.metricIds.length) || (filters.metricId && filters.metricId !== "all");
  return [
    filters.marketStatus && filters.marketStatus !== "all",
    Number(filters.minMinutes) > 0,
    Number(filters.maxMinutes) > 0 && Number(filters.maxMinutes) < 5000,
    Number(filters.minAge) > 14,
    Number(filters.maxAge) > 0 && Number(filters.maxAge) < 45,
    (Array.isArray(filters.metricIds) && filters.metricIds.length) || (filters.metricId && filters.metricId !== "all"),
    hasMetricSelection && Boolean(filters.metricMin),
    filters.signalMode && filters.signalMode !== "all",
    filters.roleProfileId && filters.roleProfileId !== "all",
    filters.benchmarkMode && filters.benchmarkMode !== "position",
    Boolean(filters.roleFitMin),
    Boolean(filters.roleFloorMin),
    filters.sortMetricId && filters.sortMetricId !== "minutes",
  ].filter(Boolean).length;
}
function isScoutingHighDealProbability(value = "") {
  const normalized = normalizeScoutingText(value, 80).toLowerCase();
  const numeric = Number(normalized.replace(/[^0-9.]/g, ""));
  return normalized.includes("high") || normalized.includes("likely") || (Number.isFinite(numeric) && numeric >= 60);
}
function getScoutingDaysUntil(value = "") {
  const normalized = normalizeScoutingText(value, 40);
  if (!normalized) {
    return null;
  }
  const parsed = Date.parse(normalized);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(parsed);
  target.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - today.getTime()) / 86400000);
}
function getScoutingDaysSince(value = "") {
  const daysUntil = getScoutingDaysUntil(value);
  return Number.isFinite(daysUntil) ? -daysUntil : null;
}
function isScoutingHighBudgetImpact(value = "") {
  const normalized = normalizeScoutingText(value, 180).toLowerCase();
  const numeric = Number(normalized.replace(/[^0-9.]/g, ""));
  return normalized.includes("high") || normalized.includes("major") || normalized.includes("expensive") || normalized.includes("over budget") || (Number.isFinite(numeric) && numeric >= 250000);
}
function getScoutingReportAverage(report = {}) {
  const values = [report.technical, report.tactical, report.physical, report.psychological]
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));
  return values.length ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10 : null;
}
function getScoutingSavedViewPresets() {
  return [
    {
      id: "u23-breakouts",
      name: "U23 Breakouts",
      filters: { signalMode: "breakout", maxAge: "23", roleFitMin: "70", sortMetricId: "minutes" },
    },
    {
      id: "priority-fits",
      name: "High Role Fit",
      filters: { signalMode: "priority", roleFitMin: "82" },
    },
    {
      id: "decision-ready",
      name: "Decision Ready",
      filters: { signalMode: "decision-ready", roleFitMin: "74", roleFloorMin: "50", sortMetricId: "role-fit" },
    },
    {
      id: "value-cases",
      name: "Value Cases",
      filters: { signalMode: "value", roleFitMin: "80", maxAge: "23", maxMinutes: 900 },
    },
    {
      id: "complete-role-profiles",
      name: "Complete Role Profiles",
      filters: { roleFitMin: "74", roleFloorMin: "55", sortMetricId: "role-fit" },
    },
    {
      id: "free-agents",
      name: "Free Agents",
      filters: { marketStatus: "free-agent", minMinutes: 0 },
    },
    {
      id: "contract-unknown",
      name: "Contract Unknown",
      filters: { marketStatus: "unknown" },
    },
  ];
}
function getScoutingProfileRecommendation(record, state = ensureScoutingState()) {
  const intelligence = getScoutingIntelligenceProfile(record, state);
  const roleFitScore = intelligence.roleFitScore;
  const minutes = getScoutingRecordMinutes(record);
  const age = getScoutingRecordAge(record);
  const target = findScoutingTargetByRecordId(getScoutingRecordId(record), state);
  const targetStatusLabel = getScoutingStatusOptions().find((option) => option.value === target?.status)?.label || "";
  const priorityLabel = getScoutingPriorityOptions().find((option) => option.value === target?.priority)?.label || "";
  const action =
    target?.status === "shortlist" || target?.priority === "urgent"
      ? "Move to decision meeting"
      : Number.isFinite(roleFitScore) && roleFitScore >= 82
        ? "Book live/video scout"
        : Number.isFinite(roleFitScore) && roleFitScore >= 70
          ? "Monitor next 3 matches"
          : "Keep as database watch";
  const risk =
    minutes < 450
      ? "Small sample: verify role and minutes before pushing."
      : Number.isFinite(age) && age >= 30
        ? "Age curve: check contract length and physical durability."
        : Number.isFinite(roleFitScore) && roleFitScore < 58
          ? "Role-fit risk: only pursue if tactical context explains the gap."
          : "No obvious data red flag from current scouting player database profile.";
  const question =
    getScoutingPositionGroup(record) === "GK"
      ? "Can she solve pressure, distribution and box control against our league tempo?"
      : getScoutingPositionGroup(record) === "CF"
        ? "Is the box output repeatable, or driven by team chance quality?"
        : getScoutingPositionGroup(record) === "MID"
          ? "Can she keep progression and security under pressure?"
          : "Does the role-fit translate against stronger opposition and our match model?";
  return {
    action,
    risk,
    question,
    status: targetStatusLabel ? `${targetStatusLabel}${priorityLabel ? ` / ${priorityLabel}` : ""}` : "Not in pipeline",
    signal: intelligence.signal.headline,
    signalDetail: intelligence.signal.detail,
    confidence: `${intelligence.confidence.label} (${intelligence.confidence.score}/99)`,
    confidenceDetail: intelligence.confidence.detail,
    riskDetail: intelligence.risk.detail,
    dataNeeds: intelligence.risk.needs,
  };
}
function getScoutingCompareRecordIds(state = ensureScoutingState()) {
  return normalizeScoutingRecordIds(state.compareRecordIds).slice(0, 5);
}
function isScoutingRecordInCompareSet(recordId, state = ensureScoutingState()) {
  return getScoutingCompareRecordIds(state).includes(normalizeScoutingText(recordId, 160));
}
function toggleScoutingCompareRecord(recordId) {
  const state = ensureScoutingState();
  const id = normalizeScoutingText(recordId, 160);
  if (!id) {
    return;
  }
  const record = getScoutingRecordById(id);
  if (record) {
    rememberScoutingRecordSnapshot(record, state);
  }
  const current = getScoutingCompareRecordIds(state);
  state.compareRecordIds = current.includes(id) ? current.filter((candidateId) => candidateId !== id) : [id, ...current].slice(0, 5);
  writeScoutingState();
  renderScoutingCompareSetPanelIntoDom();
  updateScoutingCompareControls();
}
function clearScoutingCompareSet() {
  const state = ensureScoutingState();
  state.compareRecordIds = [];
  writeScoutingState();
  renderScoutingCompareSetPanelIntoDom();
  updateScoutingCompareControls();
}
function createScoutingCompareSetReport() {
  if (!canEditScoutingWorkspace()) {
    return;
  }
  const state = ensureScoutingState();
  const records = getScoutingCompareRecordIds(state).map(getScoutingRecordById).filter(Boolean);
  if (!records.length) {
    return;
  }
  const rows = records
    .map((record) => {
      const intelligence = getScoutingIntelligenceProfile(record, state);
      const market = getScoutingMarketIntelligence(record, state);
      const topDriver = intelligence.signal.drivers?.[0];
      return `${getScoutingRecordName(record)}: ${intelligence.roleLabel}, role fit P${intelligence.roleFitScore || "n/a"}, ${intelligence.confidence.label} ${intelligence.confidence.score}/99, risk ${intelligence.risk.label}, top driver ${topDriver ? `${topDriver.label} P${topDriver.percentile}` : "n/a"}, ${formatScoutingNumber(getScoutingRecordMinutes(record))} minutes, market ${market.segment}.`;
    })
    .join(" ");
  const leader = [...records]
    .map((record) => ({ record, fit: getScoutingRoleFitScore(record), confidence: getScoutingIntelligenceProfile(record, state).confidence.score }))
    .sort((a, b) => (b.fit || 0) - (a.fit || 0) || (b.confidence || 0) - (a.confidence || 0))[0];
  state.activeTab = "reports";
  createScoutingReport({
    title: `Compare set memo: ${records.map(getScoutingRecordName).slice(0, 3).join(" vs ")}`,
    type: "player",
    summary: normalizeScoutingText(
      [
        `Comparison set generated from scouting player database. Players: ${records.map(getScoutingRecordName).join(", ")}.`,
        leader ? `Current leader: ${getScoutingRecordName(leader.record)} with role fit P${leader.fit || "n/a"} and confidence ${leader.confidence || "n/a"}/99.` : "",
        rows,
        "Decision prompt: validate the leader live/video, check due diligence gaps, and decide whether the value case belongs in Shadow XI or active pipeline.",
      ].join(" "),
      1200
    ),
    recommendation: leader?.fit >= 82 ? "shortlist" : "monitor",
    confidence: leader?.confidence >= 82 ? 4 : 3,
    technical: leader?.fit ? Math.max(2, Math.min(5, Math.round(leader.fit / 20))) : 3,
    tactical: leader?.fit ? Math.max(2, Math.min(5, Math.round(leader.fit / 20))) : 3,
    physical: 3,
    psychological: 3,
    scoutType: "Compare set",
    createdAt: new Date().toISOString(),
  });
}
function renderScoutingCompareSetMatrix(records = [], state = ensureScoutingState()) {
  const rows = records
    .map((record) => {
      const intelligence = getScoutingIntelligenceProfile(record, state);
      const market = getScoutingMarketIntelligence(record, state);
      const topDriver = intelligence.signal.drivers?.[0];
      const dueKnown = market.dueDiligence.filter((item) => item.status === "known").length;
      return {
        record,
        recordId: getScoutingRecordId(record),
        intelligence,
        topDriver,
        roleFloor: intelligence.floor.score,
        dueKnown,
        dueTotal: market.dueDiligence.length,
        minutes: getScoutingRecordMinutes(record),
        age: getScoutingRecordAge(record),
      };
    })
    .sort((a, b) => (b.intelligence.roleFitScore || 0) - (a.intelligence.roleFitScore || 0));
  if (!rows.length) {
    return "";
  }
  const bestFit = rows[0]?.recordId;
  const bestConfidence = [...rows].sort((a, b) => (b.intelligence.confidence.score || 0) - (a.intelligence.confidence.score || 0))[0]?.recordId;
  const bestFloor = [...rows].sort((a, b) => (b.roleFloor || 0) - (a.roleFloor || 0))[0]?.recordId;
  const bestValue = [...rows]
    .sort(
      (a, b) =>
        (b.intelligence.roleFitScore || 0) +
        (b.intelligence.confidence.score || 0) * 0.35 -
        Math.min(b.minutes || 0, 2200) / 80 -
        ((b.age || 26) - 21) * 1.5 -
        ((a.intelligence.roleFitScore || 0) + (a.intelligence.confidence.score || 0) * 0.35 - Math.min(a.minutes || 0, 2200) / 80 - ((a.age || 26) - 21) * 1.5)
    )[0]?.recordId;
  return `
    <div class="scouting-compare-matrix">
      <div class="scouting-compare-matrix-head">
        <span>Decision matrix</span>
        <strong>${escapeHtml(rows.length === 1 ? "Add another player for comparison" : "Compare role fit, evidence and risk")}</strong>
      </div>
      <div class="scouting-compare-matrix-table">
        ${rows
          .map((row) => {
            const badges = [
              row.recordId === bestFit ? "Best fit" : "",
              row.recordId === bestConfidence ? "Best evidence" : "",
              row.recordId === bestFloor ? "Best floor" : "",
              row.recordId === bestValue ? "Value angle" : "",
            ].filter(Boolean);
            return `
              <button type="button" data-open-scouting-record="${escapeHtml(row.recordId)}">
                <strong>${escapeHtml(getScoutingRecordName(row.record))}</strong>
                <span>${escapeHtml(`${row.intelligence.roleLabel} / P${row.intelligence.roleFitScore || "n/a"}`)}</span>
                <span>${escapeHtml(`${row.intelligence.confidence.label} ${row.intelligence.confidence.score}/99`)}</span>
                <span>${escapeHtml(`${row.intelligence.floor.label} ${Number.isFinite(row.roleFloor) ? `P${row.roleFloor}` : "n/a"}`)}</span>
                <span>${escapeHtml(row.topDriver ? `${row.topDriver.label} P${row.topDriver.percentile}` : "No top driver")}</span>
                <span>${escapeHtml(`${formatScoutingNumber(row.minutes)} min / ${Number.isFinite(row.age) ? `${formatScoutingNumber(row.age)} yrs` : "age n/a"}`)}</span>
                <span>${escapeHtml(`${row.dueKnown}/${row.dueTotal} DD known`)}</span>
                <em>${escapeHtml(badges.length ? badges.join(" / ") : row.intelligence.risk.label)}</em>
              </button>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}
function toggleScoutingRecordQuickView(recordId) {
  const state = ensureScoutingState();
  const id = normalizeScoutingText(recordId, 160);
  scoutingOpenRecordActionMenuId = id;
  state.databaseExpandedRecordId = state.databaseExpandedRecordId === id ? "" : id;
  writeScoutingState({ syncCentral: false });
  renderScoutingWorkspace({ preserveFocus: true });
}
function renderScoutingCompareSetPanel(state = ensureScoutingState()) {
  const records = getScoutingCompareRecordIds(state).map((recordId) => getScoutingStoredPlayerRecord(recordId, state)).filter(Boolean);
  if (!records.length) {
    return `
      <section class="scouting-compare-set is-empty" data-scouting-compare-set>
        <div>
          <span>Compare set</span>
          <strong>No players selected</strong>
          <p>Add up to five players from the database list to compare role fit, signal, confidence and risk.</p>
        </div>
      </section>
    `;
  }
  const best = [...records]
    .map((record) => ({
      record,
      intelligence: getScoutingIntelligenceProfile(record, state),
    }))
    .sort((a, b) => (b.intelligence.roleFitScore || 0) - (a.intelligence.roleFitScore || 0))[0];
  return `
    <section class="scouting-compare-set" data-scouting-compare-set>
      <div>
        <span>Compare set</span>
        <strong>${escapeHtml(`${records.length}/5 selected${best ? ` / leader ${getScoutingRecordName(best.record)} P${best.intelligence.roleFitScore || "n/a"}` : ""}`)}</strong>
        <p>${escapeHtml(best ? best.intelligence.signal.headline : "Use compare to separate similar profiles before shortlisting.")}</p>
      </div>
      <div class="scouting-compare-pills">
        ${records
          .map((record) => {
            const intelligence = getScoutingIntelligenceProfile(record, state);
            return `
              <button type="button" data-open-scouting-record="${escapeHtml(getScoutingRecordId(record))}">
                <strong>${escapeHtml(getScoutingRecordName(record))}</strong>
                <span>${escapeHtml(`${intelligence.roleLabel} / P${intelligence.roleFitScore || "n/a"} / ${intelligence.confidence.label}`)}</span>
              </button>
            `;
          })
          .join("")}
        <button type="button" class="scouting-secondary-button" data-clear-scouting-compare-set>Clear</button>
        <button type="button" class="scouting-primary-button" data-create-scouting-compare-report>Create compare memo</button>
      </div>
      ${renderScoutingCompareSetMatrix(records, state)}
    </section>
  `;
}
function renderScoutingCompareSetPanelIntoDom() {
  const panel = ui.scoutingWorkspace?.querySelector("[data-scouting-compare-set]");
  if (!panel) {
    return;
  }
  panel.outerHTML = renderScoutingCompareSetPanel(ensureScoutingState());
}
function updateScoutingCompareControls() {
  const state = ensureScoutingState();
  ui.scoutingWorkspace
    ?.querySelectorAll(".scouting-record-actions [data-toggle-scouting-record-compare]")
    ?.forEach((button) => {
      const active = isScoutingRecordInCompareSet(button.dataset.toggleScoutingRecordCompare, state);
      button.classList.toggle("is-active", active);
      button.textContent = active ? "Compare ✓" : "Compare";
    });
}
function getScoutingSeasonInsights(record, playerRows = []) {
  const rows = (playerRows.length ? playerRows : getScoutingRecordsForPlayer(record))
    .map((row) => ({
      record: row,
      fit: getScoutingRoleFitScore(row),
      minutes: getScoutingRecordMinutes(row),
      season: getScoutingRecordSeason(row),
      team: getScoutingRecordTeam(row),
    }))
    .filter((row) => row.record)
    .slice(0, 10);
  const current = rows[0];
  const previous = rows[1];
  const best = [...rows].filter((row) => Number.isFinite(row.fit)).sort((a, b) => b.fit - a.fit)[0] || current;
  const trend =
    current && previous && Number.isFinite(current.fit) && Number.isFinite(previous.fit)
      ? current.fit - previous.fit
      : null;
  const trendLabel =
    Number.isFinite(trend)
      ? trend > 6
        ? `Rising +${formatScoutingNumber(trend)}`
        : trend < -6
          ? `Dropping ${formatScoutingNumber(trend)}`
          : `Stable ${trend >= 0 ? "+" : ""}${formatScoutingNumber(trend)}`
      : "No trend yet";
  const reliability =
    current?.minutes >= 1800
      ? "Full-season sample"
      : current?.minutes >= 900
        ? "Useful sample"
        : current?.minutes >= 450
          ? "Moderate sample"
          : "Small sample";
  return {
    trendLabel,
    reliability,
    bestSeason: best ? `${best.season || "Unknown season"} / ${best.team || "No club"}${Number.isFinite(best.fit) ? ` / P${best.fit}` : ""}` : "No season profile",
    seasonCount: rows.length,
  };
}
function normalizeScoutingProfileSpiderSeasonMode(value) {
  return scoutingProfileSpiderService.normalizeSeasonMode(value);
}
function getScoutingProfileSpiderSeasonSelectValue(context = {}) {
  return scoutingProfileSpiderService.getSeasonSelectValue(context);
}
function getScoutingProfileSpiderSeasonOptions(rows = [], context = {}) {
  return scoutingProfileSpiderService.getSeasonOptions(rows, context);
}
function getScoutingProfileSpiderRows(record, playerRows = []) {
  return scoutingProfileSpiderService.getRows(record, playerRows);
}
function getScoutingWeightedAverageValue(rows = [], getter, weightGetter = getScoutingRecordMinutes) {
  return scoutingProfileSpiderService.getWeightedAverageValue(rows, getter, weightGetter);
}
function getScoutingAverageMetricQuality(rows = [], metricId) {
  return scoutingProfileSpiderService.getAverageMetricQuality(rows, metricId);
}
function getScoutingAverageMetricIds(rows = []) {
  return scoutingProfileSpiderService.getAverageMetricIds(rows);
}
function buildScoutingMinutesWeightedAverageRecord(rows = [], fallbackRecord = null) {
  return scoutingProfileSpiderService.buildMinutesWeightedAverageRecord(rows, fallbackRecord);
}
function getScoutingProfileSpiderTrend(rows = [], roleProfileId = "") {
  return scoutingProfileSpiderService.getTrend(rows, roleProfileId);
}
function getScoutingProfileSpiderContext(record, playerRows = [], roleProfileId = "") {
  return scoutingProfileSpiderService.getContext(record, playerRows, roleProfileId);
}
function getScoutingSeasonSortValue(record) {
  const season = getScoutingRecordSeason(record);
  const years = (season.match(/\d{4}/g) || []).map((value) => Number(value)).filter((value) => Number.isFinite(value));
  if (years.length) {
    return Math.max(...years);
  }
  const updated = Date.parse(normalizeScoutingText(record?.updatedAt || record?.updated_at, 80));
  return Number.isFinite(updated) ? updated : 0;
}
function getScoutingTrendRows(record, template, playerRows = []) {
  const rows = (playerRows.length ? playerRows : getScoutingRecordsForPlayer(record))
    .slice()
    .sort((a, b) => getScoutingSeasonSortValue(a) - getScoutingSeasonSortValue(b))
    .slice(-5);
  if (rows.length < 2 || !template?.length) {
    return [];
  }
  return getScoutingRoleMetricRows(record, template)
    .filter((row) => Number.isFinite(row.percentile))
    .sort((a, b) => (b.weightedScore || 0) - (a.weightedScore || 0))
    .slice(0, 4)
    .map((metricRow) => {
      const points = rows
        .map((row) => ({
          season: getScoutingRecordSeason(row) || "Season",
          minutes: getScoutingRecordMinutes(row),
          value: getScoutingMetricValue(row, metricRow.metricId),
          percentile: getScoutingTemplatePercentile(row, metricRow, "league-season-position"),
        }))
        .filter((point) => Number.isFinite(point.percentile));
      if (points.length < 2) {
        return null;
      }
      const first = points[0];
      const last = points[points.length - 1];
      const delta = last.percentile - first.percentile;
      const sampleWeight = Math.min(1, points.reduce((sum, point) => sum + Math.min(point.minutes || 0, 900), 0) / Math.max(points.length * 900, 1));
      return {
        ...metricRow,
        points,
        delta,
        sampleWeight,
        label: getScoutingTrendDirectionLabel(delta, sampleWeight),
      };
    })
    .filter(Boolean);
}
function renderScoutingTrendSparkline(points = []) {
  if (points.length < 2) {
    return "";
  }
  const width = 132;
  const height = 34;
  const coordinates = points.map((point, index) => {
    const x = points.length === 1 ? width / 2 : (index / (points.length - 1)) * width;
    const y = height - (Math.max(1, Math.min(99, point.percentile)) / 100) * height;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return `
    <svg class="scouting-trend-sparkline" viewBox="0 0 ${width} ${height}" role="img" aria-label="Metric trend">
      <polyline points="${coordinates.join(" ")}" />
      ${coordinates.map((point) => {
        const [x, y] = point.split(",");
        return `<circle cx="${x}" cy="${y}" r="2.2" />`;
      }).join("")}
    </svg>
  `;
}
function renderScoutingTrendPanel(record, template, playerRows = []) {
  const trends = getScoutingTrendRows(record, template, playerRows);
  return `
    <section class="scouting-profile-metrics scouting-trend-panel">
      <h3>Role metric trends</h3>
      <div class="scouting-trend-grid">
        ${
          trends.length
            ? trends
                .map(
                  (trend) => `
                    <article>
                      <div>
                        <span>${escapeHtml(trend.metric.label)}</span>
                        <strong>${escapeHtml(trend.label)}</strong>
                        <em>${escapeHtml(`${trend.points.length} seasons / sample-weight ${Math.round(trend.sampleWeight * 100)}%`)}</em>
                      </div>
                      ${renderScoutingTrendSparkline(trend.points)}
                    </article>
                  `
                )
                .join("")
            : `<p class="scouting-muted">Need at least two seasons with role metric data to show trend flags.</p>`
        }
      </div>
    </section>
  `;
}
function renderScoutingCalibrationPanel(record, state = ensureScoutingState(), roleProfileId = "") {
  const intelligence = getScoutingIntelligenceProfile(record, state, roleProfileId);
  const template = getScoutingRadarTemplate(record, roleProfileId);
  const rows = getScoutingRoleMetricRows(record, template)
    .filter((row) => Number.isFinite(row.percentile))
    .sort((a, b) => (b.weightedScore || 0) - (a.weightedScore || 0))
    .slice(0, 6);
  return `
    <section class="scouting-profile-metrics scouting-calibration-panel">
      <h3>Calibration and benchmark</h3>
      <div class="scouting-calibration-summary">
        <article>
          <span>Calibration read</span>
          <strong>${escapeHtml(intelligence.calibration.label)}</strong>
          <em>${escapeHtml(intelligence.calibration.benchmark)}</em>
        </article>
        <article>
          <span>League factor</span>
          <strong>${escapeHtml(formatScoutingNumber(intelligence.calibration.leagueFactor))}</strong>
          <em>${escapeHtml(getScoutingRecordLeague(record) || "League unknown")}</em>
        </article>
        <article>
          <span>Role fit movement</span>
          <strong>${escapeHtml(Number.isFinite(intelligence.calibration.delta) ? `${intelligence.calibration.delta >= 0 ? "+" : ""}${intelligence.calibration.delta}` : "n/a")}</strong>
          <em>${escapeHtml(`Raw P${intelligence.calibration.rawRoleFitScore || "n/a"} -> calibrated P${intelligence.roleFitScore || "n/a"}`)}</em>
        </article>
        <article>
          <span>Local sample</span>
          <strong>${escapeHtml(intelligence.calibration.localSampleAverage || "n/a")}</strong>
          <em>average league/season/position rows</em>
        </article>
      </div>
      <div class="scouting-calibration-rows">
        ${
          rows.length
            ? rows
                .map((row) => {
                  const raw = getScoutingBenchmarkPercentile(record, row.metricId, "position", row.direction || row.desiredDirection || "higher");
                  const local = getScoutingBenchmarkPercentile(record, row.metricId, "league-season-position", row.direction || row.desiredDirection || "higher");
                  const sample = getScoutingBenchmarkSampleSize(record, row.metricId, "league-season-position");
                  return `
                    <p>
                      <strong>${escapeHtml(row.metric.label)}</strong>
                      <span>${escapeHtml(`calibrated P${row.percentile} / raw P${Number.isFinite(raw) ? raw : "n/a"} / local P${Number.isFinite(local) ? local : "n/a"} / sample ${sample}`)}</span>
                    </p>
                  `;
                })
                .join("")
            : `<p class="scouting-muted">No calibrated role metrics available yet.</p>`
        }
      </div>
    </section>
  `;
}
function getScoutingDataReadinessStatus(score) {
  return scoutingProfileDecisionService.getDataReadinessStatus(score);
}
function getScoutingPlayerDataReadiness(record, state = ensureScoutingState(), roleProfileId = "") {
  return scoutingProfileDecisionService.getPlayerDataReadiness(record, state, roleProfileId);
}
function getScoutingDecisionGate(record, state = ensureScoutingState(), roleProfileId = "") {
  return scoutingProfileDecisionService.getDecisionGate(record, state, roleProfileId);
}
function renderScoutingDecisionGateCard(record, state = ensureScoutingState(), roleProfileId = "") {
  return scoutingProfileDecisionService.renderDecisionGateCard(record, state, roleProfileId);
}
function renderScoutingDataReadinessPanel(record, state = ensureScoutingState(), roleProfileId = "") {
  const readiness = getScoutingPlayerDataReadiness(record, state, roleProfileId);
  return `
    <section class="scouting-profile-metrics scouting-data-readiness">
      <h3>Data readiness</h3>
      <div class="scouting-data-readiness-head">
        <div>
          <span>Readiness score</span>
          <strong>${escapeHtml(`${readiness.label} / ${readiness.score}%`)}</strong>
          <em>${escapeHtml(readiness.weakest ? `Next data need: ${readiness.weakest.label}` : "No major data need")}</em>
        </div>
      </div>
      <div class="scouting-data-readiness-grid">
        ${readiness.items
          .map(
            (item) => `
              <article class="is-${escapeHtml(item.status)}">
                <span>${escapeHtml(item.label)}</span>
                <strong>${escapeHtml(item.status === "ready" ? "OK" : item.status === "partial" ? "Partial" : "Missing")}</strong>
                <p>${escapeHtml(item.detail)}</p>
              </article>
            `
          )
          .join("")}
      </div>
    </section>
  `;
}
function getScoutingPlayerIdentityAudit(record) {
  const trace = getScoutingRecordSourceTrace(record);
  const identityId = getScoutingRecordPlayerIdentityId(record);
  const sourceId = getScoutingRecordPlayerSourceId(record) || normalizeScoutingText(trace.sourcePlayerId || trace.source_player_id, 160);
  const identitySource = normalizeScoutingText(trace.identitySource, 40);
  const dateOfBirth = getScoutingRecordDateOfBirth(record);
  const nationality = getScoutingRecordNationalityMeta(record);
  const sourceRecordId = getScoutingRecordSourceId(record);
  const sourceFileName = normalizeScoutingText(trace.sourceFileName, 180);
  const batchId = normalizeScoutingText(trace.importBatchId, 100);
  const rowNumber = normalizeScoutingText(trace.sourceRowNumber, 40);
  const importedAt = formatScoutingImportSummaryDate(trace.importedAt || trace.uploadedAt || "");
  const warnings = [];
  if (!dateOfBirth) {
    warnings.push("Missing date of birth");
  }
  if (!nationality.code || nationality.code === "N/A") {
    warnings.push("Missing nationality");
  }
  if (identitySource === "derived" || !identitySource) {
    warnings.push("Derived player identity");
  }
  if (!sourceRecordId) {
    warnings.push("Missing season/source row key");
  }
  const tone = warnings.length ? (warnings.length >= 3 ? "risk" : "watch") : "ready";
  const label = tone === "ready" ? "Identity locked" : tone === "risk" ? "Identity risk" : "Identity needs review";
  return {
    tone,
    label,
    detail:
      tone === "ready"
        ? "This player has enough identity and row lineage to merge future imports safely."
        : "Complete identity fields before relying on this profile for weekly database updates.",
    warnings,
    items: [
      {
        label: "Player identity",
        value: identityId || "Missing",
        detail: identitySource === "derived" ? "Derived from name, date of birth and nationality." : "Mapped identity key.",
      },
      {
        label: "External source ID",
        value: sourceId && identitySource !== "derived" ? "Mapped" : "Not mapped",
        detail: sourceId && identitySource !== "derived" ? sourceId : "Add a stable external player ID when available.",
      },
      {
        label: "DOB / nationality",
        value: `${dateOfBirth || "No DOB"} / ${nationality.code || "N/A"}`,
        detail: nationality.label || "Nationality is missing.",
      },
      {
        label: "Season row key",
        value: sourceRecordId || "Missing",
        detail: "Used with season, league and team to replace the correct row.",
      },
      {
        label: "Import batch",
        value: batchId || "Local / pending",
        detail: importedAt || "No uploaded timestamp found.",
      },
      {
        label: "Database row trace",
        value: rowNumber ? `Row ${rowNumber}` : "No row number",
        detail: sourceFileName ? "Scouting player database upload trace available." : "No upload trace available.",
      },
    ],
  };
}
function renderScoutingIdentityAuditPanel(record) {
  const audit = getScoutingPlayerIdentityAudit(record);
  return `
    <section class="scouting-profile-metrics scouting-identity-audit is-${escapeHtml(audit.tone)}">
      <div class="scouting-identity-audit-head">
        <div>
          <span>Identity & lineage</span>
          <strong>${escapeHtml(audit.label)}</strong>
          <p>${escapeHtml(audit.detail)}</p>
        </div>
        <em>${escapeHtml(audit.warnings.length ? audit.warnings.join(" / ") : "No identity warnings")}</em>
      </div>
      <div class="scouting-identity-audit-grid">
        ${audit.items
          .map(
            (item) => `
              <article>
                <span>${escapeHtml(item.label)}</span>
                <strong>${escapeHtml(item.value)}</strong>
                <p>${escapeHtml(item.detail)}</p>
              </article>
            `
          )
          .join("")}
      </div>
    </section>
  `;
}
function getScoutingComparablePlayers(record, limit = 4) {
  const recordId = getScoutingRecordId(record);
  const template = getScoutingRadarTemplate(record);
  const base = template
    .map((item) => ({ metricId: item.metricId, percentile: getScoutingTemplatePercentile(record, item), templateItem: item }))
    .filter((item) => Number.isFinite(item.percentile));
  if (base.length < 2) {
    return [];
  }
  const group = getScoutingPositionGroup(record);
  return (getScoutingDatabase()?.records || [])
    .filter((candidate) => getScoutingRecordId(candidate) !== recordId && getScoutingPositionGroup(candidate) === group)
    .map((candidate) => {
      const candidateValues = base
        .map((item) => {
          const percentile = getScoutingTemplatePercentile(candidate, item.templateItem);
          return Number.isFinite(percentile) ? Math.abs(percentile - item.percentile) : null;
        })
        .filter((value) => Number.isFinite(value));
      if (candidateValues.length < 2) {
        return null;
      }
      const similarity = Math.max(1, Math.round(100 - candidateValues.reduce((sum, value) => sum + value, 0) / candidateValues.length));
      return {
        record: candidate,
        similarity,
        fit: getScoutingRoleFitScore(candidate),
        signal: getScoutingBestSignal(candidate),
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.similarity - a.similarity || (b.fit || 0) - (a.fit || 0))
    .slice(0, limit);
}
function getScoutingSlotRecommendationRows(slot, state = ensureScoutingState(), limit = 5) {
  if (!slot || !isScoutingDatabaseLoaded()) {
    return [];
  }
  const existingSlotIds = new Set(getScoutingShadowSlotRecordIds(slot.id, state));
  const allShadowIds = new Set(getScoutingAllShadowRecordIds(state));
  const favoriteIds = new Set(normalizeScoutingRecordIds(state.favoriteRecordIds));
  const pipelineIds = new Set(getScoutingTargetedRecordIds(state));
  const candidateRecords = getScoutingDatabase()?.records || [];
  return candidateRecords
    .filter((record) => {
      const recordId = getScoutingRecordId(record);
      const tokens = getScoutingPositionTokens(record);
      return (
        recordId &&
        !existingSlotIds.has(recordId) &&
        getScoutingRecordMinutes(record) >= 450 &&
        (tokens.includes(slot.position) || tokens.includes(slot.label))
      );
    })
    .map((record) => {
      const recordId = getScoutingRecordId(record);
      const fit = getScoutingRoleFitScore(record);
      const age = getScoutingRecordAge(record);
      const minutes = getScoutingRecordMinutes(record);
      const score =
        (Number.isFinite(fit) ? fit : 0) +
        (favoriteIds.has(recordId) ? 5 : 0) +
        (pipelineIds.has(recordId) ? 6 : 0) +
        (allShadowIds.has(recordId) ? -3 : 0) +
        (Number.isFinite(age) && age <= 23 ? 3 : 0) +
        (minutes <= 1600 ? 2 : 0);
      return {
        record,
        recordId,
        slot,
        fit,
        age,
        minutes,
        score,
        signal: getScoutingBestSignal(record),
        isFavorite: favoriteIds.has(recordId),
        isPipeline: pipelineIds.has(recordId),
        isShadow: allShadowIds.has(recordId),
      };
    })
    .filter((item) => Number.isFinite(item.fit))
    .sort((a, b) => b.score - a.score || (b.fit || 0) - (a.fit || 0))
    .slice(0, limit);
}
function getScoutingGlobalRecruitmentQueue(state = ensureScoutingState(), limit = 8) {
  const seen = new Set();
  return scoutingShadowSlots
    .flatMap((slot) => {
      const depth = getScoutingShadowSlotRecordIds(slot.id, state).length;
      const urgencyBoost = depth === 0 ? 10 : depth === 1 ? 5 : depth === 2 ? 2 : 0;
      return getScoutingSlotRecommendationRows(slot, state, 3).map((item) => ({
        ...item,
        slotDepth: depth,
        queueScore: item.score + urgencyBoost,
      }));
    })
    .sort((a, b) => b.queueScore - a.queueScore || (b.fit || 0) - (a.fit || 0))
    .filter((item) => {
      if (seen.has(item.recordId)) {
        return false;
      }
      seen.add(item.recordId);
      return true;
    })
    .slice(0, limit);
}
function renderScoutingRecruitmentQueue(state) {
  const rows = getScoutingGlobalRecruitmentQueue(state, 8);
  const openSlots = scoutingShadowSlots.filter((slot) => !getScoutingShadowSlotRecordIds(slot.id, state).length);
  return `
    <div class="scouting-cockpit-queue">
      <div class="scouting-cockpit-queue-head">
        <div>
          <span>Auto shortlist</span>
          <h3>${rows.length ? "Best next recruitment actions" : "No auto recommendations yet"}</h3>
        </div>
        <p>${escapeHtml(
          openSlots.length
            ? `Open roles first: ${openSlots.slice(0, 4).map((slot) => slot.label).join(", ")}${openSlots.length > 4 ? "..." : ""}`
            : "Every role has at least one player. Now build depth and rank candidates."
        )}</p>
      </div>
      <div class="scouting-cockpit-queue-grid">
        ${
          rows.length
            ? rows
                .map(
                  (item) => `
                    <article>
                      <button type="button" class="scouting-queue-player" data-open-scouting-record="${escapeHtml(item.recordId)}">
                        <span>${escapeHtml(item.slot.label)} / ${escapeHtml(item.slot.position)}</span>
                        <strong>${escapeHtml(getScoutingRecordName(item.record))}</strong>
                        <em>${escapeHtml(getScoutingRecordTeam(item.record) || getScoutingRecordLeague(item.record))}</em>
                      </button>
                      <div>
                        <span>${escapeHtml(getScoutingRoleFitLabel(item.fit))} / P${escapeHtml(item.fit)}</span>
                        <span>${escapeHtml(item.signal ? `${item.signal.metric.label} P${item.signal.percentile}` : "No standout signal")}</span>
                      </div>
                      <button
                        type="button"
                        class="scouting-secondary-button"
                        data-add-scouting-record-to-shadow="${escapeHtml(item.recordId)}"
                        data-scouting-shadow-slot-id="${escapeHtml(item.slot.id)}"
                      >
                        Add to ${escapeHtml(item.slot.label)}
                      </button>
                    </article>
                  `
                )
                .join("")
            : `<p class="scouting-muted">Load the database and choose a Shadow XI role to generate recommendations.</p>`
        }
      </div>
    </div>
  `;
}
function renderScoutingNextActionCenter(state, options = {}) {
  const includeRecommendations = options.includeRecommendations !== false;
  const targets = getScoutingTargets(state);
  const urgentTargets = targets
    .map((target) => ({ target, record: getScoutingTargetRecord(target) }))
    .filter((item) => item.record && ["urgent", "high"].includes(item.target.priority));
  const queueRows = includeRecommendations ? getScoutingGlobalRecruitmentQueue(state, 4) : [];
  const openSlots = scoutingShadowSlots.filter((slot) => !getScoutingShadowSlotRecordIds(slot.id, state).length);
  const targetCount = targets.length;
  return `
    <section class="scouting-next-actions">
      <article class="is-primary">
        <span>Role coverage</span>
        <h2>${openSlots.length ? `${openSlots.length} open ${openSlots.length === 1 ? "role" : "roles"}` : "Role coverage complete"}</h2>
        <div class="scouting-coverage-strip">${scoutingShadowSlots.map((slot) => {
          const open = openSlots.includes(slot);
          return `<span class="${open ? "is-open" : "is-covered"}">${escapeHtml(slot.label)}<span class="scouting-sr-only">${open ? " open" : " covered"}</span></span>`;
        }).join("")}</div>
      </article>
      <article>
        <span>Pipeline</span>
        <h2>${targetCount}</h2>
        <p>${escapeHtml(urgentTargets.length ? `${urgentTargets.length} high priority` : "No urgent targets")}</p>
      </article>
      ${includeRecommendations ? `
        <article>
          <span>Suggested target</span>
          <h2>${escapeHtml(queueRows[0] ? getScoutingRecordName(queueRows[0].record) : "None")}</h2>
          <p>${escapeHtml(queueRows[0] ? `${queueRows[0].slot.label} / P${queueRows[0].fit}` : "Add filters or load database recommendations.")}</p>
        </article>
      ` : ""}
      <div class="scouting-next-action-list">
        ${
          urgentTargets.length || queueRows.length
            ? [...urgentTargets.slice(0, 3).map((item) => ({ type: "target", ...item })), ...queueRows.map((item) => ({ type: "queue", ...item }))]
                .slice(0, 5)
                .map((item) => {
                  const record = item.record;
                  const recordId = getScoutingRecordId(record);
                  const title = getScoutingRecordName(record);
                  const label = item.type === "target" ? "Pipeline follow-up" : `${item.slot.label} recommendation`;
                  const detail = item.type === "target" ? `${item.target.status} / ${item.target.priority}` : `Role fit P${item.fit}`;
                  return `
                    <button type="button" data-open-scouting-record="${escapeHtml(recordId)}">
                      <span>${escapeHtml(label)}</span>
                      <strong>${escapeHtml(title)}</strong>
                      <em>${escapeHtml(detail)}</em>
                    </button>
                  `;
                })
                .join("")
            : ""
        }
      </div>
    </section>
  `;
}
function renderScoutingBudgetBoard(state = ensureScoutingState()) {
  const activeTargets = getScoutingTargets(state)
    .map((target) => ({
      target,
      record: getScoutingTargetRecord(target),
    }))
    .filter((item) => item.record && !["rejected", "archived", "signed"].includes(item.target.status))
    .map((item) => ({
      ...item,
      market: getScoutingMarketInfo(getScoutingRecordId(item.record), state),
      fit: getScoutingRoleFitScore(item.record),
    }));
  if (!activeTargets.length) return "";
  const budgeted = activeTargets.filter((item) => item.market.estimatedFee || item.market.salaryRange || item.market.budgetImpact);
  const highProbability = activeTargets.filter((item) => isScoutingHighDealProbability(item.market.dealProbability));
  return `
    <section class="scouting-budget-board">
      <div class="scouting-budget-head">
        <div>
          <span>Budget board</span>
          <h2>${budgeted.length ? `${budgeted.length} costed target${budgeted.length === 1 ? "" : "s"}` : "No costed targets yet"}</h2>
        </div>
        <p>${escapeHtml(`${activeTargets.length} active pipeline targets / ${highProbability.length} high-probability deals`)}</p>
      </div>
      <div class="scouting-budget-grid">
        ${
          activeTargets.length
            ? activeTargets
                .slice(0, 8)
                .map(
                  (item) => `
                    <button type="button" data-open-scouting-record="${escapeHtml(getScoutingRecordId(item.record))}">
                      <span>${escapeHtml(item.target.status)} / ${escapeHtml(item.target.priority)}</span>
                      <strong>${escapeHtml(getScoutingRecordName(item.record))}</strong>
                      <em>${escapeHtml([
                        item.market.estimatedFee ? `Fee ${item.market.estimatedFee}` : "Fee unknown",
                        item.market.salaryRange ? `Salary ${item.market.salaryRange}` : "Salary unknown",
                        item.market.dealProbability ? `Deal ${item.market.dealProbability}` : "Probability unknown",
                      ].join(" / "))}</em>
                      <small>${escapeHtml(item.market.budgetImpact || `Role fit ${Number.isFinite(item.fit) ? `P${item.fit}` : "n/a"}`)}</small>
                    </button>
                  `
                )
                .join("")
            : `<p class="scouting-muted">No active pipeline costs.</p>`
        }
      </div>
    </section>
  `;
}
function renderScoutingMarketRadar(records) {
  const state = ensureScoutingState();
  const candidatePool = records.slice(0, SCOUTING_ADVANCED_PANEL_RECORD_LIMIT).map((record) => ({
    record,
    recordId: getScoutingRecordId(record),
    fit: getScoutingRoleFitScore(record),
    age: getScoutingRecordAge(record),
    minutes: getScoutingRecordMinutes(record),
    signal: getScoutingBestSignal(record),
  }));
  const favorites = new Set(normalizeScoutingRecordIds(state.favoriteRecordIds));
  const pipeline = new Set(getScoutingTargetedRecordIds(state));
  const shadow = new Set(getScoutingAllShadowRecordIds(state));
  const cards = [
    {
      label: "Best role fit",
      record: [...candidatePool].filter((item) => Number.isFinite(item.fit)).sort((a, b) => b.fit - a.fit)[0],
      detail: (item) => `${getScoutingRoleFitLabel(item.fit)} / P${item.fit}`,
    },
    {
      label: "Breakout watch",
      record: [...candidatePool]
        .filter((item) => Number.isFinite(item.age) && item.age <= 23 && Number.isFinite(item.fit))
        .sort((a, b) => b.fit - a.fit || a.age - b.age)[0],
      detail: (item) => `${formatScoutingNumber(item.age)} yrs / P${item.fit}`,
    },
    {
      label: "Value angle",
      record: [...candidatePool]
        .filter((item) => Number.isFinite(item.fit) && item.fit >= 70 && item.minutes <= 1600)
        .sort((a, b) => b.fit - a.fit || a.minutes - b.minutes)[0],
      detail: (item) => `${formatScoutingNumber(item.minutes)} min / P${item.fit}`,
    },
    {
      label: "Already on radar",
      record: candidatePool.find((item) => favorites.has(item.recordId) || pipeline.has(item.recordId) || shadow.has(item.recordId)),
      detail: (item) =>
        `${favorites.has(item.recordId) ? "Favorite" : pipeline.has(item.recordId) ? "Pipeline" : "Shadow XI"} / ${
          Number.isFinite(item.fit) ? `P${item.fit}` : "No fit"
        }`,
    },
  ].filter((card) => card.record);
  return `
    <section class="scouting-market-radar" data-scouting-market-radar>
      ${
        cards.length
          ? cards
              .map(
                (card) => `
                  <button type="button" data-open-scouting-record="${escapeHtml(card.record.recordId)}">
                    <span>${escapeHtml(card.label)}</span>
                    <strong>${escapeHtml(getScoutingRecordName(card.record.record))}</strong>
                    <em>${escapeHtml(card.detail(card.record))}</em>
                  </button>
                `
              )
              .join("")
          : `<p class="scouting-muted">No market radar cards for this filter set yet.</p>`
      }
    </section>
  `;
}
function getScoutingDatabaseBriefCards(records = [], state = ensureScoutingState()) {
  const reports = getScoutingReports(state);
  const reportTargetIds = new Set(reports.map((report) => normalizeScoutingText(report.targetId, 120)).filter(Boolean));
  const pool = records.slice(0, SCOUTING_ADVANCED_PANEL_RECORD_LIMIT).map((record) => {
    const recordId = getScoutingRecordId(record);
    const intelligence = getScoutingIntelligenceProfile(record, state);
    const target = findScoutingTargetByRecordId(recordId, state);
    const market = getScoutingMarketIntelligence(record, state);
    const gate = getScoutingDecisionGate(record, state);
    return {
      record,
      recordId,
      intelligence,
      target,
      market,
      gate,
      age: getScoutingRecordAge(record),
      minutes: getScoutingRecordMinutes(record),
      dataNeedCount: intelligence.risk.needs.length,
      hasReport: target ? reportTargetIds.has(target.id) : false,
    };
  });
  const valueCases = pool
    .filter(
      (item) =>
        Number.isFinite(item.intelligence.roleFitScore) &&
        item.intelligence.roleFitScore >= 80 &&
        item.intelligence.confidence.score >= 66 &&
        Number.isFinite(item.age) &&
        item.age <= 23 &&
        item.minutes <= 900
    )
    .sort((a, b) => b.intelligence.roleFitScore - a.intelligence.roleFitScore || b.intelligence.confidence.score - a.intelligence.confidence.score);
  const trapWatch = pool
    .filter((item) => item.intelligence.roleFitScore >= 76 && item.intelligence.confidence.score < 66)
    .sort((a, b) => b.intelligence.roleFitScore - a.intelligence.roleFitScore || a.intelligence.confidence.score - b.intelligence.confidence.score);
  const dataGaps = pool
    .filter((item) => item.dataNeedCount >= 2 && item.intelligence.roleFitScore >= 68)
    .sort((a, b) => b.dataNeedCount - a.dataNeedCount || b.intelligence.roleFitScore - a.intelligence.roleFitScore);
  const completeProfiles = pool
    .filter(
      (item) =>
        Number.isFinite(item.intelligence.roleFitScore) &&
        item.intelligence.roleFitScore >= 74 &&
        Number.isFinite(item.intelligence.floor.score) &&
        item.intelligence.floor.score >= 55 &&
        item.intelligence.confidence.score >= 66
    )
    .sort((a, b) => b.intelligence.roleFitScore - a.intelligence.roleFitScore || b.intelligence.floor.score - a.intelligence.floor.score);
  const decisionGates = pool
    .filter((item) => item.gate.tone === "ready" || item.gate.tone === "market")
    .sort(
      (a, b) =>
        (a.gate.tone === "ready" ? -1 : 0) - (b.gate.tone === "ready" ? -1 : 0) ||
        b.intelligence.roleFitScore - a.intelligence.roleFitScore
    );
  const reportQueue = pool
    .filter((item) => item.target && !item.hasReport && item.intelligence.roleFitScore >= 70)
    .sort((a, b) => b.intelligence.roleFitScore - a.intelligence.roleFitScore || b.intelligence.confidence.score - a.intelligence.confidence.score);
  return [
    {
      tone: "opportunity",
      label: "Value cases",
      title: valueCases.length ? `${valueCases.length} undervalued profile${valueCases.length === 1 ? "" : "s"}` : "No value case in this view",
      detail: valueCases[0]
        ? `${getScoutingRecordName(valueCases[0].record)}: P${valueCases[0].intelligence.roleFitScore}, ${valueCases[0].confidence?.label || valueCases[0].intelligence.confidence.label}, ${formatScoutingNumber(valueCases[0].minutes)} min.`
        : "Try U23, low minutes and high role-fit filters.",
      item: valueCases[0],
      action: "Compare",
    },
    {
      tone: "warning",
      label: "Trap watch",
      title: trapWatch.length ? `${trapWatch.length} high-fit / low-confidence case${trapWatch.length === 1 ? "" : "s"}` : "No obvious trap in this view",
      detail: trapWatch[0]
        ? `${getScoutingRecordName(trapWatch[0].record)} needs evidence: ${trapWatch[0].intelligence.confidence.detail}`
        : "Confidence, sample-size and data-quality look acceptable.",
      item: trapWatch[0],
      action: "Open",
    },
    {
      tone: "risk",
      label: "Data gaps",
      title: dataGaps.length ? `${dataGaps.length} useful profile${dataGaps.length === 1 ? "" : "s"} need data` : "No major role-data gaps",
      detail: dataGaps[0]
        ? `${getScoutingRecordName(dataGaps[0].record)} needs ${dataGaps[0].intelligence.risk.needs.slice(0, 3).join(", ")}.`
        : "Role spiders have enough columns for this result set.",
      item: dataGaps[0],
      action: "Quick view",
    },
    {
      tone: "opportunity",
      label: "Complete profiles",
      title: completeProfiles.length ? `${completeProfiles.length} balanced role fit${completeProfiles.length === 1 ? "" : "s"}` : "No complete profile in this view",
      detail: completeProfiles[0]
        ? `${getScoutingRecordName(completeProfiles[0].record)}: role fit P${completeProfiles[0].intelligence.roleFitScore}, floor P${completeProfiles[0].intelligence.floor.score}.`
        : "Use the complete role profile preset or lower min role floor.",
      item: completeProfiles[0],
      action: "Compare",
    },
    {
      tone: decisionGates[0]?.gate.tone === "market" ? "warning" : "opportunity",
      label: "Decision gate",
      title: decisionGates.length ? `${decisionGates.length} decision case${decisionGates.length === 1 ? "" : "s"}` : "No decision-ready case",
      detail: decisionGates[0]
        ? `${getScoutingRecordName(decisionGates[0].record)}: ${decisionGates[0].gate.title}.`
        : "Need stronger evidence, role floor or market due diligence.",
      item: decisionGates[0],
      action: decisionGates[0]?.gate.tone === "market" ? "Quick view" : "Create memo",
    },
    {
      tone: "urgent",
      label: "Report queue",
      title: reportQueue.length ? `${reportQueue.length} pipeline target${reportQueue.length === 1 ? "" : "s"} need memo` : "No missing pipeline memos",
      detail: reportQueue[0]
        ? `${getScoutingRecordName(reportQueue[0].record)} is ${reportQueue[0].target.status}/${reportQueue[0].target.priority} without a report draft.`
        : "Active pipeline targets in this view have memo coverage.",
      item: reportQueue[0],
      action: "Create memo",
    },
  ];
}
function renderScoutingDatabaseIntelligenceBrief(records = [], state = ensureScoutingState(), options = {}) {
  const cards = getScoutingDatabaseBriefCards(records, state);
  const totalCount = Math.max(records.length, Math.floor(Number(options.totalCount) || 0));
  return `
    <section class="scouting-intelligence-brief" data-scouting-intelligence-brief>
      <div class="scouting-intelligence-brief-head">
        <span>Database intelligence brief</span>
        <strong>${escapeHtml(`${totalCount.toLocaleString("en-US")} players in current view`)}</strong>
      </div>
      <div class="scouting-intelligence-brief-grid">
        ${cards
          .map((card) => {
            const recordId = card.item?.recordId || "";
            const actionAttribute =
              card.action === "Create memo" && recordId
                ? `data-create-scouting-profile-report="${escapeHtml(recordId)}"`
                : card.action === "Compare" && recordId
                  ? `data-toggle-scouting-record-compare="${escapeHtml(recordId)}"`
                  : card.action === "Quick view" && recordId
                    ? `data-toggle-scouting-record-details="${escapeHtml(recordId)}"`
                    : recordId
                      ? `data-open-scouting-record="${escapeHtml(recordId)}"`
                      : "disabled";
            return `
              <button type="button" class="is-${escapeHtml(card.tone)}" ${actionAttribute}>
                <span>${escapeHtml(card.label)}</span>
                <strong>${escapeHtml(card.title)}</strong>
                <em>${escapeHtml(card.detail)}</em>
                <small>${escapeHtml(recordId ? card.action : "No action")}</small>
              </button>
            `;
          })
          .join("")}
      </div>
    </section>
  `;
}
function getScoutingDatabaseActionQueue(records = [], state = ensureScoutingState(), limit = 8) {
  const seen = new Set();
  return records
    .slice(0, SCOUTING_ADVANCED_PANEL_RECORD_LIMIT)
    .map((record) => {
      const recordId = getScoutingRecordId(record);
      const gate = getScoutingDecisionGate(record, state);
      const intelligence = getScoutingIntelligenceProfile(record, state);
      const readiness = getScoutingPlayerDataReadiness(record, state);
      const target = findScoutingTargetByRecordId(recordId, state);
      const priority =
        gate.tone === "ready"
          ? 98
          : gate.tone === "market"
            ? 92
            : gate.tone === "evidence"
              ? 82
              : gate.tone === "watch"
                ? 76
                : gate.tone === "data"
                  ? 70
                  : 52;
      const action =
        gate.tone === "ready"
          ? "Create decision memo"
          : gate.tone === "market"
            ? "Complete market check"
            : gate.tone === "evidence"
              ? "Assign scout evidence"
              : gate.tone === "watch"
                ? "Verify weak KPI"
                : gate.tone === "data"
                  ? "Fix data identity"
                  : "Keep monitoring";
      const actionType =
        gate.tone === "ready"
          ? "report"
          : gate.tone === "market" || gate.tone === "evidence" || gate.tone === "watch" || gate.tone === "data"
            ? "quick"
            : "open";
      return {
        record,
        recordId,
        gate,
        intelligence,
        readiness,
        target,
        action,
        actionType,
        score: priority + (target ? 4 : 0) + Math.min(8, Math.max(0, (intelligence.roleFitScore || 0) - 74) / 2),
      };
    })
    .filter((item) => item.recordId && item.action !== "Keep monitoring")
    .filter((item) => {
      if (seen.has(item.recordId)) {
        return false;
      }
      seen.add(item.recordId);
      return true;
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
function renderScoutingDatabaseActionQueue(records = [], state = ensureScoutingState()) {
  const queue = getScoutingDatabaseActionQueue(records, state, 8);
  return `
    <section class="scouting-action-queue" data-scouting-action-queue>
      <div class="scouting-action-queue-head">
        <div>
          <span>Scout action queue</span>
          <strong>${escapeHtml(queue.length ? `${queue.length} next task${queue.length === 1 ? "" : "s"}` : "No urgent scout tasks")}</strong>
        </div>
        <p>${escapeHtml(queue.length ? "Prioritised from decision gate, data readiness and market blockers." : "Current view has no high-priority blockers.")}</p>
      </div>
      <div class="scouting-action-queue-list">
        ${
          queue.length
            ? queue
                .map((item) => {
                  const actionAttribute =
                    item.actionType === "report"
                      ? `data-create-scouting-profile-report="${escapeHtml(item.recordId)}"`
                      : item.actionType === "quick"
                        ? `data-toggle-scouting-record-details="${escapeHtml(item.recordId)}"`
                        : `data-open-scouting-record="${escapeHtml(item.recordId)}"`;
                  return `
                    <button type="button" class="is-${escapeHtml(item.gate.tone)}" ${actionAttribute}>
                      <span>${escapeHtml(item.action)}</span>
                      <strong>${escapeHtml(getScoutingRecordName(item.record))}</strong>
                      <em>${escapeHtml(`${item.gate.title} / ${item.intelligence.roleLabel} P${item.intelligence.roleFitScore || "n/a"}`)}</em>
                      <small>${escapeHtml(item.gate.blocker)}</small>
                    </button>
                  `;
                })
                .join("")
            : `<p class="scouting-muted">Try a narrower role, lower minutes, U23 or market-status filter to surface tasks.</p>`
        }
      </div>
    </section>
  `;
}
function renderScoutingRecordQuickPanel(record, state = ensureScoutingState()) {
  const recordId = getScoutingRecordId(record);
  const intelligence = getScoutingIntelligenceProfile(record, state);
  const market = getScoutingMarketIntelligence(record, state);
  const target = findScoutingTargetByRecordId(recordId, state);
  const roleRows = getScoutingRoleMetricRows(record, getScoutingRadarTemplate(record))
    .filter((row) => Number.isFinite(row.percentile))
    .sort((a, b) => (b.weightedScore || 0) - (a.weightedScore || 0))
    .slice(0, 3);
  const dueKnown = market.dueDiligence.filter((item) => item.status === "known").length;
  return `
    <section class="scouting-record-quick-panel">
      <article class="is-primary">
        <span>Intelligence read</span>
        <strong>${escapeHtml(intelligence.signal.headline)}</strong>
        <p>${escapeHtml(`${intelligence.confidence.label} ${intelligence.confidence.score}/99. ${intelligence.risk.detail}`)}</p>
      </article>
      ${renderScoutingDecisionGateCard(record, state)}
      <article>
        <span>Top role drivers</span>
        ${
          roleRows.length
            ? roleRows.map((row) => `<strong>${escapeHtml(`${row.label} P${row.percentile} / w${formatScoutingNumber(row.weight)}`)}</strong>`).join("")
            : `<p class="scouting-muted">No role metric drivers yet.</p>`
        }
      </article>
      <article>
        <span>Pipeline and due diligence</span>
        <strong>${escapeHtml(target ? `${target.status} / ${target.priority}` : "Not in pipeline")}</strong>
        <p>${escapeHtml(`${dueKnown}/${market.dueDiligence.length} due-diligence checks known. ${market.availability}`)}</p>
      </article>
      <article>
        <span>Role floor</span>
        <strong>${escapeHtml(`${intelligence.floor.label}${Number.isFinite(intelligence.floor.score) ? ` / P${intelligence.floor.score}` : ""}`)}</strong>
        <p>${escapeHtml("Lowest weighted role KPI. Use this to catch hidden weaknesses before shortlisting.")}</p>
      </article>
      <article>
        <span>Calibration</span>
        <strong>${escapeHtml(intelligence.calibration.label)}</strong>
        <p>${escapeHtml(`Raw P${intelligence.calibration.rawRoleFitScore || "n/a"} / calibrated ${Number.isFinite(intelligence.calibration.delta) ? `${intelligence.calibration.delta >= 0 ? "+" : ""}${intelligence.calibration.delta}` : "n/a"} / sample ${intelligence.calibration.localSampleAverage}`)}</p>
      </article>
      <article class="scouting-record-quick-actions">
        <button type="button" class="scouting-secondary-button" data-open-scouting-record="${escapeHtml(recordId)}">Open full profile</button>
        <button type="button" class="scouting-primary-button" data-create-scouting-profile-report="${escapeHtml(recordId)}">Pipeline + report</button>
        <button type="button" class="scouting-secondary-button" data-toggle-scouting-record-compare="${escapeHtml(recordId)}">
          ${isScoutingRecordInCompareSet(recordId, state) ? "Remove compare" : "Add compare"}
        </button>
      </article>
    </section>
  `;
}
function renderScoutingProfileDossier(record, state, playerRows) {
  const recommendation = getScoutingProfileRecommendation(record, state);
  const seasonInsights = getScoutingSeasonInsights(record, playerRows);
  const readiness = getScoutingPlayerDataReadiness(record, state);
  const comparablePlayers = getScoutingComparablePlayers(record, 4);
  return `
    <section class="scouting-profile-dossier">
      <article class="scouting-action-card is-primary">
        <span>Recommended next action</span>
        <strong>${escapeHtml(recommendation.action)}</strong>
        <p>${escapeHtml(recommendation.question)}</p>
      </article>
      ${renderScoutingDecisionGateCard(record, state)}
      <article class="scouting-action-card">
        <span>Signal</span>
        <strong>${escapeHtml(recommendation.signal)}</strong>
        <p>${escapeHtml(recommendation.signalDetail || recommendation.status)}</p>
      </article>
      <article class="scouting-action-card">
        <span>Confidence</span>
        <strong>${escapeHtml(recommendation.confidence || seasonInsights.reliability)}</strong>
        <p>${escapeHtml(recommendation.confidenceDetail || seasonInsights.reliability)}</p>
      </article>
      <article class="scouting-action-card">
        <span>Risk</span>
        <strong>${escapeHtml(recommendation.risk)}</strong>
        <p>${escapeHtml(recommendation.riskDetail || "No major data red flag in current profile.")}</p>
      </article>
      <article class="scouting-action-card">
        <span>Season trajectory</span>
        <strong>${escapeHtml(seasonInsights.trendLabel)}</strong>
        <p>${escapeHtml(`Best: ${seasonInsights.bestSeason}. Seasons: ${seasonInsights.seasonCount}.`)}</p>
      </article>
      <article class="scouting-action-card">
        <span>Data readiness</span>
        <strong>${escapeHtml(`${readiness.label} / ${readiness.score}%`)}</strong>
        <p>${escapeHtml(readiness.weakest ? `Next data need: ${readiness.weakest.label}. ${readiness.weakest.detail}` : "No major data need.")}</p>
      </article>
      <article class="scouting-similar-profiles">
        <div>
          <span>Similar profiles</span>
          <strong>Comparison shortlist</strong>
        </div>
        <div class="scouting-similar-grid">
          ${
            comparablePlayers.length
              ? comparablePlayers
                  .map(
                    (item) => `
                      <button type="button" data-open-scouting-record="${escapeHtml(getScoutingRecordId(item.record))}">
                        <strong>${escapeHtml(getScoutingRecordName(item.record))}</strong>
                        <span>${escapeHtml(getScoutingRecordTeam(item.record) || getScoutingRecordLeague(item.record))}</span>
                        <em>${escapeHtml(`Similarity ${item.similarity}%${Number.isFinite(item.fit) ? ` / P${item.fit}` : ""}`)}</em>
                      </button>
                    `
                  )
                  .join("")
              : `<p class="scouting-muted">Not enough comparable radar data yet.</p>`
          }
        </div>
      </article>
    </section>
  `;
}
function getScoutingMarketIntelligence(record, state = ensureScoutingState()) {
  return scoutingProfileMarketService.getMarketIntelligence(record, state);
}
function getScoutingProfileReportDraft(record, state = ensureScoutingState()) {
  return scoutingProfileMarketService.getProfileReportDraft(record, state);
}
function getScoutingContractStatusOptions() {
  return scoutingProfileMarketService.getContractStatusOptions();
}
function getScoutingContractStatusLabel(value) {
  return scoutingProfileMarketService.getContractStatusLabel(value);
}
function normalizeScoutingMarketInfo(recordId, value = {}) {
  return scoutingProfileMarketService.normalizeMarketInfo(recordId, value);
}
function getScoutingMarketInfo(recordId, state = ensureScoutingState()) {
  return scoutingProfileMarketService.getMarketInfo(recordId, state);
}
function saveScoutingMarketInfo(recordId, patch = {}) {
  return getScoutingProfileActions().saveMarketInfo(recordId, patch);
}
function getScoutingMarketCompleteness(info) {
  return scoutingProfileMarketService.getMarketCompleteness(info);
}
function createScoutingReportForRecord(recordId) {
  if (!canEditScoutingWorkspace()) {
    return;
  }
  const state = ensureScoutingState();
  const record = getScoutingRecordById(recordId);
  if (!record) {
    return;
  }
  const normalizedRecordId = getScoutingRecordId(record);
  const now = new Date().toISOString();
  let target = findScoutingTargetByRecordId(normalizedRecordId, state);
  if (!target) {
    const matchingSlot = scoutingShadowSlots.find((slot) => {
      const tokens = getScoutingPositionTokens(record);
      return tokens.includes(slot.position) || tokens.includes(slot.label);
    });
    target = createScoutingTarget(record, {
      status: "monitoring",
      priority: (getScoutingRoleFitScore(record) || 0) >= 82 ? "high" : "normal",
      slotId: matchingSlot?.id || getSelectedScoutingShadowSlotId(state),
      notes: "Auto-created from scouting profile report draft.",
      createdAt: now,
      updatedAt: now,
    });
    state.targets = [target, ...getScoutingTargets(state)];
    touchScoutingIntelligenceCache();
  }
  const roleFit = getScoutingRoleFitScore(record);
  state.selectedRecordId = normalizedRecordId;
  state.profileTab = "reports";
  createScoutingReport({
    title: `${getScoutingRecordName(record)} recruitment report`,
    type: "player",
    targetId: target.id,
    summary: getScoutingProfileReportDraft(record, state),
    recommendation: Number.isFinite(roleFit) && roleFit >= 82 ? "sign" : Number.isFinite(roleFit) && roleFit >= 70 ? "shortlist" : "monitor",
    confidence: Number.isFinite(roleFit) && roleFit >= 82 ? 4 : 3,
    technical: Number.isFinite(roleFit) ? Math.max(2, Math.min(5, Math.round(roleFit / 20))) : 3,
    tactical: Number.isFinite(roleFit) ? Math.max(2, Math.min(5, Math.round(roleFit / 20))) : 3,
    physical: getScoutingRecordMinutes(record) >= 1800 ? 4 : 3,
    psychological: 3,
    scoutType: "Auto draft",
    createdAt: now,
  });
}
function renderScoutingMarketIntelligencePanel(record, state) {
  const market = getScoutingMarketIntelligence(record, state);
  const saved = market.saved;
  const recordId = getScoutingRecordId(record);
  const canEdit = canEditScoutingWorkspace();
  const contractStatusOptions = getScoutingContractStatusOptions()
    .map((option) => `<option value="${escapeHtml(option.value)}" ${saved.contractStatus === option.value ? "selected" : ""}>${escapeHtml(option.label)}</option>`)
    .join("");
  return `
    <section class="scouting-market-intelligence">
      <article class="is-primary">
        <span>Market segment</span>
        <strong>${escapeHtml(market.segment)}</strong>
        <p>${escapeHtml(market.negotiationAngle)}</p>
      </article>
      <article>
        <span>Contract status</span>
        <strong>${escapeHtml(market.availability)}</strong>
        <p>${escapeHtml(`Market file ${market.completeness}% complete. Do not treat contract data as verified until agent/club info is added.`)}</p>
      </article>
      <article>
        <span>Urgency</span>
        <strong>${escapeHtml(market.urgency)}</strong>
        <p>${escapeHtml(market.bestSignal)}</p>
      </article>
      <article class="scouting-due-diligence">
        <span>Due diligence</span>
        <div class="scouting-due-diligence-grid">
          ${market.dueDiligence
            .map(
              (item) => `
                <p class="is-${escapeHtml(item.status)}">
                  <strong>${escapeHtml(item.label)}</strong>
                  <span>${escapeHtml(item.detail)}</span>
                </p>
              `
            )
            .join("")}
        </div>
      </article>
      <article class="scouting-market-editor">
        <div>
          <span>Market file</span>
          <strong>Contract and agent tracker</strong>
          <p>Save verified or provisional market notes here. Report drafts will include these fields.</p>
        </div>
        <form data-scouting-market-form="${escapeHtml(recordId)}">
          <label>
            <span>Contract status</span>
            <select name="contractStatus" ${canEdit ? "" : "disabled"}>${contractStatusOptions}</select>
          </label>
          <label>
            <span>Contract end</span>
            <input name="contractEnd" value="${escapeHtml(saved.contractEnd)}" placeholder="e.g. Dec 2026 / unknown" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Options / clauses</span>
            <input name="optionYears" value="${escapeHtml(saved.optionYears)}" placeholder="Club option, release clause..." ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Agent</span>
            <input name="agent" value="${escapeHtml(saved.agent)}" placeholder="Agent / agency / contact" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Wage band</span>
            <input name="wageBand" value="${escapeHtml(saved.wageBand)}" placeholder="Known/provisional wage band" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Estimated fee</span>
            <input name="estimatedFee" value="${escapeHtml(saved.estimatedFee)}" placeholder="Fee / free / trade / allocation" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Salary range</span>
            <input name="salaryRange" value="${escapeHtml(saved.salaryRange)}" placeholder="Expected salary range" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Deal probability</span>
            <input name="dealProbability" value="${escapeHtml(saved.dealProbability)}" placeholder="Low / medium / high / %" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Budget impact</span>
            <input name="budgetImpact" value="${escapeHtml(saved.budgetImpact)}" placeholder="Cap/budget impact" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Transfer status</span>
            <input name="transferStatus" value="${escapeHtml(saved.transferStatus)}" placeholder="Availability, fee, club stance..." ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Medical / load</span>
            <input name="medicalLoad" value="${escapeHtml(saved.medicalLoad)}" placeholder="Injury/load notes" ${canEdit ? "" : "disabled"} />
          </label>
          <label>
            <span>Role translation</span>
            <input name="roleTranslation" value="${escapeHtml(saved.roleTranslation)}" placeholder="How she translates to our model" ${canEdit ? "" : "disabled"} />
          </label>
          <label class="is-wide">
            <span>Market notes</span>
            <textarea name="notes" rows="3" placeholder="Context, calls, warnings, next steps" ${canEdit ? "" : "disabled"}>${escapeHtml(saved.notes)}</textarea>
          </label>
          <button type="submit" class="scouting-primary-button" ${canEdit ? "" : "disabled"}>Save market file</button>
        </form>
      </article>
      <article class="scouting-report-builder">
        <div>
          <span>Scout report builder</span>
          <strong>Generate recruitment memo</strong>
          <p>Creates a player report draft from role-fit, trend, market lens and due-diligence checklist.</p>
        </div>
        <button type="button" class="scouting-primary-button" data-create-scouting-profile-report="${escapeHtml(recordId)}">
          Add to pipeline + report draft
        </button>
      </article>
    </section>
  `;
}
function normalizeScoutingProfileTab(value) {
  const normalized = normalizeScoutingText(value, 40) || "overview";
  return scoutingProfileTabs.some((tab) => tab.value === normalized) ? normalized : "overview";
}
function setScoutingProfileTab(tabId) {
  return getScoutingProfileActions().setProfileTab(tabId);
}
function setScoutingProfileRoleProfile(roleProfileId) {
  return getScoutingProfileActions().setProfileRoleProfile(roleProfileId);
}
function setScoutingProfileSpiderSeason(value) {
  return getScoutingProfileActions().setProfileSpiderSeason(value);
}

function renderScoutingFootballScienceDbPanel(record) {
  const fsdb = getScoutingRecordFootballScienceDbMeta(record);
  if (!fsdb) {
    return "";
  }
  const profileEntry = getFootballScienceDbProfileCacheEntry(record);
  if (profileEntry?.status === "ready" && profileEntry.profile) {
    return renderFootballScienceDbHydratedProfilePanel(record, profileEntry.profile);
  }
  const readiness = getScoutingRecordFootballScienceDbReadiness(record) || { label: "Identity only", spiderReady: false, statsReady: false };
  const spiderText = readiness.spiderReady
    ? "Spider can use trusted source metrics"
    : readiness.statsReady
      ? "Spider needs more metric depth"
      : "Spider stays locked until trusted stats exist";
  const missing = readiness.missing?.length ? readiness.missing.join(", ") : "none";
  const isLoading = profileEntry?.status === "loading";
  const error = normalizeScoutingText(profileEntry?.error, 240);
  return `
    <section class="scouting-profile-section scouting-fsdb-profile" data-scouting-profile-fsdb-panel>
      <div class="scouting-panel-head">
        <div>
          <p class="placeholder-tag">Source enrichment</p>
          <h3>${escapeHtml(isLoading ? "Loading source profile" : readiness.label)}</h3>
        </div>
        <span>${escapeHtml(fsdb.fsdbId || fsdb.id || "Identity pending")}</span>
      </div>
      <div class="scouting-profile-facts">
        <span><strong>${escapeHtml(String(fsdb.sourceLinkCount || 0))}</strong> source links</span>
        <span><strong>${escapeHtml(String(fsdb.rosterEntryCount || 0))}</strong> roster rows</span>
        <span><strong>${escapeHtml(String(fsdb.seasonStatCount || 0))}</strong> stat seasons</span>
        <span><strong>${escapeHtml(String(fsdb.metricCount || 0))}</strong> metrics</span>
      </div>
      <p>${escapeHtml(error || spiderText)}</p>
      <p class="scouting-muted">${escapeHtml(`Missing for full profile: ${missing}`)}</p>
      <button
        type="button"
        class="scouting-secondary-button"
        data-load-fsdb-profile="${escapeHtml(getScoutingRecordId(record))}"
        ${isLoading ? "disabled" : ""}
      >${escapeHtml(isLoading ? "Loading profile..." : error ? "Retry source profile" : "Load source profile")}</button>
    </section>
  `;
}

function renderScoutingProfileOverviewPanelShell(record) {
  return scoutingProfileOverviewController.renderShell(record);
}

function hydrateScoutingProfileOverviewPanel(recordId) {
  return scoutingProfileOverviewController.hydrateOverview(recordId);
}

function renderScoutingProfileModalIntoDom(recordId, options = {}) {
  const state = ensureScoutingState();
  const normalizedId = normalizeScoutingText(recordId, 160) || normalizeScoutingText(state.selectedRecordId, 160);
  if (!normalizedId) {
    return false;
  }
  const workspace = ui.scoutingWorkspace;
  if (!workspace) {
    return false;
  }
  const focusSnapshot = getScoutingFocusSnapshot();
  const scrollSnapshot = options.resetScroll ? null : getScoutingScrollSnapshot();
  const disclosureSnapshot = getScoutingDisclosureSnapshot();
  state.selectedRecordId = normalizedId;
  const modalMarkup = renderScoutingProfileModal(options);
  if (!modalMarkup) {
    const existingBackdrop = workspace.querySelector(".scouting-profile-backdrop");
    if (existingBackdrop) {
      existingBackdrop.remove();
    }
    return false;
  }
  const existingBackdrop = workspace.querySelector(".scouting-profile-backdrop");
  if (existingBackdrop) {
    const parser = document.createElement("template");
    parser.innerHTML = modalMarkup;
    const nextBackdrop = parser.content.firstElementChild;
    if (!nextBackdrop) {
      return false;
    }
    existingBackdrop.replaceWith(nextBackdrop);
  } else {
    workspace.insertAdjacentHTML("beforeend", modalMarkup);
  }
  bindScoutingRecordMiniRadarShells();
  restoreScoutingDisclosureSnapshot(disclosureSnapshot);
  restoreScoutingFocus(focusSnapshot);
  if (options.resetScroll) {
    resetScoutingProfileModalScroll();
  } else {
    restoreScoutingScrollSnapshot(scrollSnapshot);
  }
  queueScoutingVersionedProfile(normalizedId);
  return true;
}
function queueScoutingVersionedProfile(recordId) {
  if (isScoutingApiDatabaseActive() && !scoutingApiProfileService.getCacheEntry(recordId)) {
    void scoutingApiProfileService.hydrateDetails(recordId);
  }
}
function resetScoutingProfileModalScroll() {
  const applyReset = () => {
    const backdrop = ui.scoutingWorkspace?.querySelector(".scouting-profile-backdrop");
    const modal = ui.scoutingWorkspace?.querySelector("[data-scouting-profile-modal]");
    if (backdrop) {
      backdrop.scrollTop = 0;
      backdrop.scrollLeft = 0;
    }
    if (modal) {
      modal.scrollTop = 0;
      modal.scrollLeft = 0;
    }
  };
  applyReset();
  requestAnimationFrame(() => {
    applyReset();
    requestAnimationFrame(applyReset);
  });
}

function renderScoutingProfileTabs(activeTab) {
  return renderScoutingProfileTabNavigation({
    activeTab,
    escapeHtml,
    tabs: scoutingProfileTabs,
  });
}
function getScoutingProfileNavigation(record) {
  const recordId = getScoutingRecordId(record);
  let cache = scoutingFilteredDatabaseNavigationCache;
  if (!cache.indexById.has(recordId) && scoutingFilteredDatabaseCache.key && scoutingFilteredDatabaseCache.records.length) {
    cache = hydrateScoutingFilteredDatabaseNavigationCache(
      scoutingFilteredDatabaseCache.records.slice(0, SCOUTING_DATABASE_PAGE_SIZE),
      `${scoutingFilteredDatabaseCache.key}:profile-visible`
    );
  }
  const index = cache.indexById.get(recordId);
  if (!Number.isFinite(index)) {
    return {
      index: -1,
      total: cache.ids.length,
      previous: null,
      next: null,
    };
  }
  return {
    index,
    total: cache.ids.length,
    previous: index > 0 ? getScoutingRecordById(cache.ids[index - 1]) : null,
    next: index >= 0 && index < cache.ids.length - 1 ? getScoutingRecordById(cache.ids[index + 1]) : null,
  };
}
function renderScoutingProfileNavigation(record) {
  const navigation = getScoutingProfileNavigation(record);
  if (navigation.index < 0 || navigation.total < 2) {
    return "";
  }
  const previousId = navigation.previous ? getScoutingRecordId(navigation.previous) : "";
  const nextId = navigation.next ? getScoutingRecordId(navigation.next) : "";
  return `
    <div class="scouting-profile-nav">
      <span>${escapeHtml(navigation.index + 1)} / ${escapeHtml(navigation.total)} in current view</span>
      <button type="button" ${previousId ? `data-open-scouting-record="${escapeHtml(previousId)}"` : "disabled"}>Previous</button>
      <button type="button" ${nextId ? `data-open-scouting-record="${escapeHtml(nextId)}"` : "disabled"}>Next</button>
      <button type="button" data-close-scouting-profile>Back to database</button>
    </div>
  `;
}
function renderScoutingProfileReportsTab(record, state) {
  const recordId = getScoutingRecordId(record);
  const target = findScoutingTargetByRecordId(recordId, state);
  const reports = getScoutingReports(state).filter((report) => report.targetId && target?.id === report.targetId);
  const canEdit = canEditScoutingWorkspace();
  return `
    <section class="scouting-profile-reports">
      <article class="scouting-report-builder is-profile-report-builder">
        <div>
          <span>Scout report builder</span>
          <strong>${escapeHtml(target ? "Update recruitment memo" : "Create first recruitment memo")}</strong>
          <p>${escapeHtml(target ? "Uses pipeline status, market file, role-fit and season trend." : "Creates a pipeline target first, then saves the recruitment memo.")}</p>
        </div>
        <button type="button" class="scouting-primary-button" data-create-scouting-profile-report="${escapeHtml(recordId)}" ${canEdit ? "" : "disabled"}>
          Create report draft
        </button>
        <button type="button" class="scouting-secondary-button" data-print-scouting-profile-report="${escapeHtml(recordId)}">
          Print profile memo
        </button>
      </article>
      <article class="scouting-profile-report-list">
        <div>
          <span>Saved player reports</span>
          <strong>${reports.length} report${reports.length === 1 ? "" : "s"}</strong>
        </div>
        <div class="scouting-target-board-list">
          ${
            reports.length
              ? reports
                  .map(
                    (report) => `
                      <article class="scouting-target-card">
                        <div class="scouting-target-main">
                          <strong>${escapeHtml(report.title || "Recruitment report")}</strong>
                          <span>${escapeHtml(new Date(report.createdAt).toLocaleDateString("en-US"))}</span>
                        </div>
                        <div class="scouting-report-scoreline">
                          <span>${escapeHtml(report.recommendation || "monitor")}</span>
                          <span>Confidence ${escapeHtml(report.confidence || 3)}/5</span>
                          <span>Tec ${escapeHtml(report.technical || 3)}</span>
                          <span>Tac ${escapeHtml(report.tactical || 3)}</span>
                          <span>Phy ${escapeHtml(report.physical || 3)}</span>
                          <span>Psy ${escapeHtml(report.psychological || 3)}</span>
                        </div>
                        <p class="scouting-fit-line">${escapeHtml(report.summary || "No summary")}</p>
                        ${canEdit ? `<button type="button" class="scouting-secondary-button" data-delete-scouting-report="${escapeHtml(report.id)}">Delete report</button>` : ""}
                      </article>
                    `
                  )
                  .join("")
              : `<p class="scouting-muted">No saved reports for this player yet.</p>`
          }
        </div>
      </article>
    </section>
  `;
}
function getScoutingTimelineForRecord(record, state = ensureScoutingState()) {
  return scoutingProfileTimelineService.getTimelineForRecord(record, state);
}
function renderScoutingTimeline(record, state = ensureScoutingState()) {
  return scoutingProfileTimelineService.renderTimeline(record, state);
}
function renderScoutingContactsTab(record, state = ensureScoutingState()) {
  return scoutingProfileTimelineService.renderContactsTab(record, state);
}
function printScoutingProfileReport(recordId) {
  const record = getScoutingRecordById(recordId);
  if (!record) {
    return;
  }
  const state = ensureScoutingState();
  const reportText = getScoutingProfileReportDraft(record, state);
  const title = `${getScoutingRecordName(record)} scouting memo`;
  const printWindow = window.open("", "_blank", "noopener,noreferrer,width=920,height=720");
  if (!printWindow) {
    return;
  }
  printWindow.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>${escapeHtml(title)}</title>
        <style>
          body{font-family:Georgia,serif;margin:42px;color:#172018;line-height:1.55}
          h1{font-size:30px;margin:0 0 8px}
          .meta{color:#5f665f;margin-bottom:24px}
          .box{border:1px solid #d9dfd8;border-radius:14px;padding:18px;margin:16px 0}
          @media print{button{display:none}}
        </style>
      </head>
      <body>
        <button onclick="window.print()">Print</button>
        <h1>${escapeHtml(title)}</h1>
        <p class="meta">${escapeHtml([getScoutingRecordPosition(record), getScoutingRecordTeam(record), getScoutingRecordLeague(record), getScoutingRecordSeason(record)].filter(Boolean).join(" / "))}</p>
        <div class="box">${escapeHtml(reportText)}</div>
      </body>
    </html>
  `);
  printWindow.document.close();
}
function getScoutingLikelySlotsForRecord(record, state = ensureScoutingState()) {
  const recordId = getScoutingRecordId(record);
  const target = findScoutingTargetByRecordId(recordId, state);
  const tokens = getScoutingPositionTokens(record);
  const slots = [];
  const pushSlot = (slot) => {
    if (slot && !slots.some((entry) => entry.id === slot.id)) {
      slots.push(slot);
    }
  };
  pushSlot(getScoutingSlotById(target?.slotId));
  scoutingShadowSlots.forEach((slot) => {
    if (getScoutingShadowSlotRecordIds(slot.id, state).includes(recordId)) {
      pushSlot(slot);
    }
  });
  scoutingShadowSlots.forEach((slot) => {
    if (tokens.includes(slot.position) || tokens.includes(slot.label)) {
      pushSlot(slot);
    }
  });
  return slots.slice(0, 3);
}
function getScoutingSquadFitRows(record, state = ensureScoutingState()) {
  const recordId = getScoutingRecordId(record);
  const candidateFit = getScoutingRoleFitScore(record);
  return getScoutingLikelySlotsForRecord(record, state).map((slot) => {
    const slotRecords = getScoutingShadowSlotRecords(slot.id, state);
    const incumbents = slotRecords.filter((item) => getScoutingRecordId(item) !== recordId);
    const incumbent = incumbents[0] || null;
    const incumbentFit = incumbent ? getScoutingRoleFitScore(incumbent) : null;
    const coverage = getScoutingShadowCoverageScore(slot.id, state);
    const delta = Number.isFinite(candidateFit) && Number.isFinite(incumbentFit) ? candidateFit - incumbentFit : null;
    const verdict = !incumbent
      ? "Fills open role"
      : Number.isFinite(delta) && delta >= 8
        ? "Potential upgrade"
        : Number.isFinite(delta) && delta >= -4
          ? "Direct competition"
          : "Depth option";
    const minutes = getScoutingRecordMinutes(record);
    const minutesRole = !incumbent
      ? "Immediate pathway"
      : slotRecords.length <= 1
        ? "Rotation minutes"
        : minutes >= 1800
          ? "Needs clear role promise"
          : "Development/depth minutes";
    return { slot, incumbent, incumbentFit, candidateFit, coverage, delta, verdict, minutesRole, depth: slotRecords.length };
  });
}
function getScoutingInternalSquadPlayers() {
  let rawPayload = "";
  const rawCandidates = [];
  try {
    rawPayload = window.localStorage?.getItem(scoutingSquadStorageKey) || "";
    const canonicalPlayers = readScoutingSquadPlayers(rawPayload);
    if (canonicalPlayers.length) {
      return canonicalPlayers;
    }
    if (rawPayload) {
      rawCandidates.push(JSON.parse(rawPayload));
    }
  } catch {}
  const found = [];
  const visit = (value, depth = 0) => {
    if (!value || depth > 5) {
      return;
    }
    if (Array.isArray(value)) {
      const objectRows = value.filter((item) => item && typeof item === "object" && !Array.isArray(item));
      const playerLike = objectRows.filter((item) => {
        const name = item.name || item.player || item.playerName || item.fullName || item.displayName;
        const position = item.position || item.primaryPosition || item.role || item.positions;
        return name && position;
      });
      if (playerLike.length >= Math.max(1, Math.floor(objectRows.length * 0.35))) {
        found.push(...playerLike);
      }
      value.forEach((item) => visit(item, depth + 1));
      return;
    }
    if (typeof value === "object") {
      Object.values(value).forEach((item) => visit(item, depth + 1));
    }
  };
  rawCandidates.forEach((candidate) => visit(candidate));
  const seen = new Set();
  return found
    .filter(scoutingPlayerCountsInSquad)
    .map((player, index) => {
      const name = normalizeScoutingText(player.name || player.player || player.playerName || player.fullName || player.displayName, 160);
      const position = normalizeScoutingText(player.position || player.primaryPosition || player.role || player.positions, 80);
      const bestRole = normalizeScoutingText(
        player.bestRole || player.best_role || player.roleModel || player.tacticalRole || player.scoutingRole || player.primaryRole || position,
        120
      );
      const ratingValue = Number(player.rating ?? player.overall ?? player.score ?? player.currentAbility ?? player.performanceScore);
      const ageValue = Number(player.age);
      const id = normalizeScoutingText(player.id || player.playerId || `${name}-${position}-${index}`, 160);
      return {
        id,
        name,
        position,
        bestRole,
        team: normalizeScoutingText(player.team || player.club || player.squad || "Current squad", 120),
        age: Number.isFinite(ageValue) ? ageValue : null,
        rating: Number.isFinite(ratingValue) ? Math.max(1, Math.min(99, ratingValue <= 5 ? ratingValue * 20 : ratingValue)) : null,
        status: normalizeScoutingText(player.status || player.availability || player.squadStatus, 80),
        rosterType: normalizeScoutingSquadRosterType(player.rosterType || player.roster_type || player.playerType || player.player_type || player.squadType || player.squad_type),
      };
    })
    .filter((player) => {
      const key = `${player.name.toLowerCase()}|${player.position.toLowerCase()}`;
      if (!player.name || !player.position || seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
}
function getScoutingRealSquadFitRows(record) {
  const targetTokens = new Set(getScoutingPositionTokens(record));
  const targetGroup = getScoutingPositionGroup(record);
  const targetFit = getScoutingRoleFitScore(record);
  return getScoutingInternalSquadPlayers()
    .map((player) => {
      const playerTokens = new Set(getScoutingPositionTokens(player.position));
      const sameToken = [...targetTokens].some((token) => playerTokens.has(token));
      const sameGroup = getScoutingPositionGroup(player.position) === targetGroup;
      if (!sameToken && !sameGroup) {
        return null;
      }
      const proxyRating = Number.isFinite(player.rating) ? player.rating : sameToken ? 64 : 58;
      const delta = Number.isFinite(targetFit) ? targetFit - proxyRating : null;
      const verdict =
        Number.isFinite(delta) && delta >= 10
          ? "Clear upgrade signal"
          : Number.isFinite(delta) && delta >= 2
            ? "Competitive upgrade"
            : Number.isFinite(delta) && delta >= -6
              ? "Depth/competition"
              : "Needs stronger case";
      return {
        player,
        score: sameToken ? 2 : 1,
        proxyRating,
        delta,
        verdict,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || (b.proxyRating || 0) - (a.proxyRating || 0))
    .slice(0, 5);
}
function renderScoutingSquadFitPanel(record, state = ensureScoutingState()) {
  const rows = getScoutingSquadFitRows(record, state);
  const realRows = getScoutingRealSquadFitRows(record);
  const recordId = getScoutingRecordId(record);
  return `
    <section class="scouting-squad-fit-panel">
      <article class="scouting-squad-fit-lead">
        <span>Squad fit</span>
        <strong>${escapeHtml(realRows[0]?.verdict || rows[0]?.verdict || "Role not mapped yet")}</strong>
        <p>${escapeHtml(realRows.length ? "Compared against current player-profile squad data first, with Shadow XI depth as planning context." : rows.length ? "No player-profile squad match found yet, using Shadow XI depth as the squad-planning proxy." : "Add player to Shadow XI or pipeline slot to evaluate squad fit.")}</p>
      </article>
      <div class="scouting-squad-fit-grid">
        ${
          realRows.length
            ? realRows
                .map(
                  (row) => `
                    <article>
                      <div>
                        <span>Current squad / ${escapeHtml(row.player.position)}</span>
                        <strong>${escapeHtml(row.verdict)}</strong>
                      </div>
                      <p>${escapeHtml(`${row.player.name} (${row.player.team})${row.player.status ? ` / ${row.player.status}` : ""}`)}</p>
                      <div class="scouting-squad-fit-metrics">
                        <span>Target ${Number.isFinite(getScoutingRoleFitScore(record)) ? `P${getScoutingRoleFitScore(record)}` : "n/a"}</span>
                        <span>Squad proxy ${Number.isFinite(row.proxyRating) ? Math.round(row.proxyRating) : "n/a"}</span>
                        <span>Delta ${Number.isFinite(row.delta) ? `${row.delta > 0 ? "+" : ""}${Math.round(row.delta)}` : "n/a"}</span>
                      </div>
                    </article>
                  `
                )
                .join("")
            : `<p class="scouting-muted">No matching current-squad players found in Player Profiles local data.</p>`
        }
      </div>
      <div class="scouting-squad-fit-grid">
        ${
          rows.length
            ? rows
                .map(
                  (row) => `
                    <article>
                      <div>
                        <span>${escapeHtml(row.slot.label)} / ${escapeHtml(row.slot.position)}</span>
                        <strong>${escapeHtml(row.verdict)}</strong>
                      </div>
                      <p>${escapeHtml(row.incumbent ? `Compared with ${getScoutingRecordName(row.incumbent)} (${Number.isFinite(row.incumbentFit) ? `P${row.incumbentFit}` : "no score"})` : "No incumbent in this Shadow XI role.")}</p>
                      <div class="scouting-squad-fit-metrics">
                        <span>Target ${Number.isFinite(row.candidateFit) ? `P${row.candidateFit}` : "n/a"}</span>
                        <span>Delta ${Number.isFinite(row.delta) ? `${row.delta > 0 ? "+" : ""}${row.delta}` : "n/a"}</span>
                        <span>Coverage ${row.coverage}</span>
                        <span>${escapeHtml(row.minutesRole)}</span>
                      </div>
                      <button type="button" class="scouting-secondary-button" data-add-scouting-record-to-shadow="${escapeHtml(recordId)}" data-scouting-shadow-slot-id="${escapeHtml(row.slot.id)}">
                        Add to ${escapeHtml(row.slot.label)}
                      </button>
                    </article>
                  `
                )
                .join("")
            : `<p class="scouting-muted">No matching Shadow XI role found for this profile yet.</p>`
        }
      </div>
    </section>
  `;
}
function renderScoutingProfileHistoryTab(record, playerRows) {
  const goalMetricId = getScoutingMetricIdByLabels(["Goals"]);
  const xgMetricId = getScoutingMetricIdByLabels(["xG"]);
  const assistMetricId = getScoutingMetricIdByLabels(["Assists"]);
  return `
    <section class="scouting-season-table scouting-profile-history-table">
      <h3>Season snapshots</h3>
      <div>
        <table>
          <thead>
            <tr>
              <th>Season</th>
              <th>Team</th>
              <th>League</th>
              <th>Position</th>
              <th>Min</th>
              <th>Role fit</th>
              <th>G</th>
              <th>xG</th>
              <th>A</th>
            </tr>
          </thead>
          <tbody>
            ${playerRows
              .map(
                (row) => `
                  <tr>
                    <td>${escapeHtml(getScoutingRecordSeason(row))}</td>
                    <td>${escapeHtml(getScoutingRecordTeam(row))}</td>
                    <td>${escapeHtml(getScoutingRecordLeague(row))}</td>
                    <td>${escapeHtml(getScoutingRecordPosition(row))}</td>
                    <td>${escapeHtml(formatScoutingNumber(getScoutingRecordMinutes(row)))}</td>
                    <td>${escapeHtml(formatScoutingNumber(getScoutingRoleFitScore(row), "-"))}</td>
                    <td>${escapeHtml(formatScoutingNumber(getScoutingMetricValue(row, goalMetricId), "-"))}</td>
                    <td>${escapeHtml(formatScoutingNumber(getScoutingMetricValue(row, xgMetricId), "-"))}</td>
                    <td>${escapeHtml(formatScoutingNumber(getScoutingMetricValue(row, assistMetricId), "-"))}</td>
                  </tr>
                `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;
}
function renderScoutingProfileRoleSpiderGrid(record, selectedProfileRoleId, profileRoleProfileId, radarTemplate, profileMetrics, spiderContext = {}) {
  const trend = spiderContext.trend || { label: "No trend yet", detail: "Needs more seasons", direction: "flat" };
  return `
    <div class="scouting-profile-grid scouting-profile-role-spider-grid">
      <section class="scouting-profile-radar">
        <div class="scouting-profile-role-controls">
          <label class="scouting-profile-role-selector">
            <span>View as player type</span>
            <select data-scouting-profile-role-template>
              ${renderScoutingRoleProfileOptions(profileRoleProfileId, { auto: true })}
            </select>
          </label>
          <label class="scouting-profile-role-selector scouting-profile-season-selector">
            <span>Spider data</span>
            <select data-scouting-profile-spider-season>
              ${getScoutingProfileSpiderSeasonOptions(spiderContext.rows || [record], spiderContext)}
            </select>
          </label>
        </div>
        ${renderScoutingRadar(record, selectedProfileRoleId, radarTemplate, profileMetrics)}
      </section>
      <section class="scouting-profile-metrics">
        ${renderScoutingRoleSpiderSummary(record, radarTemplate, profileMetrics)}
        <div class="scouting-profile-spider-context is-${escapeHtml(trend.direction || "flat")}">
          <span>${escapeHtml(spiderContext.sampleLabel || "Latest season")}</span>
          <strong>${escapeHtml(trend.label)}</strong>
          <em>${escapeHtml(trend.detail)}</em>
        </div>
        <h3>Role spider metrics</h3>
        <div class="scouting-metric-stack">
          ${
            profileMetrics.length
              ? profileMetrics
                  .map(
                    (item) => `
                      <div>
                        <span>${escapeHtml(item.label)}</span>
                        <strong>P${escapeHtml(item.percentile ?? "n/a")}</strong>
                        <em>${escapeHtml(`${item.metric.label}: ${formatScoutingNumber(item.value)} / weight ${formatScoutingNumber(item.weight)} / ${item.quality}${item.direction === "lower" ? " / low value is positive" : ""}`)}</em>
                      </div>
                    `
                  )
                  .join("")
              : `<p class="scouting-muted">No data. Needs role metrics.</p>`
          }
        </div>
      </section>
    </div>
  `;
}
function renderScoutingComparisonRadarOverlay(playerRecords, metricItems = []) {
  const records = playerRecords.map(({ record }) => record).filter(Boolean).slice(0, 4);
  if (records.length < 2) {
    return "";
  }
  const selectedTemplate = Array.isArray(metricItems)
    ? metricItems
        .map((metric) => ({
          metricId: metric?.id,
          label: metric?.label || metric?.id || "Metric",
        }))
        .filter((item) => item.metricId)
    : [];
  const template = selectedTemplate.length ? selectedTemplate : getScoutingRadarTemplate(records[0]);
  if (!template.length) {
    return "";
  }
  const colors = ["#2e6d4a", "#c47a2c", "#2f5f8f", "#8a4f9f"];
  const center = 118;
  const radius = 76;
  const angleOffset = -Math.PI / 2;
  const axes = template.map((item, index) => {
    const angle = angleOffset + (index / template.length) * Math.PI * 2;
    return {
      label: item.label,
      axisX: center + Math.cos(angle) * radius,
      axisY: center + Math.sin(angle) * radius,
      labelX: center + Math.cos(angle) * (radius + 28),
      labelY: center + Math.sin(angle) * (radius + 28),
    };
  });
  const shapes = records.map((record, recordIndex) => {
    const percentiles = template.map((item) => getScoutingComparisonPercentile(record, item.metricId));
    if (percentiles.some((value) => !Number.isFinite(value))) {
      return null;
    }
    const points = template.map((item, index) => {
      const percentile = percentiles[index];
      const angle = angleOffset + (index / template.length) * Math.PI * 2;
      const valueRadius = radius * (percentile / 100);
      return `${(center + Math.cos(angle) * valueRadius).toFixed(1)},${(center + Math.sin(angle) * valueRadius).toFixed(1)}`;
    });
    return {
      record,
      color: colors[recordIndex % colors.length],
      points: points.join(" "),
    };
  }).filter(Boolean);
  if (shapes.length < 2) return "";
  return `
    <section class="scouting-comparison-radar">
      <div>
        <span>Radar overlay</span>
        <strong>${shapes.length} players · ${escapeHtml(template.length)} selected metrics</strong>
      </div>
      <svg viewBox="0 0 236 236" role="img" aria-label="Comparison radar overlay">
        <circle class="scouting-radar-ring" cx="${center}" cy="${center}" r="${radius}" />
        <circle class="scouting-radar-ring" cx="${center}" cy="${center}" r="${radius * 0.66}" />
        <circle class="scouting-radar-ring" cx="${center}" cy="${center}" r="${radius * 0.33}" />
        ${axes.map((axis) => `<line class="scouting-radar-axis" x1="${center}" y1="${center}" x2="${axis.axisX.toFixed(1)}" y2="${axis.axisY.toFixed(1)}" />`).join("")}
        ${shapes.map((shape) => `<polygon class="scouting-comparison-radar-shape" points="${shape.points}" style="--radar-color:${shape.color};" />`).join("")}
        ${axes.map((axis) => `<text class="scouting-radar-label" x="${axis.labelX.toFixed(1)}" y="${axis.labelY.toFixed(1)}">${escapeHtml(axis.label)}</text>`).join("")}
      </svg>
      <div class="scouting-comparison-radar-legend">
        ${shapes
          .map(
            (shape) => `
              <span style="--radar-color:${shape.color};">
                ${escapeHtml(getScoutingRecordName(shape.record))}
              </span>
            `
          )
          .join("")}
      </div>
    </section>
  `;
}
function getScoutingReportsForTarget(targetId, state = ensureScoutingState()) {
  const id = normalizeScoutingText(targetId, 120);
  return getScoutingReports(state).filter((report) => normalizeScoutingText(report.targetId, 120) === id);
}
function getScoutingRecruitmentAlerts(state = ensureScoutingState(), limit = 10) {
  const alerts = [];
  const targetedIds = new Set(getScoutingTargetedRecordIds(state));
  const shadowIds = new Set(getScoutingAllShadowRecordIds(state));
  scoutingShadowSlots
    .filter((slot) => !getScoutingShadowSlotRecordIds(slot.id, state).length)
    .slice(0, 5)
    .forEach((slot) => {
      alerts.push({
        tone: "risk",
        label: "Open role",
        title: `${slot.label} has no candidates`,
        detail: `Start a ${slot.position} wishlist from the database.`,
        slotId: slot.id,
      });
    });
  getScoutingTargets(state).forEach((target) => {
    const record = getScoutingTargetRecord(target);
    const reports = getScoutingReportsForTarget(target.id, state);
    const status = normalizeScoutingText(target.status, 40);
    const priority = normalizeScoutingText(target.priority, 40);
    const recordId = record ? getScoutingRecordId(record) : getScoutingTargetRecordId(target);
    const todayValue = new Date().toISOString().slice(0, 10);
    if (!target.owner && ["shortlist", "contacted", "negotiation"].includes(status)) {
      alerts.push({
        tone: "warning",
        label: "No owner",
        title: `${target.name || "Target"} has no scout owner`,
        detail: "Assign owner before advancing the case.",
        recordId,
      });
    }
    if (!target.nextAction && ["monitoring", "shortlist", "contacted", "negotiation"].includes(status)) {
      alerts.push({
        tone: "warning",
        label: "No next action",
        title: `${target.name || "Target"} needs next action`,
        detail: "Add call, video scout, live scout or decision meeting.",
        recordId,
      });
    }
    if (target.nextActionDate && target.nextActionDate < todayValue && !["signed", "rejected", "archived"].includes(status)) {
      alerts.push({
        tone: "urgent",
        label: "Overdue",
        title: `${target.name || "Target"} action is overdue`,
        detail: `Next action date was ${target.nextActionDate}.`,
        recordId,
      });
    }
    if (target.decisionDeadline && target.decisionDeadline < todayValue && !["signed", "rejected", "archived"].includes(status)) {
      alerts.push({
        tone: "urgent",
        label: "Deadline missed",
        title: `${target.name || "Target"} missed decision deadline`,
        detail: `Decision deadline was ${target.decisionDeadline}.`,
        recordId,
      });
    }
    if (["shortlist", "contacted", "negotiation"].includes(status) && !reports.length) {
      alerts.push({
        tone: "warning",
        label: "Missing report",
        title: `${target.name || "Target"} needs a memo`,
        detail: `${status} player without saved scout report.`,
        recordId,
      });
    }
    if (["contacted", "negotiation"].includes(status) && record) {
      const completeness = getScoutingMarketCompleteness(getScoutingMarketInfo(recordId, state));
      if (completeness < 55) {
        alerts.push({
          tone: "warning",
          label: "Market gap",
          title: `${target.name || getScoutingRecordName(record)} market file incomplete`,
          detail: `Contract/agent tracker is ${completeness}% complete.`,
          recordId,
        });
      }
    }
    if (priority === "urgent" && !["negotiation", "signed", "rejected", "archived"].includes(status)) {
      alerts.push({
        tone: "urgent",
        label: "Urgent next step",
        title: `${target.name || "Urgent target"} needs owner action`,
        detail: `Priority is urgent but status is ${status || "unknown"}.`,
        recordId,
      });
    }
    if (record) {
      const market = getScoutingMarketInfo(recordId, state);
      const contractDays = getScoutingDaysUntil(market.contractEnd);
      const lastContactDays = getScoutingDaysSince(target.lastContact);
      const lowConfidenceReport = reports.find((report) => Number(report.confidence) <= 2 || (getScoutingReportAverage(report) || 5) <= 2.5);
      if (Number.isFinite(contractDays) && contractDays >= 0 && contractDays <= 180 && !["signed", "rejected", "archived"].includes(status)) {
        alerts.push({
          tone: "opportunity",
          label: "Contract window",
          title: `${target.name || getScoutingRecordName(record)} contract ends soon`,
          detail: `${contractDays} days until ${market.contractEnd}.`,
          recordId,
        });
      }
      if (Number.isFinite(lastContactDays) && lastContactDays >= 21 && ["contacted", "negotiation"].includes(status)) {
        alerts.push({
          tone: "warning",
          label: "Stale contact",
          title: `${target.name || getScoutingRecordName(record)} needs follow-up`,
          detail: `Last contact was ${lastContactDays} days ago.`,
          recordId,
        });
      }
      if ((isScoutingHighBudgetImpact(market.budgetImpact) || isScoutingHighBudgetImpact(market.estimatedFee) || isScoutingHighBudgetImpact(market.salaryRange)) && ["shortlist", "contacted", "negotiation"].includes(status)) {
        alerts.push({
          tone: "warning",
          label: "Budget risk",
          title: `${target.name || getScoutingRecordName(record)} may be expensive`,
          detail: market.budgetImpact || market.estimatedFee || market.salaryRange,
          recordId,
        });
      }
      if (lowConfidenceReport && ["shortlist", "contacted", "negotiation"].includes(status)) {
        alerts.push({
          tone: "warning",
          label: "Low confidence",
          title: `${target.name || getScoutingRecordName(record)} report needs review`,
          detail: `${lowConfidenceReport.title || "Report"} confidence ${lowConfidenceReport.confidence || "n/a"}/5.`,
          recordId,
        });
      }
      if (isScoutingHighDealProbability(market.dealProbability) && !["negotiation", "signed"].includes(status)) {
        alerts.push({
          tone: "opportunity",
          label: "Deal momentum",
          title: `${target.name || getScoutingRecordName(record)} has high deal probability`,
          detail: `Current status is ${status || "unknown"}; consider moving case forward.`,
          recordId,
        });
      }
    }
  });
  if (isScoutingDatabaseLoaded()) {
    const alertDatabaseRecords = getScoutingDatabase()?.records || [];
    [...alertDatabaseRecords]
      .filter((record) => getScoutingRecordMinutes(record) >= 450)
      .sort((a, b) => getScoutingRecordMinutes(b) - getScoutingRecordMinutes(a))
      .slice(0, 450)
      .map((record) => ({
        record,
        recordId: getScoutingRecordId(record),
        fit: getScoutingRoleFitScore(record),
        minutes: getScoutingRecordMinutes(record),
      }))
      .filter((item) => item.recordId && Number.isFinite(item.fit) && item.fit >= 84)
      .filter((item) => !targetedIds.has(item.recordId) && !shadowIds.has(item.recordId))
      .sort((a, b) => b.fit - a.fit || b.minutes - a.minutes)
      .slice(0, 4)
      .forEach((item) => {
        alerts.push({
          tone: "opportunity",
          label: "Hidden priority",
          title: `${getScoutingRecordName(item.record)} is not in pipeline`,
          detail: `Role fit P${item.fit} with ${formatScoutingNumber(item.minutes)} minutes.`,
          recordId: item.recordId,
        });
      });
    [...alertDatabaseRecords]
      .filter((record) => {
        const age = getScoutingRecordAge(record);
        return Number.isFinite(age) && age <= 23 && getScoutingRecordMinutes(record) <= 900;
      })
      .slice(0, 650)
      .map((record) => {
        const recordId = getScoutingRecordId(record);
        const intelligence = getScoutingIntelligenceProfile(record, state);
        return {
          record,
          recordId,
          fit: intelligence.roleFitScore,
          confidence: intelligence.confidence.score,
          risk: intelligence.risk.label,
          age: getScoutingRecordAge(record),
          minutes: getScoutingRecordMinutes(record),
        };
      })
      .filter(
        (item) =>
          item.recordId &&
          Number.isFinite(item.fit) &&
          item.fit >= 80 &&
          Number.isFinite(item.confidence) &&
          item.confidence >= 66 &&
          Number.isFinite(item.age) &&
          item.age <= 23 &&
          item.minutes <= 900 &&
          !targetedIds.has(item.recordId)
      )
      .sort((a, b) => b.fit - a.fit || b.confidence - a.confidence || a.minutes - b.minutes)
      .slice(0, 4)
      .forEach((item) => {
        alerts.push({
          tone: "opportunity",
          label: "Value case alert",
          title: `${getScoutingRecordName(item.record)} looks undervalued`,
          detail: `Role fit P${item.fit}, confidence ${item.confidence}/99, ${formatScoutingNumber(item.minutes)} min, age ${formatScoutingNumber(item.age)}. Risk: ${item.risk}.`,
          recordId: item.recordId,
        });
      });
  }
  return alerts.slice(0, limit);
}
function renderScoutingRecruitmentAlerts(state = ensureScoutingState()) {
  const alerts = getScoutingRecruitmentAlerts(state, 10);
  return `
    <section class="scouting-alert-center">
      <div class="scouting-alert-head">
        <div>
          <span>Recruitment alerts</span>
          <h2>${alerts.length ? `${alerts.length} process signal${alerts.length === 1 ? "" : "s"}` : "No process gaps"}</h2>
        </div>
        <p>${escapeHtml(alerts.length ? "Alerts catch missing reports, market gaps, open roles and hidden high-fit profiles." : "Workflow, market files and Shadow XI look aligned right now.")}</p>
      </div>
      <div class="scouting-alert-grid">
        ${
          alerts.length
            ? alerts
                .map((alert) => {
                  const attrs = alert.recordId
                    ? `data-open-scouting-record="${escapeHtml(alert.recordId)}"`
                    : alert.slotId
                      ? `data-select-scouting-shadow-slot="${escapeHtml(alert.slotId)}"`
                      : "";
                  return `
                    <button type="button" class="is-${escapeHtml(alert.tone)}" ${attrs}>
                      <span>${escapeHtml(alert.label)}</span>
                      <strong>${escapeHtml(alert.title)}</strong>
                      <em>${escapeHtml(alert.detail)}</em>
                    </button>
                  `;
                })
                .join("")
            : `<p class="scouting-muted">No active recruitment alerts.</p>`
        }
      </div>
    </section>
  `;
}
function renderScoutingRecruitmentCockpit(state) {
  const roleRows = scoutingShadowSlots.map((slot) => {
    const records = getScoutingShadowSlotRecords(slot.id, state)
      .map((record) => ({
        record,
        score: getScoutingRoleFitScore(record),
      }))
      .sort((a, b) => (b.score || 0) - (a.score || 0));
    const topCandidate = records[0];
    return {
      slot,
      records,
      topCandidate,
      need: records.length >= 3 ? "Covered" : records.length ? "Build depth" : "Open need",
    };
  });
  const missingRoles = roleRows.filter((row) => !row.records.length);
  const eliteCandidates = roleRows.flatMap((row) => row.records.filter((item) => (item.score || 0) >= 82));
  const hotCandidates = roleRows
    .flatMap((row) =>
      row.records.map((item) => ({
        ...item,
        slot: row.slot,
      }))
    )
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, 5);
  return `
    <section class="scouting-cockpit">
      <article class="scouting-cockpit-lead">
        <p class="placeholder-tag">Recruitment cockpit</p>
        <h2>${missingRoles.length ? `${missingRoles.length} open role${missingRoles.length === 1 ? "" : "s"}` : "Shadow XI has coverage"}</h2>
        <p>${escapeHtml(missingRoles.length ? `Start with ${missingRoles.slice(0, 3).map((row) => row.slot.label).join(", ")}.` : "Now rank, compare and move the best candidates through the funnel.")}</p>
      </article>
      <article>
        <span>Tracked candidates</span>
        <strong>${roleRows.reduce((sum, row) => sum + row.records.length, 0)}</strong>
        <em>Across ${roleRows.filter((row) => row.records.length).length}/11 roles</em>
      </article>
      <article>
        <span>Priority fits</span>
        <strong>${eliteCandidates.length}</strong>
        <em>Average role spider P82+</em>
      </article>
      <article>
        <span>Favorites</span>
        <strong>${state.favoriteRecordIds.length}</strong>
        <em>Ready for list or XI</em>
      </article>
      ${renderScoutingRecruitmentQueue(state)}
    </section>
  `;
}
function selectScoutingShadowSlot(slotId) {
  return getScoutingShadowXiActions().selectSlot(slotId);
}
function clearScoutingShadowSlotSelection() {
  return getScoutingShadowXiActions().clearSlotSelection();
}
function setScoutingShadowFormation(value) {
  return getScoutingShadowXiActions().setFormation(value);
}
function setScoutingShadowSlotPitchPosition(slotId = "", xValue, yValue) {
  return getScoutingShadowXiActions().setSlotPitchPosition(slotId, xValue, yValue);
}
function getScoutingFocusSnapshot() {
  const activeElement = document.activeElement;
  if (!activeElement || !ui.scoutingWorkspace?.contains(activeElement)) {
    return null;
  }
  const field = activeElement.closest?.("input, textarea, select, [contenteditable='true'], [role='tab'][data-scouting-profile-tab]");
  if (!field || !ui.scoutingWorkspace.contains(field)) {
    return null;
  }
  const fields = getScoutingFocusableFields();
  const selector = getScoutingFocusSelector(field);
  const matches = selector ? Array.from(ui.scoutingWorkspace.querySelectorAll(selector)) : [];
  return {
    selector,
    selectorIndex: matches.indexOf(field),
    fieldIndex: fields.indexOf(field),
    selectionStart: typeof field.selectionStart === "number" ? field.selectionStart : null,
    selectionEnd: typeof field.selectionEnd === "number" ? field.selectionEnd : null,
  };
}
function getScoutingFocusableFields(root = ui.scoutingWorkspace) {
  return Array.from(root?.querySelectorAll("input, textarea, select, [contenteditable='true'], [role='tab'][data-scouting-profile-tab]") || []);
}
function getScoutingFocusSelector(field) {
  if (!field) {
    return "";
  }
  const dataset = field.dataset || {};
  const dataEntry = Object.entries(dataset).find(([key]) => key.startsWith("scouting"));
  if (dataEntry) {
    const [key, value] = dataEntry;
    const attrName = key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);
    const attrValue = normalizeScoutingText(value, 200);
    return attrValue ? `[data-${attrName}="${escapeScoutingCssAttribute(attrValue)}"]` : `[data-${attrName}]`;
  }
  const tag = String(field.tagName || "").toLowerCase();
  if (!tag) {
    return "";
  }
  const name = normalizeScoutingText(field.getAttribute("name"), 120);
  if (name) {
    return `${tag}[name="${escapeScoutingCssAttribute(name)}"]`;
  }
  const placeholder = normalizeScoutingText(field.getAttribute("placeholder"), 120);
  if (placeholder) {
    return `${tag}[placeholder="${escapeScoutingCssAttribute(placeholder)}"]`;
  }
  return tag;
}
function escapeScoutingCssAttribute(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
function restoreScoutingFocus(snapshot) {
  if (!snapshot) {
    return;
  }
  const fields = getScoutingFocusableFields();
  const selectorMatches = snapshot.selector ? Array.from(ui.scoutingWorkspace?.querySelectorAll(snapshot.selector) || []) : [];
  const nextField =
    selectorMatches[snapshot.selectorIndex >= 0 ? snapshot.selectorIndex : 0] ||
    fields[snapshot.fieldIndex >= 0 ? snapshot.fieldIndex : -1];
  if (!nextField) {
    return;
  }
  focusScoutingElementWithoutScroll(nextField);
  if (
    typeof nextField.setSelectionRange === "function" &&
    Number.isInteger(snapshot.selectionStart) &&
    Number.isInteger(snapshot.selectionEnd)
  ) {
    nextField.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd);
  }
}
function focusScoutingElementWithoutScroll(element) {
  if (!element || typeof element.focus !== "function") {
    return;
  }
  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
}
function getScoutingScrollSnapshot() {
  const selectors = [
    ".scouting-profile-backdrop",
    "[data-scouting-profile-modal]",
    "[data-scouting-role-model-overlay]",
    ".scouting-role-model-modal",
    "[data-scouting-report-builder-overlay]",
    ".scouting-report-builder-card.is-overlay",
    "[data-scouting-saved-views-overlay]",
    ".scouting-saved-views-modal",
    "[data-scouting-settings-overlay]",
    ".scouting-settings-modal",
    "[data-scouting-active-content]",
  ];
  return {
    windowX: window.scrollX || 0,
    windowY: window.scrollY || 0,
    elements: selectors
      .map((selector) => {
        const element = ui.scoutingWorkspace?.querySelector(selector);
        return element ? { selector, scrollTop: element.scrollTop || 0, scrollLeft: element.scrollLeft || 0 } : null;
      })
      .filter(Boolean),
  };
}
function getScoutingDisclosureSnapshot(root = ui.scoutingWorkspace) {
  return Array.from(root?.querySelectorAll(".scouting-profile-action-menu") || [])
    .map((element, index) => ({
      selector: ".scouting-profile-action-menu",
      index,
      open: Boolean(element.open),
    }))
    .filter((item) => item.open);
}
function restoreScoutingDisclosureSnapshot(snapshot = []) {
  for (const item of snapshot || []) {
    if (!item?.open || !item.selector) {
      continue;
    }
    const element = Array.from(ui.scoutingWorkspace?.querySelectorAll(item.selector) || [])[item.index || 0];
    if (element) {
      element.open = true;
    }
  }
}
function restoreScoutingScrollSnapshot(snapshot) {
  if (!snapshot) {
    return;
  }
  const applySnapshot = () => {
    for (const item of snapshot.elements || []) {
      const element = ui.scoutingWorkspace?.querySelector(item.selector);
      if (element) {
        element.scrollTop = item.scrollTop;
        element.scrollLeft = item.scrollLeft;
      }
    }
    window.scrollTo(snapshot.windowX || 0, snapshot.windowY || 0);
  };
  applySnapshot();
  requestAnimationFrame(() => {
    applySnapshot();
    requestAnimationFrame(applySnapshot);
  });
}
function hasOpenScoutingOverlay(root = ui.scoutingWorkspace) {
  return Boolean(
    root?.querySelector(
      ".scouting-profile-backdrop,[data-scouting-role-model-overlay],[data-scouting-report-builder-overlay],[data-scouting-saved-views-overlay],[data-scouting-settings-overlay]"
    )
  );
}
function isScoutingDatabaseAdvancedMode() {
  return Boolean(getScoutingDatabaseAdvancedMode());
}
function getScoutingDatabaseActions() {
  if (scoutingDatabaseActions) {
    return scoutingDatabaseActions;
  }
  scoutingDatabaseActions = createScoutingDatabaseActions({
    apiPageLimit: SCOUTING_API_DATABASE_PAGE_LIMIT,
    canEdit: canEditScoutingWorkspace,
    clearDatabaseLoadState: clearScoutingDatabaseLoadState,
    clearFilteredDatabaseCache: () => {
      scoutingFilteredDatabaseCache.key = "";
    },
    clearTimeout: (timer) => window.clearTimeout(timer),
    cloneSavedView: cloneScoutingSavedView,
    deferStateWrite: deferScoutingStateWrite,
    ensureState: ensureScoutingState,
    getAdvancedFiltersOpen: getScoutingAdvancedDatabaseFiltersOpen,
    getAdvancedMode: getScoutingDatabaseAdvancedMode,
    getApiOffset: getScoutingApiOffset,
    getDatabaseFilterDebounceTimer: getScoutingDatabaseFilterDebounceTimer,
    getDatabaseLiveSearchQuery: getScoutingDatabaseLiveSearchQuery,
    getDatabasePage: getScoutingDatabasePage,
    getFilteredDatabaseRecords: getFilteredScoutingDatabaseRecords,
    getRangeFilterResetValue: getScoutingRangeFilterResetValue,
    getSavedViewPresets: getScoutingSavedViewPresets,
    getSavedViews: getScoutingSavedViews,
    isDatabaseLoaded: isScoutingDatabaseLoaded,
    isPagedDatabaseActive: isScoutingPagedDatabaseActive,
    normalizeDatabaseFilters: normalizeScoutingDatabaseFilters,
    normalizeText: normalizeScoutingText,
    pageSize: SCOUTING_DATABASE_PAGE_SIZE,
    refreshDatabaseSurface: refreshScoutingDatabaseSurface,
    renderWorkspace: renderScoutingWorkspace,
    scheduleDatabaseRefresh: scheduleScoutingDatabaseRefresh,
    scheduleDatabaseResultsRender: scheduleScoutingDatabaseResultsRender,
    setAdvancedFiltersOpenState: setScoutingAdvancedDatabaseFiltersOpenState,
    setAdvancedModeState: setScoutingDatabaseAdvancedModeState,
    setDatabaseFilterDebounceTimer: setScoutingDatabaseFilterDebounceTimer,
    setDatabaseMetricFilterOpen: setScoutingDatabaseMetricFilterOpen,
    setDatabaseSearchDraft: setScoutingDatabaseSearchDraft,
    setSavedViewNameDraft: (value) => {
      scoutingSavedViewNameDraft = value;
    },
    setSavedViewsOpen: (open) => {
      scoutingSavedViewsOpen = Boolean(open);
    },
    setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
    syncAdvancedFiltersDom: syncScoutingAdvancedDatabaseFiltersDom,
    syncAdvancedModeDom: syncScoutingAdvancedDatabaseModeDom,
    writeState: writeScoutingState,
  });
  return scoutingDatabaseActions;
}
function getScoutingDatabaseLoader() {
  if (scoutingDatabaseLoader) {
    return scoutingDatabaseLoader;
  }
  scoutingDatabaseLoader = createScoutingDatabaseLoader({
    clearDatabaseOptionCache: () => {
      scoutingDatabaseOptionCache = null;
    },
    ensureState: ensureScoutingState,
    getDatabase: getScoutingDatabase,
    isDatabaseLoaded: isScoutingDatabaseLoaded,
    createAbortController: () => new AbortController(),
    loadBySource: (filters = {}, options = {}) =>
      filters.source === "fsdb"
        ? loadFootballScienceDbDatabase(options)
        : loadScoutingPreferredDatabase(options),
    normalizeDatabaseFilters: normalizeScoutingDatabaseFilters,
    renderWorkspace: renderScoutingWorkspace,
    resetComputedCaches: resetScoutingComputedCaches,
    setDatabaseError: (message) => {
      scoutingDatabaseError = message || "";
    },
  });
  return scoutingDatabaseLoader;
}
function clearScoutingDatabaseLoadState() {
  scoutingDatabaseError = "";
  getScoutingDatabaseLoader().clearLoadState();
}
function isScoutingDatabaseLoading() {
  return getScoutingDatabaseLoader().isLoading();
}
function setScoutingDatabaseAdvancedMode(enabled) {
  return getScoutingDatabaseActions().setAdvancedMode(enabled);
}
function renderScoutingRecordCard(record, options = {}) {
  const lightweight = Boolean(options.lightweight);
  const compactRow = options.compactMode === true || (lightweight && !isScoutingDatabaseAdvancedMode());
  const state = ensureScoutingState();
  const recordId = getScoutingRecordId(record);
  const canSendToTransferRoom = canSendScoutingRecordToTransferRoom();
  const filters = normalizeScoutingDatabaseFilters(state.databaseFilters);
  const selectedSlotId = getSelectedScoutingShadowSlotId(state);
  const selectedSlot = getScoutingShadowSlot(selectedSlotId);
  const inSelectedSlot = selectedSlotId ? getScoutingShadowSlotRecordIds(selectedSlotId, state).includes(recordId) : false;
  const age = getScoutingRecordAge(record);
  const favorite = isScoutingRecordFavorited(recordId);
  const roleProfileId = normalizeScoutingRoleProfileId(filters.roleProfileId, "all");
  const signalMode = filters.signalMode || "all";
  const metricId = filters.metricId || "all";
  const roleFitMin = Number(filters.roleFitMin);
  const roleFloorMin = Number(filters.roleFloorMin);
  const metricMin = Number(filters.metricMin);
  const shouldComputeFullSignal = !compactRow && (
    state.databaseFilters.sortMetricId === "role-fit" ||
    roleProfileId !== "all" ||
    (Number.isFinite(roleFitMin) && roleFitMin > 0) ||
    (Number.isFinite(roleFloorMin) && roleFloorMin > 0) ||
    ["priority", "decision-ready", "breakout", "value"].includes(signalMode) ||
    (metricId !== "all" && Number.isFinite(metricMin) && metricMin > 0)
  );
  const recommendation = shouldComputeFullSignal
    ? getScoutingIntelligenceProfile(record, state, roleProfileId || "").recommendation
    : {
        score: null,
        label: "No signal",
        detail: "Open profile for full scouting recommendation and risk details.",
      };
  const inCompareSet = isScoutingRecordInCompareSet(recordId, state);
  const isExpanded = normalizeScoutingText(state.databaseExpandedRecordId, 160) === recordId;
  const position = getScoutingRecordOverviewPosition(record);
  const team = getScoutingRecordTeam(record) || "No club";
  const nationality = compactRow ? null : getScoutingRecordNationalityMeta(record);
  const countries = compactRow ? getScoutingDatabaseCountries(
    getScoutingRecordPassportCountry(record), getScoutingRecordBirthCountry(record), getScoutingCountryCode
  ) : null;
  const ageDisplay = Number.isFinite(age) && age > 0 ? `${formatScoutingNumber(age)} yrs` : "-";
  const season = getScoutingRecordSeason(record) || "-";
  const rawMinutes = record?.[scoutingRecordIndex.minutes];
  const minutes = rawMinutes == null || rawMinutes === "" ? "-" : formatScoutingNumber(getScoutingRecordMinutes(record), "-");
  const recommendationTone = getScoutingRecommendationTone(recommendation.label);
  const recommendationText = recommendation.label || "No signal";
  return `
    <article class="scouting-record-card${compactRow ? " is-discovery-row" : ""}${isExpanded ? " is-expanded" : ""}" data-scouting-record-row="${escapeHtml(recordId)}" ${compactRow ? "" : 'tabindex="0" role="button"'}>
      <div class="scouting-record-avatar-shell">
        ${renderScoutingRecordAvatar(record)}
        ${compactRow
          ? ""
          : `<div class="scouting-record-mini-radar-popover" role="img" aria-label="Player role spider" data-scouting-mini-radar-shell="${escapeHtml(recordId)}">
              <span class="scouting-mini-radar-placeholder" aria-hidden="true">◌</span>
            </div>`}
      </div>
      <div class="scouting-record-name-cell">
        <button type="button" class="scouting-record-name-button" data-open-scouting-record="${escapeHtml(recordId)}">
          <strong>${escapeHtml(getScoutingRecordName(record))}</strong>
        </button>
        ${compactRow ? `<span class="scouting-record-mobile-context">${escapeHtml([team, season !== "-" ? season : ""].filter(Boolean).join(" / "))}</span>` : ""}
        ${renderFootballScienceDbReadinessLine(record)}
      </div>
      ${compactRow ? `<div class="scouting-record-country-cell">${renderScoutingDatabaseCountries(countries, escapeHtml)}</div>` : ""}
      <div class="scouting-record-table-cell scouting-record-position"><span>${escapeHtml(position)}</span></div>
      <div class="scouting-record-table-cell scouting-record-age">${escapeHtml(ageDisplay)}</div>
      <div class="scouting-record-table-cell scouting-record-club">${escapeHtml(team)}</div>
      ${compactRow ? `
      <div class="scouting-record-table-cell scouting-record-season">${escapeHtml(season)}</div>
      <div class="scouting-record-table-cell scouting-record-minutes" aria-label="${escapeHtml(`${minutes} minutes`)}">${escapeHtml(minutes)}<span aria-hidden="true"> min</span></div>
      ` : `<div class="scouting-record-table-cell scouting-record-nationality" title="${escapeHtml(nationality.label)}">
        ${nationality.flag ? `<span class="scouting-record-flag" aria-hidden="true">${escapeHtml(nationality.flag)}</span>` : `<span class="scouting-record-flag is-empty" aria-hidden="true"></span>`}
        <span>${escapeHtml(nationality.code)}</span>
      </div>`}
      ${compactRow ? "" : `<div class="scouting-record-card-meta-cell scouting-record-best-role" data-scouting-mini-radar-shell="${escapeHtml(recordId)}" tabindex="0">
        <span><i aria-hidden="true">◌</i> Best role</span>
        <strong data-scouting-radar-role-label>Role analysis</strong>
        <div class="scouting-record-mini-radar-popover is-role-popover" role="img" aria-label="Player best-role spider">
          <span class="scouting-mini-radar-placeholder" aria-hidden="true">◌</span>
        </div>
      </div>
      <div class="scouting-record-card-meta-cell scouting-record-card-recommendation">
        <span>Recommendation</span>
        <strong class="scouting-record-card-recommendation-badge is-${escapeHtml(recommendationTone)}" title="${escapeHtml(
    `${recommendationText}${recommendation.score ? ` · ${recommendation.score}` : ""} · ${recommendation.detail || ""}`
  )}">
          ${escapeHtml(recommendationText)}
        </strong>
      </div>`}
      <div class="scouting-record-actions">
        <details class="scouting-record-more-menu" data-scouting-record-more-menu="${escapeHtml(recordId)}" ${scoutingOpenRecordActionMenuId === recordId ? "open" : ""}>
          <summary data-toggle-scouting-record-more-menu="${escapeHtml(recordId)}" aria-label="More actions for ${escapeHtml(getScoutingRecordName(record))}" title="Player actions">•••</summary>
          <div>
            ${renderScoutingComparePick(recordId, getScoutingRecordName(record), false, state, true)}
            <button type="button" class="scouting-secondary-button${favorite ? " is-active" : ""}"
              data-toggle-scouting-favorite="${escapeHtml(recordId)}" data-scouting-favorite-menu-action
              aria-pressed="${favorite}">${favorite ? "Remove favorite" : "Add to favorites"}</button>
            ${!compactRow ? `<button type="button" class="scouting-secondary-button${inCompareSet ? " is-active" : ""}" data-toggle-scouting-record-compare="${escapeHtml(recordId)}">${inCompareSet ? "In analysis set" : "Add to analysis set"}</button>` : ""}
            <button
              type="button"
              class="scouting-secondary-button"
              data-toggle-scouting-record-details="${escapeHtml(recordId)}"
            >${isExpanded ? "Hide quick view" : "Quick view"}</button>
            ${
              canSendToTransferRoom
                ? `<button
                    type="button"
                    class="scouting-secondary-button"
                    data-send-scouting-record-to-transfer-room="${escapeHtml(recordId)}"
                  >Send to Transfer Room</button>`
                : ""
            }
            ${
              selectedSlot && canEditScoutingWorkspace()
                ? `
                  <button
                    type="button"
                    class="scouting-record-shadow-add${inSelectedSlot ? " is-added" : ""}"
                    data-add-scouting-record-to-shadow="${escapeHtml(recordId)}"
                    data-scouting-shadow-slot-id="${escapeHtml(selectedSlot.id)}"
                  >
                    ${inSelectedSlot ? "In wishlist" : `Add to ${escapeHtml(selectedSlot.label)}`}
                  </button>
                `
                : ""
            }
          </div>
        </details>
      </div>
      ${isExpanded ? renderScoutingRecordQuickPanel(record, state) : ""}
    </article>
  `;
}
function getScoutingRangeFilterDisplay(field, value) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return "";
  }
  if (field === "minMinutes") {
    return numericValue > 0 ? `${formatScoutingNumber(numericValue)}+` : "";
  }
  if (field === "maxMinutes") {
    return numericValue > 0 && numericValue < 5000 ? formatScoutingNumber(numericValue) : "";
  }
  if (field === "minAge") {
    return numericValue > 14 ? `${Math.round(numericValue)}+` : "";
  }
  if (field === "maxAge") {
    return numericValue > 0 && numericValue < 45 ? String(Math.round(numericValue)) : "";
  }
  if (field === "metricMin" || field === "roleFitMin" || field === "roleFloorMin") {
    return numericValue > 0 ? `P${Math.round(numericValue)}` : "";
  }
  return "";
}
function getScoutingRangeFilterResetValue(field) {
  if (field === "minMinutes") {
    return 0;
  }
  if (field === "maxMinutes") {
    return 0;
  }
  return "";
}
function renderScoutingRangeFilter({ field, value, min, max, step, ariaLabel, disabled = false, active = null }) {
  const display = active === false ? "" : getScoutingRangeFilterDisplay(field, value);
  const isActive = Boolean(display);
  return `
    <div class="scouting-range-filter${isActive ? " is-active" : " is-any"}">
      <div class="scouting-range-filter-topline">
        <button type="button" class="scouting-range-any-button${isActive ? "" : " is-active"}" data-reset-scouting-range-filter="${escapeHtml(field)}" aria-pressed="${isActive ? "false" : "true"}">Any</button>
        <strong data-scouting-range-value>${escapeHtml(display)}</strong>
      </div>
      <input type="range" min="${escapeHtml(min)}" max="${escapeHtml(max)}" step="${escapeHtml(step)}" value="${escapeHtml(value)}" data-scouting-filter="${escapeHtml(field)}" aria-label="${escapeHtml(ariaLabel)}" ${disabled ? "disabled" : ""} />
    </div>
  `;
}
function updateScoutingRangeFilterDisplay(rangeInput) {
  const wrap = rangeInput?.closest?.(".scouting-range-filter");
  if (!wrap) {
    return;
  }
  const field = rangeInput.dataset.scoutingFilter;
  const display = getScoutingRangeFilterDisplay(field, rangeInput.value);
  const anyButton = wrap.querySelector("[data-reset-scouting-range-filter]");
  const valueLabel = wrap.querySelector("[data-scouting-range-value]");
  wrap.classList.toggle("is-active", Boolean(display));
  wrap.classList.toggle("is-any", !display);
  if (anyButton) {
    anyButton.classList.toggle("is-active", !display);
    anyButton.setAttribute("aria-pressed", display ? "false" : "true");
  }
  if (valueLabel) {
    valueLabel.textContent = display;
  }
}
function resetScoutingRangeFilter(field) {
  return getScoutingDatabaseActions().resetRangeFilter(field);
}
function renderScoutingUniversalSearch() {
  const filters = normalizeScoutingDatabaseFilters(ensureScoutingState().databaseFilters);
  const searchDraft = getScoutingDatabaseSearchDraft();
  const searchValue = searchDraft === null ? filters.query : searchDraft;
  const isLoading = isScoutingDatabaseLoading();
  return `
    <form class="scouting-universal-search${isLoading ? " is-searching" : ""}" data-scouting-database-search-form role="search">
      <div class="scouting-universal-search-field">
        <label class="scouting-sr-only" for="scouting-player-search">Search players</label>
        <input
          id="scouting-player-search"
          type="search"
          name="query"
          value="${escapeHtml(searchValue)}"
          placeholder="Players, clubs, leagues"
          autocomplete="off"
          spellcheck="false"
          aria-keyshortcuts="/"
          data-scouting-database-search-input
        />
        <button
          type="button"
          class="scouting-universal-search-clear"
          data-scouting-clear-search
          aria-label="Clear player search"
          ${searchValue ? "" : "hidden"}
        >×</button>
      </div>
      <button type="submit" class="scouting-primary-button scouting-search-submit" aria-label="Search player database" title="Search player database">
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
      </button>
      <span class="scouting-sr-only" role="status" aria-live="polite" data-scouting-search-status>${isLoading ? "Loading players" : ""}</span>
    </form>
  `;
}
function renderScoutingDatabaseFilterBarMarkup(filters = normalizeScoutingDatabaseFilters(ensureScoutingState().databaseFilters)) {
  return renderScoutingDatabaseFilterBar(filters, {
    escapeHtml,
    getCountryLabel: (id) => (getScoutingDatabaseOptions().countries || []).find((option) => option.id === id)?.label || id,
    getMarketStatusLabel: (value) => getScoutingMarketStatusFilterOptions().find((option) => option.value === value)?.label || value,
    getMetricLabel: (metricId) => getScoutingMetric(metricId)?.label || metricId,
    getRoleProfileLabel: (roleProfileId) => getScoutingRoleProfileById(roleProfileId)?.label || roleProfileId,
    getSignalModeLabel: (value) => getScoutingDecisionLensOptions().find((option) => option.value === value)?.label || value,
  });
}
function renderScoutingAdvancedFiltersButton(filters) {
  const open = getScoutingAdvancedDatabaseFiltersOpen();
  const count = getScoutingAdvancedFilterCount(filters);
  return `<button type="button" class="scouting-filter-toggle scouting-database-filter-trigger${open ? " is-open" : ""}"
    data-toggle-scouting-advanced-filters aria-label="Advanced filters" aria-controls="scouting-database-advanced-filters" aria-expanded="${open}">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M7 12h10m-7 5h4"/></svg>
    <span>Filters${count ? ` (${count})` : ""}</span>
  </button>`;
}
function renderScoutingDatabaseControls() {
  const state = ensureScoutingState();
  const filters = normalizeScoutingDatabaseFilters(state.databaseFilters);
  const options = getScoutingDatabaseOptions();
  const countries = options.countries || [];
  const metricOptions = getScoutingMetricOptions();
  const selectedMetricIds = Array.isArray(filters.metricIds) && filters.metricIds.length
    ? filters.metricIds
    : filters.metricId !== "all"
      ? [filters.metricId]
      : [];
  const selectedMetricLabels = selectedMetricIds.map((metricId) => getScoutingMetric(metricId)?.label || metricId).filter(Boolean);
  const selectedMetricSummary = selectedMetricLabels.length > 2
    ? `${selectedMetricLabels.slice(0, 2).join(", ")} +${selectedMetricLabels.length - 2}`
    : selectedMetricLabels.join(", ");
  const advancedFiltersOpen = getScoutingAdvancedDatabaseFiltersOpen();
  const metricFilterOpen = getScoutingDatabaseMetricFilterOpen();
  const metricFilterInputValue = getScoutingDatabaseMetricFilterQuery();
  const metricFilterQuery = metricFilterInputValue.toLowerCase();
  const filteredMetricOptions = metricFilterQuery
    ? metricOptions.filter((metric) => `${metric.label} ${metric.id}`.toLowerCase().includes(metricFilterQuery))
    : metricOptions;
  const minutesMinValue = Math.max(0, Math.min(5000, Math.round(Number(filters.minMinutes) || 0)));
  const minutesMaxValue = Number(filters.maxMinutes) > 0 ? Math.max(0, Math.min(5000, Math.round(Number(filters.maxMinutes)))) : 5000;
  const ageMinValue = Number(filters.minAge) > 0 ? Math.max(14, Math.min(45, Math.round(Number(filters.minAge)))) : 14;
  const ageMaxValue = Number(filters.maxAge) > 0 ? Math.max(14, Math.min(45, Math.round(Number(filters.maxAge)))) : 45;
  const metricMinValue = Number(filters.metricMin) > 0 ? Math.max(1, Math.min(99, Math.round(Number(filters.metricMin)))) : 75;
  const roleFitValue = Number(filters.roleFitMin) > 0 ? Math.max(1, Math.min(99, Math.round(Number(filters.roleFitMin)))) : 70;
  const roleFloorValue = Number(filters.roleFloorMin) > 0 ? Math.max(1, Math.min(99, Math.round(Number(filters.roleFloorMin)))) : 45;
  const hasMetricFloor = selectedMetricIds.length && Number(filters.metricMin) > 0;
  const hasRoleFitFloor = Number(filters.roleFitMin) > 0;
  const hasRoleFloor = Number(filters.roleFloorMin) > 0;
  return `
    <div class="scouting-database-controls">
      <div class="scouting-database-quick-filters${advancedFiltersOpen ? " is-open" : ""}">
        <label>
          <span>League</span>
          <select data-scouting-filter="league">
            <option value="all">All leagues</option>
            ${options.leagues.map((league) => `<option value="${escapeHtml(league)}" ${filters.league === league ? "selected" : ""}>${escapeHtml(league)}</option>`).join("")}
          </select>
        </label>
        <label>
          <span>Team</span>
          <input
            type="search"
            value="${escapeHtml(filters.team === "all" ? "" : filters.team)}"
            list="scouting-team-filter-options"
            placeholder="Search team"
            autocomplete="off"
            spellcheck="false"
            data-scouting-filter="team"
            data-scouting-team-filter
          />
          <datalist id="scouting-team-filter-options" data-scouting-team-filter-options></datalist>
        </label>
        <label>
          <span>Position</span>
          <select data-scouting-filter="position">
            <option value="all">All positions</option>
            ${options.positions.map((position) => `<option value="${escapeHtml(position)}" ${filters.position === position ? "selected" : ""}>${escapeHtml(position)}</option>`).join("")}
          </select>
        </label>
        <label>
          <span>Season</span>
          <select data-scouting-filter="season">
            <option value="all">All seasons</option>
            ${options.seasons.map((season) => `<option value="${escapeHtml(season)}" ${filters.season === season ? "selected" : ""}>${escapeHtml(season)}</option>`).join("")}
          </select>
        </label>
        ${filters.source !== "fsdb" ? renderScoutingCountryPicker(countries, filters.countries, escapeHtml) : ""}
      </div>
      <div id="scouting-database-advanced-filters" class="scouting-database-advanced-filters${advancedFiltersOpen ? " is-open" : ""}" ${advancedFiltersOpen ? "" : "hidden"}>
        <div class="scouting-database-mode-inline">
          <span>Display mode</span>
          <button type="button" class="scouting-filter-toggle${isScoutingDatabaseAdvancedMode() ? " is-open" : ""}" data-toggle-scouting-database-mode aria-pressed="${isScoutingDatabaseAdvancedMode() ? "true" : "false"}">
            ${escapeHtml(isScoutingDatabaseAdvancedMode() ? "Advanced mode on" : "Advanced mode")}
          </button>
        </div>
        <label>
          <span>Market status</span>
          <select data-scouting-filter="marketStatus">
            ${getScoutingMarketStatusFilterOptions()
              .map((option) => `<option value="${escapeHtml(option.value)}" ${filters.marketStatus === option.value ? "selected" : ""}>${escapeHtml(option.label)}</option>`)
              .join("")}
          </select>
        </label>
        <label>
          <span>Min minutes</span>
          ${renderScoutingRangeFilter({ field: "minMinutes", value: minutesMinValue, min: 0, max: 5000, step: 50, ariaLabel: "Minimum minutes" })}
        </label>
        <label>
          <span>Max minutes</span>
          ${renderScoutingRangeFilter({ field: "maxMinutes", value: minutesMaxValue, min: 0, max: 5000, step: 50, ariaLabel: "Maximum minutes" })}
        </label>
        <label>
          <span>Min age</span>
          ${renderScoutingRangeFilter({ field: "minAge", value: ageMinValue, min: 14, max: 45, step: 1, ariaLabel: "Minimum age" })}
        </label>
        <label>
          <span>Max age</span>
          ${renderScoutingRangeFilter({ field: "maxAge", value: ageMaxValue, min: 14, max: 45, step: 1, ariaLabel: "Maximum age" })}
        </label>
        <div class="scouting-filter-multi scouting-filter-metric-picker">
          <span>Metric filters</span>
          <details ${metricFilterOpen ? "open" : ""} data-scouting-metric-filter-details>
            <summary data-scouting-metric-filter-summary>
              <strong title="${escapeHtml(selectedMetricLabels.join(", "))}">${escapeHtml(selectedMetricSummary || "Choose metrics")}</strong>
              <em>${escapeHtml(selectedMetricLabels.length ? `${selectedMetricLabels.length} selected` : `${metricOptions.length} available`)}</em>
            </summary>
            ${
              metricFilterOpen
                ? `
                  <div class="scouting-filter-multi-search">
                    <input
                      type="search"
                      value="${escapeHtml(metricFilterInputValue)}"
                      placeholder="Search among ${escapeHtml(metricOptions.length)} metrics..."
                      data-scouting-metric-filter-search
                    />
                  </div>
                  <div class="scouting-filter-multi-options">
                    ${filteredMetricOptions.length ? filteredMetricOptions
                      .map(
                        (metric) => `
                          <label>
                            <input type="checkbox" value="${escapeHtml(metric.id)}" data-scouting-metric-filter ${selectedMetricIds.includes(metric.id) ? "checked" : ""} />
                            <span>
                              <strong>${escapeHtml(metric.label)}</strong>
                              ${metric.group ? `<em>${escapeHtml(metric.group)}</em>` : ""}
                            </span>
                          </label>
                        `
                      )
                      .join("") : `<p class="scouting-filter-multi-empty">No metrics match this search.</p>`}
                  </div>
                `
                : ""
            }
          </details>
        </div>
        <label>
          <span>Metric percentile</span>
          ${renderScoutingRangeFilter({ field: "metricMin", value: metricMinValue, min: 1, max: 99, step: 1, ariaLabel: "Minimum metric percentile", disabled: !selectedMetricIds.length, active: Boolean(hasMetricFloor) })}
        </label>
        <label>
          <span>Decision lens</span>
          <select data-scouting-filter="signalMode">
            ${getScoutingDecisionLensOptions()
              .map((option) => `<option value="${escapeHtml(option.value)}" ${filters.signalMode === option.value ? "selected" : ""}>${escapeHtml(option.label)}</option>`)
              .join("")}
          </select>
        </label>
        <label>
          <span>Player type</span>
          <select data-scouting-filter="roleProfileId">
            ${renderScoutingRoleProfileOptions(filters.roleProfileId)}
          </select>
        </label>
        <label>
          <span>Benchmark</span>
          <select data-scouting-filter="benchmarkMode">
            ${getScoutingBenchmarkModeOptions()
              .map((option) => `<option value="${escapeHtml(option.value)}" ${filters.benchmarkMode === option.value ? "selected" : ""}>${escapeHtml(option.label)}</option>`)
              .join("")}
          </select>
        </label>
        <label>
          <span>Min role fit</span>
          ${renderScoutingRangeFilter({ field: "roleFitMin", value: roleFitValue, min: 1, max: 99, step: 1, ariaLabel: "Minimum role fit percentile", active: hasRoleFitFloor })}
        </label>
        <label>
          <span>Min role floor</span>
          ${renderScoutingRangeFilter({ field: "roleFloorMin", value: roleFloorValue, min: 1, max: 99, step: 1, ariaLabel: "Minimum role floor percentile", active: hasRoleFloor })}
        </label>
        <label>
          <span>Sort by</span>
          <select data-scouting-filter="sortMetricId">
            ${[{ id: "role-fit", label: "Role fit" }, ...metricOptions].map((metric) => `<option value="${escapeHtml(metric.id)}" ${filters.sortMetricId === metric.id ? "selected" : ""}>${escapeHtml(metric.label)}</option>`).join("")}
          </select>
        </label>
      </div>
    </div>
  `;
}
function updateScoutingTeamFilterSuggestions(input) {
  const suggestions = input?.list || ui.scoutingWorkspace?.querySelector("[data-scouting-team-filter-options]");
  if (!suggestions) {
    return;
  }
  const query = normalizeScoutingText(input?.value, 160).toLowerCase();
  const teams = getScoutingDatabaseOptions().teams || [];
  const matchingTeams = teams
    .filter((team) => !query || String(team).toLowerCase().includes(query))
    .sort((first, second) => {
      const firstStartsWith = String(first).toLowerCase().startsWith(query);
      const secondStartsWith = String(second).toLowerCase().startsWith(query);
      return Number(secondStartsWith) - Number(firstStartsWith) || String(first).localeCompare(String(second));
    })
    .slice(0, 80);
  const fragment = document.createDocumentFragment();
  matchingTeams.forEach((team) => {
    const option = document.createElement("option");
    option.value = team;
    fragment.append(option);
  });
  suggestions.replaceChildren(fragment);
}
function renderScoutingImportPanel() {
  if (!canAdministerScoutingData()) {
    return "";
  }
  const database = getScoutingDatabase();
  const isImported = database?.source === "ui-import";
  const draft = scoutingImportDraft;
  const selected = draft?.sheets?.find((sheet) => sheet.name === draft.selectedSheet);
  const batchSheets = getScoutingImportSheetsForBatch(draft);
  const batchRowCount = batchSheets.reduce((sum, sheet) => sum + (sheet.rows?.length || 0), 0);
  const headers = batchSheets.length ? getScoutingImportHeadersForBatch(batchSheets) : selected?.headers || [];
  const importStepState = getScoutingImportStepState(draft);
  const importPrimaryActionLabel = getScoutingImportPrimaryActionLabel(draft);
  const importActionHelp = getScoutingImportActionHelp(draft);
  const draftStatusLabel =
    draft?.status === "loading"
      ? "Reading workbook..."
      : draft?.status === "preparing"
        ? "Analyzing player rows..."
      : draft?.status === "staging"
        ? "Staging database version..."
      : draft?.status === "validated"
        ? "Validation passed"
      : draft?.status === "publishing"
        ? "Activating database version..."
      : draft?.status === "blocked"
        ? "Publication blocked"
      : draft?.status === "cancelled"
        ? "Import cancelled"
      : draft?.databaseStored
        ? "Scouting player database updated"
        : draft?.status === "imported"
          ? `Imported ${draft.importedCount || 0} rows`
          : draft?.status === "error"
            ? "Import needs attention"
            : "Ready to map";
  const draftStatusDetail =
    draft?.error ||
    draft?.databaseUploadError ||
    draft?.databaseUploadStatus ||
    (selected
      ? `${batchRowCount.toLocaleString("en-US")} preview rows / ${batchSheets.length.toLocaleString("en-US")} sheet${batchSheets.length === 1 ? "" : "s"} / ${headers.length} columns`
      : "Choose a file and sheet if available.");
  const coreFields = [
    ["player", "Player"],
    ["team", "Team"],
    ["teamWithinTimeframe", "Team within timeframe"],
    ["league", "League"],
    ["season", "Season"],
    ["position", "Position"],
    ["age", "Age"],
    ["dateOfBirth", "Date of birth"],
    ["matches", "Matches"],
    ["minutes", "Minutes"],
    ["birthCountry", "Birth country"],
    ["passportCountry", "Passport country"],
    ["imageUrl", "Player image URL (optional)"],
    ["height", "Height"],
    ["weight", "Weight"],
    ["playerIdentityId", "Player identity id (optional)"],
    ["sourceIdentityId", "Source identity id (optional)"],
    ["wyscoutId", "Wyscout ID (optional)"],
    ["fbrefId", "FBref ID (optional)"],
    ["transfermarktId", "Transfermarkt ID (optional)"],
    ["federationId", "Federation ID (optional)"],
    ["playerSourceId", "Player source id (optional)"],
    ["sourceRecordId", "Source record id (optional)"],
  ];
  const columnOptions = (currentValue) => `
    <option value="">Not mapped</option>
    ${headers.map((header) => `<option value="${escapeHtml(header)}" ${currentValue === header ? "selected" : ""}>${escapeHtml(header)}</option>`).join("")}
  `;
  const presetButtons = scoutingImportSourcePresets
    .map(
      (preset) =>
        `<button type="button" class="scouting-import-preset-button" data-scouting-import-preset="${escapeHtml(preset.id)}">${escapeHtml(preset.label)}</button>`
    )
    .join("");
  return `
    <section class="scouting-import-panel">
        <div class="scouting-import-head">
        <div>
          <span>Scouting player database</span>
          <h2>${escapeHtml(isImported ? "Imported scouting player database" : "Update scouting player database")}</h2>
          <p>${escapeHtml(isImported ? `${database.records.length.toLocaleString("en-US")} players / ${database.metrics.length} metrics / imported ${String(database.importedAt || "").slice(0, 10)}` : "Upload a scouting player database file, choose sheet, map columns and update the database without code.")}</p>
        </div>
        ${isImported ? `<button type="button" class="scouting-secondary-button" data-clear-scouting-import>Use built-in data</button>` : ""}
        </div>
        ${getScoutingImportLastUploadMarkup()}
        ${renderScoutingImportStepTracker(draft)}
        ${
          draft
            ? `
            <div class="scouting-import-workbench">
              <div class="scouting-import-status ${importStepState.error ? "is-error" : ""}" aria-live="polite">
                <div>
                  <span>${escapeHtml("Scouting player database file")}</span>
                  <strong>${escapeHtml(draftStatusLabel)}</strong>
                  <p>${escapeHtml(draftStatusDetail)}</p>
                </div>
                ${["loading", "preparing", "staging", "validating"].includes(draft.status) ? `<button type="button" class="scouting-secondary-button" data-cancel-scouting-import>Cancel</button>` : ""}
              </div>
              ${
                ["ready", "blocked", "validated", "error"].includes(draft.status)
                  ? `
                  <div class="scouting-import-controls">
                    <div class="scouting-import-presets">
                      <span>Quick map</span>
                      <div class="scouting-import-preset-list">
                        ${presetButtons}
                      </div>
                    </div>
                      ${
                        (draft.sheets || []).length > 1
                          ? `
                            <label>
                              <span>Mapping sheet</span>
                              <select data-scouting-import-sheet>
                                ${(draft.sheets || []).map((sheet) => `<option value="${escapeHtml(sheet.name)}" ${draft.selectedSheet === sheet.name ? "selected" : ""}>${escapeHtml(sheet.name)}</option>`).join("")}
                              </select>
                            </label>
                          `
                          : ""
                      }
                      <label>
                        <span>Season override</span>
                        <input value="${escapeHtml(draft.seasonOverride || "")}" placeholder="Optional season label" data-scouting-import-season />
                      </label>
                    </div>
                    <div class="scouting-import-map">
                      ${coreFields
                        .map(
                          ([field, label]) => `
                            <label>
                              <span>${escapeHtml(label)}</span>
                              <select data-scouting-import-map="${escapeHtml(field)}">
                                ${columnOptions(draft.map?.[field] || "")}
                              </select>
                            </label>
                          `
                        )
                        .join("")}
                    </div>
                    <div class="scouting-import-preview">
                      <div>
                        <strong>Metric columns</strong>
                        <p>${escapeHtml(`${getScoutingImportMetricHeaders(headers, draft.map || {}).length} unmapped columns will be imported as metrics.`)}</p>
                      </div>
                      <div class="scouting-import-action-stack">
                        <button type="button" class="scouting-primary-button scouting-import-primary-action" data-apply-scouting-import>${escapeHtml(importPrimaryActionLabel)}</button>
                        <small>${escapeHtml(importActionHelp)}</small>
                      </div>
                    </div>
                    ${renderScoutingImportDiffPreview(draft.importPreview)}
                    ${renderScoutingServerValidation(draft.serverValidation, draft.importProgress)}
                  `
                  : renderScoutingServerValidation(draft.serverValidation, draft.importProgress)
              }
            </div>
          `
          : ""
      }
    </section>
  `;
}
function renderScoutingImportLaunch({ label = "Update scouting database" } = {}) {
  if (!canAdministerScoutingData()) {
    return "";
  }
  return `
    <div class="scouting-import-launch">
      <input
        type="file"
        class="scouting-import-file-input"
        accept="${escapeHtml(scoutingImportSupportedFileExts)}"
        data-scouting-import-file
        style="display: none;"
      />
      <button type="button" class="scouting-secondary-button" data-scouting-import-open>${escapeHtml(label)}</button>
    </div>
  `;
}
function renderScoutingSettingsMenu() {
  if (!canEditScoutingWorkspace()) {
    return "";
  }
  return `
    <details class="scouting-settings-menu workspace-top-card__actions">
      <summary aria-label="Open scouting settings" title="Scouting settings">⚙</summary>
      <div class="scouting-settings-panel">
        <div class="scouting-settings-panel-head">
          <span>Scouting settings</span>
          <strong>Control centre</strong>
          <p>Choose the area you want to manage.</p>
        </div>
        <div class="scouting-settings-option-grid">
          ${canAdministerScoutingData() ? `<button type="button" class="scouting-settings-option" data-open-scouting-settings-panel="datasource">
            <span>Datasource & imports</span>
            <strong>Update scouting player database</strong>
            <small>Upload files, review import history and inspect data foundation.</small>
          </button>` : ""}
          <button type="button" class="scouting-settings-option" data-open-scouting-role-models>
            <span>Role models</span>
            <strong>Manage search blueprints</strong>
            <small>Edit the baselines used for My Team and scouting recommendations.</small>
          </button>
          <button type="button" class="scouting-settings-option" data-open-scouting-saved-views>
            <span>Database views</span>
            <strong>Saved filters</strong>
            <small>Open saved searches and reusable scouting database views.</small>
          </button>
        </div>
      </div>
    </details>
  `;
}
function openScoutingSettingsPanel(panelId) {
  const id = normalizeScoutingText(panelId, 80);
  if (!canAdministerScoutingData() || id !== "datasource") {
    return;
  }
  scoutingSettingsPanel = id;
  loadScoutingImportHistory();
  renderScoutingWorkspace({ preserveFocus: true });
}
function closeScoutingSettingsPanel() {
  scoutingSettingsPanel = "";
  renderScoutingWorkspace({ preserveFocus: true });
}
function renderScoutingSettingsOverlay() {
  if (!scoutingSettingsPanel || !canAdministerScoutingData()) {
    return "";
  }
  if (scoutingSettingsPanel !== "datasource") {
    return "";
  }
  return `
    <div class="scouting-settings-overlay" data-scouting-settings-overlay role="dialog" aria-modal="true" aria-label="Datasource and imports">
      <section class="scouting-settings-modal" data-scouting-settings-data-tools>
        <header class="scouting-settings-modal-head">
          <div>
            <p class="placeholder-tag">Settings</p>
            <h2>Datasource & imports</h2>
            <p>Manage immutable sources, validation history, active versions and rollback from one workspace.</p>
          </div>
          <button type="button" class="scouting-report-builder-close" data-close-scouting-settings-panel aria-label="Close scouting settings">Close</button>
        </header>
        <div class="scouting-settings-modal-grid">
          <section class="scouting-settings-modal-card scouting-settings-upload-card">
            <div>
              <p class="placeholder-tag">Update</p>
              <h3>Upload datasource</h3>
              <p>Add a source file, review the staged validation, then publish an exact database version.</p>
            </div>
            ${renderScoutingImportLaunch({ label: "Upload datasource" })}
          </section>
          <div class="scouting-settings-foundation">
            ${renderScoutingDataQualityPanel()}
            ${renderScoutingImportHistoryPanel()}
          </div>
          <div class="scouting-settings-import-workspace">
            ${renderScoutingImportPanel()}
          </div>
        </div>
      </section>
    </div>
  `;
}
function openScoutingSavedViews() {
  scoutingSavedViewsOpen = true;
  renderScoutingWorkspace({ preserveFocus: true });
}
function closeScoutingSavedViews() {
  scoutingSavedViewsOpen = false;
  scoutingSavedViewNameDraft = "";
  renderScoutingWorkspace({ preserveFocus: true });
}
function renderScoutingSavedViewsButton() {
  const savedViews = getScoutingSavedViews(ensureScoutingState());
  return `
    <button type="button" class="scouting-saved-views-trigger" data-open-scouting-saved-views>
      <span>Saved views</span>
      ${savedViews.length ? `<strong>${escapeHtml(savedViews.length)}</strong>` : ""}
    </button>
  `;
}
function renderScoutingSavedViewsOverlay() {
  if (!scoutingSavedViewsOpen) {
    return "";
  }
  const state = ensureScoutingState();
  const savedViews = getScoutingSavedViews(state);
  const canEdit = canEditScoutingWorkspace();
  return `
    <div class="scouting-saved-views-overlay" data-scouting-saved-views-overlay role="dialog" aria-modal="true" aria-label="Saved database views">
      <section class="scouting-saved-views-modal">
        <header class="scouting-saved-views-head">
          <div>
            <p class="placeholder-tag">Database library</p>
            <h2>Saved Database Views</h2>
            <p>Load saved searches, apply scouting presets, or save the current filter setup for later.</p>
          </div>
          <button type="button" class="scouting-report-builder-close" data-close-scouting-saved-views aria-label="Close saved database views">Close</button>
        </header>
        ${
          canEdit
            ? `
              <form class="scouting-saved-view-save" data-scouting-saved-view-form>
                <label>
                  Save current filter as
                  <input name="name" value="${escapeHtml(scoutingSavedViewNameDraft)}" placeholder="Example: U23 attacking fullbacks" required data-scouting-saved-view-name />
                </label>
                <button type="button" class="scouting-primary-button" data-save-scouting-current-view>Save current view</button>
              </form>
            `
            : ""
        }
        <section class="scouting-saved-view-section">
          <div class="scouting-saved-view-section-head">
            <h3>Quick presets</h3>
            <span>${escapeHtml(getScoutingSavedViewPresets().length)} presets</span>
          </div>
          <div class="scouting-preset-view-list">
            ${getScoutingSavedViewPresets()
              .map((preset) => `<button type="button" data-apply-scouting-preset-view="${escapeHtml(preset.id)}">${escapeHtml(preset.name)}</button>`)
              .join("")}
          </div>
        </section>
        <section class="scouting-saved-view-section">
          <div class="scouting-saved-view-section-head">
            <h3>Your saved views</h3>
            <span>${escapeHtml(savedViews.length)} saved</span>
          </div>
          <div class="scouting-saved-view-list">
            ${
              savedViews.length
                ? savedViews
                    .map(
                      (view) => `
                        <article>
                          <button type="button" data-apply-scouting-saved-view="${escapeHtml(view.id)}">
                            <strong>${escapeHtml(view.name)}</strong>
                            <span>${escapeHtml([
                              view.filters.signalMode !== "all" ? view.filters.signalMode : "",
                              view.filters.position !== "all" ? view.filters.position : "",
                              view.filters.league !== "all" ? view.filters.league : "",
                              view.filters.season !== "all" ? view.filters.season : "",
                              view.filters.roleFitMin ? `Role P${view.filters.roleFitMin}+` : "",
                              view.filters.query ? `Search: ${view.filters.query}` : "",
                            ].filter(Boolean).join(" / ") || "All players")}</span>
                          </button>
                          ${canEdit ? `<button type="button" data-delete-scouting-saved-view="${escapeHtml(view.id)}" aria-label="Delete ${escapeHtml(view.name)}">x</button>` : ""}
                        </article>
                      `
                    )
                    .join("")
                : `<p class="scouting-muted">No saved views yet. Save useful searches such as U23 fullbacks, priority fits or value cases.</p>`
            }
          </div>
        </section>
      </section>
    </div>
  `;
}
function getScoutingDataQualitySummary() {
  const database = getScoutingDatabase();
  const records = database?.records || [];
  const options = getScoutingDatabaseOptions();
  const metricOptions = getScoutingMetricOptions();
  const metricOptionCount = metricOptions.length;
  const cacheKey = [
    getScoutingRecordLookupFingerprint(database),
    metricOptionCount,
    options.seasons.length,
    options.leagues.length,
    options.positions.length,
    getScoutingDatabaseTotalCount(database),
    database?.sourceRows || 0,
    scoutingDatabaseCapabilitySnapshot?.rowCount || 0,
  ].join("|");
  if (scoutingDataQualitySummaryCache.key === cacheKey && scoutingDataQualitySummaryCache.value) {
    return scoutingDataQualitySummaryCache.value;
  }
  const seenKeys = new Set();
  let duplicateRows = 0;
  let missingCore = 0;
  let missingAge = 0;
  let missingMinutes = 0;
  let metricValueCount = 0;
  let trustedMetrics = 0;
  let estimatedMetrics = 0;
  let missingMetrics = 0;
  records.forEach((record) => {
    const key = getScoutingRecordMergeKey(record);
    if (seenKeys.has(key)) {
      duplicateRows += 1;
    }
    seenKeys.add(key);
    if (!getScoutingRecordName(record) || !getScoutingRecordPosition(record) || !getScoutingRecordSeason(record)) {
      missingCore += 1;
    }
    if (!Number.isFinite(getScoutingRecordAge(record))) {
      missingAge += 1;
    }
    if (!getScoutingRecordMinutes(record)) {
      missingMinutes += 1;
    }
    const rowMetricValueCount = getScoutingRecordMetricValueCount(record);
    metricValueCount += rowMetricValueCount;
    const metrics = record?.[scoutingRecordIndex.metrics];
    const qualityMap = record?.[scoutingRecordIndex.metricQuality] || {};
    const entries = Array.isArray(metrics)
      ? metrics.map((entry, index) => [metricOptions[index]?.id || String(index), entry])
      : Object.entries(metrics || {});
    entries.forEach(([metricId, entry]) => {
      const value = entry && typeof entry === "object" && !Array.isArray(entry) ? entry.value : entry;
      if (!Number.isFinite(Number(value))) {
        return;
      }
      const quality = entry && typeof entry === "object" && !Array.isArray(entry)
        ? normalizeScoutingMetricQuality(entry.quality)
        : normalizeScoutingMetricQuality(qualityMap[metricId]);
      if (quality === "trusted") {
        trustedMetrics += 1;
      } else if (quality === "estimated") {
        estimatedMetrics += 1;
      }
    });
    missingMetrics += Math.max(0, metricOptionCount - rowMetricValueCount);
  });
  const metricAverage = records.length ? Math.round(metricValueCount / records.length) : 0;
  const coreCompleteness = records.length ? Math.round(((records.length - missingCore) / records.length) * 100) : 0;
  const summary = {
    sampleRecords: records.length,
    players: getScoutingDatabaseTotalCount(database),
    sourceRows: Math.max(0, Math.floor(Number(scoutingDatabaseCapabilitySnapshot?.rowCount || database?.sourceRows) || 0)),
    metrics: database?.metrics?.length || 0,
    seasons: options.seasons.length,
    leagues: options.leagues.length,
    positions: options.positions.length,
    duplicateRows,
    missingCore,
    missingAge,
    missingMinutes,
    metricAverage,
    coreCompleteness,
    trustedMetrics,
    estimatedMetrics,
    missingMetrics,
  };
  scoutingDataQualitySummaryCache = { key: cacheKey, value: summary };
  return summary;
}
function renderScoutingDataQualityPanel() {
  const summary = getScoutingDataQualitySummary();
  const capability = scoutingDatabaseCapabilitySnapshot;
  const sourceLabel = capability?.readMode === "versioned"
    ? `Version ${capability.activeDatasetVersion?.version_number || "active"}`
    : capability?.readMode === "legacy-server"
      ? "Server transition"
      : capability?.degraded
        ? "Bundled fallback · server unavailable"
        : "Bundled fallback";
  return `
    <section class="scouting-data-quality">
      <div>
        <span>Data foundation</span>
        <strong>${summary.coreCompleteness}% completeness in loaded sample</strong>
        <p>${escapeHtml(`${summary.players.toLocaleString("en-US")} players / ${summary.metrics} metrics${summary.sourceRows ? ` / ${summary.sourceRows.toLocaleString("en-US")} source rows` : ""} / ${sourceLabel}`)}</p>
        <small>${escapeHtml(`${summary.sampleRecords.toLocaleString("en-US")} player rows inspected in the current loaded sample.`)}</small>
        ${capability?.degraded && capability.fallbackReason ? `<small>${escapeHtml(capability.fallbackReason)}</small>` : ""}
      </div>
      <div class="scouting-data-quality-grid">
        <article><span>Seasons</span><strong>${escapeHtml(summary.seasons)}</strong><em>${escapeHtml(summary.leagues)} leagues</em></article>
        <article><span>Positions</span><strong>${escapeHtml(summary.positions)}</strong><em>Parsed role tokens</em></article>
        <article><span>Sample depth</span><strong>${escapeHtml(summary.metricAverage)}</strong><em>avg values/player</em></article>
        <article><span>Sample duplicates</span><strong>${escapeHtml(summary.duplicateRows)}</strong><em>same player/team/season</em></article>
        <article><span>Sample trust</span><strong>${escapeHtml(summary.trustedMetrics)}</strong><em>${escapeHtml(summary.estimatedMetrics)} estimated values</em></article>
        <article><span>Sample gaps</span><strong>${escapeHtml(summary.missingMetrics)}</strong><em>${escapeHtml(summary.missingMinutes)} rows missing minutes</em></article>
      </div>
    </section>
  `;
}
function renderFootballScienceDbQualityPlayerList(players = [], emptyLabel = "No review cases in this queue.") {
  if (!players.length) {
    return `<p class="scouting-muted">${escapeHtml(emptyLabel)}</p>`;
  }
  return `
    <div class="scouting-fsdb-quality-list">
      ${players
        .slice(0, 6)
        .map((player) => {
          const detail = [
            player.team,
            player.position,
            player.nationality,
            player.genderSegment && player.genderSegment !== "unknown" ? player.genderSegment : "",
          ].filter(Boolean).join(" / ");
          const signals = [
            player.dedupeKeyPresent ? "dedupe key" : "no dedupe",
            `${player.sourceLinkCount} sources`,
            `${player.metricCount} metrics`,
          ].join(" · ");
          const reviewReason = player.reviewReasons?.[0]?.label || player.reviewLabel || "";
          return `
            <button
              type="button"
              class="scouting-fsdb-quality-player"
              data-open-fsdb-profile="${escapeHtml(player.id)}"
              data-fsdb-profile-id="${escapeHtml(player.id)}"
              data-fsdb-profile-fsdb-id="${escapeHtml(player.fsdbId)}"
            >
              <strong>${escapeHtml(player.name)}</strong>
              <span>${escapeHtml(detail || "Identity details missing")}</span>
              <em>${escapeHtml(reviewReason ? `${reviewReason} · ${signals}` : signals)}</em>
            </button>
          `;
        })
        .join("")}
    </div>
  `;
}
function renderFootballScienceDbQualityPanel() {
  const cache = footballScienceDbQualityService.getCache();
  const summary = cache.summary;
  const status = normalizeScoutingText(cache.status, 40) || "idle";
  const isLoading = status === "loading";
  const total = normalizeFootballScienceDbQualityNumber(summary?.totals?.players);
  const coverage = summary?.coverage || {};
  const counts = summary?.counts || {};
  const totals = summary?.totals || {};
  const generatedAt = summary?.generatedAt ? formatScoutingImportSummaryDate(summary.generatedAt) : "";
  if (!summary && status === "idle") {
    queueFootballScienceDbQualityLoad();
  }
  return `
    <section class="scouting-data-quality scouting-fsdb-quality${isLoading ? " is-loading" : ""}" data-scouting-fsdb-quality-panel>
      <div>
        <span>Source enrichment</span>
        <strong>${summary ? `${coverage.profileCompleteness || 0}% profile coverage` : isLoading ? "Loading quality snapshot" : "Quality snapshot"}</strong>
        <p>${escapeHtml(
          cache.error ||
            (summary
              ? `${total.toLocaleString("en-US")} global players tracked${generatedAt ? ` / updated ${generatedAt}` : ""}`
              : "Server-side quality snapshot for identity, duplicate risk and spider readiness.")
        )}</p>
      </div>
      <div class="scouting-data-quality-grid scouting-fsdb-quality-grid">
        <article><span>Players</span><strong>${escapeHtml(summary ? total.toLocaleString("en-US") : "...")}</strong><em>${escapeHtml(summary ? `${totals.women || 0} women / ${totals.men || 0} men` : "planned count")}</em></article>
        <article><span>Full names</span><strong>${escapeHtml(summary ? `${coverage.fullNamePct || 0}%` : "...")}</strong><em>${escapeHtml(summary ? `${counts.missingFullName || 0} need names` : "name quality")}</em></article>
        <article><span>Dedupe safe</span><strong>${escapeHtml(summary ? `${coverage.dedupePct || 0}%` : "...")}</strong><em>${escapeHtml(summary ? `${counts.missingDedupe || 0} weak identities` : "strong key")}</em></article>
        <article><span>Source links</span><strong>${escapeHtml(summary ? `${coverage.sourceLinkPct || 0}%` : "...")}</strong><em>${escapeHtml(summary ? `${counts.missingSourceLink || 0} source gaps` : "provenance")}</em></article>
        <article><span>Roster / stats</span><strong>${escapeHtml(summary ? `${coverage.rosterPct || 0}% / ${coverage.statsPct || 0}%` : "...")}</strong><em>${escapeHtml(summary ? `${counts.missingStats || 0} missing stats` : "depth")}</em></article>
        <article><span>Spider ready</span><strong>${escapeHtml(summary ? `${coverage.spiderMetricPct || 0}%` : "...")}</strong><em>${escapeHtml(summary ? `${counts.spiderMetricDepth || 0} metric-rich` : "4+ metrics")}</em></article>
      </div>
      <div class="scouting-fsdb-quality-review">
        <article>
          <div>
            <span>Weak identity queue</span>
            <strong>${escapeHtml(counts.missingDedupe || 0)}</strong>
          </div>
          ${renderFootballScienceDbQualityPlayerList(summary?.reviewQueues?.weakIdentity || [], "No weak identity cases in the current snapshot.")}
        </article>
        <article>
          <div>
            <span>Initial-name queue</span>
            <strong>${escapeHtml(counts.initialNames || 0)}</strong>
          </div>
          ${renderFootballScienceDbQualityPlayerList(summary?.reviewQueues?.initialNames || [], "No initial-only player names in the current snapshot.")}
        </article>
      </div>
      <button type="button" class="scouting-secondary-button" data-refresh-fsdb-quality ${isLoading ? "disabled" : ""}>
        ${escapeHtml(isLoading ? "Refreshing..." : "Refresh source quality")}
      </button>
    </section>
  `;
}
function getScoutingDatabaseResultsMarkup() {
  return scoutingDatabaseResultsService.getResultsMarkup();
}
function renderScoutingTargetCard(target) {
  const state = ensureScoutingState();
  const record = getScoutingTargetRecord(target);
  const slot = getScoutingSlotById(target?.slotId);
  const recordName = target?.name || (record ? getScoutingRecordName(record) : "Unknown target");
  const recordClub = target?.club || (record ? getScoutingRecordTeam(record) : "Unknown club");
  const targetRoleFit = record ? getScoutingRoleFitScore(record) : null;
  const bestSignal = record ? getScoutingBestSignal(record) : null;
  const minutes = record ? getScoutingRecordMinutes(record) : 0;
  const age = target?.age || "";
  const isListBacked = Boolean(target?.isListBacked);
  return `
    <article class="scouting-target-card${isListBacked ? " is-list-backed" : ""}" draggable="${isListBacked ? "false" : "true"}" ${isListBacked ? "" : `data-scouting-drag-target="${escapeHtml(target.id)}"`}>
      <div class="scouting-target-main">
        <strong>${escapeHtml(recordName)}</strong>
        <span>${escapeHtml(isListBacked ? target.sourceLabel || "Saved list" : slot ? slot.label : "Open")}</span>
      </div>
      <p class="scouting-note-line">${escapeHtml(recordClub)} · ${escapeHtml(target.position || "Unknown position")} · ${age ? `${escapeHtml(age)} yrs` : ""} · ${formatScoutingNumber(minutes)} min</p>
      <p class="scouting-fit-line">${escapeHtml(target.fit || "n/a")} · ${escapeHtml(slot ? slot.position : "Open role")} · ${record ? `${escapeHtml(getScoutingRoleFitLabel(targetRoleFit))}` : "No profile score"}</p>
      <p class="scouting-note-line">${escapeHtml(target.notes || "No notes yet")}</p>
      <p class="scouting-note-line">${escapeHtml(bestSignal ? `${bestSignal.metric.label} · P${bestSignal.percentile}` : target.signalLabel ? `${target.signalLabel} · P${target.signalPercentile || "-"}` : target.fit ? `Status: ${target.fit}` : "No standout signal")}</p>
      <div class="scouting-workflow-meta">
        <span>Owner: ${escapeHtml(target.owner || "Unassigned")}</span>
        <span>Next: ${escapeHtml(target.nextAction || "No next action")}</span>
        <span>Due: ${escapeHtml(target.nextActionDate || target.decisionDeadline || "No date")}</span>
        <span>Contact: ${escapeHtml(target.lastContact || "No contact logged")}</span>
      </div>
      <div class="scouting-target-actions">
        ${
          isListBacked
            ? `<span class="scouting-list-backed-badge">List-backed</span>`
            : `
              <label>
                <span>Status</span>
                <select data-scouting-target-status="${escapeHtml(target.id)}">
                  ${getScoutingOptionMarkup(getScoutingStatusOptions(), target.status)}
                </select>
              </label>
              <label>
                <span>Priority</span>
                <select data-scouting-target-priority="${escapeHtml(target.id)}">
                  ${getScoutingOptionMarkup(getScoutingPriorityOptions(), target.priority)}
                </select>
              </label>
            `
        }
        ${record ? `<button type="button" class="scouting-primary-button" data-open-scouting-record="${escapeHtml(target.recordId)}">Open player</button>` : ""}
        ${isListBacked && canEditScoutingWorkspace() ? `<button type="button" class="scouting-secondary-button" data-save-scouting-target="${escapeHtml(target.recordId)}" data-scouting-target-status="longlist" data-scouting-target-priority="normal">Activate pipeline</button>` : ""}
        ${!isListBacked && canEditScoutingWorkspace() ? `<button type="button" data-remove-scouting-target="${escapeHtml(target.id)}" class="scouting-secondary-button">Remove</button>` : ""}
      </div>
    </article>
  `;
}
function renderScoutingTargetsPanel() {
  const state = ensureScoutingState();
  const targets = getScoutingPipelineTargets(state);
  const statusOptions = getScoutingStatusOptions();
  const sortedTargets = [...targets].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  const statusMap = statusOptions.map((statusOption) => {
    const list = sortedTargets.filter((target) => target.status === statusOption.value);
    return {
      ...statusOption,
      list,
    };
  });
  return `
    <section class="scouting-target-board">
      <div class="scouting-target-board-title">
        <h2>Funnel</h2>
        <button type="button" class="scouting-secondary-button" data-collapse-scouting-reports-panel="targets">Göm</button>
      </div>
      <div class="scouting-target-board-columns">
        ${statusMap
          .map(
            (statusBucket) => `
              <div class="scouting-target-board-column" data-scouting-target-drop-status="${escapeHtml(statusBucket.value)}">
                <div class="scouting-target-board-head">
                  <h3>${escapeHtml(statusBucket.label)}</h3>
                  <strong>${statusBucket.list.length}</strong>
                </div>
                <div class="scouting-target-board-list">
                  ${
                    statusBucket.list.length
                      ? statusBucket.list.map(renderScoutingTargetCard).join("")
                      : `<p class="scouting-muted">No targets in ${escapeHtml(statusBucket.label).toLowerCase()} yet.</p>`
                  }
                </div>
              </div>
            `
          )
          .join("")}
      </div>
    </section>
  `;
}
function openScoutingRoleModels(roleModelId = "") {
  scoutingRoleModelBuilderOpen = true;
  scoutingRoleModelEditId = normalizeScoutingText(roleModelId, 120);
  renderScoutingWorkspace({ preserveFocus: true });
  if (!isScoutingDatabaseLoaded()) {
    ensureScoutingDatabaseLoaded()
      .then(() => {
        if (scoutingRoleModelBuilderOpen) {
          renderScoutingWorkspace({ preserveFocus: true });
        }
      })
      .catch(() => {});
  }
}
function closeScoutingRoleModels() {
  scoutingRoleModelBuilderOpen = false;
  scoutingRoleModelEditId = "";
  renderScoutingWorkspace({ preserveFocus: true });
}
function renderScoutingRoleModelSlotOptions(selectedSlotId = "") {
  return scoutingShadowSlots
    .map(
      (slot) =>
        `<option value="${escapeHtml(slot.id)}" ${selectedSlotId === slot.id ? "selected" : ""}>${escapeHtml(slot.label)} - ${escapeHtml(slot.position)}</option>`
    )
    .join("");
}
function renderScoutingRoleModelMetricRows(metricOptions, activeModel = null, defaultSignals = []) {
  const signals = activeModel ? getScoutingRoleModelSignals(activeModel) : [];
  const signalByMetricId = new Map(signals.map((signal) => [normalizeScoutingText(signal.metricId, 120), signal]));
  const defaultSignalByMetricId = new Map(defaultSignals.map((signal) => [normalizeScoutingText(signal.metricId, 120), signal]));
  const selectedSignals = activeModel ? signals : defaultSignals;
  const selectedRankByMetricId = new Map(selectedSignals.map((signal, index) => [normalizeScoutingText(signal.metricId, 120), index]));
  const defaultThreshold = Number.isFinite(Number(activeModel?.minPercentile)) ? Math.max(1, Math.min(99, Math.round(Number(activeModel.minPercentile)))) : 70;
  return metricOptions
    .map((metric, index) => ({ metric, index }))
    .sort((first, second) => {
      const firstRank = selectedRankByMetricId.get(first.metric.id);
      const secondRank = selectedRankByMetricId.get(second.metric.id);
      if (firstRank !== undefined || secondRank !== undefined) {
        return (firstRank ?? Number.MAX_SAFE_INTEGER) - (secondRank ?? Number.MAX_SAFE_INTEGER);
      }
      return first.index - second.index;
    })
    .map(({ metric }) => metric)
    .map((metric) => {
      const signal = signalByMetricId.get(metric.id);
      const defaultSignal = defaultSignalByMetricId.get(metric.id);
      const checked = activeModel ? Boolean(signal) : Boolean(defaultSignal);
      const directionValue = signal?.direction || defaultSignal?.direction || metric.direction;
      const direction = directionValue === "lower" ? "lower" : "higher";
      const thresholdValue = signal?.minPercentile ?? defaultSignal?.minPercentile;
      const threshold = Number.isFinite(Number(thresholdValue)) ? Math.max(1, Math.min(99, Math.round(Number(thresholdValue)))) : defaultThreshold;
      const weightValue = signal?.weight ?? defaultSignal?.weight;
      const weight = Number.isFinite(Number(weightValue)) ? Math.max(1, Math.min(5, Math.round(Number(weightValue)))) : 3;
      return `
        <div class="scouting-role-metric-row${checked ? " is-selected" : ""}" data-role-model-metric-row data-metric-id="${escapeHtml(metric.id)}" data-metric-label="${escapeHtml([metric.label, metric.group, metric.id].filter(Boolean).join(" "))}">
          <label class="scouting-role-metric-use">
            <input type="checkbox" name="metricIds" value="${escapeHtml(metric.id)}" ${checked ? "checked" : ""} data-role-model-metric-checkbox />
            <span>Use</span>
          </label>
          <strong>${escapeHtml(metric.label)}</strong>
          <select name="metricDirection:${escapeHtml(metric.id)}">
            <option value="higher" ${direction === "higher" ? "selected" : ""}>Higher is better</option>
            <option value="lower" ${direction === "lower" ? "selected" : ""}>Lower is better</option>
          </select>
          <input type="number" name="metricThreshold:${escapeHtml(metric.id)}" min="1" max="99" value="${escapeHtml(threshold)}" aria-label="Minimum percentile for ${escapeHtml(metric.label)}" />
          <select name="metricWeight:${escapeHtml(metric.id)}" aria-label="Weight for ${escapeHtml(metric.label)}">
            <option value="5" ${weight === 5 ? "selected" : ""}>Key x5</option>
            <option value="4" ${weight === 4 ? "selected" : ""}>High x4</option>
            <option value="3" ${weight === 3 ? "selected" : ""}>Normal x3</option>
            <option value="2" ${weight === 2 ? "selected" : ""}>Support x2</option>
            <option value="1" ${weight === 1 ? "selected" : ""}>Tie-breaker x1</option>
          </select>
          <button type="button" class="scouting-role-metric-remove" data-remove-role-model-metric="${escapeHtml(metric.id)}" aria-label="Remove ${escapeHtml(metric.label)}">
            <span aria-hidden="true">×</span>
          </button>
        </div>
      `;
    })
    .join("");
}
function setScoutingRoleModelMetricRowSelected(row, selected = true) {
  const checkbox = row?.querySelector("[data-role-model-metric-checkbox]");
  if (!row || !checkbox) {
    return false;
  }
  checkbox.checked = Boolean(selected);
  row.classList.toggle("is-selected", Boolean(selected));
  updateScoutingRoleModelMetricSelectedCount(row.closest("[data-scouting-role-model-form]"));
  return true;
}
function updateScoutingRoleModelMetricSelectedCount(form) {
  const counter = form?.querySelector("[data-scouting-role-model-metric-selected-count]");
  if (!counter) {
    return;
  }
  const selectedCount = form.querySelectorAll("[data-role-model-metric-checkbox]:checked").length;
  counter.textContent = `${selectedCount} selected`;
}
function addScoutingRoleModelMetricFromPicker(form) {
  const searchInput = form?.querySelector("[data-scouting-role-model-metric-search]");
  const query = normalizeScoutingText(searchInput?.value, 180).toLowerCase();
  if (!query) {
    searchInput?.focus();
    return false;
  }
  const rows = Array.from(form.querySelectorAll("[data-role-model-metric-row]"));
  const exactRow =
    rows.find((row) => normalizeScoutingText(row.dataset.metricId, 120).toLowerCase() === query) ||
    rows.find((row) => normalizeScoutingText(row.querySelector("strong")?.textContent, 180).toLowerCase() === query);
  const metricRow = exactRow || rows.find((row) => normalizeScoutingText(row.dataset.metricLabel, 260).toLowerCase().includes(query));
  if (!metricRow) {
    searchInput?.classList.add("is-invalid");
    searchInput?.focus();
    return false;
  }
  setScoutingRoleModelMetricRowSelected(metricRow, true);
  searchInput.value = "";
  searchInput.classList.remove("is-invalid");
  metricRow.scrollIntoView({ block: "nearest", behavior: "smooth" });
  return true;
}
function renderScoutingRoleModelMetricPicker(metricOptions, activeModel = null, defaultSignals = []) {
  const selectedIds = new Set(
    (activeModel ? getScoutingRoleModelSignals(activeModel) : defaultSignals)
      .map((signal) => signal.metricId)
      .map((metricId) => normalizeScoutingText(metricId, 120))
      .filter(Boolean)
  );
  return `
    <div class="scouting-role-metric-search">
      <label>
        Add metric
        <input type="search" list="scouting-role-model-metric-options" placeholder="Search metric, e.g. progressive runs, xA, duels..." data-scouting-role-model-metric-search />
      </label>
      <button type="button" class="scouting-secondary-button" data-add-scouting-role-model-metric>Add metric</button>
      <datalist id="scouting-role-model-metric-options">
        ${metricOptions.map((metric) => `<option value="${escapeHtml(metric.label)}">${escapeHtml(metric.group || metric.id)}</option>`).join("")}
      </datalist>
      <span>${escapeHtml(metricOptions.length)} metrics available · <strong data-scouting-role-model-metric-selected-count>${escapeHtml(selectedIds.size)} selected</strong></span>
    </div>
  `;
}
function renderScoutingRoleModelForm(canEdit, metricOptions, activeModel = null) {
  const modelName = activeModel?.name || "";
  const selectedSlotId = activeModel?.slotId || scoutingShadowSlots[0]?.id || "";
  const selectedSlot = scoutingShadowSlots.find((slot) => slot.id === selectedSlotId);
  const defaultSignals = activeModel ? [] : resolveScoutingRoleModelDefaults(metricOptions, selectedSlot?.position || selectedSlot?.label || "");
  const defaultThreshold = Number.isFinite(Number(activeModel?.minPercentile)) ? Math.max(1, Math.min(99, Math.round(Number(activeModel.minPercentile)))) : 70;
  return canEdit
    ? `<form class="scouting-role-model-form" data-scouting-role-model-form>
        <input type="hidden" name="id" value="${escapeHtml(activeModel?.id || "")}" />
        <div class="scouting-role-model-setup">
          <label>
            Role model name
            <input type="text" name="name" value="${escapeHtml(modelName)}" placeholder="Example: Progressive wide back" required />
          </label>
          <label>
            Position / role
            <select name="slotId">${renderScoutingRoleModelSlotOptions(selectedSlotId)}</select>
          </label>
          <label>
            Default threshold
            <input type="number" min="1" max="99" name="minPercentile" value="${escapeHtml(defaultThreshold)}" />
          </label>
          <label class="is-wide">
            Search intent
            <input type="text" name="searchIntent" value="${escapeHtml(activeModel?.searchIntent || "")}" placeholder="Describe what this role should find, e.g. ball-carrying fullback with crossing volume." />
          </label>
        </div>
        <details class="scouting-role-metric-picker" open>
          <summary>
            <span>Metric blueprint</span>
            <em>Search the database metrics, add KPI, then set direction, threshold and weight.</em>
          </summary>
          ${renderScoutingRoleModelMetricPicker(metricOptions, activeModel, defaultSignals)}
          <div class="scouting-role-metric-head">
            <span>Use</span>
            <span>Metric</span>
            <span>Direction</span>
            <span>Min P</span>
            <span>Weight</span>
            <span></span>
          </div>
          <div class="scouting-role-metric-list">
            ${renderScoutingRoleModelMetricRows(metricOptions, activeModel, defaultSignals)}
          </div>
        </details>
        <label class="scouting-role-model-notes">
          Model notes
          <textarea name="notes" rows="4" placeholder="Add scouting language, video cues, or role-specific context that should guide the search.">${escapeHtml(activeModel?.notes || "")}</textarea>
        </label>
        <button type="submit" class="scouting-primary-button">${activeModel ? "Update role model baseline" : "Save role model blueprint"}</button>
      </form>`
    : `<p class="scouting-muted">Role models editing is locked.</p>`;
}
function renderScoutingRoleModelCard(model, canEdit) {
  const slot = getScoutingSlotById(model.slotId);
  const signals = getScoutingRoleModelSignals(model);
  const candidates = getScoutingRoleModelCandidates(model).slice(0, 3);
  return `
    <article class="scouting-role-model-card${scoutingRoleModelEditId === model.id ? " is-active" : ""}">
      <header class="scouting-role-model-card-head">
        <div>
          <span class="placeholder-tag">Role model</span>
          <strong>${escapeHtml(model.name || "Custom role model")}</strong>
        </div>
        <em>${escapeHtml(slot ? `${slot.label} · ${slot.position}` : "Open role")}</em>
      </header>
      <p class="scouting-role-model-intent">${escapeHtml(model.searchIntent || "Position-specific player search blueprint.")}</p>
      <div class="scouting-role-model-signal-pills" aria-label="Metric blueprint">
        ${
          signals.length
            ? signals.map((signal) => `<span>${escapeHtml(formatScoutingRoleModelSignal(signal))}</span>`).join("")
            : `<span>No metric blueprint</span>`
        }
      </div>
      <div class="scouting-role-model-card-notes">
        <span>Notes</span>
        <p>${escapeHtml(model.notes || "No notes added yet.")}</p>
      </div>
      <div class="scouting-role-model-card-matches">
        <span>Top matches</span>
        ${
          candidates.length
            ? `<div>${candidates
                .map(
                  (entry) => `
                    <button type="button" data-open-scouting-record="${escapeHtml(getScoutingRecordId(entry.record))}">
                      <strong>${escapeHtml(getScoutingRecordName(entry.record))}</strong>
                      <small>Match P${escapeHtml(formatScoutingNumber(entry.score))}</small>
                    </button>
                  `
                )
                .join("")}</div>`
            : `<p>No matching players found yet.</p>`
        }
      </div>
      <footer class="scouting-role-model-card-actions">
        ${canEdit ? `<button type="button" class="scouting-secondary-button" data-edit-scouting-role-model="${escapeHtml(model.id)}">Edit model</button>` : ""}
        ${canEdit ? `<button type="button" class="scouting-secondary-button" data-remove-scouting-role-model="${escapeHtml(model.id)}">Remove model</button>` : ""}
      </footer>
    </article>
  `;
}
function renderScoutingRoleModelsOverlay() {
  if (!scoutingRoleModelBuilderOpen) {
    return "";
  }
  const state = ensureScoutingState();
  const canEdit = canEditScoutingWorkspace();
  const models = getScoutingRoleModels(state);
  const metricOptions = getScoutingMetricOptions();
  const activeModel = models.find((model) => normalizeScoutingText(model.id, 120) === scoutingRoleModelEditId) || null;
  return `
    <div class="scouting-role-model-overlay" data-scouting-role-model-overlay role="dialog" aria-modal="true" aria-label="Manage role models">
      <section class="scouting-role-models scouting-role-model-builder scouting-role-model-modal">
        <div class="scouting-role-model-head">
          <div>
            <p class="placeholder-tag">Search blueprint</p>
            <h2>${activeModel ? "Edit role model" : "Role models"}</h2>
            <p>Build the baseline that grades your own squad and ranks new players against the same position profile.</p>
          </div>
          <div class="scouting-role-model-toolbar">
            <button type="button" class="scouting-report-builder-close" data-close-scouting-role-models aria-label="Close role models">Close</button>
          </div>
        </div>
        <div class="scouting-role-model-modal-grid">
          <div>
            ${renderScoutingRoleModelForm(canEdit, metricOptions, activeModel)}
          </div>
          <aside class="scouting-role-model-side">
            <div class="scouting-shadow-card-head">
              <p class="placeholder-tag">All role models</p>
              <span>${models.length}</span>
            </div>
            <div class="scouting-role-model-list is-overlay-list">
              ${
                models.length
                  ? models.map((model) => renderScoutingRoleModelCard(model, canEdit)).join("")
                  : `<p class="scouting-muted">Create role models to build your recruitment and My Team benchmarks.</p>`
              }
            </div>
          </aside>
        </div>
      </section>
    </div>
  `;
}
function renderScoutingRoleModelsPanel() {
  const state = ensureScoutingState();
  const models = getScoutingRoleModels(state);
  return `
    <section class="scouting-role-models scouting-role-model-launcher">
      <div class="scouting-role-model-head">
        <div>
          <h2>Role models</h2>
          <p>${models.length ? `${escapeHtml(models.length)} active baseline${models.length === 1 ? "" : "s"}` : "No active baselines"}</p>
        </div>
        <div class="scouting-role-model-toolbar">
          <button type="button" class="scouting-secondary-button" data-open-scouting-role-models>Manage role models</button>
        </div>
      </div>
    </section>
  `;
}
function openScoutingReportBuilder() {
  scoutingComparisonReportTitle = "";
  return getScoutingReportsActions().openBuilder();
}
function openScoutingComparisonReportBuilder() {
  if (!canEditScoutingWorkspace()) return;
  const names = getScoutingComparisonLab().playerIds.filter(Boolean)
    .map((id) => getScoutingRecordById(id)).filter(Boolean).map(getScoutingRecordName);
  if (names.length < 2) return;
  scoutingComparisonReportTitle = normalizeScoutingText(names.join(" vs "), 160);
  scoutingReportBuilderOpen = true;
  setScoutingActiveTab("reports");
  ui.scoutingWorkspace?.querySelector('[data-scouting-report-form] [name="title"]')?.focus({ preventScroll: true });
}
function closeScoutingReportBuilder() {
  scoutingComparisonReportTitle = "";
  return getScoutingReportsActions().closeBuilder();
}
function renderScoutingReportBuilderOverlay(canEdit, targetOptions, reportTypeOptions) {
  if (!scoutingReportBuilderOpen) {
    return "";
  }
  return `
    <div class="scouting-report-builder-overlay" data-scouting-report-builder-overlay role="dialog" aria-modal="true" aria-label="Create scout report">
      <section class="scouting-reports-form-card scouting-report-builder-card is-overlay">
        <div class="scouting-report-builder-head">
          <h2>Scout report</h2>
          <button type="button" class="scouting-report-builder-close" data-close-scouting-report-builder aria-label="Close report builder">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
          </button>
        </div>
        <form class="scouting-target-form scouting-report-form is-open" data-scouting-report-form>
          <div class="scouting-report-section is-wide">
            <span>1. Report setup</span>
            <label>
              Report type
              <select name="type" required ${canEdit ? "" : "disabled"}>
                ${reportTypeOptions.map((type) => `<option value="${escapeHtml(type.value)}">${escapeHtml(type.label)}</option>`).join("")}
              </select>
            </label>
            <label>
              Player / target
              <select name="targetId" ${targetOptions ? "" : "disabled"} ${canEdit ? "" : "disabled"}>
                <option value="">Attach to player target</option>
                ${targetOptions}
              </select>
            </label>
            <label>
              Recommendation
              <select name="recommendation" ${canEdit ? "" : "disabled"}>
                ${getScoutingReportRecommendationOptions().map((option) => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`).join("")}
              </select>
            </label>
            <label>
              Scouting source
              <input type="text" name="scoutType" placeholder="Live, video, data or mixed" ${canEdit ? "" : "disabled"} />
            </label>
            <label class="scouting-report-title-field">
              Report title
              <input type="text" name="title" value="${escapeHtml(scoutingComparisonReportTitle)}" required placeholder="Report title" ${canEdit ? "" : "disabled"} />
            </label>
          </div>
          <div class="scouting-report-section">
            <span>2. Core grades</span>
            <label>
              Confidence
              <input type="number" name="confidence" min="1" max="5" value="3" ${canEdit ? "" : "disabled"} />
            </label>
            <label>
              Technical
              <input type="number" name="technical" min="1" max="5" value="3" ${canEdit ? "" : "disabled"} />
            </label>
            <label>
              Tactical
              <input type="number" name="tactical" min="1" max="5" value="3" ${canEdit ? "" : "disabled"} />
            </label>
            <label>
              Physical
              <input type="number" name="physical" min="1" max="5" value="3" ${canEdit ? "" : "disabled"} />
            </label>
            <label>
              Mental
              <input type="number" name="psychological" min="1" max="5" value="3" ${canEdit ? "" : "disabled"} />
            </label>
          </div>
          <div class="scouting-report-section is-wide">
            <span>3. Recruitment assessment</span>
            <label class="scouting-report-summary-field">
              Main assessment
              <textarea name="summary" rows="6" placeholder="Role fit, match context, player usage, and why this matters for our squad." ${canEdit ? "" : "disabled"}></textarea>
            </label>
            <label>
              Top strengths
              <textarea name="strengths" rows="3" placeholder="What stands out positively? Link it to role and metrics." ${canEdit ? "" : "disabled"}></textarea>
            </label>
            <label>
              Risks / questions
              <textarea name="risks" rows="3" placeholder="Data risk, league context, injury/load, tactical translation, contract unknowns." ${canEdit ? "" : "disabled"}></textarea>
            </label>
            <label>
              Recommended next step
              <textarea name="nextStep" rows="3" placeholder="Example: second video review, live watch, agent check, compare against shortlist." ${canEdit ? "" : "disabled"}></textarea>
            </label>
          </div>
          <div class="scouting-report-actions">
            <p>Reports should answer: why this player, why now, what risk, and what decision comes next.</p>
            <button type="submit" class="scouting-primary-button" ${canEdit ? "" : "disabled"}>Save structured report</button>
          </div>
        </form>
      </section>
    </div>
  `;
}
function renderScoutingReportsPanel() {
  const state = ensureScoutingState();
  const canEdit = canEditScoutingWorkspace();
  const reports = getScoutingReports(state);
  const targetOptions = getScoutingReportTargetOptionMarkup();
  const reportTypeOptions = [
    { value: "player", label: "Player report" },
    { value: "opposition", label: "Opposition report" },
  ];
  return `
    <div class="scouting-reports-grid">
      <section class="scouting-reports-list">
        <div class="scouting-reports-list-head">
          <div>
            <h2>Saved reports</h2>
          </div>
          ${canEdit ? `<button type="button" class="scouting-primary-button" data-open-scouting-report-builder>Create report</button>` : ""}
        </div>
        ${reports.length > 3 ? `<input type="search" data-scouting-report-search placeholder="Search reports" aria-label="Search saved reports" />
          <p class="scouting-muted" hidden role="status" data-scouting-report-empty>No matching reports</p>` : ""}
        <div class="scouting-target-board-list">
          ${
            reports.length
              ? reports
                  .map((report) => {
                    const target = state.targets.find((item) => item.id === report.targetId);
                    const targetRecord = target ? getScoutingRecordById(target.recordId) : null;
                    return `
                      <article class="scouting-target-card">
                        <div class="scouting-target-main">
                          <strong>${escapeHtml(report.title || "Scouting report")}</strong>
                          <span>${escapeHtml(report.type === "opposition" ? "Opposition" : "Player")}</span>
                          ${canEdit ? `
                            <details class="scouting-list-menu">
                              <summary aria-label="Report actions for ${escapeHtml(report.title || "Scouting report")}" title="Report actions">...</summary>
                              <div><button type="button" data-delete-scouting-report="${escapeHtml(report.id)}">Delete report</button></div>
                            </details>` : ""}
                        </div>
                        <p class="scouting-note-line">${escapeHtml(targetRecord ? getScoutingRecordName(targetRecord) : target?.name || "No attached target")}</p>
                        <div class="scouting-report-scoreline">
                          <span>${escapeHtml(report.recommendation || "monitor")}</span>
                          <span>Confidence ${escapeHtml(report.confidence || 3)}/5</span>
                          <span>Tec ${escapeHtml(report.technical || 3)}</span>
                          <span>Tac ${escapeHtml(report.tactical || 3)}</span>
                          <span>Phy ${escapeHtml(report.physical || 3)}</span>
                          <span>Psy ${escapeHtml(report.psychological || 3)}</span>
                        </div>
                        <p class="scouting-fit-line">${escapeHtml(report.summary)}</p>
                        <p class="scouting-fit-line">${new Date(report.createdAt).toLocaleString("en-US")}</p>
                      </article>
                    `;
                  })
                  .join("")
              : `<div class="scouting-reports-empty"><strong>No reports yet</strong></div>`
          }
        </div>
      </section>
      ${renderScoutingReportBuilderOverlay(canEdit, targetOptions, reportTypeOptions)}
    </div>
  `;
}
function expandScoutingReportsPanel(panelId) {
  return getScoutingReportsActions().expandPanel(panelId);
}
function collapseScoutingReportsPanel(panelId) {
  return getScoutingReportsActions().collapsePanel(panelId);
}
function renderScoutingOppositionPanel() {
  if (!isScoutingDatabaseLoaded()) {
    return `
      <section class="scouting-load-panel">
        <h2>Opposition scouting</h2>
        <p>Waiting for scouting data before analysis can run.</p>
      </section>
    `;
  }
  const context = getScoutingOppositionContext();
  const players = getScoutingOppositionTeamPlayers();
  const teamOptions = context.teamOptions;
  const seasonOptions = context.seasonOptions;
  const seasonLabel = context.selectedSeason === "all" ? "All seasons" : context.selectedSeason;
  const topAttackThreats = getScoutingOppositionThreatRows(players, ["xG", "Goals", "Shots"], "Role fit", 4);
  const topCreativeThreats = getScoutingOppositionThreatRows(players, ["xA", "Assists", "Key passes"], "Role fit", 4);
  const topAerialThreats = getScoutingOppositionThreatRows(players, ["Aerial duels won", "Aerial duels"], "Role fit", 4);
  const slotThreats = scoutingShadowSlots
    .map((slot) => ({
      slot,
      records: getScoutingOppositionMatchupRows(players, slot.id, 2),
    }))
    .filter((entry) => entry.records.length);
  const summaryText = getScoutingOppositionSummaryText();
  const reportText = getScoutingOppositionReportText();
  scoutingOppositionLatestSnapshot = {
    team: context.selectedTeam || "All teams",
    season: context.selectedSeason,
    seasonLabel,
    totalPlayers: players.length,
    minMinutes: context.minMinutes,
    summary: summaryText,
    memo: reportText,
  };
  return `
    <section class="scouting-opposition-shell">
      <article class="scouting-opposition-controls">
        <h2>Opposition command</h2>
        <form class="scouting-target-form is-open scouting-opposition-form" data-scouting-opposition-form>
          <select name="team">
            <option value="">All teams</option>
            ${teamOptions
              .map((team) => `<option value="${escapeHtml(team)}" ${context.selectedTeam === team ? "selected" : ""}>${escapeHtml(team)}</option>`)
              .join("")}
          </select>
          <select name="season">
            ${seasonOptions
              .map(
                (season) =>
                  `<option value="${escapeHtml(season)}" ${context.selectedSeason === season ? "selected" : ""}>${season === "all" ? "All seasons" : escapeHtml(season)}</option>`
              )
              .join("")}
          </select>
          <input type="number" name="minMinutes" min="0" max="10000" value="${escapeHtml(String(context.minMinutes))}" placeholder="Minimum minutes" />
          <button type="submit" class="scouting-primary-button">Update scan</button>
          <button type="button" class="scouting-secondary-button" data-create-scouting-opposition-report ${players.length ? "" : "disabled"}>
            Save opposition memo
          </button>
        </form>
        <p class="scouting-opposition-summary">${escapeHtml(summaryText)}</p>
        <p class="scouting-muted">
          Team: ${escapeHtml(context.selectedTeam || "All teams")} · Season: ${escapeHtml(seasonLabel)} · Players: ${players.length.toLocaleString("en-US")} · Min minutes: ${escapeHtml(
    formatScoutingNumber(context.minMinutes)
  )}
        </p>
      </article>
      <section class="scouting-opposition-grid">
        <article class="scouting-opposition-block">
          <h3>Attack threat</h3>
          ${
            topAttackThreats.length
              ? topAttackThreats
                  .map(
                    (entry) => `
                      <article class="scouting-target-card">
                        <div class="scouting-target-main">
                          <strong>${escapeHtml(getScoutingRecordName(entry.record))}</strong>
                          <span>${escapeHtml(entry.metricLabel)} · P${escapeHtml(formatScoutingNumber(entry.score))}</span>
                        </div>
                        <p class="scouting-note-line">${escapeHtml(getScoutingRecordTeam(entry.record))} · ${escapeHtml(getScoutingRecordPosition(entry.record))}</p>
                        <button type="button" class="scouting-secondary-button" data-open-scouting-record="${escapeHtml(getScoutingRecordId(entry.record))}">Open profile</button>
                      </article>
                    `
                  )
                  .join("")
              : `<p class="scouting-muted">No clear attack threats for this set.</p>`
          }
        </article>
        <article class="scouting-opposition-block">
          <h3>Chance creator threat</h3>
          ${
            topCreativeThreats.length
              ? topCreativeThreats
                  .map(
                    (entry) => `
                      <article class="scouting-target-card">
                        <div class="scouting-target-main">
                          <strong>${escapeHtml(getScoutingRecordName(entry.record))}</strong>
                          <span>${escapeHtml(entry.metricLabel)} · P${escapeHtml(formatScoutingNumber(entry.score))}</span>
                        </div>
                        <p class="scouting-note-line">${escapeHtml(getScoutingRecordTeam(entry.record))} · ${escapeHtml(getScoutingRecordPosition(entry.record))}</p>
                        <button type="button" class="scouting-secondary-button" data-open-scouting-record="${escapeHtml(getScoutingRecordId(entry.record))}">Open profile</button>
                      </article>
                    `
                  )
                  .join("")
              : `<p class="scouting-muted">No clear creator threats for this set.</p>`
          }
        </article>
        <article class="scouting-opposition-block">
          <h3>Aerial / set-piece threat</h3>
          ${
            topAerialThreats.length
              ? topAerialThreats
                  .map(
                    (entry) => `
                      <article class="scouting-target-card">
                        <div class="scouting-target-main">
                          <strong>${escapeHtml(getScoutingRecordName(entry.record))}</strong>
                          <span>${escapeHtml(entry.metricLabel)} · P${escapeHtml(formatScoutingNumber(entry.score))}</span>
                        </div>
                        <p class="scouting-note-line">${escapeHtml(getScoutingRecordTeam(entry.record))} · ${escapeHtml(getScoutingRecordPosition(entry.record))}</p>
                        <button type="button" class="scouting-secondary-button" data-open-scouting-record="${escapeHtml(getScoutingRecordId(entry.record))}">Open profile</button>
                      </article>
                    `
                  )
                  .join("")
              : `<p class="scouting-muted">No clear aerial threats for this set.</p>`
          }
        </article>
      </section>
      <section class="scouting-opposition-block">
        <h3>Role-risk matchups</h3>
        ${
          slotThreats.length
            ? `
              <div class="scouting-opposition-slot-grid">
                ${slotThreats
                  .map(
                    (entry) => `
                      <article class="scouting-target-card">
                        <div class="scouting-target-main">
                          <strong>${escapeHtml(entry.slot.label)} (${escapeHtml(entry.slot.position)})</strong>
                          <span>${entry.records.length} matched players</span>
                        </div>
                        ${entry.records
                          .map(
                            (item) => `
                              <p class="scouting-note-line">${escapeHtml(getScoutingRecordName(item.record))} · P${escapeHtml(formatScoutingNumber(item.fit))}</p>
                              <button type="button" class="scouting-secondary-button" data-open-scouting-record="${escapeHtml(getScoutingRecordId(item.record))}">Open profile</button>
                            `
                          )
                          .join("")}
                      </article>
                    `
                  )
                  .join("")}
              </div>
            `
            : `<p class="scouting-muted">No role-specific opposition matchups yet.</p>`
        }
      </section>
    </section>
  `;
}
function renderScoutingFuturePanel(type) {
  if (type === "opposition") {
    return renderScoutingOppositionPanel();
  }
  const copy = "Reports will turn shortlisted players into recruitment dossiers, role-fit notes and decision memos.";
  return `
    <section class="scouting-load-panel">
      <h2>Scouting reports</h2>
      <p>${escapeHtml(copy)}</p>
    </section>
  `;
}
function renderScoutingShadowPlayerProfileButton(record, recordId) {
  return `
    <button type="button" class="scouting-shadow-profile-trigger" data-open-scouting-record="${escapeHtml(recordId)}" aria-label="Open profile for ${escapeHtml(getScoutingRecordName(record))}">
      ${renderScoutingRecordAvatar(record)}
    </button>
  `;
}
function renderScoutingShadowPlayerMenu(record, slot, recordId) {
  if (!canEditScoutingWorkspace()) {
    return "";
  }
  return `
    <details class="scouting-shadow-player-menu">
      <summary aria-label="More actions for ${escapeHtml(getScoutingRecordName(record))}">...</summary>
      <div>
        <button type="button" class="is-danger" data-remove-scouting-shadow-slot="${escapeHtml(slot.id)}" data-remove-scouting-shadow-record="${escapeHtml(recordId)}">
          <span aria-hidden="true">🗑</span>
          Remove
        </button>
      </div>
    </details>
  `;
}
function renderScoutingProfileModal(options = {}) {
  const state = ensureScoutingState();
  const record = getScoutingStoredPlayerRecord(state.selectedRecordId, state);
  if (!record) {
    return "";
  }
  const recordId = getScoutingRecordId(record);
  const activeProfileTab = normalizeScoutingProfileTab(state.profileTab);
  const lightweightOverview = options.lightweightOverview === true && activeProfileTab === "overview";
  if (lightweightOverview) {
    const canEdit = canEditScoutingWorkspace();
    const favorite = isScoutingRecordFavorited(recordId);
    const shadowRoles = scoutingShadowSlots.filter((slot) => getScoutingShadowSlotRecordIds(slot.id, state).includes(recordId));
    const targetSlotId = getSelectedScoutingShadowSlotId(state) || scoutingShadowSlots[0]?.id || "";
    const slotOptions = scoutingShadowSlots
      .map((slot) => `<option value="${escapeHtml(slot.id)}" ${targetSlotId === slot.id ? "selected" : ""}>${escapeHtml(slot.label)} - ${escapeHtml(slot.position)}</option>`)
      .join("");
    return `
      <div class="scouting-profile-backdrop" data-close-scouting-profile>
        <article class="scouting-profile-modal" data-scouting-profile-modal role="dialog" aria-modal="true" aria-labelledby="scouting-profile-dialog-title" tabindex="-1" aria-busy="true">
          <button type="button" class="scouting-profile-close" data-close-scouting-profile aria-label="Close scouting profile">
            <span aria-hidden="true">×</span>
          </button>
          <header class="scouting-profile-head">
            <div class="scouting-profile-identity">
              <h2 id="scouting-profile-dialog-title">
                <span>${escapeHtml(getScoutingRecordName(record))}</span>
                <button
                  type="button"
                  class="scouting-profile-favorite-star${favorite ? " is-active" : ""}"
                  data-toggle-scouting-favorite="${escapeHtml(recordId)}"
                  aria-label="${favorite ? "Remove favorite" : "Add favorite"}"
                  aria-pressed="${favorite ? "true" : "false"}"
                  ${canEdit ? "" : "disabled"}
                >
                  <span aria-hidden="true">★</span>
                  <span class="scouting-sr-only">${favorite ? "Favorited" : "Favorite"}</span>
                </button>
              </h2>
              <div class="scouting-profile-identity-meta">
                <span><strong>Position</strong>${escapeHtml(getScoutingRecordPosition(record) || "Unknown")}</span>
                <span><strong>Club</strong>${escapeHtml(getScoutingRecordTeam(record) || "Unknown club")}</span>
              </div>
            </div>
          </header>
          <div class="scouting-profile-tabs-row">
            ${renderScoutingProfileTabs(activeProfileTab)}
            <div class="scouting-profile-tabs-actions">
              <span class="scouting-profile-shadow-count">
                <strong data-scouting-profile-role-stack>${escapeHtml(String(shadowRoles.length))}</strong>
                <em data-scouting-profile-role-stack-label>Shadow XI</em>
              </span>
              <details class="scouting-profile-action-menu">
                <summary>Player actions</summary>
                <div class="scouting-profile-action-menu-panel">
                  <section>
                    <p class="placeholder-tag">Shadow XI</p>
                    <div class="scouting-profile-action-grid">
                      <label>
                        <span>Shadow slot</span>
                        <select data-scouting-profile-slot ${canEdit ? "" : "disabled"}>${slotOptions}</select>
                      </label>
                      <button type="button" class="scouting-primary-button" data-add-scouting-record-to-shadow="${escapeHtml(recordId)}" ${canEdit ? "" : "disabled"}>Add to wishlist</button>
                    </div>
                  </section>
                </div>
              </details>
            </div>
          </div>
          ${renderScoutingProfileTabPanel({
            activeTab: activeProfileTab,
            content: `
              <section class="scouting-profile-role-spider-grid" aria-live="polite">
                <div class="scouting-radar-head"><h3>Loading player analysis...</h3></div>
                <div class="scouting-profile-spider-context"><span>Preparing role profile</span></div>
              </section>
            `,
          })}
        </article>
      </div>
    `;
  }
  const canEdit = canEditScoutingWorkspace();
  const canSendToTransferRoom = canSendScoutingRecordToTransferRoom();
  const favorite = isScoutingRecordFavorited(recordId);
  const profileRoleProfileId = normalizeScoutingRoleProfileId(state.profileRoleProfileId, "auto");
  const selectedProfileRoleId = profileRoleProfileId === "auto" ? "" : profileRoleProfileId;
  const needsPerformanceData = activeProfileTab === "performance";
  const needsRoleSpiderData = activeProfileTab === "overview" || activeProfileTab === "performance";
  const needsPlayerRows = needsRoleSpiderData || activeProfileTab === "history";
  const playerRows = needsPlayerRows ? getScoutingRecordsForPlayer(record).slice(0, 20) : [];
  const spiderContext = needsRoleSpiderData ? getScoutingProfileSpiderContext(record, playerRows, selectedProfileRoleId) : null;
  const spiderRecord = spiderContext?.record || record;
  const radarTemplate = needsRoleSpiderData ? getScoutingRadarTemplate(spiderRecord, selectedProfileRoleId) : { profileLabel: "" };
  const profileMetrics = needsRoleSpiderData ? getScoutingRoleMetricRows(spiderRecord, radarTemplate) : [];
  const shadowRoles = scoutingShadowSlots.filter((slot) => getScoutingShadowSlotRecordIds(slot.id, state).includes(recordId));
  const target = findScoutingTargetByRecordId(recordId, state);
  const listOptions = state.lists
    .map((list) => `<option value="${escapeHtml(list.id)}">${escapeHtml(list.name)}</option>`)
    .join("");
  const targetStatus = target?.status || getScoutingStatusOptions()[0]?.value || "new";
  const targetPriority = target?.priority || getScoutingPriorityOptions()[0]?.value || "normal";
  const targetSlotId = target?.slotId || getSelectedScoutingShadowSlotId(state) || scoutingShadowSlots[0]?.id || "";
  const nationality = getScoutingRecordNationalityMeta(record);
  const slotOptions = scoutingShadowSlots
    .map((slot) => `<option value="${escapeHtml(slot.id)}" ${targetSlotId === slot.id ? "selected" : ""}>${escapeHtml(slot.label)} - ${escapeHtml(slot.position)}</option>`)
    .join("");
  let activeProfileContent = "";
  if (activeProfileTab === "overview") {
    activeProfileContent = `
      ${renderScoutingProfileRoleSpiderGrid(spiderRecord, selectedProfileRoleId, profileRoleProfileId, radarTemplate, profileMetrics, spiderContext)}
      ${renderScoutingProfileOverviewPanelShell(record)}
    `;
  } else if (activeProfileTab === "market") {
    activeProfileContent = renderScoutingMarketIntelligencePanel(record, state);
  } else if (activeProfileTab === "performance") {
    activeProfileContent = renderScoutingProfileRoleSpiderGrid(spiderRecord, selectedProfileRoleId, profileRoleProfileId, radarTemplate, profileMetrics, spiderContext);
  } else if (activeProfileTab === "squad") {
    activeProfileContent = renderScoutingSquadFitPanel(record, state);
  } else if (activeProfileTab === "reports") {
    activeProfileContent = renderScoutingProfileReportsTab(record, state);
  } else if (activeProfileTab === "contacts") {
    activeProfileContent = renderScoutingContactsTab(record, state);
  } else if (activeProfileTab === "history") {
    activeProfileContent = renderScoutingProfileHistoryTab(record, playerRows);
  }
  return `
    <div class="scouting-profile-backdrop" data-close-scouting-profile>
      <article class="scouting-profile-modal" data-scouting-profile-modal role="dialog" aria-modal="true" aria-labelledby="scouting-profile-dialog-title" tabindex="-1">
        <div class="scouting-profile-top-actions">
          ${renderScoutingProfileNavigation(record)}
        </div>
        <button type="button" class="scouting-profile-close" data-close-scouting-profile aria-label="Close scouting profile">
          <span aria-hidden="true">×</span>
        </button>
        <header class="scouting-profile-head">
          <div class="scouting-profile-identity">
            <h2 id="scouting-profile-dialog-title">
              <span>${escapeHtml(getScoutingRecordName(record))}</span>
              <button
                type="button"
                class="scouting-profile-favorite-star${favorite ? " is-active" : ""}"
                data-toggle-scouting-favorite="${escapeHtml(recordId)}"
                aria-label="${favorite ? "Remove favorite" : "Add favorite"}"
                aria-pressed="${favorite ? "true" : "false"}"
                ${canEdit ? "" : "disabled"}
              >
                <span aria-hidden="true">★</span>
                <span class="scouting-sr-only">${favorite ? "Favorited" : "Favorite"}</span>
              </button>
            </h2>
            <div class="scouting-profile-identity-meta">
              <span><strong>Nation</strong>${nationality.flag ? `<i aria-hidden="true">${escapeHtml(nationality.flag)}</i>` : ""}${escapeHtml([nationality.code, nationality.label].filter(Boolean).join(" · ") || "Unknown")}</span>
              <span><strong>Age</strong>${escapeHtml(getScoutingRecordAge(record) ? `${formatScoutingNumber(getScoutingRecordAge(record))} yrs` : "Unknown")}</span>
              <span><strong>Club</strong>${escapeHtml(getScoutingRecordTeam(record) || "Unknown club")}</span>
            </div>
          </div>
        </header>
        <div class="scouting-profile-tabs-row">
          ${renderScoutingProfileTabs(activeProfileTab)}
          <div class="scouting-profile-tabs-actions">
            ${
              shadowRoles.length
                ? `<span class="scouting-profile-shadow-count" title="${escapeHtml(shadowRoles.map((slot) => slot.label).join(", "))}">
                    <strong data-scouting-profile-role-stack>${escapeHtml(String(shadowRoles.length))}</strong>
                    <em data-scouting-profile-role-stack-label>Shadow XI</em>
                  </span>`
                : `<span class="scouting-sr-only" data-scouting-profile-role-stack>0</span>`
            }
            <details class="scouting-profile-action-menu">
              <summary>Player actions</summary>
              <div class="scouting-profile-action-menu-panel">
                <section>
                  <p class="placeholder-tag">Quick actions</p>
                  <div class="scouting-profile-action-row">
                    <button type="button" class="scouting-star-button${favorite ? " is-active" : ""}" data-toggle-scouting-favorite="${escapeHtml(recordId)}" ${canEdit ? "" : "disabled"}>${favorite ? "Favorited" : "Favorite"}</button>
                    ${renderScoutingComparePick(recordId, getScoutingRecordName(record), false, state)}
                    <button type="button" class="scouting-primary-button" data-create-scouting-profile-report="${escapeHtml(recordId)}" ${canEdit ? "" : "disabled"}>
                      Add pipeline + report draft
                    </button>
                    <button type="button" class="scouting-secondary-button" data-send-scouting-record-to-transfer-room="${escapeHtml(recordId)}" ${canSendToTransferRoom ? "" : "disabled"}>
                      Send to Transfer Room
                    </button>
                  </div>
                </section>
                <section>
                  <p class="placeholder-tag">Lists and Shadow XI</p>
                  <div class="scouting-profile-action-grid">
                    <label>
                      <span>Add to list</span>
                      <select data-scouting-profile-list ${canEdit ? "" : "disabled"}>${listOptions}</select>
                    </label>
                    <button type="button" class="scouting-primary-button" data-add-scouting-record-to-list="${escapeHtml(recordId)}" ${canEdit ? "" : "disabled"}>Add</button>
                    <label>
                      <span>Shadow slot</span>
                      <select data-scouting-profile-slot ${canEdit ? "" : "disabled"}>${slotOptions}</select>
                    </label>
                    <button type="button" class="scouting-primary-button" data-add-scouting-record-to-shadow="${escapeHtml(recordId)}" ${canEdit ? "" : "disabled"}>Add to wishlist</button>
                  </div>
                </section>
                <section>
                  <p class="placeholder-tag">Pipeline</p>
                  <form class="scouting-target-form is-open" data-scouting-target-form="${escapeHtml(recordId)}">
                    <select name="status" ${canEdit ? "" : "disabled"}>
                      ${getScoutingOptionMarkup(getScoutingStatusOptions(), targetStatus)}
                    </select>
                    <select name="priority" ${canEdit ? "" : "disabled"}>
                      ${getScoutingOptionMarkup(getScoutingPriorityOptions(), targetPriority)}
                    </select>
                    <select name="slotId" ${canEdit ? "" : "disabled"}>${slotOptions}</select>
                    <input type="text" name="notes" placeholder="Pipeline notes" value="${escapeHtml(target?.notes || "")}" ${canEdit ? "" : "disabled"} />
                    <input type="text" name="owner" placeholder="Owner / scout" value="${escapeHtml(target?.owner || "")}" ${canEdit ? "" : "disabled"} />
                    <input type="text" name="nextAction" placeholder="Next action" value="${escapeHtml(target?.nextAction || "")}" ${canEdit ? "" : "disabled"} />
                    <input type="date" name="nextActionDate" value="${escapeHtml(target?.nextActionDate || "")}" ${canEdit ? "" : "disabled"} />
                    <input type="date" name="lastContact" value="${escapeHtml(target?.lastContact || "")}" ${canEdit ? "" : "disabled"} />
                    <input type="date" name="decisionDeadline" value="${escapeHtml(target?.decisionDeadline || "")}" ${canEdit ? "" : "disabled"} />
                    <button type="submit" class="scouting-primary-button" ${canEdit ? "" : "disabled"}>
                      ${target ? "Update pipeline" : "Add pipeline"}
                    </button>
                  </form>
                </section>
              </div>
            </details>
          </div>
        </div>
        ${renderScoutingProfileTabPanel({ activeTab: activeProfileTab, content: activeProfileContent })}
      </article>
    </div>
  `;
}
function renderScoutingActiveContent() {
  const state = ensureScoutingState();
  return renderScoutingActiveContentByTab({
    activeTab: state.activeTab,
    canEdit: canEditScoutingWorkspace,
    comparisonCandidatesOpen: scoutingComparisonCandidatesOpen,
    comparisonMetricFilterQuery: scoutingComparisonMetricFilterQuery,
    comparisonMetricMenuOpen: scoutingComparisonMetricMenuOpen,
    comparisonPlayerSearchQuery: scoutingComparisonPlayerSearchQuery,
    comparisonSearchCache: getScoutingComparisonSearchCache(),
    getComparisonFact: (record, field) => {
      const value = record?.[scoutingRecordIndex[field]];
      return value == null || value === "" ? null : getScoutingMetricValue(record, field);
    },
    databaseError: scoutingDatabaseError,
    expandedPanels: scoutingReportsExpandedPanels,
    formatNumber: formatScoutingNumber,
    getComparisonCachedRecordById: getScoutingComparisonCachedRecordById,
    getComparisonLab: getScoutingComparisonLab,
    getComparisonPercentile: getScoutingComparisonPercentile,
    getDatabase: getScoutingDatabase,
    getDatabaseResultsMarkup: getScoutingDatabaseResultsMarkup,
    getFootballScienceDbGenderSegmentLabel,
    getIntelligenceProfile: getScoutingIntelligenceProfile,
    getMetric: getScoutingMetric,
    getMetricOptions: getScoutingMetricOptions,
    getMetricValue: getScoutingMetricValue,
    getMyTeamAssignedIds: getScoutingMyTeamAssignedIds,
    getMyTeamPlayerById: getScoutingMyTeamPlayerById,
    getMyTeamPlayerId: getScoutingMyTeamPlayerId,
    getMyTeamPlayers: getScoutingMyTeamPlayers,
    getMyTeamSlotPitchPosition: getScoutingMyTeamSlotPitchPosition,
    getMyTeamState: getScoutingMyTeamState,
    getPercentile: getScoutingPercentile,
    getPitchFormationClass: getScoutingPitchFormationClass,
    getRecordAvatar: renderScoutingRecordAvatar,
    getRecordById: getScoutingRecordById,
    getRecordId: getScoutingRecordId,
    getRecordLeague: getScoutingRecordLeague,
    getRecordMinutes: getScoutingRecordMinutes,
    getRecordName: getScoutingRecordName,
    getRecordPosition: getScoutingRecordPosition,
    getRecordSeason: getScoutingRecordSeason,
    getRecordTeam: getScoutingRecordTeam,
    getRoleModels: getScoutingRoleModels,
    getSelectedShadowSlotId: getSelectedScoutingShadowSlotId,
    getShadowBoardVisibilityLabel: getScoutingShadowBoardVisibilityLabel,
    getShadowBoardVisibilityOptions: getScoutingShadowBoardVisibilityOptions,
    getShadowBoards: getScoutingShadowBoards,
    getShadowSlotPitchPosition: getScoutingShadowSlotPitchPosition,
    getShadowSlotRecordIds: getScoutingShadowSlotRecordIds,
    getShadowSlotRecords: getScoutingShadowSlotRecords,
    getStoredPlayerRecord: getScoutingStoredPlayerRecord,
    myTeamInspectedRole: scoutingMyTeamInspectedRole,
    squadBoardView: scoutingSquadBoardViews.get(state.activeTab) || "pitch",
    ensureState: ensureScoutingState,
    escapeHtml,
    isAdvancedDatabaseMode: isScoutingDatabaseAdvancedMode,
    isDatabaseLoading: isScoutingDatabaseLoading(),
    normalizeDatabaseFilters: normalizeScoutingDatabaseFilters,
    normalizeMyTeamSlotPlayerIds: normalizeScoutingMyTeamSlotPlayerIds,
    normalizeRecordIds: normalizeScoutingRecordIds,
    normalizeShadowBoardVisibility: normalizeScoutingShadowBoardVisibility,
    normalizeText: normalizeScoutingText,
    queueFootballScienceDbQualityLoad,
    renderAdvancedFiltersButton: renderScoutingAdvancedFiltersButton,
    renderAdvancedDatabasePanelsMarkup: renderScoutingAdvancedDatabasePanelsMarkup,
    renderBudgetBoard: renderScoutingBudgetBoard,
    renderComparisonRadarOverlay: renderScoutingComparisonRadarOverlay,
    renderComparePick: renderScoutingComparePick,
    renderDatabaseControls: renderScoutingDatabaseControls,
    renderDatabaseFilterBar: renderScoutingDatabaseFilterBarMarkup,
    renderDatabasePagingControls: renderScoutingDatabasePagingControls,
    renderFuturePanel: renderScoutingFuturePanel,
    renderFootballScienceDbQualityPanel,
    renderMyTeamPlayerCard: renderScoutingMyTeamPlayerCard,
    renderNextActionCenter: renderScoutingNextActionCenter,
    renderPitchFormationToolbar: renderScoutingPitchFormationToolbar,
    renderPitchRecordCard: renderScoutingPitchRecordCard,
    renderRecordAvatar: renderScoutingRecordAvatar,
    renderReportsPanel: renderScoutingReportsPanel,
    renderRoleModelsPanel: renderScoutingRoleModelsPanel,
    renderSavedViewsButton: renderScoutingSavedViewsButton,
    renderStoredPlayerButton: renderScoutingStoredPlayerButton,
    renderTargetsPanel: renderScoutingTargetsPanel,
    selectedMyTeamPlayerId: scoutingMyTeamSelectedPlayerId,
    shadowFavoriteSearchQuery: scoutingShadowFavoriteSearchQuery,
    shadowSlots: scoutingShadowSlots,
  });
}
function renderScoutingWorkspace(options = {}) {
  if (!ui.scoutingWorkspace) {
    return;
  }
  const preserveOverlayState = options.preserveFocus || hasOpenScoutingOverlay();
  const focusSnapshot = preserveOverlayState ? getScoutingFocusSnapshot() : null;
  const scrollSnapshot = preserveOverlayState ? getScoutingScrollSnapshot() : null;
  const disclosureSnapshot = getScoutingDisclosureSnapshot();
  const state = ensureScoutingState();
  if (!scoutingTabs.some((tab) => tab.id === state.activeTab)) {
    state.activeTab = "shadow-xi";
    writeScoutingState({ syncCentral: false });
  }
  const perf = startScoutingPerformance("render.workspace", { tab: state.activeTab });
  ui.scoutingWorkspace.innerHTML = `
    <section class="scouting-shell scouting-workbench">
      <header class="scouting-hero workspace-top-card">
        ${renderWorkspaceTopCardIdentity({ title: "Scouting" })}
        <div class="scouting-workbench-search-home">${renderScoutingUniversalSearch()}</div>
        ${renderScoutingSettingsMenu()}
      </header>
      <span class="scouting-sr-only" role="status" data-scouting-compare-status></span>
      <div class="scouting-compare-limit" data-scouting-compare-limit hidden>
        <span>Compare is full. Remove a player to add another.</span>
        <button type="button" data-open-scouting-comparison>Open Compare</button>
      </div>
      <section class="scouting-board">
        <div class="scouting-command-bar">
          <div class="scouting-tabs" role="tablist" aria-label="Scouting views">
            ${scoutingTabs.map(renderScoutingTabButton).join("")}
          </div>
        </div>
          <div
            id="scouting-active-panel"
            class="scouting-content"
            role="tabpanel"
            aria-labelledby="scouting-tab-${escapeHtml(state.activeTab)}"
            data-scouting-active-content
          >
            ${renderScoutingActiveContent()}
          </div>
      </section>
    </section>
    ${renderScoutingProfileModal()}
    ${renderScoutingRoleModelsOverlay()}
    ${renderScoutingSavedViewsOverlay()}
    ${renderScoutingSettingsOverlay()}
  `;
  positionScoutingWorkspaceSearch();
  restoreScoutingDisclosureSnapshot(disclosureSnapshot);
  restoreScoutingFocus(focusSnapshot);
  runScoutingPostRenderHooks(state);
  restoreScoutingScrollSnapshot(scrollSnapshot);
  perf.end({ tab: state.activeTab });
}
function runScoutingPostRenderHooks(state = ensureScoutingState()) {
  scoutingPostRenderController.run(state);
  if (state.activeTab === "comparison") void hydrateScoutingComparisonPlayers(getScoutingComparisonLab(state).playerIds.filter(Boolean));
  if (state.selectedRecordId) queueScoutingVersionedProfile(state.selectedRecordId);
}
function positionScoutingWorkspaceSearch() {
  const root = ui.scoutingWorkspace;
  const home = root?.querySelector(".scouting-workbench-search-home");
  const dock = root?.querySelector("[data-scouting-database-search-dock]");
  const form = root?.querySelector("[data-scouting-database-search-form]");
  if (!home || !form) return;
  const target = dock || home;
  if (form.parentElement !== target) target.append(form);
  home.hidden = Boolean(dock || root.querySelector("[data-scouting-comparison-player-search]:not(:disabled)"));
  home.closest(".scouting-workbench")?.classList.toggle("has-database-search", home.hidden);
}
function syncScoutingTabButtonsDom(state = ensureScoutingState()) {
  const compareLimit = ui.scoutingWorkspace?.querySelector("[data-scouting-compare-limit]");
  if (compareLimit) compareLimit.hidden = true;
  ui.scoutingWorkspace?.querySelectorAll("[data-scouting-tab]").forEach((button) => {
    const active = normalizeScoutingText(button.dataset.scoutingTab, 80) === state.activeTab;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
    button.setAttribute("tabindex", active ? "0" : "-1");
  });
  const activePanel = ui.scoutingWorkspace?.querySelector("[data-scouting-active-content]");
  activePanel?.setAttribute("aria-labelledby", `scouting-tab-${state.activeTab}`);
}
function handleScoutingTabKeydown(event) {
  const currentWorkspaceTab = event?.target?.closest?.('.scouting-tabs [role="tab"][data-scouting-tab]');
  const currentProfileTab = event?.target?.closest?.('.scouting-profile-tabs [role="tab"][data-scouting-profile-tab]');
  const currentTab = currentWorkspaceTab || currentProfileTab;
  if (!currentTab) {
    return false;
  }
  const keys = new Set(["ArrowLeft", "ArrowRight", "Home", "End"]);
  if (!keys.has(event.key)) {
    return false;
  }
  const tabSelector = currentProfileTab
    ? '[role="tab"][data-scouting-profile-tab]'
    : '[role="tab"][data-scouting-tab]';
  const tabs = Array.from(currentTab.closest('[role="tablist"]')?.querySelectorAll(tabSelector) || [])
    .filter((tab) => !tab.disabled && tab.getAttribute("aria-disabled") !== "true");
  const currentIndex = tabs.indexOf(currentTab);
  if (currentIndex < 0 || !tabs.length) {
    return false;
  }
  const nextIndex = event.key === "Home"
    ? 0
    : event.key === "End"
      ? tabs.length - 1
      : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  const nextTab = tabs[nextIndex];
  event.preventDefault();
  event.stopPropagation();
  nextTab.focus({ preventScroll: true });
  if (currentProfileTab) {
    setScoutingProfileTab(nextTab.dataset.scoutingProfileTab);
  } else {
    setScoutingActiveTab(nextTab.dataset.scoutingTab);
  }
  return true;
}
function handleScoutingSearchShortcut(event, root = ui.scoutingWorkspace) {
  if (event?.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) {
    return false;
  }
  const target = event.target;
  if (target?.closest?.("input, textarea, select, [contenteditable='true']")) {
    return false;
  }
  const input = root?.querySelector("[data-scouting-comparison-player-search]:not(:disabled)") ||
    root?.querySelector("[data-scouting-database-search-input]");
  if (!input) {
    return false;
  }
  event.preventDefault();
  input.focus({ preventScroll: true });
  input.select?.();
  return true;
}
function bindScoutingSearchShortcut(root) {
  if (!root?.ownerDocument || scoutingSearchShortcutBoundRoots.has(root)) {
    return;
  }
  scoutingSearchShortcutBoundRoots.add(root);
  root.ownerDocument.addEventListener("keydown", (event) => {
    const workspace = root.closest("[data-workspace-view]");
    if (!workspace?.classList.contains("is-active") || root.contains(event.target)) {
      return;
    }
    handleScoutingSearchShortcut(event, root);
  });
}
function resetScoutingTabScrollPosition() {
  const scrollHost = ui.scoutingWorkspace?.closest(".platform-content");
  if (scrollHost) {
    scrollHost.scrollTop = 0;
  }
  const activeContent = ui.scoutingWorkspace?.querySelector("[data-scouting-active-content]");
  if (activeContent) {
    activeContent.scrollTop = 0;
  }
}
function refreshScoutingActiveTabSurface(options = {}) {
  if (!ui.scoutingWorkspace) {
    return false;
  }
  const state = ensureScoutingState();
  syncScoutingTabButtonsDom(state);
  const updated = rerenderScoutingActiveContent({ preserveFocus: options.preserveFocus !== false });
  if (!updated) {
    return false;
  }
  refreshScoutingWorkspaceSummaryMetrics();
  return true;
}
function renderScoutingActiveTabSurfaceOrWorkspace(options = {}) {
  scoutingDeferredTabSurfaceRenderId += 1;
  if (!refreshScoutingActiveTabSurface(options)) {
    renderScoutingWorkspace(options);
  }
}
function renderScoutingLoadedDatabaseSurface(options = {}) {
  renderScoutingActiveTabSurfaceOrWorkspace(options);
  const state = ensureScoutingState();
  if (state.selectedRecordId && ui.scoutingWorkspace?.querySelector("[data-scouting-profile-modal]")) {
    renderScoutingProfileModalIntoDom(state.selectedRecordId);
  }
}
function scheduleScoutingTabSurfaceRender(callback) {
  if (typeof callback !== "function") {
    return false;
  }
  const win = typeof window !== "undefined" ? window : null;
  const renderId = scoutingDeferredTabSurfaceRenderId + 1;
  scoutingDeferredTabSurfaceRenderId = renderId;
  const run = () => {
    if (renderId !== scoutingDeferredTabSurfaceRenderId) {
      return;
    }
    callback();
  };
  if (!win || typeof win.requestAnimationFrame !== "function") {
    setTimeout(run, 0);
    return true;
  }
  win.requestAnimationFrame(() => {
    win.requestAnimationFrame(() => {
      win.requestAnimationFrame(() => {
        win.setTimeout(run, scoutingDeferredTabSurfaceDelayMs);
      });
    });
  });
  return true;
}
function refreshScoutingWorkspaceSummaryMetrics() {
  if (!ui.scoutingWorkspace) {
    return;
  }
  const state = ensureScoutingState();
  const summary = ui.scoutingWorkspace.querySelector("[data-scouting-summary-metrics]") || ui.scoutingWorkspace.querySelector(".scouting-metrics");
  if (!summary) {
    return;
  }
  const database = getScoutingDatabase();
  const shadowCounts = getScoutingShadowSlotCounts(state);
  const hasLoadedDatabase = isScoutingDatabaseLoaded();
  const summaryNodes = {
    players: summary.querySelector("[data-scouting-summary-players]"),
    sheets: summary.querySelector("[data-scouting-summary-sheets]"),
    favorites: summary.querySelector("[data-scouting-summary-favorites]"),
    shadowTargets: summary.querySelector("[data-scouting-summary-shadow-targets]"),
  };
  if (summaryNodes.players) {
    const count = getScoutingDatabaseTotalCount(database);
    summaryNodes.players.textContent = hasLoadedDatabase && count ? count.toLocaleString("en-US") : "...";
  }
  if (summaryNodes.sheets) {
    const count = database?.sheets?.length || 0;
    summaryNodes.sheets.textContent = hasLoadedDatabase && count ? count.toLocaleString("en-US") : "...";
  }
  if (summaryNodes.favorites) {
    summaryNodes.favorites.textContent = String(state.favoriteRecordIds.length);
  }
  if (summaryNodes.shadowTargets) {
    summaryNodes.shadowTargets.textContent = String(shadowCounts.playerCount);
  }
}
function refreshScoutingProfileShadowSummary(recordId) {
  const normalizedRecordId = normalizeScoutingText(recordId, 160);
  if (!normalizedRecordId) {
    return;
  }
  const modal = ui.scoutingWorkspace?.querySelector("[data-scouting-profile-modal]");
  if (!modal) {
    return;
  }
  const state = ensureScoutingState();
  const shadowRoles = scoutingShadowSlots.filter((slot) => getScoutingShadowSlotRecordIds(slot.id, state).includes(normalizedRecordId));
  const roleStack = modal.querySelector("[data-scouting-profile-role-stack]");
  const roleStackLabel = modal.querySelector("[data-scouting-profile-role-stack-label]");
  if (roleStack) {
    roleStack.textContent = String(shadowRoles.length);
  }
  if (roleStackLabel) {
    roleStackLabel.textContent = shadowRoles.length ? shadowRoles.map((slot) => slot.label).join(", ") : "Not in Shadow XI";
  }
}
function refreshScoutingWorkspaceAfterShadowMutation(options = {}, recordId = "") {
  const state = ensureScoutingState();
  const preserveFocus = options.preserveFocus !== false;
  const hasProfileModal = Boolean(ui.scoutingWorkspace?.querySelector("[data-scouting-profile-modal]"));
  if (hasProfileModal && recordId) {
    refreshScoutingProfileShadowSummary(recordId);
  }
  if (!ui.scoutingWorkspace) {
    return;
  }
  refreshScoutingWorkspaceSummaryMetrics();
  if (hasProfileModal) {
    return;
  }
  if (["database", "lists", "comparison", "shadow-xi", "opposition", "reports"].includes(state.activeTab)) {
    const updated = rerenderScoutingActiveContent({ preserveFocus });
    if (updated) {
      return;
    }
  }
  renderScoutingWorkspace({ preserveFocus });
}
function rerenderScoutingActiveContent(options = {}) {
  if (!ui.scoutingWorkspace) {
    return false;
  }
  const content = ui.scoutingWorkspace.querySelector("[data-scouting-active-content]");
  if (!content) {
    return false;
  }
  const state = ensureScoutingState();
  const perf = startScoutingPerformance("render.active-content", { tab: state.activeTab });
  const preserveOverlayState = options.preserveFocus || hasOpenScoutingOverlay();
  const focusSnapshot = preserveOverlayState ? getScoutingFocusSnapshot() : null;
  const scrollSnapshot = preserveOverlayState ? getScoutingScrollSnapshot() : null;
  const search = content.querySelector("[data-scouting-database-search-form]");
  if (search) ui.scoutingWorkspace.querySelector(".scouting-workbench-search-home")?.append(search);
  content.innerHTML = renderScoutingActiveContent();
  positionScoutingWorkspaceSearch();
  if (preserveOverlayState) {
    restoreScoutingFocus(focusSnapshot);
  }
  runScoutingPostRenderHooks(state);
  restoreScoutingScrollSnapshot(scrollSnapshot);
  perf.end({ tab: state.activeTab });
  return true;
}
function refreshScoutingWorkspaceAfterLocalMutation(options = {}) {
  const state = ensureScoutingState();
  const preserveFocus = options.preserveFocus !== false;
  const activeProfileModal = Boolean(ui.scoutingWorkspace?.querySelector("[data-scouting-profile-modal]"));
  if (["database", "lists", "my-team", "shadow-xi", "comparison", "opposition", "reports"].includes(state.activeTab) && !activeProfileModal) {
    const updated = rerenderScoutingActiveContent({ preserveFocus });
    if (updated) {
      refreshScoutingWorkspaceSummaryMetrics();
      return;
    }
  }
  renderScoutingWorkspace({ preserveFocus });
  refreshScoutingWorkspaceSummaryMetrics();
}
function renderScoutingAnalysisRoomWorkspace(options = {}) {
  if (!ui.scoutingWorkspace) {
    return;
  }
  const preserveOverlayState = options.preserveFocus || hasOpenScoutingOverlay();
  const focusSnapshot = preserveOverlayState ? getScoutingFocusSnapshot() : null;
  const scrollSnapshot = preserveOverlayState ? getScoutingScrollSnapshot() : null;
  ui.scoutingWorkspace.innerHTML = `
    <section class="scouting-shell">
      <header class="scouting-hero">
        <div>
          <p class="placeholder-tag">Analysis Room</p>
          <h1>Own team performance</h1>
        </div>
      </header>
      <section class="scouting-board">
        <div class="scouting-content">
          <section class="analysis-room-placeholder" aria-label="Analysis Room placeholder">
            <div class="analysis-room-placeholder-copy">
              <p class="placeholder-tag">Own team review</p>
              <h2>Skunks Work building this</h2>
              <p>Analysis Room will focus on our own team performances, match reviews and the feedback loop back into training.</p>
            </div>
            <div class="analysis-room-skunk-card" aria-hidden="true">
              <div class="analysis-room-skunk">
                <span class="analysis-room-skunk-tail"></span>
                <span class="analysis-room-skunk-body"></span>
                <span class="analysis-room-skunk-stripe"></span>
                <span class="analysis-room-skunk-head"></span>
                <span class="analysis-room-skunk-ear is-left"></span>
                <span class="analysis-room-skunk-ear is-right"></span>
                <span class="analysis-room-skunk-eye"></span>
                <span class="analysis-room-skunk-nose"></span>
              </div>
            </div>
          </section>
        </div>
      </section>
    </section>
  `;
  restoreScoutingFocus(focusSnapshot);
  restoreScoutingScrollSnapshot(scrollSnapshot);
}
function setScoutingActiveTab(tabId) {
  scoutingTabController.setActiveTab(tabId);
}
function setScoutingDatabaseFilter(field, value, options) {
  return getScoutingDatabaseActions().setFilter(field, value, options);
}
function syncScoutingUniversalSearchDom(value = getScoutingDatabaseLiveSearchQuery()) {
  const input = ui.scoutingWorkspace?.querySelector("[data-scouting-database-search-input]");
  const clearButton = ui.scoutingWorkspace?.querySelector("[data-scouting-clear-search]");
  const normalizedValue = normalizeScoutingText(value, 120);
  if (input && document.activeElement !== input && input.value !== normalizedValue) {
    input.value = normalizedValue;
  }
  if (clearButton) {
    clearButton.hidden = !normalizedValue;
  }
}
function refreshScoutingDatabaseFilterBar() {
  const current = ui.scoutingWorkspace?.querySelector("[data-scouting-active-filter-bar]");
  if (!current) {
    return false;
  }
  current.outerHTML = renderScoutingDatabaseFilterBarMarkup();
  return true;
}
function applyScoutingDatabaseFilterReset(nextFilters = {}) {
  const state = ensureScoutingState();
  state.databaseFilters = normalizeScoutingDatabaseFilters(nextFilters);
  scoutingFilteredDatabaseCache.key = "";
  deferScoutingStateWrite({ syncCentral: false });
  syncScoutingUniversalSearchDom(state.databaseFilters.query || "");
  if (state.activeTab !== "database") {
    return { changed: true, status: "updated" };
  }
  refreshScoutingDatabaseSurface({ controls: true });
  if (isScoutingDatabaseLoaded()) {
    scheduleScoutingDatabaseFilterRefresh({ immediate: true });
  }
  return { changed: true, status: "updated" };
}
function clearScoutingDatabaseFilterFields(fields = []) {
  cancelScoutingDatabaseLiveSearch();
  if (fields.includes("query")) {
    setScoutingDatabaseSearchDraft(null);
  }
  const filters = normalizeScoutingDatabaseFilters(ensureScoutingState().databaseFilters);
  return applyScoutingDatabaseFilterReset(resetScoutingDatabaseFilterFields(filters, fields));
}
function clearAllScoutingDatabaseFilters() {
  cancelScoutingDatabaseLiveSearch();
  setScoutingDatabaseSearchDraft(null);
  const filters = normalizeScoutingDatabaseFilters(ensureScoutingState().databaseFilters);
  return applyScoutingDatabaseFilterReset(resetAllScoutingDatabaseFilters(filters));
}
function cancelScoutingDatabaseLiveSearch() {
  if (scoutingDatabaseLiveSearchTimer) {
    window.clearTimeout(scoutingDatabaseLiveSearchTimer);
    scoutingDatabaseLiveSearchTimer = 0;
  }
}
function queueScoutingDatabaseLiveSearch(value = "") {
  const query = normalizeScoutingText(value, 120);
  syncScoutingUniversalSearchDom(query);
  cancelScoutingDatabaseLiveSearch();
  const state = ensureScoutingState();
  if (state.activeTab !== "database" || !isScoutingDatabaseLoaded()) {
    return false;
  }
  scoutingDatabaseLiveSearchTimer = window.setTimeout(() => {
    scoutingDatabaseLiveSearchTimer = 0;
    if (ensureScoutingState().activeTab !== "database") {
      return;
    }
    setScoutingDatabaseFilter("query", query);
    refreshScoutingDatabaseFilterBar();
    scheduleScoutingDatabaseFilterRefresh({ immediate: true });
  }, 220);
  return true;
}
function setScoutingDatabasePageOffset(offset) {
  return getScoutingDatabaseActions().setPageOffset(offset);
}
function setScoutingDatabasePageCursor(direction = "", cursor = "") {
  return getScoutingDatabaseActions().setPageCursor(direction, cursor);
}
function setScoutingDatabasePageNumber(pageNumber) {
  return getScoutingDatabaseActions().setPageNumber(pageNumber);
}

function scheduleScoutingDatabaseFilterRefresh(options = {}) {
  return getScoutingDatabaseActions().scheduleFilterRefresh(options);
}
async function rollbackScoutingImport(importBatchId) {
  if (!canAdministerScoutingData()) {
    return;
  }
  const batchId = normalizeScoutingText(importBatchId, 80);
  if (!batchId) {
    return;
  }
  const version = scoutingImportHistoryCache.imports?.find((item) => item.id === batchId);
  const label = normalizeScoutingText(version?.versionLabel || version?.sourceFileName, 160) || "this database version";
  const scope = getScoutingConfirmationScope();
  const confirmed = await confirmPlatformAction({
    eyebrow: "Scouting",
    title: `Restore ${label}?`,
    message: "The current scouting database will remain available in version history.",
    confirmLabel: "Restore version",
    tone: "warning",
  });
  if (!confirmed || scope !== getScoutingConfirmationScope() || !canAdministerScoutingData()) {
    return;
  }
  scoutingImportHistoryCache = { ...scoutingImportHistoryCache, status: "loading", error: "" };
  renderScoutingImportHistoryPanelIntoDom();
  scoutingDatasetImportClient.rollback({ importBatchId: batchId })
    .then((result) => {
      if (!result?.ok) {
        throw new Error(result?.reason || "Could not rollback import.");
      }
      scoutingDatabaseOptionCache = null;
      scoutingDatabaseCapabilityService.invalidate();
      scoutingDatabaseCapabilitySnapshot = null;
      delete window.__footballScienceScoutingDatabase;
      clearScoutingDatabaseLoadState();
      resetScoutingComputedCaches();
      scoutingImportHistoryCache = { status: "idle", imports: [], error: "", promise: null };
      return loadScoutingPreferredDatabase();
    })
    .then(() => {
      renderScoutingDatabaseResults();
      loadScoutingImportHistory({ force: true });
    })
    .catch((error) => {
      scoutingImportHistoryCache = {
        status: "error",
        imports: [],
        error: error?.message || "Could not rollback import.",
        promise: null,
      };
      renderScoutingImportHistoryPanelIntoDom();
    });
}
function createScoutingSavedView(name) {
  return getScoutingDatabaseActions().createSavedView(name);
}
function applyScoutingPresetView(presetId) {
  return getScoutingDatabaseActions().applyPresetView(presetId);
}
function applyScoutingSavedView(viewId) {
  return getScoutingDatabaseActions().applySavedView(viewId);
}
function deleteScoutingSavedView(viewId) {
  return getScoutingDatabaseActions().deleteSavedView(viewId);
}
function renderScoutingDatabaseResults({ lightweightPanels = false } = {}) {
  if (ensureScoutingState().activeTab !== "database") {
    recordScoutingPerformance("database.results-render", {
      durationMs: 0,
      detail: { status: "skipped-inactive-tab" },
    });
    return;
  }
  const results = getScoutingDatabaseResultsMarkup();
  const isAdvancedMode = isScoutingDatabaseAdvancedMode();
  const market = isAdvancedMode ? ui.scoutingWorkspace?.querySelector("[data-scouting-market-radar]") : null;
  const brief = isAdvancedMode ? ui.scoutingWorkspace?.querySelector("[data-scouting-intelligence-brief]") : null;
  const queue = isAdvancedMode ? ui.scoutingWorkspace?.querySelector("[data-scouting-action-queue]") : null;
  const compare = isAdvancedMode ? ui.scoutingWorkspace?.querySelector("[data-scouting-compare-set]") : null;
  const summary = ui.scoutingWorkspace?.querySelector("[data-scouting-result-summary]");
  const resultsActions = ui.scoutingWorkspace?.querySelector("[data-scouting-paging-slot]");
  const grid = ui.scoutingWorkspace?.querySelector("[data-scouting-record-grid]");
  if (grid?.parentElement) grid.parentElement.classList.toggle("is-discovery-table", !isAdvancedMode);
  const pagingHtml = renderScoutingDatabasePagingControls(results.paging);
  if (brief && !lightweightPanels) {
    brief.outerHTML = renderScoutingDatabaseIntelligenceBrief(results.visibleRecords, ensureScoutingState(), { totalCount: results.records.length });
  }
  if (queue && !lightweightPanels) {
    queue.outerHTML = renderScoutingDatabaseActionQueue(results.visibleRecords, ensureScoutingState());
  }
  if (compare && !lightweightPanels) {
    compare.outerHTML = renderScoutingCompareSetPanel(ensureScoutingState());
  }
  if (market && !lightweightPanels) {
    market.outerHTML = renderScoutingMarketRadar(results.visibleRecords);
  }
  if (summary) {
    summary.textContent = results.summary;
  }
  const searchForm = ui.scoutingWorkspace?.querySelector("[data-scouting-database-search-form]");
  searchForm?.classList.remove("is-searching");
  const searchStatus = searchForm?.querySelector("[data-scouting-search-status]");
  if (searchStatus) {
    searchStatus.textContent = results.summary;
  }
  refreshScoutingDatabaseFilterBar();
  if (resultsActions) {
    resultsActions.innerHTML = pagingHtml;
  }
  if (grid) {
    grid.innerHTML = results.html;
    if (!resultsActions) {
      ui.scoutingWorkspace?.querySelector("[data-scouting-database-paging]")?.remove();
      grid.insertAdjacentHTML("afterend", pagingHtml);
    }
  }
  if (isAdvancedMode && !lightweightPanels) {
    bindScoutingRecordMiniRadarShells();
    loadScoutingImportHistory();
  }
}
function getScoutingDatabaseVisibleRecordsForPanels() {
  return scoutingDatabaseResultsService.getVisibleRecordsForPanels();
}
function updateScoutingDatabaseModeButtonsDom() {
  const advancedMode = isScoutingDatabaseAdvancedMode();
  ui.scoutingWorkspace?.querySelectorAll("[data-toggle-scouting-database-mode]")?.forEach((button) => {
    button.classList.toggle("is-open", advancedMode);
    button.setAttribute("aria-pressed", advancedMode ? "true" : "false");
    button.textContent = advancedMode ? "Advanced mode on" : "Advanced mode";
  });
}
function removeScoutingAdvancedDatabasePanels() {
  ui.scoutingWorkspace
    ?.querySelectorAll("[data-scouting-compare-set], [data-scouting-intelligence-brief], [data-scouting-action-queue], [data-scouting-market-radar]")
    ?.forEach((panel) => panel.remove());
}
function renderScoutingDatabaseIntelligenceBriefLite(records = [], state = ensureScoutingState(), totalCount = records.length) {
  const visibleRecords = records.slice(0, SCOUTING_ADVANCED_PANEL_RECORD_LIMIT);
  const minutesLeader = [...visibleRecords].sort((a, b) => getScoutingRecordMinutes(b) - getScoutingRecordMinutes(a))[0] || null;
  const youngest = [...visibleRecords]
    .filter((record) => Number.isFinite(getScoutingRecordAge(record)))
    .sort((a, b) => getScoutingRecordAge(a) - getScoutingRecordAge(b))[0] || null;
  const compareRecord = getScoutingCompareRecordIds(state).map((recordId) => getScoutingStoredPlayerRecord(recordId, state)).filter(Boolean)[0] || null;
  const cards = [
    {
      tone: "opportunity",
      label: "Current view",
      title: `${Math.max(totalCount, records.length).toLocaleString("en-US")} players ready`,
      detail: `${visibleRecords.length.toLocaleString("en-US")} visible profiles in this database slice.`,
      record: visibleRecords[0] || null,
      action: visibleRecords[0] ? "Open" : "No action",
    },
    {
      tone: "opportunity",
      label: "Compare set",
      title: `${getScoutingCompareRecordIds(state).length}/5 selected`,
      detail: compareRecord ? `${getScoutingRecordName(compareRecord)} is available for comparison.` : "Add players from the list to start a compare read.",
      record: compareRecord,
      action: compareRecord ? "Open" : "No action",
    },
    {
      tone: "warning",
      label: "Minutes leader",
      title: minutesLeader ? getScoutingRecordName(minutesLeader) : "No minutes leader",
      detail: minutesLeader ? `${formatScoutingNumber(getScoutingRecordMinutes(minutesLeader))} minutes / ${getScoutingRecordTeam(minutesLeader) || "club n/a"}` : "No current page player data yet.",
      record: minutesLeader,
      action: minutesLeader ? "Open" : "No action",
    },
    {
      tone: "risk",
      label: "Young profile",
      title: youngest ? getScoutingRecordName(youngest) : "No age data",
      detail: youngest ? `${formatScoutingNumber(getScoutingRecordAge(youngest))} yrs / ${getScoutingRecordPosition(youngest) || "position n/a"}` : "Age metadata is missing in this slice.",
      record: youngest,
      action: youngest ? "Open" : "No action",
    },
  ];
  return `
    <section class="scouting-intelligence-brief" data-scouting-intelligence-brief>
      <div class="scouting-intelligence-brief-head">
        <span>Database intelligence brief</span>
        <strong>${escapeHtml(`${Math.max(totalCount, records.length).toLocaleString("en-US")} players in current view`)}</strong>
      </div>
      <div class="scouting-intelligence-brief-grid">
        ${cards
          .map((card) => {
            const recordId = card.record ? getScoutingRecordId(card.record) : "";
            return `
              <button type="button" class="is-${escapeHtml(card.tone)}" ${recordId ? `data-open-scouting-record="${escapeHtml(recordId)}"` : "disabled"}>
                <span>${escapeHtml(card.label)}</span>
                <strong>${escapeHtml(card.title)}</strong>
                <em>${escapeHtml(card.detail)}</em>
                <small>${escapeHtml(recordId ? card.action : "No action")}</small>
              </button>
            `;
          })
          .join("")}
      </div>
    </section>
  `;
}
function renderScoutingDatabaseActionQueueLite(records = []) {
  const queue = records.slice(0, SCOUTING_ADVANCED_PANEL_RECORD_LIMIT).map((record) => ({
    record,
    recordId: getScoutingRecordId(record),
    minutes: getScoutingRecordMinutes(record),
    age: getScoutingRecordAge(record),
  })).filter((item) => item.recordId);
  return `
    <section class="scouting-action-queue" data-scouting-action-queue>
      <div class="scouting-action-queue-head">
        <div>
          <span>Scout action queue</span>
          <strong>${escapeHtml(queue.length ? `${queue.length} quick review${queue.length === 1 ? "" : "s"}` : "No quick reviews")}</strong>
        </div>
        <p>${escapeHtml(queue.length ? "Visible profiles are ready for scouting triage." : "Current view has no visible players yet.")}</p>
      </div>
      <div class="scouting-action-queue-list">
        ${
          queue.length
            ? queue
                .map(
                  (item) => `
                    <button type="button" class="is-watch" data-open-scouting-record="${escapeHtml(item.recordId)}">
                      <span>Open player review</span>
                      <strong>${escapeHtml(getScoutingRecordName(item.record))}</strong>
                      <em>${escapeHtml(`${getScoutingRecordPosition(item.record) || "Position n/a"} / ${getScoutingRecordTeam(item.record) || "club n/a"}`)}</em>
                      <small>${escapeHtml(`${formatScoutingNumber(item.minutes)} min${Number.isFinite(item.age) ? ` / ${formatScoutingNumber(item.age)} yrs` : ""}`)}</small>
                    </button>
                  `
                )
                .join("")
            : `<p class="scouting-muted">No visible players to review yet.</p>`
        }
      </div>
    </section>
  `;
}
function renderScoutingMarketRadarLite(records = [], state = ensureScoutingState()) {
  const visibleRecords = records.slice(0, SCOUTING_ADVANCED_PANEL_RECORD_LIMIT);
  const favorites = new Set(normalizeScoutingRecordIds(state.favoriteRecordIds));
  const watched = visibleRecords.find((record) => favorites.has(getScoutingRecordId(record))) || visibleRecords[0] || null;
  const cards = [
    { label: "Shortlist look", record: visibleRecords[0] || null, detail: (record) => getScoutingRecordPosition(record) || "Open profile" },
    { label: "Most minutes", record: [...visibleRecords].sort((a, b) => getScoutingRecordMinutes(b) - getScoutingRecordMinutes(a))[0] || null, detail: (record) => `${formatScoutingNumber(getScoutingRecordMinutes(record))} min` },
    { label: "Youngest", record: [...visibleRecords].filter((record) => Number.isFinite(getScoutingRecordAge(record))).sort((a, b) => getScoutingRecordAge(a) - getScoutingRecordAge(b))[0] || null, detail: (record) => `${formatScoutingNumber(getScoutingRecordAge(record))} yrs` },
    { label: "Already on radar", record: watched, detail: (record) => (favorites.has(getScoutingRecordId(record)) ? "Favorite" : getScoutingRecordTeam(record) || "Review") },
  ].filter((card) => card.record);
  return `
    <section class="scouting-market-radar" data-scouting-market-radar>
      ${
        cards.length
          ? cards
              .map(
                (card) => `
                  <button type="button" data-open-scouting-record="${escapeHtml(getScoutingRecordId(card.record))}">
                    <span>${escapeHtml(card.label)}</span>
                    <strong>${escapeHtml(getScoutingRecordName(card.record))}</strong>
                    <em>${escapeHtml(card.detail(card.record))}</em>
                  </button>
                `
              )
              .join("")
          : `<p class="scouting-muted">No market radar cards for this filter set yet.</p>`
      }
    </section>
  `;
}
function renderScoutingAdvancedDatabasePanelsMarkup(records = [], state = ensureScoutingState(), totalCount = records.length, options = {}) {
  if (options.lightweight) {
    return [
      renderScoutingCompareSetPanel(state),
      renderScoutingDatabaseIntelligenceBriefLite(records, state, totalCount),
      renderScoutingDatabaseActionQueueLite(records),
      renderScoutingMarketRadarLite(records, state),
    ].join("");
  }
  return [
    renderScoutingCompareSetPanel(state),
    renderScoutingDatabaseIntelligenceBrief(records, state, { totalCount }),
    renderScoutingDatabaseActionQueue(records, state),
    renderScoutingMarketRadar(records),
  ].join("");
}
let scoutingAdvancedModeRenderRevision = 0;
function syncScoutingAdvancedDatabaseModeDom() {
  const root = ui.scoutingWorkspace;
  if (!root || ensureScoutingState().activeTab !== "database") {
    return false;
  }
  const recordTable = root.querySelector(".scouting-record-table");
  if (!recordTable) {
    return false;
  }
  updateScoutingDatabaseModeButtonsDom();
  const revision = ++scoutingAdvancedModeRenderRevision;
  const renderAdvancedView = () => {
    if (revision !== scoutingAdvancedModeRenderRevision || ensureScoutingState().activeTab !== "database" || !recordTable.isConnected) return;
    const advanced = isScoutingDatabaseAdvancedMode();
    removeScoutingAdvancedDatabasePanels();
    renderScoutingDatabaseResults({ lightweightPanels: true });
    if (!advanced) return;
    const { records, visibleRecords } = getScoutingDatabaseVisibleRecordsForPanels();
    recordTable.insertAdjacentHTML("beforebegin", renderScoutingAdvancedDatabasePanelsMarkup(
      visibleRecords, ensureScoutingState(), records.length, { lightweight: true }
    ));
    bindScoutingRecordMiniRadarShells();
    if (isScoutingApiDatabaseActive()) scheduleScoutingDatabaseRefresh({ immediate: true });
  };
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(renderAdvancedView, { timeout: 350 });
  } else {
    requestAnimationFrame(() => window.setTimeout(renderAdvancedView, 0));
  }
  return true;
}
function refreshScoutingDatabaseSurface(options = {}) {
  const state = ensureScoutingState();
  if (state.activeTab !== "database" || options.controls) {
    const updated = rerenderScoutingActiveContent({ preserveFocus: true });
    if (!updated) {
      renderScoutingWorkspace({ preserveFocus: true });
    }
    return;
  }
  renderScoutingDatabaseResults();
  refreshScoutingWorkspaceSummaryMetrics();
}
function syncScoutingAdvancedDatabaseFiltersDom() {
  const root = ui.scoutingWorkspace;
  const trigger = root?.querySelector("[data-toggle-scouting-advanced-filters]");
  const panel = root?.querySelector(".scouting-database-advanced-filters");
  const quickFilters = root?.querySelector(".scouting-database-quick-filters");
  if (!trigger || !panel) {
    return false;
  }
  const isOpen = getScoutingAdvancedDatabaseFiltersOpen();
  trigger.classList.toggle("is-open", isOpen);
  trigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
  quickFilters?.classList.toggle("is-open", isOpen);
  panel.classList.toggle("is-open", isOpen);
  panel.hidden = !isOpen;
  return true;
}
function setScoutingAdvancedDatabaseFiltersOpen(open) {
  const result = getScoutingDatabaseActions().setAdvancedFiltersOpen(open);
  if (result.changed && !open && isScoutingWorkerDatabaseActive() && !scoutingDatabaseWorkerFullReady) {
    scheduleFullScoutingDatabaseWorkerPreload(scoutingDatabaseWorkerFullIdleDelayMs);
  }
  return result;
}
function scheduleScoutingDatabaseRefresh(options = {}) {
  return scoutingDatabaseRefreshController.scheduleRefresh(options);
}
function scheduleScoutingDatabaseResultsRender() {
  scoutingDatabaseRefreshController.scheduleResultsRender();
}
function focusScoutingProfileModal() {
  scoutingProfileModalController.focusModal();
}
function shouldFocusScoutingProfileModal(recordId) {
  return scoutingProfileModalController.shouldFocus(recordId);
}
function ensureScoutingProfileFocusObserver() {
  return;
}
function queueScoutingProfileModalFocus(recordId) {
  scoutingProfileModalController.queueFocus(recordId);
}
function openScoutingRecordProfile(recordId) {
  scoutingProfileModalController.openRecord(recordId);
}
function getScoutingDatabaseReturnRow(recordId) {
  const selector = `[data-scouting-record-grid] [data-scouting-record-row="${escapeScoutingCssAttribute(recordId)}"]`;
  return ui.scoutingWorkspace?.querySelector(selector);
}
function captureScoutingDatabaseProfileReturn(recordId) {
  if (ensureScoutingState().activeTab !== "database") return null;
  const row = getScoutingDatabaseReturnRow(recordId);
  if (!row) return null;
  const scroller = window.footballScienceOverlayStability?.getBackgroundScroller() || document.scrollingElement;
  if (!scroller) return null;
  return { recordId, scroller, top: scroller.scrollTop, left: scroller.scrollLeft, rowTop: row.getBoundingClientRect().top };
}
function restoreScoutingDatabaseProfileReturn(position) {
  if (ensureScoutingState().activeTab !== "database" || hasOpenScoutingOverlay()) return;
  // Release the shared overlay scroll lock before anchoring the results row.
  window.footballScienceOverlayStability?.sync();
  const row = getScoutingDatabaseReturnRow(position.recordId);
  const { scroller } = position;
  if (scroller.isConnected) {
    const top = row ? scroller.scrollTop + row.getBoundingClientRect().top - position.rowTop : position.top;
    if (Math.abs(scroller.scrollTop - top) > 0.5 || scroller.scrollLeft !== position.left) {
      scroller.scrollTo({ top, left: position.left, behavior: "instant" });
    }
  }
  focusScoutingElementWithoutScroll(row?.querySelector(".scouting-record-name-button"));
}
function closeScoutingRecordProfile() {
  scoutingProfileModalController.closeRecord();
}
function getScoutingFavoritesActions() {
  if (scoutingFavoritesActions) {
    return scoutingFavoritesActions;
  }
  scoutingFavoritesActions = createScoutingFavoritesActions({
    canEdit: canEditScoutingWorkspace,
    ensureState: ensureScoutingState,
    getPerformanceNow: () => window.performance?.now?.() ?? Date.now(),
    getRecordById: getScoutingRecordById,
    hasProfileModal: () => Boolean(ui.scoutingWorkspace?.querySelector("[data-scouting-profile-modal]")),
    isPerfDebug: () => Boolean(window.__footballScienceScoutingPerfDebug),
    logDebugTimings: (timings) => {
      console.log("[scouting-favorite-performance]", JSON.stringify(timings));
    },
    normalizeText: normalizeScoutingText,
    refreshSummaryMetrics: refreshScoutingWorkspaceSummaryMetrics,
    refreshWorkspaceAfterLocalMutation: refreshScoutingWorkspaceAfterLocalMutation,
    rememberRecordSnapshot: rememberScoutingRecordSnapshot,
    startPerformance: startScoutingPerformance,
    updateFavoriteControls: updateScoutingFavoriteControls,
    writeState: writeScoutingState,
  });
  return scoutingFavoritesActions;
}
function toggleScoutingFavorite(recordId) {
  return getScoutingFavoritesActions().toggleFavorite(recordId);
}
function updateScoutingFavoriteControls(recordId, state = ensureScoutingState()) {
  const id = normalizeScoutingText(recordId, 160);
  const favorite = state.favoriteRecordIds.includes(id);
  Array.from(ui.scoutingWorkspace?.querySelectorAll("[data-toggle-scouting-favorite]") || [])
    .filter((button) => button.getAttribute("data-toggle-scouting-favorite") === id)
    .forEach((button) => {
      button.classList.toggle("is-active", favorite);
      button.setAttribute("aria-pressed", favorite ? "true" : "false");
      if (button.classList.contains("scouting-profile-favorite-star")) {
        button.innerHTML = `<span aria-hidden="true">★</span><span class="scouting-sr-only">${favorite ? "Favorited" : "Favorite"}</span>`;
      } else if (button.hasAttribute("data-scouting-favorite-menu-action")) {
        button.textContent = favorite ? "Remove favorite" : "Add to favorites";
      } else {
        const usesLabel = /favorite/i.test(button.textContent || "");
        button.textContent = usesLabel ? (favorite ? "Favorited" : "Favorite") : favorite ? "★" : "☆";
      }
      if (button.getAttribute("aria-label")) {
        button.setAttribute("aria-label", favorite ? "Remove favorite" : "Favorite player");
      }
    });
}
function getScoutingListsActions() {
  if (scoutingListsActions) {
    return scoutingListsActions;
  }
  scoutingListsActions = createScoutingListsActions({
    canEdit: canEditScoutingWorkspace,
    confirm: confirmPlatformAction,
    getConfirmationScope: getScoutingConfirmationScope,
    ensureState: ensureScoutingState,
    getRecordById: getScoutingRecordById,
    normalizeText: normalizeScoutingText,
    refreshWorkspaceAfterLocalMutation: refreshScoutingWorkspaceAfterLocalMutation,
    rememberRecordSnapshot: rememberScoutingRecordSnapshot,
    startPerformance: startScoutingPerformance,
    writeState: writeScoutingState,
  });
  return scoutingListsActions;
}
function getScoutingShadowXiActions() {
  if (scoutingShadowXiActions) {
    return scoutingShadowXiActions;
  }
  scoutingShadowXiActions = createScoutingShadowXiActions({
    canEdit: canEditScoutingWorkspace,
    ensureState: ensureScoutingState,
    getCurrentState: () => activeContext.ensureState(),
    getFirstShadowSlot: () => scoutingShadowSlots[0] || null,
    getPreferredSlotId: () => preferredScoutingShadowSlotId,
    getRecordAge: getScoutingRecordAge,
    getRecordById: getScoutingRecordById,
    getRecordLeague: getScoutingRecordLeague,
    getRecordName: getScoutingRecordName,
    getRecordPosition: (record) => normalizeScoutingText(record?.[scoutingRecordIndex.position], 120),
    getRecordSeason: getScoutingRecordSeason,
    getRecordTeam: getScoutingRecordTeam,
    getShadowMetaKey: getScoutingShadowMetaKey,
    getShadowRecordMeta: getScoutingShadowRecordMeta,
    getShadowSlot: getScoutingShadowSlot,
    getShadowSlotRecordIds: getScoutingShadowSlotRecordIds,
    normalizeFormation: normalizeScoutingFormation,
    normalizeShadowTag: normalizeScoutingShadowTag,
    normalizeText: normalizeScoutingText,
    refreshWorkspaceAfterShadowMutation: refreshScoutingWorkspaceAfterShadowMutation,
    rememberRecordSnapshot: rememberScoutingRecordSnapshot,
    renderActiveTabSurfaceOrWorkspace: renderScoutingActiveTabSurfaceOrWorkspace,
    setActiveTab: (tabId, options = {}) => scoutingTabController.setActiveTab(tabId, { ...options, deferStateWrite: true }),
    setPreferredSlotId: (slotId) => {
      preferredScoutingShadowSlotId = slotId || "";
    },
    startPerformance: startScoutingPerformance,
    writeState: writeScoutingState,
  });
  return scoutingShadowXiActions;
}
function addScoutingRecordToShadow(recordId, slotId) {
  return getScoutingShadowXiActions().addRecordToShadow(recordId, slotId);
}
function canSendScoutingRecordToTransferRoom() {
  return typeof activeContext?.sendToTransferRoom === "function" && activeContext.canSendToTransferRoom?.() === true;
}
function sendScoutingRecordToTransferRoom(recordId) {
  if (!canSendScoutingRecordToTransferRoom()) {
    return;
  }
  const state = ensureScoutingState();
  const id = normalizeScoutingText(recordId, 160);
  if (!id) {
    return;
  }
  const record = getScoutingStoredPlayerRecord(id, state);
  const snapshot = record ? rememberScoutingRecordSnapshot(record, state, { includeAnalysis: true }) : getScoutingRecordSnapshot(id, state);
  if (!snapshot) {
    return;
  }
  activeContext.sendToTransferRoom(snapshot, {
    source: "scouting",
    recordId: snapshot.recordId,
  });
  writeScoutingState();
}
function removeScoutingRecordFromShadow(recordId, slotId) {
  return getScoutingShadowXiActions().removeRecordFromShadow(recordId, slotId);
}
export function render(context) {
  setScoutingContext(context);
  bindScoutingSearchShortcut(ui.scoutingWorkspace);
  renderScoutingWorkspace();
}
export function renderAnalysisRoom(context) {
  setScoutingContext(context);
  renderScoutingAnalysisRoomWorkspace();
}
export function openRecord(recordId, context = activeContext) {
  if (context) {
    setScoutingContext(context);
  }
  openScoutingRecordProfile(recordId);
}
function getScoutingEventDeps() {
  if (scoutingEventDeps) {
    return scoutingEventDeps;
  }
  const listsActions = getScoutingListsActions();
  const myTeamActions = getScoutingMyTeamActions();
  // Keep entries as functions or live-state closures; direct values would become stale.
  scoutingEventDeps = {
    addComparisonPlayer: addScoutingComparisonPlayer,
    addRecordToList: listsActions.addRecordToList,
    addRecordToShadow: addScoutingRecordToShadow,
    addRoleModelMetricFromPicker: addScoutingRoleModelMetricFromPicker,
    applyImportDraft: applyScoutingImportDraft,
    applyImportSourcePreset: applyScoutingImportSourcePreset,
    cancelImportOperation: cancelScoutingImportOperation,
    applyPresetView: applyScoutingPresetView,
    applySavedView: applyScoutingSavedView,
    assignMyTeamPlayerToSlot: myTeamActions.assignPlayerToSlot,
    canAdministerData: canAdministerScoutingData,
    canEdit: canEditScoutingWorkspace,
    cancelDatabaseLiveSearch: cancelScoutingDatabaseLiveSearch,
    clearAllDatabaseFilters: clearAllScoutingDatabaseFilters,
    clearDatabaseFilterFields: clearScoutingDatabaseFilterFields,
    clearDatabaseLoadState: clearScoutingDatabaseLoadState,
    clearCompareSet: clearScoutingCompareSet,
    clearImportedDatabase: clearScoutingImportedDatabase,
    clearShadowSlotSelection: clearScoutingShadowSlotSelection,
    closeRecordProfile: closeScoutingRecordProfile,
    closeReportBuilder: closeScoutingReportBuilder,
    closeRoleModels: closeScoutingRoleModels,
    closeSavedViews: closeScoutingSavedViews,
    closeSettingsPanel: closeScoutingSettingsPanel,
    collapseReportsPanel: collapseScoutingReportsPanel,
    createCompareSetReport: createScoutingCompareSetReport,
    createContactLogEntry: createScoutingContactLogEntry,
    createList: listsActions.createList,
    createReport: createScoutingReport,
    createReportForRecord: createScoutingReportForRecord,
    createReportFromForm: createScoutingReportFromForm,
    createRoleModel: createScoutingRoleModel,
    createSavedView: createScoutingSavedView,
    createShadowBoard: createScoutingShadowBoard,
    deleteContactLogEntry: deleteScoutingContactLogEntry,
    deleteList: listsActions.deleteList,
    deleteReport: deleteScoutingReport,
    deleteSavedView: deleteScoutingSavedView,
    ensureState: ensureScoutingState,
    escapeHtml,
    expandReportsPanel: expandScoutingReportsPanel,
    getAdvancedFiltersOpen: getScoutingAdvancedDatabaseFiltersOpen,
    getComparisonCandidatesOpen: () => scoutingComparisonCandidatesOpen,
    getComparisonLab: getScoutingComparisonLab,
    getComparisonMetricMenuOpen: () => scoutingComparisonMetricMenuOpen,
    getComparisonPlayerSearchQuery: () => scoutingComparisonPlayerSearchQuery,
    getMyTeamSelectedPlayerId: () => scoutingMyTeamSelectedPlayerId,
    normalizeRecordIds: normalizeScoutingRecordIds,
    renderStoredPlayerButton: renderScoutingStoredPlayerButton,
    getOppositionContext: getScoutingOppositionContext,
    getOppositionLatestSnapshot: () => scoutingOppositionLatestSnapshot,
    getOppositionReportText: getScoutingOppositionReportText,
    getOpenRecordActionMenuId: () => scoutingOpenRecordActionMenuId,
    getWorkspaceRoot: () => ui.scoutingWorkspace,
    getDatabaseCountryOptions: () => getScoutingDatabaseOptions().countries || [],
    handleModuleClick: handleScoutingModuleClick,
    hydrateFootballScienceDbProfileDetails,
    isAdvancedDatabaseMode: isScoutingDatabaseAdvancedMode,
    isDatabaseLoaded: isScoutingDatabaseLoaded,
    isDatabaseLoading: isScoutingDatabaseLoading,
    loadImportFile: loadScoutingImportFile,
    loadImportHistory: loadScoutingImportHistory,
    moveShadowRecord: moveScoutingShadowRecord,
    normalizeDatabaseFilters: normalizeScoutingDatabaseFilters,
    normalizeTargetPriority: normalizeScoutingTargetPriority,
    normalizeTargetStatus: normalizeScoutingTargetStatus,
    normalizeText: normalizeScoutingText,
    openFootballScienceDbProfileFromQueue,
    openComparison: () => {
      if (ensureScoutingState().selectedRecordId) closeScoutingRecordProfile();
      setScoutingActiveTab("comparison");
      ui.scoutingWorkspace?.querySelector('[data-scouting-tab="comparison"]')?.focus({ preventScroll: true });
    },
    openReportBuilder: openScoutingReportBuilder,
    openRecordProfile: openScoutingRecordProfile,
    openComparisonReportBuilder: openScoutingComparisonReportBuilder,
    openRoleModels: openScoutingRoleModels,
    openSavedViews: openScoutingSavedViews,
    openSettingsPanel: openScoutingSettingsPanel,
    printProfileReport: printScoutingProfileReport,
    queueComparisonPlayerSearch: queueScoutingComparisonPlayerSearch,
    queueDatabaseLoad: queueScoutingDatabaseLoad,
    queueDatabaseLiveSearch: queueScoutingDatabaseLiveSearch,
    queueFootballScienceDbQualityLoad,
    refreshDatabaseSurface: refreshScoutingDatabaseSurface,
    refreshDatabaseFilterBar: refreshScoutingDatabaseFilterBar,
    removeComparisonPlayer: removeScoutingComparisonPlayer,
    removeMyTeamPlayerFromSlot: myTeamActions.removePlayerFromSlot,
    removeRecordFromShadow: removeScoutingRecordFromShadow,
    removeRoleModel: removeScoutingRoleModel,
    removeTarget: removeScoutingTarget,
    renderActiveTabSurfaceOrWorkspace: renderScoutingActiveTabSurfaceOrWorkspace,
    renderComparisonWorkspace: renderScoutingComparisonWorkspace,
    renderWorkspace: renderScoutingWorkspace,
    requestSignIn: requestScoutingSignIn,
    resetRangeFilter: resetScoutingRangeFilter,
    rollbackImport: rollbackScoutingImport,
    saveMarketInfo: saveScoutingMarketInfo,
    saveTarget: saveScoutingTarget,
    scheduleDatabaseFilterRefresh: scheduleScoutingDatabaseFilterRefresh,
    selectShadowSlot: selectScoutingShadowSlot,
    setActiveShadowBoard: setScoutingActiveShadowBoard,
    setActiveTab: setScoutingActiveTab,
    setAdvancedDatabaseMode: setScoutingDatabaseAdvancedMode,
    setAdvancedFiltersOpen: setScoutingAdvancedDatabaseFiltersOpen,
    setComparisonCandidatesOpen: (open) => {
      scoutingComparisonCandidatesOpen = Boolean(open);
    },
    setComparisonLab: setScoutingComparisonLab,
    setComparisonMetricFilterQuery: (query) => {
      scoutingComparisonMetricFilterQuery = query;
    },
    setComparisonMetricMenuOpen: (open) => {
      scoutingComparisonMetricMenuOpen = Boolean(open);
    },
    setDatabaseError: (message) => {
      scoutingDatabaseError = message || "";
    },
    setDatabaseFilter: setScoutingDatabaseFilter,
    setDatabaseMetricFilterOpen: setScoutingDatabaseMetricFilterOpen,
    setDatabaseMetricFilterQuery: setScoutingDatabaseMetricFilterQuery,
    setDatabasePageCursor: setScoutingDatabasePageCursor,
    setDatabasePageNumber: setScoutingDatabasePageNumber,
    setDatabasePageOffset: setScoutingDatabasePageOffset,
    setDatabaseSearchDraft: setScoutingDatabaseSearchDraft,
    setImportDraftFailure: setScoutingImportDraftFailure,
    setImportDraftPatch: setScoutingImportDraftPatch,
    setImportMapField: setScoutingImportMapField,
    setMyTeamFormation: myTeamActions.setFormation,
    setMyTeamSelectedPlayerId: (playerId) => {
      scoutingMyTeamSelectedPlayerId = playerId || "";
    },
    setOppositionFilters: setScoutingOppositionFilters,
    setOpenRecordActionMenuId: (recordId) => {
      scoutingOpenRecordActionMenuId = normalizeScoutingText(recordId, 160);
    },
    setProfileRoleProfile: setScoutingProfileRoleProfile,
    setProfileSpiderSeason: setScoutingProfileSpiderSeason,
    setProfileTab: setScoutingProfileTab,
    setReportBuilderOpen: (open) => {
      scoutingReportBuilderOpen = Boolean(open);
      if (!open) scoutingComparisonReportTitle = "";
    },
    setRoleModelMetricRowSelected: setScoutingRoleModelMetricRowSelected,
    setSavedViewNameDraft: (value) => {
      scoutingSavedViewNameDraft = value;
    },
    setSavedViewsOpen: (open) => {
      scoutingSavedViewsOpen = Boolean(open);
    },
    setShadowBoardVisibility: setScoutingShadowBoardVisibility,
    setShadowFavoriteSearchQuery: (query) => {
      scoutingShadowFavoriteSearchQuery = query;
    },
    setShadowFormation: setScoutingShadowFormation,
    setSquadBoardView: setScoutingSquadBoardView,
    setMyTeamInspectedRole: setScoutingMyTeamInspectedRole,
    setShadowRecordMeta: setScoutingShadowRecordMeta,
    toggleCompareRecord: toggleScoutingCompareRecord,
    toggleComparisonPlayer: toggleScoutingComparisonPlayer,
    toggleFavorite: toggleScoutingFavorite,
    toggleRecordQuickView: toggleScoutingRecordQuickView,
    updateImportSeasonDraft: (value) => {
      if (scoutingImportDraft) {
        scoutingImportDraft = {
          ...scoutingImportDraft,
          status: "ready",
          seasonOverride: value,
          importPreview: null,
          preparedDatabase: null,
          serverValidation: null,
          datasetVersionId: "",
        };
      }
    },
    updateRangeFilterDisplay: updateScoutingRangeFilterDisplay,
    updateTeamFilterSuggestions: updateScoutingTeamFilterSuggestions,
    updateTarget: updateScoutingTarget,
  };
  return scoutingEventDeps;
}
export function handleClick(event, context) {
  setScoutingContext(context);
  handleScoutingWorkspaceClick(event, getScoutingEventDeps());
}
export function handleInput(event, context) {
  setScoutingContext(context);
  handleScoutingModuleInput(event, getScoutingEventDeps());
}
export function handleChange(event, context) {
  setScoutingContext(context);
  handleScoutingModuleChange(event, getScoutingEventDeps());
}
export function handleSubmit(event, context) {
  setScoutingContext(context);
  handleScoutingModuleSubmit(event, getScoutingEventDeps());
}
export function handleKeydown(event, context) {
  setScoutingContext(context);
  if (event.key === "Escape" && event.target?.closest?.("[data-scouting-profile-modal]")) {
    event.preventDefault();
    event.stopPropagation();
    closeScoutingRecordProfile();
    return;
  }
  const countryPicker = event.key === "Escape" && event.target?.closest?.("[data-scouting-country-picker][open]");
  if (countryPicker) {
    event.preventDefault();
    event.stopPropagation();
    closeScoutingCountryPicker(countryPicker, { focus: true });
    return;
  }
  const disclosure = event.key === "Escape" && event.target?.closest?.(
    ".scouting-record-more-menu[open], .scouting-list-menu[open], .scouting-list-create[open]"
  );
  if (disclosure) {
    event.preventDefault();
    event.stopPropagation();
    disclosure.open = false;
    if (disclosure.matches(".scouting-record-more-menu")) scoutingOpenRecordActionMenuId = "";
    disclosure.querySelector("summary")?.focus({ preventScroll: true });
    return;
  }
  if (!handleScoutingTabKeydown(event)) {
    handleScoutingSearchShortcut(event);
  }
}
