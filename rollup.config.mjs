import commonjs from "@rollup/plugin-commonjs";
import json from "@rollup/plugin-json";
import nodeResolve from "@rollup/plugin-node-resolve";
import typescript from "@rollup/plugin-typescript";
import path from "node:path";
import url from "node:url";

const sdPlugin = "space.7hills.deck.sdPlugin";

/** @type {import('rollup').RollupOptions} */
export default {
	input: "src/plugin.ts",
	output: {
		file: `${sdPlugin}/bin/plugin.js`,
		format: "esm",
		sourcemap: true,
		sourcemapPathTransform: (relativeSourcePath, sourcemapPath) =>
			url.pathToFileURL(path.resolve(path.dirname(sourcemapPath), relativeSourcePath)).href,
		// grpc-js and protobufjs are CommonJS; give them require() inside the ES module.
		banner: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
	},
	onwarn(warning, warn) {
		if (warning.code === "CIRCULAR_DEPENDENCY" || warning.code === "EVAL") return;
		warn(warning);
	},
	plugins: [
		{
			name: "watch-externals",
			buildStart() {
				this.addWatchFile(`${sdPlugin}/manifest.json`);
			},
		},
		typescript({ tsconfig: "tsconfig.json", noEmit: false, outDir: `${sdPlugin}/bin`, include: ["src/**/*.ts"] }),
		nodeResolve({ browser: false, exportConditions: ["node"], preferBuiltins: true }),
		commonjs({ ignoreDynamicRequires: true }),
		json(),
		{
			name: "emit-module-package-file",
			generateBundle() {
				this.emitFile({ fileName: "package.json", source: `{ "type": "module" }`, type: "asset" });
			},
		},
	],
};
