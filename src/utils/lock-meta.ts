/* ==========================================================================
 * lock-meta.ts —— 加密条目的 magic meta 密码规则（构建脚本 / Astro / remark 共用）
 *
 * 真实密码仍写在 `password` 字段；magic meta 使用独立字段避免与真实密码冲突：
 *   - 文章/更新日志 frontmatter：`passwordMeta: random | inherit`
 *   - `::resource` 指令属性：`password-meta="random | inherit"`
 *
 *   random  —— 构建时由脚本生成随机密码（仅存于本地构建清单，不进入产物，
 *              后端接收通道建立前等同于密码学锁死，属预期行为）。
 *   inherit —— 多语言 bundle 中其他语言版本继承同一翻译组锚点的密码
 *              （锚点 = 写了真实 password 或 passwordMeta: random 的版本）。
 *
 * 本文件不依赖 Astro / DOM / Node API，可被脚本与浏览器侧安全导入。
 * ========================================================================== */

export type PasswordMetaMode = "random" | "inherit";

export const PASSWORD_META_FIELD: string = "passwordMeta";
export const PASSWORD_META_ATTR: string = "password-meta";

/** 仅用于标记「密码由构建时随机生成」，不能作为真实密码输入 */
export const RANDOM_PASSWORD_SENTINEL: string =
	"\u0000neon:random-password\u0000";

/** 解析 magic meta 密码值；空值返回 null，未知值抛错 */
export function readPasswordMeta(raw: unknown): PasswordMetaMode | null {
	if (raw == null) return null;
	const value = String(raw).trim().toLowerCase();
	if (!value) return null;
	if (value === "random" || value === "inherit") return value;
	throw new Error(
		`[lock-meta] 未知的 passwordMeta 值 "${String(raw)}"（可用：random / inherit）`,
	);
}

/** 是否是非 none 的加密算法名 */
export function isLockedAlgorithmValue(algorithm: unknown): boolean {
	if (typeof algorithm !== "string") return false;
	const value = algorithm.trim();
	return value.length > 0 && value.toLowerCase() !== "none";
}

export interface LockDataLike {
	algorithm?: string;
	password?: string;
	passwordMeta?: string;
	translationKey?: string;
	lang?: string;
	draft?: boolean;
}

export interface LockEntryLike {
	id: string;
	data: LockDataLike;
}

export type LockKind = "explicit" | "random" | "inherit";

export interface ResolvedLockState {
	/** 密码来源：真实密码 / 随机生成 / 继承翻译组锚点 */
	kind: LockKind;
	/** 生效的加密算法 */
	algorithm: string;
	/**
	 * 生效密码：真实密码字符串；随机或继承 random 时为
	 * RANDOM_PASSWORD_SENTINEL（构建清单写入时才替换成实际随机密码）。
	 */
	password: string;
	/** 条目自身声明的 magic meta（没有则为 null） */
	declaredMeta: PasswordMetaMode | null;
	/** 所属翻译组键（多语言 bundle 共用） */
	groupKey: string;
	/** inherit 时的锚点条目 id；其它情况为 null */
	anchorId: string | null;
}

/** 单条数据是否声明为加密条目（不做分组 / 继承解析） */
export function isLockedDeclared(data: LockDataLike | null | undefined): boolean {
	if (!data) return false;
	const meta = readPasswordMeta(data.passwordMeta);
	const password =
		typeof data.password === "string" ? data.password : "";
	if (password && meta) {
		throw new Error(
			"[lock-meta] 不能同时设置 password 与 passwordMeta；请二选一",
		);
	}
	if (meta) return true;
	return isLockedAlgorithmValue(data.algorithm) && password.length > 0;
}

const LANG_SEGMENT = /^[a-z]{2,3}(?:[-_](?:[a-z]{2,3}|\d{3}))?$/i;

/** 与 entry-i18n.splitEntryId 保持一致的轻量实现（无别名 / Astro 依赖） */
export function splitLockEntryId(id: string): { key: string; lang: string } {
	const segments = String(id).split("/").filter(Boolean);
	if (!segments.length) return { key: id, lang: "" };
	const last = segments[segments.length - 1] as string;
	if (segments.length > 1 && LANG_SEGMENT.test(last)) {
		return { key: segments.slice(0, -1).join("/"), lang: last };
	}
	return { key: id, lang: "" };
}

