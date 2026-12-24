/**
 * 构建期预定义评论（内容集合 `comments`，源目录 `src/content/comments`）。
 *
 * 只在 Astro 服务端组件（`Twikoo.astro`）里调用，不进客户端 bundle：
 * - 目录即页面（相对 `comments/`，根目录对应 `/`），文件名只作评论身份、无 `index` / 语言等特殊含义；
 *   目录映射单向：精确匹配（如 `about/zh_cn/` → `/about/zh_cn/`），
 *   且逻辑页目录（`about/`）下的评论展开注入该组所有 i18n 变体 HTML；
 *   具体语言变体目录不反向归并回逻辑页组；
 * - `lang` 一律表示评论区语言，构建后原样保留，由前端随评论区语言切换过滤；
 *   `lang` 为空则任何评论区语言都可见；
 * - 构建期把 Markdown 渲染成 HTML 并消毒，或按 `bypassRender` / `bypassSanitize`
 *   直接输出原始 HTML（这两个字段只在 `import.meta.env.SSR` 内解析）；
 * - 按 `replyTo` 组装回复树，按 `pinned` / `sortWeight` / `date` 排序。
 *
 * 预定义评论以 `preset: true` 标记，前端只读展示，不进入后端数据库，
 * 不能编辑、删除、点赞或回复。
 */
import { type CollectionEntry, getCollection } from "astro:content";
import { relative, resolve } from "node:path";
import { twikooLanguages } from "@components/twikoo/i18n/languages";
import type { CommentDto } from "@components/twikoo/types";
import { parseMarkdown } from "@components/twikoo/utils/marked";
import { canonicalLang } from "@i18n/lang-core";
import {
	getSiteTimezoneOffsetMinutes,
	parseChangelogTime,
} from "@utils/changelog";
import { contentRootOf } from "@utils/content-sections";
import { buildLangIndex } from "@utils/post-i18n";
import sanitizeHtml from "sanitize-html";

type CommentEntry = CollectionEntry<"comments">;

/** 预定义评论 DTO（`preset` 恒为 true，`replies` 递归为预定义评论） */
export interface PresetCommentDto extends Omit<CommentDto, "replies"> {
	replies: PresetCommentDto[];
	/** 标记为构建期预定义评论：只读、不可编辑/删除/互动 */
	preset: true;
	/** 徽标（字面量或 Twikoo 词表键） */
	badges?: string[];
	/** 限定评论区语言；缺省表示所有语言可见 */
	lang?: string;
	/** 展示用日期文本（原样取 frontmatter date） */
	dateText?: string;
	/** 相对用户评论的位置 */
	sortMode?: "before" | "after";
	/** 预定义评论之间的排序权重（越大越靠前） */
	sortWeight?: number;
	/** 正文已是最终 HTML：客户端跳过消毒与内容后处理 */
	rawHtml?: boolean;
}

/** 中间态：带匹配与回复关系所需的内部字段 */
interface InternalPresetComment extends PresetCommentDto {
	replyTo?: string;
	pageSlug: string;
}

/** 规范化页面 slug（去前导/尾随斜杠与 base 前缀；保留路径中真实存在的 index 段） */
function normalizePageSlug(value: string): string {
	let slug = String(value ?? "").trim();
	if (!slug) return "";
	try {
		slug = decodeURIComponent(slug);
	} catch {
		/* 保留原始值 */
	}
	const base = String(import.meta.env.BASE_URL ?? "/");
	if (base && base !== "/" && slug.startsWith(base)) {
		slug = slug.slice(base.length);
	}
	slug = slug.replace(/^\/+|\/+$/g, "");
	return slug;
}

/** 评论源文件相对 `comments` 根目录的路径（保留大小写） */
function entryRelativePath(entry: CommentEntry): string {
	if (entry.filePath) {
		const root = contentRootOf("comments");
		return relative(root, resolve(process.cwd(), entry.filePath)).replace(
			/\\/g,
			"/",
		);
	}
	return `${entry.id}.md`;
}

