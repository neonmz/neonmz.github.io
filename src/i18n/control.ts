/**
 * 控制面板专用文案。
 *
 * 不塞进 src/i18n/i18nKey.ts 的原因：那边是站点公共词条，所有语言文件都实现了
 * 完整 Translation 类型，新增一个键要同步改 10 个文件；面板文案只服务一个页面，
 * 单独成表更省事，未翻译的语言自动回落到英文。
 */

import type { SupportedLanguage } from "./client";

const en = {
	title: "Control Panel",
	description:
		"Tune how this site caches, prefetches and looks. Everything is stored locally in your browser.",
	intro:
		"These switches only affect your own browser. Cache options are applied to the Service Worker immediately.",

	tabCache: "Cache",
	tabAppearance: "Appearance",
	tabLanguage: "Language",
	tabAdvanced: "Advanced",

	cacheTitle: "Cache & Offline",
	cacheDesc:
		"Control how the Service Worker prefetches and refreshes resources.",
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
	storageNote:
		"Settings are stored in this browser only. Clearing site data resets them.",
	exportPrefs: "Copy settings",
	importPrefs: "Import from clipboard",
	importFailed: "Could not read settings from the clipboard.",
	copied: "Copied to clipboard",
	copyFailed: "Copy failed. Select the text manually.",
	resetAll: "Reset all settings",
	resetConfirm: "Reset every option on this page to its default value?",

	unitMinute: "min",
	unitHour: "h",
	unitDay: "d",
};

export type ControlKey = keyof typeof en;

const zh_CN: Partial<Record<ControlKey, string>> = {
	title: "控制面板",
	description:
		"调整本站的缓存、预取与外观策略。所有设置只保存在你自己的浏览器里。",
	intro:
		"这里的开关只影响当前浏览器；缓存策略会立即下发给 Service Worker 生效。",

	tabCache: "缓存",
	tabAppearance: "外观",
	tabLanguage: "语言",
	tabAdvanced: "高级",

	cacheTitle: "缓存与离线",
	cacheDesc: "控制 Service Worker 的预取与刷新行为。",
	prefetchOnInstall: "安装时全量预缓存",
	prefetchOnInstallDesc: "Service Worker 安装时下载整份清单。关闭可节省流量。",
	groupPrefetch: "图片联动预取",
	groupPrefetchDesc: "打开同组中的一张图片后，在后台补齐该组其余资源。",
	backgroundSync: "后台自动更新",
	backgroundSyncDesc: "定期以及在页面跳转后检查清单，静默刷新有变化的文件。",
	memoryCache: "内存缓存",
	memoryCacheDesc: "把热点响应放进内存，命中时不再读磁盘。建议保持开启。",
	outsideManifest: "缓存清单外资源",
	outsideManifestDesc: "清单未登记的站内静态资源也按需写入缓存。",
	imageTtl: "跨源图片缓存时长",
	imageTtlDesc: "跨源图片（含随机背景图）保持新鲜的时间。",
	imageRefresh: "后台更新图片",
	imageRefreshDesc: "过期后先返回旧图，再在后台静默拉取新图。",
	offlineFallback: "离线回落首页",
	offlineFallbackDesc: "离线且页面不可达时显示首页，避免白屏。",

	actionsTitle: "维护操作",
	actionCheck: "检查更新",
	actionPrecache: "全量预缓存",
	actionFill: "补全缺失文件",
	actionHeaders: "重载响应头规则",
	actionClear: "清空缓存并重建",
	actionReregister: "重新注册 Service Worker",
	actionRunning: "处理中…",
	actionDone: "已完成",
	actionFailed: "操作失败",
	clearConfirm: "清空全部缓存文件并重新下载？你的设置会被保留。",
	reregisterConfirm: "注销并重新注册 Service Worker？页面会自动刷新。",

	statusTitle: "运行状态",
	statusManifest: "清单条目",
	statusCached: "已缓存文件",
	statusHitRate: "缓存命中率",
	statusQueue: "网络队列",
	statusOnline: "在线",
	statusOffline: "离线",
	statusNetwork: "网络",
	statusSw: "Service Worker",
	statusSwActive: "已接管",
	statusSwNone: "未接管",

	appearanceTitle: "外观",
	appearanceDesc: "主题色、背景与阅读舒适度。",
	themeColorLabel: "主题色",
	reset: "重置",
	themeMode: "色彩模式",
	background: "随机背景图",
	backgroundDesc: "显示随机挑选的动漫背景图。",
	refreshBackground: "立即刷新背景图",
	backgroundBlur: "背景模糊",
	backgroundBlurDesc: "模糊背景，让文字更易读。",
	reduceMotion: "减少动效",
	reduceMotionDesc: "关闭页面切换与各类动画。",
	codeWrap: "代码块自动换行",
	codeWrapDesc: "长代码行换行显示，而不是横向滚动。",
	moeTitle: "访客计数器",
	moeTheme: "计数器主题",
	moeThemeDesc: "对应 /mct/ 下的主题目录；可用主题取决于你部署了哪些资源。",
	moeHeight: "计数器高度",

	languageTitle: "语言",
	languageDesc: "界面语言，切换后立即生效。",
	languageHint: "文章正文不会自动翻译。",
	commentLanguageLabel: "评论区",
	commentLanguageDesc:
		"评论区（Twikoo）使用的语言。「跟随界面」时会与上方语言保持一致。",
	commentLanguageAuto: "跟随界面",

	advancedTitle: "高级",
	advancedDesc: "备份设置，或恢复出厂状态。",
	storageNote: "设置仅保存在当前浏览器，清除站点数据后会恢复默认。",
	exportPrefs: "复制当前设置",
	importPrefs: "从剪贴板导入",
	importFailed: "无法从剪贴板读取设置。",
	copied: "已复制到剪贴板",
	copyFailed: "复制失败，请手动选择文本。",
	resetAll: "恢复全部默认设置",
	resetConfirm: "把本页所有选项恢复为默认值？",

	unitMinute: "分钟",
	unitHour: "小时",
	unitDay: "天",
};

