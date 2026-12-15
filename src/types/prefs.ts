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
	return out;
}
