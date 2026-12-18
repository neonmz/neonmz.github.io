/**
 * Demo source file for the `::resource` inline preview.
 *
 * Referenced by the example post — the preview button renders this file
 * through Expressive Code (with TypeScript highlighting) in the browser.
 */
export function fibonacci(count: number): number[] {
	const sequence: number[] = [0, 1];
	for (let i = 2; i < count; i++) {
		sequence.push(sequence[i - 1] + sequence[i - 2]);
	}
	return sequence.slice(0, count);
}

console.log(fibonacci(10)); // [0, 1, 1, 2, 3, 5, 8, 13, 21, 34]
