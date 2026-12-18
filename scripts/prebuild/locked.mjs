// scripts/prebuild-locked.mjs
// Reset the locked-entry manifest, then seed it from frontmatter in all
// content sections (src/content/posts, src/content/changelog).
//
// CLEAR_LOCAL_POSTS=1 (or --clear-local-posts) makes this repo a pure framework:
// src/content/posts is emptied before content repos are expected to populate it.

import { rmSync } from "node:fs";
import { getContentSection } from "../../src/utils/content-sections.ts";
import { imageOutputsPath } from "../locked-image-outputs.mjs";
import {
	clearLockedManifest,
	discoverLockedPosts,
	writeLockedManifest,
} from "../locked-manifest.mjs";
import { clearResourceManifest } from "../resource-manifest.mjs";

clearLockedManifest();
clearResourceManifest();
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
			file: post.file,
			page: `${section.basePath}/${post.urlSlug}/index.html`,
			source: `${section.lockedSourceBase}/${post.urlSlug}/index.html`,
			payload: `/locked/${post.urlSlug}.json`,
		};
	}),
);

console.log(
	`[locked-posts] discovered ${posts.length} encrypted article(s): ${
		posts.map((p) => `${p.section}/***->${p.urlSlug}`).join(", ") || "none"
	}`,
);