interface EntryPathInfo {
	/** 去掉扩展名的相对路径 */
	relPath: string;
	/** 父目录（相对 comments 根目录；空串表示首页） */
	dir: string;
	/** 文件名（去扩展名，用作默认 ID 与 `{lang}.md` 判定） */
	filename: string;
}

/**
 * 解析评论文件路径：父目录即目标页面，文件名作为默认 ID 与 `lang` 默认值来源。
 * 例：`posts/hello/faq.md` → 页面 `posts/hello`；`welcome.md` → 首页。
 */
function parseEntryPath(entry: CommentEntry): EntryPathInfo {
	const relPath = entryRelativePath(entry).replace(/\.(md|mdx)$/i, "");
	const slash = relPath.lastIndexOf("/");
	const dir = slash >= 0 ? relPath.slice(0, slash) : "";
	const filename = slash >= 0 ? relPath.slice(slash + 1) : relPath;
	return { relPath, dir, filename };
}

/** Twikoo 自带语言码（精确匹配，非主站 supportedLanguages），用于 `{lang}.md` 的 `lang` 默认值判定 */
const TWIKOO_LANG_CODES = new Set(
	twikooLanguages.map((item) => canonicalLang(item.code)),
);

/** 解析 date + time 为毫秒时间戳（按站点时区） */
function parseCommentCreated(date: string, time?: string): number {
	const raw = date.trim();
	if (/[T ]/.test(raw)) {
		const parsed = Date.parse(raw);
		if (Number.isFinite(parsed)) return parsed;
	}
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
	if (!match) {
		const parsed = Date.parse(raw);
		return Number.isFinite(parsed) ? parsed : 0;
	}
	const parsedTime = parseChangelogTime(time);
	const localGuess = Date.UTC(
		Number(match[1]),
		Number(match[2]) - 1,
		Number(match[3]),
		parsedTime?.hours ?? 0,
		parsedTime?.minutes ?? 0,
		parsedTime?.seconds ?? 0,
	);
	if (parsedTime && parsedTime.offsetMinutes !== null) {
		return localGuess - parsedTime.offsetMinutes * 60000;
	}
	return localGuess - getSiteTimezoneOffsetMinutes(localGuess) * 60000;
}

/** 构建期 HTML 消毒（默认拒绝 style 标签/属性，对齐评论区 DOMPurify 配置） */
const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
	allowedTags: [
		...sanitizeHtml.defaults.allowedTags,
		"figure",
		"figcaption",
		"details",
		"summary",
		"kbd",
		"mark",
		"del",
		"ins",
		"sub",
		"sup",
	],
	allowedAttributes: {
		"*": ["class", "id", "title", "aria-hidden", "data-pagefind-ignore"],
		a: ["href", "name", "target", "rel", "title", "class"],
		img: [
			"src",
			"srcset",
			"alt",
			"title",
			"width",
			"height",
			"loading",
			"class",
		],
		code: ["class"],
		pre: ["class"],
		span: ["class"],
		th: ["colspan", "rowspan", "align"],
		td: ["colspan", "rowspan", "align"],
		input: ["type", "checked", "disabled"],
	},
	allowedSchemes: ["http", "https", "mailto", "tel", "data"],
	allowProtocolRelative: false,
};

