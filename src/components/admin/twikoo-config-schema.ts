/**
 * Twikoo 管理端配置项 schema（移植自 client-astro/twikoo/components/TkAdminConfig.vue）。
 *
 * 只描述表单分组、示例值、下拉选项与联动显示条件；不存放默认值文本。
 * 未在服务端配置中出现的项，表单值保持空串，仅通过 placeholder 提示示例。
 */

export type TwikooConfigGroupId =
	"common" | "plugin" | "privacy" | "spam" | "captcha" | "im" | "mail";

export interface TwikooConfigOption {
	value: string;
	/** 直接展示的文案 */
	label?: string;
	/** 走 i18n 的文案键 */
	labelKey?: string;
}

export interface TwikooConfigSetting {
	key: string;
	group: TwikooConfigGroupId;
	/** 输入框 placeholder 的示例内容（不含“示例：”前缀） */
	example?: string;
	options?: TwikooConfigOption[];
	type?: "textarea";
	secret?: boolean;
	showIf?: (get: (key: string) => string) => boolean;
}

export const TWIKOO_CONFIG_GROUPS: {
	id: TwikooConfigGroupId;
	labelKey: string;
}[] = [
	{ id: "common", labelKey: "ADMIN_CONFIG_CATEGORY_COMMON" },
	{ id: "plugin", labelKey: "ADMIN_CONFIG_CATEGORY_PLUGIN" },
	{ id: "privacy", labelKey: "ADMIN_CONFIG_CATEGORY_PRIVACY" },
	{ id: "spam", labelKey: "ADMIN_CONFIG_CATEGORY_SPAM" },
	{ id: "captcha", labelKey: "ADMIN_CONFIG_CATEGORY_CAPTCHA" },
	{ id: "im", labelKey: "ADMIN_CONFIG_CATEGORY_IM" },
	{ id: "mail", labelKey: "ADMIN_CONFIG_CATEGORY_MAIL" },
];

const customImageBedServices = new Set([
	"lskypro",
	"piclist",
	"easyimage",
	"chevereto",
]);

const showImageCdnUrl = (get: (key: string) => string): boolean =>
	customImageBedServices.has(get("IMAGE_CDN"));

const showImageCdnToken = (get: (key: string) => string): boolean =>
	!!get("IMAGE_CDN") && get("IMAGE_CDN") !== "s3";

const showS3 = (get: (key: string) => string): boolean =>
	get("IMAGE_CDN") === "s3";

const showCaptchaProvider =
	(provider: string) =>
	(get: (key: string) => string): boolean =>
		get("CAPTCHA_PROVIDER") === provider;

const IMAGE_CDN_OPTIONS: TwikooConfigOption[] = [
	{ value: "", labelKey: "ADMIN_CONFIG_IMAGE_CDN_NONE" },
	{ value: "qcloud", label: "qcloud" },
	{ value: "7bu", label: "7bu (https://7bu.top)" },
	{ value: "see", label: "see (https://s.ee)" },
	{ value: "lskypro", label: "lskypro" },
	{ value: "piclist", label: "piclist" },
	{ value: "easyimage", label: "easyimage" },
	{ value: "chevereto", label: "chevereto" },
	{ value: "s3", label: "S3 / R2 / MinIO" },
];

const CAPTCHA_PROVIDER_OPTIONS: TwikooConfigOption[] = [
	{ value: "", labelKey: "ADMIN_CONFIG_CAPTCHA_NONE" },
	{ value: "Turnstile", labelKey: "ADMIN_CONFIG_CAPTCHA_TURNSTILE" },
	{ value: "Geetest", labelKey: "ADMIN_CONFIG_CAPTCHA_GEETEST" },
	{ value: "Cap", labelKey: "ADMIN_CONFIG_CAPTCHA_CAP" },
];

