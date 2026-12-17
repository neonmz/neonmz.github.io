const scripts = [
	"./postbuild/copy-404.mjs",
	"./postbuild/merge-ec-css.mjs",
	// must run before encrypt-locked: public resource copies have to be in dist
	// (and referenced by HTML) before the sealed-asset pruning walks it
	"./postbuild/copy-resources.mjs",
	"./postbuild/encrypt-locked.mjs",
	"./postbuild/pagefind.mjs",
	"./postbuild/generate-sw.mjs",
	"./postbuild/generate-manifest.mjs",
];

for (const script of scripts) {
	await import(script);
}
