/// <reference types="astro/client" />
/// <reference path="../.astro/types.d.ts" />

declare module "virtual:taxonomy-sources" {
	const sources: Record<string, import("./i18n/taxonomy/types").TaxonomyTable>;
	export default sources;
}
