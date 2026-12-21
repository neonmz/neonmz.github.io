/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/parse.ts —— 清单文本的严格解析与序列化（纯函数，无内部状态）
 *
 * 行格式：  <file>[ <hash>[,<pragma>[,<pragma>...]]]
 *   - 分隔符取【最后一个】空白串，因此文件名可以包含空格
 *   - hash 可省略：裸 `<file>` 与 `<file> 0` 等价，都是无 hash 条目
 *   - hash 之后以逗号分隔的是 pragma（为未来扩展预留）
 *   已实现：nocache / permanent / ttl=<秒> / status=<码> / noprefetch /
 *           group=<名> / grouptrigger（别名 group-trigger）/ manifest[=<scope>]
 *   - group 仅对 noprefetch 条目生效：组内任一项被请求后，后台补齐其余成员
 *   - manifest 标记该文件本身是一份清单，解析后会被动态注册为清单源
 *   - `#` 开头的行默认是注释，但 `#meta ...` 是元信息指令，影响其下方条目的解析：
 *       #meta mode=host|url          （也接受 mode=1|2、root-mode、base-mode）
 *       #meta base=<url-or-path>     （也接受 root=、base=）
 *       #meta reset                  （恢复默认：host 模式、无自定义 base）
 *     - host 模式（默认，模式 1）：条目按「本站 host + 绝对 URI」解析：/x 与 x
 *       都落在 host 根目录下，条目本身是完整 URL 时原样保留；
 *     - url 模式（模式 2）：条目相对 base（缺省为清单自身 URL 所在目录）拼接，
 *       以 / 开头的条目同样去掉前导斜杠相对 base 拼接，不会重置到 host 根；
 *       条目本身是完整 URL（带协议或 // 开头）时原样保留。
 *   - 元信息只对下方条目生效，可在清单中途重复出现切换 base / 模式。
 * ========================================================================== */

import type { Manifest, ManifestMetaMode, Pragmas } from "../config";
import { canonicalUrl, manifestPathOf, sw } from "../core";

export const EMPTY_PRAGMAS: Pragmas = {
	nocache: false,
	noprefetch: false,
	permanent: false,
	ttl: null,
	status: null,
	group: null,
	groupTrigger: false,
	manifest: false,
	manifestScope: null,
	metaMode: null,
	metaBase: null,
};

/** 行 → [file, hashAndPragmas?]；分隔符是最后一个空白串，故文件名可含空格 */
const LINE_RE = /^(.*?)(?:\s+(\S+))?$/;

/** 元信息状态：作用于清单中其后出现的条目 */
interface ManifestMeta {
	mode: "host" | "url";
	/** 自定义 base（绝对 URL 或相对路径）；null = 使用清单自身 URL */
	base: string | null;
}

const FULL_URL_RE = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;

