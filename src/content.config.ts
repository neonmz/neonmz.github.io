import { defineCollection } from "astro:content";
import type { CollectionConfig } from "astro/content/config";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { CONTENT_VIEW_REL } from "./utils/content-sections.ts";

// isolatedDeclarations 要求导出值带显式类型标注；zod 的链式调用无法手写完整
// 泛型，因此用 `as z.ZodType<Data>` 固定 schema 的输出类型（entry.data 的类型
// 由此推导，astro 生成类型同样依赖它），collection 用显式泛型标注。

type PostData = {
	title: string;
	published: Date;
	updated?: Date;
	draft: boolean;
	description: string;
	image: string;
	tagsI18nIDs: { tag: string; id: string }[];
	tags: string[];
	category: string | null;
	lang: string;
	/** 显式指定翻译组；留空则从文件名推断（hello/en.md → hello） */
	translationKey?: string;
	/** "none" for regular posts; locked posts use an encryption algorithm id. */
	algorithm: string;
	/** Plaintext only in the private repo; never rendered into the public site. */
	password?: string;
	/** Magic meta password mode: "random" (build-time random) or "inherit" (multi-language bundle) */
	passwordMeta?: string;
	/* For internal use */
	prevTitle: string;
	prevSlug: string;
	/** 上一篇 / 下一篇在各语言下的标题，供切换语言时更新前后篇卡片 */
	prevLangTitles: Record<string, string>;
	nextTitle: string;
	nextSlug: string;
	nextLangTitles: Record<string, string>;
	/** 本文所有语言版本的语言代码（按默认语言优先排序） */
	languages: string[];
	/** 本文所有语言版本的明细，供语言版本切换器 / 列表卡片渲染 */
	langVersions: {
		lang: string;
		slug: string;
		title: string;
		description: string;
	}[];
};

type AboutData = {
	draft: boolean;
	languages: string[];
};

const postsSchema = z.object({
	title: z.string(),
	published: z.coerce.date(),
	updated: z.coerce.date().optional(),
	draft: z.boolean().optional().default(false),
	description: z.string().optional().default(""),
	image: z.string().optional().default(""),
	tagsI18nIDs: z
		.array(z.object({ tag: z.string(), id: z.string() }))
		.optional()
		.default([]),
	tags: z.array(z.string()).optional().default([]),
	category: z.string().optional().nullable().default(""),
	lang: z.string().optional().default(""),
	translationKey: z.string().optional(),
	algorithm: z.string().optional().default("none"),
	password: z.string().optional(),
	passwordMeta: z.string().optional(),

	/* For internal use */
	prevTitle: z.string().default(""),
	prevSlug: z.string().default(""),
	prevLangTitles: z.record(z.string(), z.string()).default({}),
	nextTitle: z.string().default(""),
	nextSlug: z.string().default(""),
	nextLangTitles: z.record(z.string(), z.string()).default({}),
	languages: z.array(z.string()).default([]),
	langVersions: z
		.array(
			z.object({
				lang: z.string(),
				slug: z.string(),
				title: z.string(),
				description: z.string().default(""),
			}),
		)
		.default([]),
}) as z.ZodType<PostData>;

const aboutSchema = z.object({
	draft: z.boolean().optional().default(false),
	languages: z.array(z.string()).default([]),
}) as z.ZodType<AboutData>;

const specSchema = z.object({}) as z.ZodType<Record<string, never>>;

const httpStatusSchema = z.object({}) as z.ZodType<Record<string, never>>;

type ChangelogType =
	"feature" | "fix" | "improvement" | "breaking" | "maintenance";

type ChangelogData = {
	/** 可选，缺省时标题回退为日期 */
	version?: string;
	/** 发布日期 */
	date: Date;
	/**
	 * 可选时间，用于同一天内排序。支持：
	 *   "16:40" / "16:40:30"
	 *   "16:40+08:00" / "16:40:30+08:00" / "16:40Z" / "16:40+0800"
	 * 未带时区时按 siteConfig.timezone 解释；缺省视为 00:00:00。
	 */
	time?: string;
	/** 可选，缺省时展示日期 */
	title?: string;
	/** 摘要，与 posts 保持一致使用 description */
	description: string;
	/** 封面图（同 posts.image）：支持 http(s)、/public 路径、bundle 内相对路径 */
	image: string;
	tags: string[];
	/** 分类（同 posts.category）；展示时按 taxonomy 翻译 */
	category: string | null;
	type?: ChangelogType;
	/** 置顶（重大版本） */
	pinned: boolean;
	draft: boolean;
	/** "none" for regular entries; locked entries use an encryption algorithm id. */
	algorithm: string;
	/** Plaintext only in the private repo; never rendered into the public site. */
	password?: string;
	/** Magic meta password mode: "random" or "inherit" */
	passwordMeta?: string;
	/**
	 * 语言代码；也可通过文件名（路径末段为语言代码）指定，如 2026-12-18/zh_CN.md。
	 * 多语言条目只用 <lang>.md 命名（逻辑页自动合成）；不要用 index.md 兼任语言版本。
	 */
	lang: string;
	/** 显式指定翻译组；留空则从文件路径推断 */
	translationKey?: string;
	/* For internal use */
	languages: string[];
	langVersions: {
		lang: string;
		slug: string;
		title: string;
		description: string;
	}[];
};

const changelogTimePattern =
	/^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:Z|[+-](?:[01]\d|2[0-3])(?::?[0-5]\d)?)?$/;

type CommentSortMode = "before" | "after";

