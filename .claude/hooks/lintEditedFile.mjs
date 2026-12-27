// Fixes the code style of the file Claude just edited. Only prints what cannot be fixed automatically.

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import Path from 'node:path'
import { json } from 'node:stream/consumers'

const SCRIPT_REGEX = /\.[mc]?[jt]s$/
const MAX_PASSES = 6 // Some fixes only apply once the previous ones are done.
const REPORT_EXIT_CODE = 2 // Makes Claude Code send stderr to Claude.

const projectFolder = Path.resolve(import.meta.dirname, '../..')
const oxlintPath = Path.join(projectFolder, 'node_modules/.bin/oxlint')

function lint(filePath, ...args) {
	return spawnSync(oxlintPath, [...args, '--no-error-on-unmatched-pattern', filePath], {
		cwd: projectFolder,
		encoding: 'utf8',
	})
}

function fixFile(filePath) {
	for (let pass = 0; pass < MAX_PASSES; pass++) {
		const previousContent = readFileSync(filePath, 'utf8')
		const result = lint(filePath, '--fix')

		// Exit code cannot be used to stop because oxlint doesn't check the result of its own fixes.
		if (readFileSync(filePath, 'utf8') == previousContent)
			return result
	}

	return lint(filePath)
}

const { tool_input: toolInput } = await json(process.stdin)
const filePath = toolInput?.file_path && Path.resolve(projectFolder, toolInput.file_path)

const isProjectScript = filePath?.startsWith(projectFolder+Path.sep) && SCRIPT_REGEX.test(filePath)

if (isProjectScript && existsSync(filePath) && existsSync(oxlintPath)) {
	const result = fixFile(filePath)

	if (result.status !== 0) {
		console.error(result.stdout || result.stderr || result.error?.message)
		process.exitCode = REPORT_EXIT_CODE
	}
}
