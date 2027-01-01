
import type { BackupMetadata, BackupOptions, ColumnDefinition } from 'better-sqlite3'

export interface SqliteLogger {
	info(message:string):any,
	/** Used for slow queries. They are sent to info when it is missing. */
	warn?(message:string):any,
}

export interface SqliteOptions {
	/**
	 * Logs the queries and the transactions which take at least this duration, in ms. Nothing is logged by default.
	 * Only the text of the query is logged, without its parameters.
	 */
	slowQueryThreshold?:number,

	/**
	 * Called after each query with its duration, in ms, even when it failed.
	 * A transaction counts as a single query, so that durations can be added up.
	 * Must be fast, and must neither throw nor use the database.
	 */
	onQuery?(duration:number):void,
}

export interface RunResult {
	changes:number,
	lastInsertRowid:number, // never a bigint: safe integers are not enabled.
}

/** Local time, formatted as YYYYMMDD-HHmmss. */
export function getCurrentTimestamp():string

export function fromBool(value:boolean | undefined):0 | 1
export function toBool(value:number | null | undefined):boolean | undefined
export function fromDate(value:Date | string | number | null | undefined):string | undefined
export function toDate(value:string | null | undefined):Date | undefined
export function toJson(value:any, prettify?:boolean):string | undefined
export function fromJson(value:string | null | undefined):any

/**
 * Creates a function which converts the given columns of a row, and leaves the others untouched.
 * Null values are not converted, and a missing row gives undefined.
 *
 * const toUser = rowConverter({ active: toBool, created: toDate, settings: fromJson })
 * const users = Sqlite.all('SELECT * FROM user').map(toUser)
 * const user = toUser(Sqlite.get('SELECT * FROM user WHERE id = ?', id))
 */
export function rowConverter<T = any>(converters:Record<string, (value:any)=> any>):<R extends object | undefined>(row:R)=> T | Extract<R, undefined>

/** True when the error was raised by a primary key or a unique index. */
export function isDuplicateError(err:any):boolean

/**
 * Wraps a better-sqlite3 database. Create an instance for each additional database.
 * Booleans and dates given as query parameters are stored like with fromBool and fromDate.
 */
export declare class SqliteDatabase {
	/**
	 * Opens the database, then executes the new scripts of the schema folder (0000.sql, 0001.sql, etc.).
	 * An existing database is saved in the backup folder before being updated.
	 * Databases sharing a backup folder must have different file names.
	 * Messages are sent to debug when there is no logger.
	 */
	initialize(filePath:string, schemaFolder:string, backupFolder:string, logger?:SqliteLogger, options?:SqliteOptions):Promise<void>
	close():void

	/** The function must be synchronous. Everything is rolled back if it throws. */
	transaction<T>(fn:()=> T):T

	run(query:string, ...args:any[]):RunResult
	get<T = any>(query:string, ...args:any[]):T | undefined
	all<T = any>(query:string, ...args:any[]):T[]
	iterate<T = any>(query:string, ...args:any[]):IterableIterator<T>
	exists(query:string, ...args:any[]):boolean
	columns(query:string):ColumnDefinition[]

	/** Returns the column named "value" of the first row. */
	getValue<T = any>(query:string, ...args:any[]):T | undefined
	/** Returns the column named "value" of each row. */
	allValues<T = any>(query:string, ...args:any[]):T[]

	backup(target:string, options?:BackupOptions):Promise<BackupMetadata>
}

/** Main database, shared by all the modules of the application. */
declare const Sqlite:SqliteDatabase

export default Sqlite
