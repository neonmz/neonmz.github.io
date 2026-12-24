// scripts/lib/load-site-config.mjs
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const DEFAULT_SITE = "http://localhost:4321";

export function loadSiteConfig() {
	const configPath = resolve(
		process.cwd(),
		process.env.SITE_CONFIG_OUTPUT_FILE ?? ".build-cache/site-config.json",
	);
	let cfg = {};

	if (existsSync(configPath)) {
		try {
			cfg = JSON.parse(readFileSync(configPath, "utf8"));
		} catch (err) {
			console.warn(
				`[astro-config] unable to load ${configPath}: ${err.message}`,
			);
		}
	}

	const site = cfg.site?.trim() || DEFAULT_SITE;
	const base = cfg.base?.trim();

	if (!cfg.site) {
		console.warn(
			`[astro-config] site doesn't configured, use default: ${site}`,
		);
	}

	return { site, base };
}
