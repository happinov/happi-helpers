
declare class TimeCache<K = any, V = any> {
	duration: number;

	/** Duration is in ms (default: 5000). It restarts each time an entry is read or set. */
	constructor(duration?: number);

	set<T extends V>(key: K, value: T): T;
	has(key: K): boolean;
	get(key: K): V | undefined;
	clear(key: K): void;

	/** Returns the cached value, or caches and returns the generated one. */
	getGenerate(key: K, generator: () => V): V;
	getGeneratePromise(key: K, generator: () => V | Promise<V>): Promise<V>;
}

export default TimeCache;
