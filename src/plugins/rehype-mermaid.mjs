import { visit } from "unist-util-visit";

function hastText(node) {
	if (node.type === "text") {
		return node.value;
	}
	if (!Array.isArray(node.children)) {
		return "";
	}
	return node.children.map(hastText).join("");
}

/**
 * Turn fenced ```mermaid blocks into placeholders for the client-side renderer.
 *
 * Must run before astro-expressive-code appends its own rehype plugin, otherwise
 * the fence becomes a highlighted <pre> and the diagram source is lost.
 */
export function rehypeMermaid() {
	return (tree) => {
		visit(tree, "element", (node, index, parent) => {
			if (!parent || typeof index !== "number" || node.tagName !== "pre") {
				return;
			}

			const code = node.children.find(
				(child) => child.type === "element" && child.tagName === "code",
			);
			if (!code) {
				return;
			}

			const rawClass = code.properties?.className;
			const classNames = Array.isArray(rawClass)
				? rawClass.map(String)
				: String(rawClass ?? "").split(/\s+/);
			if (!classNames.includes("language-mermaid")) {
				return;
			}

			const source = hastText(code).replace(/\n$/, "");

			parent.children[index] = {
				type: "element",
				tagName: "div",
				properties: {
					className: ["mermaid"],
					dataMermaidSource: source,
					dataPagefindIgnore: "",
				},
				children: [{ type: "text", value: source }],
			};
		});
	};
}
