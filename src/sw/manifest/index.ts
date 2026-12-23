/// <reference lib="webworker" />
/* ==========================================================================
 * manifest/index.ts —— 清单模块门面：对外导出保持不变，消费方 import 路径不变
 *
 * 拆分后的模块地图：
 *   lookup.ts   —— 就位保障、目录 URL 规范化、按 scope 判定空桶
 *   download.ts —— 有界并发批量下载与缓存写入
 *   group.ts    —— group 联动预取（后台额度）
 *   refresh.ts  —— 单桶刷新与 on-request scope 条件触发刷新
 *   sync.ts     —— 同步编排、动态清单发现、缓存 diff 与批量预下载
 *   fill.ts     —— 缓存补漏与内存 LRU 预热
 *   shared.ts   —— 上述模块共用的纯工具（scope 匹配、桶比较、缓存扫描/失效）
 *   parse.ts / store.ts / registry.ts / graveyard.ts —— 底层协议与存储
 *
 * 行格式与多清单语义见 ./parse.ts；分桶存储与记账见 ./store.ts；
 * 旧资源宽限期见 ./graveyard.ts。
 *
 * 多清单模式（config.MANIFEST_URLS）：
 *   每项可为字符串（= 主清单，scope "/"）或
 *   { url, scope, primary, update, interval, ttl } 描述对象。
 *   - 主清单（primary）：每次同步 all-or-nothing 拉取，任一失败整体失败
 *   - 非主清单按 update 模式独立刷新：
 *       always     —— 每次同步都拉（失败不阻塞主清单）
 *       periodic   —— 距上次拉取超过 interval 后随同步拉
 *       on-request —— scope 内有请求到达且 ttl 超时 → 后台拉取（不随 sync，不等它）
 *       on-primary —— 主清单发生更新且 ttl 超时 → 随同步拉
 *   - 容器托管：清单文件被其它清单以真实 hash 登记 → 自身 update 配置失效，
 *     刷新由容器清单的 hash 变化驱动（重拉本体 + 内部更新检查）
 *   - 合并语义：按数组顺序合并各清单的条目桶，后者覆盖前者同名 key；
 *     每份清单的条目独立存储（bucket），刷新互不干扰。
 *   - manifestOnly 的 404 判定按 scope 独立：覆盖某路径的清单没全部下载过
 *     → 该路径放行回源（相当于 excludePath），已就绪的 scope 不受影响。
 * ========================================================================== */

export type { DownloadOpts, DownloadResult } from "./download";
export { downloadIntoCache } from "./download";
export { fillMissing, warmMemory } from "./fill";
export { prefetchGroup, triggerGroupPrefetch } from "./group";
export type { LookupResult } from "./lookup";
export {
	directoryCandidates,
	ensureManifest,
	ensureManifestNonBlocking,
	entryFor,
	entryForUrl,
	isManifestReady,
	manifestLookup,
} from "./lookup";
export { triggerScopeRefresh } from "./refresh";
export { isEntryFile } from "./shared";
export { doSync, sync, syncManifestOnly } from "./sync";

/* ---------------- 门面 re-export：消费方 import 路径保持不变 ---------------- */

export { isDeferredRemoved } from "./graveyard";
export { EMPTY_PRAGMAS, parseManifest, serializeManifest } from "./parse";
export { getManifestSpecs } from "./registry";
export {
	clearSatisfied,
	loadStoredManifest,
	noteSatisfied,
	onManifestChange,
} from "./store";
