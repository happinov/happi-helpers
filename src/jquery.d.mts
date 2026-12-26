
declare global {
	// Merged with @types/jquery when it is installed.
	interface JQuery<TElement = HTMLElement> {
		/** Returns true if all the elements are checked. */
		isChecked(): boolean;
		/** Checks the elements (default: true) and fires their change event. */
		setChecked(value?: boolean): void;
		/** Disables the elements (default: true). */
		setDisabled(value?: boolean): void;
		replaceClass(removed?: string | string[] | null, added?: string | string[] | null): void;
		/** Toggles the 'hidden' class (default: true). */
		setHidden(flag?: boolean): void;
		showFlex(): void;
		/** Returns the value of the selected option of the first element. */
		selectedVal(): string | number | string[] | undefined;
		/** Duration is in ms (default: 200). */
		scrollToBottom(duration?: number): void;
	}
}

/** Adds the helpers to $.fn. */
export default function ($: { fn: any }): void;
