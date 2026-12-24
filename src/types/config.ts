import type { AUTO_MODE, DARK_MODE, LIGHT_MODE } from "@constants/constants";
import type I18nKey from "@i18n/i18nKey";

export type SiteConfig = {
	title: string;
	subtitle: string;

	lang:
		| "en"
		| "zh_CN"
		| "zh_TW"
		| "zh_HK"
		| "ja"
		| "ko"
		| "es"
		| "th"
		| "vi"
		| "tr"
		| "id";

	/**
	 * 站点全局时区，用于 Changelog 等内容的 date + time 排序。
	 * 支持 UTC 偏移（"+08:00" / "+0800" / "Z"）或 IANA 时区名（"Asia/Shanghai"）。
	 * 内容里的 time 字段未显式携带时区时，会按这里的时区解释。
	 */
	timezone: string;

	themeColor: {
		hue: number;
		fixed: boolean;
	};
	banner: {
		enable: boolean;
		src: string;
		position?: "top" | "center" | "bottom";
		credit: {
			enable: boolean;
			text: string;
			url?: string;
		};
	};
	toc: {
		enable: boolean;
		depth: 1 | 2 | 3;
	};

	favicon: Favicon[];
};

export type Favicon = {
	src: string;
	theme?: "light" | "dark";
	sizes?: string;
};

export enum LinkPreset {
	Home = 0,
	Archive = 1,
	About = 2,
	Links = 3,
	Bangumi = 4,
	Music = 5,
	Moments = 6,
	Follows = 7,
	Fans = 8,
	Dynamic = 9,
	Favorites = 10,
}

export type NavBarLink = {
	name: string;
	url: string;
	external?: boolean;
	i18nKey?: I18nKey;
};

export type NavBarConfig = {
	links: (NavBarLink | LinkPreset)[];
};

export type FriendLink = {
	name: string;
	url: string;
	avatar: string;
	desc: string;
	descI18nKey?: I18nKey;
};

export type BangumiConfig = {
	enable: boolean;
	source: "json" | "api";
	uid: string | number;
	type: 1 | 2;
	pn: number;
	ps: number;
	jsonPath: string;
	pageSize: number;
	hidePaginationWhenSinglePage: boolean;
};

export type MusicConfig = {
	enable: boolean;
	source: "json" | "api";
	jsonPath: string;
	apiUrl?: string;
	defaultVolume: number;
};

export type MomentsFeedSource = {
	name: string;
	url: string;
	homepage?: string;
	avatar?: string;
};

export type MomentsConfig = {
	enable: boolean;
	limit: number;
	pageSize: number;
	hidePaginationWhenSinglePage: boolean;
	sources: MomentsFeedSource[];
};

export type FollowsConfig = {
	enable: boolean;
	source: "json" | "api";
	uid: string | number;
	pn: number;
	ps: number;
	jsonPath: string;
	pageSize: number;
	hidePaginationWhenSinglePage: boolean;
};

export type FansConfig = {
	enable: boolean;
	source: "json" | "api";
	uid: string | number;
	pn: number;
	ps: number;
	jsonPath: string;
	pageSize: number;
	hidePaginationWhenSinglePage: boolean;
};

export type DynamicConfig = {
	enable: boolean;
	source: "json" | "api";
	uid: string | number;
	jsonPath: string;
	pageSize: number;
	hidePaginationWhenSinglePage: boolean;
};

export type FavoritesConfig = {
	enable: boolean;
	uid: string | number;
	listSource: "json" | "api";
	listJsonPath: string;
	detailSource: "json" | "api";
	detailJsonDir: string;
	foldersPageSize: number;
	resourcesPageSize: number;
	apiPageSize: number;
	hidePaginationWhenSinglePage: boolean;
};

export type ProfileConfig = {
	avatar?: string;
	name: string;
	bio?: string;
	links: {
		name: string;
		url: string;
		icon: string;
	}[];
};

export type LicenseConfig = {
	enable: boolean;
	name: string;
	url: string;
};

export type LIGHT_DARK_MODE =
	typeof LIGHT_MODE | typeof DARK_MODE | typeof AUTO_MODE;

export type BlogPostData = {
	body: string;
	title: string;
	published: Date;
	description: string;
	tags: string[];
	draft?: boolean;
	image?: string;
	category?: string;
	prevTitle?: string;
	prevSlug?: string;
	nextTitle?: string;
	nextSlug?: string;
};

export type ExpressiveCodeConfig = {
	/** 浅色模式使用的代码高亮主题（必须是 light 类型） */
	themeLight: string;
	/** 深色模式使用的代码高亮主题（必须是 dark 类型） */
	themeDark: string;
};

export type RssConfig = {
	/** 是否启用显示语言段 {l1}（缺失时按 fallbackDisplayLang 显示，默认 en） */
	enableDisplayLang: boolean;
	/** 是否启用分类 / 标签段 {kind}/{name} */
	enableTaxonomy: boolean;
	/** 是否启用过滤语言段 {l2}（需要 enableTaxonomy 才能生成子 feed 的过滤） */
	enableFilterLang: boolean;
	/** l1 段缺失或被禁用时使用的显示语言 */
	fallbackDisplayLang: string;
};

export type TwikooConfig = {
	/** 后端地址（HTTP 形态）或云开发 envId */
	envId?: string;
	/** 云函数名（缺省 twikoo） */
	funcName?: string;
	/** 挂载点选择器（缺省 #twikoo） */
	el?: string;
	/** 页面路径（缺省 location.pathname） */
	path?: string;
	/** 页面完整地址 */
	href?: string;
	/** 语言（缺省自动检测） */
	lang?: string;
	/**
	 * 语言分片基址（缺省从主脚本自身 URL 推导）。
	 * CDN / 子路径部署自动推导失准时可显式指定，如 `https://cdn.example.com/twikoo`。
	 */
	localeBaseUrl?: string;
	useSiteCodeRenderer?: boolean;
	/** 其他前端配置项（管理面板透传） */
	[key: string]: unknown;
};
