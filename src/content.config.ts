import { defineCollection } from "astro:content";
import type { CollectionConfig } from "astro/content/config";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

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

const postsCollection = defineCollection({
	loader: glob({
		pattern: "**/[^_]*.{md,mdx}",
		base: "./src/content/posts",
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

export const collections: {
	about: typeof aboutCollection;
	posts: typeof postsCollection;
	spec: typeof specCollection;
	http: typeof httpStatusCollection;
} = {
	about: aboutCollection,
	posts: postsCollection,
	spec: specCollection,
	http: httpStatusCollection,
};
