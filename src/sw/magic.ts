/// <reference lib="webworker" />
/* ==========================================================================
 * magic.ts —— /_sw/<cmd> 调试命令路径（magic URL）
 *
 * 用途：缓存 / SW 状态出问题时，直接在地址栏输入命令路径自救。
 * 纯调试入口，主站不放任何链接；页面 JS 挂掉、控制面板打不开时也能用
 * （命令在 SW 内执行，不依赖页面存活）。
 *
 * 设计（防滥用是重点：站点评论区可由访客写入任意 markdown / img 元素）：
 *  - sw.ts 的 fetch 入口在 routing / 清单 404 / 缓存逻辑之前接管 /_sw/*，
 *    因此清单损坏、缓存损坏时命令仍然可达；
 *  - 门 ①仅导航请求：评论区 ![](/_sw/clear) 产生的 <img> 请求无论是 no-cors
 *    还是带 crossorigin 的 cors、swup / 控制台的 fetch()（destination=empty），
 *    一律放行走正常流程（404），不可能触发命令 —— 否则「看一条评论就自动清缓存」；
 *  - 门 ②跨源 referrer（外站链接 / 跳转）拒绝；
 *  - 门 ③破坏性命令只认「地址栏直输 / 书签」：导航请求的 referrerPolicy 是
 *    发起页的策略 —— 本站页面是 same-origin、评论区 noreferrer 链接是
 *    no-referrer、外站页面带跨源 referer —— 都不是浏览器默认值；只有手输
 *    URL / 书签是默认策略（strict-origin-when-cross-origin）且无 referrer。
 *    （sec-fetch-* 头在 SW 的 fetch 事件 Request 里不可见，不能用。）
 *  - CONFIRM_REQUIRED（默认关）开启时，破坏性命令先出确认页，由页面 JS 通过
 *    postMessage(sw:magic) 执行 —— 评论无法注入脚本，伪造不了；URL 参数
 *    ?confirm=1 永远不直接执行破坏性命令；
 *  - 命令实现复用 prefs.ts / maintenance.ts 的既有逻辑，不另起炉灶；
 *  - 响应一律 no-store，绝不进入任何缓存。
 * ========================================================================== */

import { getCache, memStats, ORIGIN, sw } from "./core";
import { currentLang } from "./lang";
import { clearAllCaches } from "./maintenance";
import { fillMissing, loadStoredManifest, sync } from "./manifest";
import { isOnline, netStats, resetOrigin } from "./net";
import { ensurePrefs, prefsSnapshot, resetPrefs } from "./prefs";

/** magic URL 前缀：与 /_hash、/sw.js 同属基础设施命名，dist 不会有该目录 */
export const MAGIC_PREFIX: string = "/_sw";

/** 破坏性命令是否要求确认页；默认关（调试用途，地址栏直输直接执行） */
const CONFIRM_REQUIRED: boolean = false;

/** 执行后自动跳回首页的延时（ms）；0 = 不跳转 */
const REDIRECT_HOME_MS: number = 1500;

interface MagicSpec {
	/** 展示名 */
	name: string;
	/** 帮助页说明 */
	desc: string;
	/** 破坏性命令（只认地址栏直输；CONFIRM_REQUIRED 开启时需确认页） */
	destructive: boolean;
}

const COMMANDS: Record<string, MagicSpec> = {
	status: {
		name: "status",
		desc: "Read-only diagnostics: manifest, cache, net, prefs.",
		destructive: false,
	},
	clear: {
		name: "clear",
		desc: "Wipe content + meta caches + memory LRU, then re-sync. Panel prefs are kept.",
		destructive: true,
	},
	reset: {
		name: "reset",
		desc: "Reset SW runtime prefs to build defaults (deletes the persisted copy).",
		destructive: true,
	},
	"skip-waiting": {
		name: "skip-waiting",
		desc: "Activate a waiting SW version immediately (stuck update).",
		destructive: false,
	},
	"net-reset": {
		name: "net-reset",
		desc: "Clear the 'origin unreachable' flag (when everything 503s).",
		destructive: false,
	},
	sync: {
		name: "sync",
		desc: "Re-sync the manifest and fill missing cache entries.",
		destructive: false,
	},
	unregister: {
		name: "unregister",
		desc: "Nuclear: unregister the SW, wipe ALL caches of this origin, then reload.",
		destructive: true,
	},
};

