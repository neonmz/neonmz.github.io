// src/plugins/content-sources.mjs
//
// Build the merged content view read by Astro for posts / changelog.
//
// Sources, later layers overwrite earlier ones:
//   1. local repo content:  src/content/{posts,changelog}, public/
//      (posts are skipped when CLEAR_LOCAL_POSTS is truthy; this is how CI
//       builds a pure content-repo shell without deleting tracked files)
//   2. content repos:       .build-cache/content-repos/{posts,changelog,public}
//      written by scripts/ci/checkout-content-repos.mjs
//
// Output:
//   .build-cache/content/{posts,changelog}
//   .build-cache/public   (used as Astro's publicDir)
//
// The whole view directories are regenerated on every run, so removed posts or
// repos never leave stale entries behind. Content repos never write into src/.
//
// In dev, contentSourcesPlugin() watches the source directories and re-runs the
// materialization; Astro's glob loader then sees the add/change/unlink events
// inside the view directory and reloads the affected entries.

import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	rmSync,
	statSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import {
	CONTENT_EXTERNAL_REL,
	CONTENT_PUBLIC_VIEW_REL,
	CONTENT_SECTIONS,
	CONTENT_VIEW_REL,
	LOCAL_CONTENT_REL,
} from "../utils/content-sections.ts";

const SKIP_NAMES = new Set([".DS_Store", ".git", ".gitkeep"]);

function isTruthyEnv(value) {
	return ["1", "true", "yes", "on"].includes(
		String(value ?? "")
			.trim()
			.toLowerCase(),
	);
}

function copyTree(source, target, counter) {
	if (!existsSync(source) || !statSync(source).isDirectory()) return;
	const walk = (from, to) => {
		for (const entry of readdirSync(from, { withFileTypes: true })) {
			if (SKIP_NAMES.has(entry.name)) continue;
			const fromPath = join(from, entry.name);
			const toPath = join(to, entry.name);
			if (entry.isDirectory()) {
				walk(fromPath, toPath);
			} else if (entry.isFile()) {
				mkdirSync(dirname(toPath), { recursive: true });
				cpSync(fromPath, toPath);
				counter.files += 1;
			}
		}
	};
	mkdirSync(target, { recursive: true });
	walk(source, target);
}

/**
 * Rebuild `.build-cache/content` from local content + external checkout cache.
 * @param {string} [root]
 * @param {{ clearLocalPosts?: boolean, clearLocalChangelog?: boolean, clearLocalComments?: boolean }} [options]
 */
export function materializeContentSources(root = process.cwd(), options = {}) {
	const viewRoot = resolve(root, CONTENT_VIEW_REL);
	const publicViewRoot = resolve(root, CONTENT_PUBLIC_VIEW_REL);
	const externalRoot = resolve(root, CONTENT_EXTERNAL_REL);
	const localRoot = resolve(root, LOCAL_CONTENT_REL);
	const localPublicRoot = resolve(root, "public");
	const skipLocalPosts =
		options.clearLocalPosts ?? isTruthyEnv(process.env.CLEAR_LOCAL_POSTS);
	const skipLocalChangelog =
		options.clearLocalChangelog ??
		isTruthyEnv(process.env.CLEAR_LOCAL_CHANGELOG);
	const skipLocalComments =
		options.clearLocalComments ?? isTruthyEnv(process.env.CLEAR_LOCAL_COMMENTS);

	rmSync(viewRoot, { recursive: true, force: true });
	rmSync(publicViewRoot, { recursive: true, force: true });
	mkdirSync(viewRoot, { recursive: true });
	mkdirSync(publicViewRoot, { recursive: true });

	const summary = [];
	for (const section of CONTENT_SECTIONS) {
		const name = section.name;
		const target = join(viewRoot, name);
		mkdirSync(target, { recursive: true });

		const localCount = { files: 0 };
		const externalCount = { files: 0 };
		const skipLocal =
			name === "posts"
				? skipLocalPosts
				: name === "changelog"
					? skipLocalChangelog
					: skipLocalComments;
		if (!skipLocal) {
			copyTree(join(localRoot, name), target, localCount);
		}
		copyTree(join(externalRoot, name), target, externalCount);
		summary.push(
			`${name}: local ${localCount.files} + external ${externalCount.files}`,
		);
	}

	const localPublicCount = { files: 0 };
	const externalPublicCount = { files: 0 };
	copyTree(localPublicRoot, publicViewRoot, localPublicCount);
	copyTree(join(externalRoot, "public"), publicViewRoot, externalPublicCount);
	summary.push(
		`public: local ${localPublicCount.files} + external ${externalPublicCount.files}`,
	);

	console.log(
		`[content-sources] materialized ${CONTENT_VIEW_REL} + ${CONTENT_PUBLIC_VIEW_REL} (${summary.join(", ")})`,
	);
	return summary;
}

/**
 * Vite plugin: keep the materialized view in sync while `astro dev` is running.
 * @param {string} [root]
 */
export function contentSourcesPlugin(root = process.cwd()) {
	const localRoot = resolve(root, LOCAL_CONTENT_REL);
	const localPublicRoot = resolve(root, "public");
	const externalRoot = resolve(root, CONTENT_EXTERNAL_REL);
	const viewRoots = [
		resolve(root, CONTENT_VIEW_REL),
		resolve(root, CONTENT_PUBLIC_VIEW_REL),
	];
	const watchedSources = [
		join(localRoot, "posts"),
		join(localRoot, "changelog"),
		join(localRoot, "comments"),
		localPublicRoot,
		externalRoot,
	];

	return {
		name: "content-sources",
		configureServer(server) {
			let timer;
			const refresh = () => {
				try {
					materializeContentSources(root);
				} catch (error) {
					server.config.logger.error(
						`[content-sources] ${error?.message ?? error}`,
					);
				}
			};
			const schedule = (file) => {
				const abs = resolve(file);
				if (
					viewRoots.some(
						(viewRoot) => abs === viewRoot || abs.startsWith(viewRoot + sep),
					)
				)
					return;
				const relevant = watchedSources.some(
					(dir) => abs === dir || abs.startsWith(dir + sep),
				);
				if (!relevant) return;
				clearTimeout(timer);
				timer = setTimeout(refresh, 100);
			};

			// Watch the local content/public trees and `.build-cache` (filtered
			// above) so a checkout that appears after dev starts is still picked up.
			for (const dir of [
				localRoot,
				localPublicRoot,
				resolve(root, ".build-cache"),
			]) {
				if (existsSync(dir)) server.watcher.add(dir);
			}
			server.watcher.on("add", schedule);
			server.watcher.on("change", schedule);
			server.watcher.on("unlink", schedule);
			server.watcher.on("unlinkDir", schedule);
		},
	};
}
