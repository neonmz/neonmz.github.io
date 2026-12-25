/// <reference types="astro/client" />
/// <reference path="../.astro/types.d.ts" />

/** Injected by astro.config.mjs (vite.define) from .build-cache/build-id.json. */
declare const __LOCKED_BUILD_ID__: string;

declare module "virtual:taxonomy-sources" {
	const sources: Record<string, import("./i18n/taxonomy/types").TaxonomyTable>;
	export default sources;
}

declare module "virtual:i18n-default" {
	import type { SupportedLanguage } from "./i18n/lang-core";
	import type { Translation } from "./i18n/translation";

	const translation: Translation;
	export default translation;
	export const siteLanguage: SupportedLanguage;
}

declare module "virtual:twikoo-locale-default" {
	import type { TwikooLanguage } from "./components/twikoo/i18n/languages";

	const locale: Record<string, string> | null;
	export default locale;
	export const code: TwikooLanguage | null;
}

declare module "virtual:twikoo-locale-front/*" {
	const locale: Record<string, string>;
	export default locale;
}

declare module "virtual:twikoo-locale-admin/*" {
	const locale: Record<string, string>;
	export default locale;
}
