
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

let db

const queryCache = new Map()

function checkInitialized() {
	if (!db)
		throw new Error('Database was not initialized.')
}

function getStatement(query) {
	checkInitialized()
	if (!queryCache.has(query)) {
		const statement = db.prepare(query)
		queryCache.set(query, statement)
	}

	return queryCache.get(query)
}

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
		const filename = `${getCurrentTimestamp()}-backup-level${currentLevel.toString().padStart(4, '0')}.db`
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

export function isDuplicateError(err) {
	// Violating a primary key and violating a unique index raise different codes.
	return err?.code == 'SQLITE_CONSTRAINT_UNIQUE' || err?.code == 'SQLITE_CONSTRAINT_PRIMARYKEY'
}

const Sqlite = {
	async initialize(filePath, schemaFolder, backupFolder, logger = DEFAULT_LOGGER) {
		db = new SqliteDb(filePath)
		queryCache.clear() // Cached statements belong to the previous database.
		db.pragma(WAL_MODE)
		logger.info(`Initializing database: ${filePath}`)
		await processSchema(db, schemaFolder, backupFolder, logger)
	},

	close() {
		checkInitialized()
		queryCache.clear()
		db.close()
		db = undefined
	},

	transaction(fn) {
		// Don't use a transaction cache because it's too easy to make a mistake when using one.
		checkInitialized()
		return db.transaction(fn)()
	},

	run(query, ...args) {
		return getStatement(query).run(...args)
	},

	get(query, ...args) {
		return getStatement(query).get(...args)
	},

	getValue(query, ...args) {
		return Sqlite.get(query, ...args)?.value
	},

	exists(query, ...args) {
		return !!Sqlite.get(query, ...args)
	},

	all(query, ...args) {
		return getStatement(query).all(...args)
	},

	allValues(query, ...args) {
		const rows = Sqlite.all(query, ...args)
		return rows.map((row)=> row.value)
	},

	iterate(query, ...args) {
		return getStatement(query).iterate(...args)
	},

	columns(query) {
		return getStatement(query).columns()
	},

	// Asynchronous so that all errors are reported through the promise.
	async backup(target, options) {
		checkInitialized()
		return db.backup(target, options)
	},
}

export default Sqlite
