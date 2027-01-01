import assert from 'node:assert/strict'
import Path from 'node:path'

import getDiskUsage from '../src/diskUsage.mjs'

describe('Disk usage', ()=> {
	it('should measure the disk containing the folder', async ()=> {
		const { used, available, total } = await getDiskUsage(import.meta.dirname)
		assert.ok(used > 0)
		assert.ok(available >= 0)
		assert.equal(used + available, total)
	})

	it('should fail when the folder does not exist', async ()=> {
		const missingFolder = Path.join(import.meta.dirname, 'missing')
		await assert.rejects(getDiskUsage(missingFolder), { code: 'ENOENT' })
	})
})
