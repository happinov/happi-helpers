
import Debug from 'debug'
const debug = Debug('happi:helpers:config:env')

// Development mode must be explicitly requested, to never enable it by mistake on a production server.
// Takes precedence over the default value given by projects.
const DEFAULT_NODE_ENV = 'production'

function parseIntIgnoreNull(value) {
	if (value == null)
		return
	return parseInt(value, 10)
}

const PARSE_FUNCTIONS = {
	int: parseIntIgnoreNull,
}

function parseValue(key, value) {
	if (PARSE_FUNCTIONS[key])
		return PARSE_FUNCTIONS[key](value)
	return value
}

export default {
	initialize(envMapping) {
		const result = {
			isDevelopment: process.env.NODE_ENV == 'development',
		}

		for (const [key, mapping] of Object.entries(envMapping)) {
			const originalValue = process.env[key]
			const defaultValue = key == 'NODE_ENV' ? DEFAULT_NODE_ENV : mapping.defaultValue
			const processedValue = PARSE_FUNCTIONS[mapping.type]?.(originalValue) ?? originalValue ?? defaultValue

			result[mapping.name] = processedValue
			debug('Processed env:', key, mapping, process.env[key], processedValue)
		}

		return result
	},
}
