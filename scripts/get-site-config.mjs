import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const env = process.env;

// Determine whether to use GitHub Pages
const GITHUB_PAGES_ENABLED =
	env.GITHUB_PAGES_ENABLED ?? (env.GITHUB_ACTIONS === "true" ? "true" : "false");

let SITE_URL = env.SITE_URL ?? "";
let BASE_PATH = env.SITE_BASE ?? env.BASE_PATH ?? "";

if (GITHUB_PAGES_ENABLED === "true") {
	const GITHUB_REPOSITORY = env.GITHUB_REPOSITORY;

	if (!GITHUB_REPOSITORY) {
		throw new Error("GITHUB_REPOSITORY is not set");
	}

	const [OWNER, REPO] = GITHUB_REPOSITORY.split("/");

	// Detect missing values
	if (!SITE_URL || !BASE_PATH) {
		let SITE = `https://${OWNER}.github.io`;
		let BASE = "/";

		try {
			const PAGES_JSON = execFileSync(
				"gh",
				["api", `repos/${GITHUB_REPOSITORY}/pages`],
				{ encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
			);

			const pages = JSON.parse(PAGES_JSON);
			const CNAME = pages.cname ?? "";

			if (CNAME) {
				SITE = `https://${CNAME}`;
				BASE = "/";
			} else if (REPO !== `${OWNER}.github.io`) {
				BASE = `/${REPO}/`;
			}
		} catch {
			console.warn("Warning: Unable to retrieve GitHub Pages configuration.");

			if (REPO !== `${OWNER}.github.io`) {
				BASE = `/${REPO}/`;
			}
		}

		SITE_URL ||= SITE;
		BASE_PATH ||= BASE;
	}
} else {
	BASE_PATH ||= "/";
}

// Output JSON
const OUTPUT_FILE =
	env.SITE_CONFIG_OUTPUT_FILE ?? ".build-cache/site-config.json";

const output = {
	site: SITE_URL,
	base: BASE_PATH,
};

mkdirSync(dirname(OUTPUT_FILE), { recursive: true });
writeFileSync(OUTPUT_FILE, JSON.stringify(output), "utf8");

console.log(`SITE_URL=${SITE_URL}`);
console.log(`BASE_PATH=${BASE_PATH}`);
