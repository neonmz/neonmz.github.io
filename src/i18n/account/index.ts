/**
 * 登录 / 账户 / 管理面板的客户端词条。
 *
 * 按语言拆分在 ./<lang>.ts，en 为完整基表（AccountKey 由此推导），
 * 其余语言实现 Partial 表，缺项回落到英文。
 */
import type { SupportedLanguage } from "../client";
import { en } from "./en";
import { es } from "./es";
import { id } from "./id";
import { ja } from "./ja";
import { ko } from "./ko";
import { th } from "./th";
import { tr } from "./tr";
import type { AccountKey } from "./types";
import { vi } from "./vi";
import { zh_CN } from "./zh_CN";
import { zh_HK } from "./zh_HK";
import { zh_TW } from "./zh_TW";

export type { AccountKey } from "./types";

const dict: Record<string, Partial<Record<AccountKey, string>>> = {
	en,
	zh_CN,
	zh_TW,
	zh_HK,
	ja,
	ko,
	es,
	th,
	vi,
	tr,
	id,
};

/** 取一条文案；未翻译的语言回落到英文 */
export function at(key: AccountKey, lang: SupportedLanguage | string): string {
	return dict[lang]?.[key] ?? en[key];
}