const zh_TW: Partial<Record<ControlKey, string>> = {
	title: "控制面板",
	description: "調整本站的快取、預取與外觀策略。所有設定僅保存在你的瀏覽器。",
	intro: "這裡的開關只影響目前瀏覽器；快取策略會立即套用至 Service Worker。",

	tabCache: "快取",
	tabAppearance: "外觀",
	tabLanguage: "語言",
	tabAdvanced: "進階",

	cacheTitle: "快取與離線",
	cacheDesc: "控制 Service Worker 的預取與重新整理行為。",
	prefetchOnInstall: "安裝時全量預快取",
	prefetchOnInstallDesc: "Service Worker 安裝時下載整份清單。關閉可節省流量。",
	groupPrefetch: "圖片連動預取",
	groupPrefetchDesc: "開啟同組其中一張圖片後，在背景補齊該組其餘資源。",
	backgroundSync: "背景自動更新",
	backgroundSyncDesc: "定期以及在頁面切換後檢查清單，靜默更新有變化的檔案。",
	memoryCache: "記憶體快取",
	memoryCacheDesc: "將常用的回應存放在記憶體，命中時不需讀取磁碟。建議開啟。",
	outsideManifest: "快取清單外資源",
	outsideManifestDesc: "未登記在清單的站內靜態資源也按需寫入快取。",
	imageTtl: "跨來源圖片快取時間",
	imageTtlDesc: "跨來源圖片（含隨機背景圖）保持新鮮的時間。",
	imageRefresh: "背景更新圖片",
	imageRefreshDesc: "過期後先回傳舊圖，再於背景靜默抓取新圖。",
	offlineFallback: "離線時顯示首頁",
	offlineFallbackDesc: "離線且頁面無法到達時顯示首頁，避免空白畫面。",

	actionsTitle: "維護操作",
	actionCheck: "檢查更新",
	actionPrecache: "全量預快取",
	actionFill: "補齊缺少檔案",
	actionHeaders: "重新載入標頭規則",
	actionClear: "清空快取並重建",
	actionReregister: "重新註冊 Service Worker",
	actionRunning: "處理中…",
	actionDone: "已完成",
	actionFailed: "操作失敗",
	clearConfirm: "清空全部快取檔案並重新下載？你的設定會被保留。",
	reregisterConfirm: "取消註冊並重新註冊 Service Worker？頁面會自動重新整理。",

	statusTitle: "執行狀態",
	statusManifest: "清單項目",
	statusCached: "已快取檔案",
	statusHitRate: "快取命中率",
	statusQueue: "網路佇列",
	statusOnline: "線上",
	statusOffline: "離線",
	statusNetwork: "網路",
	statusSw: "Service Worker",
	statusSwActive: "已接管",
	statusSwNone: "未接管",

	appearanceTitle: "外觀",
	appearanceDesc: "主題色、背景與閱讀舒適度。",
	themeColorLabel: "主題色",
	reset: "重設",
	themeMode: "色彩模式",
	background: "隨機背景圖",
	backgroundDesc: "顯示隨機挑選的動漫背景圖。",
	refreshBackground: "立即重新整理背景圖",
	backgroundBlur: "背景模糊",
	backgroundBlurDesc: "模糊背景，讓文字更容易閱讀。",
	reduceMotion: "減少動效",
	reduceMotionDesc: "關閉頁面切換與各種動畫。",
	codeWrap: "程式碼自動換行",
	codeWrapDesc: "長程式碼行換行顯示，而非橫向捲動。",
	moeTitle: "訪客計數器",
	moeTheme: "計數器主題",
	moeThemeDesc: "對應 /mct/ 下的主題目錄；可用主題取決於你部署了哪些資源。",
	moeHeight: "計數器高度",

	languageTitle: "語言",
	languageDesc: "介面語言，切換後立即生效。",
	languageHint: "文章內文不會自動翻譯。",
	commentLanguageLabel: "留言區",
	commentLanguageDesc:
		"留言區（Twikoo）使用的語言。「跟隨介面」時會與上方語言保持一致。",
	commentLanguageAuto: "跟隨介面",

	advancedTitle: "進階",
	advancedDesc: "備份設定，或回復預設狀態。",
	storageNote: "設定僅保存在目前的瀏覽器，清除網站資料後會回復預設。",
	exportPrefs: "複製目前設定",
	importPrefs: "從剪貼簿匯入",
	importFailed: "無法從剪貼簿讀取設定。",
	copied: "已複製到剪貼簿",
	copyFailed: "複製失敗，請手動選取文字。",
	resetAll: "回復全部預設設定",
	resetConfirm: "把本頁所有選項回復為預設值？",

	unitMinute: "分鐘",
	unitHour: "小時",
	unitDay: "天",
};

