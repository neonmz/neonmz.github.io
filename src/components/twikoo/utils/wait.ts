/**
 * 评论区首屏懒加载门控：等待目标元素接近视口后再发起评论请求。
 *
 * 以「等待可见」的 Promise 形式提供给组件显式调用，不侵入底层请求函数；
 * 因此 HTTP 与云开发通道都能统一受控。单页应用换页时新等待会取消上一个观察，
 * 避免 Swup 替换 DOM 后遗留 IntersectionObserver。
 */

/** 可见性等待句柄 */
export interface VisibleWait {
	/** 进入视口时 resolve(true)，被取消时 resolve(false) */
	promise: Promise<boolean>;
	/** 取消观察（组件卸载 / 被新的等待接管） */
	cancel(): void;
}

/** 当前活跃的等待（同一时间只保留最新评论区的观察） */
let activeWait: VisibleWait | null = null;

/**
 * 等待目标元素进入视口（可提前 rootMargin 触发）。
 * @param target 被观察元素；缺失或环境不支持时立即放行
 * @param rootMargin 视口提前量（默认 `"100px 0px"`）
 * @returns 可取消的等待句柄
 */
export function waitForVisible(
	target: Element | null,
	rootMargin = "100px 0px",
): VisibleWait {
	activeWait?.cancel();

	if (!target || typeof IntersectionObserver === "undefined") {
		const immediate: VisibleWait = {
			promise: Promise.resolve(true),
			cancel: () => {},
		};
		activeWait = immediate;
		return immediate;
	}

	let observer: IntersectionObserver | null = null;
	let settled = false;
	let resolvePromise: (visible: boolean) => void = () => {};
	let wait: VisibleWait;

	const promise = new Promise<boolean>((resolve) => {
		resolvePromise = resolve;
	});

	/**
	 * 结束等待并清理观察。
	 * @param visible 是否进入视口
	 */
	const finish = (visible: boolean): void => {
		if (settled) return;
		settled = true;
		observer?.disconnect();
		observer = null;
		if (activeWait === wait) activeWait = null;
		resolvePromise(visible);
	};

	wait = {
		promise,
		cancel: () => finish(false),
	};

	observer = new IntersectionObserver(
		(entries) => {
			if (entries.some((entry) => entry.isIntersecting)) finish(true);
		},
		{ rootMargin },
	);
	activeWait = wait;
	observer.observe(target);
	return wait;
}
