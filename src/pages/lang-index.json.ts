import { buildLangIndexShards } from "@utils/post-i18n";
import type { APIRoute } from "astro";

export const prerender = true;

/**
 * /lang-index.json —— 多语言路由索引的主入口（v3 分片）。
 *
 * 只包含元信息与分片地址：/lang-index/<n>.json。
 * 具体路径 → 翻译组 → 语言版本表拆到分片里，避免单文件随内容增长膨胀。
 * 客户端（src/i18n/swup.ts）按路径哈希定位目标分片并按需加载。
 */
export const GET: APIRoute = async () => {
	const { main } = await buildLangIndexShards();
	return new Response(JSON.stringify(main), {
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "public, max-age=0, must-revalidate",
		},
	});
};
