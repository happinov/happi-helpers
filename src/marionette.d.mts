
/** Methods added to the prototypes of View and CollectionView. */
export interface ViewHelpers {
	ensureRendered(): Promise<void>;
	ensureAttached(): Promise<void>;
	/** The interval is cleared when the view is detached. */
	setInterval(callback: () => void, value?: number): ReturnType<typeof globalThis.setInterval>;
	/** The timeout is cleared when the view is detached. */
	setTimeout(callback: () => void, value?: number): ReturnType<typeof globalThis.setTimeout>;
	/** Never resolves if the view is detached before the end of the duration (ms, default: 0). */
	wait(duration?: number): Promise<void>;
}

export interface MarionetteLibrary {
	View: { prototype: any };
	CollectionView: { prototype: any };
}

/** Adds the ViewHelpers methods to the views. */
export default function (Marionette: MarionetteLibrary): void;
