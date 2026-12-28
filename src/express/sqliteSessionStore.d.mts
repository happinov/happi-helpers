
import { type SessionData, type Store } from 'express-session'

/**
 * Stores the sessions of express-session in a sqlite file, using the sqlite module included in node.
 * Sessions are disposable: they are deleted when the file was created with another version of the schema.
 */
declare class ExpressSqliteSessionStore extends Store {
	/** The file is created when it does not exist. */
	constructor(filepath:string)

	get(sid:string, callback:(err:any, session?:SessionData | null)=> void):void
	set(sid:string, session:SessionData, callback?:(err?:any)=> void):void
	destroy(sid:string, callback?:(err?:any)=> void):void
	length(callback:(err:any, length?:number)=> void):void

	/** Called automatically when the store is created, then every hour. */
	deleteExpired():void
}

export default ExpressSqliteSessionStore
