// Custom rules for what is not covered by the existing plugins.

const caseBodyNewline = {
	meta: {
		type: 'layout',
		fixable: 'whitespace',
		schema: [],
		messages: {
			expectedNewline: 'Expected a linebreak before this statement.',
		},
	},

	create(context) {
		const { sourceCode } = context

		return {
			SwitchCase(node) {
				// Allows: case 'a': {
				if (node.consequent.length == 1 && node.consequent[0].type == 'BlockStatement')
					return

				for (const statement of node.consequent) {
					const previousToken = sourceCode.getTokenBefore(statement)

					if (previousToken.loc.end.line != statement.loc.start.line)
						continue

					context.report({
						node: statement,
						messageId: 'expectedNewline',
						fix(fixer) {
							const range = [previousToken.range[1], statement.range[0]]

							if (sourceCode.text.slice(...range).trim()) // Don't remove comments.
								return null

							const indent = /^\s*/.exec(sourceCode.lines[node.loc.start.line-1])[0]
							return fixer.replaceTextRange(range, `\n${indent}\t`)
						},
					})
				}
			},
		}
	},
}

export default {
	meta: {
		name: 'local',
	},
	rules: {
		'case-body-newline': caseBodyNewline,
	},
}
