import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.spec.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
    env: {
      DSH_WORKFLOW_MEMORY_DIR: process.env.DSH_WORKFLOW_MEMORY_DIR ?? join(tmpdir(), 'dsh-workflow-test-memory'),
      DSH_WORKFLOW_CHECKPOINT_DIR: process.env.DSH_WORKFLOW_CHECKPOINT_DIR ?? join(tmpdir(), 'dsh-workflow-test-checkpoints'),
      DSH_WORKFLOW_TASKBOARD_DIR: process.env.DSH_WORKFLOW_TASKBOARD_DIR ?? join(tmpdir(), 'dsh-workflow-test-taskboards'),
    },
  },
})
