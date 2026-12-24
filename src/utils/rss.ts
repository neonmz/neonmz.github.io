/* ==========================================================================
 * rss.ts —— RSS 2.0 输出的公共部分
 *
 * 所有 feed（posts / changelog / 分类与标签子 feed）共用同一套 XML 生成、
 * Markdown 渲染与 XSL 样式表，保证输出格式一致。
 * ========================================================================== */

import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";
import { siteConfig } from "@/config";
import { url } from "./url-utils";

const parser = new MarkdownIt();

export const RSS_CONTENT_TYPE = "text/xml; charset=utf-8";
export const RSS_STYLESHEET_URL = "/rss.xsl";
export const RSS_LANGUAGE: string = siteConfig.lang.replace("_", "-");

/** 子 feed 的分类 / 标签类型（与 URL 段一致） */
export type RssTaxonomyKind = "cat" | "tag";

export interface RssChannel {
	title: string;
	description: string;
	/** Feed 对应的页面绝对 URL */
	link: string;
	language?: string;
}

export interface RssItem {
	title: string;
	/** 条目绝对 URL，同时作为 guid */
	link: string;
	description: string;
	pubDate: Date | string;
	/** 原始 Markdown 正文，渲染为 content:encoded */
	body?: string;
}

export function stripInvalidXmlChars(str: string): string {
	return str.replace(
		// biome-ignore lint/suspicious/noControlCharactersInRegex: https://www.w3.org/TR/xml/#charsets
		/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\uFDD0-\uFDEF\uFFFE\uFFFF]/g,
		"",
	);
}

/**
 * `::resource{...}` lines are rendered by the remark plugin, not by the
 * markdown-it instance used for RSS. Drop them so attributes such as
 * `password` never leak into the feed as literal text.
 */
export function stripResourceDirectives(content: string): string {
	const out: string[] = [];
	let fence: string | null = null;
	for (const line of content.split(/\r?\n/)) {
		const open = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);
		if (open) {
			const marker = open[1];
			if (!fence) fence = marker;
			else if (
				marker[0] === fence[0] &&
				marker.length >= fence.length &&
				/^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/.test(line)
			)
				fence = null;
			out.push(line);
			continue;
		}
		if (
			!fence &&
			/^[ \t]{0,3}::resource(?:\[[^\]\n]*\])?\{[^}\n]*\}/.test(line)
		)
			continue;
		out.push(line);
	}
	return out.join("\n");
}

export function escapeXml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&apos;");
}

/** Escape the CDATA terminator so embedded code/text cannot break the XML. */
function escapeCdata(value: string): string {
	return value.replaceAll("]]>", "]]]]><![CDATA[>");
}

/** Render a Markdown body into sanitized HTML suitable for `content:encoded`. */
export function renderRssHtml(body: string | undefined): string {
	const content = typeof body === "string" ? body : String(body || "");
	const cleanedContent = stripInvalidXmlChars(stripResourceDirectives(content));
	return sanitizeHtml(parser.render(cleanedContent), {
		allowedTags: sanitizeHtml.defaults.allowedTags.concat(["img"]),
	});
}

function renderItemXml(item: RssItem): string {
	const pubDate =
		item.pubDate instanceof Date ? item.pubDate.toUTCString() : item.pubDate;
	const link = escapeXml(item.link);
	return [
		"<item>",
		`<title>${escapeXml(item.title)}</title>`,
		`<link>${link}</link>`,
		`<guid>${link}</guid>`,
		`<pubDate>${escapeXml(pubDate)}</pubDate>`,
		`<description>${escapeXml(item.description)}</description>`,
		`<content:encoded><![CDATA[${escapeCdata(renderRssHtml(item.body))}]]></content:encoded>`,
		"</item>",
	].join("");
}

export function buildRssXml(
	channel: RssChannel,
	items: readonly RssItem[],
): string {
	const styledXml = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		`<?xml-stylesheet type="text/xsl" href="${url(RSS_STYLESHEET_URL)}"?>`,
		'<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">',
		"<channel>",
		`<title>${escapeXml(channel.title)}</title>`,
		`<description>${escapeXml(channel.description)}</description>`,
		`<link>${escapeXml(channel.link)}</link>`,
		`<language>${escapeXml(channel.language ?? RSS_LANGUAGE)}</language>`,
		items.map(renderItemXml).join(""),
		"</channel>",
		"</rss>",
	].join("\n");
	return styledXml;
}

export function rssResponse(xml: string): Response {
	return new Response(xml, {
		headers: {
			"Content-Type": RSS_CONTENT_TYPE,
		},
	});
}

/** 分类 / 标签子 feed 的绝对路径（URL 编码后可用于静态路由参数） */
export function getRssTaxonomyPath(
	kind: RssTaxonomyKind,
	name: string,
	section: "posts" | "changelog" = "posts",
): string {
	const prefix = section === "changelog" ? "/changelog/rss" : "/rss";
	return `${prefix}/${kind}/${encodeURIComponent(name)}/rss.xml`;
}

export function getRssTaxonomyUrl(
	kind: RssTaxonomyKind,
	name: string,
	section: "posts" | "changelog" = "posts",
): string {
	return url(getRssTaxonomyPath(kind, name, section));
}
