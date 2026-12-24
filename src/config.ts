import I18nKey from "./i18n/i18nKey";
import type {
	BangumiConfig as BangumiConfigType,
	DynamicConfig as DynamicConfigType,
	ExpressiveCodeConfig,
	FansConfig as FansConfigType,
	FavoritesConfig as FavoritesConfigType,
	FollowsConfig as FollowsConfigType,
	FriendLink,
	LicenseConfig,
	MomentsConfig as MomentsConfigType,
	MusicConfig as MusicConfigType,
	NavBarConfig,
	ProfileConfig,
	RssConfig as RssConfigType,
	SiteConfig,
	TwikooConfig,
} from "./types/config";
import { LinkPreset } from "./types/config";

export const siteConfig: SiteConfig = {
	title: "ねおんのBlog",
	subtitle: "Bonjour!",
	lang: "zh_CN", // 语言代码, e.g. 'en', 'zh_CN', 'ja', etc.
	timezone: "+08:00", // 全局时区：UTC 偏移（"+08:00" / "+0800" / "Z"）或 IANA 时区名（"Asia/Shanghai"）
	themeColor: {
		hue: 250, // Default hue for the theme color, from 0 to 360. e.g. red: 0, teal: 200, cyan: 250, pink: 345
		fixed: false, // Hide the theme color picker for visitors
	},
	banner: {
		enable: false,
		src: "/demo-banner.png", // Relative to the /src directory. Relative to the /public directory if it starts with '/'
		position: "center", // Equivalent to object-position, only supports 'top', 'center', 'bottom'. 'center' by default
		credit: {
			enable: false, // Display the credit text of the banner image
			text: "", // Credit text to be displayed
			url: "", // (Optional) URL link to the original artwork or artist's page
		},
	},
	toc: {
		enable: true, // Display the table of contents on the right side of the post
		depth: 2, // Maximum heading depth to show in the table, from 1 to 3
	},
	favicon: [
		{
			src: "/favicon/neon-ne-light-32.png",
			theme: "light",
			sizes: "32x32",
		},
		{
			src: "/favicon/neon-ne-light-128.png",
			theme: "light",
			sizes: "128x128",
		},
		{
			src: "/favicon/neon-ne-light-180.png",
			theme: "light",
			sizes: "180x180",
		},
		{
			src: "/favicon/neon-ne-light-192.png",
			theme: "light",
			sizes: "192x192",
		},
		{
			src: "/favicon/neon-ne-dark-32.png",
			theme: "dark",
			sizes: "32x32",
		},
		{
			src: "/favicon/neon-ne-dark-128.png",
			theme: "dark",
			sizes: "128x128",
		},
		{
			src: "/favicon/neon-ne-dark-180.png",
			theme: "dark",
			sizes: "180x180",
		},
		{
			src: "/favicon/neon-ne-dark-192.png",
			theme: "dark",
			sizes: "192x192",
		},
	],
};

export const BangumiConfig: BangumiConfigType = {
	enable: false,
	source: "api", // json: 读取 src/data/bangumi.json；api: 构建时请求 B 站接口，目前风控不严重，建议使用 api
	uid: 3546871542843760,
	type: 1, // 1: 追番, 2: 追剧
	pn: 1, // 请求页码
	ps: 30, // 请求个数，必须在 30 及以下
	jsonPath: "src/data/bangumi.json", // B 站 API 原始返回格式，用于对抗风控
	pageSize: 8, // 每页展示数量
	hidePaginationWhenSinglePage: true, // 只有一页时隐藏底部分页
};

export const MusicConfig: MusicConfigType = {
	enable: false,
	source: "json", // json: 读取 src/data/music.json；api: 请求 MusicConfig.apiUrl
	jsonPath: "src/data/music.json",
	apiUrl: "",
	defaultVolume: 0.72,
};

