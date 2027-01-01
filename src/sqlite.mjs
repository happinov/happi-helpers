
import fs from 'node:fs'
import Path from 'node:path'

import SqliteDb from 'better-sqlite3'

import Debug from 'debug'
const debug = Debug('happinov:lib:sqlite')

const SQL_FILE_REGEX = /(?<level>\d{4})\.sql/
const WAL_MODE = 'journal_mode = WAL'
const DEPLOYMENT_TABLE_CREATE = `
	CREATE TABLE IF NOT EXISTS deployment (
		level INTEGER PRIMARY KEY,
		date TEXT
	) STRICT;
`
const CURRENT_DEPLOYMENT_LEVEL = 'SELECT level FROM deployment ORDER BY level DESC LIMIT 1;'
const INSERT_DEPLOYMENT_LEVEL = 'INSERT INTO deployment (level, date) VALUES (?, ?);'

// Used when the application doesn't provide its own logger.
const DEFAULT_LOGGER = { info: debug }

export function getCurrentTimestamp() {
	// Use base api to avoid moment dependency.
	const now = new Date()
	const pad = (value)=> String(value).padStart(2, '0')

	const year = now.getFullYear()
	const month = pad(now.getMonth() + 1) // 0-based
	const day = pad(now.getDate())
	const hour = pad(now.getHours())
	const minute = pad(now.getMinutes())
	const second = pad(now.getSeconds())

	return `${year}${month}${day}-${hour}${minute}${second}`
}

async function processSchema(db, scriptFolder, backupFolder, log) {
	log.info(`Processing schema in folder: ${scriptFolder}`)
	const allFiles = fs.readdirSync(scriptFolder, {
		withFileTypes: true,
	})

	const sqlFilesNames = allFiles.filter((entry)=> entry.isFile() && SQL_FILE_REGEX.test(entry.name)).map((entry)=> entry.name).sort()

	if (sqlFilesNames.length == 0)
		throw new Error('No sql script found to initialize database.')

	const fileEntries = sqlFilesNames.map((name)=> {
		return {
			name,
			level: parseInt(SQL_FILE_REGEX.exec(name).groups.level, 10),
		}
	})

	debug('Found %d files.', fileEntries.length)

	db.exec(DEPLOYMENT_TABLE_CREATE)
	const currentLevel = db.prepare(CURRENT_DEPLOYMENT_LEVEL).get()?.level ?? -1
	log.info(`Current database level: ${currentLevel}`)

	const filesToExecute = fileEntries.filter((entry)=> entry.level > currentLevel)

	if (currentLevel >= 0 && filesToExecute.length > 0) {
		// Several databases can share the same backup folder.
		const databaseName = Path.parse(db.name).name
		const filename = `${getCurrentTimestamp()}-${databaseName}-backup-level${currentLevel.toString().padStart(4, '0')}.db`
		log.info(`Backuping current database to: ${filename}`)
		const backupTarget = Path.join(backupFolder, filename)
		await db.backup(backupTarget)
	}

	const insertLevel = db.prepare(INSERT_DEPLOYMENT_LEVEL)
	let newLevel = currentLevel

	const execScript = db.transaction((level, filename)=> {
		const filePath = Path.join(scriptFolder, filename)
		debug('Processing script:', filename)
		debug('- Script level:', level)

		if (level <= currentLevel) {
			debug('- Ignoring already processed script.')
			return
		}

		log.info(`Executing db script: ${filename}`)
		const scriptContent = fs.readFileSync(filePath, { encoding: 'utf8' })
		db.exec(scriptContent)
		insertLevel.run(level, new Date().toISOString())
		newLevel = level
	})

	for (const entry of filesToExecute)
		execScript(entry.level, entry.name)

	if (currentLevel != newLevel)
		log.info(`Database new level: ${newLevel}`)
	log.info('Database is up to date.')
}

export function fromBool(value) {
	return value ? 1 : 0
}

export function toBool(value) {
	if (value == null)
		return

	return !!value
}

export function fromDate(value) {
	if (value == null)
		return

	if (value instanceof Date)
		return value.toISOString()

	return new Date(value).toISOString()
}

export function toDate(value) {
	if (!value)
		return

	return new Date(value)
}

export function toJson(value, prettify) {
	if (value == null)
		return

	if (prettify)
		return JSON.stringify(value, null, '\t')

	return JSON.stringify(value)
}

export function fromJson(value) {
	if (!value)
		return

	return JSON.parse(value)
}

// Can be given directly to map(), or used on the result of get() even when there is no row.
export function rowConverter(converters) {
	const converterEntries = Object.entries(converters)

	return function convertRow(row) {
		if (!row)
			return

		const result = { ...row }
		for (const [column, convert] of converterEntries) {
			// Null is kept as is, and columns which were not selected are not added.
			if (row[column] != null)
				result[column] = convert(row[column])
		}

		return result
	}
}

export function isDuplicateError(err) {
	// Violating a primary key and violating a unique index raise different codes.
	return err?.code == 'SQLITE_CONSTRAINT_UNIQUE' || err?.code == 'SQLITE_CONSTRAINT_PRIMARYKEY'
}