const zh_HK: Partial<Record<ControlKey, string>> = {
	title: "控制台",
	description: "調整本站的快取、預取與外觀策略。所有設定僅保存在你的瀏覽器。",
	intro: "這裡的開關只影響目前瀏覽器；快取策略會立即套用至 Service Worker。",

	tabCache: "快取",
	tabAppearance: "外觀",
	tabLanguage: "語言",
	tabAdvanced: "進階",

	cacheTitle: "快取與離線",
	cacheDesc: "控制 Service Worker 的預取與重新整理行為。",
	prefetchOnInstall: "安裝時全量預快取",
	prefetchOnInstallDesc: "Service Worker 安裝時下載整份清單。關閉可節省流量。",
	groupPrefetch: "圖片連動預取",
	groupPrefetchDesc: "開啟同組其中一張圖片後，在背景補齊該組其餘資源。",
	backgroundSync: "背景自動更新",
	backgroundSyncDesc: "定期以及在頁面切換後檢查清單，靜默更新有變化的檔案。",
	memoryCache: "記憶體快取",
	memoryCacheDesc: "將常用的回應存放在記憶體，命中時不需讀取磁碟。建議開啟。",
	outsideManifest: "快取清單外資源",
	outsideManifestDesc: "未登記在清單的站內靜態資源也按需寫入快取。",
	imageTtl: "跨來源圖片快取時間",
	imageTtlDesc: "跨來源圖片（含隨機背景圖）保持新鮮的時間。",
	imageRefresh: "背景更新圖片",
	imageRefreshDesc: "過期後先回傳舊圖，再於背景靜默抓取新圖。",
	offlineFallback: "離線時顯示主頁",
	offlineFallbackDesc: "離線且頁面無法到達時顯示主頁，避免空白畫面。",

	actionsTitle: "維護操作",
	actionCheck: "檢查更新",
	actionPrecache: "全量預快取",
	actionFill: "補齊缺少檔案",
	actionHeaders: "重新載入標頭規則",
	actionClear: "清空快取並重建",
	actionReregister: "重新註冊 Service Worker",
	actionRunning: "處理中…",
	actionDone: "已完成",
	actionFailed: "操作失敗",
	clearConfirm: "清空全部快取檔案並重新下載？你的設定會被保留。",
	reregisterConfirm: "取消註冊並重新註冊 Service Worker？頁面會自動重新整理。",

	statusTitle: "執行狀態",
	statusManifest: "清單項目",
	statusCached: "已快取檔案",
	statusHitRate: "快取命中率",
	statusQueue: "網絡佇列",
	statusOnline: "線上",
	statusOffline: "離線",
	statusNetwork: "網絡",
	statusSw: "Service Worker",
	statusSwActive: "已接管",
	statusSwNone: "未接管",

	appearanceTitle: "外觀",
	appearanceDesc: "主題色、背景與閱讀舒適度。",
	themeColorLabel: "主題色",
	reset: "重設",
	themeMode: "色彩模式",
	background: "隨機背景圖",
	backgroundDesc: "顯示隨機挑選的動漫背景圖。",
	refreshBackground: "立即重新整理背景圖",
	backgroundBlur: "背景模糊",
	backgroundBlurDesc: "模糊背景，讓文字更容易閱讀。",
	reduceMotion: "減少動效",
	reduceMotionDesc: "關閉頁面切換與各種動畫。",
	codeWrap: "程式碼自動換行",
	codeWrapDesc: "長程式碼行換行顯示，而非橫向捲動。",
	moeTitle: "訪客計數器",
	moeTheme: "計數器主題",
	moeThemeDesc: "對應 /mct/ 下的主題目錄；可用主題取決於你部署了哪些資源。",
	moeHeight: "計數器高度",

	languageTitle: "語言",
	languageDesc: "介面語言，切換後立即生效。",
	languageHint: "文章內文不會自動翻譯。",
	commentLanguageLabel: "留言區",
	commentLanguageDesc:
		"留言區（Twikoo）使用的語言。「跟隨介面」時會與上方語言保持一致。",
	commentLanguageAuto: "跟隨介面",

	advancedTitle: "進階",
	advancedDesc: "備份設定，或回復預設狀態。",
	storageNote: "設定僅保存在目前的瀏覽器，清除網站資料後會回復預設。",
	exportPrefs: "複製目前設定",
	importPrefs: "從剪貼簿匯入",
	importFailed: "無法從剪貼簿讀取設定。",
	copied: "已複製到剪貼簿",
	copyFailed: "複製失敗，請手動選取文字。",
	resetAll: "回復全部預設設定",
	resetConfirm: "把本頁所有選項回復為預設值？",

	unitMinute: "分鐘",
	unitHour: "小時",
	unitDay: "天",
};

