// scripts/prebuild/locked.mjs
// Reset the locked-entry manifest, then seed it from frontmatter in all
// content sections. Reads the materialized view (.build-cache/content), which
// prebuild.mjs builds before this script runs.

import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { imageOutputsPath } from "../../src/plugins/locked-image-outputs.mjs";
import { getContentSection } from "../../src/utils/content-sections.ts";
import {
	clearLockedManifest,
	clearLockedResourceKeys,
	discoverLockedPosts,
	lockedPayloadPath,
	writeBuildId,
	writeLockedManifest,
} from "../lib/locked-manifest.mjs";
import { clearResourceManifest } from "../lib/resource-manifest.mjs";

clearLockedManifest();
clearLockedResourceKeys();
clearResourceManifest();
// Random build id: written into every locked payload JSON and sent with the
// key table so clients detect rebuilds and the backend groups keys by build.
const buildId = `b_${randomBytes(8).toString("hex")}`;
writeBuildId(buildId);
rmSync(imageOutputsPath, { force: true });
const posts = discoverLockedPosts();

const byUrlSlug = new Map();
for (const post of posts) {
	if (byUrlSlug.has(post.urlSlug)) {
		throw new Error(
			`Locked URL hash collision: ${post.slug} and ${byUrlSlug.get(post.urlSlug)} both map to ${post.urlSlug}`,
		);
	}
	byUrlSlug.set(post.urlSlug, post.section);
}

writeLockedManifest(
	posts.map((post) => {
		const section = getContentSection(post.section);
		return {
			section: post.section,
			slug: post.slug,
			urlSlug: post.urlSlug,
			algorithm: post.algorithm,
			password: post.password,
			title: post.title,
			url: `${section.basePath}/${post.urlSlug}/`,
			file: post.file,
			page: `${section.basePath}/${post.urlSlug}/index.html`,
			source: `${section.lockedSourceBase}/${post.urlSlug}/index.html`,
			payload: lockedPayloadPath(post.urlSlug, buildId),
		};
	}),
);

console.log(
	`[locked-posts] discovered ${posts.length} encrypted article(s): ${
		posts.map((p) => `${p.section}/***->${p.urlSlug}`).join(", ") || "none"
	}`,
);
