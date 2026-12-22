import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { url } from "./url-utils";

/**
 * 分类筛选链接（SSR 用）。
 *
 * 「未分类」的 category 在页面里已经渲染成当前默认语言的 i18n 文本，
 * 需要和默认语言词表比对；因此这个依赖 translation.ts（会引入全部语言表）
 * 的函数单独放这里，避免纯 URL 工具（url-utils）被客户端脚本引用时
 * 把整套语言词典拖进首屏。
 */
export function getCategoryUrl(category: string | null): string {
	if (
		!category ||
		category.trim() === "" ||
		category.trim().toLowerCase() === i18n(I18nKey.uncategorized).toLowerCase()
	)
		return url("/archive/?uncategorized=true");
	return url(`/archive/?category=${encodeURIComponent(category.trim())}`);
}