const ja: Partial<Record<ControlKey, string>> = {
	title: "コントロールパネル",
	description:
		"このサイトのキャッシュ・先読み・見た目を調整できます。設定はブラウザにのみ保存されます。",
	intro:
		"ここでの設定は自分のブラウザにだけ影響します。キャッシュ設定はすぐに Service Worker へ反映されます。",

	tabCache: "キャッシュ",
	tabAppearance: "外観",
	tabLanguage: "言語",
	tabAdvanced: "詳細",

	cacheTitle: "キャッシュとオフライン",
	cacheDesc: "Service Worker の先読みと更新の挙動を設定します。",
	prefetchOnInstall: "インストール時に全件先読み",
	prefetchOnInstallDesc:
		"Service Worker のインストール時にマニフェスト全体を取得します。オフにすると通信量を節約できます。",
	groupPrefetch: "画像の連動先読み",
	groupPrefetchDesc:
		"同じグループの画像を 1 枚開いたら、残りをバックグラウンドで取得します。",
	backgroundSync: "バックグラウンド更新",
	backgroundSyncDesc:
		"定期的およびページ遷移後にマニフェストを確認し、変更されたファイルを静かに更新します。",
	memoryCache: "メモリキャッシュ",
	memoryCacheDesc:
		"よく使う応答をメモリに保持し、ヒット時はディスクを読みません。オン推奨。",
	outsideManifest: "マニフェスト外もキャッシュ",
	outsideManifestDesc:
		"マニフェストに未登録の同一オリジン静的ファイルも必要時に保存します。",
	imageTtl: "外部画像のキャッシュ期間",
	imageTtlDesc: "外部画像（ランダム背景を含む）を新鮮なまま保持する時間です。",
	imageRefresh: "画像をバックグラウンド更新",
	imageRefreshDesc: "期限切れ後は古い画像を返し、裏で新しい画像を取得します。",
	offlineFallback: "オフライン時にホームへ",
	offlineFallbackDesc:
		"オフラインでページに到達できないとき、白画面の代わりにホームを表示します。",

	actionsTitle: "メンテナンス",
	actionCheck: "更新を確認",
	actionPrecache: "すべて先読み",
	actionFill: "不足ファイルを補完",
	actionHeaders: "ヘッダールールを再読込",
	actionClear: "キャッシュを消して再構築",
	actionReregister: "Service Worker を再登録",
	actionRunning: "処理中…",
	actionDone: "完了",
	actionFailed: "失敗しました",
	clearConfirm:
		"すべてのキャッシュを削除して再取得しますか？設定は保持されます。",
	reregisterConfirm:
		"Service Worker を登録し直しますか？ページは自動的に再読み込みされます。",

	statusTitle: "状態",
	statusManifest: "マニフェスト件数",
	statusCached: "キャッシュ済み",
	statusHitRate: "キャッシュヒット率",
	statusQueue: "通信キュー",
	statusOnline: "オンライン",
	statusOffline: "オフライン",
	statusNetwork: "接続",
	statusSw: "Service Worker",
	statusSwActive: "制御中",
	statusSwNone: "未制御",

	appearanceTitle: "外観",
	appearanceDesc: "テーマカラー、背景、読みやすさの設定。",
	themeColorLabel: "テーマカラー",
	reset: "リセット",
	themeMode: "カラーモード",
	background: "ランダム背景",
	backgroundDesc: "ランダムに選ばれたアニメ背景を表示します。",
	refreshBackground: "背景を今すぐ更新",
	backgroundBlur: "背景のぼかし",
	backgroundBlurDesc: "背景をぼかして文字を読みやすくします。",
	reduceMotion: "モーションを減らす",
	reduceMotionDesc: "ページ遷移とアニメーションを無効にします。",
	codeWrap: "コードを折り返す",
	codeWrapDesc: "長い行を横スクロールせず折り返します。",
	moeTitle: "アクセスカウンター",
	moeTheme: "カウンターのテーマ",
	moeThemeDesc: "/mct/ 以下のテーマ名。使えるテーマは配置した素材によります。",
	moeHeight: "カウンターの高さ",

	languageTitle: "言語",
	languageDesc: "表示言語です。すぐに反映されます。",
	languageHint: "記事本文は自動翻訳されません。",
	commentLanguageLabel: "コメント欄",
	commentLanguageDesc:
		"コメント欄で使う言語。「表示言語に合わせる」を選ぶと上の設定に連動します。",
	commentLanguageAuto: "表示言語に合わせる",

	advancedTitle: "詳細",
	advancedDesc: "設定のバックアップや初期化。",
	storageNote:
		"設定はこのブラウザにのみ保存されます。サイトデータを消すと初期化されます。",
	exportPrefs: "設定をコピー",
	importPrefs: "クリップボードから読み込み",
	importFailed: "クリップボードから設定を読み込めませんでした。",
	copied: "コピーしました",
	copyFailed: "コピーに失敗しました。手動で選択してください。",
	resetAll: "すべて初期化",
	resetConfirm: "このページの設定をすべて初期値に戻しますか？",

	unitMinute: "分",
	unitHour: "時間",
	unitDay: "日",
};

const dict: Record<string, Partial<Record<ControlKey, string>>> = {
	en,
	zh_CN,
	zh_TW,
	zh_HK,
	ja,
};

/** 取一条面板文案；未翻译的语言回落到英文 */
export function ct(key: ControlKey, lang: SupportedLanguage | string): string {
	return dict[lang]?.[key] ?? en[key];
}