export const TWIKOO_CONFIG_SETTINGS: TwikooConfigSetting[] = [
	// 通用
	{ key: "SITE_NAME", group: "common", example: "虹墨空间站" },
	{ key: "SITE_URL", group: "common", example: "https://www.imaegoo.com" },
	{
		key: "CORS_ALLOW_ORIGIN",
		group: "common",
		example: "https://www.imaegoo.com",
	},
	{ key: "BLOGGER_NICK", group: "common", example: "iMaeGoo" },
	{ key: "BLOGGER_EMAIL", group: "common", example: "12345@qq.com" },
	{ key: "COMMENT_PAGE_SIZE", group: "common", example: "8" },
	{ key: "MASTER_TAG", group: "common", example: "站长" },
	{ key: "COMMENT_BG_IMG", group: "common" },
	{ key: "GRAVATAR_CDN", group: "common", example: "sdn.geekzu.org" },
	{ key: "DEFAULT_GRAVATAR", group: "common", example: "mp" },
	{ key: "COMMENT_PLACEHOLDER", group: "common" },
	{ key: "SHOW_ORDER", group: "common", example: "true" },
	{ key: "SHOW_DISLIKE", group: "common", example: "true" },
	{ key: "DISPLAYED_FIELDS", group: "common", example: "nick,mail,link" },
	{ key: "REQUIRED_FIELDS", group: "common", example: "nick,mail,link" },
	{ key: "HIDE_ADMIN_CRYPT", group: "common", example: "admin" },
	{ key: "QQ_API_KEY", group: "common", example: "your_api_key" },

	// 插件
	{ key: "IMAGE_CDN", group: "plugin", options: IMAGE_CDN_OPTIONS },
	{
		key: "IMAGE_CDN_URL",
		group: "plugin",
		example: "https://piclist.example.com",
		showIf: showImageCdnUrl,
	},
	{
		key: "IMAGE_CDN_TOKEN",
		group: "plugin",
		example: "example",
		secret: true,
		showIf: showImageCdnToken,
	},
	{
		key: "S3_REGION",
		group: "plugin",
		example: "us-east-1",
		showIf: showS3,
	},
	{
		key: "S3_BUCKET",
		group: "plugin",
		example: "my-bucket",
		showIf: showS3,
	},
	{
		key: "S3_ACCESS_KEY_ID",
		group: "plugin",
		example: "AKIA****************",
		showIf: showS3,
	},
	{
		key: "S3_SECRET_ACCESS_KEY",
		group: "plugin",
		example: "wJal********************************EKEY",
		secret: true,
		showIf: showS3,
	},
	{
		key: "S3_ENDPOINT",
		group: "plugin",
		example: "https://xxx.r2.cloudflarestorage.com",
		showIf: showS3,
	},
	{
		key: "S3_FORCE_PATH_STYLE",
		group: "plugin",
		example: "true",
		showIf: showS3,
	},
	{
		key: "S3_CDN_URL",
		group: "plugin",
		example: "https://cdn.example.com",
		showIf: showS3,
	},
	{
		key: "S3_PATH_PREFIX",
		group: "plugin",
		example: "images/twikoo",
		showIf: showS3,
	},
	{ key: "NSFW_API_URL", group: "plugin", example: "https://nsfw.example.com" },
	{ key: "NSFW_THRESHOLD", group: "plugin", example: "0.5" },
	{ key: "SHOW_EMOTION", group: "plugin", example: "false" },
	{ key: "EMOTION_CDN", group: "plugin" },
	{ key: "HIGHLIGHT", group: "plugin", example: "false" },
	{ key: "HIGHLIGHT_THEME", group: "plugin", example: "tomorrow" },
	{ key: "HIGHLIGHT_PLUGIN", group: "plugin", example: "showLanguage" },
	{ key: "LIGHTBOX", group: "plugin", example: "true" },

	// 隐私
	{ key: "SHOW_UA", group: "privacy", example: "false" },
	{ key: "SHOW_REGION", group: "privacy", example: "true" },

	// 反垃圾
	{ key: "AKISMET_KEY", group: "spam", example: "8651783edxxx" },
	{
		key: "QCLOUD_SECRET_ID",
		group: "spam",
		example: "AKI******************************IHw",
	},
	{
		key: "QCLOUD_SECRET_KEY",
		group: "spam",
		example: "Xrk**************************3D7",
		secret: true,
	},
	{ key: "QCLOUD_CMS_BIZTYPE", group: "spam", example: "1787728329856520192" },
	{ key: "LIMIT_PER_MINUTE", group: "spam", example: "5" },
	{ key: "LIMIT_PER_MINUTE_ALL", group: "spam", example: "5" },
	{ key: "LIMIT_LENGTH", group: "spam", example: "100" },
	{ key: "FORBIDDEN_WORDS", group: "spam", example: "快递,空包" },
	{ key: "BLOCKED_WORDS", group: "spam", example: "快递,空包" },
	{ key: "NOTIFY_SPAM", group: "spam", example: "false" },
	{ key: "HIDE_SPAM", group: "spam", example: "true" },
	{
		key: "JEV_API_KEY",
		group: "spam",
		example: "your-typesafe-api-key",
		secret: true,
	},
	{
		key: "JEV_API_ENDPOINT",
		group: "spam",
		example: "https://api.typesafe.ai/v1/systemone",
	},
	{ key: "JEV_MODEL", group: "spam", example: "jev-latest" },
	{ key: "JEV_SPAM_THRESHOLD", group: "spam", example: "0.85" },
	{
		key: "LLM_API_KEY",
		group: "spam",
		example: "sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
		secret: true,
	},
	{
		key: "LLM_API_ENDPOINT",
		group: "spam",
		example: "https://api.deepseek.com/v1",
	},
	{ key: "LLM_MODEL", group: "spam", example: "deepseek-v4-pro" },
	{
		key: "LLM_REQUEST_EXTRA_JSON",
		group: "spam",
		example: '{"reasoning_effort":"none","temperature":0}',
		type: "textarea",
	},
	{ key: "LLM_SPAM_PROMPT", group: "spam", type: "textarea" },
	{ key: "LLM_TIMEOUT", group: "spam", example: "30000" },
	{ key: "LLM_MAX_RETRIES", group: "spam", example: "3" },

	// 人机验证
	{
		key: "CAPTCHA_PROVIDER",
		group: "captcha",
		options: CAPTCHA_PROVIDER_OPTIONS,
	},
	{
		key: "TURNSTILE_SITE_KEY",
		group: "captcha",
		example: "0x4AAAAAAAPLTtpBr_T12345",
		showIf: showCaptchaProvider("Turnstile"),
	},
	{
		key: "TURNSTILE_SECRET_KEY",
		group: "captcha",
		example: "0x4AAAAAAAPLTmBm6gHmOnOqC1iwmU12345",
		secret: true,
		showIf: showCaptchaProvider("Turnstile"),
	},
	{
		key: "GEETEST_CAPTCHA_ID",
		group: "captcha",
		example: "your_captcha_id",
		showIf: showCaptchaProvider("Geetest"),
	},
	{
		key: "GEETEST_CAPTCHA_KEY",
		group: "captcha",
		example: "your_captcha_key",
		secret: true,
		showIf: showCaptchaProvider("Geetest"),
	},
	{
		key: "CAP_API_ENDPOINT",
		group: "captcha",
		example: "https://cap.example.com/d9256640cb53/（留空=内嵌，无需外部服务）",
		showIf: showCaptchaProvider("Cap"),
	},
	{
		key: "CAP_SECRET_KEY",
		group: "captcha",
		example: "仅外部 Cap 需要；内嵌模式可留空",
		secret: true,
		showIf: showCaptchaProvider("Cap"),
	},

	// 即时消息
	{ key: "PUSHOO_CHANNEL", group: "im", example: "pushdeer" },
	{
		key: "PUSHOO_TOKEN",
		group: "im",
		example: "PDU431TfFHZICvR6lJrFBswSRN1cJ*****zzFvR",
	},
	{ key: "SC_MAIL_NOTIFY", group: "im", example: "true" },

	// 邮件
	{ key: "SENDER_EMAIL", group: "mail", example: "blog@imaegoo.com" },
	{ key: "SENDER_NAME", group: "mail", example: "虹墨空间站评论提醒" },
	{ key: "SMTP_SERVICE", group: "mail", example: "QQ" },
	{ key: "SMTP_HOST", group: "mail", example: "smtp.qq.com" },
	{ key: "SMTP_PORT", group: "mail", example: "465" },
	{ key: "SMTP_SECURE", group: "mail", example: "true" },
	{ key: "SMTP_USER", group: "mail", example: "blog@imaegoo.com" },
	{ key: "SMTP_PASS", group: "mail", example: "password", secret: true },
	{
		key: "MAIL_SUBJECT",
		group: "mail",
		example: "您在虹墨空间站上的评论收到了回复",
	},
	{ key: "MAIL_TEMPLATE", group: "mail", type: "textarea" },
	{
		key: "MAIL_SUBJECT_ADMIN",
		group: "mail",
		example: "虹墨空间站上有新评论了",
	},
	{ key: "MAIL_TEMPLATE_ADMIN", group: "mail", type: "textarea" },
];

export const TWIKOO_CONFIG_SETTING_MAP: Map<string, TwikooConfigSetting> =
	new Map(TWIKOO_CONFIG_SETTINGS.map((setting) => [setting.key, setting]));
