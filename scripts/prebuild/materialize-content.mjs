// scripts/prebuild/materialize-content.mjs
// Build `.build-cache/content` and `.build-cache/public` (local sources +
// external content-repo cache) before the locked manifest scan and Astro read them.
import { materializeContentSources } from "../../src/plugins/content-sources.mjs";

materializeContentSources();
