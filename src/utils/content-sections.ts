/**
 * 内容分区（collection）配置：posts 与 changelog 共用同一套
 * 加密文章 / 相对路径 ::resource / lang-index 等基础设施。
 *
 * 纯数据 + node:path，无 Astro / i18n 依赖，供 Astro 配置、remark 插件、
 * 构建脚本（Node 直接 import .ts）共同使用。
 */
import { isAbsolute, relative, resolve } from "node:path";

export interface ContentSection {
	/** Astro content collection 名（也是 src/content 下的目录名） */
	name: "posts" | "changelog";
	/** 逻辑 URL 前缀（无尾斜杠） */
	basePath: string;
	/** 加密条目临时渲染页前缀（无尾斜杠），与 .locked-manifest.json 的 source 对应 */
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
];

export function getContentSection(name: string): ContentSection {
	const section = CONTENT_SECTIONS.find((item) => item.name === name);
	if (!section) {
		throw new Error(`[content-sections] 未知的内容分区：${name}`);
	}
	return section;
}

/** 分区的内容根目录（绝对路径） */
export function contentRootOf(
	name: string,
	cwd: string = process.cwd(),
): string {
	return resolve(cwd, "src/content", getContentSection(name).name);
}

/** 根据文件/目录路径判断所属分区；不在任何分区内返回 null */
export function contentSectionOfFile(
	filePath: string,
	cwd: string = process.cwd(),
): ContentSection | null {
	if (!filePath) return null;
	const abs = resolve(cwd, filePath);
	for (const section of CONTENT_SECTIONS) {
		const root = resolve(cwd, "src/content", section.name);
		const rel = relative(root, abs);
		if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
			return section;
		}
	}
	return null;
}
