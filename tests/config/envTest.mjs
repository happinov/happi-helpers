import assert from 'node:assert/strict'

import Env from '../../src/config/env.mjs'

const MAPPING = {
	NODE_ENV: {
		name: 'nodeEnv',
		defaultValue: 'development',
	},
	HAPPI_TEST_PORT: {
		name: 'port',
		defaultValue: 3000,
		type: 'int',
	},
}

describe('Environment configuration', ()=> {
	let initialEnv

	beforeEach(()=> {
		initialEnv = { ...process.env }
		delete process.env.NODE_ENV
		delete process.env.HAPPI_TEST_PORT
	})

	afterEach(()=> {
		process.env = initialEnv
	})

	it('should use production mode when NODE_ENV is missing, even with another default value', ()=> {
		const env = Env.initialize(MAPPING)
		assert.equal(env.nodeEnv, 'production')
		assert.equal(env.isDevelopment, false)
	})

	it('should use development mode when requested', ()=> {
		process.env.NODE_ENV = 'development'
		const env = Env.initialize(MAPPING)
		assert.equal(env.nodeEnv, 'development')
		assert.equal(env.isDevelopment, true)
	})

	it('should only use default values of missing variables', ()=> {
		assert.equal(Env.initialize(MAPPING).port, 3000)
		process.env.HAPPI_TEST_PORT = '4000'
		assert.equal(Env.initialize(MAPPING).port, 4000)
	})
})
