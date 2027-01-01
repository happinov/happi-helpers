
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'

import SqliteDb from 'better-sqlite3'

import Sqlite, { SqliteDatabase, fromBool, fromDate, fromJson, getCurrentTimestamp, isDuplicateError, rowConverter, toBool, toDate, toJson } from '../src/sqlite.mjs'

const FIRST_SCRIPT = 'CREATE TABLE item (id INTEGER PRIMARY KEY, name TEXT UNIQUE);'
const SECOND_SCRIPT = 'ALTER TABLE item ADD COLUMN data TEXT;'

describe('Sqlite', ()=> {
	let folder
	let schemaFolder
	let backupFolder
	let filePath

	function writeScript(name, content) {
		fs.writeFileSync(Path.join(schemaFolder, name), content)
	}

	function initialize(logger) {
		return Sqlite.initialize(filePath, schemaFolder, backupFolder, logger)
	}

	function insertItem(name) {
		return Sqlite.run('INSERT INTO item (name) VALUES (?)', name)
	}

	function listNames() {
		return Sqlite.allValues('SELECT name AS value FROM item ORDER BY id')
	}

	function getError(fn) {
		try {
			fn()
		} catch(err) {
			return err
		}
	}

	beforeEach(async ()=> {
		folder = fs.mkdtempSync(Path.join(os.tmpdir(), 'happi-helpers-test-'))
		schemaFolder = Path.join(folder, 'schema')
		backupFolder = Path.join(folder, 'backup')
		filePath = Path.join(folder, 'main.db')
		fs.mkdirSync(schemaFolder)
		fs.mkdirSync(backupFolder)
		writeScript('0001.sql', FIRST_SCRIPT)
		await initialize()
	})

	afterEach(()=> {
		// Already closed by some tests.
		try {
			Sqlite.close()
		} catch {}
		fs.rmSync(folder, { recursive: true, force: true })
	})

	describe('Schema', ()=> {
		it('should fail when there is no script', async ()=> {
			fs.rmSync(Path.join(schemaFolder, '0001.sql'))
			await assert.rejects(initialize(), /No sql script found/)
		})

		it('should not execute scripts again', async ()=> {
			insertItem('a')
			Sqlite.close()
			await initialize()
			assert.deepEqual(listNames(), ['a'])
			assert.deepEqual(fs.readdirSync(backupFolder), [])
		})

		it('should execute new scripts after creating a backup', async ()=> {
			insertItem('a')
			Sqlite.close()
			writeScript('0002.sql', SECOND_SCRIPT)
			await initialize()

			assert.deepEqual(Sqlite.get('SELECT * FROM item'), { id: 1, name: 'a', data: null })
			assert.deepEqual(Sqlite.allValues('SELECT level AS value FROM deployment ORDER BY level'), [1, 2])

			const backups = fs.readdirSync(backupFolder)
			assert.equal(backups.length, 1)
			assert.match(backups[0], /^\d{8}-\d{6}-main-backup-level0001\.db$/)

			const backup = new SqliteDb(Path.join(backupFolder, backups[0]), { readonly: true })
			assert.deepEqual(backup.prepare('SELECT * FROM item').all(), [{ id: 1, name: 'a' }])
			backup.close()
		})

		it('should roll back a script which fails', async ()=> {
			Sqlite.close()
			writeScript('0002.sql', 'CREATE TABLE other (id INTEGER); INVALID;')
			await assert.rejects(initialize(), /syntax error/)
			assert.equal(Sqlite.exists(`SELECT 1 FROM sqlite_master WHERE name = 'other'`), false)
			assert.equal(Sqlite.getValue('SELECT MAX(level) AS value FROM deployment'), 1)
		})

		it('should use the provided logger', async ()=> {
			const messages = []
			Sqlite.close()
			await initialize({ info: (message)=> messages.push(message) })
			assert.ok(messages.includes('Database is up to date.'))
		})
	})

	describe('Queries', ()=> {
		it('should read rows', ()=> {
			assert.equal(insertItem('a').lastInsertRowid, 1)
			insertItem('b')

			assert.deepEqual(Sqlite.get('SELECT * FROM item WHERE id = ?', 2), { id: 2, name: 'b' })
			assert.equal(Sqlite.get('SELECT * FROM item WHERE id = ?', 3), undefined)
			assert.equal(Sqlite.getValue('SELECT name AS value FROM item WHERE id = ?', 1), 'a')
			assert.equal(Sqlite.getValue('SELECT name AS value FROM item WHERE id = ?', 3), undefined)
			assert.equal(Sqlite.exists('SELECT 1 FROM item WHERE id = ?', 1), true)
			assert.equal(Sqlite.exists('SELECT 1 FROM item WHERE id = ?', 3), false)
			assert.deepEqual(Sqlite.all('SELECT id FROM item ORDER BY id'), [{ id: 1 }, { id: 2 }])
			assert.deepEqual([...Sqlite.iterate('SELECT id FROM item ORDER BY id')], [{ id: 1 }, { id: 2 }])
			assert.deepEqual(Sqlite.columns('SELECT id, name FROM item').map((column)=> column.name), ['id', 'name'])
		})

		it('should store undefined as null', ()=> {
			insertItem(undefined)
			assert.deepEqual(listNames(), [null])
		})

		it('should return the result of a transaction', ()=> {
			assert.equal(Sqlite.transaction(()=> insertItem('a').changes), 1)
			assert.deepEqual(listNames(), ['a'])
		})

		it('should roll back a transaction which fails', ()=> {
			assert.throws(()=> Sqlite.transaction(()=> {
				insertItem('a')
				throw new Error('Expected')
			}), /Expected/)
			assert.deepEqual(listNames(), [])
		})

		it('should detect duplicates', ()=> {
			insertItem('a')
			assert.equal(isDuplicateError(getError(()=> insertItem('a'))), true)
			assert.equal(isDuplicateError(getError(()=> Sqlite.run('INSERT INTO item (id) VALUES (1)'))), true)
			assert.equal(isDuplicateError(getError(()=> Sqlite.run('INVALID'))), false)
		})
	})

	describe('Database', ()=> {
		it('should not reuse statements of the previous database', async ()=> {
			insertItem('a')
			assert.deepEqual(listNames(), ['a'])
			await Sqlite.initialize(':memory:', schemaFolder, backupFolder)
			assert.deepEqual(listNames(), [])
		})

		it('should fail when the database is closed', async ()=> {
			Sqlite.close()
			assert.throws(()=> listNames(), /not initialized/)
			await assert.rejects(Sqlite.backup(Path.join(backupFolder, 'copy.db')), /not initialized/)
		})

		it('should create a backup', async ()=> {
			insertItem('a')
			const target = Path.join(backupFolder, 'copy.db')
			const { remainingPages } = await Sqlite.backup(target)
			assert.equal(remainingPages, 0)

			const backup = new SqliteDb(target, { readonly: true })
			assert.equal(backup.prepare('SELECT name FROM item').get().name, 'a')
			backup.close()
		})
	})

	describe('Slow queries', ()=> {
		const SELECT_ITEMS = 'SELECT name FROM item ORDER BY id'

		let warnings

		async function initializeWithThreshold(slowQueryThreshold) {
			Sqlite.close()
			const logger = { info() {}, warn: (message)=> warnings.push(message) }
			await Sqlite.initialize(filePath, schemaFolder, backupFolder, logger, { slowQueryThreshold })
		}

		// Durations are removed because they change each time.
		function getSlowQueries() {
			return warnings.map((message)=> /^Slow query \(\d+ms\): (.+)$/.exec(message)?.[1])
		}

		function waitSync(duration) {
			const endTime = performance.now() + duration
			while (performance.now() < endTime) {
				// Blocks the process, as a slow query does.
			}
		}

		beforeEach(()=> {
			warnings = []
		})

		it('should not log anything by default', async ()=> {
			await initializeWithThreshold(undefined)
			insertItem('a')
			assert.deepEqual([...Sqlite.iterate(SELECT_ITEMS)], [{ name: 'a' }])
			assert.deepEqual(warnings, [])
		})

		it('should not log queries below the threshold', async ()=> {
			await initializeWithThreshold(60*1000)
			insertItem('a')
			Sqlite.transaction(()=> insertItem('b'))
			assert.deepEqual([...Sqlite.iterate(SELECT_ITEMS)], [{ name: 'a' }, { name: 'b' }])
			assert.deepEqual(warnings, [])
		})

		it('should log queries without their parameters', async ()=> {
			await initializeWithThreshold(0)
			insertItem('secret')
			Sqlite.get('SELECT id\n\t\tFROM item')
			Sqlite.all(SELECT_ITEMS)
			assert.deepEqual(getSlowQueries(), ['INSERT INTO item (name) VALUES (?)', 'SELECT id FROM item', SELECT_ITEMS])
		})

		it('should log queries which fail', async ()=> {
			await initializeWithThreshold(0)
			insertItem('a')
			assert.equal(isDuplicateError(getError(()=> insertItem('a'))), true)
			assert.equal(warnings.length, 2)
		})

		it('should log the whole transaction', async ()=> {
			await initializeWithThreshold(50)
			assert.equal(Sqlite.transaction(function importItems() {
				waitSync(60)
				return 'result'
			}), 'result')
			Sqlite.transaction(()=> waitSync(60))
			assert.deepEqual(getSlowQueries(), ['transaction importItems', 'transaction'])
		})

		it('should ignore the time spent by the caller between rows', async ()=> {
			await initializeWithThreshold(200)
			insertItem('a')
			for (const row of Sqlite.iterate(SELECT_ITEMS)) {
				assert.equal(row.name, 'a')
				waitSync(250)
			}
			assert.deepEqual(warnings, [])
		})

		it('should release the database when an iteration is stopped', async ()=> {
			await initializeWithThreshold(0)
			insertItem('a')
			insertItem('b')
			warnings = []
			for (const row of Sqlite.iterate(SELECT_ITEMS)) {
				assert.equal(row.name, 'a')
				break
			}
			assert.deepEqual(getSlowQueries(), [SELECT_ITEMS])
			insertItem('c')
			assert.deepEqual(listNames(), ['a', 'b', 'c'])
		})

		it('should use info when the logger has no warn function', async ()=> {
			const messages = []
			Sqlite.close()
			await Sqlite.initialize(filePath, schemaFolder, backupFolder, { info: (message)=> messages.push(message) }, { slowQueryThreshold: 0 })
			insertItem('a')
			assert.match(messages.at(-1), /^Slow query .+INSERT INTO item/)
		})
	})

	describe('Query durations', ()=> {
		const SELECT_ITEMS = 'SELECT name FROM item ORDER BY id'

		let durations

		beforeEach(async ()=> {
			durations = []
			Sqlite.close()
			await Sqlite.initialize(filePath, schemaFolder, backupFolder, undefined, { onQuery: (duration)=> durations.push(duration) })
		})

		it('should give the duration of each query', ()=> {
			insertItem('a')
			Sqlite.get(SELECT_ITEMS)
			Sqlite.all(SELECT_ITEMS)
			assert.deepEqual([...Sqlite.iterate(SELECT_ITEMS)], [{ name: 'a' }])
			assert.equal(durations.length, 4)
			assert.ok(durations.every((duration)=> duration >= 0))
		})

		it('should give the duration of queries which fail', ()=> {
			insertItem('a')
			assert.equal(isDuplicateError(getError(()=> insertItem('a'))), true)
			assert.equal(durations.length, 2)
		})

		it('should only count a transaction once', ()=> {
			Sqlite.transaction(()=> {
				insertItem('a')
				Sqlite.transaction(()=> insertItem('b'))
				assert.equal([...Sqlite.iterate(SELECT_ITEMS)].length, 2)
			})
			assert.equal(durations.length, 1)
		})

		it('should still count queries after a failed transaction', ()=> {
			assert.throws(()=> Sqlite.transaction(()=> {
				throw new Error('Expected')
			}), /Expected/)
			insertItem('a')
			assert.equal(durations.length, 2)
		})
	})

	describe('Multiple databases', ()=> {
		let otherDb

		beforeEach(async ()=> {
			otherDb = new SqliteDatabase()
			await otherDb.initialize(Path.join(folder, 'other.db'), schemaFolder, backupFolder)
		})

		afterEach(()=> {
			// Already closed by some tests.
			try {
				otherDb.close()
			} catch {}
		})

		it('should keep data separate when using the same queries', ()=> {
			const insertQuery = 'INSERT INTO item (name) VALUES (?)'
			const listQuery = 'SELECT name AS value FROM item'
			Sqlite.run(insertQuery, 'main')
			otherDb.run(insertQuery, 'other')

			assert.deepEqual(Sqlite.allValues(listQuery), ['main'])
			assert.deepEqual(otherDb.allValues(listQuery), ['other'])
		})

		it('should only roll back the database of the transaction', ()=> {
			assert.throws(()=> otherDb.transaction(()=> {
				insertItem('main')
				otherDb.run('INSERT INTO item (name) VALUES (?)', 'other')
				throw new Error('Expected')
			}), /Expected/)

			assert.deepEqual(listNames(), ['main'])
			assert.equal(otherDb.exists('SELECT 1 FROM item'), false)
		})

		it('should create a backup of each database in the same folder', async ()=> {
			Sqlite.close()
			otherDb.close()
			writeScript('0002.sql', SECOND_SCRIPT)
			await Promise.all([
				initialize(),
				otherDb.initialize(Path.join(folder, 'other.db'), schemaFolder, backupFolder),
			])

			const databaseNames = fs.readdirSync(backupFolder).map((name)=> /^\d{8}-\d{6}-(.+)-backup-level0001\.db$/.exec(name)?.[1])
			assert.deepEqual(databaseNames.sort(), ['main', 'other'])
		})

		it('should keep the other databases open when closing one', ()=> {
			insertItem('main')
			otherDb.close()
			assert.throws(()=> otherDb.all('SELECT * FROM item'), /not initialized/)
			assert.deepEqual(listNames(), ['main'])
		})
	})

	describe('Conversions', ()=> {
		it('should convert values', ()=> {
			const isoDate = '2026-12-29T10:00:00.000Z'
			const date = new Date(isoDate)

			assert.equal(fromBool(true), 1)
			assert.equal(fromBool(undefined), 0)
			assert.equal(toBool(1), true)
			assert.equal(toBool(0), false)
			assert.equal(fromDate(date), isoDate)
			assert.equal(fromDate(date.getTime()), isoDate)
			assert.deepEqual(toDate(isoDate), date)
			assert.equal(toJson({ a: 1 }), '{"a":1}')
			assert.equal(toJson({ a: 1 }, true), '{\n\t"a": 1\n}')
			assert.deepEqual(fromJson('{"a":1}'), { a: 1 })
			assert.match(getCurrentTimestamp(), /^\d{8}-\d{6}$/)
		})

		it('should ignore missing values', ()=> {
			for (const convert of [toBool, fromDate, toDate, toJson, fromJson]) {
				assert.equal(convert(undefined), undefined)
				assert.equal(convert(null), undefined)
			}
		})

		it('should convert the parameters of queries', ()=> {
			const isoDate = '2026-12-29T10:00:00.000Z'
			const date = new Date(isoDate)
			const query = 'SELECT ? AS active, ? AS date'
			const namedQuery = 'SELECT @active AS active, @date AS date'
			const expected = { active: 1, date: isoDate }

			assert.deepEqual(Sqlite.get(query, true, date), expected)
			assert.deepEqual(Sqlite.get(query, [true, date]), expected)
			assert.deepEqual(Sqlite.get(namedQuery, { active: true, date }), expected)
			assert.deepEqual(Sqlite.all(query, true, date), [expected])
			assert.deepEqual([...Sqlite.iterate(query, true, date)], [expected])

			Sqlite.run('INSERT INTO item (id, name) VALUES (?, ?)', true, date)
			assert.deepEqual(Sqlite.all('SELECT * FROM item'), [{ id: 1, name: isoDate }])
		})

		it('should not change the other parameters', ()=> {
			const parameters = { active: false, data: Buffer.from('a') }

			assert.deepEqual(Sqlite.get('SELECT @active AS active, @data AS data', parameters), { active: 0, data: Buffer.from('a') })
			assert.equal(parameters.active, false)
			assert.throws(()=> Sqlite.get('SELECT ?', new Map()), TypeError)
		})

		it('should convert rows', ()=> {
			const convertRow = rowConverter({ active: toBool, date: toDate, data: fromJson })
			const isoDate = '2026-12-29T10:00:00.000Z'
			const query = 'SELECT 1 AS id, 0 AS active, ? AS date, ? AS data'
			const expected = { id: 1, active: false, date: new Date(isoDate), data: { a: 1 } }

			assert.deepEqual(convertRow(Sqlite.get(query, isoDate, '{"a":1}')), expected)
			assert.deepEqual(Sqlite.all(query, isoDate, '{"a":1}').map(convertRow), [expected])
		})

		it('should ignore missing rows, columns and values', ()=> {
			const convertRow = rowConverter({ active: toBool, date: toDate })

			assert.equal(convertRow(Sqlite.get('SELECT 1 WHERE 0')), undefined)
			assert.deepEqual(convertRow(Sqlite.get('SELECT 1 AS id, NULL AS date')), { id: 1, date: null })
		})
	})
})
