// scripts/lib/resource-manifest.mjs
// Build record written by src/plugins/remark-resource.mjs and consumed by the
// postbuild steps (copy + SW manifest). Reset before every build so a stale
// entry can never keep a deleted file alive in dist.

import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import {
	RESOURCE_MANIFEST_PATH,
	RESOURCE_MANIFEST_VERSION,
} from "../../src/utils/resource-assets.ts";

export const resourceManifestPath = resolve(
	process.cwd(),
	RESOURCE_MANIFEST_PATH,
);

/** @returns {{version: number, resources: {path: string, file: string, size: number}[]}} */
export function readResourceManifest() {
	const empty = { version: RESOURCE_MANIFEST_VERSION, resources: [] };
	if (!existsSync(resourceManifestPath)) return empty;
	try {
		const value = JSON.parse(readFileSync(resourceManifestPath, "utf8"));
		if (!Array.isArray(value?.resources)) return empty;
		return {
			version: value.version ?? RESOURCE_MANIFEST_VERSION,
			resources: value.resources.filter(
				(entry) =>
					entry &&
					typeof entry.path === "string" &&
					typeof entry.file === "string",
			),
		};
	} catch {
		return empty;
	}
}

export function clearResourceManifest() {
	rmSync(resourceManifestPath, { force: true });
}