export const MomentsConfig: MomentsConfigType = {
	enable: false,
	limit: 30, // 多个 RSS 源合并后的最大展示条数
	pageSize: 8, // 每页展示数量
	hidePaginationWhenSinglePage: true, // 只有一页时隐藏底部分页
	sources: [
		// {
		// 	name: "示例博客",
		// 	url: "https://example.com/rss.xml",
		// 	homepage: "https://example.com",
		// 	avatar: "https://example.com/avatar.png",
		// },
		{
			name: "CDNJS",
			url: "https://status.cdnjs.com/history.rss",
			homepage: "https://status.cdnjs.com/",
			avatar: "https://cdnjs.com/_/f7a2ebfb819c118086546e481876aef6.svg",
		},
	],
};

export const FollowsConfig: FollowsConfigType = {
	enable: false,
	source: "json", // json: 读取 src/data/follows.json；api: 构建时请求 B 站接口，容易触发风控失败
	uid: 3546871542843760, // 即 B 站 vmid
	pn: 1, // 构建时请求页码
	ps: 50, // 构建时请求个数
	jsonPath: "src/data/follows.json", // B 站 API 原始返回格式，用于对抗风控
	pageSize: 16, // 每页展示数量
	hidePaginationWhenSinglePage: true, // 只有一页时隐藏底部分页
};

export const FansConfig: FansConfigType = {
	enable: false,
	source: "json", // json: 读取 src/data/fans.json；api: 构建时请求 B 站接口，容易触发风控失败
	uid: 3546871542843760, // 即 B 站 vmid
	pn: 1, // 构建时请求页码
	ps: 50, // 构建时请求个数
	jsonPath: "src/data/fans.json", // B 站 API 原始返回格式，用于对抗风控
	pageSize: 16, // 每页展示数量
	hidePaginationWhenSinglePage: true, // 只有一页时隐藏底部分页
};

export const DynamicConfig: DynamicConfigType = {
	enable: false,
	source: "json", // json: 读取 src/data/dynamic.json；api: 构建时请求 B 站接口，容易触发风控失败
	uid: 3546871542843760, // 即 B 站 host_mid
	jsonPath: "src/data/dynamic.json", // B 站 API 原始返回格式，用于对抗风控
	pageSize: 8, // 每页展示数量
	hidePaginationWhenSinglePage: true, // 只有一页时隐藏底部分页
};

export const FavoritesConfig: FavoritesConfigType = {
	enable: false,
	uid: 3546871542843760, // 即 B 站 up_mid
	listSource: "api", // json: 读取 src/data/favorites.json；api: 构建时请求收藏夹列表
	listJsonPath: "src/data/favorites.json",
	detailSource: "api", // json: 读取 src/data/favs/{mediaId}.json；api: 构建时请求收藏夹视频列表
	detailJsonDir: "src/data/favs",
	foldersPageSize: 12,
	resourcesPageSize: 12,
	apiPageSize: 40,
	hidePaginationWhenSinglePage: true,
};

export const navBarConfig: NavBarConfig = {
	links: [
		LinkPreset.Home,
		LinkPreset.Archive,
		LinkPreset.About,
		LinkPreset.Links,
		/* ...(MomentsConfig.enable ? [LinkPreset.Moments] : []), */ // 朋友圈不建议放在导航栏
		/* ...(BangumiConfig.enable ? [LinkPreset.Bangumi] : []), */ // 追番不建议放在导航栏
		/* ...(FollowsConfig.enable ? [LinkPreset.Follows] : []), */ // B 站关注不建议放在导航栏
		/* ...(FansConfig.enable ? [LinkPreset.Fans] : []), */ // B 站粉丝不建议放在导航栏
		/* ...(DynamicConfig.enable ? [LinkPreset.Dynamic] : []), */ // B 站动态不建议放在导航栏
		/* ...(FavoritesConfig.enable ? [LinkPreset.Favorites] : []), */ // B 站收藏夹不建议放在导航栏
		{
			name: "其他",
			url: "/other/", // Internal links should not include the base path, as it is automatically added
			external: false, // Show an external link icon and will open in a new tab
			i18nKey: I18nKey.other,
		},
	],
};

