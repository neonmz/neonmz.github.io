import { definePlugin, type ExpressiveCodePlugin } from "@expressive-code/core";
import { setInlineStyle } from "@expressive-code/core/hast";

/**
 * 行号栏宽度跟随当前代码块的最大行号位数。
 *
 * @expressive-code/plugin-line-numbers 只在位数超过 2 位时才写入 `--lnWidth`，
 * 默认值固定为 2ch；这里改成始终按「最大行号位数」写入（1 位数 → 1ch，
 * 两位数 → 2ch，三位数 → 3ch…），配合 CSS 固定宽度 + 左右 2ch 内边距 + 右对齐，
 * 效果对齐 VS Code：单数字块不会多出空白，多位数块也不会把分隔线撑歪。
 */
export function pluginDynamicLineNumberWidth(): ExpressiveCodePlugin {
	return definePlugin({
		name: "Dynamic Line Number Width",
		hooks: {
			postprocessRenderedBlock: ({ codeBlock, renderData }) => {
				const lines = codeBlock.getLines();
				if (lines.length === 0) return;
				const start = codeBlock.props.startLineNumber ?? 1;
				const end = start + lines.length - 1;
				const digits = Math.max(start.toString().length, end.toString().length);
				setInlineStyle(renderData.blockAst, "--lnWidth", `${digits}ch`);
			},
		},
	});
}