/** 把单个内容条目转换为预定义评论；草稿在生产构建中跳过 */
function buildPresetComment(
	entry: CommentEntry,
	info: EntryPathInfo,
): InternalPresetComment | null {
	const data = entry.data;
	if (import.meta.env.PROD && data.draft) return null;

	// 目标页面：显式 page > 评论文件所在目录（目录即页面）
	const pageSlug = data.page
		? normalizePageSlug(data.page)
		: normalizePageSlug(info.dir);
	const baseId =
		(data.id ?? "").trim() ||
		info.filename.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") ||
		"comment";

	const rawBody = typeof entry.body === "string" ? entry.body : "";
	let html = "";
	let rawHtml = false;
	// bypassRender / bypassSanitize 只在构建期（SSR）解析，客户端拿不到这两个字段
	if (import.meta.env.SSR) {
		const bypassRender = data.bypassRender === true;
		const bypassSanitize = data.bypassSanitize === true;
		html = bypassRender ? rawBody : parseMarkdown(rawBody);
		if (!bypassSanitize) {
			html = sanitizeHtml(html, SANITIZE_OPTIONS);
		}
		rawHtml = bypassRender || bypassSanitize;
	}

	const created = parseCommentCreated(data.date, data.time);
	const nick = (data.nick?.trim() || data.author?.trim() || "").trim();
	// 仅当文件名为 `{lang}.md`（精确命中 Twikoo 词表码）时给出 lang 默认值；
	// 其余一律无默认值 → 所有评论区语言可见
	const filenameLang = TWIKOO_LANG_CODES.has(canonicalLang(info.filename))
		? info.filename
		: "";
	const lang = (data.lang ?? "").trim() || filenameLang;
	const replyTo = data.replyTo?.trim() || undefined;

	return {
		id: baseId,
		url: pageSlug ? `/${pageSlug}/` : "/",
		nick,
		avatar: data.avatar?.trim() || undefined,
		comment: html,
		markdown: rawBody,
		created,
		updated: created,
		replies: [],
		top: data.pinned === true,
		preset: true,
		rawHtml,
		badges: data.badges.length > 0 ? data.badges : undefined,
		lang: lang || undefined,
		dateText: data.date.trim(),
		sortMode: data.sortMode,
		sortWeight: data.sortWeight,
		replyTo,
		pageSlug,
	};
}

/** 排序：置顶 → sortWeight 降序 → 时间降序 */
function comparePresetComments(
	a: PresetCommentDto,
	b: PresetCommentDto,
): number {
	const pinA = a.top === true ? 1 : 0;
	const pinB = b.top === true ? 1 : 0;
	if (pinA !== pinB) return pinB - pinA;
	const weightA = a.sortWeight ?? 0;
	const weightB = b.sortWeight ?? 0;
	if (weightA !== weightB) return weightB - weightA;
	return (b.created ?? 0) - (a.created ?? 0);
}

/** 递归排序回复树 */
function sortPresetTree(list: PresetCommentDto[]): void {
	list.sort(comparePresetComments);
	for (const item of list) sortPresetTree(item.replies);
}

/** 判断把 child 挂到 parent 下是否形成环 */
function wouldCreateCycle(
	parent: InternalPresetComment,
	child: InternalPresetComment,
	byId: Map<string, InternalPresetComment>,
): boolean {
	let cursor: InternalPresetComment | undefined = parent;
	const visited = new Set<string>();
	while (cursor) {
		if (cursor === child || visited.has(cursor.id)) return true;
		visited.add(cursor.id);
		cursor = cursor.replyTo ? byId.get(cursor.replyTo) : undefined;
	}
	return false;
}

/** 去掉内部字段（replyTo / pageSlug），只保留可下发前端的 DTO */
function toPublicPresetComment(
	comment: InternalPresetComment,
): PresetCommentDto {
	const { replyTo: _replyTo, pageSlug: _pageSlug, ...rest } = comment;
	return {
		...rest,
		replies: comment.replies.map((reply) =>
			toPublicPresetComment(reply as InternalPresetComment),
		),
	};
}

/** 语言版本组：逻辑页面路径 + 所有实际 HTML 变体路径（均已规范化） */
interface PageLangGroupInfo {
	logicalSlug: string;
	variants: ReadonlySet<string>;
}

let pageLangGroupMapPromise: Promise<Map<string, PageLangGroupInfo>> | null =
	null;