export const linksConfig: FriendLink[] = [
	{
		name: "Mobell",
		url: "https://mobellling.github.io",
		avatar: "https://mobellling.github.io/images/photo.jpg",
		desc: "你好，我是晓钟Mobell 来自西电",
	},
	{
		name: "jcshan709",
		url: "https://jcshan709.github.io",
		avatar: "https://jcshan709.github.io/favicon.svg",
		desc: "我后边的这位是神",
	},
	{
		name: "Reverier",
		url: "https://www.woooo.tech/zh-cn/blog/",
		avatar: "https://www.woooo.tech/blog.svg",
		desc: "Creating Reality with Idealism.",
	},
	{
		name: "nkAnF",
		url: "https://kanglives.top",
		avatar: "https://avatars.githubusercontent.com/u/172456830?v=4",
		desc: "Maybe an explorer...",
	},
	{
		name: "林林杂语",
		url: "https://www.xiaozonglin.cn",
		avatar: "https://www.xiaozonglin.cn/img/favicon.jpg",
		desc: "如果每个人的心中都有一盏灯，世界将不会黑暗。",
	},
	// {
	// 	name: "GitHub",
	// 	url: "https://github.com",
	// 	avatar: "https://github.com/github.png",
	// 	desc: "GitHub 是一个面向开源及私有软件项目的托管平台",
	// 	descI18nKey: I18nKey.friendGithubDescription,
	// },
	// {
	// 	name: "OpenAI",
	// 	url: "https://openai.com",
	// 	avatar: "https://github.com/openai.png",
	// 	desc: "ChatGPT",
	// 	descI18nKey: I18nKey.friendOpenAIDescription,
	// },
	// {
	// 	name: "哔哩哔哩",
	// 	url: "https://www.bilibili.com",
	// 	avatar: "https://www.bilibili.com/favicon.ico",
	// 	desc: "哔哩哔哩",
	// 	descI18nKey: I18nKey.friendBilibiliDescription,
	// },
	// {
	// 	name: "X",
	// 	url: "https://x.com",
	// 	avatar: "https://x.com/favicon.ico",
	// 	desc: "社交平台",
	// 	descI18nKey: I18nKey.friendXDescription,
	// },
	// {
	// 	name: "Discord",
	// 	url: "https://discord.com",
	// 	avatar:
	// 		"https://cdn.prod.website-files.com/6257adef93867e50d84d30e2/62fddf0fde45a8baedcc7ee5_847541504914fd33810e70a0ea73177e%20(2)-1.png",
	// 	desc: "Discord 是一个流行的聊天和社交平台",
	// 	descI18nKey: I18nKey.friendDiscordDescription,
	// },
	// {
	// 	name: "Cloudflare",
	// 	url: "https://cloudflare.com",
	// 	avatar: "https://cloudflare.com/favicon.ico",
	// 	desc: "赛博活佛",
	// 	descI18nKey: I18nKey.friendCloudflareDescription,
	// },
];

export const profileConfig: ProfileConfig = {
	avatar: "/avatar.jpg", // Relative to the /src directory. Relative to the /public directory if it starts with '/'
	name: "neon",
	bio: "Bonjour!",
	links: [
		// {
		// 	name: "哔哩哔哩",
		// 	icon: "fa6-brands:bilibili",
		// 	url: "https://space.bilibili.com/3546871542843760",
		// },
		{
			name: "GitHub",
			icon: "fa6-brands:github",
			url: "https://github.com/neonmz",
		},
		// {
		// 	name: "X",
		// 	icon: "fa6-brands:x-twitter", // Visit https://icones.js.org/ for icon codes
		// 	// You will need to install the corresponding icon set if it's not already included
		// 	// `pnpm add @iconify-json/<icon-set-name>`
		// 	url: "https://x.com/zjhcx",
		// },
		// {
		// 	name: "Discord",
		// 	icon: "fa6-brands:discord",
		// 	url: "https://discord.com/users/1498586217070202910",
		// },
		// {
		// 	name: "Reddit",
		// 	icon: "fa6-brands:reddit",
		// 	url: "https://www.reddit.com/user/zjhcx/",
		// },
		// {
		// 	name: "YouTube",
		// 	icon: "fa6-brands:youtube",
		// 	url: "https://www.youtube.com/@zjhcx",
		// },
		// {
		// 	name: "TikTok",
		// 	icon: "fa6-brands:tiktok",
		// 	url: "https://www.tiktok.com/@zjhcx12",
		// },
		// {
		// 	name: "Facebook",
		// 	icon: "fa6-brands:facebook",
		// 	url: "https://www.facebook.com/profile.php?id=61589201685052",
		// },
		// {
		// 	name: "Instagram",
		// 	icon: "fa6-brands:instagram",
		// 	url: "https://www.instagram.com/zjhcx12/",
		// },
		// {
		// 	name: "Threads",
		// 	icon: "fa6-brands:threads",
		// 	url: "https://www.threads.com/@zjhcx12",
		// },
	],
};

