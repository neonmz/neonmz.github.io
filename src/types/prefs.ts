/**
 * 控制面板 / Service Worker 共享的运行时偏好。
 *
 * 这里的默认值与 src/sw/config.ts 里的构建期常量保持一致：
 *   prefetchOnInstall      ← PRECACHE_ALL_ON_INSTALL
 *   groupPrefetch          ← GROUP_PREFETCH_ENABLED
 *   memoryCache            ← MEMORY_ENABLED
 *   cacheOutsideManifest   ← CACHE_OUTSIDE_MANIFEST
 *   offlineFallback        ← NAV_FALLBACK_OFFLINE
 *   imageCacheMinutes      ← OPAQUE_TTL_MS
 *   imageBackgroundRefresh ← OPAQUE_STALE_WHILE_REVALIDATE
 * 修改任意一侧时请同步另一侧，否则面板展示的「默认值」会和 SW 实际行为不一致。
 */

export interface SwPrefs {
	/** 安装 SW 时全量预缓存清单（关掉后只做后台增量） */
	prefetchOnInstall: boolean;
	/** 同 group 资源联动预取（清单里 group= pragma） */
	groupPrefetch: boolean;
	/** 允许后台自动检查更新（导航触发 + 页面定时轮询） */
	backgroundSync: boolean;
	/** 内存二级缓存（命中不走磁盘 IO） */
	memoryCache: boolean;
	/** 清单外的同源静态资源按需写缓存 */
	cacheOutsideManifest: boolean;
	/** 离线时导航回落首页，避免白屏 */
	offlineFallback: boolean;
	/** 跨源图片（no-cors）缓存时长，单位分钟 */
	imageCacheMinutes: number;
	/** 跨源图片过期后先返回旧图、再后台更新 */
	imageBackgroundRefresh: boolean;
	/** 拦截所有第三方（跨源）资源，返回占位符以保护隐私 */
	blockThirdParty: boolean;
	/** 已启用的第三方白名单条目（host / *.domain / origin / 完整 URL） */
	thirdPartyAllow: string[];
	/** 用户手动录入的白名单条目（未启用时也保留在列表里） */
	thirdPartyCustom: string[];
}

export const DEFAULT_SW_PREFS: SwPrefs = {
	prefetchOnInstall: true,
	groupPrefetch: true,
	backgroundSync: true,
	memoryCache: true,
	cacheOutsideManifest: true,
	offlineFallback: true,
	imageCacheMinutes: 10,
	imageBackgroundRefresh: true,
	blockThirdParty: false,
	thirdPartyAllow: [],
	thirdPartyCustom: [],
};

/** 面板里可选的图片缓存时长（分钟） */
export const IMAGE_TTL_OPTIONS: number[] = [10, 30, 60, 360, 1440, 10080];

const SW_BOOL_KEYS = [
	"prefetchOnInstall",
	"groupPrefetch",
	"backgroundSync",
	"memoryCache",
	"cacheOutsideManifest",
	"offlineFallback",
	"imageBackgroundRefresh",
	"blockThirdParty",
] as const;

/** 只接受类型正确的字段，数值做范围收敛；未知字段一律丢弃 */
export function sanitizeSwPrefs(raw: unknown): Partial<SwPrefs> {
	const out: Partial<SwPrefs> = {};
	if (!raw || typeof raw !== "object") return out;
	const r = raw as Record<string, unknown>;
	for (const key of SW_BOOL_KEYS) {
		const v = r[key];
		if (typeof v === "boolean") out[key] = v;
	}
	const minutes = Number(r.imageCacheMinutes);
	if (Number.isFinite(minutes)) {
		out.imageCacheMinutes = Math.min(10080, Math.max(1, Math.round(minutes)));
	}
	for (const key of ["thirdPartyAllow", "thirdPartyCustom"] as const) {
		const list = r[key];
		if (!Array.isArray(list)) continue;
		const outList: string[] = [];
		for (const item of list) {
			if (typeof item !== "string") continue;
			// 完整 URL 的 path / query 区分大小写，不能整体转小写
			const value = normalizeThirdPartyEntry(item) ?? item.trim().toLowerCase();
			if (!value || outList.includes(value)) continue;
			outList.push(value);
			if (outList.length >= 200) break;
		}
		out[key] = outList;
	}
	return out;
}

/** URL 条目的规范化：去 hash / 凭据；根路径且无 query 时只保留 origin */
function normalizeEntryUrl(raw: string): string | null {
	try {
		const u = new URL(raw);
		if (u.protocol !== "http:" && u.protocol !== "https:") return null;
		if (u.username || u.password) return null;
		u.hash = "";
		if (u.pathname === "/" && !u.search) return u.origin;
		return u.href;
	} catch {
		return null;
	}
}

/** host / *.domain 条目的规范化（统一小写、去掉端口） */
function normalizeHostEntry(raw: string): string | null {
	const host = raw.trim().toLowerCase().replace(/:\d+$/, "");
	if (host.startsWith("*.")) {
		const rest = host.slice(2);
		return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(
			rest,
		)
			? host
			: null;
	}
	return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(
		host,
	)
		? host
		: /^localhost$/.test(host)
			? host
			: null;
}

/**
 * 判断一条白名单条目是否匹配某个 URL：
 *   - host（example.com）：任意协议 / 路径，仅比较 hostname
 *   - 通配符（*.example.com）：匹配子域名
 *   - origin（https://example.com）：同源全部路径
 *   - 完整 URL（https://example.com/a.png?x=1）：精确匹配 origin + pathname + query（忽略 hash）
 */
export function thirdPartyEntryMatches(entry: string, url: URL): boolean {
	const value = String(entry || "").trim();
	if (!value) return false;
	if (/^[a-z][a-z\d+.-]*:\/\//i.test(value)) {
		let u: URL;
		try {
			u = new URL(value);
		} catch {
			return false;
		}
		if (url.origin !== u.origin) return false;
		if (u.pathname === "/" && !u.search) return true;
		const target = new URL(url.href);
		target.hash = "";
		return target.href === u.href;
	}
	const host = value.toLowerCase().replace(/:\d+$/, "");
	if (host.startsWith("*.")) {
		return url.hostname.toLowerCase().endsWith(host.slice(1));
	}
	return url.hostname.toLowerCase() === host;
}

/** 校验并规范化手动输入的白名单条目；无效返回 null */
export function normalizeThirdPartyEntry(raw: unknown): string | null {
	const text = String(raw ?? "").trim();
	if (!text || /\s/.test(text)) return null;
	if (/^[a-z][a-z\d+.-]*:\/\//i.test(text)) return normalizeEntryUrl(text);
	return normalizeHostEntry(text);
}
