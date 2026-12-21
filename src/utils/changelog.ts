/* ==========================================================================
 * changelog.ts —— 更新日志的数据层
 *
 * 组织方式参考 posts：
 *   changelog/2026-12-18/zh_CN.md   → 语言版本 /changelog/2026-12-18/zh_cn/
 *   changelog/2026-12-18/en.md      → 语言版本 /changelog/2026-12-18/en/
 *   changelog/2026/12/20/ja.md      → 支持任意层级子目录
 *   changelog/2026-12-18/cover.png  → bundle 资源，随目录一起存放
 *   changelog/2026-12-18.md         → 单语言条目（id 即逻辑路径）
 *
 * 多语言条目只使用 <lang>.md 文件命名，逻辑页 /changelog/{key}/ 会由默认语言
 * 版本自动合成（与 posts 的多语言示例一致）；不要用 index.md 兼任语言版本：
 * 它的路径与逻辑路径重合，SW 的语言回退无法把 ?lang=xx 解析到它，会落到其它
 * 语言目录（如 en/）。index.md 仅用于单语言条目。
 *
 * 注意：Astro 的 glob loader 生成 id 时会去掉点并转小写，不要用
 * `2026-12-18.zh_CN.md` 这种点后缀写法，语言段会丢失。
 *
 * 同一翻译组（默认从 id 剥离语言段得到，可用 translationKey 显式指定）
 * 的多条 entry 互为语言版本；排序依据为 pinned → date + time（统一换算到
 * 站点全局时区或 time 自带的时区）。
 * ========================================================================== */

import { type CollectionEntry, getCollection } from "astro:content";
import { siteConfig } from "@/config";
import { isLockedDeclared } from "@utils/lock-meta";
import {
	buildEntryLangGroups,
	collectEntryLanguages,
	type EntryLangGroup,
	type EntryLanguagesPayload,
	entryLangOf,
	entryTranslationKeyOf,
	groupEntriesByTranslation,
	type LangVersion,
	pickRepresentativeEntry,
	splitEntryId,
} from "./entry-i18n";
import { url } from "./url-utils";

export type ChangelogEntry = CollectionEntry<"changelog">;

/** 一条更新记录的某个语言版本（与 posts 共用类型） */
export type ChangelogLangVersion = LangVersion;

/** 供 lang-index 使用的翻译组信息（与 posts 共用类型） */
export type ChangelogLangGroup = EntryLangGroup;

interface ParsedChangelogTime {
	hours: number;
	minutes: number;
	seconds: number;
	hasSeconds: boolean;
	timezoneLabel: string;
	offsetMinutes: number | null;
}

const TIME_PATTERN =
	/^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?(Z|[+-](?:[01]\d|2[0-3])(?::?[0-5]\d)?)?$/;

function pad2(value: number): string {
	return String(value).padStart(2, "0");
}

/* ----------------------------- 访问控制 ----------------------------- */

/** 公开可见：正式环境过滤草稿，加密条目一律不进入列表（与 posts 一致） */
export function isPublicChangelog({
	data,
}: Pick<ChangelogEntry, "data">): boolean {
	const unlocked = !isLockedDeclared(data);
	return (import.meta.env.PROD ? data.draft !== true : true) && unlocked;
}

/* ----------------------------- 多语言分组（复用 entry-i18n） ----------------------------- */

/** 从 entry.id 拆出「翻译组」和「语言」，规则与 posts 共用 */
export function splitChangelogId(id: string): { key: string; lang: string } {
	return splitEntryId(id);
}

/** 更新记录的翻译组键 */
export function changelogTranslationKeyOf(entry: ChangelogEntry): string {
	return entryTranslationKeyOf(entry);
}

/**
 * 更新记录的语言代码。
 * 优先 frontmatter 的 lang，其次文件名/目录名里的语言段；都没有则为空。
 */
export function changelogLangOf(entry: ChangelogEntry): string {
	return entryLangOf(entry);
}

/** 按翻译组聚合 */
export function groupChangelogByTranslation(
	entries: readonly ChangelogEntry[],
): Map<string, ChangelogEntry[]> {
	return groupEntriesByTranslation(entries);
}

/**
 * 从同一翻译组里挑一个代表条目：
 * 默认语言优先，其次按 fallback 顺序；都没有语言标记时取第一条。
 */
export function pickChangelogRepresentative(
	members: readonly ChangelogEntry[],
): ChangelogEntry | undefined {
	return pickRepresentativeEntry(members, getChangelogTitle);
}

/**
 * 收集结果按 entry.id 缓存。
 * Astro 的 getCollection 每次可能返回新的 entry 对象，不能只依赖「改第一次拿到的对象」。
 */