function parseMetaLine(line: string, meta: ManifestMeta): void {
	const raw = line.replace(/^#meta(?:\s+|$)/i, "").trim();
	if (!raw) return;
	for (const token of raw.split(/\s+/)) {
		const eq = token.indexOf("=");
		const key = (eq < 0 ? token : token.slice(0, eq)).trim().toLowerCase();
		const val = eq < 0 ? "" : token.slice(eq + 1).trim();
		switch (key) {
			case "reset":
				meta.mode = "host";
				meta.base = null;
				break;
			case "meta-mode":
			case "root-mode":
			case "base-mode":
			case "mode": {
				const v = val.toLowerCase();
				if (v === "1" || v === "host") meta.mode = "host";
				else if (v === "2" || v === "url") meta.mode = "url";
				break;
			}
			case "meta-base":
			case "root":
			case "base":
				meta.base = val || null;
				break;
			default:
				break;
		}
	}
}

/** 把清单条目的 uri 按当前 meta 解析成规范绝对 URL */
function resolveEntryUrl(
	file: string,
	manifestUrl: string,
	meta: ManifestMeta,
): string {
	const raw = file.trim();
	// 条目自身可以是完整 URL：始终按绝对地址处理，不参与 base 拼接
	if (FULL_URL_RE.test(raw)) return canonicalUrl(raw, manifestUrl);
	const baseRaw = meta.base || manifestUrl;
	let baseUrl: URL;
	try {
		baseUrl = new URL(baseRaw, manifestUrl);
	} catch {
		baseUrl = new URL(manifestUrl);
	}
	if (meta.mode === "url") {
		// 自定义 base 视为目录前缀；缺省则取清单自身 URL 所在目录
		const dir = new URL(baseUrl.href);
		if (meta.base) {
			if (!dir.pathname.endsWith("/")) dir.pathname += "/";
		} else if (!dir.pathname.endsWith("/")) {
			const cut = dir.pathname.lastIndexOf("/");
			dir.pathname = cut >= 0 ? dir.pathname.slice(0, cut + 1) : "/";
		}
		dir.search = "";
		dir.hash = "";
		return canonicalUrl(raw.replace(/^\/+/, ""), dir.href);
	}
	// host 模式：相对 host 根解析，/ 开头即 host 根下的绝对 URI
	const root = `${baseUrl.origin}/`;
	return canonicalUrl(raw.replace(/^\/+/, ""), root);
}

function parsePragmas(parts: string[]): Pragmas {
	const p: Pragmas = { ...EMPTY_PRAGMAS };
	for (let i = 1; i < parts.length; i++) {
		const raw = parts[i].trim();
		if (!raw) continue;
		const eq = raw.indexOf("=");
		const key = (eq < 0 ? raw : raw.slice(0, eq)).trim().toLowerCase();
		const val = eq < 0 ? "" : raw.slice(eq + 1).trim();
		switch (key) {
			case "nocache":
				p.nocache = true;
				break;
			case "noprefetch":
			case "no-prefetch":
				p.noprefetch = true;
				break;
			case "permanent":
				p.permanent = true;
				break;
			case "ttl": {
				const n = Number(val);
				if (Number.isFinite(n) && n > 0) p.ttl = n;
				break;
			}
			case "status": {
				const n = Number(val);
				if (Number.isInteger(n) && n >= 100 && n <= 599) p.status = n;
				break;
			}
			case "group":
				// 组名不含逗号（逗号是 pragma 分隔符）；空值视同未指定
				if (val) p.group = val;
				break;
			case "grouptrigger":
			case "group-trigger":
				// 组触发标志：只有带此标志的成员才触发整组补齐（组内存在任一
				// 带标志成员时生效；全组都没标则仍是任意成员可触发）
				p.groupTrigger = true;
				break;
			case "manifest":
				// 该条目指向的文件本身是一份清单，解析后动态注册为清单源；
				// `manifest=<scope>` 可指定该清单的 scope（默认 "/"）
				p.manifest = true;
				if (val) p.manifestScope = val;
				break;
			case "meta-mode":
			case "manifest-mode":
			case "root-mode":
			case "mode":
				if (val) {
					const v = val.toLowerCase();
					if (v === "url" || v === "2") p.metaMode = "url";
					else if (v === "host" || v === "1") p.metaMode = "host";
				}
				break;
			case "meta-base":
			case "manifest-base":
			case "root":
			case "base":
				p.metaBase = val || null;
				break;
			default:
				// 未知 pragma：忽略，保证未来向前兼容
				break;
		}
	}
	// group 只对 noprefetch 条目生效 —— 普通条目本就随 install 全量预下载，
	// 再挂一个 group 只会造成语义歧义，这里统一丢弃。
	if (!p.noprefetch) p.group = null;
	// grouptrigger 依附于 group 存在，没有 group 时无意义
	if (!p.group) p.groupTrigger = false;
	return p;
}

/**
 * 严格按 "<file> <hash>[,pragma...]" 解析。
 * file 会经 canonicalUrl 做正确的 URL 转义，防止与请求 URL 对不上（mismatch）。
 * 跨源 URL 原样保留（key = 完整 href），供外部资源清单使用。
 *
 * hash 占位符：外部资源（跨源 URL）没有内容哈希，省略 hash、`0`、空串或
 * 直接以分隔符开头（`,pragma...`）都视为「无 hash」—— 存成空串，diff 永远不变，
 * 更新完全靠条目自身的 ttl= 再校验；这类条目同时强制 noprefetch
 * （跨源拉取可能没有 CORS 头，预下载注定失败还会反复重试），只做
 * 「登记 + 请求时按需缓存」。
 */
/** 父清单 pragma 传给子清单的初始 meta（未指定的字段留 undefined） */
export interface ManifestMetaInit {
	mode?: ManifestMetaMode | null;
	base?: string | null;
}

export function parseManifest(
	text: string,
	manifestUrl: string = sw.location.href,
	metaInit: ManifestMetaInit = {},
): Manifest {
	const out: Manifest = Object.create(null);
	const meta: ManifestMeta = {
		mode: metaInit.mode ?? "host",
		base: metaInit.base ?? null,
	};
	for (const rawLine of String(text).split("\n")) {
		const line = rawLine.trim();
		if (!line) continue;
		// 元信息指令：`#meta ...`，影响其下方条目
		if (/^#meta(?:\s|$)/i.test(line)) {
			parseMetaLine(line, meta);
			continue;
		}
		if (line.startsWith("#")) continue;
		const m = LINE_RE.exec(line);
		if (!m) continue;
		const file = m[1];
		const rest = m[2] ?? "";
		const parts = rest.split(",");
		const rawHash = parts[0].trim();
		const hash = !rawHash || rawHash === "0" ? "" : rawHash;
		const pragmas = parsePragmas(parts);
		if (!hash) pragmas.noprefetch = true;
		// 关键：两侧用同一套归一化，消除「字面空格 vs %20」「%2f vs %2F」
		const key = manifestPathOf(resolveEntryUrl(file, manifestUrl, meta));
		out[key] = { hash, pragmas };
	}
	return out;
}

/** 反向序列化（用于写回 / 调试）；空 hash 用占位符 `0` 写出，保证可回读 */
export function serializeManifest(m: Manifest): string {
	const lines: string[] = [];
	for (const k of Object.keys(m)) {
		const e = m[k];
		const bits = [e.hash || "0"];
		if (e.pragmas.nocache) bits.push("nocache");
		if (e.pragmas.noprefetch) bits.push("noprefetch");
		if (e.pragmas.permanent) bits.push("permanent");
		if (e.pragmas.manifest)
			bits.push(
				e.pragmas.manifestScope
					? `manifest=${e.pragmas.manifestScope}`
					: "manifest",
			);
		if (e.pragmas.metaMode) bits.push(`meta-mode=${e.pragmas.metaMode}`);
		if (e.pragmas.metaBase) bits.push(`meta-base=${e.pragmas.metaBase}`);
		if (e.pragmas.ttl != null) bits.push(`ttl=${e.pragmas.ttl}`);
		if (e.pragmas.status != null) bits.push(`status=${e.pragmas.status}`);
		// group 只对 noprefetch 条目有意义，序列化时同样只在 noprefetch 下输出
		if (e.pragmas.group && e.pragmas.noprefetch) {
			bits.push(`group=${e.pragmas.group}`);
			if (e.pragmas.groupTrigger) bits.push("grouptrigger");
		}
		lines.push(`${k} ${bits.join(",")}`);
	}
	return lines.join("\n");
}
