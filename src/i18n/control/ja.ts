import type { ControlKey } from "./types";

export const ja: Partial<Record<ControlKey, string>> = {
	title: "コントロールパネル",
	description:
		"このサイトのキャッシュ・先読み・見た目を調整できます。設定はブラウザにのみ保存されます。",
	intro:
		"ここでの設定は自分のブラウザにだけ影響します。キャッシュ設定はすぐに Service Worker へ反映されます。",

	tabCache: "キャッシュとプライバシー",
	tabDebug: "デバッグ",
	tabAppearance: "外観",
	tabLanguage: "言語",
	tabAdvanced: "詳細",

	cacheTitle: "キャッシュ・オフライン・プライバシー",
	cacheDesc:
		"Service Worker の先読み、更新、オフライン時のフォールバック、サードパーティリソースのブロックを設定します。",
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

	blockThirdParty: "サードパーティリソースをブロック",
	blockThirdPartyDesc:
		"すべてのクロスオリジンリクエスト（画像、スクリプト、スタイル、メディアなど）をブロックし、安全なプレースホルダーを返してプライバシーを保護します。",
	thirdPartyAllowTitle: "サードパーティ許可リスト",
	thirdPartyAllowDesc:
		"Service Worker がブロックしたホストはここに表示されますが、有効にするまで無効です。ホスト、ワイルドカード、オリジン、完全な URL を手動で追加できます。記録済みのホストをクリックすると、ブロックされたすべての URL を確認できます。",
	thirdPartyAllowPlaceholder:
		"host、*.example.com、https://origin、または完全な URL",
	thirdPartyAllowAdd: "追加",
	thirdPartyAllowInvalid:
		"有効な host、ワイルドカード（*.example.com）、http(s) オリジン、または完全な URL を入力してください。",
	thirdPartyAllowEmpty:
		"ブロックされたサードパーティホストの記録はまだありません。",
	thirdPartyAllowLoading: "ブロック済みホストを読み込み中…",
	thirdPartyAllowRecorded: "SW の記録",
	thirdPartyAllowManual: "手動",
	thirdPartyAllowRemove: "削除",
	thirdPartyAllowRefresh: "更新",
	thirdPartyAllowUrls: "件の URL",
	thirdPartyAllowUrlsLoading: "ブロック済み URL を読み込み中…",
	thirdPartyAllowNoUrls: "このホストのブロック URL 詳細はまだありません。",
	thirdPartyAllowLastSeen: "最終ブロック",
	thirdPartyAllowRetention: "7 日を超えた記録は自動的に破棄されます。",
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
	mermaidTransparent: "Mermaid の半透明背景",
	mermaidTransparentDesc:
		"Mermaid 図が指定する背景色を半透明で使用します。オフにすると Mermaid 本来の配色になります。",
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
	showExtraPages: "追加ページを表示",
	showExtraPagesDesc:
		"サイドバーに「キャッシュ」と「デバッグ」のボタンを表示します。非表示でも URL のハッシュから直接開けます。",
	storageNote:
		"設定はこのブラウザにのみ保存されます。サイトデータを消すと初期化されます。",
	exportPrefs: "設定をコピー",
	importPrefs: "クリップボードから読み込み",
	importFailed: "クリップボードから設定を読み込めませんでした。",
	copied: "コピーしました",
	copyFailed: "コピーに失敗しました。手動で選択してください。",
	resetAll: "すべて初期化",
	resetConfirm: "このページの設定をすべて初期値に戻しますか？",

	debugTitle: "デバッグ",
	debugDesc: "このブラウザと Service Worker のオプションと診断情報。",
	debugTabOptions: "オプション",
	debugTabDiagnostics: "診断情報",
	debugEnvironment: "実行環境",
	debugServiceWorker: "Service Worker",
	debugUserAgent: "ユーザーエージェント",
	debugViewport: "ビューポート",
	debugDpr: "ピクセル比",
	debugLanguage: "表示言語",
	debugTheme: "カラーモード",
	debugScope: "スコープ",
	debugController: "このページを制御中",
	debugRegistration: "登録状態",
	debugRefresh: "診断を更新",
	debugCopy: "診断をコピー",
	debugRaw: "生データ",
	debugMagicTitle: "SW 診断",
	debugMagicDesc:
		"Service Worker 自身が配信する読み取り専用の診断です。ページのルーターを通さず開きます。",
	debugMagicStatus: "/_sw/status を開く",
	debugMagicHelp: "コマンド一覧を開く",
	debugYes: "はい",
	debugNo: "いいえ",
	debugNotSupported: "このブラウザは Service Worker に対応していません",
	debugBackendTitle: "バックエンド API アドレス",
	debugBackendDesc:
		"ビルド時のバックエンド設定をカスタムアドレスで上書きします。このブラウザにのみ保存され、空欄なら既定値を使用します。以降のリクエストから即時反映されます。",
	debugBackendAuth: "ログイン / キー API",
	debugBackendAuthDesc:
		"ログイン・アカウント・記事キー API のベース URL を上書きします（後ろに /api/... を付加）。",
	debugBackendTwikoo: "Twikoo コメント API",
	debugBackendTwikooDesc:
		"コメント欄と Twikoo 管理画面が使用するリクエスト先を上書きします。",
	debugBackendCounter: "MoeCounter カウンター API",
	debugBackendCounterDesc:
		"サイトの訪問数カウンター API の URL を上書きします（ページ再読み込み後に反映）。",
	debugBackendPlaceholder: "空欄で既定のアドレスを使用",
	debugBackendReset: "既定に戻す",
	debugBackendInvalid:
		"http:// または https:// で始まるアドレスを入力してください。空欄にすると既定に戻ります。",

	unitMinute: "分",
	unitHour: "時間",
	unitDay: "日",
};