type CommentData = {
	/** 发布日期（YYYY-MM-DD 或可被 Date.parse 解析的日期时间字符串） */
	date: string;
	/** 可选时间（HH:mm / HH:mm:ss，可带时区）；与 date 组合 */
	time?: string;
	/** 作者昵称；缺省时显示本地化的「系统」 */
	nick?: string;
	/** nick 的别名（内容仓库里习惯写 author 时可用） */
	author?: string;
	/** 头像地址（http(s) URL 或站内路径）；缺省使用系统默认头像 */
	avatar?: string;
	draft: boolean;
	/** 置顶（排在最前并显示置顶标记） */
	pinned: boolean;
	/** 相对用户评论的位置：before（默认）优先于用户评论，after 尾随 */
	sortMode: CommentSortMode;
	/** 预定义评论之间的排序权重（越大越靠前） */
	sortWeight: number;
	/** 身份徽标；支持字面量或 Twikoo 词表键 */
	badges: string[];
	/** 限定评论区语言；缺省表示所有语言可见 */
	lang?: string;
	/** 显式 ID；缺省按文件路径生成 */
	id?: string;
	/** 回复某条预定义评论的 ID */
	replyTo?: string;
	/** 目标页面 slug（无前导/尾随斜杠）；缺省从文件路径推断 */
	page?: string;
	/** 正文按原始 HTML 输出（不跑 Markdown 渲染）；仅 SSR 解析 */
	bypassRender: boolean;
	/** 跳过 HTML 消毒；仅 SSR 解析 */
	bypassSanitize: boolean;
};

const commentsSchema = z.object({
	date: z.string().min(1),
	time: z.string().regex(changelogTimePattern).optional(),
	nick: z.string().optional(),
	author: z.string().optional(),
	avatar: z.string().optional(),
	draft: z.boolean().optional().default(false),
	pinned: z.boolean().optional().default(false),
	sortMode: z.enum(["before", "after"]).optional().default("before"),
	sortWeight: z.number().optional().default(0),
	badges: z.array(z.string()).optional().default([]),
	lang: z.string().optional(),
	id: z.string().optional(),
	replyTo: z.string().optional(),
	page: z.string().optional(),
	bypassRender: z.boolean().optional().default(false),
	bypassSanitize: z.boolean().optional().default(false),
}) as z.ZodType<CommentData>;

const changelogSchema = z.object({
	version: z.string().optional(),
	date: z.coerce.date(),
	time: z
		.string()
		.regex(
			changelogTimePattern,
			"time 需为 HH:mm 或 HH:mm:ss，可附加 Z / +08:00 / +0800 时区",
		)
		.optional(),
	title: z.string().optional(),
	description: z.string().optional().default(""),
	image: z.string().optional().default(""),
	tags: z.array(z.string()).optional().default([]),
	category: z.string().optional().nullable().default(""),
	type: z
		.enum(["feature", "fix", "improvement", "breaking", "maintenance"])
		.optional(),
	pinned: z.boolean().optional().default(false),
	draft: z.boolean().optional().default(false),
	algorithm: z.string().optional().default("none"),
	password: z.string().optional(),
	passwordMeta: z.string().optional(),
	lang: z.string().optional().default(""),
	translationKey: z.string().optional(),
	languages: z.array(z.string()).default([]),
	langVersions: z
		.array(
			z.object({
				lang: z.string(),
				slug: z.string(),
				title: z.string(),
				description: z.string().default(""),
			}),
		)
		.default([]),
}) as z.ZodType<ChangelogData>;

const postsCollection = defineCollection({
	loader: glob({
		pattern: "**/[^_]*.{md,mdx}",
		base: `./${CONTENT_VIEW_REL}/posts`,
	}),
	schema: postsSchema,
}) as CollectionConfig<typeof postsSchema, ReturnType<typeof glob>>;

const aboutCollection = defineCollection({
	loader: glob({
		pattern: "**/[^_]*.{md,mdx}",
		base: "./src/content/spec/about",
	}),
	schema: aboutSchema,
}) as CollectionConfig<typeof aboutSchema, ReturnType<typeof glob>>;

const specCollection = defineCollection({
	loader: glob({
		pattern: "**/[^_]*.{md,mdx}",
		base: "./src/content/spec",
	}),
	schema: specSchema,
}) as CollectionConfig<typeof specSchema, ReturnType<typeof glob>>;

const httpStatusCollection = defineCollection({
	loader: glob({
		pattern: "**/[^_]*.{md,mdx}",
		base: "./src/content/http",
	}),
	schema: httpStatusSchema,
}) as CollectionConfig<typeof httpStatusSchema, ReturnType<typeof glob>>;

const changelogCollection = defineCollection({
	loader: glob({
		pattern: "**/[^_]*.{md,mdx}",
		base: `./${CONTENT_VIEW_REL}/changelog`,
	}),
	schema: changelogSchema,
}) as CollectionConfig<typeof changelogSchema, ReturnType<typeof glob>>;

const commentsCollection = defineCollection({
	loader: glob({
		pattern: "**/[^_]*.{md,mdx}",
		base: `./${CONTENT_VIEW_REL}/comments`,
	}),
	schema: commentsSchema,
}) as CollectionConfig<typeof commentsSchema, ReturnType<typeof glob>>;

export const collections: {
	about: typeof aboutCollection;
	posts: typeof postsCollection;
	spec: typeof specCollection;
	http: typeof httpStatusCollection;
	changelog: typeof changelogCollection;
	comments: typeof commentsCollection;
} = {
	about: aboutCollection,
	posts: postsCollection,
	spec: specCollection,
	http: httpStatusCollection,
	changelog: changelogCollection,
	comments: commentsCollection,
};
