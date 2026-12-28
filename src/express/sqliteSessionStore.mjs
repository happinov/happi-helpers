
import { DatabaseSync } from 'node:sqlite'

import { Store } from 'express-session'

import Debug from 'debug'
const debug = Debug('happinov:lib:http:sqliteSessionStore')

const CLEANUP_INTERVAL = 1000*60*60 // 1 hour
// const CLEANUP_INTERVAL = 1000*10 // 10 sec.

const LOCK_TIMEOUT = 5000 // how long to wait when another process is using the database, in ms.

// Increment this whenever SCHEMA changes. Existing session tables with another version are dropped and recreated.
const SCHEMA_VERSION = 1

const SCHEMA = `
	CREATE TABLE session (
		id TEXT PRIMARY KEY,
		creation_date TEXT NOT NULL DEFAULT (STRFTIME('%FT%R:%fZ', 'now')) CHECK(creation_date IS strftime('%FT%R:%fZ', creation_date)),
		modification_date TEXT NOT NULL DEFAULT (STRFTIME('%FT%R:%fZ', 'now')) CHECK(modification_date IS strftime('%FT%R:%fZ', modification_date)),
		data TEXT,
		expiration_date GENERATED_ALWAYS AS (json_extract(data, '$.cookie.expires')) VIRTUAL,
		user_id GENERATED_ALWAYS AS (json_extract(data, '$.userId')) VIRTUAL
	);

	CREATE INDEX session_expiration_date ON session(expiration_date);
	CREATE INDEX session_user_id ON session(user_id);
`

const QUERIES = {
	get: 'SELECT data FROM session WHERE id=?',
	set: `
		INSERT INTO session (id, data) VALUES (?, ?)
		ON CONFLICT(id) DO UPDATE SET
			data=excluded.data,
			modification_date=STRFTIME('%FT%R:%fZ', 'now')
	`,
	destroy: 'DELETE FROM session WHERE id=?',
	count: 'SELECT COUNT(id) AS count FROM session',
	deleteExpired: 'DELETE FROM session WHERE expiration_date < ?',
}

function prepare(db, queryMap) {
	const result = {}

	for (const [key, query] of Object.entries(queryMap))
		result[key] = db.prepare(query)

	return result
}

// The function must be synchronous, and transactions can not be nested.
function runInTransaction(db, fn) {
	db.exec('BEGIN')
	try {
		fn()
		db.exec('COMMIT')
	} catch(err) {
		// Some errors make sqlite roll back by itself.
		if (db.isTransaction)
			db.exec('ROLLBACK')
		throw err
	}
}

class ExpressSqliteSessionStore extends Store {
	#db
	#stmt

	constructor(filepath) {
		super()
		debug('Initializing session store using file:', filepath)

		this.#db = new DatabaseSync(filepath, { timeout: LOCK_TIMEOUT })
		this.#db.exec('PRAGMA journal_mode = WAL')
		// Avoids a disk sync on each write: a power loss can only lose the latest sessions, not corrupt the file.
		this.#db.exec('PRAGMA synchronous = NORMAL')
		this.#initSchema()

		this.#stmt = prepare(this.#db, QUERIES)

		this.deleteExpired()
		setInterval(this.deleteExpired.bind(this), CLEANUP_INTERVAL).unref()
	}

	// Sessions are disposable so they are not migrated when the schema changes.
	#initSchema() {
		const version = this.#db.prepare('PRAGMA user_version').get()?.user_version
		if (version === SCHEMA_VERSION)
			return

		debug('Creating session table with schema version %d (was %d).', SCHEMA_VERSION, version)
		runInTransaction(this.#db, ()=> {
			this.#db.exec('DROP TABLE IF EXISTS session')
			this.#db.exec(SCHEMA)
			this.#db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
		})
	}

	get(sid, callback) {
		debug('Getting session:', sid)

		try {
			const result = this.#stmt.get.get(sid)
			if (!result) {
				callback?.(null, null)
				return
			}

			const sessionData = JSON.parse(result.data)
			debug('Found session data:', sid, sessionData)
			callback?.(null, sessionData)
		} catch(err) {
			callback?.(err)
		}
	}

	set(sid, session, callback) {
		debug('Setting session:', sid, session)

		try {
			this.#stmt.set.run(sid, JSON.stringify(session))
			callback?.()
		} catch(err) {
			callback?.(err)
		}
	}

	destroy(sid, callback) {
		debug('Destroying session:', sid)
		try {
			this.#stmt.destroy.run(sid)
			callback?.()
		} catch(err) {
			callback?.(err)
		}
	}

	length(callback) {
		debug('Getting session count.')
		try {
			const result = this.#stmt.count.get()
			callback?.(null, result?.count || 0)
		} catch(err) {
			callback?.(err)
		}
	}

	deleteExpired() {
		const result = this.#stmt.deleteExpired.run(new Date().toISOString())
		debug('Cleaned up %d expired sessions.', result.changes)
	}
}

export default ExpressSqliteSessionStore
