const CATEGORIES = [
  'security',
  'correctness',
  'reliability',
  'performance',
  'quality',
  'tests',
] as const

export const reviewSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'findings'],
  properties: {
    summary: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'severity',
          'category',
          'cwe',
          'file',
          'line',
          'title',
          'body',
        ],
        properties: {
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          category: { type: 'string', enum: [...CATEGORIES] },
          cwe: { type: 'string' },
          file: { type: 'string' },
          line: { type: 'integer', minimum: 1 },
          title: { type: 'string' },
          body: { type: 'string' },
        },
      },
    },
  },
} as const
