/**
 * 内容分区（collection）配置：posts 与 changelog 共用同一套
 * 加密文章 / 相对路径 ::resource / lang-index 等基础设施。
 *
 * 纯数据 + node:path，无 Astro / i18n 依赖，供 Astro 配置、remark 插件、
 * 构建脚本（Node 直接 import .ts）共同使用。
 */
import { isAbsolute, relative, resolve } from "node:path";

/**
 * 本地内容源（仓库内 tracked）。
 * posts / changelog 只作为素材被 materialize 到视图目录，Astro 不直接读取它。
 */
export const LOCAL_CONTENT_REL: string = "src/content";
/** 外部内容仓库 checkout 的原始缓存目录（见 scripts/ci/checkout-content-repos.mjs） */
export const CONTENT_EXTERNAL_REL: string = ".build-cache/content-repos";
/** Astro collection 与构建脚本读取的合并视图目录（见 src/plugins/content-sources.mjs） */
export const CONTENT_VIEW_REL: string = ".build-cache/content";
/** 合并后的 public 视图目录（本地 public/ + 内容仓库 public/） */
export const CONTENT_PUBLIC_VIEW_REL: string = ".build-cache/public";

export interface ContentSection {
	/** Astro content collection 名（也是内容根下的目录名） */
	name: "posts" | "changelog" | "comments";
	/** 逻辑 URL 前缀（无尾斜杠；comments 无独立路由，留空） */
	basePath: string;
	/** 加密条目临时渲染页前缀（无尾斜杠），与 .build-cache/locked-manifest.json 的 source 对应 */
	lockedSourceBase: string;
}

export const CONTENT_SECTIONS: readonly ContentSection[] = [
	{
		name: "posts",
		basePath: "/posts",
		lockedSourceBase: "/locked-source",
	},
	{
		name: "changelog",
		basePath: "/changelog",
		lockedSourceBase: "/locked-source/changelog",
	},
	{
		// 构建期预定义评论：不生成独立页面，只作为对应 page 的静态评论数据
		name: "comments",
		basePath: "",
		lockedSourceBase: "",
	},
];

export function getContentSection(name: string): ContentSection {
	const section = CONTENT_SECTIONS.find((item) => item.name === name);
	if (!section) {
		throw new Error(`[content-sections] 未知的内容分区：${name}`);
	}
	return section;
}

/** 分区的内容根目录（合并视图的绝对路径） */
export function contentRootOf(
	name: string,
	cwd: string = process.cwd(),
): string {
	return resolve(cwd, CONTENT_VIEW_REL, getContentSection(name).name);
}

/**
 * 根据文件/目录路径判断所属分区；不在任何分区内返回 null。
 * 同时识别视图目录与本地内容源（本地源用于构建前的直接调用）。
 */
export function contentSectionOfFile(
	filePath: string,
	cwd: string = process.cwd(),
): ContentSection | null {
	if (!filePath) return null;
	const abs = resolve(cwd, filePath);
	for (const section of CONTENT_SECTIONS) {
		for (const base of [CONTENT_VIEW_REL, LOCAL_CONTENT_REL]) {
			const root = resolve(cwd, base, section.name);
			const rel = relative(root, abs);
			if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
				return section;
			}
		}
	}
	return null;
}

/**
 * 内容条目的根相对目录（带前导 `/`），供 ImageWrapper 解析相对封面图。
 * entry.filePath 由 glob loader 写入，是项目根相对路径（如
 * `.build-cache/content/posts/guide/index.md`）。
 */
export function contentEntryBasePath(
	filePath: string | undefined,
	sectionName: "posts" | "changelog",
): string {
	const normalized = (filePath ?? "").replace(/\\/g, "/").replace(/^\/+/, "");
	const slash = normalized.lastIndexOf("/");
	if (slash >= 0) return `/${normalized.slice(0, slash)}`;
	return `/${CONTENT_VIEW_REL}/${getContentSection(sectionName).name}`;
}