/** 破坏性命令集合（messages.ts 的 sw:magic 通道只允许执行这些） */
export const MAGIC_DESTRUCTIVE: ReadonlySet<string> = new Set(
	Object.values(COMMANDS)
		.filter((c) => c.destructive)
		.map((c) => c.name),
);

/* ============================ 路径解析 ============================ */

/**
 * 解析 pathname 为 magic 命令名：
 * 返回 null 表示不是 magic 路径；"" 表示裸前缀 /_sw（帮助页）。
 */
export function magicCommandOf(pathname: string): string | null {
	if (pathname === MAGIC_PREFIX || pathname === `${MAGIC_PREFIX}/`) return "";
	if (!pathname.startsWith(`${MAGIC_PREFIX}/`)) return null;
	const cmd = pathname
		.slice(MAGIC_PREFIX.length + 1)
		.replace(/\/+$/, "")
		.toLowerCase();
	return cmd;
}

/* ============================ 命令实现 ============================ */

async function cmdStatus(): Promise<string> {
	await ensurePrefs();
	const manifest = await loadStoredManifest();
	const cache = await getCache();
	const keys = await cache.keys();
	const info = {
		manifestEntries: Object.keys(manifest).length,
		cachedUrls: keys.length,
		memory: memStats(),
		online: isOnline(),
		net: netStats(),
		lang: currentLang(),
		prefs: prefsSnapshot(),
		registration: {
			installing: !!sw.registration.installing,
			waiting: !!sw.registration.waiting,
			active: !!sw.registration.active,
		},
	};
	return `<pre>${esc(JSON.stringify(info, null, 2))}</pre>`;
}

async function cmdClear(): Promise<string> {
	await clearAllCaches();
	return "<p>Caches cleared and manifest re-synced (panel prefs kept).</p>";
}

async function cmdReset(): Promise<string> {
	const p = await resetPrefs();
	return `<p>SW runtime prefs reset to build defaults:</p><pre>${esc(JSON.stringify(p, null, 2))}</pre>`;
}

async function cmdSkipWaiting(): Promise<string> {
	const waiting = sw.registration.waiting;
	if (!waiting) return "<p>No waiting SW version — nothing to activate.</p>";
	waiting.postMessage({ type: "sw:skip-waiting" });
	return "<p>Waiting version activated. Reloading…</p>";
}

async function cmdNetReset(): Promise<string> {
	resetOrigin();
	return `<p>Origin reachability flag reset. Stats:</p><pre>${esc(JSON.stringify(netStats(), null, 2))}</pre>`;
}

async function cmdSync(): Promise<string> {
	await sync({ mode: "background" });
	const { filled } = await fillMissing();
	return `<p>Manifest synced; filled ${filled.length} missing entr${filled.length === 1 ? "y" : "ies"}.</p>`;
}

async function cmdUnregister(): Promise<string> {
	const ok = await sw.registration.unregister();
	const names = await caches.keys();
	// 核弹级恢复：本源下所有缓存全部删除（注册过其它 SW 的源慎用）
	await Promise.all(names.map((n) => caches.delete(n)));
	return `<p>SW unregistered (<code>${String(ok)}</code>); wiped ${names.length} cache(s). Reloading without SW…</p>`;
}

export interface MagicRunResult {
	/** 结果 HTML（SW 生成，可信） */
	html: string;
	/** 是否建议完成后跳回首页 */
	redirectHome: boolean;
}

/**
 * 执行一条 magic 命令，返回结果 HTML。
 * fetch 入口与 sw:magic 消息通道（确认页 postMessage）共用。
 */