/** 页面路径 → 语言版本组（缓存；构建期一次计算） */
async function getPageLangGroupMap(): Promise<Map<string, PageLangGroupInfo>> {
	if (!pageLangGroupMapPromise) {
		pageLangGroupMapPromise = (async () => {
			const index = await buildLangIndex();
			const map = new Map<string, PageLangGroupInfo>();
			const logicalByGroup = new Map<number, string>();
			for (const logicalPath of index.logical) {
				const groupIndex = index.pages[logicalPath];
				if (typeof groupIndex === "number") {
					logicalByGroup.set(groupIndex, normalizePageSlug(logicalPath));
				}
			}
			index.groups.forEach((versions, groupIndex) => {
				const logicalSlug = logicalByGroup.get(groupIndex);
				if (!logicalSlug) return;
				const variants = new Set<string>();
				for (const path of Object.values(versions)) {
					variants.add(normalizePageSlug(path));
				}
				const info: PageLangGroupInfo = { logicalSlug, variants };
				map.set(logicalSlug, info);
				for (const variant of variants) map.set(variant, info);
			});
			return map;
		})().catch((error) => {
			pageLangGroupMapPromise = null;
			throw error;
		});
	}
	return pageLangGroupMapPromise;
}

/**
 * 读取当前页面的预定义评论（已渲染、已排序、已组装回复树）。
 *
 * 目录映射是**单向**的：
 * - 精确匹配：`comments/xxx/zh_cn/foo.md` 只注入 `/xxx/zh_cn/` 的 HTML，
 *   不反向归并到逻辑页组（因此只有界面语言为 zh_cn、swup 命中该变体时才可见）；
 * - 逻辑页展开：有 i18n HTML 变体的页面，逻辑页目录（如 `comments/about/`）下的评论
 *   注入该组所有语言变体的 HTML（`/xxx/` → `/xxx/{lang}`）；
 * - `lang` 一律表示评论区语言，构建期不过滤、不清空，原样保留给前端随评论区语言过滤
 *   （`lang` 为空则任何评论区语言可见）。
 * @param pathname 页面路径（Astro.url.pathname）
 * @returns 当前页面的预定义评论
 */
export async function getPresetComments(
	pathname: string,
): Promise<PresetCommentDto[]> {
	const targetSlug = normalizePageSlug(pathname);
	const langGroups = await getPageLangGroupMap();
	const group = langGroups.get(targetSlug);
	const entries = await getCollection("comments");
	const matched: InternalPresetComment[] = [];
	for (const entry of entries) {
		const info = parseEntryPath(entry);
		const comment = buildPresetComment(entry, info);
		if (!comment) continue;
		const exact = comment.pageSlug === targetSlug;
		const inherited =
			!!group &&
			group.logicalSlug !== targetSlug &&
			comment.pageSlug === group.logicalSlug;
		if (!exact && !inherited) continue;
		matched.push(comment);
	}
	if (matched.length === 0) return [];

	// 去重 ID（显式重复或路径规范化后碰撞时追加序号）
	const usedIds = new Map<string, number>();
	for (const comment of matched) {
		const base = comment.id;
		const count = usedIds.get(base) ?? 0;
		usedIds.set(base, count + 1);
		if (count > 0) comment.id = `${base}-${count + 1}`;
	}

	const byId = new Map(matched.map((comment) => [comment.id, comment]));
	const roots: InternalPresetComment[] = [];
	for (const comment of matched) {
		const parent = comment.replyTo ? byId.get(comment.replyTo) : undefined;
		if (
			parent &&
			parent !== comment &&
			!wouldCreateCycle(parent, comment, byId)
		) {
			parent.replies.push(comment as unknown as PresetCommentDto);
			comment.pid = parent.id;
			comment.ruser = parent.nick ?? "";
		} else {
			roots.push(comment);
		}
	}

	const sorted = roots as unknown as PresetCommentDto[];
	sortPresetTree(sorted);
	return sorted.map((comment) =>
		toPublicPresetComment(comment as InternalPresetComment),
	);
}
