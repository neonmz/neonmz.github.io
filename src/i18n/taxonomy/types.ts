export type TaxonomyKind = "tag" | "category";

/** 单个语言的 tag / category 翻译表；key 使用原文的小写形式 */
export type TaxonomyTable = Record<TaxonomyKind, Record<string, string>>;
