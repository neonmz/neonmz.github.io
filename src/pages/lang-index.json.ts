import { buildLangIndex } from "@utils/post-i18n";
import type { APIRoute } from "astro";

export const prerender = true;

/**
 * /lang-index.json —— 路径 → 翻译组 id → 语言版本表。
 *
 * swup 在客户端导航时读它复现 SW 的「语言版本劫持」：
 * 请求 /posts/hello/ 时按当前语言挑一个版本，内容取该版本，URL 保持不变。
 * 同一组的所有路径共享一个 id，避免客户端为每个路径复制 n+1 份版本表。
 * 构建期产出，运行时只读，不依赖 API。
 */
export const GET: APIRoute = async () => {
	const index = await buildLangIndex();

	return new Response(JSON.stringify(index), {
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "public, max-age=0, must-revalidate",
		},
	});
};
