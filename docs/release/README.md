# MALAZ release documentation

The handover package for the MALAZ platform (branch
`feature/citizen-chatbot-floating-widget`, December 2026). Every document
describes the code as it is, checked against the source.

**Status:** feature-complete and fully tested locally. **Not ready for
production** until the blockers in
[known-limitations.md](known-limitations.md) are resolved. Most need a
decision or the hosting choice, not code. Nothing has been deployed.

## Documents

| #   | Document                                             | Read it when                                                                  |
| --- | ---------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1   | [handover.md](handover.md)                           | You are taking over the project (start here)                                  |
| 2   | [architecture.md](architecture.md)                   | You need the components, the service dependency diagram, ports and data flows |
| 3   | [repository-guide.md](repository-guide.md)           | You are looking for where something lives                                     |
| 4   | [environment-variables.md](environment-variables.md) | You configure any service                                                     |
| 5   | [local-development.md](local-development.md)         | You set up a machine and run the app                                          |
| 6   | [testing-guide.md](testing-guide.md)                 | You run or add tests, or wire up CI                                           |
| 7   | [database-operations.md](database-operations.md)     | You migrate, back up, restore or import                                       |
| 8   | [security-review.md](security-review.md)             | You assess risk or prepare a launch                                           |
| 9   | [ai-operations.md](ai-operations.md)                 | You enable, size, monitor or switch off the AI                                |
| 10  | [deployment-guide.md](deployment-guide.md)           | You choose or prepare hosting                                                 |
| 11  | [production-checklist.md](production-checklist.md)   | You plan the launch                                                           |
| 12  | [rollback-plan.md](rollback-plan.md)                 | A release goes wrong                                                          |
| 13  | [known-limitations.md](known-limitations.md)         | You need the blockers and accepted limitations                                |

Earlier release notes: [v1.0.0-rc.1.md](v1.0.0-rc.1.md).

## Verification at handover (4 Dec 2026, local machine)

| Gate                                                                                 | Result                                                     |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Client tests (Vitest)                                                                | 190 / 190                                                  |
| Server tests (unit, API, RBAC matrix)                                                | 720 passed; 62 database tests skipped here, run below      |
| PostgreSQL and AI-contract suites (`npm run test:database`, throwaway cluster)       | 62 / 62 (9 files)                                          |
| Backup → restore drill (same run)                                                    | Passed: row counts, 11 migrations, 9 immutability triggers |
| Python AI service (fake Gemini)                                                      | 103 / 103                                                  |
| Browser e2e, real Chrome (`tests/browser/e2e.mjs`)                                   | 45 / 45                                                    |
| Chat launcher overlap, 10 pages × 8 widths × top/bottom                              | 160 / 160                                                  |
| Responsive, citizen and staff routes × 8 widths (360–1680)                           | 805 / 805, 0 console or network errors                     |
| Script tests                                                                         | pass                                                       |
| ESLint, Prettier, production build, Prisma validate, secret scan, `git diff --check` | pass                                                       |

No live Gemini call was made. No existing database was modified (dev,
preview and demo were read only). See the handover report for the exact
command log.
