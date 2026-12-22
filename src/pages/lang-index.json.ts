import { buildLangIndexShards } from "@utils/post-i18n";
import type { APIRoute } from "astro";

export const prerender = true;

/**
 * /lang-index.json —— 多语言路由索引的主入口。
 *
 * 条目装不满一个分片时输出 v1 单文件清单；否则输出 v3 分片主索引，
 * 包含元信息、路径路由表（routes）与分片地址：/lang-index/<n>.json。
 * 翻译组按组整组打包进分片，客户端按 routes 只加载目标分片。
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