export function lockGroupKeyOf(entry: LockEntryLike): string {
	const explicit = entry.data.translationKey?.trim();
	if (explicit) return explicit;
	return splitLockEntryId(entry.id).key;
}

export function lockLangOf(entry: LockEntryLike): string {
	const declared = entry.data.lang?.trim();
	if (declared) return declared;
	return splitLockEntryId(entry.id).lang;
}

/**
 * 解析一批条目：返回 id → 生效加密状态（只包含加密条目）。
 * 会在以下情况抛错（构建期尽早失败）：
 *   - passwordMeta 值非法，或同时写了 password 与 passwordMeta；
 *   - passwordMeta: inherit 所属翻译组没有锚点；
 *   - 需要 inherit 的翻译组里锚点存在多个不同密码（random 与真实密码混用也算冲突）。
 */
export function resolveLockedEntries(
	entries: readonly LockEntryLike[],
): Map<string, ResolvedLockState> {
	const groups = new Map<string, LockEntryLike[]>();
	for (const entry of entries) {
		const key = lockGroupKeyOf(entry);
		const list = groups.get(key);
		if (list) list.push(entry);
		else groups.set(key, [entry]);
	}
	const out = new Map<string, ResolvedLockState>();
	for (const [groupKey, members] of groups) {
		const parsed = members.map((entry) => {
			const meta = readPasswordMeta(entry.data.passwordMeta);
			const password =
				typeof entry.data.password === "string" ? entry.data.password : "";
			if (password && meta) {
				throw new Error(
					`[lock-meta] 条目 "${entry.id}" 不能同时设置 password 与 passwordMeta；请二选一`,
				);
			}
			const algorithm = isLockedAlgorithmValue(entry.data.algorithm)
				? String(entry.data.algorithm).trim()
				: "";
			let kind: LockKind | null = null;
			if (meta === "random") kind = "random";
			else if (meta === "inherit") kind = "inherit";
			else if (algorithm && password.length > 0) kind = "explicit";
			return { entry, meta, password, algorithm, kind };
		});
		const candidates = parsed.filter(
			(
				item,
			): item is (typeof parsed)[number] & { kind: LockKind } =>
				item.kind !== null,
		);
		if (!candidates.length) continue;
		const anchors = candidates.filter((item) => item.kind !== "inherit");
		const hasInherit = candidates.some((item) => item.kind === "inherit");
		if (hasInherit) {
			if (!anchors.length) {
				throw new Error(
					`[lock-meta] 翻译组 "${groupKey}" 使用了 passwordMeta: inherit，但组内没有写真实密码或 random 的条目`,
				);
			}
			const passwords = new Set(
				anchors.map((item) =>
					item.kind === "random"
						? RANDOM_PASSWORD_SENTINEL
						: item.password,
				),
			);
			if (passwords.size > 1) {
				throw new Error(
					`[lock-meta] 翻译组 "${groupKey}" 存在多个不同密码，passwordMeta: inherit 无法确定继承目标`,
				);
			}
		}
		const anchor = anchors[0] ?? null;
		for (const item of candidates) {
			const algorithm =
				item.algorithm || anchor?.algorithm || "aes-256-gcm";
			if (item.kind === "inherit" && anchor) {
				const anchorRandom = anchor.kind === "random";
				out.set(item.entry.id, {
					kind: "inherit",
					algorithm,
					password: anchorRandom
						? RANDOM_PASSWORD_SENTINEL
						: anchor.password,
					declaredMeta: "inherit",
					groupKey,
					anchorId: anchor.entry.id,
				});
			} else if (item.kind === "random") {
				out.set(item.entry.id, {
					kind: "random",
					algorithm,
					password: RANDOM_PASSWORD_SENTINEL,
					declaredMeta: "random",
					groupKey,
					anchorId: null,
				});
			} else {
				out.set(item.entry.id, {
					kind: "explicit",
					algorithm,
					password: item.password,
					declaredMeta: null,
					groupKey,
					anchorId: null,
				});
			}
		}
	}
	return out;
}

/** 生成构建期随机密码（仅用于 random 条目/资源） */
export function generateRandomPassword(randomBytes: (size: number) => Uint8Array): string {
	const bytes = randomBytes(32);
	let binary = "";
	for (let i = 0; i < bytes.length; i++)
		binary += String.fromCharCode(bytes[i] as number);
	const b64 = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
	return `rnd_${b64}`;
}
