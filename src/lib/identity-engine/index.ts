export { IDENTITY_FLAG, identitySystemEnabled, requireIdentitySystem, IdentityDisabledError } from "./flag";
export { canonicalJson, digestOf, versionRef, sameRef } from "./digest";
export { analyseLetterforms, pronunciationFromSpelling } from "./letterforms";
export { buildNameIntelligenceProfile } from "./name-intelligence";
export { auditNameInfluence, emptyInfluenceTrace } from "./influence";
export { buildVisualLanguageProfile, emptyVisualLanguageProfile, validateVisualLanguageProfile } from "./visual-language";
export { inspectLogoSource, normalizeIntakeLocks, keepLogoMustNotRedraw } from "./assets";
export {
  contrastRatio, contrastMatrix, wcagLevel, relativeLuminance, validateSvg, verifyDeclaredFont,
  recordFontLicence, guardKeepInvariants, guardRefineConstraints, validateContrastPairs,
} from "./validators";
export { buildSharedIdentityContext, resolveApprovedName, dnaFromMemory, intakeFromMemory } from "./context";
export { detectUpstreamChanges, invalidateApprovals } from "./invalidation";
export {
  createIdentityStore, freshIdentityState, snapshotKey, previewKey,
  IDENTITY_STATE_KEY, IDENTITY_ROW_BUDGET, IdentityStoreError,
} from "./store";
export { buildStudioHandoff, validateStudioHandoff } from "./handoff";
export { planCreativeExploration, convergeDirections } from "./divergence";
export { buildBlindCriticInput, assertBlindCriticInput, criticSeesGeneratorRationale } from "./critic";
export {
  PROVISIONAL_SKETCH_PROVIDER, createDisabledRenderAdapter, emptyBenchmarkRecord, validateBenchmarkRecord,
} from "./render-adapter";
export {
  PREVIEW_WEBP_MAX_BYTES, validatePreviewThumbnail, buildSketchStorageRecord, assertReconstructionSource,
} from "./sketch-storage";
export { registerAsset, markAssetNeedsReview, preserveApprovedAssets } from "./registry";
export { freshCostLedger, reserveCost } from "./budget";
export {
  PART9_QUESTIONS, planPart9Discovery, nextPart9Question, recordPart9Answer,
  completePart9Discovery, visualLanguageFromDiscovery, confirmSkippedQuestion,
} from "./part9-discovery";
export {
  createDisabledResearchProvider, createFixtureResearchProvider, cleanResearchHit, isRetrievedUrl,
} from "./research-provider";
export { planResearchQueries, runCreativeResearch, rejectUnverifiedCitations, dossierCitesOnlyRetrievedSources } from "./research";
export { buildCreativeTerritories, territoriesAreDivergent } from "./creative-territories";
export { buildTrapsUnion, trapsUnionComplete } from "./traps";
export { runSupervisorGate1, gate1SeparatesVerdicts } from "./supervisor-gate1";
export { persistPhase2Records, attachPhase2Refs } from "./phase2-persist";
export { PHASE3_STATUS_LADDER, advanceStatus, canAdvanceStatus, trackCBlockedFromProduction } from "./status-ladder";
export { developLogoConcepts } from "./concept-development";
export {
  emptyExperimentationLog, recordExploration, recordRound, recordStrongest,
  rejectedExplorations, unselectedAlternatives, logHasRejectionReasons,
} from "./experimentation-log";
export {
  LIVE_SKETCH_FLAG, liveSketchGenerationAuthorised, createSketchbookAdapter,
  renderSketchThroughSketchbook, rejectPreviewAsReconstructionSource, recordProviderBenchmark,
} from "./sketchbook-adapter";
export { outlineGlyph, outlineWord } from "./glyph-outlines";
export {
  buildTrackAWordmark, buildTrackBMark, buildTrackCOrganic, buildTrackDLockup, assertProductionHygiene,
} from "./vector-tracks";
export { reconstructLogo, inspectTrackC, promoteReconstruction } from "./reconstruction";
export { checkOcrSpelling, assertOcrAllowsReconstruction, normalizeLogoText } from "./ocr-check";
export { evaluateBlindCandidate, runSwapTest } from "./blind-critic";
export { runSupervisorGate2, gate2SeparatesVerdicts } from "./supervisor-gate2";
export {
  CROSS_FIXTURE_CALIBRATION_RULES, earlyClubFixture, sidestepFixture, officialCalibrationFixtures,
  loadOwnerCalibrationRecord, classifyCalibrationConcept, detectCrossBrandDeviceTransfer,
  runCalibrationHarness,
} from "./calibration-fixtures";
export { persistPhase3Records } from "./phase3-persist";
export {
  FONT_CATALOGUE, catalogueVersion, lookupCatalogueFont, resolveTypefaceChoice,
  catalogueIntegrity, assertNeverMarksCommercialAsOpen,
} from "./font-catalogue";
export { countFontUsage, evaluateFontAntiHabit, evaluateColourAntiHabit } from "./anti-habit";
export {
  developTypographySystem, verifyRenderedFontContract, inspectCssFontDeclarations,
  typographySchemaComplete, commercialFontsNeedClearance,
} from "./typography-engine";
export {
  preserveHex, hexToRgb, rgbToCmykApprox, hexToCmykApprox, exactContrast, wcagForPair,
  fullContrastMatrix, findFabricatedPantone, rejectFabricatedPantone, licensedPantoneLibraryAvailable,
} from "./colour-math";
export { developColourArchitecture, colourSchemaComplete, keptHexPreserved } from "./colour-engine";
export { runSupervisorGate3, gate3SeparatesVerdicts } from "./supervisor-gate3";
export { persistPhase4Records, mapPhase4StudioHandoff } from "./phase4-persist";
export {
  renderTypographyHierarchyHtml, renderTypographyPairingSvg, renderColourBoardHtml, writePhase4Samples,
} from "./phase4-samples";
export { remainingBudget, assertBudgetAvailable, recordSpend } from "./budget";
export { runSupervisorGate4, gate4SeparatesVerdicts, gate4TechnicalWithoutApprovals, visualLanguageInfluenceTrace, technicalOverridesCreative } from "./supervisor-gate4";
export { runContinuousSupervisor, orchestratorHonoursTechnicalOverride } from "./supervisor-orchestrator";
export { emptyRefinementLedger, applyTargetedRefinement, refinementStopsWithoutDegrading, MAX_TARGETED_REFINEMENTS, DEFAULT_REFINEMENT_COST_USD, RefinementError } from "./refinement";
export { emptyApprovalLedger, recordCustomerApproval, recordAdminException, hasCustomerApproval, hasAdminException, blockingTechnicalDefects } from "./approvals";
export {
  emptyAssetRegistry, registerVersionedAsset, recordRejectedDirection, recordUnselectedAlternative,
  advanceRegistryStatus, mutateRegisteredAsset, approveRegisteredAsset, registryToIdentityAssets,
  preservedCalibrationHistory, invalidateRegistryOnUpstreamChange, findRegistryAsset,
} from "./asset-registry";
export { persistPhase5Records } from "./phase5-persist";
export { persistPhase6Records } from "./phase6-persist";
export {
  PRODUCTION_VALIDATOR_VERSION as PRODUCTION_SVG_VALIDATOR_VERSION,
  validateProductionSvg, deriveMonochromeVariant, verifyMonochromeVariants,
  canPromoteToProductionReady, assertProductionPromotion, parseViewBox, sha256Svg,
} from "./production-validator";
export {
  evaluateRenderProofs, renderProofsPass, compactProofSummary, rasterizeSvg,
} from "./render-proofs";
export {
  STUDIO_HANDOFF_V1 as STUDIO_HANDOFF_V1_CONTRACT, buildStudioHandoffV1, validateStudioHandoffV1,
  evaluateStudioHandoffReadiness, handoffBlockedError,
} from "./studio-handoff";
export { persistPhase7Records } from "./phase7-persist";
export { writePhase7Samples } from "./phase7-samples";
export { IDENTITY_PROGRESS_STAGES, identityCheckpointProgress, progressNeverFabricates } from "./identity-progress";
export {
  CUSTOMER_STATUS_BADGES, buildCustomerWorkspaceView, buildAdminInspectionView,
  customerApprovalGuards, refinementGuards, viewSeparatesVerdicts,
} from "./identity-view";
export { handleIdentityApi, identityApiStaysDisabled, IDENTITY_API_PREFIX } from "./identity-api";
export * from "./types";