export async function runMagicCommand(cmd: string): Promise<MagicRunResult> {
	let html: string;
	let redirectHome = false;
	switch (cmd) {
		case "status":
			html = await cmdStatus();
			break;
		case "clear":
			html = await cmdClear();
			redirectHome = true;
			break;
		case "reset":
			html = await cmdReset();
			redirectHome = true;
			break;
		case "skip-waiting":
			html = await cmdSkipWaiting();
			redirectHome = true;
			break;
		case "net-reset":
			html = await cmdNetReset();
			break;
		case "sync":
			html = await cmdSync();
			break;
		case "unregister":
			html = await cmdUnregister();
			redirectHome = true;
			break;
		default:
			throw new Error(`unknown magic command: ${cmd}`);
	}
	return { html, redirectHome };
}

/* ============================ 页面渲染 ============================ */

function esc(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function page(
	title: string,
	bodyHtml: string,
	opts: { status?: number; redirectHome?: boolean; noReferrer?: boolean } = {},
): Response {
	const redirect = opts.redirectHome
		? `<meta http-equiv="refresh" content="${Math.ceil(REDIRECT_HOME_MS / 1000)}; url=/">` +
			`<script>setTimeout(function(){location.replace("/")},${REDIRECT_HOME_MS})</script>`
		: "";
	const html =
		`<!doctype html><html><head><meta charset="utf-8">` +
		`<meta name="viewport" content="width=device-width,initial-scale=1">` +
		`<meta name="robots" content="noindex">` +
		(opts.noReferrer ? `<meta name="referrer" content="no-referrer">` : "") +
		`${redirect}<title>${esc(title)}</title><style>` +
		":root{color-scheme:light dark}" +
		"body{font:14px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;max-width:44rem;margin:2rem auto;padding:0 1rem}" +
		"h1{font-size:1.1rem;border-bottom:1px solid #8884;padding-bottom:.4rem}" +
		"pre{background:#8881;padding:.75rem;border-radius:.4rem;overflow-x:auto}" +
		"code{background:#8881;padding:.1rem .3rem;border-radius:.2rem}" +
		"button{font:inherit;padding:.3rem 1rem;cursor:pointer}" +
		`</style></head><body><h1>${esc(title)}</h1>${bodyHtml}` +
		`<p><a href="/">← home</a></p></body></html>`;
	return new Response(html, {
		status: opts.status ?? 200,
		headers: {
			"content-type": "text/html; charset=utf-8",
			"cache-control": "no-store",
		},
	});
}

function helpPage(status: number): Response {
	const rows = Object.values(COMMANDS)
		.map(
			(c) =>
				`<tr><td><code>/${c.name}</code></td><td>${esc(c.desc)}</td><td>${
					c.destructive ? "destructive" : "safe"
				}</td></tr>`,
		)
		.join("");
	const body =
		"<p>Magic debug commands are executed by the service worker directly — " +
		"no page JS required. Destructive commands only run when typed into the " +
		"address bar / opened from a bookmark (never from links, images or page " +
		"content)" +
		(CONFIRM_REQUIRED
			? " and require clicking Confirm on an interstitial page"
			: "") +
		". Run <code>/status</code> first to see what state you are in.</p>" +
		`<table><tr><th>command</th><th>effect</th><th>kind</th></tr>${rows}</table>`;
	return page("SW magic commands", body, { status });
}

/**
 * 确认页（CONFIRM_REQUIRED 开启时）：破坏性命令由页面 JS 通过 postMessage
 * 执行，不用链接导航 —— 链接点击的导航过不了入口的 referrerPolicy 门，
 * 而 postMessage 需要页面 JS，评论内容无法伪造。
 */
function confirmPage(cmd: string): Response {
	const cmdArg = JSON.stringify(cmd).replace(/</g, "\\u003c");
	return page(
		`Confirm /${cmd}`,
		`<p>Command <code>/${cmd}</code> is destructive: ${esc(COMMANDS[cmd]?.desc || "")}</p>` +
			`<p><button id="confirm-btn" type="button">Confirm</button> · <a href="/">Cancel</a></p>` +
			`<div id="out"></div>` +
			"<script>" +
			`var out=document.getElementById("out");` +
			`document.getElementById("confirm-btn").addEventListener("click",function(){` +
			"var w=navigator.serviceWorker&&navigator.serviceWorker.controller;" +
			`if(!w){out.textContent="SW is not controlling this page";return;}` +
			`w.postMessage({type:"sw:magic",id:1,cmd:${cmdArg}});` +
			`out.textContent="Running…";` +
			"});" +
			`navigator.serviceWorker.addEventListener("message",function(e){` +
			"var d=e.data||{};" +
			`if(d.type==="sw:magic-result"&&d.id===1){` +
			`out.innerHTML=d.html||("<pre>"+(d.error||"done")+"</pre>");` +
			"}});" +
			"</script>",
		{ noReferrer: true },
	);
}

/* ============================ 入口 ============================ */

/**
 * magic URL 处理入口。调用方（sw.ts）已保证同源 GET 请求。
 *
 * 返回 null 表示不接管（调用方走正常流程 → 清单 404，与普通未知路径无异）。
 *
 * ⚠️ 注意：sec-fetch-* 头在 SW 的 fetch 事件 Request 里不可见（浏览器在网络
 * 栈出站时才追加），无法用 Sec-Fetch-Site 区分导航来源。可用的是 Request 的
 * mode / referrer / referrerPolicy 属性（实测值见各门注释）。
 */
export async function handleMagicUrl(
	req: Request,
	cmd: string,
): Promise<Response | null> {
	// ① 仅导航请求（地址栏直输 / 书签）。评论区 ![](/_sw/clear) 的 <img>
	//    （no-cors 或带 crossorigin 的 cors，destination=image）、swup 的
	//    fetch（mode=cors，destination=empty）、控制台 fetch() —— 一律放行
	//    走正常流程（404），不可能触发命令
	if (req.mode !== "navigate") return null;

	// ② 跨源 referrer（外站链接 / 跳转）拒绝；无 referrer（"" / about:client）放行
	const ref = req.referrer;
	if (ref && ref !== "about:client") {
		try {
			if (new URL(ref).origin !== ORIGIN) return null;
		} catch {
			return null;
		}
	}

	// 裸前缀 / 未知命令 → 帮助页（未知命令用 404 便于发现问题）
	if (cmd === "" || !COMMANDS[cmd]) {
		return helpPage(cmd === "" ? 200 : 404);
	}

	// ③ 破坏性命令只认「地址栏直输 / 书签」：
	//    导航请求的 referrerPolicy 是发起页的策略 ——
	//      本站页面（meta referrer: same-origin）的链接 → "same-origin" 且带 referrer；
	//      评论区 noreferrer 链接 → "no-referrer"（noreferrer 挡不掉 referrer
	//      header 却写进 referrerPolicy，照样可判别）；
	//      外站链接 → 其页面策略（≠ 默认值）或必带（跨源）referer；
	//    只有地址栏直输 / 书签 = 浏览器默认策略 + 无 referrer。
	//    实测（Chrome 159）：手输 policy=strict-origin-when-cross-origin、referrer=""。
	if (COMMANDS[cmd].destructive) {
		if (
			req.referrerPolicy !== "strict-origin-when-cross-origin" ||
			req.referrer
		)
			return null;
		// 可选确认门（默认关）：开启时 URL 永不直接执行，由确认页 postMessage 触发
		if (CONFIRM_REQUIRED) return confirmPage(cmd);
	}

	try {
		const { html, redirectHome } = await runMagicCommand(cmd);
		const res = page(`/_sw/${cmd}`, html, { redirectHome });
		res.headers.set("x-sw-magic", cmd);
		return res;
	} catch (err) {
		return page(
			`/_sw/${cmd} failed`,
			`<pre>${esc(err instanceof Error ? err.stack || err.message : String(err))}</pre>`,
			{ status: 500 },
		);
	}
}
