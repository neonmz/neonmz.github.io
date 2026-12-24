import {
	collectRssPaths,
	type RssFeedPath,
	type RssFeedProps,
	renderRssFeed,
} from "@utils/rss-feeds";
import type { APIContext } from "astro";

export async function getStaticPaths(): Promise<RssFeedPath[]> {
	const paths = await collectRssPaths("changelog");
	return paths.filter((item) => Object.keys(item.params).length === 1);
}

export async function GET(
	context: APIContext<RssFeedProps>,
): Promise<Response> {
	return await renderRssFeed(context.props, context.site ?? undefined);
}