function isPlainObject(value) {
	if (value == null || typeof value != 'object')
		return false

	const prototype = Object.getPrototypeOf(value)
	return prototype === Object.prototype || prototype === null
}

function toSqliteValue(value) {
	if (typeof value == 'boolean')
		return fromBool(value)

	if (value instanceof Date)
		return fromDate(value)

	return value
}

// Parameters can be given one by one, in an array, or by name in an object.
function toSqliteParameter(parameter) {
	if (Array.isArray(parameter))
		return parameter.map(toSqliteValue)

	if (isPlainObject(parameter)) {
		const entries = Object.entries(parameter).map(([name, value])=> [name, toSqliteValue(value)])
		return Object.fromEntries(entries)
	}

	return toSqliteValue(parameter)
}

export class SqliteDatabase {
	#db
	#queryCache = new Map()
	#logger = DEFAULT_LOGGER
	#slowQueryThreshold
	#onQuery
	#measureDepth = 0 // Above 1 when a query is executed by a transaction.

	#checkInitialized() {
		if (!this.#db)
			throw new Error('Database was not initialized.')
	}

	#getStatement(query) {
		this.#checkInitialized()
		if (!this.#queryCache.has(query)) {
			const statement = this.#db.prepare(query)
			this.#queryCache.set(query, statement)
		}

		return this.#queryCache.get(query)
	}

	#isMeasuring() {
		return this.#slowQueryThreshold != null || this.#onQuery != null
	}

	#logIfSlow(label, duration) {
		if (this.#slowQueryThreshold == null || duration < this.#slowQueryThreshold)
			return

		// Parameters are left out because they can contain personal data.
		const singleLineLabel = label.replace(/\s+/g, ' ').trim()
		const message = `Slow query (${Math.round(duration)}ms): ${singleLineLabel}`
		if (this.#logger.warn)
			this.#logger.warn(message)
		else
			this.#logger.info(message)
	}

	#measure(label, fn) {
		if (!this.#isMeasuring())
			return fn()

		this.#measureDepth++
		const startTime = performance.now()
		try {
			return fn()
		} finally {
			// Also reached by queries which fail, for example after waiting for a lock.
			this.#measureDepth--
			this.#reportDuration(label, performance.now() - startTime)
		}
	}

	#reportDuration(label, duration) {
		this.#logIfSlow(label, duration)

		// The duration of a transaction already includes the one of its queries.
		if (this.#measureDepth == 0)
			this.#onQuery?.(duration)
	}

	// Only counts the time spent reading rows, not the time spent by the caller between them.
	*#measureIteration(query, iterator) {
		let duration = 0

		function readNext() {
			const startTime = performance.now()
			try {
				return iterator.next()
			} finally {
				duration += performance.now() - startTime
			}
		}

		try {
			for (let result = readNext(); !result.done; result = readNext())
				yield result.value
		} finally {
			// The database stays locked by the iterator until it is closed, even when the caller stops early.
			iterator.return()
			this.#reportDuration(query, duration)
		}
	}

	async initialize(filePath, schemaFolder, backupFolder, logger = DEFAULT_LOGGER, { slowQueryThreshold, onQuery } = {}) {
		this.#logger = logger
		this.#slowQueryThreshold = slowQueryThreshold
		this.#onQuery = onQuery
		this.#db = new SqliteDb(filePath)
		this.#queryCache.clear() // Cached statements belong to the previous database.
		this.#db.pragma(WAL_MODE)
		logger.info(`Initializing database: ${filePath}`)
		await processSchema(this.#db, schemaFolder, backupFolder, logger)
	}

	close() {
		this.#checkInitialized()
		this.#queryCache.clear()
		this.#db.close()
		this.#db = undefined
	}

	transaction(fn) {
		// Don't use a transaction cache because it's too easy to make a mistake when using one.
		this.#checkInitialized()
		// Measured as a whole because many fast queries, or the commit, can also be slow.
		const label = fn.name ? `transaction ${fn.name}` : 'transaction'
		return this.#measure(label, ()=> this.#db.transaction(fn)())
	}

	run(query, ...args) {
		return this.#measure(query, ()=> this.#getStatement(query).run(...args.map(toSqliteParameter)))
	}

	get(query, ...args) {
		return this.#measure(query, ()=> this.#getStatement(query).get(...args.map(toSqliteParameter)))
	}

	getValue(query, ...args) {
		return this.get(query, ...args)?.value
	}

	exists(query, ...args) {
		return !!this.get(query, ...args)
	}

	all(query, ...args) {
		return this.#measure(query, ()=> this.#getStatement(query).all(...args.map(toSqliteParameter)))
	}

	allValues(query, ...args) {
		const rows = this.all(query, ...args)
		return rows.map((row)=> row.value)
	}

	iterate(query, ...args) {
		const iterator = this.#getStatement(query).iterate(...args.map(toSqliteParameter))
		return this.#isMeasuring() ? this.#measureIteration(query, iterator) : iterator
	}

	columns(query) {
		return this.#getStatement(query).columns()
	}

	// Asynchronous so that all errors are reported through the promise.
	async backup(target, options) {
		this.#checkInitialized()
		return this.#db.backup(target, options)
	}
}

// Main database, shared by all the modules of the application.
export default new SqliteDatabase()
