
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'

import SessionStore from '../../src/express/sqliteSessionStore.mjs'

const HOUR = 1000*60*60

function createSession(userId, expirationDelay = HOUR) {
	return { cookie: { expires: new Date(Date.now() + expirationDelay).toISOString(), originalMaxAge: null }, userId }
}

describe('Sqlite session store', ()=> {
	let folder
	let filePath
	let store

	function openStore() {
		const newStore = new SessionStore(filePath)
		return {
			get: promisify(newStore.get.bind(newStore)),
			set: promisify(newStore.set.bind(newStore)),
			destroy: promisify(newStore.destroy.bind(newStore)),
			length: promisify(newStore.length.bind(newStore)),
			deleteExpired: ()=> newStore.deleteExpired(),
		}
	}

	function query(sql) {
		const db = new DatabaseSync(filePath)
		try {
			return db.prepare(sql).get()
		} finally {
			db.close()
		}
	}

	beforeEach(()=> {
		folder = fs.mkdtempSync(Path.join(os.tmpdir(), 'happi-helpers-test-'))
		filePath = Path.join(folder, 'session.db')
		store = openStore()
	})

	afterEach(()=> {
		fs.rmSync(folder, { recursive: true, force: true })
	})

	it('should return null when the session does not exist', async ()=> {
		assert.equal(await store.get('unknown'), null)
	})

	it('should store a session', async ()=> {
		const session = createSession(1)
		await store.set('a', session)
		assert.deepEqual(await store.get('a'), session)
	})

	it('should update an existing session', async ()=> {
		await store.set('a', createSession(1))
		const before = query('SELECT * FROM session')

		await new Promise((resolve)=> setTimeout(resolve, 5))
		await store.set('a', createSession(2))
		const after = query('SELECT * FROM session')

		assert.equal(await store.length(), 1)
		assert.equal(after.user_id, 2)
		assert.equal(after.creation_date, before.creation_date)
		assert.ok(after.modification_date > before.modification_date)
	})

	it('should destroy a session', async ()=> {
		await store.set('a', createSession(1))
		await store.set('b', createSession(2))
		await store.destroy('a')
		assert.equal(await store.get('a'), null)
		assert.equal(await store.length(), 1)
	})

	it('should only delete expired sessions', async ()=> {
		await store.set('expired', createSession(1, -HOUR))
		await store.set('valid', createSession(2))
		store.deleteExpired()
		assert.equal(await store.get('expired'), null)
		assert.ok(await store.get('valid'))
	})

	it('should keep sessions when reopening the database', async ()=> {
		await store.set('a', createSession(1))
		assert.equal((await openStore().get('a'))?.userId, 1)
	})

	it('should recreate the table when the schema version is different', async ()=> {
		await store.set('a', createSession(1))
		const db = new DatabaseSync(filePath)
		db.exec('PRAGMA user_version = 0')
		db.close()

		assert.equal(await openStore().length(), 0)
		assert.equal(query('PRAGMA user_version').user_version, 1)
	})
})