const collectedByEntryId = new Map<string, EntryLanguagesPayload>();

function assertNoMixedIndexAndLangVersions(
	entries: readonly ChangelogEntry[],
): void {
	for (const [key, members] of groupChangelogByTranslation(entries)) {
		// index.md 的路径就是逻辑路径，与语言版本的「每语言独立目录」约定冲突，
		// 会让 SW / swup 的 ?lang=xx 版本切换落到别的语言目录，这里直接拦截。
		const hasIndexFallback = members.some((member) => member.id === key);
		const hasOtherLanguageVersion = members.some(
			(member) => member.id !== key && changelogLangOf(member) !== "",
		);
		if (hasIndexFallback && hasOtherLanguageVersion) {
			throw new Error(
				`[changelog] "${key}" 同时包含 index.md 与其它语言版本文件。多语言更新记录请只使用 <lang>.md（如 zh_CN.md / en.md），不要用 index.md 兼任语言版本，否则语言切换会失败。`,
			);
		}
	}
}

function collectChangelogLanguages(entries: readonly ChangelogEntry[]): void {
	assertNoMixedIndexAndLangVersions(entries);
	collectedByEntryId.clear();
	const payloads = collectEntryLanguages(entries, getChangelogTitle);
	for (const [id, payload] of payloads) {
		collectedByEntryId.set(id, payload);
	}
	applyChangelogLanguages(entries);
}

/** 把收集结果回填到任意一批 entry（可能是 getCollection 重新生成的对象） */
function applyChangelogLanguages(entries: readonly ChangelogEntry[]): void {
	for (const entry of entries) {
		const payload = collectedByEntryId.get(entry.id);
		if (!payload) continue;
		entry.data.languages = payload.languages;
		entry.data.langVersions = payload.langVersions;
	}
}

let changelogLanguagesReady: Promise<void> | null = null;

/** 保证所有更新记录都已收集完语言版本，只执行一次 */
function ensureChangelogLanguages(): Promise<void> {
	changelogLanguagesReady ??= (async () => {
		collectChangelogLanguages(await getCollection("changelog"));
	})();
	return changelogLanguagesReady;
}

/* ----------------------------- 时间与排序 ----------------------------- */

