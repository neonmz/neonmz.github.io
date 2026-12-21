import type { LangIndexShard } from "@utils/lang-index";
import { buildLangIndexShards } from "@utils/post-i18n";
import type { APIRoute, GetStaticPaths } from "astro";

export const prerender = true;

/** /lang-index/<n>.json —— lang-index v3 分片 */
export const getStaticPaths: GetStaticPaths = async () => {
	const { shards } = await buildLangIndexShards();
	return shards.map((shard, index) => ({
		params: { shard: String(index) },
		props: { shard },
	}));
};

export const GET: APIRoute = ({ props }) => {
	const { shard } = props as { shard: LangIndexShard };
	return new Response(JSON.stringify(shard), {
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "public, max-age=0, must-revalidate",
		},
	});
};
