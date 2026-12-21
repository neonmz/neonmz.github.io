export const en = {
	title: "Control Panel",
	description:
		"Tune how this site caches, prefetches and looks. Everything is stored locally in your browser.",
	intro:
		"These switches only affect your own browser. Cache options are applied to the Service Worker immediately.",

	tabCache: "Cache & Privacy",
	tabDebug: "Debug",
	tabAppearance: "Appearance",
	tabLanguage: "Language",
	tabAdvanced: "Advanced",

	cacheTitle: "Cache, Offline & Privacy",
	cacheDesc:
		"Control how the Service Worker prefetches and refreshes resources, handles offline fallback and blocks third-party requests.",
	prefetchOnInstall: "Full prefetch on install",
	prefetchOnInstallDesc:
		"Download the whole manifest when the Service Worker is installed. Turn it off to save bandwidth.",
	groupPrefetch: "Linked image prefetch",
	groupPrefetchDesc:
		"When one image of a group is opened, fetch the rest of the group in the background.",
	backgroundSync: "Background updates",
	backgroundSyncDesc:
		"Check the manifest periodically and after navigation, then refresh changed files quietly.",
	memoryCache: "In-memory cache",
	memoryCacheDesc:
		"Keep hot responses in memory so cache hits skip disk reads. Recommended.",
	outsideManifest: "Cache files outside the manifest",
	outsideManifestDesc:
		"Store same-origin assets that are not listed in the manifest on demand.",
	imageTtl: "Remote image lifetime",
	imageTtlDesc:
		"How long cross-origin images (including the random background) stay fresh.",
	imageRefresh: "Refresh images in background",
	imageRefreshDesc:
		"Serve the cached image immediately and update it in the background after it expires.",
	offlineFallback: "Offline fallback to home",
	offlineFallbackDesc:
		"Show the home page instead of a blank screen when a page cannot be reached offline.",

	blockThirdParty: "Block third-party resources",
	blockThirdPartyDesc:
		"Block every cross-origin request (images, scripts, styles, media and more) and serve safe placeholders instead to protect your privacy.",
	thirdPartyAllowTitle: "Third-party allowlist",
	thirdPartyAllowDesc:
		"Hosts blocked by the Service Worker are listed here but stay disabled until you enable them. You can also add hosts, wildcards, origins or full URLs manually. Click a recorded host to inspect every blocked URL.",
	thirdPartyAllowPlaceholder: "Host, *.example.com, https://origin or full URL",
	thirdPartyAllowAdd: "Add",
	thirdPartyAllowInvalid:
		"Enter a valid host, wildcard (*.example.com), http(s) origin or full URL.",
	thirdPartyAllowEmpty: "No blocked third-party hosts recorded yet.",
	thirdPartyAllowLoading: "Loading blocked hosts…",
	thirdPartyAllowRecorded: "recorded by SW",
	thirdPartyAllowManual: "manual",
	thirdPartyAllowRemove: "Remove",
	thirdPartyAllowRefresh: "Refresh",
	thirdPartyAllowUrls: "URLs",
	thirdPartyAllowUrlsLoading: "Loading blocked URLs…",
	thirdPartyAllowNoUrls: "No blocked URL details recorded for this host.",
	thirdPartyAllowLastSeen: "last blocked",
	thirdPartyAllowRetention:
		"Records older than 7 days are dropped automatically.",
	actionsTitle: "Maintenance",
	actionCheck: "Check for updates",
	actionPrecache: "Prefetch everything",
	actionFill: "Fill missing files",
	actionHeaders: "Reload header rules",
	actionClear: "Clear cache and rebuild",
	actionReregister: "Re-register Service Worker",
	actionRunning: "Working…",
	actionDone: "Done",
	actionFailed: "Failed",
	clearConfirm:
		"Clear all cached files and download them again? Your settings are kept.",
	reregisterConfirm:
		"Unregister and register the Service Worker again? The page will reload.",

	statusTitle: "Status",
	statusManifest: "Manifest entries",
	statusCached: "Cached files",
	statusHitRate: "Cache hit rate",
	statusQueue: "Network queue",
	statusOnline: "Online",
	statusOffline: "Offline",
	statusNetwork: "Connection",
	statusSw: "Service Worker",
	statusSwActive: "Active",
	statusSwNone: "Not active",

	appearanceTitle: "Appearance",
	appearanceDesc: "Theme colour, background and reading comfort.",
	themeColorLabel: "Theme colour",
	reset: "Reset",
	themeMode: "Colour mode",
	background: "Random background",
	backgroundDesc: "Show the randomly picked anime background image.",
	refreshBackground: "Refresh background now",
	backgroundBlur: "Background blur",
	backgroundBlurDesc: "Blur the background so text stays readable.",
	reduceMotion: "Reduce motion",
	reduceMotionDesc: "Disable page transitions and animations.",
	codeWrap: "Wrap code blocks",
	codeWrapDesc: "Wrap long lines in code blocks instead of scrolling.",
	mermaidTransparent: "Translucent Mermaid background",
	mermaidTransparentDesc:
		"Use the colours specified by the Mermaid diagram with reduced opacity. Turn off to keep Mermaid's original colours.",
	moeTitle: "Visitor counter",
	moeTheme: "Counter theme",
	moeThemeDesc:
		"Theme folder under /mct/. Available themes depend on the assets you deployed.",
	moeHeight: "Counter height",

	languageTitle: "Language",
	languageDesc: "Interface language. Takes effect immediately.",
	languageHint: "Article content is not translated automatically.",
	commentLanguageLabel: "Comment area",
	commentLanguageDesc:
		"Language used by the comment widget. \u201cFollow interface\u201d keeps it in sync with the language above.",
	commentLanguageAuto: "Follow interface",

	advancedTitle: "Advanced",
	advancedDesc: "Back up your settings or start over.",
	showExtraPages: "Show extra pages",
	showExtraPagesDesc:
		"Show the Cache and Debug buttons in the sidebar. Hidden pages still work when opened directly by URL hash.",
	storageNote:
		"Settings are stored in this browser only. Clearing site data resets them.",
	exportPrefs: "Copy settings",
	importPrefs: "Import from clipboard",
	importFailed: "Could not read settings from the clipboard.",
	copied: "Copied to clipboard",
	copyFailed: "Copy failed. Select the text manually.",
	resetAll: "Reset all settings",
	resetConfirm: "Reset every option on this page to its default value?",

	debugTitle: "Debug",
	debugDesc: "Options and diagnostics for this browser and the Service Worker.",
	debugTabOptions: "Options",
	debugTabDiagnostics: "Diagnostics",
	debugEnvironment: "Environment",
	debugServiceWorker: "Service Worker",
	debugUserAgent: "User agent",
	debugViewport: "Viewport",
	debugDpr: "Pixel ratio",
	debugLanguage: "Interface language",
	debugTheme: "Colour mode",
	debugScope: "Scope",
	debugController: "Controlling this page",
	debugRegistration: "Registration",
	debugRefresh: "Refresh",
	debugCopy: "Copy diagnostics",
	debugRaw: "Raw data",
	debugMagicTitle: "SW diagnostics",
	debugMagicDesc:
		"Read-only diagnostics served by the Service Worker itself. Opens without the page router.",
	debugMagicStatus: "Open /_sw/status",
	debugMagicHelp: "Open command list",
	debugYes: "Yes",
	debugNo: "No",
	debugNotSupported: "Service Worker is not supported",
	debugBackendTitle: "Backend API addresses",
	debugBackendDesc:
		"Override the build-time backend addresses with custom values. Stored only in this browser; leave blank to use the defaults. Applies to subsequent requests immediately.",
	debugBackendAuth: "Sign-in / keys backend",
	debugBackendAuthDesc:
		"Overrides the API base for sign-in, account, and article key endpoints (paths like /api/... are appended).",
	debugBackendTwikoo: "Twikoo comment backend",
	debugBackendTwikooDesc:
		"Overrides the endpoint used by the comment section and Twikoo admin.",
	debugBackendCounter: "MoeCounter endpoint",
	debugBackendCounterDesc:
		"Overrides the site visit counter endpoint (takes effect after reload).",
	debugBackendPlaceholder: "Leave blank to use the default",
	debugBackendReset: "Reset",
	debugBackendInvalid:
		"Enter an address starting with http:// or https://, or leave blank to use the default.",

	unitMinute: "min",
	unitHour: "h",
	unitDay: "d",
} as const;