function parseFixedTimezoneOffset(value: string): number | null {
	const trimmed = value.trim();
	if (!trimmed) return null;
	if (/^(?:z|utc|gmt)$/i.test(trimmed)) return 0;
	const match = /^([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(trimmed);
	if (!match) return null;
	const sign = match[1] === "-" ? -1 : 1;
	const hours = Number(match[2]);
	const minutes = Number(match[3] ?? "0");
	if (hours > 23 || minutes > 59) return null;
	return sign * (hours * 60 + minutes);
}

/** 计算 IANA 时区在某一 UTC 时刻的偏移（分钟） */
function ianaOffsetMinutes(timeZone: string, utcTimestamp: number): number {
	try {
		const formatter = new Intl.DateTimeFormat("en-US", {
			timeZone,
			hourCycle: "h23",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		});
		const parts = formatter.formatToParts(new Date(utcTimestamp));
		const read = (type: string): number =>
			Number(parts.find((item) => item.type === type)?.value ?? "0");
		const hour = read("hour") % 24;
		const wallClockAsUtc = Date.UTC(
			read("year"),
			read("month") - 1,
			read("day"),
			hour,
			read("minute"),
			read("second"),
		);
		return Math.round((wallClockAsUtc - utcTimestamp) / 60000);
	} catch {
		return 0;
	}
}

/**
 * 把「某时区的本地墙上时间（用 Date.UTC 拼出来的伪时间戳）」换算成真实 UTC 毫秒。
 * 支持固定偏移（+08:00 / +0800 / Z）与 IANA 时区名（Asia/Shanghai）。
 */
function localWallTimeToUtcMs(localGuess: number, timezone: string): number {
	const fixed = parseFixedTimezoneOffset(timezone);
	if (fixed !== null) return localGuess - fixed * 60000;
	if (!timezone.trim()) return localGuess;
	const firstOffset = ianaOffsetMinutes(timezone, localGuess);
	const corrected = localGuess - firstOffset * 60000;
	const secondOffset = ianaOffsetMinutes(timezone, corrected);
	return localGuess - secondOffset * 60000;
}

/** 站点全局时区在某一时刻的偏移（分钟） */
export function getSiteTimezoneOffsetMinutes(localAsUtc: number): number {
	const timezone = siteConfig.timezone?.trim() ?? "";
	const fixed = parseFixedTimezoneOffset(timezone);
	if (fixed !== null) return fixed;
	if (timezone) return ianaOffsetMinutes(timezone, localAsUtc);
	return 0;
}

/** 解析 time 字段；格式非法时返回 null */
export function parseChangelogTime(
	time: string | undefined,
): ParsedChangelogTime | null {
	if (!time) return null;
	const match = TIME_PATTERN.exec(time.trim());
	if (!match) return null;
	const hours = Number(match[1]);
	const minutes = Number(match[2]);
	const hasSeconds = match[3] !== undefined;
	const seconds = hasSeconds ? Number(match[3]) : 0;
	const timezoneLabel = match[4] ?? "";
	let offsetMinutes: number | null = null;
	if (timezoneLabel) {
		if (timezoneLabel === "Z") {
			offsetMinutes = 0;
		} else {
			const offset = /^([+-])(\d{2})(?::?(\d{2}))?$/.exec(timezoneLabel);
			if (offset) {
				const sign = offset[1] === "-" ? -1 : 1;
				offsetMinutes =
					sign * (Number(offset[2]) * 60 + Number(offset[3] ?? "0"));
			}
		}
	}
	return { hours, minutes, seconds, hasSeconds, timezoneLabel, offsetMinutes };
}

/** date + time 解析成可比较的 UTC 时间戳（毫秒） */
export function getChangelogTimestamp(entry: ChangelogEntry): number {
	const { date, time } = entry.data;
	const parsed = parseChangelogTime(time);
	const localGuess = Date.UTC(
		date.getUTCFullYear(),
		date.getUTCMonth(),
		date.getUTCDate(),
		parsed?.hours ?? 0,
		parsed?.minutes ?? 0,
		parsed?.seconds ?? 0,
	);
	if (parsed && parsed.offsetMinutes !== null) {
		return localGuess - parsed.offsetMinutes * 60000;
	}
	return localWallTimeToUtcMs(localGuess, siteConfig.timezone?.trim() ?? "");
}

/** 展示用日期：YYYY-MM-DD */
export function formatChangelogDate(date: Date): string {
	return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** 展示用时间：按书写格式规整，保留显式时区后缀 */
export function formatChangelogTime(time: string | undefined): string {
	const parsed = parseChangelogTime(time);
	if (!parsed) return time?.trim() ?? "";
	const base = `${pad2(parsed.hours)}:${pad2(parsed.minutes)}${
		parsed.hasSeconds ? `:${pad2(parsed.seconds)}` : ""
	}`;
	return `${base}${parsed.timezoneLabel}`;
}

/** 标题缺省时回退为日期 */
export function getChangelogTitle(entry: ChangelogEntry): string {
	const title = entry.data.title?.trim();
	if (title) return title;
	return formatChangelogDate(entry.data.date);
}

/** 比较两条更新记录：置顶优先，其次时间新的在前 */
export function compareChangelogEntries(
	a: ChangelogEntry,
	b: ChangelogEntry,
): number {
	if (a.data.pinned !== b.data.pinned) return a.data.pinned ? -1 : 1;
	const diff = getChangelogTimestamp(b) - getChangelogTimestamp(a);
	if (diff !== 0) return diff;
	return a.id.localeCompare(b.id);
}

/** 更新记录（逻辑）URL，slug 为翻译组键或 entry.id */
export function getChangelogUrl(slug: string): string {
	return url(`/changelog/${slug}/`);
}

/* ----------------------------- 列表 / 路由数据 ----------------------------- */

/** 所有语言版本条目（路由生成用），已完成语言收集 */
export async function getAllSortedChangelogEntries(): Promise<
	ChangelogEntry[]
> {
	await ensureChangelogLanguages();
	const all = await getCollection("changelog", isPublicChangelog);
	applyChangelogLanguages(all);
	return [...all].sort(compareChangelogEntries);
}

/** 列表用：同一翻译组只保留一个代表条目（默认语言优先） */
export async function getSortedChangelogEntries(): Promise<ChangelogEntry[]> {
	const all = await getAllSortedChangelogEntries();
	const representatives: ChangelogEntry[] = [];
	for (const members of groupChangelogByTranslation(all).values()) {
		const representative = pickChangelogRepresentative(members);
		if (representative) representatives.push(representative);
	}
	return representatives.sort(compareChangelogEntries);
}

/** 供 lang-index 使用：每个翻译组的语言版本路径 */
export async function getChangelogLanguageGroups(): Promise<
	ChangelogLangGroup[]
> {
	const entries = await getCollection("changelog", isPublicChangelog);
	assertNoMixedIndexAndLangVersions(entries);
	return buildEntryLangGroups(entries);
}