export const licenseConfig: LicenseConfig = {
	enable: true,
	name: "CC BY-NC-SA 4.0",
	url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
};

export const expressiveCodeConfig: ExpressiveCodeConfig = {
	// Note: Some styles (such as background color) are being overridden, see the astro.config.mjs file.
	// 代码块背景色跟随浅色/深色模式（--codeblock-bg），所以这里两套主题都要给。
	// 主题的切换由 astro.config.mjs 里的 themeCssSelector 绑定到 .dark class 完成。
	themeLight: "github-light",
	themeDark: "github-dark",
};

/**
 * RSS 语言 / 分类 / 标签展开开关。
 * 路径形态：/{l1}/{kind}/{name}/{l2}/rss.xml 与 /{l1}/{l2}/rss.xml
 *   l1 = 显示语言（决定频道元数据与条目内容语言），缺失时按 fallbackDisplayLang
 *   l2 = 过滤语言（仅保留存在该语言版本的翻译组），缺失时不过滤
 * 关闭某段即不生成含该段的路径；关闭 taxonomy 或 l2 则不提供过滤能力。
 */
export const rssConfig: RssConfigType = {
	enableDisplayLang: false,
	enableTaxonomy: true,
	enableFilterLang: false,
	fallbackDisplayLang: "en",
};

/** Twikoo 评论区配置（仅纯配置项；运行时扩展钩子如 codeRenderer 在 twikoo 运行时挂载） */
export const twikooConfig: TwikooConfig = {
	envId: import.meta.env.PUBLIC_TWIKOO_ENVID, // 腾讯云环境填 envId；Vercel 环境填地址（https://xxx.vercel.app）
	el: "#comments", // 容器元素
	useSiteCodeRenderer: true,
	// region: 'ap-guangzhou', // 环境地域，默认为 ap-shanghai，腾讯云环境填 ap-shanghai 或 ap-guangzhou；Vercel 环境不填
	// path: location.pathname, // 用于区分不同文章的自定义 js 路径，如果您的文章路径不是 location.pathname，需传此参数
	// lang: 'zh-CN', // 用于手动设定评论区语言，支持的语言列表 https://github.com/twikoojs/twikoo/blob/main/packages/client/src/i18n/index.ts
};

/**
 * 登录 / 文章密钥后端地址（PUBLIC_AUTH_API_BASE，末尾斜杠会被去掉）。
 * 未设置时所有后端请求直接失败，不再按运行环境推导默认地址。
 */
export const authConfig: { apiBase: string } = {
	apiBase: (
		(import.meta.env.PUBLIC_AUTH_API_BASE as string | undefined) ?? ""
	).replace(/\/$/, ""),
};

/** MoeCounter 站点计数接口地址（PUBLIC_COUNTER_ENDPOINT；仍可被 backend-override 覆盖） */
export const counterConfig: { endpoint: string } = {
	endpoint: String(import.meta.env.PUBLIC_COUNTER_ENDPOINT ?? "").trim(),
};

export const isPublicRepository: boolean =
	import.meta.env.IS_PUBLIC_REPO === "true";
export const githubRepository: string | undefined = import.meta.env
	.GITHUB_REPOSITORY;
