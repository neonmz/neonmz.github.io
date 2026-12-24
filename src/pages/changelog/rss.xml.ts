import { defaultRssDisplayLang, renderRssFeed } from "@utils/rss-feeds";
import type { APIContext } from "astro";

export async function GET(context: APIContext): Promise<Response> {
	return await renderRssFeed(
		{ section: "changelog", displayLang: defaultRssDisplayLang() },
		context.site ?? undefined,
	);
}
